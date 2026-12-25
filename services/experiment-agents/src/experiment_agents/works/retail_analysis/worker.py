"""队列只传编号。模型输入由服务器用模拟数据和规则重新计算。"""

import asyncio
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from vercel.queue import Message, Topic, send, subscribe

from . import store
from .deepseek_provider import deepseek
from .generation import encode, generate, simulate
from .sales import analyze, demo_sales

topic = Topic[dict[str, str]]("retail-analysis")
local_worker = ThreadPoolExecutor(max_workers=1)


def process(task_id):
    key = store.connection().get(store.index(task_id))
    if not key:
        return
    task = store.transition(key, task_id, "claim")
    if not task:
        return
    deadline = min(time.time() + 55, task["deadline"] - 3)
    attempts = []

    def provider(stage, payload, correction):
        if not store.connection().exists(key):
            raise RuntimeError("登录已结束")
        remaining = deadline - time.time()
        if remaining < 2:
            raise RuntimeError("生成服务超时，请重新提交")
        return deepseek(stage, payload, correction, key=os.getenv("RETAIL_DEEPSEEK_API_KEY"),
                        timeout=min(24, remaining))

    def record(attempt):
        attempts.append({k: attempt[k] for k in ("seconds", "usage") if k in attempt})

    try:
        metrics = analyze(demo_sales(), date.fromisoformat(task["start"]), date.fromisoformat(task["end"]))
        report = generate(metrics, provider if task["mode"] == "deepseek" else simulate, record)
        result = encode({"report": report, "attempts": attempts})
    except Exception as error:
        message = str(error) if isinstance(error, RuntimeError) else store.FAILURE
        store.transition(key, task_id, "failed", error=message)
    else:
        store.transition(key, task_id, "done", report=result)


@subscribe(topic=topic, max_concurrency=3, max_attempts=3, retry_after=5)
async def consume(message: Message[dict[str, str]]) -> None:
    task_id = message.payload["task_id"]
    if task_id.isascii() and task_id.isdigit() and len(task_id) == 15:
        await asyncio.to_thread(process, task_id)


async def publish(session, task_id):
    try:
        if not os.getenv("VERCEL") and os.getenv("RETAIL_LOCAL_WORKER") == "1":
            local_worker.submit(process, task_id)
            return
        async with asyncio.timeout(5):
            await send(topic, {"task_id": task_id}, idempotency_key=task_id, retention=120)
    except Exception:
        store.transition(store.owner(session), task_id, "publish_failed")
