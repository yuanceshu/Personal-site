"""同一套校验流程用于模拟、Codex 测试和本机控台。"""

import json
import time
from copy import deepcopy
from dataclasses import dataclass

from .build import action_groups, arrange_report, can_plot_trend, direction, run_analysis
from .sales import STORES, change_rates, contributions, daily_changes, has_change, offsets


@dataclass(frozen=True)
class ProviderResult:
    output: object
    usage: dict


def model_prompt(stage, payload, correction):
    task = "选择首要发现和待核查方法" if stage == "analysis" else "选择图表、依据位置和版式"
    instructions = (
        f"按本次 Skill {task}。程序已核对数据并生成全部必选内容。"
        "只返回一个 JSON 对象，键与 options 完全一致，每个值为从 1 开始的整数序号。"
        "只回答本次列出的选项。若选项为空，返回空对象。"
    )
    if stage == "analysis":
        instructions += "候选按销售额绝对差额降序排列。无特殊优先条件时选第一项。"
    if correction:
        instructions += "仅修正列出的错误，已确认的选择由程序保留。"
    return instructions, encode({"input": payload, "correction": correction})


def simulate(stage, payload, correction):
    """默认选用每个问题的第一项。"""
    return {key: 1 for key in payload["options"]}


def select_findings(payload, choose):
    metrics = payload["metrics"]
    methods = payload["methods"]
    keys = sorted(
        (key for key, group in metrics.items() if has_change(group)),
        key=lambda key: abs(metrics[key]["delta"]["amount"]), reverse=True,
    )
    candidates = []
    shares = contributions(metrics)
    for key in ("region", *STORES):
        group = metrics[key]
        candidates.append({
            "范围": "区域" if key == "region" else "门店", "名称": group["name"],
            "两期销售额": [group[p]["amount"] for p in ("previous", "current")],
            "销售额差": group["delta"].get("amount"), "变化率%": change_rates(group).get("amount"),
            "占区域差额%": shares.get(key), "可比": bool(group["delta"]),
        })
    for pair in offsets(metrics):
        candidates.append({"抵消范围": metrics[pair["parent"]]["name"],
                           "增加": [metrics[k]["name"] for k in pair["up"]],
                           "减少": [metrics[k]["name"] for k in pair["down"]]})
    products = []
    options = {}
    for index, key in enumerate(keys, 1):
        group = metrics[key]
        changes = daily_changes(group)
        declines = [row for row in changes if row["quantity"] < 0]
        products.append({
            "商品": group["name"], "单位": group["unit"], "差额": group["delta"],
            "对比期销售额": group["previous"]["amount"], "对比期销量": group["previous"]["quantity"],
            "变化率%": change_rates(group), "变化天数": len(changes),
            "减量天数": len(declines),
            "最大减量": max((-row["quantity"] for row in declines), default=0),
            "减量日期": [row["date"] for row in declines],
            "可用核查": [rule["title"] for rule in methods.get(key, {}).values()],
        })
        if len(methods.get(key, {})) > 1:
            options[f"method_{index}"] = products[-1]["可用核查"]
    if len(keys) > 1:
        options["priority"] = [item["商品"] for item in products]
    decisions = choose(payload, candidates + products, options) if options else {}
    choices = []
    for index, key in enumerate(keys, 1):
        applicable = list(methods.get(key, {}))
        method = applicable[decisions.get(f"method_{index}", 1) - 1] if applicable else None
        choices.append({"focus": key, "method": method,
                        "evidence": {k: direction(v) for k, v in metrics[key]["delta"].items()}})
    if "priority" in decisions:
        choices.insert(0, choices.pop(decisions["priority"] - 1))
    return choices


def select_layout(payload, choose):
    analysis = payload["analysis"]
    findings = analysis["findings"]
    primary = analysis["focus"]
    if not primary:
        return {"summary_evidence": False, "rows": []}
    metrics = analysis["metrics"]
    stores = any(metrics[key]["delta"].get("amount") for key in analysis["stores"])
    trends = [key for key in findings if can_plot_trend(metrics[key])]
    options = {"evidence": ["首屏展开入口", "商品分析之后"],
               "width": ["相关组件并排", "全部通栏"]}
    if stores and trends:
        options["chart"] = ["门店差额优先，再看商品变化", "商品走势优先，再看门店差额"]
    else:
        options["chart"] = ["两期对比", "量价对比"]
    secondary = [key for key in findings if key != primary]
    if len(secondary) > 1:
        options["next"] = [metrics[key]["name"] for key in secondary]
    context = [{"商品": metrics[key]["name"], "销售额差": metrics[key]["delta"]["amount"],
                "销量差": metrics[key]["delta"]["quantity"], "均价差": metrics[key]["delta"].get("price"),
                "减量日期": [day["date"] for day in item.get("declines", [])],
                "最大减量": item.get("peak"), "峰值日期": item.get("peaks"),
                "建议": item["action"]["title"] if item["action"] else None}
               for key, item in findings.items()]
    decisions = choose(payload, context, options)
    timing_first = bool(stores and trends and decisions["chart"] == 2)
    if "next" in decisions:
        secondary.insert(0, secondary.pop(decisions["next"] - 1))
    summary = decisions["evidence"] == 1
    rows = []
    width = 2 if decisions["width"] == 1 else 1
    store_row = [{"type": "stores", "ref": "region"}]
    if stores and not timing_first:
        rows.append(store_row)
    for key in [primary, *secondary]:
        group = metrics[key]
        blocks = []
        if key != primary:
            blocks.append({"type": "finding", "ref": key, "title": "补充发现" if timing_first else "经营发现"})
        if key in trends:
            blocks.append({"type": "trend", "ref": key, "title": "销量走势" if timing_first else "每日销量"})
        if key not in trends or group["delta"].get("price"):
            title = "量价对比" if group["delta"].get("price") or decisions["chart"] == 2 else "两期对比"
            blocks.append({"type": "comparison", "ref": key, "title": title})
        for start in range(0, len(blocks), width):
            rows.append(blocks[start:start + width])
        if key != primary or not summary:
            rows.append([{"type": "evidence", "ref": key}])
    if timing_first:
        rows.append(store_row)
    actions = [{"type": "action", "ref": group[0]} for group in action_groups(findings)]
    for start in range(0, len(actions), width):
        rows.append(actions[start:start + width])
    return {"summary_evidence": summary, "rows": rows}


def generate(metrics, provider, record, analysis_skill=None, layout_skill=None):
    """两阶段共享一次修正机会，只重问缺失或错误的选择。"""
    repaired = False

    def stage(name, process, select, data, skill):
        def choose(source, context, options):
            nonlocal repaired
            decisions = {}
            correction = None
            pending = options
            while True:
                payload = {"instructions": source["instructions"], "version": source["version"],
                           "context": context, "options": pending}
                attempt = {"stage": name, "input": deepcopy(payload), "correction": correction}
                started = time.monotonic()
                try:
                    result = provider(name, payload, correction)
                except Exception as error:
                    attempt["seconds"] = round(time.monotonic() - started, 3)
                    attempt["error"] = str(error) if isinstance(error, RuntimeError) else "服务调用失败"
                    record(attempt)
                    raise
                attempt["seconds"] = round(time.monotonic() - started, 3)
                if isinstance(result, ProviderResult):
                    attempt["usage"] = result.usage
                    result = result.output
                attempt["output"] = result
                if not isinstance(result, dict):
                    result = {}
                invalid = {}
                for key, choices in pending.items():
                    value = result.get(key)
                    if type(value) is int and 1 <= value <= len(choices):
                        decisions[key] = value
                    else:
                        invalid[key] = choices
                extra = sorted(result.keys() - pending.keys())
                if not invalid and not extra:
                    record(attempt)
                    return decisions
                errors = [f"{key} 缺失或超出 1–{len(choices)}" for key, choices in invalid.items()]
                if extra:
                    errors.append("移除多余字段 " + "、".join(extra))
                attempt["error"] = "、".join(errors)
                record(attempt)
                if repaired:
                    raise ValueError(attempt["error"])
                repaired = True
                pending = invalid
                correction = {"error": attempt["error"], "accepted": decisions.copy()}
        return process(data, lambda source: select(source, choose), **({"skill_dir": skill} if skill else {}))

    analysis = stage("analysis", run_analysis, select_findings, metrics, analysis_skill)
    return stage("layout", arrange_report, select_layout, analysis, layout_skill)


def encode(value):
    return json.dumps(value, ensure_ascii=False, default=float, allow_nan=False)
