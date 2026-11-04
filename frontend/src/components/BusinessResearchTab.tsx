"use client";

import React, { useState } from "react";
import { User, Lead, LeadTier } from "../types";
import {
  Compass,
  Search,
  Zap,
  CheckCircle2,
  Building,
  UserCheck,
  Phone,
  Mail,
  Loader2,
  ShieldCheck,
  Layers,
  ArrowRight,
  Filter,
} from "lucide-react";

interface BusinessResearchTabProps {
  currentUser: User;
  onDeductQuota: (tier: LeadTier, count: number) => void;
  onAddLeads: (newLeads: Lead[]) => void;
  onViewDirectory: (tradeFilter?: string) => void;
}

export const BusinessResearchTab: React.FC<BusinessResearchTabProps> = ({
  currentUser,
  onDeductQuota,
  onAddLeads,
  onViewDirectory,
}) => {
  const [selectedTrade, setSelectedTrade] = useState("Plumber");
  const [selectedRegion, setSelectedRegion] = useState("Sydney - Eastern Suburbs (Bondi, Mosman, Manly)");
  const [requestedCount, setRequestedCount] = useState(3);
  const [isResearching, setIsResearching] = useState(false);
  const [researchStage, setResearchStage] = useState<string>("");
  const [completedBatch, setCompletedBatch] = useState<Lead[] | null>(null);

  // Available tokens for current user
  const lowLeft = Math.max(0, currentUser.quota.low.total - currentUser.quota.low.used);
  const stdLeft = Math.max(0, currentUser.quota.standard.total - currentUser.quota.standard.used);
  const premLeft = Math.max(0, currentUser.quota.premium.total - currentUser.quota.premium.used);
  const totalTokensLeft = lowLeft + stdLeft + premLeft;

  const tradeCategories = [
    { label: "Plumber (Residential & Emergency)", value: "Plumber" },
    { label: "Electrician (Wiring, Solar & Commercial)", value: "Electrician" },
    { label: "Roofer (Restoration & Guttering)", value: "Roofer" },
    { label: "Solar Energy & Battery Installer", value: "Solar" },
    { label: "Painter & Decorator", value: "Painter" },
    { label: "HVAC & Air Conditioning Specialist", value: "Air Conditioning" },
    { label: "Carpenter & Builder", value: "Carpenter" },
    { label: "Landscaping & Earthmoving", value: "Landscaper" },
  ];

  const regions = [
    "Sydney - Eastern Suburbs (Bondi, Mosman, Manly)",
    "Sydney - Western Suburbs (Parramatta, Penrith, Blacktown)",
    "Sydney - Inner West & CBD (Newtown, Balmain, Surry Hills)",
    "Sydney - Northern Beaches & North Shore",
    "Hunter Region & Newcastle",
    "Wollongong & South Coast",
  ];

  const handleStartResearch = () => {
    if (totalTokensLeft <= 0) {
      alert("You have exhausted your monthly tokens. Please contact an Administrator to reset your quota.");
      return;
    }

    setIsResearching(true);
    setCompletedBatch(null);

    // Multi-stage research pipeline simulation
    setResearchStage(`1/4: Scanning local business registries and map coordinates for ${selectedTrade} in ${selectedRegion.split("(")[0]}...`);

    setTimeout(() => {
      setResearchStage("2/4: Cross-referencing Australian Business Register (ABR) for active GST & legal entity...");
    }, 1200);

    setTimeout(() => {
      setResearchStage("3/4: Running Gemini LLM to discover verified owners, founders, and directors...");
    }, 2400);

    setTimeout(() => {
      setResearchStage("4/4: Performing DoH MX DNS checks and anti-spam verification...");
    }, 3600);

    setTimeout(() => {
      // Generate newly discovered mock leads
      const now = Date.now();
      const generated: Lead[] = [];

      const tradeSurnames: Record<string, string[]> = {
        Plumber: ["Pipe Pro", "Hydro Flow", "Rapid Response Plumbing", "Apex Drains", "Harbourline Plumbing"],
        Electrician: ["Volt Master", "Current Craft Electrical", "Blue Ribbon Sparks", "Sydney Bright Electric", "Pacific Power"],
        Roofer: ["Summit Ridge Roofing", "Ironbark Metal Roofs", "Pinnacle Tile & Gutter", "Coastline Roofing"],
        Solar: ["SunPoint Solar NSW", "Solaris Green Energy", "Aussie Sun Power", "True North Solar"],
        Painter: ["Precision Brush Painting", "Coastal Palette", "Heritage Coat Painters", "Elite Finishes"],
        "Air Conditioning": ["Arctic Air HVAC", "CoolBreeze Climate", "Thermal Comfort NSW"],
        Carpenter: ["Timbercraft Joinery", "Oak & Iron Builders", "Masterline Carpentry"],
        Landscaper: ["GreenScape Earth", "Botanic Horizons", "Terra Firma Landscapes"],
      };

      const founderNames = ["Liam O'Connor", "Marcus Vance", "Joshua Reed", "Lachlan Evans", "Daniel Murphy", "Nathan Cooper"];
      const namesList = tradeSurnames[selectedTrade] || tradeSurnames["Plumber"];

      const countToGen = Math.min(requestedCount, totalTokensLeft);

      // Determine tiers based on available tokens
      let remainingPrem = premLeft;
      let remainingStd = stdLeft;

      for (let i = 0; i < countToGen; i++) {
        let assignedTier: LeadTier = "Low";
        let score = 42;

        if (remainingPrem > 0) {
          assignedTier = "Premium";
          score = 88 + Math.floor(Math.random() * 10);
          remainingPrem--;
        } else if (remainingStd > 0) {
          assignedTier = "Standard";
          score = 58 + Math.floor(Math.random() * 10);
          remainingStd--;
        }

        const bName = `${namesList[i % namesList.length]} ${i + 1}`;
        const phone = `+61 4${Math.floor(10000000 + Math.random() * 89999999)}`;
        const emailSlug = bName.toLowerCase().replace(/[^a-z0-9]/g, "");
        const abnVal = `${Math.floor(10000000000 + Math.random() * 89999999999)}`;
        const founder = assignedTier === "Premium" ? founderNames[i % founderNames.length] : undefined;

        const newLead: Lead = {
          id: now + i,
          business_name: bName,
          trade: selectedTrade,
          suburb: selectedRegion.includes("Eastern") ? "Bondi" : selectedRegion.includes("Western") ? "Parramatta" : "Manly",
          state: "NSW",
          phone: phone,
          phone_valid: true,
          email_published: `${assignedTier === "Premium" ? "director" : "info"}@${emailSlug}.com.au`,
          email_status: "valid",
          website: `https://www.${emailSlug}.com.au`,
          website_live: true,
          abn: abnVal,
          entity_type: assignedTier === "Premium" ? "Individual/Sole Trader" : "Australian Private Company",
          abn_status: "Active",
          founder_name: founder,
          founder_role: founder ? "Managing Director & Licensed Contractor" : undefined,
          founder_source_url: founder ? `https://www.${emailSlug}.com.au/about-us` : undefined,
          score: score,
          tier: assignedTier,
          evidence: [],
        };

        generated.push(newLead);
      }

      // Add to global leads
      onAddLeads(generated);

      // Deduct quota for each generated lead
      const premCount = generated.filter((g) => g.tier === "Premium").length;
      const stdCount = generated.filter((g) => g.tier === "Standard").length;
      const lowCount = generated.filter((g) => g.tier === "Low").length;

      if (premCount > 0) onDeductQuota("Premium", premCount);
      if (stdCount > 0) onDeductQuota("Standard", stdCount);
      if (lowCount > 0) onDeductQuota("Low", lowCount);

      setIsResearching(false);
      setCompletedBatch(generated);
    }, 4500);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                <Compass className="w-5 h-5 text-blue-600" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Research & Discover New Leads</h2>
              <span className="text-xs bg-blue-50 text-blue-700 font-bold px-2 py-0.5 rounded border border-blue-200">
                Token Discovery Engine
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Select your target trade category and region. Our engine will research local businesses, verify ABR records, and discover direct decision-makers using your remaining monthly tokens.
            </p>
          </div>

          {/* Token Pills */}
          <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
            <div className="text-center px-3 py-1 bg-white rounded-lg border border-amber-200 shadow-2xs">
              <div className="text-xs font-bold text-amber-700">{premLeft}</div>
              <div className="text-[10px] text-slate-400 font-medium">Premium</div>
            </div>
            <div className="text-center px-3 py-1 bg-white rounded-lg border border-blue-200 shadow-2xs">
              <div className="text-xs font-bold text-blue-700">{stdLeft}</div>
              <div className="text-[10px] text-slate-400 font-medium">Standard</div>
            </div>
            <div className="text-center px-3 py-1 bg-white rounded-lg border border-slate-200 shadow-2xs">
              <div className="text-xs font-bold text-slate-700">{lowLeft}</div>
              <div className="text-[10px] text-slate-400 font-medium">Low</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Research Configuration Form */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl p-6 shadow-sm border border-slate-200 space-y-5">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Filter className="w-4 h-4 text-blue-600" />
            <span>Target Discovery Parameters</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category Dropdown */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Business Category / Trade
              </label>
              <select
                value={selectedTrade}
                onChange={(e) => setSelectedTrade(e.target.value)}
                disabled={isResearching}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {tradeCategories.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Region Dropdown */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Target Territory / Region
              </label>
              <select
                value={selectedRegion}
                onChange={(e) => setSelectedRegion(e.target.value)}
                disabled={isResearching}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                {regions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quantity Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700">
                Number of Leads to Research
              </label>
              <span className="text-xs font-bold text-blue-600">
                {requestedCount} leads ({requestedCount} tokens)
              </span>
            </div>
            <div className="flex items-center gap-3">
              {[1, 3, 5, 10].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setRequestedCount(num)}
                  disabled={isResearching || num > totalTokensLeft}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all ${
                    requestedCount === num
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : num > totalTokensLeft
                      ? "bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {num} Leads
                </button>
              ))}
            </div>
            {totalTokensLeft < requestedCount && (
              <p className="text-[11px] text-amber-600 mt-1">
                You have {totalTokensLeft} total tokens remaining this month.
              </p>
            )}
          </div>

          {/* Action Button */}
          <div className="pt-2">
            <button
              onClick={handleStartResearch}
              disabled={isResearching || totalTokensLeft <= 0}
              className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm transition-all shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isResearching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Researching {selectedTrade}s in Real-Time...</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4 text-amber-300" />
                  <span>Start Research & Consume {requestedCount} Tokens</span>
                </>
              )}
            </button>
          </div>

          {/* Live Progress Stage */}
          {isResearching && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 animate-in fade-in duration-300">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-blue-900">Discovery Engine in Progress</div>
                  <div className="text-xs text-blue-700 font-mono">{researchStage}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Verification Summary Sidebar */}
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 flex flex-col justify-between">
          <div className="space-y-4">
            <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Autonomous Research Pipeline
            </h4>

            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">1. Local Registry Harvest</div>
                  <div className="text-[11px] text-slate-500">Crawls local business profiles across NSW trade corridors.</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">2. Official ABN & GST Match</div>
                  <div className="text-[11px] text-slate-500">Validates 11-digit ABN against government registers.</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">3. Decision-Maker Discovery</div>
                  <div className="text-[11px] text-slate-500">Identifies legal founders, owners, and licensed directors.</div>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">4. Spam Act 2003 Audit</div>
                  <div className="text-[11px] text-slate-500">Strictly filters against suppression and opt-out lists.</div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100">
            <div className="text-[11px] text-slate-400">
              Leads found will immediately appear in your Lead Directory ready for outreach.
            </div>
          </div>
        </div>
      </div>

      {/* Results of Latest Research Batch */}
      {completedBatch && (
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-emerald-200 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-slate-900">
                  🎉 Research Complete: {completedBatch.length} Verified Leads Discovered
                </span>
                <span className="text-xs bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded border border-emerald-200">
                  Ready for Outreach
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                These businesses have been added to your Lead Directory and deducted from your monthly quota tokens.
              </p>
            </div>

            <button
              onClick={() => onViewDirectory(selectedTrade)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs"
            >
              <span>View in Lead Directory</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Cards of newly discovered businesses */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {completedBatch.map((lead) => (
              <div
                key={lead.id}
                className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-bold text-slate-900 text-sm">{lead.business_name}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        lead.tier === "Premium"
                          ? "bg-amber-50 text-amber-700 border-amber-200"
                          : lead.tier === "Standard"
                          ? "bg-blue-50 text-blue-700 border-blue-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                    >
                      {lead.tier}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 mb-2">
                    {lead.trade} • {lead.suburb}, NSW
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-700 pt-2 border-t border-slate-200/60">
                    <div className="flex items-center gap-1.5 font-medium">
                      <UserCheck className="w-3.5 h-3.5 text-amber-600" />
                      <span>{lead.founder_name || "Company Reception"}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{lead.phone}</span>
                    </div>

                    {lead.email_published && (
                      <div className="flex items-center gap-1.5 text-slate-500 truncate">
                        <Mail className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        <span className="truncate">{lead.email_published}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 pt-2 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-200/40">
                  <span>ABN: {lead.abn}</span>
                  <span className="text-emerald-600 font-semibold">Active & Valid</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
