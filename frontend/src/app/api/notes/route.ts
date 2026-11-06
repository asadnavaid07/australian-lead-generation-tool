import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_LEAD_NOTES } from "@/data/mockData";
import { LeadNote, LeadQualityTag, UserRole } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ notes: MOCK_LEAD_NOTES });
    }

    const { searchParams } = new URL(request.url);
    const leadId = searchParams.get("leadId");
    const userId = searchParams.get("userId");

    const where: any = {};
    if (leadId) where.leadId = parseInt(leadId);
    if (userId) where.userId = userId;

    const dbNotes = await prisma.leadNote.findMany({
      where,
      include: {
        user: true,
      },
      orderBy: { updatedAt: "desc" },
    });

    const formatted: LeadNote[] = dbNotes.map((n) => ({
      id: n.id,
      leadId: n.leadId,
      userId: n.userId,
      userName: n.user?.name || "Team Member",
      userRole: (n.user?.role as UserRole) || "member",
      userAvatar: n.user?.avatar || "",
      content: n.content,
      qualityTag: n.qualityTag as LeadQualityTag,
      createdAt: n.createdAt.toISOString().replace("T", " ").substring(0, 19),
      updatedAt: n.updatedAt.toISOString().replace("T", " ").substring(0, 19),
    }));

    return NextResponse.json({ notes: formatted });
  } catch (error) {
    console.error("[API /api/notes GET] Error:", error);
    return NextResponse.json({ notes: MOCK_LEAD_NOTES });
  }
}

// Save or Update Note (Strictly 1 note per user per lead)
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { leadId, userId, content, qualityTag } = body;

    if (!leadId || !userId || !content) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({
        success: true,
        note: {
          id: `note_${Date.now()}_${userId}`,
          leadId,
          userId,
          content,
          qualityTag: qualityTag || "General",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }

    const note = await prisma.leadNote.upsert({
      where: {
        leadId_userId: {
          leadId: parseInt(leadId),
          userId,
        },
      },
      update: {
        content,
        qualityTag: qualityTag || "General",
        updatedAt: new Date(),
      },
      create: {
        leadId: parseInt(leadId),
        userId,
        content,
        qualityTag: qualityTag || "General",
      },
      include: {
        user: true,
      },
    });

    return NextResponse.json({ success: true, note });
  } catch (error) {
    console.error("[API /api/notes POST] Error:", error);
    return NextResponse.json({ error: "Failed to save note" }, { status: 500 });
  }
}

// Delete Note
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const leadId = searchParams.get("leadId");
    const userId = searchParams.get("userId");

    if (!leadId || !userId) {
      return NextResponse.json({ error: "Missing leadId or userId" }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true });
    }

    await prisma.leadNote.delete({
      where: {
        leadId_userId: {
          leadId: parseInt(leadId),
          userId,
        },
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API /api/notes DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete note" }, { status: 500 });
  }
}
