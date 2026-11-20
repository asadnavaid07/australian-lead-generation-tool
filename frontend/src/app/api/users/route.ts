import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_USERS } from "@/data/mockData";
import { User, UserRole } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ source: "mock", users: MOCK_USERS });
    }

    const dbUsers = await prisma.user.findMany({
      orderBy: { id: "asc" },
    });

    if (dbUsers.length === 0) {
      return NextResponse.json({ source: "mock", users: MOCK_USERS });
    }

    const formattedUsers: User[] = dbUsers.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role as UserRole,
      avatar: u.avatar,
      status: u.status as "active" | "suspended",
      teamName: u.teamName || undefined,
      managerId: u.managerId || undefined,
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

// Toggle user status or update user role
export async function PATCH(request: Request) {
  try {
    const { userId, status, role } = await request.json();

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({ success: true });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(status && { status }),
        ...(role && { role }),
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
