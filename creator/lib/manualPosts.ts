import type { ComponentType } from 'react'
import { Globe } from 'lucide-react'
import { CHANNELS } from './edition'
import { CHANNEL_TYPES } from './channels'
import { WechatLogo } from '../components/BrandIcons'
import { isEn, tr } from './i18n'

/**
 * 手动登记的发布（articles.manual_posts）：小红书、抖音、视频号、公众号这些没法自动发的平台，用户自己发完回来登记一笔。
 * 只记发到了哪个平台、链接、时间，不是账号、不采集数据；自动发的帖子照旧在 social_posts。
 */
export type ManualPost = { id: string; platform: string; name?: string; url?: string; published_at: string }

type Platform = { key: string; icon: ComponentType<{ size?: number | string; className?: string }>; label: string }
const ch = (key: keyof typeof CHANNEL_TYPES): Platform => ({ key, icon: CHANNEL_TYPES[key].icon, get label() { return CHANNEL_TYPES[key].label } })
const own = (key: string, icon: Platform['icon']): Platform => ({ key, icon, get label() { return tr(`manual_pub.platforms.${key}`) } })

const DOMESTIC: Platform[] = [ch('xiaohongshu'), ch('douyin'), own('wechat_channels', WechatLogo), ch('wechat_mp'), ch('bilibili'), ch('zhihu'), ...(CHANNELS.includes('juejin') ? [ch('juejin')] : []), own('weibo', Globe), own('kuaishou', Globe)]
const GLOBAL: Platform[] = [ch('x'), ch('instagram'), ch('threads'), ch('youtube'), own('tiktok', Globe), ch('facebook'), ch('linkedin')]

/** 能选的平台：中文界面国内平台在前，英文界面海外平台在前；「其他」是自己写名字 */
export const manualPlatforms = (): Platform[] => (isEn() ? [...GLOBAL, ...DOMESTIC] : [...DOMESTIC, ...GLOBAL])

export function platformOf(p: Pick<ManualPost, 'platform' | 'name'>): { label: string; icon: Platform['icon'] } {
  const hit = [...DOMESTIC, ...GLOBAL].find((x) => x.key === p.platform)
  if (hit) return { label: hit.label, icon: hit.icon }
  return { label: p.name || tr('manual_pub.other'), icon: Globe }
}

export function parseManualPosts(s?: string): ManualPost[] {
  try {
    const v = JSON.parse(s || '[]')
    return Array.isArray(v) ? v.filter((x) => x && typeof x.platform === 'string') : []
  } catch {
    return []
  }
}
