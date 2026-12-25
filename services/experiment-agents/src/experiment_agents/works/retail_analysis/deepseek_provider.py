"""DeepSeek 官方 API。密钥只在服务端请求头使用，报告记录仅保存用量和业务结果。"""

import http.client
import json
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from .generation import ProviderResult, encode, model_prompt

HOST = "api.deepseek.com"
MODEL = "deepseek-v4-pro"
BEIJING = timezone(timedelta(hours=8))


def request_body(stage, payload, correction):
    instructions, data = model_prompt(stage, payload, correction)
    return {
        "model": MODEL, "thinking": {"type": "disabled"}, "temperature": 0.1,
        "max_tokens": 256, "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": instructions},
            {"role": "user", "content": data},
        ],
    }


def usage_info(data):
    usage = data.get("usage") or {}
    hit = usage.get("prompt_cache_hit_tokens", 0)
    miss = usage.get("prompt_cache_miss_tokens", usage.get("prompt_tokens", 0) - hit)
    output = usage.get("completion_tokens", 0)
    stamp = datetime.fromtimestamp(data.get("created", time.time()), BEIJING)
    peak = stamp.weekday() < 5 and (9 <= stamp.hour < 12 or 14 <= stamp.hour < 18)
    # 官方高峰价格是闲时的两倍。法定节假日以平台账单为准。
    fee = (Decimal("0.15") * hit + Decimal("4.5") * miss + Decimal("13.5") * output)
    return {"model": data.get("model", MODEL), "input": hit + miss, "cached": hit,
            "output": output, "time": stamp.isoformat(), "peak": peak,
            "estimated_cny": float(fee * (2 if peak else 1) / 1000000) if usage else None}


def deepseek(stage, payload, correction, *, key, timeout):
    if not key:
        raise RuntimeError("DeepSeek 服务暂时不可用")
    body = encode(request_body(stage, payload, correction)).encode("utf-8")
    connection = http.client.HTTPSConnection(HOST, timeout=timeout)
    try:
        connection.request("POST", "/chat/completions", body, {
            "Content-Type": "application/json", "Authorization": "Bearer " + key,
        })
        response = connection.getresponse()
        if response.status != 200:
            messages = {401: "DeepSeek 密钥验证失败", 402: "DeepSeek 余额不足",
                        429: "DeepSeek 请求过于频繁，请稍后重试"}
            raise RuntimeError(messages.get(response.status, f"DeepSeek 请求失败（{response.status}）"))
        data = json.loads(response.read())
    except (OSError, http.client.HTTPException, ValueError):
        raise RuntimeError("DeepSeek 连接失败或超时，请稍后重试") from None
    finally:
        connection.close()

    output = None
    try:
        choice = data["choices"][0]
        if choice["finish_reason"] == "stop":
            output = json.loads(choice["message"]["content"])
    except (IndexError, KeyError, TypeError, ValueError):
        # 空白或截断的输出进入现有校验流程，保留这次调用的用量。
        output = None
    return ProviderResult(output, usage_info(data))
