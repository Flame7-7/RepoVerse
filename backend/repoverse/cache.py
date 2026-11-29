import logging
import time
from collections import OrderedDict

from pydantic import BaseModel, ValidationError
from redis.asyncio import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)


class Cache:
    def __init__(self, ttl: int, remote: Redis | None = None):
        self.ttl = ttl
        self.remote = remote
        self.items: OrderedDict[str, tuple[float, str]] = OrderedDict()
        self.characters = 0
        self.remote_retry = 0.0

    async def get[T: BaseModel](self, key: str, model: type[T]) -> T | None:
        cached = self.items.get(key)
        if cached and cached[0] > time.monotonic():
            self.items.move_to_end(key)
            return model.model_validate_json(cached[1])
        if self.remote and self.remote_retry <= time.monotonic():
            try:
                value = await self.remote.get(key)
                if value:
                    return model.model_validate_json(value)
            except (RedisError, OSError):
                self.disable_remote()
            except ValidationError:
                logger.warning("Ignoring a cache value with an invalid schema")
        return None

    def disable_remote(self):
        self.remote_retry = time.monotonic() + 15
        logger.warning("Redis cache is unavailable. Using in-memory cache.")

    async def set(self, key: str, value: BaseModel, ttl: int | None = None):
        ttl = self.ttl if ttl is None else ttl
        serialized = value.model_dump_json()
        if key in self.items:
            self.characters -= len(self.items.pop(key)[1])
        self.items[key] = (time.monotonic() + ttl, serialized)
        self.characters += len(serialized)
        while len(self.items) > 512 or self.characters > 12_000_000:
            self.characters -= len(self.items.popitem(last=False)[1][1])
        if self.remote and self.remote_retry <= time.monotonic():
            try:
                await self.remote.set(key, serialized, ex=ttl)
            except (RedisError, OSError):
                self.disable_remote()
