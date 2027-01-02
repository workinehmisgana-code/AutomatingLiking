import { supportGuard } from "@/lib/support/auth";
import { NextResponse } from "next/server";
import { getProject } from "@/lib/support/projects";
import { BillingError, providerFor } from "@/lib/support/providers";
import { endAccessInDb, markCancelledInDb } from "@/lib/support/accountSync";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

type Body = {
  projectId?: string;
  /** The provider that holds this customer (the current one, or an earlier one of the project). */
  provider?: string;
  subscriptionId?: string;
  /** true = keep access until the paid period ends; false = revoke now. */
  atPeriodEnd?: boolean;
  /** The customer, so the product's own database follows the cancellation. */
  email?: string;
  confirm?: string;
};

export async function POST(request: Request) {
  const denied = await supportGuard();
  if (denied) return denied;
  const body = (await request.json()) as Body;

  const project = body.projectId ? getProject(body.projectId) : null;
  if (!project) {
    return NextResponse.json({ error: "projectId is required" }, { status: 400 });
  }
  const provider = providerFor(project, body.provider);
  if (!provider) {
    return NextResponse.json(
      { error: `${project.label} has no billing credentials configured.` },
      { status: 400 },
    );
  }
  if (!body.subscriptionId) {
    return NextResponse.json({ error: "subscriptionId is required" }, { status: 400 });
  }
  if (body.confirm !== body.subscriptionId) {
    return NextResponse.json(
      { error: "Confirmation does not match the subscription id" },
      { status: 400 },
    );
  }

  // LemonSqueezy has no immediate revoke — force the grace-period behaviour so
  // the response can't claim something the provider didn't do.
  const atPeriodEnd = provider.capabilities.immediateCancellation
    ? (body.atPeriodEnd ?? true)
    : true;

  try {
    const subscription = await provider.cancelSubscription(body.subscriptionId, atPeriodEnd);
    // THE PRODUCT'S DATABASE TOO: access ending now is taken away there now;
    // a period-end cancellation keeps the plan (they paid for it) and only marks
    // what the database can record.
    const steps: { step: string; ok: boolean; detail: string }[] = [];
    const record = (step: string, ok: boolean, detail: string) => steps.push({ step, ok, detail });
    if (atPeriodEnd) {
      await markCancelledInDb(project, body.email, record, subscription?.currentPeriodEnd ?? null);
    } else {
      await endAccessInDb(project, body.email, record, { zeroExtraCredits: false });
    }
    return NextResponse.json({
      ok: true,
      subscription,
      steps,
      atPeriodEnd,
      downgradedToPeriodEnd: body.atPeriodEnd === false && !provider.capabilities.immediateCancellation,
    });
  } catch (error) {
    if (error instanceof BillingError) {
      return NextResponse.json({ error: error.message, details: error.body }, { status: 502 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
