import asyncio
from collections.abc import Coroutine
from contextlib import asynccontextmanager
from typing import Annotated, Any

import httpx
from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse
from redis.asyncio import Redis

from .cache import Cache
from .config import Settings
from .errors import RepoError
from .github import GitHub, parse_repo_url
from .models import Analysis, FileSource, Graph
from .service import RepositoryService


async def while_connected[T](
    request: Request, operation: Coroutine[Any, Any, T], deadline_seconds: float
) -> T:
    async def disconnect():
        while (await request.receive())["type"] != "http.disconnect":
            pass

    tasks = (asyncio.create_task(operation), asyncio.create_task(disconnect()))
    try:
        async with asyncio.timeout(deadline_seconds):
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            if tasks[0] in done:
                return tasks[0].result()
            raise RepoError(499, "disconnected", "The request was cancelled.")
    except TimeoutError as exc:
        raise RepoError(504, "request_timeout", "This request took too long. Try again.") from exc
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def create_app(settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None):
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "RepoVerse",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if settings.github_token:
            headers["Authorization"] = f"Bearer {settings.github_token.get_secret_value()}"
        remote = (
            Redis.from_url(
                settings.redis_url.get_secret_value(),
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
            if settings.redis_url
            else None
        )
        try:
            async with httpx.AsyncClient(
                headers=headers,
                timeout=httpx.Timeout(settings.request_seconds, connect=4),
                follow_redirects=False,
                trust_env=False,
                limits=httpx.Limits(max_connections=8, max_keepalive_connections=6),
                transport=transport,
            ) as client:
                app.state.service = RepositoryService(
                    GitHub(client, settings.max_source_bytes),
                    Cache(settings.cache_seconds, remote),
                    settings,
                )
                yield
        finally:
            if remote:
                await remote.aclose()

    app = FastAPI(title="RepoVerse API", version="0.1.0", lifespan=lifespan)
    url_type = Annotated[str, Query(min_length=1, max_length=256)]
    sha_type = Annotated[str, Query(pattern=r"^[a-f0-9]{40}$")]
    path_type = Annotated[str, Query(min_length=1, max_length=1000)]

    @app.exception_handler(RepoError)
    async def handle_repo_error(_request: Request, error: RepoError):
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else {}
        return JSONResponse(
            {
                "error": {
                    "code": error.code,
                    "message": error.message,
                    "retry_after": error.retry_after,
                }
            },
            status_code=error.status,
            headers=headers,
        )

    @app.get("/api/health")
    async def health():
        return {"status": "ok"}

    @app.get("/api/repository", response_model=Graph)
    async def repository(request: Request, url: url_type):
        service: RepositoryService = request.app.state.service
        snapshot = await while_connected(request, service.snapshot(parse_repo_url(url)), 30)
        return snapshot.graph

    @app.get("/api/analysis", response_model=Analysis)
    async def analysis(request: Request, url: url_type, revision: sha_type):
        service: RepositoryService = request.app.state.service
        return await while_connected(
            request,
            service.analysis(parse_repo_url(url), revision),
            settings.analysis_seconds + 30,
        )

    @app.get("/api/file", response_model=FileSource)
    async def file(request: Request, url: url_type, revision: sha_type, path: path_type):
        service: RepositoryService = request.app.state.service
        return await while_connected(request, service.file(parse_repo_url(url), revision, path), 30)

    return app


app = create_app()
