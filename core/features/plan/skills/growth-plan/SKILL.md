---
name: growth-plan
description: 网站增长目标、本周事项、批量改站草稿和到期复盘。用户问本周做什么、增长计划或改站时使用。
---

先读 docs/growth-plan.md。事项只有 growth_items：growth.board 看本周和候选，growth.add 加入，growth.merge 合并同主题证据。询盘留 today.list；不要重新创建一套 plan_items 周排期。

定目标走 draft-plan；改站走 batch-improve。沿用原 ctx.chat_id，用户选择方案后推预览，在对话明确确认后才发布正式站，再 verifyLive 自动登记。新内容推荐文章或落地页，保留 origins。用户写法 user/prompts 优先，不能覆盖确认发布流程。

每周草稿默认关闭，明确当前助手模型和约 1–3 批任务用量，用户在设置里启用。weekly.prepare 成功且有事项才产生 due 行；失败不能伪造 ready。检查点自动到期执行，只调目标和侧重；重试要改 due 时间。缺数据标未知，不编目标词曝光或 AI 引用改善。
