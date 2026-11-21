import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ error: "Database not connected" }, { status: 500 });
    }

    // Authenticate session: Admin only
    const cookieStore = cookies();
    const sessionUserId = cookieStore.get("ausleads_session")?.value;
    if (sessionUserId) {
      const caller = await prisma.user.findUnique({
        where: { id: sessionUserId },
        select: { id: true, role: true },
      });
      if (caller && caller.role !== "admin") {
        return NextResponse.json({ error: "Unauthorized. Admin access required." }, { status: 403 });
      }
    }

    // 1. Fetch all managers
    const managers = await prisma.user.findMany({
      where: { role: "manager" },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        status: true,
        joinedAt: true,
        lastActive: true,
      },
    });

    // 2. Fetch all members
    const allMembers = await prisma.user.findMany({
      where: { role: "member" },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        avatar: true,
        status: true,
        managerId: true,
        joinedAt: true,
        lastActive: true,
      },
    });

    // 3. Aggregate lead counts from `businesses` table
    // Counts per manager
    const managerLeadCounts = await prisma.$queryRawUnsafe<{ assigned_manager_id: string; total_leads: number; delegated_leads: number }[]>(`
      SELECT 
        assigned_manager_id, 
        COUNT(*)::int AS total_leads,
        COUNT(CASE WHEN assigned_member_id IS NOT NULL AND trim(assigned_member_id) != '' THEN 1 END)::int AS delegated_leads
      FROM businesses
      WHERE assigned_manager_id IS NOT NULL AND trim(assigned_manager_id) != ''
      GROUP BY assigned_manager_id;
    `);
    const managerCountsMap = new Map<string, { total: number; delegated: number }>();
    (managerLeadCounts || []).forEach((r) => {
      managerCountsMap.set(r.assigned_manager_id, {
        total: r.total_leads || 0,
        delegated: r.delegated_leads || 0,
      });
    });

    // Counts of delegated leads per member
    const memberLeadCounts = await prisma.$queryRawUnsafe<{ assigned_member_id: string; total_leads: number }[]>(`
      SELECT 
        assigned_member_id, 
        COUNT(*)::int AS total_leads
      FROM businesses
      WHERE assigned_member_id IS NOT NULL AND trim(assigned_member_id) != ''
      GROUP BY assigned_member_id;
    `);
    const memberCountsMap = new Map<string, number>();
    (memberLeadCounts || []).forEach((r) => {
      memberCountsMap.set(r.assigned_member_id, r.total_leads || 0);
    });

    // Counts of CLAIMED leads per member from user_lead_actions
    const memberClaimedCounts = await prisma.$queryRawUnsafe<{ user_id: string; claimed_leads: number }[]>(`
      SELECT 
        user_id, 
        COUNT(*)::int AS claimed_leads
      FROM user_lead_actions
      WHERE action IN ('used', 'claimed')
      GROUP BY user_id;
    `);
    const memberClaimedMap = new Map<string, number>();
    (memberClaimedCounts || []).forEach((r) => {
      memberClaimedMap.set(r.user_id, r.claimed_leads || 0);
    });

    // 4. Detailed lead breakdown per member with Claim status joined
    const memberLeadsDetail = await prisma.$queryRawUnsafe<{
      id: number;
      business_name: string;
      trade: string;
      suburb: string;
      state: string;
      tier: string;
      phone_e164: string;
      assigned_manager_id: string;
      assigned_member_id: string;
      assigned_member_at: string;
      is_claimed: boolean;
      claimed_at: string | null;
      outreach_status: string | null;
      claim_notes: string | null;
    }[]>(`
      SELECT 
        b.id, b.business_name, b.trade, b.suburb, b.state, b.tier, b.phone_e164, 
        b.assigned_manager_id, b.assigned_member_id, b.assigned_member_at,
        (a.id IS NOT NULL) AS is_claimed,
        a.timestamp AS claimed_at,
        a.outreach_status,
        a.notes AS claim_notes
      FROM businesses b
      LEFT JOIN user_lead_actions a 
        ON b.id = a.lead_id AND b.assigned_member_id = a.user_id
      WHERE b.assigned_member_id IS NOT NULL AND trim(b.assigned_member_id) != ''
      ORDER BY (a.id IS NOT NULL) DESC, b.assigned_member_at DESC NULLS LAST, b.id DESC;
    `);

    const leadsByMemberMap = new Map<string, any[]>();
    (memberLeadsDetail || []).forEach((lead) => {
      const list = leadsByMemberMap.get(lead.assigned_member_id) || [];
      list.push(lead);
      leadsByMemberMap.set(lead.assigned_member_id, list);
    });

    // 5. Structure nested manager tree
    let totalLeadsAllocated = 0;
    let totalLeadsDelegated = 0;
    let totalLeadsClaimed = 0;
    let totalAssignedMembers = 0;

    const managerTree = managers.map((mgr) => {
      const leadStats = managerCountsMap.get(mgr.id) || { total: 0, delegated: 0 };
      totalLeadsAllocated += leadStats.total;
      totalLeadsDelegated += leadStats.delegated;

      let mgrClaimedTotal = 0;

      // Filter members belonging to this manager
      const assignedMembers = allMembers
        .filter((m) => m.managerId === mgr.id)
        .map((m) => {
          totalAssignedMembers++;
          const count = memberCountsMap.get(m.id) || 0;
          const claimed = memberClaimedMap.get(m.id) || 0;
          mgrClaimedTotal += claimed;
          totalLeadsClaimed += claimed;
          return {
            ...m,
            joinedAt: m.joinedAt.toISOString().substring(0, 10),
            leadCount: count,
            claimedCount: claimed,
            leads: leadsByMemberMap.get(m.id) || [],
          };
        });

      return {
        ...mgr,
        joinedAt: mgr.joinedAt.toISOString().substring(0, 10),
        totalAllocatedLeads: leadStats.total,
        delegatedToMembersCount: leadStats.delegated,
        unassignedToMembersCount: Math.max(0, leadStats.total - leadStats.delegated),
        claimedByMembersCount: mgrClaimedTotal,
        members: assignedMembers,
      };
    });

    const unassignedMembers = allMembers
      .filter((m) => !m.managerId)
      .map((m) => ({
        ...m,
        joinedAt: m.joinedAt.toISOString().substring(0, 10),
        leadCount: memberCountsMap.get(m.id) || 0,
        claimedCount: memberClaimedMap.get(m.id) || 0,
        leads: leadsByMemberMap.get(m.id) || [],
      }));

    const delegationRate = totalLeadsAllocated > 0
      ? Math.round((totalLeadsDelegated / totalLeadsAllocated) * 100)
      : 0;

    const claimRate = totalLeadsDelegated > 0
      ? Math.round((totalLeadsClaimed / totalLeadsDelegated) * 100)
      : 0;

    return NextResponse.json({
      summary: {
        totalManagers: managers.length,
        totalAssignedMembers,
        totalUnassignedMembers: unassignedMembers.length,
        totalLeadsAllocated,
        totalLeadsDelegated,
        totalLeadsClaimed,
        delegationRate,
        claimRate,
      },
      managers: managerTree,
      unassignedMembers,
    });
  } catch (error) {
    console.error("[API /api/admin/manager-tracking GET] Error:", error);
    return NextResponse.json({ error: "Failed to load manager tracking data" }, { status: 500 });
  }
}
