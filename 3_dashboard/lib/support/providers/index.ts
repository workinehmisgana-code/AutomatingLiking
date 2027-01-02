import type { Project, ProviderKind } from "../projects";
import { createDodoProvider } from "./dodo";
import { createFreemiusProvider } from "./freemius";
import { createLemonSqueezyProvider } from "./lemonsqueezy";
import { createPolarProvider } from "./polar";
import type { BillingProvider } from "./types";

export * from "./types";

const CREDENTIALS: Record<ProviderKind, (p: Project) => unknown> = {
  polar: (p) => p.polar,
  lemonsqueezy: (p) => p.lemon,
  freemius: (p) => p.freemius,
  dodo: (p) => p.dodo,
};

/** The providers this project can talk to: its current one first, then earlier ones that have credentials. */
export function providerKinds(project: Project): ProviderKind[] {
  return [project.provider, ...(project.legacyProviders ?? [])].filter((kind) => Boolean(CREDENTIALS[kind](project)));
}

function build(project: Project, kind: ProviderKind): BillingProvider {
  switch (kind) {
    case "dodo":
      return createDodoProvider(project);
    case "freemius":
      return createFreemiusProvider(project);
    case "lemonsqueezy":
      return createLemonSqueezyProvider(project);
    default:
      return createPolarProvider(project);
  }
}

/**
 * The provider for a project: its current one, or — when `kind` names it — an
 * earlier one the project is allowed to use. Null when it has no credentials
 * (or `kind` is not one of the project's providers).
 */
export function providerFor(project: Project, kind?: string | null): BillingProvider | null {
  const wanted = (kind as ProviderKind | null | undefined) || project.provider;
  if (!providerKinds(project).includes(wanted)) return null;
  return build(project, wanted);
}

/** Every provider to try for this project, current first. */
export function providersFor(project: Project): BillingProvider[] {
  return providerKinds(project).map((kind) => build(project, kind));
}

export function formatMoney(minor: number | null | undefined, currency = "usd"): string {
  if (minor === null || minor === undefined) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}
