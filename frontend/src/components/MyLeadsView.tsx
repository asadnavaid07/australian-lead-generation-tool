"use client";

import React, { useState } from "react";
import { Lead, User, UserLeadAction, OutreachStatus } from "../types";
import {
  CheckCircle2,
  Phone,
  Mail,
  Download,
  UserCheck,
  Building,
  Eye,
  ChevronDown,
  ExternalLink,
  ArrowRight,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";

interface MyLeadsViewProps {
  currentUser: User;
  leads: Lead[];
  userActions: UserLeadAction[];
  onUpdateStatus: (actionId: string, newStatus: OutreachStatus) => void;
}

export const MyLeadsView: React.FC<MyLeadsViewProps> = ({
  currentUser,
  leads,
  userActions,
  onUpdateStatus,
}) => {
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<number>>(new Set());
  const [modalLead, setModalLead] = useState<Lead | null>(null);

  // Get actions belonging to current user
  const myActions = userActions.filter((a) => a.userId === currentUser.id);

  // Map lead data
  const leadsMap = new Map<number, Lead>();
  leads.forEach((l) => leadsMap.set(l.id, l));

  const filteredActions = myActions.filter((act) => {
    if (filterStatus !== "all" && act.outreachStatus !== filterStatus) return false;
    return true;
  });

  const toggleExpand = (leadId: number) => {
    setExpandedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) {
        next.delete(leadId);
      } else {
        next.add(leadId);
      }
      return next;
    });
  };

  const exportMyLeads = () => {
    const rows = filteredActions.map((act) => {
      const l = leadsMap.get(act.leadId);
      return {
        "Business Name": act.businessName,
        "Lead Tier": act.tier,
        "Decision Maker": l?.founder_name || "General Office",
        "Phone": l?.phone || "",
        "Email": l?.email_published || "",
        "Outreach Status": act.outreachStatus,
        "Call Notes": act.notes,
        "Claimed Date": act.timestamp,
      };
    });

    if (rows.length === 0) return;
    const headers = Object.keys(rows[0]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => headers.map((h) => `"${(r as any)[h] || ""}"`).join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `my_claimed_leads_${currentUser.name.split(" ")[0].toLowerCase()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Pipeline Summary */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-100 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                My Claimed Leads & Outreach Pipeline
              </h2>
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                {myActions.length} Leads Active
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              These leads have been marked as used by your account. They are hidden from your discovery directory to avoid duplicate outreach.
            </p>
          </div>

          <button
            onClick={exportMyLeads}
            disabled={myActions.length === 0}
            className="self-start sm:self-auto px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-2 border border-slate-200 shadow-2xs transition-all disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-indigo-600" />
            <span>Export Pipeline CSV</span>
          </button>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-6 pt-5 border-t border-slate-50">
          <span className="text-[11px] font-extrabold text-slate-400 mr-1 uppercase tracking-wider">
            STATUS:
          </span>
          {["all", "Contacted", "Follow-up", "Converted", "Not Interested", "New"].map((st) => {
            const count = st === "all" ? myActions.length : myActions.filter((a) => a.outreachStatus === st).length;
            const isSelected = filterStatus === st;
            return (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  isSelected
                    ? "bg-indigo-600 text-white shadow-xs shadow-indigo-500/20"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {st === "all" ? "All Statuses" : st} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Leads List - Clean, Professional & Collapsible */}
      <div className="space-y-3">
        {filteredActions.length === 0 ? (
          <div className="bg-white rounded-3xl p-16 text-center border border-slate-100 shadow-sm">
            <CheckCircle2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <h3 className="font-bold text-slate-900 text-base">No leads in this pipeline stage</h3>
            <p className="text-xs text-slate-400 mt-1">
              Go back to the Lead Directory and click the tick button on any business to add them here.
            </p>
          </div>
        ) : (
          filteredActions.map((act) => {
            const lead = leadsMap.get(act.leadId);
            const isExpanded = expandedLeadIds.has(act.leadId);

            const tierColorStyle =
              act.tier === "Premium"
                ? "border-l-4 border-l-amber-500 hover:border-amber-200"
                : act.tier === "Standard"
                ? "border-l-4 border-l-indigo-500 hover:border-indigo-200"
                : "border-l-4 border-l-cyan-500 hover:border-cyan-200";

            return (
              <div
                key={act.id}
                className={`bg-white rounded-3xl border border-slate-100 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden ${tierColorStyle}`}
              >
                {/* Header row - Clean, only business name & essential badges */}
                <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      onClick={() => toggleExpand(act.leadId)}
                      className="text-left font-black text-slate-900 text-base sm:text-lg hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      {act.businessName}
                    </button>

                    <span
                      className={`text-[10px] font-bold px-3 py-1 rounded-full border shrink-0 ${
                        act.tier === "Premium"
                          ? "bg-amber-50 text-amber-800 border-amber-200/80 shadow-2xs"
                          : act.tier === "Standard"
                          ? "bg-indigo-50 text-indigo-800 border-indigo-200/80 shadow-2xs"
                          : "bg-cyan-50 text-cyan-800 border-cyan-200/80 shadow-2xs"
                      }`}
                    >
                      {act.tier}
                    </span>

                    {lead && (
                      <span className="text-xs text-slate-400 font-medium">
                        • {lead.trade} • {lead.suburb}, NSW
                      </span>
                    )}
                  </div>

                  {/* Right side controls */}
                  <div className="flex items-center gap-3 shrink-0">
                    <select
                      value={act.outreachStatus}
                      onChange={(e) => onUpdateStatus(act.id, e.target.value as OutreachStatus)}
                      className="bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer hover:bg-slate-100 transition-colors"
                    >
                      <option value="New">Status: New</option>
                      <option value="Contacted">Status: Contacted</option>
                      <option value="Follow-up">Status: Follow-up</option>
                      <option value="Converted">Status: Converted 🎉</option>
                      <option value="Not Interested">Status: Not Interested</option>
                    </select>

                    <button
                      onClick={() => toggleExpand(act.leadId)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border cursor-pointer ${
                        isExpanded
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-500/20"
                          : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/60"
                      }`}
                      title={isExpanded ? "Collapse Details" : "View Full Details"}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isExpanded ? "Hide Details" : "View Details"}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          isExpanded ? "rotate-180 text-white" : "text-slate-400"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Smooth Animated Accordion Drawer with Decent, Tasteful Pastel Boxes */}
                {isExpanded && lead && (
                  <div className="border-t border-slate-100 bg-slate-50/60 p-6 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                      {/* Box 1: Decision Maker (Warm Amber Pastel) */}
                      <div className="bg-gradient-to-br from-amber-50/90 via-amber-50/30 to-white p-5 rounded-2xl border border-amber-200/70 shadow-2xs space-y-1.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>DECISION MAKER</span>
                        </div>
                        <div className="font-bold text-slate-900 text-sm">
                          {lead.founder_name || "General Front-Desk"}
                        </div>
                        <div className="text-amber-900/80 text-xs font-medium">
                          {lead.founder_role || "Sole Proprietor / Legal Owner"}
                        </div>
                      </div>

                      {/* Box 2: Contact Channels (Crisp Indigo Pastel) */}
                      <div className="bg-gradient-to-br from-indigo-50/90 via-indigo-50/30 to-white p-5 rounded-2xl border border-indigo-200/70 shadow-2xs space-y-2">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>DIRECT CHANNELS</span>
                        </div>
                        <div className="flex items-center gap-2 font-bold text-slate-900">
                          <span className="text-slate-700">{lead.phone}</span>
                        </div>
                        {lead.email_published ? (
                          <div className="flex items-center gap-2 font-medium text-indigo-900 truncate">
                            <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <a href={`mailto:${lead.email_published}`} className="hover:underline truncate">
                              {lead.email_published}
                            </a>
                          </div>
                        ) : (
                          <div className="text-slate-400 italic text-[11px]">Web contact form only</div>
                        )}
                      </div>

                      {/* Box 3: Official Legal & ABR Registry (Fresh Emerald Pastel) */}
                      <div className="bg-gradient-to-br from-emerald-50/90 via-emerald-50/30 to-white p-5 rounded-2xl border border-emerald-200/70 shadow-2xs space-y-1.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                          <Building className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>ATO ABR REGISTRY</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-emerald-900">ABN {lead.abn}</span>
                          <a
                            href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 underline underline-offset-2"
                          >
                            <span>ABR Lookup</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize font-medium">
                          {lead.entity_type} • Claimed on {act.timestamp.substring(0, 10)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-4 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-500">
                      <span className="italic">
                        Lead is active in your pipeline and excluded from directory searches.
                      </span>
                      <button
                        onClick={() => setModalLead(lead)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <span>Open Full Profile Modal</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Full Business Profile Modal */}
      <BusinessDetailModal
        lead={modalLead}
        isUsed={true}
        onClose={() => setModalLead(null)}
        onMarkAsUsed={() => {}}
      />
    </div>
  );
};
