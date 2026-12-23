---
name: 批量改进网站
description: 一批同类事项在同一段对话里完成：取数、写对照草稿并推到预览站、用户对照勾选、确认发布、核验上线、登记复查
---

参数：`ids`（growth_items ID 列表）；继续时也可传 `id`（growth_batches ID）。

1. `annulo run batch.context --input '{"ids":[...]}'`。只处理这批，同类型一起做。读每条证据，抓当前页面，必要时用 gsc.pageContext / decay.context / audit.report / geo.askContext。来源表的 ID 和渠道不能混用。
2. 写法优先读用户 `user/prompts/search-meta.md`、`search-expand.md`、`refresh-page.md`，没有再读 `prompts/` 默认文件；同时读本任务的用户写法。不要把本流程、上线要求交给可定制的写法覆盖。
3. 老页面写 `before / after / reason` 对照；新内容只写简报，并按搜索意图给 `recommendation: article|landing`、`target_queries`、`question_ids`。文章回答信息需求；落地页承接产品、方案、选择或转化需求，允许用户改。无法确定同主题的事项，先读来源证据，确实相同才调 `growth.merge({id,ids,reason})`；不同网站不合并。
4. **一次给了几类事项**（页面上「全部交给助手」）：同一类的存一批，有几类就分几次 `batch.save`，都在这段对话里；按严重问题 → 收录 → 其他的顺序做。`batch.save({id?,kind,summary,rows:[{id,before,after,reason,recommendation?,target_queries?,question_ids?}]})` 存草稿。它记录当前 `ctx.chat_id`。
5. **草稿存完马上整批做预览（审草稿和预览是一步，不等用户勾选）**：按项目的建站 skill 把这批每一条都改到站点上，**只推预览**；运行必要检查并打开预览确认。`batch.preview` 保存真实预览地址。新内容（只写简报的）不做预览。
   然后告诉用户：到增长计划页「审核并发布」，对照表和预览一起看，勾选要上线的，点「发布选中的」。**本轮停在这里，不自行选中、不发布**。
6. 用户回到原对话后，重新 `batch.context({id})` 读 `selected_ids`。**这批还没有预览**（老草稿、或第 5 步没做成）：先只把勾选的推到预览站、`batch.preview`，把预览链接给用户，等用户看过再确认。用户在对话里要求改草稿：改好重新 `batch.save`（会清掉旧勾选和预览），再做第 5 步重新推预览。
7. **只有用户看过这次预览、勾选了、并在本对话明确确认发布，才发正式站**。用户在页面上点「发布选中的」，会以用户的身份往本对话发一句「确认发布这 N 项：…」（`publish_requested_at` 有记录）：这就是明确确认，核对它说的几项和 `batch.context` 的 `selected_ids` 一致就**直接发布，不再问一遍**，不一致就只问这一处。没有确认、只在页面上勾选、对旧预览的确认，都不能发布；不因工具权限可用就当作已确认。**没勾选的条目在发布前撤回**（只发勾选的），撤回后可再推一次预览让用户看。按项目正常发布流程操作。
8. 发布后 `batch.verifyLive({id,checks:[{item_id,url,contains:["真实上线的具体文本"]}]})`，每个选中项提供正式站 URL 和这次应出现的具体文本；函数抓取正式页逐项核对，失败就修正发布问题再核对，不能伪造匹配文本。成功后自动 `trackChange`，标成「已上线，等数据」、排入收录优先检查，不让用户再点「已上线」。技术修复还要复查 HTTP、noindex、canonical 或 robots 的真实结果；不能用页面不相关的文本当作已修复的证据。
9. 新内容在页面选「做成文章」进内容中心、选「做成落地页」跑 landing-page。保留 growth_item_id 和 origins；内容发布的既有 trackChange 自动关联目标词与 AI 问题。已有文章继续原写作对话，不重开批量对话代写。

继续对话时始终重新读这批草稿/选择，保存当前对话，不借其他对话的 ID。失败说明具体哪项，不标完成、不吞掉错误。


每次登记预览用 `batch.preview({id,url,version,checks:[{item_id,url,contains:[...]}]})`。外层 url 是预览地址，version 有版本号就填。每项都给正式站对应的完整 URL 和本次新增的独特可见文字（至少 8 个字符，预览上有、修改前没有），标题和描述改了要都给，正文改动也要给关键原文。技术项给页面标志文字并复查技术问题。不得用导航、通用词或推测内容。继续时先重读 batch.context 和事项状态，已上线项无需再发布或撤回，只处理剩余项。网页端发布后可用 batch.syncLive({id}) 核对，不能以核对代替用户发布授权。
