"use client";

import React, { useState, useMemo } from "react";
import { Lead, User, UserLeadAction } from "../types";
import {
  Search,
  Filter,
  CheckCircle2,
  ExternalLink,
  UserCheck,
  Building,
  Phone,
  Mail,
  FileText,
  LayoutGrid,
  List,
  Eye,
  MapPin,
  AlertTriangle,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";

interface LeadTableProps {
  leads: Lead[];
  currentUser: User;
  userActions: UserLeadAction[];
  onMarkAsUsed: (lead: Lead) => void;
  onOpenEvidence: (lead: Lead) => void;
}

export const LeadTable: React.FC<LeadTableProps> = ({
  leads,
  currentUser,
  userActions,
  onMarkAsUsed,
  onOpenEvidence,
}) => {
  const isAdmin = currentUser.role === "admin";

  // Filter & View States
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedTrade, setSelectedTrade] = useState("all");
  const [selectedTier, setSelectedTier] = useState("all");
  const [onlyFounders, setOnlyFounders] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [modalLead, setModalLead] = useState<Lead | null>(null);

  // Set of lead IDs used by THIS user
  const userUsedLeadIds = useMemo(() => {
    return new Set(
      userActions
        .filter((act) => act.userId === currentUser.id && act.action === "used")
        .map((act) => act.leadId)
    );
  }, [userActions, currentUser.id]);

  // Available Trades in dataset
  const trades = useMemo(() => {
    return Array.from(new Set(leads.map((l) => l.trade))).sort();
  }, [leads]);

  // Filter Leads (Every lead is shown to the user)
  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      // 1. Search query (name, suburb, founder, phone, ABN)
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchesName = lead.business_name.toLowerCase().includes(q);
        const matchesSuburb = lead.suburb.toLowerCase().includes(q);
        const matchesFounder = (lead.founder_name || "").toLowerCase().includes(q);
        const matchesPhone = lead.phone.includes(q);
        const matchesAbn = lead.abn.includes(q);
        if (!matchesName && !matchesSuburb && !matchesFounder && !matchesPhone && !matchesAbn) {
          return false;
        }
      }

      // 2. Trade filter
      if (selectedTrade !== "all" && lead.trade !== selectedTrade) {
        return false;
      }

      // 3. Tier filter
      if (selectedTier !== "all" && lead.tier !== selectedTier) {
        return false;
      }

      // 4. Only Direct Owners filter
      if (onlyFounders && !lead.founder_name) {
        return false;
      }

      return true;
    });
  }, [leads, searchTerm, selectedTrade, selectedTier, onlyFounders]);

  // Display Leads:
  // Show all allocated leads: all 5 Premium, all 10 Standard, and Low leads!
  // Whether marked as used or not, every lead is visible with its status!
  const displayLeads = useMemo(() => {
    if (isAdmin) {
      return filteredLeads; // Admin has unlimited visibility across the entire database
    }

    const premiumLeads = filteredLeads
      .filter((l) => l.tier === "Premium")
      .slice(0, currentUser.quota.premium.total);

    const standardLeads = filteredLeads
      .filter((l) => l.tier === "Standard")
      .slice(0, currentUser.quota.standard.total);

    const lowLeads = filteredLeads
      .filter((l) => l.tier === "Low")
      .slice(0, currentUser.quota.low.total);

    // High-value Premium leads shown first, then Standard, then Low
    return [...premiumLeads, ...standardLeads, ...lowLeads];
  }, [filteredLeads, isAdmin, currentUser.quota]);

  return (
    <div className="space-y-6">
      {/* Search & Filter Toolbar (AR Shakir / Financy Clean Surface) */}
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Search bar */}
          <div className="relative flex-1 max-w-lg">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search trade businesses, owners, suburbs, or ABN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-11 pr-4 py-3 bg-slate-50 border-0 rounded-2xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-medium"
            />
          </div>

          {/* Quick Filter Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Tier Select */}
            <select
              value={selectedTier}
              onChange={(e) => setSelectedTier(e.target.value)}
              className="bg-slate-50 border-0 rounded-2xl px-4 py-3 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="all">All Quality Tiers</option>
              <option value="Premium">Premium (Owners & Licences)</option>
              <option value="Standard">Standard (ABN & Email)</option>
              <option value="Low">Low / Directory Listings</option>
            </select>

            {/* Direct Decision Maker Only Toggle */}
            <button
              onClick={() => setOnlyFounders(!onlyFounders)}
              className={`px-4 py-3 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                onlyFounders
                  ? "bg-amber-50 text-amber-800 border border-amber-200 shadow-xs"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-700" />
              <span>Direct Owners Only</span>
            </button>

            {/* View Mode Switcher */}
            <div className="flex items-center bg-slate-50 p-1 rounded-2xl">
              <button
                onClick={() => setViewMode("table")}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  viewMode === "table"
                    ? "bg-white text-indigo-600 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="Table View"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Table</span>
              </button>

              <button
                onClick={() => setViewMode("cards")}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  viewMode === "cards"
                    ? "bg-white text-indigo-600 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="Cards View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cards</span>
              </button>
            </div>
          </div>
        </div>

        {/* Trade Category Selector Pills */}
        <div className="pt-3 border-t border-slate-50 flex items-center gap-2 overflow-x-auto scrollbar-none">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1">
            Category:
          </span>
          <button
            onClick={() => setSelectedTrade("all")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
              selectedTrade === "all"
                ? "bg-indigo-600 text-white shadow-xs shadow-indigo-500/20"
                : "bg-slate-50 text-slate-600 hover:bg-slate-100"
            }`}
          >
            All Trades ({leads.length})
          </button>
          {trades.map((trade) => {
            const count = leads.filter((l) => l.trade === trade).length;
            const isSelected = selectedTrade === trade;
            return (
              <button
                key={trade}
                onClick={() => setSelectedTrade(trade)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  isSelected
                    ? "bg-indigo-600 text-white shadow-xs shadow-indigo-500/20"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {trade} ({count})
              </button>
            );
          })}
        </div>

        {/* Results Counter & Allocation Status */}
        <div className="pt-3 border-t border-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span>Showing <strong className="text-slate-900 font-bold">{displayLeads.length}</strong> businesses from database:</span>
            {!isAdmin && (
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200/60">
                  {displayLeads.filter((l) => l.tier === "Premium").length} Premium
                </span>
                <span className="font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200/60">
                  {displayLeads.filter((l) => l.tier === "Standard").length} Standard
                </span>
                <span className="font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                  {displayLeads.filter((l) => l.tier === "Low").length} Low
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-4 text-[11px] text-slate-400 font-medium">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span> Verified Legal Owner
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-400"></span> Company Receptionist
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* VIEW MODE 1: SEPARATED CARDS VIEW (Financy / AR Shakir)   */}
      {/* ========================================================= */}
      {viewMode === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {displayLeads.length === 0 ? (
            <div className="col-span-full bg-white rounded-3xl p-16 text-center border border-slate-100 shadow-sm">
              <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
              <h3 className="font-bold text-slate-900 text-base">No matching businesses found</h3>
              <p className="text-xs text-slate-400 mt-1">Try resetting your filters or search keywords.</p>
            </div>
          ) : (
            displayLeads.map((lead) => {
              const isUsedByCurrent = userUsedLeadIds.has(lead.id);
              return (
                <div
                  key={lead.id}
                  className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-5"
                >
                  {/* Card Header */}
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 px-2.5 py-1 rounded-xl">
                        {lead.trade}
                      </span>

                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                          lead.tier === "Premium"
                            ? "bg-amber-50 text-amber-700 border-amber-200/60"
                            : lead.tier === "Standard"
                            ? "bg-indigo-50 text-indigo-700 border-indigo-200/60"
                            : "bg-slate-100 text-slate-600 border-slate-200/60"
                        }`}
                      >
                        {lead.tier}
                      </span>
                    </div>

                    <h4 className="font-bold text-slate-900 text-base leading-snug">
                      {lead.business_name}
                    </h4>

                    <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{lead.suburb}, NSW</span>
                      {lead.abn && <span className="font-mono text-[11px] text-slate-400">• ABN: {lead.abn}</span>}
                    </div>
                  </div>

                  {/* Decision Maker Box */}
                  <div className="bg-slate-50/80 p-4 rounded-2xl border border-slate-100">
                    <div className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                      {lead.founder_name ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-amber-700" />
                          <span className="text-amber-800">Verified Direct Owner</span>
                        </>
                      ) : (
                        <>
                          <Building className="w-3.5 h-3.5 text-slate-400" />
                          <span>General Front-Desk</span>
                        </>
                      )}
                    </div>
                    <div className="font-bold text-slate-900 text-sm">
                      {lead.founder_name || "Company Reception"}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {lead.founder_role || "Sole Trader / Licensed Contractor"}
                    </div>
                  </div>

                  {/* Contact Channels */}
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-800 font-bold">
                      <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{lead.phone}</span>
                    </div>
                    {lead.email_published ? (
                      <div className="flex items-center gap-2 text-slate-500 truncate font-medium">
                        <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="truncate">{lead.email_published}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-slate-400 italic">
                        <Mail className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        <span>Web contact form only</span>
                      </div>
                    )}
                  </div>

                  {/* Footer Action Buttons */}
                  <div className="pt-4 border-t border-slate-50 flex items-center justify-end gap-2">
                    <button
                      onClick={() => setModalLead(lead)}
                      className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-xl transition-colors flex items-center justify-center shrink-0 border border-slate-200/60"
                      title="View Full Business Profile"
                      aria-label="View Full Business Profile"
                    >
                      <Eye className="w-4 h-4 shrink-0" />
                    </button>

                      {isAdmin && (
                        <button
                          onClick={() => onOpenEvidence(lead)}
                          className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 border border-amber-200/60"
                          title="Admin Provenance Audit"
                        >
                          <FileText className="w-3.5 h-3.5 text-amber-700" />
                          <span>Audit</span>
                        </button>
                      )}

                      <button
                        onClick={() => onMarkAsUsed(lead)}
                        disabled={isUsedByCurrent}
                        className={`p-2 rounded-xl transition-all shadow-xs flex items-center justify-center shrink-0 ${
                          isUsedByCurrent
                            ? "bg-emerald-50 text-emerald-600 border border-emerald-200/60 cursor-default"
                            : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20 active:scale-95"
                        }`}
                        title={isUsedByCurrent ? "Already used" : "Mark as used"}
                        aria-label={isUsedByCurrent ? "Already used" : "Mark as used"}
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      </button>
                    </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* ========================================================= */
        /* VIEW MODE 2: TABLE VIEW (Clean, elevated, spacious)       */
        /* ========================================================= */
        <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-100 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">
                  <th className="py-4 px-6 whitespace-nowrap">Business & Trade</th>
                  <th className="py-4 px-6 whitespace-nowrap">Decision Maker</th>
                  <th className="py-4 px-6 whitespace-nowrap">Official ABN</th>
                  <th className="py-4 px-6 whitespace-nowrap">Phone & Email</th>
                  <th className="py-4 px-6 whitespace-nowrap">Quality Tier</th>
                  <th className="py-4 px-6 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-16 text-slate-400">
                      <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
                      <p className="font-bold text-slate-900">No matching leads found</p>
                      <p className="text-xs">Adjust your search terms or active filters.</p>
                    </td>
                  </tr>
                ) : (
                  displayLeads.map((lead) => {
                    const isUsedByCurrent = userUsedLeadIds.has(lead.id);

                    return (
                      <tr
                        key={lead.id}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          isUsedByCurrent ? "bg-slate-50/30" : ""
                        }`}
                      >
                        {/* Business Name & Suburb */}
                        <td className="py-4 px-6 whitespace-nowrap min-w-[220px]">
                          <button
                            onClick={() => setModalLead(lead)}
                            className="font-bold text-slate-900 text-xs hover:text-indigo-600 transition-colors text-left block whitespace-nowrap"
                          >
                            {lead.business_name}
                          </button>
                          <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5 font-medium whitespace-nowrap">
                            <span className="capitalize text-slate-600">{lead.trade}</span>
                            <span>•</span>
                            <span>{lead.suburb}, NSW</span>
                          </div>
                        </td>

                        {/* Verified Founder / Contact */}
                        <td className="py-4 px-6 whitespace-nowrap min-w-[210px]">
                          {lead.founder_name ? (
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs whitespace-nowrap">
                                <UserCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>{lead.founder_name}</span>
                              </div>
                              <div className="text-[11px] text-amber-800 font-medium mt-0.5 whitespace-nowrap">
                                {lead.founder_role || "Sole Proprietor / Legal Owner"}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="font-medium text-slate-600 flex items-center gap-1.5 text-xs whitespace-nowrap">
                                <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>Front-Desk / Office</span>
                              </div>
                              <div className="text-[11px] text-slate-400 whitespace-nowrap">General Company Line</div>
                            </div>
                          )}
                        </td>

                        {/* ABN & Entity */}
                        <td className="py-4 px-6 whitespace-nowrap min-w-[170px]">
                          {lead.abn ? (
                            <div>
                              <a
                                href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-mono font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 whitespace-nowrap"
                                title="View official Australian Business Register entry"
                              >
                                <span>{lead.abn}</span>
                                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                              </a>
                              <div className="text-[11px] text-slate-400 mt-0.5 capitalize whitespace-nowrap">
                                {lead.entity_type}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic whitespace-nowrap">Unverified</span>
                          )}
                        </td>

                        {/* Contact (Phone & Email) */}
                        <td className="py-4 px-6 whitespace-nowrap min-w-[220px]">
                          <div className="text-xs text-slate-900 font-bold flex items-center gap-1.5 whitespace-nowrap">
                            <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{lead.phone}</span>
                          </div>
                          {lead.email_published ? (
                            <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                              <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              <span>{lead.email_published}</span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic mt-0.5 block whitespace-nowrap">Web contact form</span>
                          )}
                        </td>

                        {/* Quality Tier */}
                        <td className="py-4 px-6 whitespace-nowrap min-w-[110px]">
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold border inline-block ${
                              lead.tier === "Premium"
                                ? "bg-amber-50 text-amber-700 border-amber-200/60"
                                : lead.tier === "Standard"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200/60"
                                : "bg-slate-100 text-slate-600 border-slate-200/60"
                            }`}
                          >
                            {lead.tier}
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-6 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2 shrink-0">
                            <button
                              onClick={() => setModalLead(lead)}
                              className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-xl transition-colors flex items-center justify-center shrink-0 border border-slate-200/60"
                              title="View Business Profile"
                              aria-label="View Business Profile"
                            >
                              <Eye className="w-4 h-4 shrink-0" />
                            </button>

                            {/* Audit is strictly Admin-only */}
                            {isAdmin && (
                              <button
                                onClick={() => onOpenEvidence(lead)}
                                className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 border border-amber-200/60 shrink-0 whitespace-nowrap"
                                title="Admin Only: View AI extraction source and provenance ledger"
                              >
                                <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                <span>Audit</span>
                              </button>
                            )}

                            <button
                              onClick={() => onMarkAsUsed(lead)}
                              disabled={isUsedByCurrent}
                              className={`p-2 rounded-xl transition-all shadow-xs flex items-center justify-center shrink-0 ${
                                isUsedByCurrent
                                  ? "bg-emerald-50 text-emerald-600 border border-emerald-200/60 cursor-default"
                                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20 active:scale-95"
                              }`}
                              title={isUsedByCurrent ? "Already used" : "Mark as used"}
                              aria-label={isUsedByCurrent ? "Already used" : "Mark as used"}
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Separated Business Detail Modal */}
      <BusinessDetailModal
        lead={modalLead}
        isUsed={modalLead ? userUsedLeadIds.has(modalLead.id) : false}
        onClose={() => setModalLead(null)}
        onMarkAsUsed={(lead) => onMarkAsUsed(lead)}
      />
    </div>
  );
};
