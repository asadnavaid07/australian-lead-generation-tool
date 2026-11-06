import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_SUPPRESSIONS } from "@/data/mockData";
import { SuppressionItem } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ suppressions: MOCK_SUPPRESSIONS });
    }

    const items = await prisma.suppression.findMany({
      orderBy: { addedAt: "desc" },
    });

    const formatted: SuppressionItem[] = items.map((s) => ({
      id: String(s.id),
      type: s.identifier.includes("@") ? "email" : s.identifier.includes(".") ? "domain" : "phone",
      value: s.identifier,
      reason: s.reason || "Client request",
      addedAt: s.addedAt.toISOString().substring(0, 10),
    }));

    return NextResponse.json({ suppressions: formatted });
  } catch (error) {
    console.error("[API /api/suppression GET] Error:", error);
    return NextResponse.json({ suppressions: MOCK_SUPPRESSIONS });
  }
}

export async function POST(request: Request) {
  try {
    const { identifier, value, reason } = await request.json();
    const idVal = identifier || value;

    if (!idVal) {
      return NextResponse.json({ error: "Missing identifier" }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({
        success: true,
        item: {
          id: `sup_${Date.now()}`,
          type: idVal.includes("@") ? "email" : "phone",
          value: idVal,
          reason: reason || "Client request",
          addedAt: new Date().toISOString().substring(0, 10),
        },
      });
    }

    const item = await prisma.suppression.upsert({
      where: { identifier: idVal },
      update: { reason },
      create: {
        identifier: idVal,
        reason: reason || "Client opt-out",
      },
    });

    return NextResponse.json({ success: true, item });
  } catch (error) {
    console.error("[API /api/suppression POST] Error:", error);
    return NextResponse.json({ error: "Failed to add suppression" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true });
    }

    await prisma.suppression.delete({
      where: { id: parseInt(id) },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[API /api/suppression DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete suppression" }, { status: 500 });
  }
}
