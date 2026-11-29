import asyncio
import base64
import binascii
import re
import time
from dataclasses import dataclass
from urllib.parse import quote

import httpx

from .errors import RepoError

API_ORIGIN = "https://api.github.com"
OWNER = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?"
NAME = r"[a-zA-Z0-9_.-]{1,100}"
REPO_URL = re.compile(rf"https://github\.com/({OWNER})/({NAME})/?", re.IGNORECASE | re.ASCII)
SHA = re.compile(r"[0-9a-f]{40}")
REQUEST_RESERVE = 7


@dataclass(frozen=True)
class RepoRef:
    owner: str
    name: str

    @property
    def slug(self) -> str:
        return f"{self.owner}/{self.name}"

    @property
    def url(self) -> str:
        return f"https://github.com/{self.slug}"

    @property
    def api_path(self) -> str:
        return f"/repos/{self.slug}"


def parse_repo_url(value: str) -> RepoRef:
    match = REPO_URL.fullmatch(value.strip())
    if not match:
        raise RepoError(
            422, "invalid_url", "Enter a public repository URL like https://github.com/owner/repo."
        )
    owner, name = match.groups()
    if name.endswith(".git"):
        name = name[:-4]
    if name in {"", ".", ".."}:
        raise RepoError(422, "invalid_url", "The URL does not include a valid repository name.")
    return RepoRef(owner, name)


def is_sha(value: object) -> bool:
    return isinstance(value, str) and SHA.fullmatch(value) is not None


def header_int(response: httpx.Response, name: str) -> int | None:
    value = response.headers.get(name, "")
    return int(value) if re.fullmatch(r"[0-9]{1,12}", value) else None


class GitHub:
    def __init__(self, client: httpx.AsyncClient, max_source_bytes: int):
        self.client = client
        self.max_source_bytes = max_source_bytes
        self.slots = asyncio.Semaphore(6)
        self.remaining: int | None = None
        self.reset = 0
        self.cooldown = 0.0
        self.in_flight = 0

    def budget(self) -> int | None:
        if self.remaining is not None and self.reset > time.time():
            return max(0, self.remaining - self.in_flight)
        return None

    async def get(
        self, path: str, *, params: dict[str, str] | None = None, background: bool = False
    ) -> dict:
        async with self.slots:
            wait = int(self.cooldown - time.time()) + 1
            if self.cooldown > time.time():
                raise RepoError(
                    429, "rate_limit", "GitHub rate limit reached. Please try again shortly.", wait
                )
            budget = self.budget()
            if background and budget is not None and budget <= REQUEST_RESERVE:
                raise RepoError(
                    429,
                    "rate_limit",
                    "The remaining GitHub quota is reserved for interactive requests.",
                )
            self.in_flight += 1
            try:
                response = await self.client.get(API_ORIGIN + path, params=params)
            except httpx.TimeoutException as exc:
                raise RepoError(
                    504, "github_timeout", "GitHub took too long to respond. Try again."
                ) from exc
            except httpx.RequestError as exc:
                raise RepoError(
                    502, "github_unavailable", "Could not reach GitHub. Try again."
                ) from exc
            finally:
                self.in_flight -= 1
            remaining = header_int(response, "x-ratelimit-remaining")
            reset = header_int(response, "x-ratelimit-reset")
            if remaining is not None and reset is not None and reset >= self.reset:
                if reset > self.reset or self.remaining is None:
                    self.remaining = remaining
                else:
                    self.remaining = min(self.remaining, remaining)
                self.reset = reset

            if response.status_code == 404:
                raise RepoError(
                    404, "not_found", "GitHub could not find this public repository or object."
                )
            if response.status_code == 409:
                raise RepoError(
                    409, "empty_repository", "This GitHub repository does not have a commit yet."
                )
            retry = header_int(response, "retry-after")
            rate_message = (
                "rate limit" in response.text[:2048].lower()
                if response.status_code == 403
                else False
            )
            if response.status_code == 429 or (
                response.status_code == 403
                and (remaining == 0 or retry is not None or rate_message)
            ):
                if retry is None:
                    retry = max(1, int(self.reset - time.time()) + 1) if remaining == 0 else 60
                self.cooldown = time.time() + retry
                raise RepoError(
                    429, "rate_limit", "GitHub rate limit reached. Please try again shortly.", retry
                )
            if response.status_code in {301, 302, 307, 308}:
                raise RepoError(
                    404,
                    "moved_repository",
                    "This repository moved. Open it on GitHub and use its current URL.",
                )
            if not response.is_success:
                raise RepoError(502, "github_error", "GitHub could not complete this request.")
            try:
                data = response.json()
            except ValueError as exc:
                raise RepoError(
                    502, "github_response", "GitHub returned an unreadable response."
                ) from exc
            if not isinstance(data, dict):
                raise RepoError(502, "github_response", "GitHub returned an unexpected response.")
            return data

    async def repository(self, ref: RepoRef) -> dict:
        data = await self.get(ref.api_path)
        if data.get("private") is not False or data.get("visibility", "public") != "public":
            raise RepoError(404, "not_found", "Only public GitHub repositories can be explored.")
        return data

    async def commit(self, ref: RepoRef, revision: str) -> tuple[str, str]:
        data = await self.get(f"{ref.api_path}/commits/{quote(revision, safe='')}")
        commit, tree = data.get("sha"), data.get("commit", {}).get("tree", {}).get("sha")
        if not is_sha(commit) or not is_sha(tree) or (is_sha(revision) and commit != revision):
            raise RepoError(502, "github_response", "GitHub returned an invalid commit.")
        return commit, tree

    async def tree(self, ref: RepoRef, sha: str) -> dict:
        return await self.get(f"{ref.api_path}/git/trees/{sha}", params={"recursive": "1"})

    async def blob(self, ref: RepoRef, sha: str, *, background: bool = False) -> str:
        response = await self.get(f"{ref.api_path}/git/blobs/{sha}", background=background)
        encoded = response.get("content")
        if response.get("encoding") != "base64" or not isinstance(encoded, str):
            raise RepoError(
                415, "unsupported_source", "This file has no supported text representation."
            )
        if len(encoded) > self.max_source_bytes * 2:
            raise RepoError(413, "source_too_large", "This file exceeds the source preview limit.")
        try:
            raw = base64.b64decode("".join(encoded.split()), validate=True)
            if len(raw) > self.max_source_bytes:
                raise RepoError(
                    413, "source_too_large", "This file exceeds the source preview limit."
                )
            if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
                return raw.decode("utf-16")
            if b"\x00" not in raw:
                return raw.decode("utf-8-sig")
        except (binascii.Error, UnicodeError):
            pass
        raise RepoError(
            415, "unsupported_source", "This file is binary or uses an unsupported encoding."
        )
