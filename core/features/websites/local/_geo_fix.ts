// AI 说错的纠正（geo_corrections）共用的小函数：geo.ts 的纠正接口和增长计划（plan/local/growth.ts）都用。
// 下划线开头的文件不是本机函数，只给别的文件 import。
export const nowISO = () => new Date().toISOString()
export const engineKey = (r: any) => r?.engine || 'openai'

/** 这个问题在这个 AI 上 since 之后最新的一条回答（没有返回 null） */
export function newestResult(ctx: any, questionId: string, engine: string, since = ''): any | null {
  const rows = ctx.db.query('geo_results', { where: { question_id: questionId }, limit: 500 }).list as any[]
  return rows.filter((x) => engineKey(x) === engine && String(x.created_at || '') > since).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] ?? null
}

/** 老数据：geo_results 上标过说错、还没有对应纠正的，补一条（都算 open） */
export function backfillCorrections(ctx: any, channelId?: string) {
  const reported = (ctx.db.query('geo_results', { where: channelId ? { channel_id: channelId } : {}, limit: 2000 }).list as any[]).filter((r) => r.user_report && r.question_id)
  if (!reported.length) return
  const existing = ctx.db.query('geo_corrections', { where: channelId ? { channel_id: channelId } : {}, limit: 2000 }).list as any[]
  const has = new Set(existing.map((c) => `${c.question_id}|${c.engine}`))
  // 同一个问题同一个 AI 标过好几次的，只补最新那次
  for (const r of reported.sort((a, b) => String(b.reported_at || b.created_at || '').localeCompare(String(a.reported_at || a.created_at || '')))) {
    const key = `${r.question_id}|${engineKey(r)}`
    if (has.has(key)) continue
    has.add(key)
    const at = r.reported_at || r.created_at || nowISO()
    ctx.db.insert('geo_corrections', { channel_id: r.channel_id, question_id: r.question_id, question: r.question, engine: engineKey(r), result_id: r.id, report: r.user_report, status: 'open', created_at: at, updated_at: at })
  }
}

