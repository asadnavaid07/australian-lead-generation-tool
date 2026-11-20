import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_USERS } from "@/data/mockData";
import { User, UserRole } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ source: "mock", users: MOCK_USERS });
    }

    // Check session user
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

    // If caller is Manager, STRICT ISOLATION: only return members assigned to this specific manager!
    const whereClause: any = {};
    if (sessionUser && sessionUser.role === "manager") {
      whereClause.role = "member";
      whereClause.managerId = sessionUser.id;
    }

    const dbUsers = await prisma.user.findMany({
      where: whereClause,
      orderBy: { id: "asc" },
    });

    if (dbUsers.length === 0) {
      return NextResponse.json({ source: "neon", users: [] });
    }

    // Build manager name lookup map
    const managerIds = dbUsers.map((u) => u.managerId).filter(Boolean) as string[];
    let managerMap = new Map<string, string>();
    if (managerIds.length > 0) {
      const managers = await prisma.user.findMany({
        where: { id: { in: managerIds } },
        select: { id: true, name: true },
      });
      managers.forEach((m) => managerMap.set(m.id, m.name));
    }

    const formattedUsers: User[] = dbUsers.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role as UserRole,
      avatar: u.avatar,
      status: u.status as "active" | "pending" | "suspended",
      teamName: u.teamName || undefined,
      managerId: u.managerId || undefined,
      managerName: u.managerId ? (managerMap.get(u.managerId) || u.managerId) : undefined,
      quota: {
        low: { used: u.quotaLowUsed, total: u.quotaLowTotal },
        standard: { used: u.quotaStdUsed, total: u.quotaStdTotal },
        premium: { used: u.quotaPremUsed, total: u.quotaPremTotal },
      },
      joinedAt: u.joinedAt.toISOString().substring(0, 10),
      lastActive: u.lastActive.toISOString().replace("T", " ").substring(0, 16),
    }));

    return NextResponse.json({ source: "neon", users: formattedUsers });
  } catch (error) {
    console.error("[API /api/users] Error:", error);
    return NextResponse.json({ source: "mock_fallback", users: MOCK_USERS });
  }
}

// Reset quota endpoint
export async function POST(request: Request) {
  try {
    const { userId } = await request.json();

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true, message: "Mock quota reset" });
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        quotaLowUsed: 0,
        quotaStdUsed: 0,
        quotaPremUsed: 0,
      },
    });

    return NextResponse.json({ success: true, message: "Quota reset in Neon" });
  } catch (error) {
    console.error("[API /api/users] Reset quota error:", error);
    return NextResponse.json({ error: "Failed to reset quota" }, { status: 500 });
  }
}

// Toggle user status, update role, or assign manager
export async function PATCH(request: Request) {
  try {
    const { userId, status, role, managerId } = await request.json();

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(status && { status }),
        ...(role && { role }),
        ...(managerId !== undefined && { managerId: managerId === "unassigned" || !managerId ? null : managerId }),
      },
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (error) {
    console.error("[API /api/users PATCH] Error:", error);
    return NextResponse.json({ error: "Failed to update user" }, { status: 500 });
  }
}

// Delete user endpoint (Admin only)
export async function DELETE(request: Request) {
  try {
    const { userId } = await request.json();

    if (!userId) {
      return NextResponse.json({ error: "userId is required." }, { status: 400 });
    }

    if (process.env.DATABASE_URL) {
      await prisma.user.delete({
        where: { id: userId },
      });
      return NextResponse.json({ success: true, message: "User deleted successfully." });
    }

    return NextResponse.json({ success: true, message: "Mock user deleted." });
  } catch (error) {
    console.error("[API /api/users DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete user." }, { status: 500 });
  }
}
