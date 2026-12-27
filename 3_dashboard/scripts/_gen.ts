import fs from 'fs'
async function main() {
  const env = fs.readFileSync('.env', 'utf8')
  for (const l of env.split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '') }
  const { ensureGenreRegistry } = await import('../lib/genreStore')
  await ensureGenreRegistry(true)
  const llm = (await import('../lib/llm')) as any
  const orig = llm.llmChat
  llm.llmChat = (o: any) => orig({ ...o, model: 'openai/gpt-oss-120b', only: true, maxTokens: Math.min(o.maxTokens ?? 1200, 6000) })
  llm.llmTakesBigBatches = async () => false
  const gen = await import('../lib/commentGen')
  const r = await gen.regenerateCategoryProducts(['dixaly', 'vidquel'] as any)
  console.log('RESULT', JSON.stringify(r))
  const { pool } = await import('../lib/db')
  await pool.end()
}
main().catch((e) => { console.error('FATAL', e); process.exit(1) })
