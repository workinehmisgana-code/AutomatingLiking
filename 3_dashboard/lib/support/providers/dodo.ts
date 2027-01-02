import type { Project } from "../projects";
import {
  BillingError,
  type BillingCustomer,
  type BillingOrder,
  type BillingProvider,
  type BillingRefund,
  type BillingSubscription,
  type ProviderCapabilities,
} from "./types";

/**
 * Dodo Payments adapter (https://docs.dodopayments.com/api-reference).
 *
 * Differences from Polar that shape this file:
 *  - Lists are { items: [...] } paged by page_size (max 100) / page_number.
 *  - A "customer" has customer_id; a subscription carries its customer inside.
 *  - An ORDER is a PAYMENT: money is refunded per payment, and the payment list
 *    has no product or refund info, so names come from the subscriptions and
 *    refunded amounts from the refunds list.
 *  - Refunds have no top-level amount: a partial refund is one line item
 *    ({ item_id: product id, amount }). The reason is free text.
 *  - Cancelling now is PATCH { status: "cancelled" }; at period end it is
 *    PATCH { cancel_at_next_billing_date: true }.
 *  - Amounts are minor units, as everywhere in this dashboard.
 */

type Page<T> = { items?: T[] };

type RawCustomer = { customer_id: string; email: string; name?: string | null; created_at?: string | null };

type RawSubscription = {
  subscription_id: string;
  status: string;
  recurring_pre_tax_amount?: number | null;
  currency?: string | null;
  created_at: string;
  next_billing_date?: string | null;
  previous_billing_date?: string | null;
  cancel_at_next_billing_date?: boolean | null;
  cancelled_at?: string | null;
  product_id?: string | null;
  product_name?: string | null;
  payment_frequency_interval?: string | null;
  payment_frequency_count?: number | null;
  customer?: { customer_id?: string; email?: string } | null;
};

type RawRefund = {
  refund_id: string;
  payment_id: string;
  status: string;
  amount?: number | null;
  currency?: string | null;
  reason?: string | null;
  created_at: string;
};

type RawPayment = {
  payment_id: string;
  status?: string | null;
  total_amount: number;
  currency: string;
  created_at: string;
  subscription_id?: string | null;
  refund_status?: "partial" | "full" | null;
  product_cart?: { product_id: string; quantity?: number }[] | null;
  refunds?: RawRefund[] | null;
};

type RawProduct = {
  product_id: string;
  name?: string | null;
  price?: number | null;
  currency?: string | null;
  is_recurring?: boolean;
  price_detail?: {
    payment_frequency_interval?: string;
    price?: number;
    currency?: string;
  } | null;
};

const CAPABILITIES: ProviderCapabilities = {
  refundsViaApi: true,
  // A plan change is scheduled for the next billing date with nothing billed.
  planChanges: true,
  // Not offered: Dodo documents no call that shortens the current period.
  billingPeriodChanges: false,
  immediateCancellation: true,
  partialRefunds: true,
  // Dodo keeps the reason as free text; the label is sent in front of any comment.
  refundReasons: [
    { value: "customer_request", label: "Customer request" },
    { value: "satisfaction_guarantee", label: "Satisfaction guarantee" },
    { value: "service_disruption", label: "Service disruption" },
    { value: "duplicate", label: "Duplicate charge" },
    { value: "fraudulent", label: "Fraudulent" },
    { value: "other", label: "Other" },
  ],
  cancellationNote:
    "Dodo Payments can either stop billing at the end of the paid period or cancel the subscription immediately.",
};

const REASON_TEXT = Object.fromEntries(CAPABILITIES.refundReasons.map((r) => [r.value, r.label]));

const PAID = new Set(["succeeded"]);
// A charge that is still settling. Failed and cancelled attempts are not orders.
const PENDING = new Set([
  "processing",
  "requires_customer_action",
  "requires_merchant_action",
  "requires_payment_method",
  "requires_confirmation",
  "requires_capture",
]);
const COUNTED_REFUND = new Set(["succeeded", "pending", "review"]);

export function createDodoProvider(project: Project): BillingProvider {
  if (!project.dodo) {
    throw new Error(`${project.label} has no DODO_PAYMENTS_API_KEY configured.`);
  }
  const { apiKey, environment } = project.dodo;
  const base = environment === "test_mode" ? "https://test.dodopayments.com" : "https://live.dodopayments.com";

  async function call<T>(
    path: string,
    init: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {},
  ): Promise<T> {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    const raw = await response.text();
    let body: unknown = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    if (!response.ok) throw new BillingError(describe(response.status, body), response.status, body, "dodo");
    return body as T;
  }

  function describe(status: number, body: unknown): string {
    const o = body as { message?: unknown; error?: unknown; code?: unknown } | null;
    const detail = typeof o?.message === "string" ? o.message : typeof o?.error === "string" ? o.error : null;
    if (status === 401) {
      return `Dodo Payments rejected the API key for ${project.label} (401). A ${
        environment === "test_mode" ? "test" : "live"
      }-mode key only works against ${environment === "test_mode" ? "test" : "live"} mode.`;
    }
    if (status === 403) return `The Dodo Payments key for ${project.label} lacks permission (403).`;
    if (status === 404) return "Not found in Dodo Payments (404).";
    return detail ? `Dodo Payments: ${detail}` : `Dodo Payments API error ${status}`;
  }

  const toCustomer = (r: RawCustomer): BillingCustomer => ({
    id: r.customer_id,
    email: r.email,
    name: r.name ?? null,
    createdAt: r.created_at ?? null,
  });

  const interval = (s: RawSubscription): string | null => {
    const unit = (s.payment_frequency_interval ?? "").toLowerCase();
    return unit || null;
  };

  const toSubscription = (r: RawSubscription): BillingSubscription => ({
    id: r.subscription_id,
    // "on_hold" means renewal failed and is being retried: the dashboard's name for that is past_due.
    status: r.status === "on_hold" ? "past_due" : r.status,
    amount: r.recurring_pre_tax_amount ?? null,
    currency: r.currency ? r.currency.toLowerCase() : null,
    interval: interval(r),
    createdAt: r.created_at,
    startedAt: r.created_at,
    currentPeriodEnd: r.next_billing_date ?? null,
    cancelAtPeriodEnd: Boolean(r.cancel_at_next_billing_date),
    endsAt: r.cancelled_at ?? (r.cancel_at_next_billing_date ? (r.next_billing_date ?? null) : null),
    productName: r.product_name ?? null,
  });

  const toRefund = (r: RawRefund, fallbackAmount = 0, fallbackCurrency = "usd"): BillingRefund => ({
    id: r.refund_id,
    amount: r.amount ?? fallbackAmount,
    currency: (r.currency ?? fallbackCurrency).toLowerCase(),
    status: r.status,
    reason: r.reason ?? null,
    createdAt: r.created_at,
    orderId: r.payment_id,
  });

  /** Refunded so far = the refunds that went through or are under way. */
  const refundedOf = (p: RawPayment, refunds: RawRefund[]): number => {
    const sum = refunds.filter((r) => COUNTED_REFUND.has(r.status)).reduce((s, r) => s + (r.amount ?? 0), 0);
    if (sum === 0 && p.refund_status === "full") return p.total_amount;
    return sum;
  };

  const toOrder = (p: RawPayment, refunds: RawRefund[], productName: string | null): BillingOrder => ({
    id: p.payment_id,
    status: p.status ?? "unknown",
    isPaid: PAID.has(p.status ?? ""),
    isPending: PENDING.has(p.status ?? ""),
    createdAt: p.created_at,
    totalAmount: p.total_amount,
    refundedAmount: refundedOf(p, refunds),
    currency: p.currency.toLowerCase(),
    productName,
    subscriptionId: p.subscription_id ?? null,
    // Dodo has no entitlements to pull back; access is revoked by cancelling.
    supportsBenefitRevocation: false,
  });

  async function subscriptionsOf(customerId: string): Promise<RawSubscription[]> {
    const data = await call<Page<RawSubscription>>("/subscriptions", {
      query: { customer_id: customerId, page_size: 100 },
    });
    return data.items ?? [];
  }

  async function refundsOf(customerId: string): Promise<RawRefund[]> {
    const data = await call<Page<RawRefund>>("/refunds", { query: { customer_id: customerId, page_size: 100 } });
    return data.items ?? [];
  }

  async function getSubscription(id: string): Promise<RawSubscription> {
    return call<RawSubscription>(`/subscriptions/${encodeURIComponent(id)}`);
  }

  return {
    kind: "dodo",
    label: "Dodo Payments",
    capabilities: CAPABILITIES,

    async findCustomer({ email, customerId }) {
      if (customerId) {
        try {
          return toCustomer(await call<RawCustomer>(`/customers/${encodeURIComponent(customerId)}`));
        } catch (error) {
          if (!(error instanceof BillingError && error.status === 404)) throw error;
        }
      }
      const normalized = email.trim().toLowerCase();
      if (!normalized) return null;
      const data = await call<Page<RawCustomer>>("/customers", { query: { email: normalized, page_size: 10 } });
      const exact = data.items?.find((c) => c.email?.toLowerCase() === normalized);
      return exact ? toCustomer(exact) : null;
    },

    async listSubscriptions(customer) {
      return (await subscriptionsOf(customer.id))
        .map(toSubscription)
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    },

    async listOrders(customer) {
      const [payments, refunds, subs] = await Promise.all([
        call<Page<RawPayment>>("/payments", { query: { customer_id: customer.id, page_size: 100 } }),
        refundsOf(customer.id).catch(() => [] as RawRefund[]),
        subscriptionsOf(customer.id).catch(() => [] as RawSubscription[]),
      ]);
      const names = new Map(subs.map((s) => [s.subscription_id, s.product_name ?? null]));
      return (payments.items ?? [])
        .filter((p) => PAID.has(p.status ?? "") || PENDING.has(p.status ?? ""))
        .map((p) =>
          toOrder(
            p,
            refunds.filter((r) => r.payment_id === p.payment_id),
            p.subscription_id ? (names.get(p.subscription_id) ?? null) : null,
          ),
        )
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    },

    async listRefunds(customer) {
      return (await refundsOf(customer.id)).map((r) => toRefund(r));
    },

    async getOrder(orderId) {
      const p = await call<RawPayment>(`/payments/${encodeURIComponent(orderId)}`);
      let name: string | null = null;
      if (p.subscription_id) {
        name = (await getSubscription(p.subscription_id).catch(() => null))?.product_name ?? null;
      }
      return toOrder(p, p.refunds ?? [], name);
    },

    async listProducts() {
      const data = await call<Page<RawProduct>>("/products", { query: { page_size: 100 } });
      return (data.items ?? []).map((p) => ({
        id: p.product_id,
        name: p.name ?? p.product_id,
        amount: p.price ?? p.price_detail?.price ?? null,
        currency: (p.currency ?? p.price_detail?.currency ?? "usd").toLowerCase(),
        interval: p.is_recurring ? (p.price_detail?.payment_frequency_interval ?? "month").toLowerCase() : null,
        archived: false,
      }));
    },

    async changePlan(subscriptionId, productId, opts) {
      // A subscription scheduled to cancel cannot take a plan change: undo the
      // cancellation first.
      if (opts?.resume) {
        await call(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
          method: "PATCH",
          body: { cancel_at_next_billing_date: false },
        });
      }
      // do_not_bill + next_billing_date is the combination that moves no money
      // now and issues no credit: the dashboard refunds the difference itself,
      // so anything else would compensate the customer twice.
      await call(`/subscriptions/${encodeURIComponent(subscriptionId)}/change-plan`, {
        method: "POST",
        body: {
          product_id: productId,
          quantity: 1,
          proration_billing_mode: "do_not_bill",
          effective_at: "next_billing_date",
        },
      });
      return toSubscription(await getSubscription(subscriptionId));
    },

    async createRefund(input) {
      const payment = await call<RawPayment>(`/payments/${encodeURIComponent(input.orderId)}`);
      // A partial refund is an amount against one line item: the product paid for.
      let itemId = payment.product_cart?.[0]?.product_id ?? null;
      if (!itemId && payment.subscription_id) {
        itemId = (await getSubscription(payment.subscription_id)).product_id ?? null;
      }
      if (!itemId) {
        throw new BillingError("Could not tell which product this payment was for, so it cannot be refunded here.", 400, null, "dodo");
      }
      const label = REASON_TEXT[input.reason] ?? input.reason;
      const reason = (input.comment ? `${label}: ${input.comment}` : label).slice(0, 3000);
      const raw = await call<RawRefund>("/refunds", {
        method: "POST",
        body: {
          payment_id: input.orderId,
          reason,
          items: [{ item_id: itemId, amount: input.amount, tax_inclusive: true }],
        },
      });
      return toRefund(raw, input.amount, payment.currency);
    },

    async cancelSubscription(subscriptionId, atPeriodEnd) {
      const raw = await call<RawSubscription>(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        method: "PATCH",
        body: atPeriodEnd
          ? { cancel_at_next_billing_date: true }
          : { status: "cancelled", cancel_reason: "cancelled_by_merchant" },
      });
      return toSubscription(raw);
    },
  };
}
