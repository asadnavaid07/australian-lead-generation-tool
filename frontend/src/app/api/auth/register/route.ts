import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { User } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { name, email, password } = await request.json();

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Full Name is required." }, { status: 400 });
    }

    if (!email || !email.trim()) {
      return NextResponse.json({ error: "Email address is required." }, { status: 400 });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    // Check if user already exists
    if (process.env.DATABASE_URL) {
      const existing = await prisma.user.findFirst({
        where: {
          email: { equals: cleanEmail, mode: "insensitive" },
        },
      });

      if (existing) {
        return NextResponse.json(
          { error: "An account with this email address already exists. Please log in." },
          { status: 409 }
        );
      }

      // Generate modern initials avatar
      const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
        cleanName
      )}&backgroundColor=18181b&textColor=ffffff`;

      const newId = `usr_${Date.now()}`;

      // Create new user in Neon (strictly role: "member" and status: "pending" by default)
      const dbUser = await prisma.user.create({
        data: {
          id: newId,
          name: cleanName,
          email: cleanEmail,
          passwordHash: password ? String(password) : null,
          role: "member", // Role is strictly member by default
          avatar: avatarUrl,
          status: "pending", // Strictly pending approval by Administrator
          quotaLowUsed: 0,
          quotaLowTotal: 50,
          quotaStdUsed: 0,
          quotaStdTotal: 10,
          quotaPremUsed: 0,
          quotaPremTotal: 5,
        },
      });

      const formattedUser: User = {
        id: dbUser.id,
        name: dbUser.name,
        email: dbUser.email,
        role: "member",
        avatar: dbUser.avatar,
        status: "pending",
        quota: {
          low: { used: 0, total: 50 },
          standard: { used: 0, total: 10 },
          premium: { used: 0, total: 5 },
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

    // Mock fallback
    const mockUser: User = {
      id: `usr_${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      role: "member",
      avatar: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanName)}`,
      status: "active",
      quota: {
        low: { used: 0, total: 50 },
        standard: { used: 0, total: 10 },
        premium: { used: 0, total: 5 },
      },
      joinedAt: new Date().toISOString().substring(0, 10),
      lastActive: "Just now",
    };

    const cookieStore = cookies();
    cookieStore.set("ausleads_session", mockUser.id, {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
    });

    return NextResponse.json({ success: true, user: mockUser });
  } catch (error) {
    console.error("[API /api/auth/register] Error:", error);
    return NextResponse.json(
      { error: "Account creation failed. Please try again." },
      { status: 500 }
    );
  }
}
