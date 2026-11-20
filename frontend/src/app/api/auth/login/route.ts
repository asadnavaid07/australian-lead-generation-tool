import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { MOCK_USERS } from "@/data/mockData";
import { User, UserRole } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();

    if (!email || !email.trim()) {
      return NextResponse.json({ error: "Email is required." }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Neon PostgreSQL lookup
    if (process.env.DATABASE_URL) {
      const dbUser = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: cleanEmail, mode: "insensitive" } },
            { name: { equals: cleanEmail, mode: "insensitive" } },
            { id: { equals: cleanEmail, mode: "insensitive" } },
          ],
        },
      });

      if (!dbUser) {
        return NextResponse.json(
          { error: "No account found with this username or email. Please check your credentials or create an account." },
          { status: 401 }
        );
      }

      if (dbUser.status === "suspended") {
        return NextResponse.json(
          { error: "Your account has been suspended by an administrator." },
          { status: 403 }
        );
      }

      // If user has a passwordHash and password was provided, verify it (or allow demo login)
      if (dbUser.passwordHash && password && dbUser.passwordHash !== password) {
        return NextResponse.json(
          { error: "Incorrect password. Please try again." },
          { status: 401 }
        );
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

      // Set persistent session cookie (30 days)
      const cookieStore = cookies();
      cookieStore.set("ausleads_session", formattedUser.id, {
        path: "/",
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30,
      });

      return NextResponse.json({ success: true, user: formattedUser });
    }

    // Mock fallback if DB is not configured
    const foundMock = MOCK_USERS.find(
      (u) => u.email.toLowerCase() === cleanEmail
    );

    if (!foundMock) {
      return NextResponse.json(
        { error: "No account found with this email." },
        { status: 401 }
      );
    }

    const cookieStore = cookies();
    cookieStore.set("ausleads_session", foundMock.id, {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    });

    return NextResponse.json({ success: true, user: foundMock });
  } catch (error) {
    console.error("[API /api/auth/login] Error:", error);
    return NextResponse.json(
      { error: "Authentication failed. Please try again." },
      { status: 500 }
    );
  }
}
