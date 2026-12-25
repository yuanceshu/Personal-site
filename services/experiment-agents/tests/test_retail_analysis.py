"""防止源项目周报迁移、日期区间及异步任务隔离发生回归。"""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from uuid import uuid4

import pytest
from redis import Redis

from experiment_agents.works.retail_analysis import console, generation, sales, store, worker


def test_weekly_versions_match_demo_sales():
    for week, versions in console.WEEKS.items():
        assert len(versions) == 4 and "legacy" in versions
        dates = sales.week_ending_before(date.fromisoformat(week))
        metrics = sales.analyze(sales.demo_sales(), *dates)
        for report in versions.values():
            assert report["metrics"] == json.loads(generation.encode(metrics))
            assert report["metrics"]["region"]["rate"] == -10


def test_all_date_ranges_and_model_stages():
    records = sales.demo_sales()
    counts = [0, 0, 0]
    for start in sales.days(sales.FIRST_DAY, sales.LAST_DAY):
        for end in sales.days(start, sales.LAST_DAY):
            attempts = []
            metrics = sales.analyze(records, start, end)
            report = generation.generate(metrics, generation.simulate, attempts.append)
            counts[len(attempts)] += 1
            assert console.comparison(str(start), str(end))[1]
            if (str(start), str(end)) == ("2026-12-12", "2026-12-21"):
                region = report["metrics"]["region"]
                assert region["previous"]["amount"] == 148800
                assert region["current"]["amount"] == 126000
    assert counts == [210, 81, 9]


@pytest.fixture
def local_redis(monkeypatch):
    import os

    port = os.getenv("RETAIL_TEST_REDIS_PORT")
    if not port:
        pytest.skip("设置 RETAIL_TEST_REDIS_PORT 连接本机测试 Redis")
    db = Redis(host="127.0.0.1", port=int(port), decode_responses=True)
    monkeypatch.setattr(store, "connection", lambda: db)
    monkeypatch.setenv("VERCEL_ENV", f"test-{uuid4().hex}")
    yield
    for key in db.scan_iter(match=store.prefix() + "*"):
        db.delete(key)
    db.close()


def test_duplicate_delivery_logout_and_timeout(local_redis, monkeypatch):
    calls = []

    def provider(stage, payload, correction, **kwargs):
        calls.append(stage)
        return generation.simulate(stage, payload, correction)

    monkeypatch.setattr(worker, "deepseek", provider)
    session = "first-login"
    store.login(session)
    form = (session, "form", "2026-12-12", "2026-12-21", "deepseek", "test")
    state, task_id = store.submit(*form)
    assert state == "queued"
    assert store.submit(*form) == ["duplicate", task_id]
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(worker.process, [task_id] * 8))
    assert calls == ["analysis", "layout"]
    assert store.history(session)[0]["status"] == "done"
    assert store.read_report(task_id)
    store.logout(session)
    assert store.history(session) is None
    assert store.read_report(task_id) is None
    store.login("new-login")
    assert store.history("new-login") == []

    _, task_id = store.submit("new-login", *form[1:])
    deadline = store.history("new-login")[0]["deadline"]
    monkeypatch.setattr(store.time, "time", lambda: deadline + 1)
    task = store.history("new-login")[0]
    assert task["status"] == "failed"
    assert "重新提交" in console.task_page([task], task_id).body.decode()
    worker.process(task_id)
    assert len(calls) == 2
