import type { ChecklistState } from '../../lib/useChecklist'
import type { Channel, ChannelStats, Profile } from '../../lib/shuttle'

// 外贸和产品运营的页面合在一起（business 模块）；每个模板实际有哪些页面看它的 lib/edition.ts 和 pages/Index.tsx
export type View = 'overview' | 'growth' | 'reports' | 'company' | 'products' | 'content' | 'website-content' | 'landing' | 'social-content' | 'calendar' | 'assets' | 'geo' | 'search' | 'indexing' | 'keywords' | 'audit' | 'leads' | 'knowledge' | 'competitors' | 'prospects' | 'social' | 'channels' | 'site' | 'settings' | 'help' | 'assistant'
  | 'opportunities' | 'campaigns' | 'metrics' | 'inspiration' | 'social-metrics' | 'plan'

/** 各视图共用的上下文：项目资料、渠道、访问汇总、是否在 Shuttle 里 */
export type Ctx = {
  /** 项目资料（profile 表那一行）；还没填时是 { name: '' } */
  profile: Profile
  channels: Channel[]
  stats: Record<string, ChannelStats> | null
  days: number
  go: (v: View, extra?: Record<string, string>) => void
  reloadChannels: () => void
  reloadProfile: () => void
  /** 数据版本：助手改了数据（写表、跑了本机函数）后外壳发 shuttle:refresh，这里 +1，视图据此静默重拉（不清空、不闪） */
  rev: number
  checklist: ChecklistState
  setupOpen: boolean
  toggleSetup: () => void
  /** 从起步清单去别的页面做一步：那个页面顶上有「做完回到起步配置」 */
  goFromSetup: (v: View, extra?: Record<string, string>) => void
  openWizard: (step?: string) => void
  /** 不在 Annulo 里、项目所有者的电脑也没开：要电脑做的按钮灰掉（没跟踪电脑状态的模板不传） */
  offline?: boolean
}
