import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { UserLeadAction, OutreachStatus, LeadTier } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ actions: [] });
    }

    // Join with users and businesses table to get complete details for every claim
    const actions = await prisma.$queryRawUnsafe<any[]>(`
      SELECT 
        a.id,
        a.user_id AS "userId",
        COALESCE(u.name, 'Team Member') AS "userName",
        a.lead_id AS "leadId",
        COALESCE(b.business_name, a.business_name) AS "businessName",
        COALESCE(b.tier, a.tier, 'Standard') AS "tier",
        COALESCE(b.trade, 'Services') AS "trade",
        COALESCE(b.suburb, '') AS "suburb",
        COALESCE(b.state, 'NSW') AS "state",
        COALESCE(b.phone_e164, '') AS "phone",
        a.action,
        a.outreach_status AS "outreachStatus",
        COALESCE(a.notes, '') AS "notes",
        a.timestamp
      FROM user_lead_actions a
      LEFT JOIN users u ON a.user_id = u.id
      LEFT JOIN businesses b ON a.lead_id = b.id
      ORDER BY a.timestamp DESC;
    `);

    const formatted: UserLeadAction[] = (actions || []).map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.userName,
      leadId: a.leadId,
      businessName: a.businessName,
      tier: (a.tier || "Standard") as LeadTier,
      action: (a.action || "used") as "used" | "claimed",
      outreachStatus: (a.outreachStatus || "New") as OutreachStatus,
      notes: a.notes || "",
      timestamp: a.timestamp
        ? new Date(a.timestamp).toISOString().replace("T", " ").substring(0, 19)
        : new Date().toISOString().replace("T", " ").substring(0, 19),
    }));

    return NextResponse.json({ actions: formatted });
  } catch (error) {
    console.error("[API /api/actions GET] Error:", error);
    return NextResponse.json({ actions: [] });
  }
}

// Mark lead as used / claimed
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { userId, userName, leadId, businessName, tier } = body;

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({
        success: true,
        action: {
          id: `act_${Date.now()}`,
          userId,
          userName,
          leadId,
          businessName,
          tier,
          action: "used",
          outreachStatus: "New",
          notes: "Marked as used",
          timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        },
      });
    }

    const numLeadId = typeof leadId === "number" ? leadId : parseInt(leadId, 10);
    if (!userId || isNaN(numLeadId)) {
      return NextResponse.json({ error: "userId and valid leadId are required" }, { status: 400 });
    }

    // Ensure user exists in Prisma users table to satisfy user_id foreign key
    let targetUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!targetUser) {
      targetUser = await prisma.user.create({
        data: {
          id: userId,
          name: userName || "Team Member",
          email: `${userId}@ausleads.internal`,
          role: "member",
          avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
          status: "active",
        },
      });
    }

    // Lookup business details if businessName or tier is not provided
    let finalBizName = businessName;
    let finalTier = tier || "Standard";
    const bizRows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT business_name, tier FROM businesses WHERE id = $1 LIMIT 1`,
      numLeadId
    );
    if (bizRows && bizRows.length > 0) {
      finalBizName = finalBizName || bizRows[0].business_name;
      if (!tier) finalTier = bizRows[0].tier || "Standard";
    }

    const tierLower = (finalTier || "Standard").toLowerCase();
    const tierField = tierLower.includes("premium")
      ? "quotaPremUsed"
      : tierLower.includes("standard")
      ? "quotaStdUsed"
      : "quotaLowUsed";

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create or update user lead action
      const action = await tx.userLeadAction.upsert({
        where: {
          userId_leadId: { userId, leadId: numLeadId },
        },
        update: {
          action: "used",
          timestamp: new Date(),
        },
        create: {
          id: `act_${Date.now()}_${numLeadId}`,
          userId,
          leadId: numLeadId,
          businessName: finalBizName || "Australian Business",
          tier: finalTier,
          action: "used",
          outreachStatus: "New",
          notes: "Marked as used",
        },
      });

      // 2. Increment user quota count (unless admin)
      if (targetUser && targetUser.role !== "admin") {
        await tx.user.update({
          where: { id: userId },
          data: {
            [tierField]: { increment: 1 },
          },
        });
      }

      return action;
    });

    return NextResponse.json({ success: true, action: result });
  } catch (error) {
    console.error("[API /api/actions POST] Error:", error);
    return NextResponse.json({ error: "Failed to mark lead as used" }, { status: 500 });
  }
}

// Update outreach status or reassign to another user
export async function PATCH(request: Request) {
  try {
    const { actionId, outreachStatus, notes, toUserId } = await request.json();

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true });
    }

    const updated = await prisma.userLeadAction.update({
      where: { id: actionId },
      data: {
        ...(outreachStatus && { outreachStatus }),
        ...(notes !== undefined && { notes }),
        ...(toUserId && { userId: toUserId }),
      },
      include: {
        user: true,
      },
    });

    return NextResponse.json({ success: true, action: updated });
  } catch (error) {
    console.error("[API /api/actions PATCH] Error:", error);
    return NextResponse.json({ error: "Failed to update action" }, { status: 500 });
  }
}
