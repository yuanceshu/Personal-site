"""Redis 会话只保存本次登录的复盘。任务映射只供队列消费者定位会话。"""

import hashlib
import json
import os
import secrets
import time
from datetime import datetime, timezone
from functools import lru_cache

from redis import Redis
from redis.backoff import NoBackoff
from redis.retry import Retry

from .generation import encode

TTL = 43200
TIMEOUT = 90
FAILURE = "生成服务暂时不可用"
LIMIT = "生成请求过于频繁，请稍后重试"


@lru_cache
def connection():
    url = os.environ["RETAIL_REDIS_URL"]
    if os.getenv("VERCEL") and not url.startswith("rediss://"):
        raise RuntimeError("Redis requires TLS")
    return Redis.from_url(
        url, decode_responses=True, socket_timeout=3, socket_connect_timeout=3,
        retry=Retry(NoBackoff(), 0),
    )


def prefix():
    return "retail:" + os.getenv("VERCEL_ENV", "development") + ":"


def owner(session):
    return prefix() + "session:" + hashlib.sha256(session.encode()).hexdigest()


def index(task_id):
    return prefix() + "task:" + task_id


def login(session):
    connection().set(owner(session), "[]", ex=TTL)


def logout(session):
    # 删除会话即撤销所有访问。消费者在领取和写回时都必须验证会话键。
    connection().eval("""
        local raw = redis.call('GET', KEYS[1])
        if not raw then return end
        redis.call('DEL', KEYS[1])
        for _, task in ipairs(cjson.decode(raw)) do
            redis.call('DEL', ARGV[1] .. task.id, ARGV[2] .. task.id)
        end
    """, 1, owner(session), prefix() + "task:", prefix() + "report:")


def history(session):
    raw = connection().get(owner(session))
    if raw is None:
        return None
    tasks = json.loads(raw)
    for task in tasks:
        if task["status"] in ("queued", "running") and task["deadline"] <= time.time():
            transition(owner(session), task["id"], "timeout")
            task.update(status="failed", error="生成服务超时，请重新提交")
    return tasks


def submit(session, token, start, end, mode, client):
    task_id = str(10**14 + secrets.randbelow(9 * 10**14))
    task = dict(id=task_id, start=start, end=end, mode=mode, status="queued",
                deadline=int(time.time()) + TIMEOUT, nonce=hashlib.sha256(token.encode()).hexdigest())
    now = datetime.now(timezone.utc)
    daily = prefix() + "daily:" + now.strftime("%Y%m%d")
    monthly = prefix() + "monthly:" + now.strftime("%Y%m")
    # 单次提交预留轮询、状态转换和退出清理的命令量。按 UTC 日约束模型请求。
    result = connection().eval("""
        local raw = redis.call('GET', KEYS[1])
        if not raw then return {'expired'} end
        local tasks = cjson.decode(raw)
        local new = cjson.decode(ARGV[1])
        for _, task in ipairs(tasks) do
            if task.nonce == new.nonce then return {'duplicate', task.id} end
        end
        if #tasks >= 24 then return {'limit'} end
        if redis.call('EXISTS', KEYS[2]) == 1 then return {'collision'} end
        local function count(key, ttl, cost)
            local n = redis.call('INCRBY', key, cost)
            if n == cost then redis.call('EXPIRE', key, ttl) end
            return n
        end
        if count(KEYS[3], 86400, 1) > 60 or count(KEYS[4], 3600, 1) > 12
            or count(KEYS[5], 2678400, 160) > 300000
            or (new.mode == 'deepseek' and count(KEYS[6], 86400, 1) > 15) then
            new.status = 'failed'
            new.error = ARGV[2]
        end
        table.insert(tasks, 1, new)
        redis.call('SET', KEYS[1], cjson.encode(tasks), 'KEEPTTL')
        if new.status == 'queued' then
            redis.call('SET', KEYS[2], KEYS[1], 'EX', 120)
        end
        return {new.status, new.id}
    """, 6, owner(session), index(task_id), daily, prefix() + "hour:" + client,
        monthly, daily + ":deepseek", encode(task), LIMIT)
    return result


def transition(key, task_id, action, *, report="", error=FAILURE):
    """原子领取和收尾。重复投递、已退出或已超时的任务不能重新启动。"""
    raw = connection().eval("""
        local raw = redis.call('GET', KEYS[1])
        if not raw then return end
        local tasks = cjson.decode(raw)
        local action = ARGV[2]
        for _, task in ipairs(tasks) do
            if task.id == ARGV[1] then
                local status = task.status
                if status ~= 'queued' and status ~= 'running' then return end
                if task.deadline <= tonumber(ARGV[3]) then
                    task.status = 'failed'
                    task.error = '生成服务超时，请重新提交'
                elseif action == 'claim' and status == 'queued' then
                    task.status = 'running'
                elseif action == 'done' and status == 'running' then
                    redis.call('SET', KEYS[2], ARGV[4], 'EX', redis.call('TTL', KEYS[1]))
                    task.status = 'done'
                elseif action == 'failed' and status == 'running'
                    or action == 'publish_failed' and status == 'queued' then
                    task.status = 'failed'
                    task.error = ARGV[5]
                else return end
                redis.call('SET', KEYS[1], cjson.encode(tasks), 'KEEPTTL')
                if task.status ~= 'running' then redis.call('DEL', KEYS[3]) end
                if task.status == 'running' then return cjson.encode(task) end
                return
            end
        end
    """, 3, key, prefix() + "report:" + task_id, index(task_id), task_id,
        action, int(time.time()), report, error)
    return json.loads(raw) if raw else None


def read_report(task_id):
    raw = connection().get(prefix() + "report:" + task_id)
    return json.loads(raw) if raw else None
