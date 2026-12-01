// What decides the comment served for a purifytext link, read live.
//   node scripts/run-ts-check.mjs scripts/show-purifytext-serving.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  await (await import('../lib/genreStore')).ensureGenreRegistry(true)
  const db = await import('../lib/db')
  const cfg = await import('../lib/config')
  const P = 'purifytext'
  console.log('genre of purifytext:', cfg.PRODUCT_GENRE[P as keyof typeof cfg.PRODUCT_GENRE])
  console.log('products in humanizer genre:', cfg.productsInGenre('humanizer'))
  console.log('active products:', await db.getActiveCommentProducts())
  for (const p of cfg.CLICK_PLATFORMS) console.log('  active on', p, await db.activeProductsForPlatform(p))
  const s = await db.getProductCommentSettings(P, { min: cfg.COMMENT_WORD_MIN, max: cfg.COMMENT_WORD_MAX })
  console.log('purifytext settings:', JSON.stringify(s, null, 1))
  console.log('revive rule:', JSON.stringify(await db.getReviveRule()))
  console.log('serve only clean:', await db.getServeOnlyClean().catch((e) => String(e)))
  for (const c of cfg.LINK_CATEGORIES) {
    const r = await db.getCategoryComments(P, c).catch(() => null)
    console.log(`bank ${c}:`, r ? `${r.comments.length} comments, generated ${r.generated_at}, voices ${JSON.stringify(r.voices ?? [])}` : 'none')
  }
  if (s.top?.enabled) {
    const best = await db.getTopCommentsForProduct(P, s.top)
    console.log('top list now:', best.length, 'comments')
    for (const b of best.slice(0, 5)) console.log('   ', JSON.stringify(b).slice(0, 200))
  }
  const { rows } = await db.pool.query(
    `SELECT product, count(*)::int n, count(served_comment)::int with_comment FROM clicked_link
      WHERE clicked_at > now() - interval '24 hours' GROUP BY 1 ORDER BY 2 DESC`)
  console.log('served last 24h:', rows)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
