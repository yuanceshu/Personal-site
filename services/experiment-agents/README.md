# 实验作品服务

当前实现 AI 场景诊断工作台、岛见行程理解、食智助手、林泉景区伴游、琴台票务双端工具 Agent、明川医院就医助手和云川财务智能体。工作台、岛见、林泉和医疗 Demo 使用显式模型调用；食智助手、琴台票务和财务助手使用 Agno 工具 Agent。没有业务数据库、账号或任务队列。医疗 Demo 的业务 Tool、Safety 和状态机留在主站，实验服务只根据结构化证据润色回答。

## 本地启动

需要 Python 3.12、uv，以及主站现有 Node 环境。从本目录执行：

```bash
uv sync --dev
# 仅首次创建；已有 .env 时不要覆盖
cp .env.example .env
# 在本地编辑 .env 后启动
uv run uvicorn experiment_agents.app:app --host 127.0.0.1 --port 8002 --no-access-log
```

| 配置 | 用途 |
|---|---|
| `EXPERIMENT_AGENT_TOKEN` | 本服务独立随机凭据，与主站同名变量一致 |
| `LLM_BASE_URL` | OpenAI-compatible API 基础地址，通常包括供应商要求的 `/v1` |
| `LLM_API_KEY` | 供应商密钥，只保存在本服务 |
| `LLM_MODEL` | 供应商实际支持的模型名称 |
| `LLM_TIMEOUT_SECONDS` | 单次模型调用超时，默认 30 秒，范围 1–45 秒 |

在 `apps/main/.env.local` 添加 `EXPERIMENT_AGENT_URL=http://127.0.0.1:8002` 和同一 `EXPERIMENT_AGENT_TOKEN`，然后重启主站。不要改动其他作品现有环境变量，不复制静眠森凭据。

当前本机已配置 MiniMax-M3 用于真实联调；没有配置模型时，自定义需求返回服务不可用。三个前端预设案例无需启动本服务即可体验；预设案例修改正文或理解字段后走真实接口，不能当作实时模型效果。

## 水一方经营分析助手

主站通过 `POST /works/retail-analysis` 请求控台页面和日期校验。实验服务从模拟数据生成复盘，使用 `RETAIL_REDIS_URL` 存储登录状态和任务，使用 `RETAIL_DEEPSEEK_API_KEY` 调用 DeepSeek V4 Pro。未配置模型密钥时只提供模拟分析。两个变量均在服务端，独立于其他作品的 `LLM_*` 和 `KV_*`。

本地连接回环地址的 Redis，设置 `RETAIL_LOCAL_WORKER=1` 后启动服务即可在进程内执行任务。Vercel 使用 `pyproject.toml` 中声明的私有队列消费者，消息只包含任务编号。预览和生产使用各自的环境前缀。退出清理历史，未退出会话在 12 小时后过期。任务超过 90 秒按失败处理。每环境每日最多 60 份复盘，其中最多 15 份实时分析。每来源每小时最多 12 份，每次登录最多 24 份。

## Vercel Preview

Vercel Project 的 Root Directory 设为 `services/experiment-agents`。根 `app.py` 是 FastAPI 入口，`vercel.json` 固定 Singapore 区域和 75 秒 Function 上限；水一方使用独立 Redis 和 Vercel Queues。

当前已在 `main` 对应的 Production 和 Preview 配置；下次新项目仍建议先部署 Preview，再决定是否发布 Production：

```text
EXPERIMENT_AGENT_TOKEN=与主站 Preview 完全一致的独立凭据
LLM_BASE_URL=https://api.minimaxi.com/v1
LLM_API_KEY=服务端模型密钥
LLM_MODEL=MiniMax-M3
LLM_TIMEOUT_SECONDS=45
```

实验服务部署完成后，在 Root Directory 为 `apps/main` 的主站 Project 中为同一环境配置：

```text
EXPERIMENT_AGENT_URL=实验服务的稳定 Preview URL
EXPERIMENT_AGENT_TOKEN=与实验服务 Preview 完全一致的凭据
```

环境变量新增或修改后必须重新部署对应环境才会生效。浏览器不得获得上述 Token 或模型密钥；主站只通过服务端 API 代理调用实验服务。当前公开 Preview/Production 没有分布式限流，URL 泄露或公开页面使用可能产生真实模型费用。实际部署步骤和验收结果见[部署操作记录](../../docs/部署记录/AI场景诊断工作台部署与上线操作记录_2026-09-14.md)。

## 接口与职责

- `GET /healthz`：公开、仅返回状态。
- `POST /works/ai-solution-lab/generate`：Bearer 凭据必需，请求最多 32 KiB。
- `POST /works/island-travel/chat`：独立行程理解契约，同样要求 Bearer 和 32 KiB 上限；不接收或处理订单、乘客身份、票价和支付。
- `POST /works/restaurant-ai/chat`：三类餐饮 Agent 共用的受限入口，返回安全状态与最终结果的 SSE；只读虚构资料，操作仅生成演示草案。
- `GET /works/restaurant-ai/status`：同样需要 Bearer Token，仅返回实时模型配置是否齐备，供页面切换样例模式。
- `POST /works/linquan/chat`：受限回答解释入口；路线、活动、服务和业务 Tool 已由主站确定性执行，服务只依据结构化结果润色回答。
- `POST /works/qintai-ticketing/chat`：顾客购票侧受限入口，返回安全状态与最终结果的 SSE；模型只在请求投影上工作，锁座等写操作由主站浏览器确定性执行。
- `POST /works/qintai-ticketing/merchant`：运营工作台受限入口，契约与上一条相同；改价、补货与活动只产出待确认提案，不直接写穿库存。
- `GET /works/qintai-ticketing/status`：受限状态探测，仅返回实时模型配置是否齐备。
- `POST /works/finance-assistant/chat`：Agno 财务 Agent 入口；六个 Finance Tool 通过主站服务端内部接口执行，服务不保存财务数据或会话。
- `POST /works/medical-ai/chat`：受限医疗回答解释入口；主站已确定性执行就医状态、Tool、Safety、知识和报告逻辑，服务不执行医疗业务动作、不提供诊断。
- 无公开 OpenAPI、管理或任意模型执行接口。
- `analyze` 输入 `{stage,input}`，输出需求 `Brief`。
- `diagnose` 输入 `{stage,brief,selectedCapabilities}`，输出 `Diagnosis`；非空能力选择必须严格保留。
- `plan` 输入 `{stage,brief,diagnosis}`，输出 `Prototype`。
- 正常响应 `{stage,mode:"live",data}`；仅规划阶段允许 `mode:"fallback"`，其依据必须是有效诊断。

权威结构在 `src/experiment_agents/works/ai_solution_lab/schemas.py`；提示词、阶段调用和修复在 `workflow.py`；模板区域、能力映射及数据引用等业务检查在 `domain.py`。浏览器和 Next.js 不提交提示词或输出 Schema。

客户端每阶段独立调用。模型输出最多 4,500 tokens，SDK 内建重试关闭，并请求 JSON object 模式；兼容 MiniMax 的 `<think>` 包装后再校验。诊断提示会限定当前场景允许的能力 ID。只有结构或业务校验错误可修复一次。网络失败不再盲目重试；理解和诊断失败报错，规划失败可标注规则草稿。用户断开连接时取消执行，不继续修复或兜底。模型原文、用户需求和凭据不写入日志。

## 预算与上线边界

当前是**本地验证预算**，不是已验证的生产参数：单次调用最多 45 秒（流程外层另加 1 秒保护）；Python 阶段上限 65 秒；Next.js 代理 70 秒；Next.js `maxDuration=75`。结构或语义错误仍最多修复一次，但整条阶段预算优先于第二次尝试。一次完整生成共三个阶段，阶段间等待用户确认不计入服务执行。调整其中一项时应同步检查整个链路。

本地已配置真实供应商，但样本仍不足以推断稳定的生产速度、成本或质量。上线前需逐阶段记录耗时、修复次数、兜底率、业务一致性与方案质量，验证部署平台支持执行时限并配置调用限额、HTTPS 和 Preview/Production 独立凭据。本地服务没有分布式限流，不能据此宣称已经具备公网发布条件。

## 验证

```bash
uv run pytest -q
uv lock --check
# 在 apps/main 执行
npm run test:lab
npm run test:lab:browser  # 先在 localhost:3000 启动主站；使用本机 Chrome
```

两端读取 `tests/fixtures/contracts.json` 的同一批正反例；后端还验证模型成功、非法 JSON、语义不一致、一次修复、修复失败、超时、断连、主动取消、鉴权和缺配置。SDK 测试通过 HTTP transport 替身检查真实客户端请求格式，不连接供应商。

需要复核生产构建下的本地 HTTP 链路时，可运行 `uv run python tests/stub_server.py`（仅绑定 127.0.0.1:8002），并在主站执行：

```bash
npm run build
EXPERIMENT_AGENT_URL=http://127.0.0.1:8002 EXPERIMENT_AGENT_TOKEN=local-test-only npm run start -- --port 3100
```

这个入口使用公开的测试凭据，只返回固定经营分析结果；仅用于验证浏览器 → Next.js → FastAPI → 模型替身，不用于质量评估或公开部署。普通本地预览使用 3000 端口，避免误把替身当真实服务。

## 岛见接口（本地已验证，未部署）

契约及提示词位于 `works/island_travel/`。单次显式模型调用，不自动重试、不返回伪造业务数据；模型预算沿用 1–45 秒，接口外层48秒，Next.js代理50秒、Function60秒。结构错误502，缺配置503，超时504；客户端断开时取消当前调用。浏览器只发送行程与最近16条对话，FAQ、班次和交易由前端程序处理。

岛见主站代理新增 Redis REST 原子限流（每IP每600秒10次），只保存带盐IP摘要和过期计数，不存订单或聊天；此配置不自动覆盖工作台接口。当前公网未部署此版本，也未创建计数资源。原有工作台的公网限流风险仍按上文记录，不能把岛见本地检查当作全服务已完成生产防护。

## 供暖服务 Agent

POST /works/heating/chat 复用本服务 Agno/OpenAIChat 与 MiniMax，隔离在 works/heating。仅由主站服务端代理调用，需既有Bearer、X-Heating-Tool-Url、X-Heating-Action-Url和签名X-Heating-Context。身份/运行委托每次回调复核，模型不能指定userId或自行确认。

最新方案是页面临时模拟，不使用数据库。主站提供不透明demoState，HeatingProxy只在本次对话内持有；每次Tool通过JSON请求传递并接收更新包，asyncio锁串行化工具，避免并行分支覆盖。包不进入模型提示词、对话历史、Card业务结果或日志，只随内部final SSE交还主站校验。供暖请求体上限512000字节适配该字段，其他Demo的32768字节边界不变。Python不解密状态包、不复制金额/材料/状态规则，不跨请求保存状态。

Agent只查询与生成待确认提案，原TS规则继续执行用户confirm操作。respond选择追问/展示；答复以Tool证据为准，模型自由陈述丢弃。材料内容不发送模型。MiniMax-M3在本模块单独关闭thinking，其他Demo配置不变。工具失败或模型失败不编造成功，页面保留最后有效状态。

聊天式H5使用final中的replyMode与focus（houseIds、billIds、applicationIds、invoiceIds）按本轮需求展示卡片。模型引用先限定在可信Tool与当前住户记录内，定向Tool可以补齐实际引用，主站仍独立复核所有引用范围。初始query_records不直接展示全部记录，回复不输出内部接口名或编号。加载更新后的供暖模块即可复用原配置，不需要新服务或数据库。供暖respond工具现在还声明本轮intent，服务据此与可信房屋记录补齐选房展示；仅输出文字而未完成工具链时，在48秒总时限内条件续办一次，仍未完成则明确标记degraded，保留已核实结果和待确认提案，并提示继续查询或重试；已确认的操作无需重复确认。提案工具因材料缺失等确定性业务校验而停止时，直接展示工具拒绝原因，不作为模型未完成再次调用。未完成诊断只记录原因类别、耗时和工具数量，不记录提示词、业务数据或上游错误正文。材料引导改为点击“模拟提交”登记预设元数据，模型仍须查询实际记录；主站与既有实验服务应同步加载本轮供暖代码。

供暖回调12秒、模型流程48秒；原Python Function75秒配置不变。受保护主站Preview可通过代理X-Heating-Callback-Bypass在服务端回调，保护凭据不进模型或浏览器。配置、页面生命周期与验收见 ../../apps/main/README.md。测试：uv run pytest、uv lock --check；主站真实模型联调继续用原运行方式，已经改为状态包承接，不使用SQLite。
