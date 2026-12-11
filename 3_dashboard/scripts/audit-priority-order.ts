// Read-only audit: since the priority setting was last saved, was any humanizer
// TikTok link served a LOWER-priority product while a higher one still had
// tries left? Links carrying a found comment of ours are reported apart (a lock
// legitimately skips the order).
//   node scripts/run-ts-check.mjs scripts/audit-priority-order.ts [sinceISO]
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { pool, getPriorityServe, activeProductsForPlatform, priorityOrder } = await import('../lib/db')
  const { productsInGenre } = await import('../lib/config')
  const s = await getPriorityServe()
  const kv = await pool.query<{ updated_at: Date }>(`SELECT updated_at FROM app_kv WHERE key = 'priority_serve'`)
  const since = new Date(process.argv[2] || kv.rows[0].updated_at)
  const active = (await activeProductsForPlatform('tiktok')).filter((p) => productsInGenre('humanizer').includes(p))
  const ranked = priorityOrder(active, s.order)
  console.log('ranked', ranked.join('→'), 'tries', s.tries, 'since', since.toISOString())
  const { rows } = await pool.query<{ url: string; product: string | null; clicked_at: Date; user_id: string }>(
    `SELECT url, product, clicked_at, user_id FROM clicked_link
      WHERE url IN (SELECT DISTINCT url FROM clicked_link WHERE clicked_at >= $1
                     AND url ~ 'tiktok\\.com/@[^/]+/(video|photo)/' AND product = ANY($2::text[]))
      ORDER BY url, clicked_at, id`,
    [since, ranked]
  )
  const byUrl = new Map<string, typeof rows>()
  for (const r of rows) (byUrl.get(r.url) ?? byUrl.set(r.url, []).get(r.url)!).push(r)
  const f = await pool.query<{ url: string }>(
    `SELECT DISTINCT url FROM link_product_comment WHERE url = ANY($1::text[])`, [Array.from(byUrl.keys())])
  const hasFound = new Set(f.rows.map((r) => r.url))
  let serves = 0, bad = 0, badFound = 0, nullProd = 0
  const kinds: Record<string, number> = {}
  const gaps: number[] = []
  const samples: string[] = []
  for (const [url, list] of Array.from(byUrl)) {
    const served: Record<string, number> = {}
    let prev: Date | null = null
    for (const r of list) {
      if (r.clicked_at >= since) {
        serves++
        if (!r.product) nullProd++
        else if (ranked.includes(r.product)) {
          const k = ranked.indexOf(r.product)
          const earlier = ranked.slice(0, k).find((p) => (served[p] ?? 0) < s.tries)
          if (earlier) {
            if (hasFound.has(url)) badFound++
            else {
              bad++
              const key = `${r.product} while ${earlier} had tries left`
              kinds[key] = (kinds[key] ?? 0) + 1
              if (prev) gaps.push((r.clicked_at.getTime() - prev.getTime()) / 1000)
              if (samples.length < 10) samples.push(`${url.slice(23)} ${r.clicked_at.toISOString()} ${r.product}; before ${JSON.stringify(served)} user ${r.user_id.slice(0, 6)}`)
            }
          }
        }
      }
      if (r.product) served[r.product] = (served[r.product] ?? 0) + 1
      prev = r.clicked_at
    }
  }
  gaps.sort((a, b) => a - b)
  console.log({ links: byUrl.size, serves, outOfOrder_noFound: bad, outOfOrder_linkHasFound: badFound, nullProduct: nullProd })
  console.log(kinds)
  console.log('seconds since previous serve on that link (median):', gaps[Math.floor(gaps.length / 2)] ?? null)
  for (const x of samples) console.log(' ', x)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
