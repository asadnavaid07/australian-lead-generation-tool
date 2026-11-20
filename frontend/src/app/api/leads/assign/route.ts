import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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
    console.error("[API /api/leads/assign POST] Error:", error);
    return NextResponse.json({ error: "Failed to update lead assignment" }, { status: 500 });
  }
}
