// Read-only: a customer's product-database row and their subscriptions at the provider.
//   node scripts/run-ts-check.mjs scripts/lookup-support-user.ts <project> <email>
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const [projectId, email] = process.argv.slice(2)
  const { getProject } = await import('../lib/support/projects')
  const { findUserByEmail } = await import('../lib/support/db')
  const { providerFor } = await import('../lib/support/providers')
  const project = getProject(projectId)!
  const u = await findUserByEmail(project.databaseUrl!, email)
  console.log('DB', u && JSON.stringify({ credits: u.credits, extraCredits: u.extraCredits, plan: u.subscriptionPlan,
    type: u.subscriptionType, productId: u.productId, nextResetDate: u.nextResetDate, maxWords: u.maxWordsPerRequest }))
  const provider = providerFor(project)!
  const c = await provider.findCustomer({ email })
  const subs = c ? await provider.listSubscriptions(c) : []
  for (const s of subs) console.log('SUB', JSON.stringify({ id: s.id, status: s.status, product: s.productName, productId: (s as any).productId,
    interval: s.interval, amount: s.amount, periodEnd: s.currentPeriodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd }))
  const products = await provider.listProducts()
  for (const p of products) console.log('PRODUCT', p.id, p.name, p.interval, p.amount, 'credits:', project.creditMap[p.id] ?? '?')
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
