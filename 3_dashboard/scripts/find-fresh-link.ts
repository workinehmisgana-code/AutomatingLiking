// A humanizer TikTok link with nothing of ours on it (never handed out, nothing found).
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  await (await import('../lib/genreStore')).ensureGenreRegistry(true)
  const db = await import('../lib/db')
  const { genreOfUrl } = await import('../lib/videos')
  const { rows } = await db.pool.query<{ url: string }>(
    `SELECT url FROM link_category WHERE url LIKE 'https://www.tiktok.com/%/video/%'
       AND url NOT IN (SELECT url FROM clicked_link) AND url NOT IN (SELECT url FROM link_product_comment)
     LIMIT 40`)
  for (const r of rows) if ((await genreOfUrl(r.url)) === 'humanizer') { console.log(r.url); break }
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
