"""A cold burst computes once (#500): lru_cache alone lets every thread walk the TeX Live tree."""
from __future__ import annotations

import threading
import time

from app.services.locked_cache import locked_cache


def test_concurrent_cold_calls_compute_once() -> None:
    calls: list[int] = []

    @locked_cache
    def slow() -> int:
        calls.append(1)
        time.sleep(0.2)
        return 7

    results: list[int] = []
    threads = [threading.Thread(target=lambda: results.append(slow())) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results == [7] * 8
    assert len(calls) == 1
    slow.cache_clear()  # type: ignore[attr-defined]
    assert slow() == 7
    assert len(calls) == 2
