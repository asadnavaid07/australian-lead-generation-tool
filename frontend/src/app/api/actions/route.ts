import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_USER_ACTIONS } from "@/data/mockData";
import { UserLeadAction, OutreachStatus, LeadTier } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ actions: MOCK_USER_ACTIONS });
    }

    const actions = await prisma.userLeadAction.findMany({
      include: { user: true },
      orderBy: { timestamp: "desc" },
    });

    const formatted: UserLeadAction[] = actions.map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.user?.name || "Team Member",
      leadId: a.leadId,
      businessName: a.businessName,
      tier: a.tier as LeadTier,
      action: a.action as "used" | "claimed",
      outreachStatus: a.outreachStatus as OutreachStatus,
      notes: a.notes || "",
      timestamp: a.timestamp.toISOString().replace("T", " ").substring(0, 19),
    }));

    return NextResponse.json({ actions: formatted });
  } catch (error) {
    console.error("[API /api/actions GET] Error:", error);
    return NextResponse.json({ actions: MOCK_USER_ACTIONS });
  }
}

// Mark lead as used
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { userId, userName, leadId, businessName, tier } = body;

    if (!process.env.DATABASE_URL) {
      // Mock echo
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

    // In Neon PostgreSQL: Transaction to create action and increment user quota
    const tierField =
      tier.toLowerCase() === "premium"
        ? "quotaPremUsed"
        : tier.toLowerCase() === "standard"
        ? "quotaStdUsed"
        : "quotaLowUsed";

    const result = await prisma.$transaction(async (tx) => {
      // 1. Create or update user lead action
      const action = await tx.userLeadAction.upsert({
        where: {
          userId_leadId: { userId, leadId },
        },
        update: {
          action: "used",
          timestamp: new Date(),
        },
        create: {
          id: `act_${Date.now()}`,
          userId,
          leadId,
          businessName,
          tier,
          action: "used",
          outreachStatus: "New",
          notes: "Marked as used",
        },
      });

      // 2. Increment user quota count (unless admin)
      await tx.user.update({
        where: { id: userId },
        data: {
          [tierField]: { increment: 1 },
        },
      });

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
