// Writes one batch with the live prompt and prints it. Saves nothing.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
if (process.env.NO_GEMINI) delete process.env.GEMINI_API_KEY
async function main(): Promise<void> {
  const gen = await import('../lib/commentGen')
  const { COMMENTS } = await import('../lib/comments')
  const db = await import('../lib/db')
  const product = process.argv[2] || 'purifytext'
  const category = (process.argv[3] || 'ai_detector') as never
  const { band, style } = await gen.settingsFor(product as never)
  const base = (COMMENTS as Record<string, string[]>)[product].slice(0, 14)
  const out = await gen.callGroqForAudience(product as never, category, base, band, style)
  console.log(`${product} / ${category} / voice ${style.voice}: ${out.length} of ${base.length}`)
  for (const c of out) console.log('  ' + c)
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
