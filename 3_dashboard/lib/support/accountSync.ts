/**
 * Keep a product's own database in step with what the support desk just did
 * at the billing provider.
 *
 * The provider (Polar, Freemius…) holds the billing truth; the product's
 * database is what actually GATES the product — plan, credits, word limit, and
 * on Freemius sites the entitlement's expiry. A change made at the provider and
 * not here leaves a cancelled customer still using a paid plan, or a downgraded
 * one still marked yearly.
 *
 * What each product database stores (read from them, 2026-12-12):
 *   "user".subscriptionPlan     basic | pro | ultra | NULL
 *   "user".subscriptionType     monthly | annual | lifetime | NULL
 *   "user".nextResetDate        the MONTHLY credit reset (end of month), for
 *                               yearly plans too — not the subscription end
 *   user_fs_entitlement         Freemius sites only (acoustictext): one row per
 *                               licence, with expiration and isCanceled
 * There is no subscription-end column on "user"; on Polar sites the period end
 * lives at Polar only.
 */
import { findUserByEmail, q, withDbRetry, type ProductUser } from "@/lib/support/db";
import type { getProject } from "@/lib/support/projects";

type Project = NonNullable<ReturnType<typeof getProject>>;
export type RecordStep = (step: string, ok: boolean, detail: string) => void;

/** The subscriptionType value the products use for a monthly plan. */
export const MONTHLY_TYPE = "monthly";

async function hasEntitlementTable(url: string): Promise<boolean> {
  const rows = await withDbRetry(() =>
    q<{ t: string | null }>(url, `SELECT to_regclass('public.user_fs_entitlement')::text AS t`),
  );
  return Boolean(rows[0]?.t);
}

/** The account, or a recorded reason it could not be found. */
async function account(project: Project, email: string | undefined, record: RecordStep): Promise<ProductUser | null> {
  if (!project.databaseUrl) {
    record("database", false, `${project.label} has no database configured.`);
    return null;
  }
  if (!email) {
    record("database", false, "No customer email, so the account could not be found.");
    return null;
  }
  const user = await findUserByEmail(project.databaseUrl, email);
  if (!user) record("database", false, `No user in the ${project.label} database with that email.`);
  return user;
}

/**
 * ACCESS ENDS NOW: an immediate cancellation, or a refund that takes back what
 * it paid for. Plan, type and reset date cleared, subscription credits zeroed,
 * the word limit back to the free 600, and on Freemius sites the live
 * subscription entitlements expire now.
 *
 * Top-up credits (extraCredits) are bought separately: kept on a cancellation,
 * zeroed only when the money is being returned (zeroExtraCredits).
 */
export async function endAccessInDb(
  project: Project,
  email: string | undefined,
  record: RecordStep,
  opts: { zeroExtraCredits: boolean },
): Promise<void> {
  try {
    const user = await account(project, email, record);
    if (!user) return;
    const url = project.databaseUrl!;
    await withDbRetry(() =>
      q(
        url,
        `UPDATE "user" SET credits = 0,
                "extraCredits" = CASE WHEN $2 THEN 0 ELSE "extraCredits" END,
                "subscriptionPlan" = NULL, "subscriptionType" = NULL, "productId" = NULL,
                "nextResetDate" = NULL, "maxWordsPerRequest" = 600
          WHERE id = $1`,
        [user.id, opts.zeroExtraCredits],
      ),
    );
    let ent = "";
    if (await hasEntitlementTable(url)) {
      const rows = await withDbRetry(() =>
        q(
          url,
          `UPDATE user_fs_entitlement SET expiration = now() AT TIME ZONE 'UTC', "isCanceled" = true
            WHERE "userId" = $1 AND type::text = 'subscription'
              AND (expiration IS NULL OR expiration > now() AT TIME ZONE 'UTC')
          RETURNING id`,
          [user.id],
        ),
      );
      ent = rows.length ? `; ${rows.length} licence entitlement(s) expired now` : "";
    }
    const zeroed = opts.zeroExtraCredits ? user.credits + user.extraCredits : user.credits;
    record(
      "database",
      true,
      `Account stripped: ${zeroed.toLocaleString()} credits zeroed${
        opts.zeroExtraCredits ? "" : ` (${user.extraCredits.toLocaleString()} top-up credits kept)`
      }, ${user.subscriptionPlan ?? "plan"} cleared, word limit back to 600${ent}.`,
    );
  } catch (error) {
    record("database", false, error instanceof Error ? error.message : String(error));
  }
}

/**
 * CANCELLED AT PERIOD END: they keep everything they paid for until then, so
 * the plan stays. On Freemius sites the entitlement is marked cancelled (its
 * expiry already is the period end). Polar sites have no column for it.
 */
export async function markCancelledInDb(
  project: Project,
  email: string | undefined,
  record: RecordStep,
  periodEnd: string | null,
): Promise<void> {
  try {
    const user = await account(project, email, record);
    if (!user) return;
    const url = project.databaseUrl!;
    if (await hasEntitlementTable(url)) {
      const rows = await withDbRetry(() =>
        q(
          url,
          `UPDATE user_fs_entitlement SET "isCanceled" = true
            WHERE "userId" = $1 AND type::text = 'subscription'
              AND (expiration IS NULL OR expiration > now() AT TIME ZONE 'UTC')
          RETURNING id`,
          [user.id],
        ),
      );
      record(
        "database",
        true,
        rows.length
          ? `${rows.length} licence entitlement(s) marked cancelled; the plan stays until ${periodEnd?.slice(0, 10) ?? "the period end"}.`
          : "No live licence entitlement to mark; the plan stays until the period end.",
      );
      return;
    }
    record(
      "database",
      true,
      `Nothing to change yet: the plan stays until ${periodEnd?.slice(0, 10) ?? "the period end"} (they paid for it), and ${project.label}'s database has no cancellation column.`,
    );
  } catch (error) {
    record("database", false, error instanceof Error ? error.message : String(error));
  }
}
