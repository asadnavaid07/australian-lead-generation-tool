import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_LEADS } from "@/data/mockData";
import {
  ensureUsedColumns,
  formatApiLeadRecord,
  mockUsedState,
  verifyLeadsApiAccess,
} from "@/lib/leadsApiHelper";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * READ API: GET /api/v1/leads
 *
 * Query Parameters:
 * - category (or trade): e.g. "plumber", "electrician", "plumber,electrician", or "all" (default: "all")
 * - status: "unused" (default) | "used" | "all"
 * - state: optional Australian state filter (e.g. "NSW", "VIC", "QLD")
 * - tier: optional tier filter ("premium", "standard", "low", "all")
 * - hasMobile: optional "true" | "false"
 * - limit (or pageSize): 1..500 (default: 50)
 * - page: >= 1 (default: 1)
 */
export async function GET(request: Request) {
  const auth = verifyLeadsApiAccess(request);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    const { searchParams } = new URL(request.url);
    const rawCategory = (searchParams.get("category") || searchParams.get("trade") || "all").trim();
    const statusParam = (searchParams.get("status") || "unused").trim().toLowerCase();
    const stateParam = (searchParams.get("state") || "all").trim();
    const tierParam = (searchParams.get("tier") || "all").trim().toLowerCase();
    const hasMobileParam = searchParams.get("hasMobile")?.trim().toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(
      500,
      Math.max(1, parseInt(searchParams.get("limit") || searchParams.get("pageSize") || "50", 10) || 50)
    );

    if (!["unused", "used", "all"].includes(statusParam)) {
      return NextResponse.json(
        { success: false, error: "Invalid 'status' parameter. Allowed values: 'unused', 'used', 'all'." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const categories =
      rawCategory.toLowerCase() === "all" || rawCategory === ""
        ? []
        : rawCategory
            .split(",")
            .map((c) => c.trim().toLowerCase())
            .filter(Boolean);

    // Mock fallback when DATABASE_URL is unset
    if (!process.env.DATABASE_URL) {
      let filtered = MOCK_LEADS.map((l) => {
        const st = mockUsedState.get(l.id);
        return {
          ...l,
          is_used: st ? st.used : Boolean(l.is_claimed),
          used_at: st ? st.usedAt : l.claimed_at || null,
        };
      });

      if (categories.length > 0) {
        filtered = filtered.filter((l) => categories.includes(l.trade.trim().toLowerCase()));
      }
      if (statusParam === "unused") {
        filtered = filtered.filter((l) => !l.is_used);
      } else if (statusParam === "used") {
        filtered = filtered.filter((l) => l.is_used);
      }
      if (stateParam && stateParam.toLowerCase() !== "all") {
        filtered = filtered.filter((l) => l.state.toLowerCase() === stateParam.toLowerCase());
      }
      if (tierParam && tierParam !== "all") {
        filtered = filtered.filter((l) => l.tier.toLowerCase().includes(tierParam));
      }
      if (hasMobileParam === "true") {
        filtered = filtered.filter((l) => l.has_mobile || l.phone.replace(/\s+/g, "").startsWith("+614"));
      } else if (hasMobileParam === "false") {
        filtered = filtered.filter((l) => !l.has_mobile && !l.phone.replace(/\s+/g, "").startsWith("+614"));
      }

      const total = filtered.length;
      const offset = (page - 1) * limit;
      const slice = filtered.slice(offset, offset + limit).map(formatApiLeadRecord);

      return NextResponse.json(
        {
          success: true,
          source: "mock",
          meta: {
            category: categories.length ? categories : "all",
            status: statusParam,
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
          leads: slice,
        },
        { headers: CORS_HEADERS }
      );
    }

    await ensureUsedColumns();

    // Load suppressed emails/phones/domains safely (if suppression table exists)
    let suppressedList: string[] = [];
    try {
      const supRows = await prisma.suppression.findMany({ select: { identifier: true } });
      suppressedList = supRows.map((s) => s.identifier.trim().toLowerCase()).filter(Boolean);
    } catch {
      suppressedList = [];
    }

    const conditions: string[] = ["1=1"];
    const params: any[] = [];
    let idx = 1;

    // 1. Category / Trade filter (supports exact or partial match, single or comma-separated)
    if (categories.length === 1) {
      conditions.push(`LOWER(TRIM(trade)) = $${idx++}`);
      params.push(categories[0]);
    } else if (categories.length > 1) {
      conditions.push(`LOWER(TRIM(trade)) = ANY($${idx++}::text[])`);
      params.push(categories);
    }

    // 2. Used / Unused filter
    if (statusParam === "unused") {
      conditions.push(`COALESCE(is_used, FALSE) = FALSE`);
    } else if (statusParam === "used") {
      conditions.push(`COALESCE(is_used, FALSE) = TRUE`);
    }

    // 3. State filter
    if (stateParam && stateParam.toLowerCase() !== "all") {
      conditions.push(`UPPER(TRIM(state)) = $${idx++}`);
      params.push(stateParam.toUpperCase());
    }

    // 4. Tier filter
    if (tierParam && tierParam !== "all") {
      if (tierParam === "premium") {
        conditions.push(`tier IN ('Premium', 'Premium A', 'Premium B')`);
      } else if (tierParam === "standard") {
        conditions.push(`tier = 'Standard'`);
      } else if (tierParam === "low") {
        conditions.push(`(tier = 'Low' OR tier IS NULL)`);
      }
    }

    // 5. Mobile filter
    if (hasMobileParam === "true") {
      conditions.push(`(has_mobile = TRUE OR phone_e164 ILIKE '+614%' OR phone_e164 ILIKE '04%')`);
    } else if (hasMobileParam === "false") {
      conditions.push(`(COALESCE(has_mobile, FALSE) = FALSE AND COALESCE(phone_e164, '') NOT ILIKE '+614%')`);
    }

    // 6. Exclude suppressed contacts
    if (suppressedList.length > 0) {
      conditions.push(
        `LOWER(COALESCE(email_published, '')) != ALL($${idx}::text[]) AND LOWER(COALESCE(phone_e164, '')) != ALL($${idx}::text[]) AND LOWER(COALESCE(domain, '')) != ALL($${idx}::text[])`
      );
      params.push(suppressedList);
      idx++;
    }

    const whereClause = conditions.join(" AND ");

    // Count total matching leads + list available categories
    const countSql = `SELECT COUNT(*)::int AS total FROM businesses WHERE ${whereClause};`;
    const countRows = await prisma.$queryRawUnsafe<{ total: number }[]>(countSql, ...params);
    const total = countRows[0]?.total || 0;

    const offset = (page - 1) * limit;
    const dataSql = `
      SELECT
        id,
        business_name,
        trading_name,
        trade,
        state,
        suburb,
        postcode,
        address,
        phone_e164,
        has_mobile,
        website,
        email_published,
        abn,
        owner_name_full,
        owner_display_name,
        owner_role,
        owner_verified,
        score,
        tier,
        COALESCE(is_used, FALSE) AS is_used,
        used_at
      FROM businesses
      WHERE ${whereClause}
      ORDER BY owner_verified DESC NULLS LAST, has_mobile DESC NULLS LAST, score DESC NULLS LAST, id DESC
      LIMIT $${idx++} OFFSET $${idx++};
    `;

    const rows = await prisma.$queryRawUnsafe<any[]>(dataSql, ...params, limit, offset);
    const leads = rows.map(formatApiLeadRecord);

    return NextResponse.json(
      {
        success: true,
        meta: {
          category: categories.length ? (categories.length === 1 ? categories[0] : categories) : "all",
          status: statusParam,
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
        leads,
      },
      { headers: CORS_HEADERS }
    );
  } catch (error: any) {
    console.error("[API GET /api/v1/leads] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch leads", details: String(error?.message || error) },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
