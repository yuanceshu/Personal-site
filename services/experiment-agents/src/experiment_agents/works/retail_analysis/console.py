import json
import os
import secrets
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlencode

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from itsdangerous import BadSignature, URLSafeTimedSerializer
from jinja2 import Environment, FileSystemLoader, select_autoescape
from redis.exceptions import RedisError

from . import store, worker
from .sales import FIRST_DAY, LAST_DAY, STORES, periods
from .schemas import ConsoleRequest

BASE = "/works/demos/retail-analysis"
ROOT = Path(__file__).parent
router = APIRouter()
templates = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=select_autoescape())


def number(value):
    if value is None:
        return "—"
    if 0 < abs(value) < 0.005:
        return "不足 0.01" if value > 0 else "减少不足 0.01"
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def coverage(period):
    """区分有记录的日期和全部商品都到齐的日期。"""
    days = period["daily"]
    missing_days = {row.split(" ", 1)[0] for row in period["missing"]}
    received = sum(day["amount"] is not None for day in days)
    complete = len(days) - len(missing_days)
    return f"收到 {received}/{len(days)} 天，完整 {complete}/{len(days)} 天"


def date_range(dates):
    """连续日期压缩为区间，分散日期逐个列出。"""
    days = [date.fromisoformat(day) for day in dates]
    if len(days) > 1 and (days[-1] - days[0]).days == len(days) - 1:
        return f"{dates[0][5:]} 至 {dates[-1][5:]}"
    return "、".join(day[5:] for day in dates)


def span(daily):
    return f"{daily[0]['date']} 至 {daily[-1]['date']}"


templates.filters.update(number=number, coverage=coverage, date_range=date_range, span=span)

STATUS = {"queued": "等待处理", "running": "生成中", "done": "已完成", "failed": "生成失败"}
SOURCES = {"simulation": "模拟分析", "deepseek": "DeepSeek V4 Pro"}


def comparison(start, end):
    try:
        if not start or not end:
            return "请填写有效的起止日期", False, False
        current, previous = periods(date.fromisoformat(start), date.fromisoformat(end))
    except ValueError as error:
        message = str(error) if "日期" in str(error) else "请填写有效的起止日期"
        return message, False, False
    message = f"对比周期：{previous[0]} 至 {previous[-1]}"
    if previous[0] < FIRST_DAY:
        message += " · 对比期数据不全，受影响项暂不对比，将仅生成本期简报。"
        earliest = FIRST_DAY + (current[0] - previous[0])
        if earliest + timedelta(days=len(current) - 1) <= LAST_DAY:
            message += f" 同天数完整对比可从 {earliest} 起选。"
        else:
            message += " 可适当缩短区间以获取完整对比。"
    return message, True, previous[0] < FIRST_DAY




def weekly_reports():
    data = json.loads((ROOT / "weekly.json").read_text())
    return {
        week: {key: {"metrics": item["metrics"], **version} for key, version in item["versions"].items()}
        for week, item in data.items()
    }


WEEKS = weekly_reports()


def signer():
    return URLSafeTimedSerializer(os.environ["EXPERIMENT_AGENT_TOKEN"], salt="retail-analysis")


def render(name, **context):
    html = templates.get_template(name + ".html").render(
        brand="水一方", area="大连区域", scope="海味零食门店 · " + "、".join(STORES.values()),
        base=BASE, status=STATUS, sources=SOURCES, config={"CODEX_ENABLED": False, "DEEPSEEK_ENABLED": True},
        request=SimpleNamespace(endpoint={"home": "index", "task": "task_page"}.get(name)),
        **context,
    )
    return HTMLResponse(html)


def redirect(path, code=303):
    return RedirectResponse(BASE + path, code)


def retry_url(start, end, mode, expired=False):
    params = dict(start=start, end=end, mode=mode)
    if expired:
        params["expired"] = "1"
    return "/?" + urlencode(params) + "#analysis"


def home(data, history):
    latest = next(iter(next(iter(WEEKS.values())).values()))
    daily = latest["metrics"]["region"]["current"]["daily"]
    start, end = data.start or daily[0]["date"], data.end or daily[-1]["date"]
    message, valid, brief = comparison(start, end)
    modes = ["simulation"]
    if os.getenv("RETAIL_DEEPSEEK_API_KEY"):
        modes.append("deepseek")
    mode = data.mode or modes[-1]
    token = signer().dumps([store.owner(data.session), secrets.token_urlsafe(24)])
    return render(
        "home", latest=latest, weeks=WEEKS, recent=history, start=start, end=end,
        message=message, valid=valid, brief=brief, first=FIRST_DAY, last=LAST_DAY,
        token=token, modes=modes, mode=mode,
        messages=["登录状态已变更，请确认日期和分析方式后重新提交。"] if data.expired else [],
    )


def weekly(data):
    reports = {week: next(iter(items.values())) for week, items in WEEKS.items()}
    selected = data.week or next(iter(reports))
    if selected not in reports:
        raise HTTPException(404)
    versions = WEEKS[selected]
    revision = data.revision or next(iter(versions))
    if revision not in versions:
        raise HTTPException(404)
    report = versions[revision]
    return render("report", reports=reports, selected=selected, report=report,
                  region=report["metrics"]["region"], versions=versions, revision=revision, source="常规周报")


def task_page(history, task_id):
    task = next((item for item in history if item["id"] == task_id), None)
    if not task:
        raise HTTPException(404)
    if task["status"] != "done":
        retry = retry_url(task["start"], task["end"], task["mode"])
        return render("task", task=task, retry_url=BASE + retry)
    result = store.read_report(task_id)
    if not result:
        raise HTTPException(404)
    report = result["report"]
    attempts = result["attempts"] if task["mode"] == "deepseek" else []
    usage = [attempt["usage"] for attempt in attempts if "usage" in attempt]
    fee = sum(item["estimated_cny"] for item in usage) if usage and all(
        item["estimated_cny"] is not None for item in usage
    ) else None
    return render(
        "report", report=report, region=report["metrics"]["region"],
        reports={}, versions={}, temporary=True, source=SOURCES[task["mode"]],
        usage=usage, fee=fee, elapsed=sum(attempt["seconds"] for attempt in attempts),
    )


async def submit(data):
    try:
        owner, _ = signer().loads(data.token, max_age=store.TTL)
    except BadSignature:
        raise HTTPException(400) from None
    if owner != store.owner(data.session):
        return redirect(retry_url(data.start, data.end, data.mode, True))
    if (data.mode not in ("deepseek", "simulation") or
            data.mode == "deepseek" and not os.getenv("RETAIL_DEEPSEEK_API_KEY") or
            not comparison(data.start, data.end)[1]):
        return redirect(retry_url(data.start, data.end, data.mode))
    state, *ids = store.submit(data.session, data.token, data.start, data.end, data.mode, data.client)
    if state == "expired":
        return redirect(retry_url(data.start, data.end, data.mode, True))
    if not ids:
        raise HTTPException(429)
    task_id = ids[0]
    if state == "queued":
        await worker.publish(data.session, task_id)
    return redirect("/tasks/" + task_id)


def login(data):
    if data.session:
        store.logout(data.session)
    session = secrets.token_urlsafe(32)
    store.login(session)
    try:
        destination = signer().loads(data.destination, max_age=900)
    except BadSignature:
        destination = "/"
    result = redirect(destination)
    result.headers["x-retail-session"] = session
    result.headers["x-retail-destination"] = "clear"
    return result


def require_login(data):
    path = "/"
    if data.action == "weekly":
        path = "/weekly?" + urlencode({"week": data.week, "revision": data.revision})
    elif data.action == "task":
        path = "/tasks/" + data.task_id
    elif data.action == "submit":
        path = retry_url(data.start, data.end, data.mode, True)
    elif data.action == "index":
        params = {k: v for k, v in data.model_dump(include={"start", "end", "mode"}).items() if v}
        path = "/?" + urlencode(params) if params else "/"
    result = redirect("/login", 302)
    result.headers["x-retail-destination"] = signer().dumps(path)
    return result


@router.post("/works/retail-analysis")
async def console(data: ConsoleRequest) -> Response:
    try:
        if data.action == "logout":
            if data.session:
                store.logout(data.session)
            result = redirect("/login")
            result.headers["x-retail-session"] = "clear"
            result.headers["x-retail-destination"] = "clear"
            return result
        if data.action == "login" and data.login:
            return login(data)
        history = store.history(data.session) if data.session else None
        if data.action == "login":
            return redirect("/", 302) if history is not None else render("login")
        if history is None:
            return require_login(data)
        if data.action == "comparison":
            message, valid, brief = comparison(data.start, data.end)
            return JSONResponse({"message": message, "valid": valid, "brief": brief})
        if data.action == "submit":
            return await submit(data)
        if data.action == "task":
            return task_page(history, data.task_id)
        if data.action == "weekly" or data.week or data.revision:
            return weekly(data)
        return home(data, history)
    except (RedisError, KeyError, ValueError):
        raise HTTPException(503, store.FAILURE) from None
