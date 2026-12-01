// Walk the serving steps for one link, without recording a click.
//   node scripts/run-ts-check.mjs scripts/explain-serve.ts <url>
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const url = process.argv[2]
  if (!url) throw new Error('give a url')
  await (await import('../lib/genreStore')).ensureGenreRegistry(true)
  const db = await import('../lib/db')
  const cfg = await import('../lib/config')
  const { genreOfUrl } = await import('../lib/videos')
  const serve = await import('../lib/serveComment')

  const genre = await genreOfUrl(url).catch((e) => `ERR ${e}`)
  const stored = await db.getLinkCategory(url).catch(() => null)
  const platform = cfg.platformFromUrl(url)
  console.log('platform:', platform)
  console.log('genre:', genre, '| stored category:', stored, '| fallback:', cfg.fallbackCategory(String(genre)))
  const allowed = await db.activeProductsForPlatform(platform)
  const inGenre = allowed.filter((p) => cfg.productsInGenre(String(genre)).includes(p))
  console.log('active here, in genre:', inGenre)
  console.log('after revive rule:', await db.applyReviveRule(url, inGenre))
  console.log('our comments on it (verified + handed out):', await db.getProductCountsForUrl(url))
  const { rows } = await db.pool.query(
    `SELECT product, count(*)::int n FROM link_product_comment WHERE url = $1 GROUP BY 1`, [url]).catch(() => ({ rows: [] }))
  console.log('verified by scan:', rows)
  const { rows: clicks } = await db.pool.query(
    `SELECT count(*)::int n, count(DISTINCT user_id)::int users FROM clicked_link WHERE url = $1`, [url])
  console.log('clicks:', clicks[0])
  const order = await serve.productOrderForUrl(url)
  console.log('order:', order)
  for (let i = 0; i < 3; i++) {
    const s = await serve.serveCommentForUrl(url)
    console.log(`sample ${i + 1}:`, s.product, '|', s.comment)
  }
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
