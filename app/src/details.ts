import type { Place } from "./domain.ts";

type FactKind = "visit" | "best" | "hours" | "fee" | "station" | "tip" | "heritage" | "since" | "web";

type Fact = { kind: FactKind; label: string; value: string; href?: string; note?: string };

const SINCE_LABEL: Partial<Record<Place["cat"], string>> = {
  religious: "Founded",
  museum: "Opened",
  nature: "Opened",
  entertainment: "Opened",
  food: "Since",
};

export function placeFacts(p: Place): Fact[] {
  const facts: (Fact | null)[] = [
    p.hours ? { kind: "hours", label: "Hours", value: p.hours, note: checkNote(p.hoursAsOf) } : null,
    p.fee ? { kind: "fee", label: "Admission", value: p.fee, note: p.feeAsOf ? checkNote(p.feeAsOf) : undefined } : null,
    p.station ? { kind: "station", label: "Nearest station", value: stationText(p.station) } : null,
    p.visit ? { kind: "visit", label: "Time to allow", value: p.visit } : null,
    p.best ? { kind: "best", label: "Best time", value: p.best } : null,
    p.tip ? { kind: "tip", label: "Tip", value: p.tip } : null,
    p.heritage ? { kind: "heritage", label: "Heritage", value: p.heritage } : null,
    p.since ? { kind: "since", label: SINCE_LABEL[p.cat] ?? "Built", value: p.since } : null,
    p.web && hostname(p.web) ? { kind: "web", label: "Website", value: hostname(p.web)!, href: p.web } : null,
  ];
  return facts.filter((f): f is Fact => f !== null);
}

/** Publishers whose names travellers recognise, keyed by registrable domain (subdomains included). */
const PUBLISHERS: readonly (readonly [domain: string, name: string])[] = [
  ["japan-guide.com", "Japan Guide"],
  ["timeout.com", "Time Out"],
  ["wikivoyage.org", "Wikivoyage"],
  ["lonelyplanet.com", "Lonely Planet"],
  ["gotokyo.org", "GO TOKYO"],
  ["smartshanghai.com", "SmartShanghai"],
  ["wikipedia.org", "Wikipedia"],
];

/** Display name for a source URL: the publisher where known, otherwise the bare domain. */
export function publisherName(url: string): string | null {
  const host = hostname(url);
  if (!host) return null;
  return PUBLISHERS.find(([d]) => host === d || host.endsWith(`.${d}`))?.[1] ?? host;
}

/** A place's sources as publisher links, deduplicated by publisher (first URL wins). */
export function recommendedBy(p: Place): { name: string; url: string }[] {
  const seen = new Set<string>();
  const out: { name: string; url: string }[] = [];
  for (const url of p.sources ?? []) {
    const name = publisherName(url);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, url });
  }
  return out;
}

function checkNote(listed: string | undefined): string {
  return listed ? `Listed in ${listed}, check before you go` : "Check before you go";
}

function hostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function stationText(s: NonNullable<Place["station"]>): string {
  const lines = s.lines.length ? ` · ${s.lines.map((l) => (/^\d+$/.test(l) ? `Line ${l}` : l)).join(", ")}` : "";
  return `${s.name}${lines} · ${s.walk} min walk`;
}

export function photoCredit(p: Place): { text: string; href: string } | null {
  if (!p.img || !p.photo) return null;
  const by = p.photo.by ? `${p.photo.by}, ` : "";
  return { text: `Photo: ${by}${p.photo.license}`, href: p.photo.url };
}
