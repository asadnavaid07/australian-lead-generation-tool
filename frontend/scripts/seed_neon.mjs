import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

const jsonPath = path.join(__dirname, "..", "..", "data", "export_for_neon.json");
const rawData = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));

const MOCK_USERS = [
  {
    id: "user_alex",
    name: "Alex Rivers",
    email: "alex@ausleads.com.au",
    role: "admin",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80",
    status: "active",
    quotaLowUsed: 0,
    quotaLowTotal: 9999,
    quotaStdUsed: 0,
    quotaStdTotal: 9999,
    quotaPremUsed: 0,
    quotaPremTotal: 9999,
  },
  {
    id: "user_marcus",
    name: "Marcus Vance",
    email: "marcus.v@ausleads.com.au",
    role: "manager",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=256&q=80",
    status: "active",
    teamName: "NSW Commercial Trade Team",
    quotaLowUsed: 12,
    quotaLowTotal: 200,
    quotaStdUsed: 6,
    quotaStdTotal: 40,
    quotaPremUsed: 3,
    quotaPremTotal: 15,
  },
  {
    id: "user_sarah",
    name: "Sarah Connor",
    email: "sarah.c@tradiescaling.com.au",
    role: "member",
    avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=256&q=80",
    status: "active",
    teamName: "NSW Commercial Trade Team",
    managerId: "user_marcus",
    quotaLowUsed: 0,
    quotaLowTotal: 50,
    quotaStdUsed: 1,
    quotaStdTotal: 10,
    quotaPremUsed: 3,
    quotaPremTotal: 5,
  },
  {
    id: "user_david",
    name: "David Miller",
    email: "david.m@growthspark.com.au",
    role: "member",
    avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&q=80",
    status: "active",
    teamName: "NSW Commercial Trade Team",
    managerId: "user_marcus",
    quotaLowUsed: 2,
    quotaLowTotal: 50,
    quotaStdUsed: 4,
    quotaStdTotal: 10,
    quotaPremUsed: 2,
    quotaPremTotal: 5,
  },
  {
    id: "user_elena",
    name: "Elena Rostova",
    email: "elena.r@tradiescaling.com.au",
    role: "member",
    avatar: "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=256&q=80",
    status: "active",
    teamName: "NSW Commercial Trade Team",
    managerId: "user_marcus",
    quotaLowUsed: 0,
    quotaLowTotal: 50,
    quotaStdUsed: 0,
    quotaStdTotal: 10,
    quotaPremUsed: 0,
    quotaPremTotal: 5,
  },
];

async function seed() {
  console.log("[1/3] Seeding Team Users into Neon...");
  for (const u of MOCK_USERS) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: u,
      create: u,
    });
  }
  console.log(`[✓] Seeded ${MOCK_USERS.length} users.`);

  console.log(`[2/3] Migrating ${rawData.businesses.length} businesses into leads and leads_business...`);
  let count = 0;
  for (const b of rawData.businesses) {
    const leadId = b.id;
    const tier = b.tier || "Low";
    const score = b.score || 0;
    const trade = b.trade || "general";
    const state = b.state || "NSW";
    const suburb = b.suburb || "Sydney";

    // Upsert Lead
    const lead = await prisma.lead.upsert({
      where: { id: leadId },
      update: {
        tier,
        score,
        trade,
        state,
        suburb,
      },
      create: {
        id: leadId,
        tier,
        score,
        trade,
        state,
        suburb,
        status: "active",
      },
    });

    // Upsert LeadBusiness
    await prisma.leadBusiness.upsert({
      where: { leadId: lead.id },
      update: {
        businessName: b.business_name || `Business #${lead.id}`,
        tradingName: b.trading_name || null,
        abn: b.abn || null,
        abnStatus: b.abn_status || "Active",
        entityType: b.entity_type || "Australian Private Company",
        postcode: b.postcode || null,
        address: b.address || null,
        lat: b.lat ? parseFloat(b.lat) : null,
        lon: b.lon ? parseFloat(b.lon) : null,
        phone: b.phone || null,
        phoneValid: Boolean(b.phone_valid),
        website: b.website || null,
        websiteLive: Boolean(b.website_live),
        emailPublished: b.email_published || null,
        emailStatus: b.email_status || "none",
        founderName: b.founder_name || null,
        founderRole: b.founder_role || null,
        founderSourceUrl: b.founder_source_url || null,
        licenceNumber: b.licence_number || null,
        licenceStatus: b.licence_status || null,
        socialLinks: b.social_links || null,
        notes: null,
      },
      create: {
        leadId: lead.id,
        businessName: b.business_name || `Business #${lead.id}`,
        tradingName: b.trading_name || null,
        abn: b.abn || null,
        abnStatus: b.abn_status || "Active",
        entityType: b.entity_type || "Australian Private Company",
        postcode: b.postcode || null,
        address: b.address || null,
        lat: b.lat ? parseFloat(b.lat) : null,
        lon: b.lon ? parseFloat(b.lon) : null,
        phone: b.phone || null,
        phoneValid: Boolean(b.phone_valid),
        website: b.website || null,
        websiteLive: Boolean(b.website_live),
        emailPublished: b.email_published || null,
        emailStatus: b.email_status || "none",
        founderName: b.founder_name || null,
        founderRole: b.founder_role || null,
        founderSourceUrl: b.founder_source_url || null,
        licenceNumber: b.licence_number || null,
        licenceStatus: b.licence_status || null,
        socialLinks: b.social_links || null,
        notes: null,
      },
    });

    count++;
    if (count % 50 === 0 || count === rawData.businesses.length) {
      console.log(`Migrated ${count}/${rawData.businesses.length} leads...`);
    }
  }

  console.log(`[3/3] Migrating ${rawData.evidence.length} evidence records into Neon...`);
  // Group evidence by leadId to insert in batches
  const validLeadIds = new Set(rawData.businesses.map((b) => b.id));
  const validEvidence = rawData.evidence
    .filter((e) => validLeadIds.has(e.business_id))
    .map((e) => ({
      leadId: e.business_id,
      field: e.field || "unknown",
      value: e.value ? String(e.value) : "",
      sourceName: e.source_name || "Registry",
      sourceUrl: e.source_url || null,
      confidence: e.confidence ? parseFloat(e.confidence) : 0.9,
    }));

  // Batch insert evidence in chunks of 200
  const chunkSize = 200;
  for (let i = 0; i < validEvidence.length; i += chunkSize) {
    const chunk = validEvidence.slice(i, i + chunkSize);
    await prisma.evidence.createMany({
      data: chunk,
    });
    console.log(`Inserted evidence ${Math.min(i + chunkSize, validEvidence.length)}/${validEvidence.length}...`);
  }

  console.log("\n[SUCCESS] Neon PostgreSQL database is now fully populated with all live Australian trade leads!");
}

seed()
  .catch((e) => {
    console.error("[ERROR during seed]:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
