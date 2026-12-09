# Google 搜索数据与收录队列（第 1 步）

## 本机函数与表

- `gsc.range({channel_id,start,end,page?,query?,country?,device?})`：实时查询汇总、前一等长时段及 query/page/country/device/date 五张表。过滤条件全部 AND，保留绑定站点 origin 约束。汇总单独无维度查询，不能用明细相加代替。日期趋势补齐无数据日期。每张表最多 25,000 行，达到上限返回 truncated；Google 的匿名搜索词和内部 top-row 限制始终存在。
- `search_query_daily`：网页 × 搜索词 × 国家 × 设备 × 日期，只有 impressions>0 的行。`search_sync_days` 保存每天完成时间、行数和是否达到 50,000 上限，空日期也记完成。
- `gsc.sync`：常规 28 天数据和交付报告保留原合同；额外每天同步最近 7 天明细并最多回填 7 个历史日。一日请求分页 25,000，最多两页；全部成功才 upsert 当日及删除消失的行，失败不删除旧数据。初次回填 16 个月需多次同步，不宣称立即有完整历史。
- `search_daily`、明细和同步检查点滚动保留 16 个日历月。成功同步后按 date 分批裁剪更早行。大站理论上可达 50,000 × 约 489 日 = 2,445 万行；这是上限而非容量承诺，需监控业务表存储。按天增量避免每次重拉整段明细，不创建曝光为零的笛卡尔积。单日达到上限会记录 truncated，不静默声称全量。

## 收录

`indexqueue.run`（每天一次）独立于体检：从正式站 sitemap、已有 search_pages、site_changes 和已知 index_status 扩充队列。sitemap index 递归上限 5 层/200 个文件；失败记录日志，不把缺失的结果解释为页面消失。体检也登记其发现的页面与类型。

优先新页面、未收录、改过的、久没查的、有曝光的；超过 14 天未查的提升优先级，避免大量未收录页长期饿死已收录页。尝试过不足 24 小时的自动任务先跳过。按网站属性持久化 CAS 预占请求次数，调用失败和中断同样计入；自动最多 1,800/日、手动加上自动最多 1,950/日，为 Google 2,000 留余量。每分钟最多预占 500，100 个一批，触及分钟预算等待下一分钟；401/403/429 停止本轮。配额文件在项目工作目录 `.annulo-search/`，按 Pacific 日期分开，支持本地和对象存储的条件写。不同 Annulo 项目或外部工具共用同一 GSC 属性时不能共用此本地计数，Google 的 429 是最终保护。

`indexqueue.inspect({channel_id,page})` 查询一个本站网址，同一配额账本。它读取 Google 已保存的索引结果，不是实时抓取，也没有请求重新编入索引。无 verdict / 请求失败保留旧记录。

`index_status` 保存真实 inspected_at、attempted_at/error、sitemap/曝光/改动证据以及页面类型；`index_runs` 每批任务结束保存已收录/未收录/未检查和成功失败计数，用于趋势。队列不根据曝光生成 inspected_at 或 indexed 状态。

## 页面

「Google 搜索」有指标切换、上一周期对比、自定义日期、五个维度和筛选；点网址开详情，旁边「筛选」下钻该页。CSV 带 BOM 并防公式注入；Excel 是真正 OOXML .xlsx，汇总与每张表分别一个工作表。

「Google 收录」显示独立的未检查数量、每次检查趋势、原因下钻、网址/路径搜索。点击网址打开公共侧边抽屉，读取收录、实时页面搜索词、AI 引用、体检问题和改动复查；当前网站的普通 URL 链接也进入抽屉，修饰键仍可打开网页。

外贸、产品运营、creator 接入相同数据页。关键词与外链独立入口。第 2 步之前旧优化/流量下滑/效果追踪 URL 保留，增长计划不改。AI 搜索功能本阶段仅更名，不做第 3 步纠错流程。

## 交付报告

`_delivery_reports.ts` 与接收端字段合同不变，不发送新表、不发送新维度。队列调用原 `publishIndex`，继续保留每页原检查时间、1,000 条及 900 KB 等上限。

## 验证

`node --test publish/tests/audit.test.mjs publish/tests/delivery-sync.test.mjs publish/tests/search-phase1.test.mjs`

`npm run check creator product trade`

参考：[Google 查询 API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)、[配额](https://developers.google.com/webmaster-tools/limits)。

### 维度聚合与缺失值

五个维度按 Google 返回的精确键聚合，点击和曝光求和，CTR 用总点击/总曝光，排名按曝光加权。简繁体搜索词、大小写不同的网址仍是不同键，不合并。界面、CSV、Excel 和网址抽屉使用同一聚合结果。无记录的指标返回 null，界面和导出显示「—」；有曝光但无点击则保留真实的 0 和 0%。缺失日期的趋势断开，不画成 0 或第 0 名。
