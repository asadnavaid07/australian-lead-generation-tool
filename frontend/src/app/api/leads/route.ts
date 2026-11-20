import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_LEADS } from "@/data/mockData";
import { Lead, LeadTier, EvidenceRecord } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ source: "mock", leads: MOCK_LEADS });
    }

    // Check authenticated user role via cookies
    const cookieStore = cookies();
    const sessionUserId = cookieStore.get("ausleads_session")?.value;
    let sessionUser: { id: string; role: string; name: string } | null = null;
    if (sessionUserId) {
      try {
        const u = await prisma.user.findUnique({
          where: { id: sessionUserId },
          select: { id: true, role: true, name: true },
        });
        if (u) sessionUser = u;
      } catch (e) {
        console.error("Session user check error:", e);
      }
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const pageSize = Math.min(500, Math.max(1, parseInt(searchParams.get("pageSize") || searchParams.get("limit") || "25", 10)));
    const search = searchParams.get("search")?.trim() || "";
    const trade = searchParams.get("trade")?.trim() || "all";
    const tier = searchParams.get("tier")?.trim() || "all";
    const state = searchParams.get("state")?.trim() || "all";
    const onlyFounders = searchParams.get("onlyFounders") === "true";
    const idParam = searchParams.get("id");
    const managerIdParam = searchParams.get("managerId")?.trim();
    const assignedParam = searchParams.get("assigned")?.trim();

    const conditions: string[] = ["1=1"];
    const params: (string | number)[] = [];
    let paramIdx = 1;

    // MEMBER RESTRICTION: Member portal is in progress and under development
    if (sessionUser && sessionUser.role === "member") {
      return NextResponse.json({
        source: "neon",
        leads: [],
        total: 0,
        page,
        pageSize,
        totalPages: 0,
        message: "Member portal is currently in progress and under development.",
      });
    }

    // STRICT MANAGER ISOLATION:
    // If the authenticated user is a Manager, they can ONLY EVER see leads assigned to them by Admin.
    if (sessionUser && sessionUser.role === "manager") {
      conditions.push(`assigned_manager_id = $${paramIdx++}`);
      params.push(sessionUser.id);
    } else if (managerIdParam && managerIdParam !== "all") {
      conditions.push(`assigned_manager_id = $${paramIdx++}`);
      params.push(managerIdParam);
    } else if (assignedParam) {
      if (assignedParam === "unassigned") {
        conditions.push(`(assigned_manager_id IS NULL OR trim(assigned_manager_id) = '')`);
      } else if (assignedParam === "assigned") {
        conditions.push(`(assigned_manager_id IS NOT NULL AND trim(assigned_manager_id) != '')`);
      } else if (assignedParam !== "all") {
        conditions.push(`assigned_manager_id = $${paramIdx++}`);
        params.push(assignedParam);
      }
    }

    // Single ID lookup
    if (idParam) {
      conditions.push(`id = $${paramIdx++}`);
      params.push(parseInt(idParam, 10));
    } else {
      // Keyword search across core business attributes
      if (search) {
        conditions.push(`(
          business_name ILIKE $${paramIdx} OR 
          trading_name ILIKE $${paramIdx} OR 
          trade ILIKE $${paramIdx} OR 
          suburb ILIKE $${paramIdx} OR 
          state ILIKE $${paramIdx} OR 
          owner_name_full ILIKE $${paramIdx} OR 
          owner_display_name ILIKE $${paramIdx} OR 
          abn ILIKE $${paramIdx} OR 
          phone_e164 ILIKE $${paramIdx} OR 
          email_published ILIKE $${paramIdx}
        )`);
        params.push(`%${search}%`);
        paramIdx++;
      }

      // Trade filter
      if (trade && trade !== "all") {
        conditions.push(`trade ILIKE $${paramIdx++}`);
        params.push(trade);
      }

      // Tier filter
      if (tier && tier !== "all") {
        if (tier.toLowerCase() === "premium") {
          conditions.push(`tier IN ('Premium', 'Premium A', 'Premium B')`);
        } else if (tier.toLowerCase() === "standard") {
          conditions.push(`tier = 'Standard'`);
        } else if (tier.toLowerCase() === "low") {
          conditions.push(`(tier = 'Low' OR tier IS NULL OR tier NOT IN ('Premium', 'Premium A', 'Premium B', 'Standard'))`);
        }
      }

      // State filter
      if (state && state !== "all") {
        conditions.push(`state ILIKE $${paramIdx++}`);
        params.push(state);
      }

      // Direct owner / founder filter
      if (onlyFounders) {
        conditions.push(`(owner_verified = TRUE OR (owner_name_full IS NOT NULL AND trim(owner_name_full) != ''))`);
      }
    }

    const whereClause = conditions.join(" AND ");

    // 1. Total matching count
    const countSql = `SELECT count(*)::int as total FROM businesses WHERE ${whereClause};`;
    const countResult = await prisma.$queryRawUnsafe<{ total: number }[]>(countSql, ...params);
    const totalCount = countResult[0]?.total || 0;

    // 2. Paginated rows from `businesses` table
    const offset = (page - 1) * pageSize;
    const rowsSql = `
      SELECT 
        id, business_name, trading_name, trade, state, suburb, postcode, address,
        phone_e164, has_mobile, website, website_live, email_published, email_status,
        abn, abn_status, entity_type,
        owner_name_full, owner_display_name, owner_role, owner_source, owner_evidence_quote, owner_evidence_url, owner_verified,
        licence_claimed, licence_status, score, tier, trust_level, source_names,
        assigned_manager_id, assigned_at, assigned_by,
        created_at, updated_at
      FROM businesses
      WHERE ${whereClause}
      ORDER BY owner_verified DESC, (phone_e164 IS NOT NULL) DESC, (email_published IS NOT NULL) DESC, id DESC
      LIMIT $${paramIdx++} OFFSET $${paramIdx++};
    `;

    const rows = await prisma.$queryRawUnsafe<any[]>(rowsSql, ...params, pageSize, offset);

    // 3. Fetch active managers for assignment mapping
    let dbManagers: { id: string; name: string; email: string; avatar?: string }[] = [];
    try {
      dbManagers = await prisma.user.findMany({
        where: { role: "manager" },
        select: { id: true, name: true, email: true, avatar: true },
      });
    } catch {
      dbManagers = [];
    }
    const managerMap = new Map(dbManagers.map((m) => [m.id, m]));

    // 4. Distinct trades list for UI dropdown
    let trades: string[] = [];
    try {
      const distinctTrades = await prisma.$queryRawUnsafe<{ trade: string }[]>(`
        SELECT DISTINCT trade FROM businesses 
        WHERE trade IS NOT NULL AND trim(trade) != '' 
        ORDER BY trade ASC LIMIT 100;
      `);
      trades = distinctTrades.map((t) => t.trade);
    } catch {
      trades = [];
    }

    // 5. Fetch evidence records for returned businesses
    const businessIds = rows.map((r) => r.id);
    const evidenceMap = new Map<number, EvidenceRecord[]>();

    if (businessIds.length > 0) {
      try {
        const evRows = await prisma.$queryRawUnsafe<any[]>(`
          SELECT id, business_id, field, value, source_name, source_url, confidence, retrieved_at, verbatim_quote
          FROM evidence
          WHERE business_id = ANY($1::int[]) OR lead_id = ANY($1::int[])
        `, businessIds);

        for (const ev of evRows) {
          const bId = ev.business_id || ev.lead_id;
          const list = evidenceMap.get(bId) || [];
          list.push({
            field: ev.field,
            value: ev.value || "",
            source_name: ev.source_name,
            source_url: ev.source_url || "",
            confidence: ev.confidence ?? 0.9,
            retrieved_at: ev.retrieved_at ? new Date(ev.retrieved_at).toISOString() : new Date().toISOString(),
            verbatim_quote: ev.verbatim_quote || undefined,
          });
          evidenceMap.set(bId, list);
        }
      } catch {
        // Evidence table query fallback
      }
    }

    // 5. Format to Lead interface
    const formattedLeads: Lead[] = rows.map((r) => {
      // Tier normalization
      const rawTier = (r.tier || "").trim();
      let normalizedTier: LeadTier = "Low";
      if (rawTier.includes("Premium")) {
        normalizedTier = "Premium";
      } else if (rawTier === "Standard") {
        normalizedTier = "Standard";
      }

      // Email status normalization
      const rawEmailStatus = (r.email_status || "").toLowerCase();
      let emailStatus: "valid" | "risky" | "none" = "none";
      if (rawEmailStatus.includes("valid")) {
        emailStatus = "valid";
      } else if (rawEmailStatus.includes("risk")) {
        emailStatus = "risky";
      } else if (r.email_published) {
        emailStatus = "valid";
      }

      // Evidence synthesis
      const attachedEvidence = evidenceMap.get(r.id) || [];
      if (attachedEvidence.length === 0) {
        if (r.owner_name_full || r.owner_display_name) {
          attachedEvidence.push({
            field: "owner_name",
            value: r.owner_name_full || r.owner_display_name,
            source_name: r.owner_source || "website_extraction",
            source_url: r.owner_evidence_url || r.website || "",
            confidence: r.owner_verified ? 0.95 : 0.85,
            retrieved_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
            verbatim_quote: r.owner_evidence_quote || `Verified owner: ${r.owner_name_full || r.owner_display_name}`,
          });
        }
        if (r.phone_e164) {
          attachedEvidence.push({
            field: "phone_e164",
            value: r.phone_e164,
            source_name: r.has_mobile ? "australian_mobile_carrier" : "google_places",
            source_url: r.website || "",
            confidence: 1.0,
            retrieved_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
          });
        }
        if (r.email_published) {
          attachedEvidence.push({
            field: "email_published",
            value: r.email_published,
            source_name: "website_contact_crawl",
            source_url: r.website || "",
            confidence: 0.95,
            retrieved_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
          });
        }
        if (r.abn) {
          attachedEvidence.push({
            field: "abn",
            value: r.abn,
            source_name: "abr_official_register",
            source_url: `https://abr.business.gov.au/ABN/View?id=${r.abn}`,
            confidence: 1.0,
            retrieved_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
            verbatim_quote: `${r.entity_type || "Registered Entity"} (Status: ${r.abn_status || "Active"})`,
          });
        }
      }

      return {
        id: r.id,
        trade: r.trade || "general",
        tier: normalizedTier,
        score: r.score || (r.owner_verified ? 85 : r.has_mobile ? 65 : 40),
        state: r.state || "NSW",
        suburb: r.suburb || "Sydney",
        business_name: r.business_name || `Business #${r.id}`,
        trading_name: r.trading_name || undefined,
        abn: r.abn || "",
        abn_status: (r.abn_status as "Active" | "Cancelled") || "Active",
        entity_type: r.entity_type || "Australian Private Company",
        address: r.address || undefined,
        postcode: r.postcode || undefined,
        phone: r.phone_e164 || "",
        phone_valid: Boolean(r.has_mobile || r.phone_e164),
        website: r.website || "",
        website_live: Boolean(r.website_live),
        email_published: r.email_published || "",
        email_status: emailStatus,
        founder_name: r.owner_name_full || r.owner_display_name || undefined,
        founder_role: r.owner_role || (r.owner_verified ? "Owner / Director" : undefined),
        founder_source_url: r.owner_evidence_url || r.website || undefined,
        licence_number: r.licence_claimed || undefined,
        licence_status: r.licence_status || undefined,
        notes: r.owner_evidence_quote || undefined,
        evidence: attachedEvidence,
        assigned_manager_id: r.assigned_manager_id || null,
        assigned_manager_name: r.assigned_manager_id ? (managerMap.get(r.assigned_manager_id)?.name || r.assigned_manager_id) : null,
        assigned_at: r.assigned_at ? new Date(r.assigned_at).toISOString() : null,
        assigned_by: r.assigned_by || null,
      };
    });

    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    return NextResponse.json({
      source: "neon_businesses",
      leads: formattedLeads,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      trades,
      managers: dbManagers,
    });
  } catch (error) {
    console.error("[API /api/leads GET] Error querying businesses table:", error);
    return NextResponse.json({
      source: "mock_fallback",
      leads: MOCK_LEADS,
      pagination: {
        page: 1,
        pageSize: MOCK_LEADS.length,
        totalCount: MOCK_LEADS.length,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
      trades: [],
    });
  }
}

// Create new lead: inserts directly into master `businesses` table
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      trade,
      tier,
      score,
      state,
      suburb,
      business_name,
      trading_name,
      abn,
      abn_status,
      entity_type,
      address,
      postcode,
      phone,
      website,
      website_live,
      email_published,
      email_status,
      founder_name,
      founder_role,
      founder_source_url,
      licence_number,
      licence_status,
      notes,
    } = body;

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({
        success: true,
        lead: { id: Date.now(), ...body },
      });
    }

    const hasMobile = phone ? phone.startsWith("+614") || phone.startsWith("04") : false;

    const insertedRows = await prisma.$queryRawUnsafe<any[]>(`
      INSERT INTO businesses (
        business_name, trading_name, trade, tier, score, state, suburb, postcode, address,
        phone_e164, has_mobile, website, website_live, email_published, email_status,
        abn, abn_status, entity_type, owner_name_full, owner_role, owner_evidence_url,
        owner_evidence_quote, owner_verified, trust_level, lead_stage, source_names,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20, $21,
        $22, $23, 'high', 'enriched', ARRAY['frontend_manual_entry'],
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      RETURNING id, business_name, trade, suburb, state, tier, score, created_at;
    `,
      business_name || "New Business",
      trading_name || null,
      trade || "general",
      tier || "Standard",
      score || 50,
      state || "NSW",
      suburb || "Sydney",
      postcode || null,
      address || null,
      phone || null,
      hasMobile,
      website || null,
      website_live ?? Boolean(website),
      email_published || null,
      email_status || (email_published ? "valid" : "none"),
      abn || null,
      abn_status || "Active",
      entity_type || "Australian Private Company",
      founder_name || null,
      founder_role || (founder_name ? "Owner / Director" : null),
      founder_source_url || null,
      notes || null,
      Boolean(founder_name)
    );

    const newLead = insertedRows[0];
    return NextResponse.json({ success: true, lead: newLead });
  } catch (error) {
    console.error("[API /api/leads POST] Error creating lead in businesses table:", error);
    return NextResponse.json({ error: "Failed to create lead" }, { status: 500 });
  }
}

// Update Lead Assignment (Admin assigns leads to Managers)
export async function PATCH(request: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true, message: "Mock assignment updated" });
    }

    const body = await request.json();
    let leadIds: number[] = [];
    if (Array.isArray(body.leadIds)) {
      leadIds = body.leadIds.map((id: any) => parseInt(id, 10)).filter((id: number) => !isNaN(id));
    } else if (body.leadId !== undefined) {
      const parsed = parseInt(body.leadId, 10);
      if (!isNaN(parsed)) leadIds = [parsed];
    }

    if (leadIds.length === 0) {
      return NextResponse.json({ error: "No valid leadIds provided" }, { status: 400 });
    }

    const managerId = body.managerId && body.managerId !== "unassign" ? String(body.managerId).trim() : null;
    const assignedBy = body.assignedBy ? String(body.assignedBy).trim() : "admin";

    if (managerId) {
      const mgr = await prisma.user.findUnique({ where: { id: managerId } });
      if (!mgr) {
        return NextResponse.json({ error: `Manager '${managerId}' not found` }, { status: 404 });
      }

      await prisma.$queryRawUnsafe(`
        UPDATE businesses 
        SET assigned_manager_id = $1, assigned_at = CURRENT_TIMESTAMP, assigned_by = $2
        WHERE id = ANY($3::int[])
      `, managerId, assignedBy, leadIds);

      return NextResponse.json({
        success: true,
        count: leadIds.length,
        managerId,
        managerName: mgr.name,
        message: `Successfully assigned ${leadIds.length} lead(s) to ${mgr.name}`,
      });
    } else {
      // Unassign / clear assignment
      await prisma.$queryRawUnsafe(`
        UPDATE businesses 
        SET assigned_manager_id = NULL, assigned_at = NULL, assigned_by = NULL
        WHERE id = ANY($1::int[])
      `, leadIds);

      return NextResponse.json({
        success: true,
        count: leadIds.length,
        managerId: null,
        message: `Successfully unassigned ${leadIds.length} lead(s)`,
      });
    }
  } catch (error) {
    console.error("[API /api/leads PATCH] Assignment error:", error);
    return NextResponse.json({ error: "Failed to update lead assignment" }, { status: 500 });
  }
}
