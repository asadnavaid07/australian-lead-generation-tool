import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_USERS } from "@/data/mockData";
import { User, UserRole } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cookieStore = cookies();
    const sessionUserId = cookieStore.get("ausleads_session")?.value;

    if (!sessionUserId) {
      return NextResponse.json({ authenticated: false, user: null });
    }

    if (process.env.DATABASE_URL) {
      const dbUser = await prisma.user.findUnique({
        where: { id: sessionUserId },
      });

      if (!dbUser) {
        return NextResponse.json({ authenticated: false, user: null });
      }

      const formattedUser: User = {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: dbUser.role as UserRole,
        avatar: dbUser.avatar,
        status: dbUser.status as "active" | "pending" | "suspended",
        teamName: dbUser.teamName || undefined,
        managerId: dbUser.managerId || undefined,
        quota: {
          low: { used: dbUser.quotaLowUsed, total: dbUser.quotaLowTotal },
          standard: { used: dbUser.quotaStdUsed, total: dbUser.quotaStdTotal },
          premium: { used: dbUser.quotaPremUsed, total: dbUser.quotaPremTotal },
        },
        joinedAt: dbUser.joinedAt.toISOString().substring(0, 10),
        lastActive: "Just now",
      };

      return NextResponse.json({ authenticated: true, user: formattedUser });
    }

    const mockFound = MOCK_USERS.find((u) => u.id === sessionUserId);
    if (mockFound) {
      return NextResponse.json({ authenticated: true, user: mockFound });
    }

    return NextResponse.json({ authenticated: false, user: null });
  } catch (error) {
    console.error("[API /api/auth/me] Error:", error);
    return NextResponse.json({ authenticated: false, user: null });
  }
}
