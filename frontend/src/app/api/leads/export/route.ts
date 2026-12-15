import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_LEADS, MOCK_USERS } from "@/data/mockData";

export const dynamic = "force-dynamic";

const EXPORT_HEADERS = [
  "Company Name",
  "Contact Name",
  "Role",
  "Company Size",
  "Website",
  "Email",
  "Phone",
  "Address",
  "Industry",
  "Timezone",
];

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

function formatIndustry(trade?: string | null): string {
  if (!trade) return "";
  const key = trade.trim().toLowerCase();
  if (TRADE_TO_INDUSTRY[key]) return TRADE_TO_INDUSTRY[key];
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getAuTimezone(state?: string | null): string {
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

function formatAuAddress(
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

function formatWebsite(website?: string | null): string {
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

function escapeCSV(val: any): string {
  if (val === null || val === undefined) return "";
  const str = String(val).trim();
  if (!str) return "";
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    // 1. Resolve Session User & Role
    const cookieStore = cookies();
    let sessionUserId = cookieStore.get("ausleads_session")?.value;
    if (!sessionUserId) {
      sessionUserId = searchParams.get("userId") || undefined;
    }

    let sessionUser: { id: string; role: string; name: string } | null = null;
    if (sessionUserId && process.env.DATABASE_URL) {
      try {
        const u = await prisma.user.findUnique({
          where: { id: sessionUserId },
          select: { id: true, role: true, name: true },
        });
        if (u) sessionUser = u;
      } catch (e) {
        console.error("Session user check error in export:", e);
      }
    } else if (sessionUserId) {
      const mockU = MOCK_USERS.find((u) => u.id === sessionUserId);
      if (mockU) sessionUser = { id: mockU.id, role: mockU.role, name: mockU.name };
    }

    // Default to mock if no DATABASE_URL
    if (!process.env.DATABASE_URL) {
      return generateMockCSVResponse(sessionUser, searchParams);
    }

    const search = searchParams.get("search")?.trim() || "";
    const trade = searchParams.get("trade")?.trim() || "all";
    const tier = searchParams.get("tier")?.trim() || "all";
    const state = searchParams.get("state")?.trim() || "all";
    const onlyFounders = searchParams.get("onlyFounders") === "true";
    const source = searchParams.get("source")?.trim() || "all";
    const phoneType = searchParams.get("phoneType")?.trim() || "all";
    const managerIdParam = searchParams.get("managerId")?.trim();
    const assignedParam = searchParams.get("assigned")?.trim();
    const memberIdParam = searchParams.get("memberId")?.trim();
    const memberAssignedParam = searchParams.get("memberAssigned")?.trim();

    const conditions: string[] = ["1=1"];
    const params: (string | number)[] = [];
    let paramIdx = 1;

    // 2. Strict Role Isolation Filters:
    if (sessionUser && sessionUser.role === "member") {
      // Member can ONLY export leads assigned specifically to them
      conditions.push(`b.assigned_member_id = $${paramIdx++}`);
      params.push(sessionUser.id);
    } else if (sessionUser && sessionUser.role === "manager") {
      // Manager can ONLY export leads allocated to them by the Admin
      conditions.push(`b.assigned_manager_id = $${paramIdx++}`);
      params.push(sessionUser.id);

      if (memberAssignedParam === "unassigned") {
        conditions.push(`(b.assigned_member_id IS NULL OR trim(b.assigned_member_id) = '')`);
      } else if (memberAssignedParam === "assigned") {
        conditions.push(`(b.assigned_member_id IS NOT NULL AND trim(b.assigned_member_id) != '')`);
      } else if (memberAssignedParam && memberAssignedParam !== "all") {
        conditions.push(`b.assigned_member_id = $${paramIdx++}`);
        params.push(memberAssignedParam);
      } else if (memberIdParam && memberIdParam !== "all") {
        conditions.push(`b.assigned_member_id = $${paramIdx++}`);
        params.push(memberIdParam);
      }
    } else {
      // Admin: Full visibility with optional filters
      if (managerIdParam && managerIdParam !== "all") {
        conditions.push(`b.assigned_manager_id = $${paramIdx++}`);
        params.push(managerIdParam);
      } else if (assignedParam) {
        if (assignedParam === "unassigned") {
          conditions.push(`(b.assigned_manager_id IS NULL OR trim(b.assigned_manager_id) = '')`);
        } else if (assignedParam === "assigned") {
          conditions.push(`(b.assigned_manager_id IS NOT NULL AND trim(b.assigned_manager_id) != '')`);
        } else if (assignedParam !== "all") {
          conditions.push(`b.assigned_manager_id = $${paramIdx++}`);
          params.push(assignedParam);
        }
      }

      if (memberIdParam && memberIdParam !== "all") {
        conditions.push(`b.assigned_member_id = $${paramIdx++}`);
        params.push(memberIdParam);
      } else if (memberAssignedParam) {
        if (memberAssignedParam === "unassigned") {
          conditions.push(`(b.assigned_member_id IS NULL OR trim(b.assigned_member_id) = '')`);
        } else if (memberAssignedParam === "assigned") {
          conditions.push(`(b.assigned_member_id IS NOT NULL AND trim(b.assigned_member_id) != '')`);
        } else if (memberAssignedParam !== "all") {
          conditions.push(`b.assigned_member_id = $${paramIdx++}`);
          params.push(memberAssignedParam);
        }
      }
    }

    // 3. Attribute Filters (Search, Trade, Tier, Phone, etc.)
    if (search) {
      conditions.push(`(
        b.business_name ILIKE $${paramIdx} OR 
        b.trading_name ILIKE $${paramIdx} OR 
        b.trade ILIKE $${paramIdx} OR 
        b.suburb ILIKE $${paramIdx} OR 
        b.state ILIKE $${paramIdx} OR 
        b.owner_name_full ILIKE $${paramIdx} OR 
        b.owner_display_name ILIKE $${paramIdx} OR 
        b.abn ILIKE $${paramIdx} OR 
        b.phone_e164 ILIKE $${paramIdx} OR 
        b.email_published ILIKE $${paramIdx}
      )`);
      params.push(`%${search}%`);
      paramIdx++;
    }

    if (trade && trade !== "all") {
      conditions.push(`b.trade ILIKE $${paramIdx++}`);
      params.push(trade);
    }

    if (tier && tier !== "all") {
      if (tier.toLowerCase() === "premium") {
        conditions.push(`b.tier IN ('Premium', 'Premium A', 'Premium B')`);
      } else if (tier.toLowerCase() === "standard") {
        conditions.push(`b.tier = 'Standard'`);
      } else if (tier.toLowerCase() === "low") {
        conditions.push(`(b.tier = 'Low' OR b.tier IS NULL OR b.tier NOT IN ('Premium', 'Premium A', 'Premium B', 'Standard'))`);
      }
    }

    if (state && state !== "all") {
      conditions.push(`b.state ILIKE $${paramIdx++}`);
      params.push(state);
    }

    if (onlyFounders) {
      conditions.push(`(b.owner_verified = TRUE OR (b.owner_name_full IS NOT NULL AND trim(b.owner_name_full) != ''))`);
    }

    if (source === "facebook_scraper") {
      conditions.push(`'facebook_page' = ANY(b.source_names)`);
    }

    if (phoneType && phoneType !== "all") {
      if (phoneType === "mobile" || phoneType === "au_mobile") {
        conditions.push(`(b.phone_e164 ILIKE '+614%' OR b.phone_e164 ILIKE '04%' OR b.has_mobile = TRUE)`);
      } else if (phoneType === "landline" || phoneType === "other") {
        conditions.push(`(b.phone_e164 IS NOT NULL AND trim(b.phone_e164) != '' AND b.phone_e164 NOT ILIKE '+614%' AND b.phone_e164 NOT ILIKE '04%' AND (b.has_mobile = FALSE OR b.has_mobile IS NULL))`);
      } else if (phoneType === "no_phone") {
        conditions.push(`(b.phone_e164 IS NULL OR trim(b.phone_e164) = '')`);
      }
    }

    const whereClause = conditions.join(" AND ");

    // 4. Query All Matching Leads with Manager & Member Names
    const querySql = `
      SELECT 
        b.id,
        b.business_name,
        b.trading_name,
        b.trade,
        b.tier,
        b.score,
        b.phone_e164,
        b.has_mobile,
        b.email_published,
        b.email_status,
        b.website,
        b.website_live,
        b.address,
        b.suburb,
        b.state,
        b.postcode,
        b.abn,
        b.abn_status,
        b.entity_type,
        b.owner_name_full,
        b.owner_display_name,
        b.owner_role,
        b.owner_verified,
        b.licence_claimed,
        b.licence_status,
        mgr.name AS assigned_manager_name,
        mbr.name AS assigned_member_name,
        b.created_at
      FROM businesses b
      LEFT JOIN users mgr ON b.assigned_manager_id = mgr.id
      LEFT JOIN users mbr ON b.assigned_member_id = mbr.id
      WHERE ${whereClause}
      ORDER BY b.owner_verified DESC, (b.phone_e164 IS NOT NULL) DESC, (b.email_published IS NOT NULL) DESC, b.id DESC;
    `;

    const rows = await prisma.$queryRawUnsafe<any[]>(querySql, ...params);

    // 5. Build CSV Rows (Standardized 10-Column Format)
    const csvLines: string[] = [];
    csvLines.push(EXPORT_HEADERS.join(","));

    for (const r of rows) {
      const line = [
        escapeCSV(r.business_name || r.trading_name),
        escapeCSV(r.owner_name_full || r.owner_display_name),
        escapeCSV(r.owner_role),
        escapeCSV(r.company_size || ""),
        escapeCSV(formatWebsite(r.website)),
        escapeCSV(r.email_published),
        escapeCSV(r.phone_e164),
        escapeCSV(formatAuAddress(r.address, r.suburb, r.state, r.postcode)),
        escapeCSV(formatIndustry(r.trade)),
        escapeCSV(getAuTimezone(r.state)),
      ];
      csvLines.push(line.join(","));
    }

    // 6. Generate filename based on role and date
    const dateStr = new Date().toISOString().substring(0, 10);
    let fileName = `AusLeads_Commercial_Leads_${dateStr}.csv`;
    if (sessionUser?.role === "manager") {
      const cleanName = sessionUser.name.replace(/[^a-zA-Z0-9]/g, "_");
      fileName = `AusLeads_Manager_${cleanName}_Leads_${dateStr}.csv`;
    } else if (sessionUser?.role === "member") {
      const cleanName = sessionUser.name.replace(/[^a-zA-Z0-9]/g, "_");
      fileName = `AusLeads_Member_${cleanName}_Leads_${dateStr}.csv`;
    } else if (sessionUser?.role === "admin") {
      fileName = `AusLeads_Admin_All_Leads_${dateStr}.csv`;
    }

    // Prepend UTF-8 BOM (\uFEFF) so Excel on Windows/Mac properly parses all characters
    const csvContent = "\uFEFF" + csvLines.join("\r\n");

    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    console.error("Leads CSV export error:", error);
    return NextResponse.json(
      { error: "Failed to export leads", details: String(error?.message || error) },
      { status: 500 }
    );
  }
}

function generateMockCSVResponse(
  sessionUser: { id: string; role: string; name: string } | null,
  searchParams: URLSearchParams
) {
  const dateStr = new Date().toISOString().substring(0, 10);
  let fileName = `AusLeads_Export_${dateStr}.csv`;
  if (sessionUser?.role === "manager") {
    fileName = `AusLeads_Manager_${sessionUser.name.replace(/[^a-zA-Z0-9]/g, "_")}_${dateStr}.csv`;
  } else if (sessionUser?.role === "member") {
    fileName = `AusLeads_Member_${sessionUser.name.replace(/[^a-zA-Z0-9]/g, "_")}_${dateStr}.csv`;
  } else if (sessionUser?.role === "admin") {
    fileName = `AusLeads_Admin_All_Leads_${dateStr}.csv`;
  }

  const lines = [EXPORT_HEADERS.join(",")];
  for (const l of MOCK_LEADS) {
    lines.push([
      escapeCSV(l.business_name),
      escapeCSV(l.founder_name),
      escapeCSV(l.founder_role),
      escapeCSV(""),
      escapeCSV(formatWebsite(l.website)),
      escapeCSV(l.email_published),
      escapeCSV(l.phone),
      escapeCSV(formatAuAddress(l.address, l.suburb, l.state, l.postcode)),
      escapeCSV(formatIndustry(l.trade)),
      escapeCSV(getAuTimezone(l.state)),
    ].join(","));
  }

  const csvContent = "\uFEFF" + lines.join("\r\n");
  return new Response(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
