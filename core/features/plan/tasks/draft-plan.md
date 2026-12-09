---
name: 定增长目标和侧重
description: 读实际基线，给三档 90 天目标及侧重，不预排每周事项
---

1. `plan.context({})` 读取项目、现有指标、建议阶段、已有计划。写法读 user/prompts/draft-plan.md（没有则 prompts/draft-plan.md）。
2. 只制定目标和侧重：summary 一行说明；focus 为 site（先修网站）/ content（先补内容）/ conversion（先做转化）；stage、三个 phases 是阶段方向，不是事项排期；options 给 conservative / normal / aggressive 三档真实可衡量的目标，recommended 给推荐档位。
3. `plan.saveDraft({summary,focus,stage:{phase,reason},phases:[{phase,title,focus,goals}],options:[{level,note,targets}],recommended})`。**不传 items、weekly，不排第几周做哪类事**。
4. 按推荐档 `plan.activate({level})`。告知基线、目标、侧重，目标详情里可换档。`growth.rebuild({})` 从已有数据挑本周 5–8 件，不重新采集、不发网站。
5. 用户继续提意见时，在原对话改；只换档用 plan.setLevel，只换侧重用 plan.setFocus，不重置基线。要重定整份目标才重新存草稿并激活。

不得编搜索量、点击或预算；拿不到的是未知。新站先看收录和曝光。每周事项来自 growth.scan，不复制另一份清单。
