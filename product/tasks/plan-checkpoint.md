---
name: 增长计划检查点
description: 到期自动比较基线、当前指标和上线效果，调整目标及侧重
---

参数：`plan_id`（到期行）；手动调用可带 day。

1. 调 plan.get；若传了 plan_id 且当前 active 计划 ID 不同，停止（旧计划已结束）。调用 plan.checkpointContext，读取当前最早到期且未完成的检查点。尚未到期或已经完成就结束，不重写旧结论。
2. 比较 progress、baseline、changes、keywords、keyword_map、social 和增长事项。写 summary / wins / issues / adjustments。低样本说尚不能判断，不把暂无数据说成零效果；前后变化不等于因果关系。
3. 第 30、60 天按数据调整 targets（仅需修改的指标）和 focus: site|content|conversion；**不传 items，不预排下一阶段周任务**。第 90 天写总复盘。
4. `plan.saveCheckpoint({day,summary,wins,issues,adjustments,targets?,focus?})`，存当前对话 ID；自动推进下个检查点日期，90 天结束计划。然后 growth.rebuild 按数据更新候选与本周事项。
5. 回复主要结论与下一步。用户在同一段对话补充意见时允许重存同一个 day，不新开对话。
