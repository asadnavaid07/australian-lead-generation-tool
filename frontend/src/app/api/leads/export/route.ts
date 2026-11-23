import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_LEADS, MOCK_USERS } from "@/data/mockData";

export const dynamic = "force-dynamic";

function escapeCSV(val: any): string {
  if (val === null || val === undefined) return '""';
  if (typeof val === "boolean") return val ? '"Yes"' : '"No"';
  if (val instanceof Date) return `"${val.toISOString().substring(0, 10)}"`;
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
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

    // 5. Build CSV Rows
    const headers = [
      "Lead ID",
      "Business Name",
      "Trading Name",
      "Trade / Category",
      "Quality Tier",
      "Lead Score",
      "Phone Number",
      "Is Mobile",
      "Email Address",
      "Email Status",
      "Website",
      "Website Live",
      "Street Address",
      "Suburb",
      "State",
      "Postcode",
      "ABN",
      "ABN Status",
      "Entity Type",
      "Decision Maker / Owner",
      "Owner Role",
      "Owner Verified",
      "Licence Number",
      "Licence Status",
      "Assigned Manager",
      "Assigned Member",
      "Discovery Date",
    ];

    const csvLines: string[] = [];
    csvLines.push(headers.map((h) => `"${h}"`).join(","));

    for (const r of rows) {
      const line = [
        escapeCSV(r.id),
        escapeCSV(r.business_name),
        escapeCSV(r.trading_name),
        escapeCSV(r.trade),
        escapeCSV(r.tier),
        escapeCSV(r.score),
        escapeCSV(r.phone_e164),
        escapeCSV(r.has_mobile),
        escapeCSV(r.email_published),
        escapeCSV(r.email_status),
        escapeCSV(r.website),
        escapeCSV(r.website_live),
        escapeCSV(r.address),
        escapeCSV(r.suburb),
        escapeCSV(r.state),
        escapeCSV(r.postcode),
        escapeCSV(r.abn),
        escapeCSV(r.abn_status),
        escapeCSV(r.entity_type),
        escapeCSV(r.owner_name_full || r.owner_display_name),
        escapeCSV(r.owner_role),
        escapeCSV(r.owner_verified),
        escapeCSV(r.licence_claimed),
        escapeCSV(r.licence_status),
        escapeCSV(r.assigned_manager_name),
        escapeCSV(r.assigned_member_name),
        escapeCSV(r.created_at),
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

  const headers = [
    "Lead ID",
    "Business Name",
    "Trade",
    "Quality Tier",
    "Phone",
    "Email",
    "Website",
    "Suburb",
    "State",
    "ABN",
    "Decision Maker",
  ];

  const lines = [headers.map((h) => `"${h}"`).join(",")];
  for (const l of MOCK_LEADS) {
    lines.push([
      escapeCSV(l.id),
      escapeCSV(l.business_name),
      escapeCSV(l.trade),
      escapeCSV(l.tier),
      escapeCSV(l.phone),
      escapeCSV(l.email_published),
      escapeCSV(l.website),
      escapeCSV(l.suburb),
      escapeCSV(l.state),
      escapeCSV(l.abn),
      escapeCSV(l.founder_name),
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
