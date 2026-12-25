"""报告的分析、编排。两次调用分别接收分析发现和组件布局。"""

import json
from copy import deepcopy
from hashlib import sha256
from pathlib import Path

from .sales import (PRODUCTS, STORES, change_rates, contributions, daily_changes,
                   has_change, offsets, price_volume)

ROOT = Path(__file__).resolve().parent
SKILLS = ROOT / "skills"
METRICS = {"amount", "quantity", "price"}
DIRECTIONS = {"up", "down", "flat"}
COMPONENTS = {
    "stores": "region，至少一家可比较门店",
    "trend": "发现对应商品的逐日销量",
    "comparison": "同款商品的两期销售额、销量和均价",
    "action": "有核查建议的发现",
    "finding": "首要发现以外的结论",
    "evidence": "发现对应的两期指标和每日明细",
}
TITLES = {
    "stores": ["门店销售额", "门店销售额对比"],
    "trend": ["每日销量", "销量走势"],
    "comparison": ["两期对比", "量价对比"],
    "action": ["建议跟进", "优先核查"],
    "finding": ["经营发现", "补充发现"],
    "evidence": ["查看依据", "核对明细"],
}


def read_skill(directory, extra):
    instructions = (directory / "SKILL.md").read_text(encoding="utf-8")
    version = sha256((instructions + "\n" + extra).encode()).hexdigest()
    return {"instructions": instructions, "version": version}


def direction(value):
    if value == 0:
        return "flat"
    return "up" if value > 0 else "down"


def available_methods(metrics, rules):
    """仅提供与具体门店商品匹配的方法。缺数和无均价时跳过相关条件。"""
    methods = {}
    for method, rule in rules.items():
        conditions = rule["conditions"]
        if (not conditions or not conditions.keys() <= METRICS
                or not set(conditions.values()) <= DIRECTIONS
                or rule["product"] not in PRODUCTS
                or rule.get("daily") not in (None, "quantity")
                or not all(rule.get(key) for key in ("source", "title", "check", "fallback"))):
            raise ValueError(f"规则条件无效：{method}")
        for key, group in metrics.items():
            if key.split(".")[-1] != rule["product"] or group["unit"] != PRODUCTS[rule["product"]][1]:
                continue
            delta = group["delta"]
            if not all(name in delta and direction(delta[name]) == expected
                       for name, expected in conditions.items()):
                continue
            if rule.get("daily") and not has_daily_series(group):
                continue
            methods.setdefault(key, {})[method] = {
                name: value for name, value in rule.items() if name != "source"
            }
    return methods


def has_daily_series(group):
    current = group["current"]["daily"]
    previous = group["previous"]["daily"]
    return bool(current) and len(current) == len(previous) and all(
        day["quantity"] is not None for day in current + previous
    )


def check_finding(metrics, methods, choice):
    if not isinstance(choice, dict) or set(choice) != {"focus", "method", "evidence"}:
        raise ValueError("分析字段有误")
    focus, method, evidence = choice["focus"], choice["method"], choice["evidence"]
    if not isinstance(focus, str) or (method is not None and not isinstance(method, str)):
        raise ValueError("分析对象或方法编号有误")
    group = metrics.get(focus)
    if not group or not group["unit"] or not group["delta"] or not has_daily_series(group):
        raise ValueError("重点商品不存在或无法比较")
    for period in ("current", "previous"):
        if group[period]["missing"] or [day["date"] for day in group[period]["daily"]] != [
            day["date"] for day in metrics["region"][period]["daily"]
        ]:
            raise ValueError("证据日期不完整或与报告范围不符")
    if group["unit"] != PRODUCTS[focus.split(".")[-1]][1]:
        raise ValueError("商品单位不符")
    delta = group["delta"]
    changes = daily_changes(group)
    if not any(delta.values()) and not changes:
        raise ValueError("商品各项指标均持平，无需列为重点")
    if not isinstance(evidence, dict) or not evidence or not all(
        key in delta and direction(delta[key]) == value for key, value in evidence.items()
    ):
        raise ValueError("指标引用或变化方向有误")
    rule = methods.get(focus, {}).get(method)
    if method is not None and (not rule or not rule["conditions"].keys() <= evidence.keys()):
        raise ValueError("方法不适用或缺少必要证据")
    declines = [{"date": row["date"], "quantity": -row["quantity"]}
                for row in changes if row["quantity"] < 0]
    finding = {**choice, "action": rule, "changes": changes, "declines": declines,
               "rates": change_rates(group), "split": price_volume(group)}
    if declines:
        peak = max(row["quantity"] for row in declines)
        finding["peaks"] = [row["date"] for row in declines if row["quantity"] == peak]
        finding["peak"] = peak
        if all(row["quantity"] <= 0 for row in changes):
            finding["peak_share"] = round(100 * peak / -delta["quantity"], 1)
    finding["explains_total"] = (
        delta["amount"] != 0 and metrics["region"]["delta"].get("amount") == delta["amount"]
        and all(value["delta"].get("amount") == 0
                for key, value in metrics.items() if value["unit"] and key != focus)
    )
    return finding


def run_analysis(metrics, select, skill_dir=SKILLS / "retail-analysis"):
    """select 接收本次分析输入，返回按优先级排列的发现。"""
    raw = (skill_dir / "rules.json").read_text(encoding="utf-8")
    skill = read_skill(skill_dir, raw)
    methods = available_methods(metrics, json.loads(raw))
    inputs = deepcopy(metrics)
    for group in inputs.values():
        if not has_change(group):
            for period in ("current", "previous"):
                del group[period]["daily"]
    choices = select({**skill, "methods": deepcopy(methods), "metrics": inputs})
    if not isinstance(choices, list):
        raise ValueError("分析结果应为列表")
    findings = {}
    for choice in choices:
        finding = check_finding(metrics, methods, choice)
        if finding["focus"] in findings:
            raise ValueError("重复的经营发现")
        findings[finding["focus"]] = finding
    missing = [key for key, group in metrics.items()
               if has_change(group) and key not in findings]
    if missing:
        raise ValueError("缺少可比较的商品变化 " + "、".join(missing))
    primary = next(iter(findings), None)
    if primary:
        lead = findings[primary]
        amount = abs(metrics[primary]["delta"]["amount"])
        differences = [abs(metrics[key]["delta"]["amount"]) for key in findings]
        if amount and len(differences) > 1 and differences.count(amount) == 1 and amount == max(differences):
            lead["priority_reason"] = "销售额变化最大"
        elif len(differences) == 1 and amount:
            lead["priority_reason"] = "唯一出现销售额变化的可比商品"
        elif lead.get("peak_share") and len(lead["declines"]) < len(metrics[primary]["current"]["daily"]):
            lead["priority_reason"] = "减量集中在少数日期"
        elif lead["changes"] and not amount:
            lead["priority_reason"] = "两期合计持平，逐日表现有变化"
    return {
        "metrics": metrics, "stores": list(STORES), "findings": findings,
        "focus": primary, "analysis_version": skill["version"],
        "contributions": contributions(metrics), "offsets": offsets(metrics),
    }


def can_plot_trend(group):
    return (len(group["current"]["daily"]) > 1 and has_daily_series(group)
            and any(row["quantity"] for row in daily_changes(group)))


def action_groups(findings):
    """按优先级选最多两种核查方法，同种方法保留全部适用门店。"""
    groups = {}
    for key, finding in findings.items():
        if finding.get("action"):
            groups.setdefault(finding.get("method") or key, []).append(key)
    return list(groups.values())[:2]


def required_components(analysis):
    required = set()
    for key, finding in analysis["findings"].items():
        required.add(("evidence", key))
        if key != analysis["focus"]:
            required.add(("finding", key))
    for group in action_groups(analysis["findings"]):
        required.add(("action", group[0]))
    return required


def check_layout(analysis, layout):
    if (not isinstance(layout, dict) or set(layout) != {"summary_evidence", "rows"}
            or not isinstance(layout["summary_evidence"], bool) or not isinstance(layout["rows"], list)):
        raise ValueError("页面描述字段有误")
    findings = analysis["findings"]
    primary = analysis["focus"]
    required = required_components(analysis)
    seen = set()
    if layout["summary_evidence"]:
        if not primary:
            raise ValueError("没有首要发现可展开")
        seen.add(("evidence", primary))
    for row in layout["rows"]:
        if not isinstance(row, list) or len(row) not in (1, 2):
            raise ValueError("每行须为通栏或两个并排组件")
        for block in row:
            if not isinstance(block, dict) or not {"type", "ref"} <= block.keys() <= {"type", "ref", "title"}:
                raise ValueError("组件字段有误")
            kind, ref = block["type"], block["ref"]
            if not isinstance(kind, str) or not isinstance(ref, str):
                raise ValueError("组件类型或引用有误")
            if kind not in COMPONENTS or (kind, ref) in seen:
                raise ValueError("未知或重复组件")
            if "title" in block and block["title"] not in TITLES[kind]:
                raise ValueError("标题与组件不符")
            if kind == "stores":
                if ref != "region" or not any(analysis["metrics"][key]["delta"] for key in analysis["stores"]):
                    raise ValueError("没有可比较的门店或区域引用错误")
            elif ref not in findings:
                raise ValueError("组件引用与分析结果不符")
            elif kind == "trend":
                if not can_plot_trend(analysis["metrics"][ref]):
                    raise ValueError("缺少可比较的多日销量变化")
            elif kind == "comparison":
                if not analysis["metrics"][ref]["delta"]:
                    raise ValueError("缺少两期可比数据")
            elif (kind, ref) not in required:
                raise ValueError(f"组件与结论或建议冲突，请移除 {kind}({ref})")
            elif kind == "action" and ref != primary and ("finding", ref) not in seen:
                raise ValueError(f"请先展示 finding({ref})，再展示 action({ref})")
            seen.add((kind, ref))
    if not required <= seen:
        missing = "、".join(f"{kind}({ref})" for kind, ref in sorted(required - seen))
        raise ValueError("缺少结论、建议或依据 " + missing)
    if primary and not any((kind, primary) in seen for kind in ("trend", "comparison")):
        if ("stores", "region") not in seen or not analysis["metrics"][primary]["delta"]["amount"]:
            raise ValueError("首要发现缺少正文图表或两期对比")


def arrange_report(analysis, compose, skill_dir=SKILLS / "report-layout"):
    """独立编排可直接使用保存的分析结果，保留原分析版本。"""
    guide = (ROOT / "layout.md").read_text(encoding="utf-8")
    skill = read_skill(skill_dir, guide)
    layout = compose({**skill, "guide": guide, "analysis": deepcopy(analysis),
                      "components": COMPONENTS.copy(), "titles": deepcopy(TITLES)})
    check_layout(analysis, layout)
    return {**analysis, "layout": layout, "layout_version": skill["version"],
            "action_groups": action_groups(analysis["findings"])}
