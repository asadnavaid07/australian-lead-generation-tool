import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MOCK_LEADS } from "@/data/mockData";
import { Lead, LeadTier } from "@/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.DATABASE_URL) {
      // Fallback to local mock data until Neon DATABASE_URL is configured
      return NextResponse.json({ source: "mock", leads: MOCK_LEADS });
    }

    const dbLeads = await prisma.lead.findMany({
      include: {
        business: true,
        evidence: true,
      },
      orderBy: { id: "asc" },
    });

    if (dbLeads.length === 0) {
      return NextResponse.json({ source: "mock", leads: MOCK_LEADS });
    }

    const formattedLeads: Lead[] = dbLeads.map((l) => ({
      id: l.id,
      trade: l.trade,
      tier: l.tier as LeadTier,
      score: l.score,
      state: l.state,
      suburb: l.suburb || "Sydney",
      business_name: l.business?.businessName || `Business #${l.id}`,
      trading_name: l.business?.tradingName || undefined,
      abn: l.business?.abn || "",
      abn_status: (l.business?.abnStatus as "Active" | "Cancelled") || "Active",
      entity_type: l.business?.entityType || "Australian Private Company",
      address: l.business?.address || undefined,
      postcode: l.business?.postcode || undefined,
      phone: l.business?.phone || "",
      phone_valid: l.business?.phoneValid ?? false,
      website: l.business?.website || "",
      website_live: l.business?.websiteLive ?? false,
      email_published: l.business?.emailPublished || "",
      email_status: (l.business?.emailStatus as "valid" | "risky" | "none") || "none",
      founder_name: l.business?.founderName || undefined,
      founder_role: l.business?.founderRole || undefined,
      founder_source_url: l.business?.founderSourceUrl || undefined,
      licence_number: l.business?.licenceNumber || undefined,
      licence_status: l.business?.licenceStatus || undefined,
      notes: l.business?.notes || undefined,
      evidence: l.evidence.map((e) => ({
        field: e.field,
        value: e.value || "",
        source_name: e.sourceName,
        source_url: e.sourceUrl || "",
        confidence: e.confidence ?? 0.9,
        retrieved_at: e.retrievedAt ? e.retrievedAt.toISOString() : new Date().toISOString(),
        verbatim_quote: e.verbatimQuote || undefined,
      })),
    }));

    return NextResponse.json({ source: "neon", leads: formattedLeads });
  } catch (error) {
    console.error("[API /api/leads] Error querying database:", error);
    // Graceful fallback to mock data
    return NextResponse.json({ source: "mock_fallback", leads: MOCK_LEADS });
  }
}

// Create new lead (adds to master `leads` table and detail `leads_business` table)
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      trade,
      tier,
      score,
      state,
      suburb,
      business_name,
      trading_name,
      abn,
      abn_status,
      entity_type,
      address,
      postcode,
      phone,
      phone_valid,
      website,
      website_live,
      email_published,
      email_status,
      founder_name,
      founder_role,
      founder_source_url,
      licence_number,
      licence_status,
      notes,
    } = body;

    if (!process.env.DATABASE_URL) {
      return NextResponse.json({
        success: true,
        lead: { id: Date.now(), ...body },
      });
    }

    const newLead = await prisma.lead.create({
      data: {
        trade: trade || "general",
        tier: tier || "Low",
        score: score || 50,
        state: state || "NSW",
        suburb: suburb || "Sydney",
        business: {
          create: {
            businessName: business_name || "New Business",
            tradingName: trading_name || null,
            abn: abn || null,
            abnStatus: abn_status || "Active",
            entityType: entity_type || "Australian Private Company",
            address: address || null,
            postcode: postcode || null,
            phone: phone || null,
            phoneValid: phone_valid ?? false,
            website: website || null,
            websiteLive: website_live ?? false,
            emailPublished: email_published || null,
            emailStatus: email_status || "none",
            founderName: founder_name || null,
            founderRole: founder_role || null,
            founderSourceUrl: founder_source_url || null,
            licenceNumber: licence_number || null,
            licenceStatus: licence_status || null,
            notes: notes || null,
          },
        },
      },
      include: {
        business: true,
      },
    });

    return NextResponse.json({ success: true, lead: newLead });
  } catch (error) {
    console.error("[API /api/leads POST] Error:", error);
    return NextResponse.json({ error: "Failed to create lead" }, { status: 500 });
  }
}
