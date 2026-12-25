# 周报页面描述规则

[模拟分析](analyses.json)与[模拟布局](layouts.json)以生成日对应。程序先校验分析，再将结果交给[页面编排 Skill](skills/report-layout/SKILL.md)。调整示例后运行 `.venv/bin/python build.py` 追加新版本。

## 页面编排

- `rows` 按阅读顺序排列。每行一个组件为通栏，两个组件为并排。手机纵向排列。
- `stores` 引用 `region`，图表只比较完整门店。 `trend`、`action`、`finding` 和 `evidence` 引用对应发现的商品编号。每个组件包含 `type` 和 `ref`，可从程序提供的标题列表选择 `title`。
- 首屏固定显示范围、区域销售总额和首要发现。其他发现各用一个 `finding`。正文用 `comparison` 展示两期量价，或用 `trend` 展示多日销量变化。每条发现均可展开。按优先级最多列两类 `action`，同类合并，引用首个适用商品。
- `summary_evidence` 为 `true` 时首要发现的依据在首屏。为 `false` 时在指定行放置 `evidence`。平稳时可用空行列表，省略建议。
- 程序按当前报告的数值填充图表、标题和正文，并检查数据引用、日期、单位、完整性和变化方向。
