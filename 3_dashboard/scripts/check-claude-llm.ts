// One tiny Claude request through the app's own llmChat, no fallback.
// Needs ANTHROPIC_API_KEY in .env. Costs a fraction of a cent.
//   node scripts/run-ts-check.mjs scripts/check-claude-llm.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { llmChat } = await import('../lib/llm')
  const t0 = Date.now()
  const { content, model } = await llmChat({
    model: 'claude-sonnet-5-5',
    only: true,
    jsonObject: true,
    maxTokens: 300,
    messages: [
      { role: 'system', content: 'You write very short social media comments.' },
      { role: 'user', content: 'Return {"comments": [three short friendly comments about studying for exams]}' },
    ],
  })
  console.log(model, `${Date.now() - t0} ms`)
  console.log(content)
  console.log('parses as JSON:', (() => { try { JSON.parse(content); return true } catch { return false } })())
  process.exit(0)
}
main().catch((e) => { console.error('FAILED:', e instanceof Error ? e.message : e); process.exit(1) })
