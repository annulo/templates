/** Missing observations are not zero traffic or rank zero. */
export type SearchMetrics = { clicks: number | null; impressions: number | null; ctr: number | null; position: number | null }
type Observation = { keys: string[]; clicks: number; impressions: number; position: number }
export function aggregateMetrics(rows: Observation[]): SearchMetrics {
  if (!rows.some(r => r.impressions > 0)) return { clicks: null, impressions: null, ctr: null, position: null }
  const clicks = rows.reduce((n, r) => n + r.clicks, 0)
  const impressions = rows.reduce((n, r) => n + r.impressions, 0)
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null,
    position: impressions ? rows.reduce((n, r) => n + r.position * r.impressions, 0) / impressions : null }
}
/** Preserve exact GSC identities (including simplified/traditional queries and URL case). */
export function dimensionRows(rows: Observation[], dimension: string) {
  const groups = new Map<string, Observation[]>()
  for (const row of rows) {
    const key = row.keys[0]
    const group = groups.get(key) || []
    group.push(row)
    groups.set(key, group)
  }
  return [...groups].map(([key, group]) => ({ [dimension]: key, ...aggregateMetrics(group) }))
}
export function formatMetric(key: string, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return key === 'ctr' ? (value * 100).toFixed(2) + '%' : key === 'position' ? value.toFixed(1) : value.toLocaleString()
}
export const exportMetric = (value: number | null | undefined) => value ?? '—'
export function metricPath(rows: Record<string, any>[], metric: string, max: number): string {
  return rows.map((row, i) => row[metric] == null ? '' :
    `${i && rows[i - 1][metric] != null ? 'L' : 'M'}${i * 1000 / Math.max(1, rows.length - 1)},${210 - row[metric] / max * 200}`).join(' ')
}
