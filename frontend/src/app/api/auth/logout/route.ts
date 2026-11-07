import { NextResponse } from "next/server";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const cookieStore = cookies();
    cookieStore.set("ausleads_session", "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });
    return NextResponse.json({ success: true, message: "Logged out" });
  } catch (error) {
    console.error("[API /api/auth/logout] Error:", error);
    return NextResponse.json({ error: "Failed to logout" }, { status: 500 });
  }
}
