import crypto from "crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

const TRADE_TO_INDUSTRY: Record<string, string> = {
  plumber: "Plumbing",
  plumbing: "Plumbing",
  electrician: "Electrical",
  electrical: "Electrical",
  landscaper: "Landscaping",
  landscaping: "Landscaping",
  builder: "Building & Construction",
  carpenter: "Carpentry",
  roofer: "Roofing",
  painter: "Painting",
  mechanic: "Automotive",
  locksmith: "Locksmith",
  solar: "Solar",
  dentist: "Dental",
  physiotherapist: "Physiotherapy",
  optometrist: "Optometry",
  accountant: "Accounting",
  lawyer: "Legal",
  real_estate: "Real Estate",
  cleaner: "Cleaning",
  tiler: "Tiling",
  plasterer: "Plastering",
  concreter: "Concreting",
  hvac: "HVAC & Air Conditioning",
};

const STATE_TO_IANA_TZ: Record<string, string> = {
  NSW: "Australia/Sydney",
  ACT: "Australia/Sydney",
  VIC: "Australia/Melbourne",
  TAS: "Australia/Hobart",
  QLD: "Australia/Brisbane",
  SA: "Australia/Adelaide",
  NT: "Australia/Darwin",
  WA: "Australia/Perth",
};

// In-memory state for mock mode (when DATABASE_URL is unset)
export const mockUsedState = new Map<number, { used: boolean; usedAt: string | null }>();

let schemaInitialized = false;

export async function ensureUsedColumns(): Promise<void> {
  if (schemaInitialized || !process.env.DATABASE_URL) return;
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE businesses
      ADD COLUMN IF NOT EXISTS is_used BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
    `);
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS idx_businesses_trade_is_used
      ON businesses (LOWER(trade), is_used);
    `);
    schemaInitialized = true;
  } catch (err) {
    console.error("[v1/leads] Schema ensure warning:", err);
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates access to /api/v1/leads* endpoints:
 * - If LEADS_API_KEY is NOT set in env, requests are allowed directly.
 * - If LEADS_API_KEY IS set, allows either a valid API key (x-api-key, Bearer token, or ?apiKey=)
 *   OR an active browser session cookie (`ausleads_session`) from the Next.js frontend.
 */
export function verifyLeadsApiAccess(request: Request): { authorized: boolean; error?: string } {
  const configuredKey = process.env.LEADS_API_KEY?.trim();
  if (!configuredKey) {
    return { authorized: true };
  }

  // 1. Check active Next.js UI session cookie
  try {
    const sessionCookie = cookies().get("ausleads_session")?.value;
    if (sessionCookie && sessionCookie.trim().length > 0) {
      return { authorized: true };
    }
  } catch {
    // Ignore cookie read issues outside request context
  }

  // 2. Check x-api-key header, Authorization: Bearer <key>, or ?apiKey= query param
  const headerKey = request.headers.get("x-api-key")?.trim();
  const authHeader = request.headers.get("authorization")?.trim();
  const bearerKey = authHeader?.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : undefined;
  const urlKey = new URL(request.url).searchParams.get("apiKey")?.trim() || undefined;

  const provided = headerKey || bearerKey || urlKey;
  if (provided && safeEqual(provided, configuredKey)) {
    return { authorized: true };
  }

  return {
    authorized: false,
    error: "Unauthorized. Provide a valid 'x-api-key' or 'Authorization: Bearer <LEADS_API_KEY>' header.",
  };
}

export function formatIndustry(trade?: string | null): string {
  if (!trade) return "";
  const key = trade.trim().toLowerCase();
  if (TRADE_TO_INDUSTRY[key]) return TRADE_TO_INDUSTRY[key];
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getAuTimezone(state?: string | null): string {
  if (!state) return "";
  const st = state.trim().toUpperCase();
  const iana = STATE_TO_IANA_TZ[st];
  if (!iana) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-AU", {
      timeZone: iana,
      timeZoneName: "short",
    }).formatToParts(new Date());
    const tzName = parts.find((p) => p.type === "timeZoneName")?.value || "";
    if (["AEDT", "AEST", "ACDT", "ACST", "AWST"].includes(tzName)) {
      return tzName;
    }
  } catch {
    // Fallback below
  }
  const month = new Date().getUTCMonth() + 1;
  const inDst = month >= 10 || month <= 3;
  if (["NSW", "ACT", "VIC", "TAS"].includes(st)) return inDst ? "AEDT" : "AEST";
  if (st === "SA") return inDst ? "ACDT" : "ACST";
  if (st === "QLD") return "AEST";
  if (st === "NT") return "ACST";
  if (st === "WA") return "AWST";
  return "";
}

export function formatWebsite(website?: string | null): string {
  const raw = (website || "").trim();
  if (!raw || ["#", "-", "none", "null", "n/a"].includes(raw.toLowerCase())) {
    return "NO WEBSITE";
  }
  if (raw.toUpperCase() === "NO WEBSITE") {
    return "NO WEBSITE";
  }
  const cleaned = raw
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .trim();
  return cleaned || "NO WEBSITE";
}

export function formatAuAddress(
  address?: string | null,
  suburb?: string | null,
  state?: string | null,
  postcode?: string | null
): string {
  const addr = (address || "").trim();
  const sub = (suburb || "").trim();
  const st = (state || "").trim().toUpperCase();
  const pc = (postcode || "").trim();
  const locality = [sub, st, pc].filter(Boolean).join(" ").trim();
  if (addr && locality) {
    const addrLower = addr.toLowerCase();
    if ((sub && addrLower.includes(sub.toLowerCase())) || (pc && addr.includes(pc))) {
      return addr;
    }
    return `${addr}, ${locality}`;
  }
  return addr || locality;
}

export function formatApiLeadRecord(r: any) {
  const isUsed = Boolean(r.is_used);
  const usedAt = r.used_at ? new Date(r.used_at).toISOString() : null;

  return {
    id: Number(r.id),
    status: isUsed ? "used" : "unused",
    used: isUsed,
    used_at: usedAt,
    category: (r.trade || "").trim(),
    company_name: (r.business_name || r.trading_name || "").trim(),
    contact_name: (r.owner_name_full || r.owner_display_name || r.founder_name || "").trim(),
    role: (r.owner_role || r.founder_role || "").trim(),
    company_size: (r.company_size || "").trim(),
    website: formatWebsite(r.website),
    email: (r.email_published || "").trim(),
    phone: (r.phone_e164 || r.phone || "").trim(),
    address: formatAuAddress(r.address, r.suburb, r.state, r.postcode),
    industry: formatIndustry(r.trade),
    timezone: getAuTimezone(r.state),
    state: (r.state || "").trim(),
    suburb: (r.suburb || "").trim(),
    abn: (r.abn || "").trim(),
    tier: (r.tier || "Standard").trim(),
    score: Number(r.score || 0),
  };
}
