import asyncio
import base64
import time
from collections import Counter
from contextlib import asynccontextmanager

import httpx
import pytest
from starlette.requests import Request

from repoverse.config import Settings
from repoverse.errors import RepoError
from repoverse.github import parse_repo_url
from repoverse.main import create_app, while_connected

URL = "https://github.com/example/solar"
REVISION = "1" * 40
TREE = "2" * 40
ENTRY = "3" * 40
HELPER = "4" * 40
README = "5" * 40
TYPESCRIPT = "6" * 40


@pytest.mark.parametrize(
    "value",
    [
        "https://github.com.evil.example/a/b",
        "https://github.com@evil.example/a/b",
        "https://user@github.com/a/b",
        "https://github.com:443/a/b",
        "https://github.com/a/b?redirect=1",
        "https://github.com/a/b#fragment",
        "https://github.com/a/b/tree/main",
        "https://github.com/a/%2e%2e",
        "https://github.com/a/..",
        "https://github.com/a/b\\evil",
        "http://github.com/a/b",
    ],
)
def test_rejects_urls_outside_repository_shape(value):
    with pytest.raises(RepoError, match="repository"):
        parse_repo_url(value)


def mock_upstream(request, *, private=False):
    assert request.url.scheme == "https"
    assert request.url.host == "api.github.com"
    path = request.url.path
    prefix = "/repos/example/solar"
    if path == prefix:
        return httpx.Response(
            200, json={"full_name": "example/solar", "private": private, "default_branch": "main"}
        )
    if path == f"{prefix}/commits/main":
        return httpx.Response(200, json={"sha": REVISION, "commit": {"tree": {"sha": TREE}}})
    if path == f"{prefix}/git/trees/{TREE}":
        assert request.url.params["recursive"] == "1"
        return httpx.Response(
            200,
            json={
                "tree": [
                    {
                        "path": name,
                        "type": "blob",
                        "mode": "100644",
                        "size": len(source),
                        "sha": sha,
                    }
                    for sha, (name, source) in SOURCES.items()
                ]
            },
        )
    if path.startswith(f"{prefix}/git/blobs/"):
        source = SOURCES[path.rsplit("/", 1)[1]][1]
        return httpx.Response(
            200, json={"content": base64.b64encode(source.encode()).decode(), "encoding": "base64"}
        )
    return httpx.Response(404)


SOURCES = {
    ENTRY: ("src/core.py", "from . import helper\n\ndef orbit(): pass\n"),
    HELPER: ("src/helper.py", "import math\nimport requests\n"),
    README: ("README.md", "<script>Never execute this</script>"),
    TYPESCRIPT: ("src/flight.ts", "import React from 'react';\nexport class Flight {}\n"),
}


@pytest.fixture
def anyio_backend():
    return "asyncio"


@asynccontextmanager
async def api_client(handler):
    settings = Settings(
        _env_file=None, github_token=None, redis_url=None, anonymous_analysis_files=24
    )
    app = create_app(settings, httpx.MockTransport(handler))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://repoverse.test"
        ) as client:
            yield client


@pytest.mark.anyio
async def test_public_git_snapshot_analysis_and_preview_use_same_revision():
    calls = Counter()

    def handler(request):
        calls[request.url.path] += 1
        return mock_upstream(request)

    params = {"url": URL, "revision": REVISION}
    async with api_client(handler) as client:
        graph = await client.get("/api/repository", params={"url": URL})
        assert graph.status_code == 200, graph.text
        assert graph.json()["repository"]["revision"] == REVISION
        assert len(graph.json()["nodes"]) == 6
        assert not any("blobs" in path for path in calls)
        analysis = await client.get("/api/analysis", params=params)
        assert analysis.status_code == 200, analysis.text
        assert analysis.json()["edges"] == [{"source": "src/core.py", "target": "src/helper.py"}]
        assert analysis.json()["external_packages"] == ["react", "requests"]
        assert analysis.json()["files"]["src/helper.py"]["imports"][0]["kind"] == "standard"
        file = await client.get("/api/file", params=params | {"path": "src/core.py"})
        assert file.status_code == 200, file.text
        assert file.json()["url"] == f"{URL}/blob/{REVISION}/src/core.py"
        assert file.json()["analysis"]["symbols"][0]["name"] == "orbit"
        assert calls[f"/repos/example/solar/git/blobs/{ENTRY}"] == 1
        assert calls["/repos/example/solar"] == 1
        readme = await client.get("/api/file", params=params | {"path": "README.md"})
        assert readme.json()["source"] == SOURCES[README][1]
        assert readme.json()["analysis"]["status"] == "unsupported"
        ts = await client.get("/api/file", params=params | {"path": "src/flight.ts"})
        assert ts.json()["analysis"]["symbols"] == [{"name": "Flight", "kind": "class", "line": 2}]
        missing = await client.get("/api/file", params=params | {"path": "../core.py"})
        assert missing.status_code == 404
        expired = await client.get(
            "/api/file", params=params | {"revision": "9" * 40, "path": "src/core.py"}
        )
        assert expired.json()["error"]["code"] == "expired_snapshot"


@pytest.mark.anyio
async def test_private_repositories_are_rejected_before_content_requests():
    async with api_client(lambda request: mock_upstream(request, private=True)) as client:
        assert (await client.get("/api/repository", params={"url": URL})).status_code == 404


@pytest.mark.anyio
async def test_secondary_github_rate_limit_is_propagated_and_cooldown_is_shared():
    calls = []

    def limited(request):
        calls.append(request)
        return httpx.Response(
            403, headers={"Retry-After": "30"}, json={"message": "API rate limit"}
        )

    async with api_client(limited) as client:
        for _ in range(2):
            response = await client.get("/api/repository", params={"url": URL})
            assert response.status_code == 429
            assert response.json()["error"]["code"] == "rate_limit"
            assert int(response.headers["Retry-After"]) > 0
    assert len(calls) == 1


@pytest.mark.anyio
async def test_invalid_url_never_reaches_github():
    def unexpected(_request):
        pytest.fail("Invalid URLs must not trigger an upstream call")

    async with api_client(unexpected) as client:
        response = await client.get("/api/repository", params={"url": "https://example.org/a/b"})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_url"


@pytest.mark.anyio
async def test_low_quota_preserves_interactive_preview():
    calls = []

    def limited(request):
        calls.append(request.url.path)
        response = mock_upstream(request)
        response.headers.update(
            {"x-ratelimit-remaining": "7", "x-ratelimit-reset": str(int(time.time()) + 300)}
        )
        return response

    params = {"url": URL, "revision": REVISION}
    async with api_client(limited) as client:
        await client.get("/api/repository", params={"url": URL})
        analysis = (await client.get("/api/analysis", params=params)).json()
        assert analysis["files"] == {}
        assert any(item["code"] == "rate_limit" for item in analysis["warnings"])
        assert not any("/blobs/" in call for call in calls)
        assert (
            await client.get("/api/file", params=params | {"path": "src/core.py"})
        ).status_code == 200


@pytest.mark.anyio
async def test_disconnect_cancels_in_flight_work():
    started = asyncio.Event()
    stopped = asyncio.Event()

    async def operation():
        started.set()
        try:
            await asyncio.Future()
        finally:
            stopped.set()

    async def receive():
        await started.wait()
        return {"type": "http.disconnect"}

    request = Request({"type": "http"}, receive=receive)
    with pytest.raises(RepoError) as error:
        await while_connected(request, operation(), 2)
    assert error.value.code == "disconnected"
    assert stopped.is_set()
