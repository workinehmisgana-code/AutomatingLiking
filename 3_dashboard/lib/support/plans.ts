/**
 * Credit allocation lookup. The authoritative source is each project's
 * `creditMap` (productId → credits, from `<PREFIX>_CREDIT_MAP`); this file only
 * holds the fallback used when a product isn't mapped but the stored plan name
 * is recognisable.
 */
export function creditsForPlanName(plan?: string | null, projectId?: string): number | null {
  // Humlexic's plans grant more than the older sites' (its own pricing:
  // basic 10,000 · pro 45,000 · ultra 100,000 · lifetime 20,000 a month).
  if (projectId === "humlexic") {
    switch (plan?.toLowerCase()) {
      case "basic":
        return 10000;
      case "pro":
        return 45000;
      case "ultra":
        return 100000;
      case "lifetime":
        return 20000;
    }
  }
  switch (plan?.toLowerCase()) {
    case "basic":
      return 5000;
    case "pro":
    case "lifetime":
      return 20000;
    case "ultra":
      return 45000;
    default:
      return null;
  }
}
