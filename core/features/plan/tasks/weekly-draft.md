---
name: 每周增长草稿
description: 数据准备完成后，为本周事项写对照草稿和简报，并推到预览站；不发布正式站
---

参数：`id` 是 growth_preparations 的记录 ID，由到期任务提供。

1. `weekly.draftContext({id})`。若 skipped 或 items 为空，立即结束，不再调用其他任务、不开新对话。调度器只为 ready 且到期的准备记录启动本任务。
2. 读取事项的证据和实际页面，沿用 `user/prompts/` 优先的 search-meta / search-expand / refresh-page 写法。按意图合并确实属于同一主题的新内容（`growth.merge`，必须写依据，不能跨网站）。
3. 将剩余事项按同类分组，通常约 1–3 批；直接在本段对话中用 `batch.context` 取数、`batch.save` 存对照表，不启动子对话。每批存完照 batch-improve 第 5 步整批推到预览站并 `batch.preview`（新内容只写简报、不做预览），用户审草稿时对照表和预览一起看。老页面写 before/after/reason；补内容和新内容只写简报，推荐 article / landing，保留目标词和原 AI 问题 ID。
4. 写本周简报：最先修什么，其他事项为何值得做，哪些证据不足。`weekly.draftDone({id,summary})`。
5. 回复草稿入口；不替用户勾选、只推预览、不发布正式站。用户之后在页面点「发布选中的」（会往本对话发一句确认）时沿用 batch-improve 的第 6–8 步：读取选择，核对确认的几项，撤回没勾的，再发布和自动登记复查。继续使用本对话，不新开。

失败不调用 draftDone；保留已有草稿和报错。需要重试时通过设置调整本次 draft_at，再运行，不伪造准备成功。


每次登记预览用 `batch.preview({id,url,version,checks:[{item_id,url,contains:[...]}]})`。外层 url 是预览地址，version 有版本号就填。每项都给正式站对应的完整 URL 和本次新增的独特可见文字（至少 8 个字符，预览上有、修改前没有），标题和描述改了要都给，正文改动也要给关键原文。技术项给页面标志文字并复查技术问题。不得用导航、通用词或推测内容。继续时先重读 batch.context 和事项状态，已上线项无需再发布或撤回，只处理剩余项。网页端发布后可用 batch.syncLive({id}) 核对，不能以核对代替用户发布授权。
