// Mark ONE customer's account monthly after a yearly → monthly downgrade
// (subscriptionType only). Prints the row before and after.
//   node scripts/run-ts-check.mjs scripts/set-support-user-monthly.ts <project> <email>
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const [projectId, email] = process.argv.slice(2)
  const { getProject } = await import('../lib/support/projects')
  const { findUserByEmail, q } = await import('../lib/support/db')
  const url = getProject(projectId)!.databaseUrl!
  const show = (u: any) => JSON.stringify({ credits: u.credits, plan: u.subscriptionPlan, type: u.subscriptionType,
    productId: u.productId, nextResetDate: u.nextResetDate, maxWords: u.maxWordsPerRequest })
  const before = await findUserByEmail(url, email)
  if (!before) throw new Error('no such user')
  console.log('before', show(before))
  const rows = await q(url, `UPDATE "user" SET "subscriptionType" = 'monthly' WHERE id = $1 RETURNING id`, [before.id])
  console.log('rows updated:', rows.length)
  console.log('after ', show(await findUserByEmail(url, email)))
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
