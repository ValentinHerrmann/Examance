"""A one-slot cache for a costly no-argument computation that threads must not repeat concurrently."""
from __future__ import annotations

import threading
from collections.abc import Callable
from functools import lru_cache
from typing import Any


def locked_cache[T](fn: Callable[[], T]) -> Callable[[], T]:
    """Like `lru_cache(maxsize=1)`, but a burst of cold callers waits for one computation; keeps `cache_clear`."""
    cached = lru_cache(maxsize=1)(fn)
    lock = threading.Lock()

    def wrapper() -> T:
        with lock:
            return cached()

    wrapped: Any = wrapper
    wrapped.cache_clear = cached.cache_clear
    wrapped.__doc__ = fn.__doc__
    wrapped.__name__ = fn.__name__
    return wrapper
