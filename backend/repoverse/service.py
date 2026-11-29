import asyncio
from collections import defaultdict, deque
from urllib.parse import quote

from pydantic import BaseModel

from .cache import Cache
from .config import Settings
from .errors import RepoError
from .github import REQUEST_RESERVE, GitHub, RepoRef
from .graph import build_snapshot, graph_order
from .models import (
    Analysis,
    Edge,
    FileAnalysis,
    FileSource,
    GraphNode,
    Repository,
    Snapshot,
    Warning,
)
from .parsers import parse_source
from .resolution import Resolver

CACHE_PREFIX = "repoverse:v1"
CONFIGS = {"package.json", "tsconfig.json", "jsconfig.json"}


class Pointer(BaseModel):
    revision: str


class TextBlob(BaseModel):
    source: str


class ConfigSources(BaseModel):
    sources: dict[str, str]


class RepositoryService:
    def __init__(self, github: GitHub, cache: Cache, settings: Settings):
        self.github = github
        self.cache = cache
        self.settings = settings
        self.snapshot_locks = [asyncio.Lock() for _ in range(32)]
        self.analysis_locks = [asyncio.Lock() for _ in range(32)]
        self.blob_locks = [asyncio.Lock() for _ in range(64)]
        self.analysis_slots = asyncio.Semaphore(3)

    def key(self, resource: str, ref: RepoRef, identifier: str = "") -> str:
        return f"{CACHE_PREFIX}:{resource}:{ref.slug.lower()}:{identifier}"

    async def snapshot(self, ref: RepoRef, revision: str | None = None) -> Snapshot:
        latest_key = self.key("latest", ref)
        lock = self.snapshot_locks[hash(latest_key) % len(self.snapshot_locks)]
        async with lock:
            if revision:
                cached = await self.cache.get(self.key("snapshot", ref, revision), Snapshot)
            else:
                pointer = await self.cache.get(latest_key, Pointer)
                cached = (
                    await self.cache.get(self.key("snapshot", ref, pointer.revision), Snapshot)
                    if pointer
                    else None
                )
            if cached:
                return cached
            data = await self.github.repository(ref)
            owner, _, name = data.get("full_name", ref.slug).partition("/")
            canonical = RepoRef(owner, name)
            branch = data.get("default_branch", "main")
            commit, tree_sha = await self.github.commit(ref, branch)
            if revision and revision != commit:
                raise RepoError(
                    409,
                    "expired_snapshot",
                    "This snapshot expired. Reopen the repository to refresh it.",
                )
            tree = await self.github.tree(ref, tree_sha)
            repository = Repository(
                name=canonical.name,
                full_name=canonical.slug,
                default_branch=branch,
                revision=commit,
                url=canonical.url,
            )
            snapshot = build_snapshot(repository, tree, self.settings)
            await self.cache.set(self.key("snapshot", ref, commit), snapshot)
            await self.cache.set(latest_key, Pointer(revision=commit))
            return snapshot

    async def source(self, ref: RepoRef, sha: str, *, background: bool = False) -> str:
        key = self.key("blob", ref, sha)
        lock = self.blob_locks[hash(key) % len(self.blob_locks)]
        async with lock:
            cached = await self.cache.get(key, TextBlob)
            if cached is not None:
                return cached.source
            value = await self.github.blob(ref, sha, background=background)
            await self.cache.set(key, TextBlob(source=value))
            return value

    @staticmethod
    def analysis_order(nodes: list[GraphNode]) -> list[GraphNode]:
        groups = defaultdict(deque)
        for node in sorted(nodes, key=lambda node: graph_order(node.path)):
            priority = graph_order(node.path)[0]
            folder = node.path.split("/", 1)[0] if "/" in node.path else ""
            groups[(priority, folder)].append(node)
        ordered = []
        for priority in (0, 2):
            remaining = [group for (rank, _), group in groups.items() if rank == priority]
            while remaining:
                ordered.extend(group.popleft() for group in remaining)
                remaining = [group for group in remaining if group]
        return ordered

    @staticmethod
    def analyze_file(node: GraphNode, source: str, resolver: Resolver) -> FileAnalysis:
        parsed = parse_source(node.path, node.language, source)
        limit = 350
        imports = [
            resolver.resolve(node.path, node.language, ref) for ref in parsed.references[:limit]
        ]
        partial = parsed.partial or len(parsed.references) > limit or len(parsed.symbols) > limit
        return FileAnalysis(
            status="partial" if partial else "complete",
            imports=imports,
            symbols=parsed.symbols[:limit],
        )

    async def analysis(self, ref: RepoRef, revision: str) -> Analysis:
        key = self.key("analysis", ref, revision)
        lock = self.analysis_locks[hash(key) % len(self.analysis_locks)]
        async with lock:
            snapshot = await self.snapshot(ref, revision)
            cached = await self.cache.get(key, Analysis)
            if cached is not None:
                return cached
            async with self.analysis_slots:
                result = await self.scan(ref, snapshot)
                interrupted = {"analysis_timeout", "source_unavailable", "rate_limit"}
                short = any(warning.code in interrupted for warning in result.warnings)
                await self.cache.set(key, result, ttl=45 if short else None)
                return result

    async def scan(self, ref: RepoRef, snapshot: Snapshot) -> Analysis:
        eligible = self.analysis_order(
            [node for node in snapshot.graph.nodes if node.analysis == "pending"]
        )
        if not eligible:
            return Analysis()
        configured_limit = (
            self.settings.authenticated_analysis_files
            if self.settings.github_token
            else self.settings.anonymous_analysis_files
        )
        remaining = self.github.budget()
        budget = (
            min(configured_limit, max(0, remaining - REQUEST_RESERVE))
            if remaining is not None
            else configured_limit
        )
        config_nodes = [
            node
            for node in snapshot.graph.nodes
            if node.kind == "file" and node.name in CONFIGS and node.analysis != "too_large"
        ]
        uses_ecmascript = any(node.language != "Python" for node in eligible)
        config_nodes = (
            sorted(config_nodes, key=lambda node: graph_order(node.path))[: min(8, budget // 4)]
            if uses_ecmascript
            else []
        )
        byte_budget = self.settings.max_analysis_bytes
        configs_in_budget = []
        for node in config_nodes:
            if node.size <= byte_budget:
                configs_in_budget.append(node)
                byte_budget -= node.size
        config_nodes = configs_in_budget
        sources = []
        for node in eligible:
            if len(sources) + len(config_nodes) >= budget:
                break
            if node.size <= byte_budget:
                sources.append(node)
                byte_budget -= node.size
        downloaded: dict[str, str] = {}
        errors: dict[str, RepoError] = {}

        async def read(node: GraphNode):
            try:
                downloaded[node.path] = await self.source(
                    ref, snapshot.blobs[node.path], background=True
                )
            except RepoError as exc:
                errors[node.path] = exc

        result = Analysis()
        try:
            async with asyncio.timeout(self.settings.analysis_seconds):
                async with asyncio.TaskGroup() as group:
                    for node in config_nodes + sources:
                        group.create_task(read(node))
        except TimeoutError:
            result.warnings.append(
                Warning(code="analysis_timeout", message="Source analysis reached its time limit.")
            )

        configs = {
            node.path: downloaded[node.path] for node in config_nodes if node.path in downloaded
        }
        await self.cache.set(
            self.key("configs", ref, snapshot.graph.repository.revision),
            ConfigSources(sources=configs),
        )
        resolver = Resolver(set(snapshot.blobs), configs)
        edges = set()
        packages = set()
        for node in sources:
            if node.path not in downloaded:
                continue
            details = await asyncio.to_thread(
                self.analyze_file, node, downloaded[node.path], resolver
            )
            result.files[node.path] = details
            for item in details.imports:
                if item.target is not None and item.target != node.path:
                    edges.add((node.path, item.target))
                if item.package:
                    packages.add(item.package)
        result.edges = [Edge(source=source, target=target) for source, target in sorted(edges)]
        result.external_packages = sorted(packages)
        if len(result.files) < len(eligible):
            result.warnings.append(
                Warning(
                    code="analysis_limit",
                    message=f"Analyzed {len(result.files):,} of {len(eligible):,} eligible source files. You can inspect other files individually.",
                )
            )
        if any(error.code == "rate_limit" for error in errors.values()) or (
            remaining is not None and budget == 0
        ):
            result.warnings.append(
                Warning(code="rate_limit", message="GitHub rate limits reduced analysis coverage.")
            )
        if any(error.code != "rate_limit" for error in errors.values()):
            result.warnings.append(
                Warning(
                    code="source_unavailable", message="Some GitHub source blobs could not be read."
                )
            )
        if any(details.status == "partial" for details in result.files.values()):
            result.warnings.append(
                Warning(code="partial_parse", message="Some files have incomplete parser results.")
            )
        return result

    async def file(self, ref: RepoRef, revision: str, path: str) -> FileSource:
        snapshot = await self.snapshot(ref, revision)
        if path not in snapshot.blobs:
            raise RepoError(
                404, "file_not_found", "This path is not a file in the current snapshot."
            )
        node = next(node for node in snapshot.graph.nodes if node.id == path)
        if node.size > self.settings.max_source_bytes:
            raise RepoError(413, "source_too_large", "This file exceeds the source preview limit.")
        source = await self.source(ref, snapshot.blobs[path])
        cached = await self.cache.get(self.key("analysis", ref, revision), Analysis)
        if cached and path in cached.files:
            details = cached.files[path]
        elif node.analysis == "pending":
            config = await self.cache.get(self.key("configs", ref, revision), ConfigSources)
            resolver = Resolver(set(snapshot.blobs), config.sources if config else {})
            details = await asyncio.to_thread(self.analyze_file, node, source, resolver)
        else:
            details = FileAnalysis(status=node.analysis)
        return FileSource(
            path=path,
            source=source,
            analysis=details,
            url=f"{snapshot.graph.repository.url}/blob/{revision}/{quote(path, safe='/')}",
        )
