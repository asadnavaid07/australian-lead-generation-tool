import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  ensureUsedColumns,
  mockUsedState,
  verifyLeadsApiAccess,
} from "@/lib/leadsApiHelper";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * WRITE API: POST or PATCH /api/v1/leads/status
 *
 * Request JSON Body:
 * {
 *   "leadId": 1042,              // OR "leadIds": [1042, 1043]
 *   "status": "used"             // "used" | "unused" (OR "used": true | false)
 * }
 */
async function handleUpdateLeadStatus(request: Request) {
  const auth = verifyLeadsApiAccess(request);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    const body = await request.json();

    // 1. Parse single leadId or array leadIds
    const rawIds: any[] = [];
    if (Array.isArray(body?.leadIds)) {
      rawIds.push(...body.leadIds);
    } else if (Array.isArray(body?.ids)) {
      rawIds.push(...body.ids);
    } else if (body?.leadId !== undefined && body?.leadId !== null) {
      rawIds.push(body.leadId);
    } else if (body?.id !== undefined && body?.id !== null) {
      rawIds.push(body.id);
    }

    const leadIds = Array.from(
      new Set(
        rawIds
          .map((v) => (typeof v === "number" ? v : parseInt(String(v), 10)))
          .filter((n) => Number.isInteger(n) && n > 0)
      )
    );

    if (leadIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "Provide a valid positive integer 'leadId' or non-empty 'leadIds' array." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (leadIds.length > 1000) {
      return NextResponse.json(
        { success: false, error: "Maximum 1000 leadIds allowed per request." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Parse target status ("used" | "unused" OR boolean `used`)
    let targetUsed: boolean | null = null;
    if (typeof body?.used === "boolean") {
      targetUsed = body.used;
    } else if (typeof body?.status === "string") {
      const norm = body.status.trim().toLowerCase();
      if (norm === "used") targetUsed = true;
      else if (norm === "unused") targetUsed = false;
    }

    if (targetUsed === null) {
      return NextResponse.json(
        {
          success: false,
          error: "Provide 'status': 'used' | 'unused' (or boolean 'used': true | false).",
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const statusLabel = targetUsed ? "used" : "unused";

    // Mock fallback when DATABASE_URL is unset
    if (!process.env.DATABASE_URL) {
      const nowIso = targetUsed ? new Date().toISOString() : null;
      for (const id of leadIds) {
        mockUsedState.set(id, { used: targetUsed, usedAt: nowIso });
      }
      return NextResponse.json(
        {
          success: true,
          source: "mock",
          status: statusLabel,
          used: targetUsed,
          updatedCount: leadIds.length,
          updatedIds: leadIds,
        },
        { headers: CORS_HEADERS }
      );
    }

    await ensureUsedColumns();

    // Atomic batch update in Neon PostgreSQL
    const updatedRows = await prisma.$queryRawUnsafe<{ id: number; is_used: boolean; used_at: Date | null }[]>(
      `
      UPDATE businesses
      SET is_used = $1::boolean,
          used_at = CASE WHEN $1::boolean THEN CURRENT_TIMESTAMP ELSE NULL END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ANY($2::int[])
      RETURNING id, is_used, used_at;
      `,
      targetUsed,
      leadIds
    );

    const updatedIds = updatedRows.map((r) => Number(r.id));

    return NextResponse.json(
      {
        success: true,
        status: statusLabel,
        used: targetUsed,
        requestedCount: leadIds.length,
        updatedCount: updatedIds.length,
        updatedIds,
      },
      { headers: CORS_HEADERS }
    );
  } catch (error: any) {
    console.error("[API /api/v1/leads/status] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update lead status", details: String(error?.message || error) },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  return handleUpdateLeadStatus(request);
}

export async function PATCH(request: Request) {
  return handleUpdateLeadStatus(request);
}
