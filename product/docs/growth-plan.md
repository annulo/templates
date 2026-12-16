# 增长计划：目标、本周要做、还可以做

产品运营和外贸共用 plan 模块，最低 API 80。原 radar 的计算、表和文档已合并；creator 不带 plan，保留原来的内容流程。

## 唯一事项来源

`growth.scan` 写 `growth_items`，不再用 plan_items 排每周任务。四种严重技术问题（http_error、误设 noindex、canonical_home、ai_crawlers）始终最前；未收录带 Google 原因；AI 品牌错误、复查无改善、新内容机会一起进入候选。询盘跟进只留今日概览。noindex 和按页忽略沿用 audit 的判断。

可估的每月点击增量用于排序，不是承诺：下滑取最近趋势的上一个 28 天点击减当前点击；CTR 偏低取曝光乘同排名参考 CTR 减当前点击；差一点上首页用第 10 位参考 CTR。结果最低为零，再乘 30/28。缺数据不估值，排在有数据的后面。侧重 site/content/conversion 仅给相近估值 5% 微调；严重问题不受影响。

关键词 cluster + 选题 origins 合并同主题，挂上全部证据、目标搜索词和 AI 问题。无法可靠合并的留给助手 `growth.merge`，必须说明理由，不能跨网站。同一 AI 问题多引擎不重复生成。手动从搜索、关键词、AI 页 `growth.add` 加入，同来源复用已有项。

老 radar 行保留 ID、状态、对话和历史；旧页面维度键升级成带渠道的键。失效信号退出候选，历史不删。老 plan_items 一次迁入 legacy 事项（排除询盘），仍可打开原动作；不再为新计划创建每周项。

## 页面和目标

目标一行与进度条；详情展开三档目标、阶段方向、自动指标和检查点。本周默认选 6 件（可配置 5–8），未做完的延续，做完的不在同周不断补新项；用户手动加入可超过 8。还可以做初显 4 条，可展开、加入或不做；页底统一显示上线记录与效果。

`draft-plan` 只定目标、阶段方向、focus，不传 items/weekly。按推荐档激活，用户可在详情换档或侧重，基线不重置。`plan.get` 自动计算指标；拿不到的指标为未知，首次拿到数据后补基线。

旧 plan?tab=growth、search?tab=review/meta/expand/decay 转到增长计划（review 转做完的和效果）。今日概览用同一份 board 显示已做/总数。

## 草稿、预览、上线和复查

`batch-improve` 在同一段对话取数、存 before/after/reason；`batch.save` 记录 ctx.chat_id。**审草稿和预览是一步**（2026-12-07 用户定）：草稿存完助手马上把整批改到预览站、`batch.preview` 给真实地址（不等勾选），用户在「审草稿」里对照表和预览一起看、勾选要上线的（勾选不清预览），再回原对话明确确认发布；没勾的发布前撤回。勾选只选择方案，不表示同意发布；重新修改草稿会清除旧选择与预览。新内容只写简报、不做预览。

`batch.verifyLive` 核对渠道正式域名、逐条抓取期望文本；技术项还要 dry audit 确认问题消失。全部核对成功才 trackChange，标「已上线，等数据」，改过的 URL 优先进入收录队列。流程不要求用户再点已上线。

外部发布由 batch.syncLive 核对。预览中每行存正式 URL、改后特征文字和可选版本号。打开增长计划、回到前台、有待核验项时每 10 分钟或手动点检查，按项核对正式页。旧草稿只在改后标题与描述都明确且匹配时自动确认。缺证据回原对话补。只登记通过的项，未上线项继续待确认，核验不会发布或代表授权。观察期从首次确认上线时算。

单行只发当前 ID，批量只发剩余可执行项。页面按需要你处理、待开始、助手执行中、已上线观察分组。

新内容由助手推荐 article/landing，用户可改。文章建带 origins 的选题，进入内容中心；落地页建 landing_pages，运行 landing-page。两条既有发布路径的 trackChange 自动关联原增长事项和目标搜索词/AI 问题。用户的 user/prompts 写法优先，默认 search-meta/search-expand/refresh-page 仍沿用。

17 天后比较上线前后各 14 天数据。新内容额外查目标词在具体页面的首次曝光，以及原问题在同引擎是否开始引用该页。没有前测、未测或读取失败保持未知；新增发现信号不等于点击/转化已提升。better 完成；flat/worse/no_data 回原事项候选，清除旧批次，建议复核意图、收录和观测后换一种改法，不重复建重试项。

## 定时链和 API 80

`weekly.prepare` 每天 07:30 被唤起，本周还没准备成功才执行（周一没开电脑，之后第一次打开时补；失败的第二天再试；手动传 manual 可重跑）：audit.run → decay.scan → keywords.refresh → geo.check → growth.scan → choose。逐项完成后再标准备成功；失败不设 ready/draft_at。无可起草事项不设置到期时间。旧四个 schedule 在带 plan 的模板里只返回由 weekly.prepare 管理；creator 仍执行原函数。每日 GSC、收录队列不变。

`weekly-draft` 默认 off:true，due growth_preparations.draft_at，where draft_status=ready，input.id=$id。只生成同类对照稿/简报（通常 1–3 批任务），不改站。页面和设置读 ctx.agent.current 展示当前模型，按任务量说明花费，不编价格；用户从原生定时设置显式开启。数据准备不调用助手；零事项不开对话。

检查点用 task plan-checkpoint，due growth_plans.checkpoint_at，where status=active，input.plan_id=$id，默认启用。开始和保存检查点时推进时间；weekly.checkpoints 每日回填旧计划。任务只调整目标/侧重，不排下一阶段事项。API 80 按行与到期时间持久化去重，失败修改时间重试；关闭不补跑，项目须在客户端打开。模板不能替用户打开 weekly-draft。

## 保留的指标与业务能力

关键词地图、外链、社媒贡献、指标计算仍用原函数；它们提供目标和复盘证据，不另排第二份周任务。

## 指标（`plan.ts` 的 `METRICS`）

分三层，新站 90 天里询盘常常还少，只看询盘的话第 30 天就会觉得没用：

| 层 | 指标 |
|---|---|
| 做了多少 `process` | `pages_published` 网站上发了的文章、`social_published`、`keywords_targeting`、`competitors_watched`、`issues_high_open`（越少越好） |
| 先行 `leading` | `pages_with_impressions`、`impressions_28d`、`keywords_top30`、`keywords_top10`、`geo_visibility` |
| 结果 `result` | `clicks_28d`、`leads_28d`、`deals_open` |

全从业务表算，不调模型、不联网（手机上也能看）；拿不到的是 `null`（没连谷歌、没做过 AI 搜索检测），不当 0。谷歌的 28 天从有数据的最后一天往前数（GSC 有 2~3 天延迟）。
基线是 `activate` 那一刻的 `compute`，存在 `growth_plans.baseline`；进度 = (现在 − 基线) / (目标 − 基线)。

## 关键词地图（`plan.keywordMap`，显示在「关键词与外链 → 关键词」的主题卡片上）

不新建表，按主题现算：关键词表里筛过、没放弃的词按 `cluster` 分，一个主题一个目标页面（词的 `target_page` → 选题写成的文章发布后的网址 → 词的 `gsc_page`）。
阶段 `none` 没页面 → `topic` 有选题 → `draft` 写好没发 → `live` 已上线 → `shown` 谷歌有展示 → `top30` → `top10`。
**阶段只看主题里的词自己的排名**（`gsc_position`、`serp_position`）：页面的平均排名是所有搜索词混在一起的（pofung 的产品页只有几次展示、平均排第 7，排的不是主题词），只作参考显示成「页面平均」。
展示、点击优先用目标页面在 `search_pages` 的数，没有再加词的；询盘按 `leads.landing_page` 和目标页面同一路径算，计划开始后的。每一行按阶段给下一步（去哪个页面）；`none`（没页面）的主题在地图上直接「转成选题」（`keywords.toTopic`，传这个主题里还没转选题的词 `untopiced`），转完走到 `topic`，下一步去写。
指标 `clusters_live`（走到 live 及以后的主题数）可以当计划项的自动判断。

## 外链（关键词与外链 → 外链，`local/backlinks.ts`，表 `backlinks`）

先简单做：
- 手动登记（同一地址一次），类型：社媒、B2B 平台、行业目录、文章报道、论坛问答、其它；
- `backlinks.sync`：社媒帖子发出去了、正文里有本站链接（带不带 https:// 都认）的，自动登记成 nofollow 的社媒外链；
- `backlinks.check`（每 7 天，`schedules/backlinks.check.json`）：读来源页面找指向本站的 `<a>`，找到是在线（顺便看 rel 是不是 nofollow / ugc / sponsored），404 或找不到是丢了；社媒要登录读不到，不改原来的结论；
- 询盘按 `referrer` 的域名、`utm_source` 和平台名对上外链，算带来了几条。

**找外链机会**（2026-11-16）：只能登记的话，用户不知道去哪拿外链，表一直是空的。
- 「AI 找外链机会」按任务 `tasks/backlink-opportunities.md` 开对话：`backlinks.context` 给项目定位、市场、产品、自己网站有曝光的页面、已有外链、在盯的竞品；
  助手按类（展会参展商名录、行业目录和协会、设计 / 选品库、B2B 平台公司页、竞品的外链来源、客户和合作方、媒体）联网找、逐个打开核实，
  `backlinks.saveSuggestions` 存成「打算做」（`ai`、`reason`、`how_to`、`effort`、`paid`、`chat_id`），同一个域名已经登记过的跳过。产品运营（有 `skills/product-growth`）换成产品目录、对比站、应用市场这类；
- 写法 `prompts/backlink-opportunities.md`（找多少、偏重哪类、付费的要不要）用户可改，页面上是「找外链机会的要求」；
- 状态多一个 `applied`（已申请、已联系）：打算做 → 已申请（记 `applied_at`，14 天还没上线显示「去跟进一下」）→ 上线了（弹窗填外链实际所在的页面，记 `live_at`）。
  每周检查也查已申请的：读到指向本站的链接就自动标在线，读不到保持已申请（申请页上本来就没有链接，不算丢）；
- 行上有 `chat_id` 的显示「继续对话」，回到找出它的那段对话问怎么申请、让它写申请材料；
- 计划项的自动判断：AI 存进来、还没去做的不算，这周申请了或上线了才算（`applied_at` / `live_at`，手动登记的看 `created_at`）。

**写申请材料**（2026-11-17）：找到机会以后，用户还得自己写公司介绍、写邮件，卡在这一步。打算做、已申请的每条有「写申请材料」，按任务 `tasks/backlink-outreach.md` 开对话：
- `backlinks.outreachContext` 给这条外链、上次写的版本、项目资料和产品；助手打开对方网站看申请页的字段、联系方式；
- 要填表的（目录、展会名录、选品库、B2B 公司页）照申请页的字段一项一项写；要发邮件的（客户署名、材料商、媒体、品牌被提到没链接）写一封邮件。**只写不发**，事实只用资料和知识库里有的，没有的写 `[待补：…]`；
- `backlinks.saveOutreach` 存在这条外链上（`outreach`、`outreach_chat_id`），行里展开「申请材料 / 邮件」复制；按钮变成「改申请材料」，回到那段对话接着改，改完整篇覆盖；
- 写法 `prompts/backlink-outreach.md`（邮件多长、语气、介绍突出什么）用户可改，页面上是「申请材料的写法」。
说清预期：社媒的链接基本是 nofollow，对排名直接帮助有限，价值是品牌、引流、让谷歌更快发现新页面；真正提排名的是行业目录、B2B 平台、行业网站和媒体。GSC 的链接报告没有 API，效果看询盘的来源。
指标 `backlinks_live`。

## 社媒发布记录和历史计划兼容（2026-11-17）

以下 plan_items 归属只兼容历史数据；新增长目标不再生成这些预排项。

以前计划只数「发了几条」（`social_published`），不知道发出去的东西有没有用、算不算完成这周的事。现在三层接起来，代码在 `local/_social.ts`（只读 `social_*` 和 `leads`，不调模型）：

1. **归属**：`social_posts.plan_item_id`（社媒插件 0.11.0 起的字段）记这条帖子是为哪个计划项发的。
   - 助手用 `<平台>.save` 存帖子时带上（任务参数有 `plan_item_id` 就原样带；用户随口让发的、对得上这周社媒计划项也带，规则在 ANNULO.md / SHUTTLE.md）；
   - 内容中心发布（`core/local/publish.ts` 的 `prepare`）自动记：`plan.socialItem` 取进行中计划里最早没做完的社媒计划项（去社媒内容 / 发布日历的，前几周挪过来的排前面），第一次记了就不换；
   - 计划项的自动判断（`actionDone`）：挂在它名下已发布的帖子 ≥ 标题里写的数（「发 3 条」，没写是 1）算做完，不够再退回按这周所有已发布的帖子数；计划页每个社媒计划项展开能看到名下的帖子（状态、链接、阅读、互动）。
2. **指标**（没有社媒账号就不出这几项；全从表里算）：`social_active_channels`（近 28 天有发帖的账号数）、`social_views_28d`、`social_engagement_28d`（点赞 + 评论 + 收藏 + 分享）、`social_leads_28d`。
   阅读和互动的新增 = 期末累计 − 期初前一天累计（`social_post_daily`）；窗口里才发的帖子从 0 算，窗口前就发的拿窗口里第一次采集当起点，不把存量算成增量；一条数据都没采集过给 `null`，不当 0。
   这样基线、三档目标、Day 30 / 60 / 90 检查点都自动覆盖社媒。
3. **归因**（询盘 → 平台 → 计划项）：社媒插件发 X / LinkedIn / Facebook 时、内容中心发布时，正文里指向本站的链接带 `utm_source=<平台>&utm_medium=social&utm_campaign=<计划项 id>`（`backlinks.tagLinks`，已经带 `utm_source` 的、不是本站的不动）。
   `leadSocial` 按询盘的 `utm`（source 的常见写法：twitter、xhs、ig…）和来源域名（t.co、lnkd.in、l.instagram.com…）算是哪个平台，`utm_campaign` 对上计划项。小红书、抖音正文里不放站外链接，这两个平台的询盘靠来源域名（多数拿不到）。
4. **反过来指导计划**：`plan.checkpointContext` 带 `social`（按平台、按计划项、最好 / 最差的帖子、没挂计划项的帖子数、带来的询盘），检查点任务按它排下一阶段的社媒（互动高、带来询盘的加量，没动静的减量或换写法）；`plan.context`（起草）带近 90 天的 `social`，老项目据此定每周发多少；周报数据 `plan.social`（`plan.social({ since })`）给「社媒对计划的贡献」。

5. **计划页的「社媒」卡片**（`Plan.tsx` 的 `SocialCard`，在「怎么衡量」下面）：目标里有没有社媒指标都显示近 28 天的四项（有发帖的账号、新增阅读、新增互动、带来的询盘）和开始时的数，再按平台一张表（`plan.social`）；没有社媒账号不出。

模板依赖：`plugins_min.social` 要 ≥ 0.11.0（`social_posts` 才有 `plan_item_id`）。测试：`publish/tests/social-plan.test.mjs`。

## 每周总结

`reports.data` 有进行中（或刚结束）的计划时带 `plan`：第几天、阶段、目标进度、这一期该做的计划项做没做、关键词地图各阶段的主题数、外链、到没到检查点、上一次检查点。外贸和产品运营的周报任务里写了先写一段「计划进度」，下周建议优先从计划项里来。

## 本周要做的样子（2026-12-07，`components/WeekBoard.tsx`）

用户反馈一行一个网址、看不出做到哪一步、同类的分成好几行。现在：严重问题单独一组排最前；其余同类合成一组（本来就是一批做），一组一个按钮，新内容、AI 纠错、计划项这类一件一件做的，组里每件自己的按钮。
网址只显示路径（完整网址在证据里），Google 收录状态翻成大白话；每组 / 每件写现在到哪一步：待处理 → 助手在做 → 草稿已写好 → 预览好了，等你确认 → 已上线，等数据 → 有结果。顶部一条本周进度。
「还可以做」按类型筛选，默认显示 10 条。「换一种改法」只给会影响点击的改动（改标题描述、补内容、刷新），而且真有数据、没变好；体检修复、文章、落地页和没数据的不生成。信号没了、还没开始做的事项移出本周。
