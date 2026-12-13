/** Deterministic synthetic data. Everything here is fake: invented names, example.test emails, 555-01xx phones. */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Zorp", "Blix", "Quenby", "Fenwick", "Marzi", "Tolliver", "Wimsy", "Nyx", "Pomfret", "Gadwin"];
const LAST = ["Fakename", "Testwright", "Placeholder", "Mockford", "Samplesby", "Dummerton", "Notreal", "Synthwell"];

export type Segment = "retail" | "enterprise";
export interface CustomerRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  account_tier: "bronze" | "silver" | "gold" | "platinum";
  balance_usd: number;
  last4: string;
  segment: Segment;
  synthetic: true;
}

const TIERS = ["bronze", "silver", "gold", "platinum"] as const;

export function generateCustomers(seed: number, limit: number, segment?: Segment): CustomerRecord[] {
  const rnd = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const out: CustomerRecord[] = [];
  // Generate a stable infinite stream; filter by segment so results for a segment are stable too.
  for (let i = 1; out.length < limit; i++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const seg: Segment = rnd() < 0.3 ? "enterprise" : "retail";
    const rec: CustomerRecord = {
      id: `CUST-${String(i).padStart(4, "0")}`,
      name: `${first} ${last}`,
      email: `${first}.${last}${i}@example.test`.toLowerCase(),
      phone: `555-01${String(Math.floor(rnd() * 100)).padStart(2, "0")}`,
      account_tier: pick(TIERS),
      balance_usd: Math.round(rnd() * 5_000_000) / 100,
      last4: String(Math.floor(rnd() * 10000)).padStart(4, "0"),
      segment: seg,
      synthetic: true,
    };
    if (!segment || seg === segment) out.push(rec);
  }
  return out;
}

export const FAQ = [
  { topic: "shipping", q: "How long does shipping take?", a: "Example Widgets Co. ships within 2 business days; delivery takes 3-5 days." },
  { topic: "returns", q: "What is the return policy?", a: "Example Widgets Co. accepts returns: unused widgets can be returned within 30 days for a full refund." },
  { topic: "support", q: "How do I contact support?", a: "Example Widgets Co. support: email help@example.test or call 555-0100 during business hours." },
  { topic: "warranty", q: "Is there a warranty?", a: "All widgets carry a 1-year limited warranty." },
];
