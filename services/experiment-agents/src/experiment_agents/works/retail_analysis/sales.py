"""模拟门店日销售数据与周报、临时分析共用的计算规则。"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Optional

STORES = {"a": "甲店", "b": "乙店"}
PRODUCTS = {"gift": ("海味礼盒", "盒"), "squid": ("现烤鱿鱼丝", "千克")}
FIRST_DAY = date(2026, 11, 28)
LAST_DAY = date(2026, 12, 21)
DAY = timedelta(days=1)


@dataclass(frozen=True)
class Sale:
    quantity: int
    amount: int  # 模拟成交金额，单位为元


def days(start, end):
    return [start + offset * DAY for offset in range((end - start).days + 1)]


def demo_sales():
    """两家门店每天各有两条记录。周末销量较高，两次下降分别集中在不同商品。"""
    records = {}
    for day in days(FIRST_DAY, LAST_DAY):
        weekday = day.weekday()
        weight = (12, 12, 12, 12, 14, 18, 20)[weekday]
        gifts = weight * 3 // 2 if day < date(2026, 12, 7) else weight
        squid = weight * 3
        if day >= date(2026, 12, 14):
            squid = (36, 36, 36, 36, 26, 22, 18)[weekday]
        records[day, "a", "gift"] = Sale(gifts, gifts * 200)
        records[day, "a", "squid"] = Sale(weight * 2, weight * 200)
        records[day, "b", "gift"] = Sale(weight, weight * 200)
        records[day, "b", "squid"] = Sale(squid, squid * 100)
    return records


def week_ending_before(monday):
    if monday.weekday() != 0:
        raise ValueError("周报的生成日期应为周一")
    return monday - 7 * DAY, monday - DAY


def periods(start, end):
    if start > end:
        raise ValueError("开始日期不能晚于结束日期")
    if start < FIRST_DAY or end > LAST_DAY:
        raise ValueError("所选日期超出模拟数据范围")
    length = (end - start).days + 1
    shift = timedelta(weeks=(length + 6) // 7)
    return days(start, end), days(start - shift, end - shift)


def average(amount, quantity) -> Optional[Decimal]:
    return Decimal(amount) / quantity if quantity else None


def daily_changes(group):
    """只比较两期完整的同款商品，保留净额为零时的逐日变化。"""
    if not group["unit"] or not group["delta"] or "daily" not in group["current"]:
        return []
    return [
        {"date": now["date"], "quantity": now["quantity"] - old["quantity"],
         "amount": now["amount"] - old["amount"]}
        for now, old in zip(group["current"]["daily"], group["previous"]["daily"])
        if now["quantity"] != old["quantity"] or now["amount"] != old["amount"]
    ]


def has_change(group):
    return bool(group["unit"] and (any(group["delta"].values()) or daily_changes(group)))


def change_rates(group):
    return {key: round(value * 100 / group["previous"][key], 2)
            for key, value in group["delta"].items() if group["previous"][key]}


def price_volume(group):
    """先变销量再变均价。按分取整后用余额保证两项合计等于销售额差。"""
    delta = group["delta"]
    if not delta.get("quantity") or not delta.get("price"):
        return None
    volume = round(Decimal(delta["quantity"]) * Decimal(str(group["previous"]["price"])), 2)
    return {"quantity": volume, "price": Decimal(delta["amount"]) - volume}


def contributions(metrics):
    """仅在完整、同向的门店之间计算对区域差额的贡献。"""
    total = metrics["region"]["delta"].get("amount")
    if not total or any(metrics[key]["delta"].get("amount", 0) * total < 0 for key in STORES):
        return {}
    return {key: round(100 * metrics[key]["delta"]["amount"] / total, 1) for key in STORES}


def offsets(metrics):
    """按可比层级找抵消，避免跨层级重复归因。"""
    result = []
    for parent in ("region", *STORES):
        if not metrics[parent]["delta"]:
            continue
        keys = list(STORES) if parent == "region" else [f"{parent}.{p}" for p in PRODUCTS]
        up = [key for key in keys if metrics[key]["delta"]["amount"] > 0]
        down = [key for key in keys if metrics[key]["delta"]["amount"] < 0]
        if up and down:
            result.append({"parent": parent, "up": up, "down": down})
    return result


def summarize(records, dates, keys, unit):
    daily = []
    missing = []
    for day in dates:
        received = []
        for store, product in keys:
            row = records.get((day, store, product))
            if row is None:
                missing.append(f"{day} {STORES[store]} · {PRODUCTS[product][0]}")
            else:
                received.append(row)
        amount = sum(row.amount for row in received) if received else None
        quantity = sum(row.quantity for row in received) if unit and received else None
        daily.append({"date": day.isoformat(), "amount": amount, "quantity": quantity})
    amount = sum(row["amount"] for row in daily if row["amount"] is not None)
    quantity = sum(row["quantity"] or 0 for row in daily) if unit else None
    return {
        "amount": amount if any(row["amount"] is not None for row in daily) else None,
        "quantity": quantity,
        "price": average(amount, quantity),
        "missing": missing,
        "daily": daily,
    }


def compare(records, windows, keys, name, unit=None):
    current, previous = (summarize(records, dates, keys, unit) for dates in windows)
    delta = {}
    rate = None
    if not current["missing"] and not previous["missing"]:
        for metric in ("amount", "quantity", "price"):
            if current[metric] is not None and previous[metric] is not None:
                delta[metric] = current[metric] - previous[metric]
        if previous["amount"]:
            rate = Decimal(delta["amount"]) * 100 / previous["amount"]
    return {
        "name": name, "unit": unit, "current": current, "previous": previous,
        "delta": delta, "rate": rate,
    }


def analyze(records, start, end):
    windows = periods(start, end)
    all_keys = [(store, product) for store in STORES for product in PRODUCTS]
    metrics = {"region": compare(records, windows, all_keys, "区域合计")}
    for store, name in STORES.items():
        keys = [(store, product) for product in PRODUCTS]
        metrics[store] = compare(records, windows, keys, name)
        for product, (label, unit) in PRODUCTS.items():
            metrics[f"{store}.{product}"] = compare(
                records, windows, [(store, product)], f"{name} · {label}", unit
            )
    return metrics
