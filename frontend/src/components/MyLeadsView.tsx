"use client";

import React, { useState } from "react";
import { Lead, User, UserLeadAction, OutreachStatus, LeadNote, LeadQualityTag } from "../types";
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
  MessageSquare,
  MapPin,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";
import { FacebookScraperBadge } from "./FacebookScraperBadge";
import { LeadNotesModal } from "./LeadNotesModal";

interface MyLeadsViewProps {
  currentUser: User;
  leads: Lead[];
  userActions: UserLeadAction[];
  notes?: LeadNote[];
  onUpdateStatus: (actionId: string, newStatus: OutreachStatus) => void;
  onSaveNote?: (leadId: number, content: string, qualityTag: LeadQualityTag) => void;
  onDeleteNote?: (leadId: number) => void;
}

export const MyLeadsView: React.FC<MyLeadsViewProps> = ({
  currentUser,
  leads,
  userActions,
  notes = [],
  onUpdateStatus,
  onSaveNote,
  onDeleteNote,
}) => {
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<number>>(new Set());
  const [modalLead, setModalLead] = useState<Lead | null>(null);
  const [noteModalLead, setNoteModalLead] = useState<Lead | null>(null);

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
        Trade: l?.trade || "",
        Suburb: l?.suburb || "",
        State: l?.state || "",
        Phone: l?.phone || "",
        Email: l?.email_published || "",
        Website: l?.website || "",
        ABN: l?.abn || "",
        "Decision Maker": l?.founder_name || "General Office",
        "Outreach Status": act.outreachStatus,
        "Call Notes": act.notes,
        "Claimed Date": act.timestamp,
      };
    });

    if (rows.length === 0) return;
    const headers = Object.keys(rows[0]);
    const escape = (val: any) => `"${String(val || "").replace(/"/g, '""')}"`;

    const lines = [
      headers.map(escape).join(","),
      ...rows.map((r) => headers.map((h) => escape((r as any)[h])).join(",")),
    ];

    const csvContent = "\uFEFF" + lines.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `my_claimed_leads_${currentUser.name.split(" ")[0].toLowerCase()}_${new Date().toISOString().substring(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 text-zinc-900">
      {/* Top Banner & Pipeline Summary */}
      <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
                My Claimed Leads & Pipeline
              </h2>
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                {myActions.length} Leads
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              Active outreach targets claimed by your account. Excluded from directory discovery to avoid duplicate contacts.
            </p>
          </div>

          <button
            onClick={exportMyLeads}
            disabled={myActions.length === 0}
            className="self-start sm:self-auto px-3.5 py-1.5 bg-white hover:bg-zinc-50 text-zinc-700 rounded-lg text-xs font-medium flex items-center gap-2 border border-zinc-200 transition-colors disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-zinc-500" />
            <span>Export CSV</span>
          </button>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 mt-4 pt-4 border-t border-zinc-100">
          <span className="text-[11px] font-medium text-zinc-400 mr-1 uppercase tracking-wider">
            Status:
          </span>
          {["all", "Contacted", "Follow-up", "Converted", "Not Interested", "New"].map((st) => {
            const count =
              st === "all"
                ? myActions.length
                : myActions.filter((a) => a.outreachStatus === st).length;
            const isSelected = filterStatus === st;
            return (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                  isSelected
                    ? "bg-zinc-900 text-white shadow-sm"
                    : "bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200/60"
                }`}
              >
                {st === "all" ? "All Statuses" : st} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Leads List */}
      <div className="space-y-3">
        {filteredActions.length === 0 ? (
          <div className="bg-white rounded-xl p-12 text-center border border-zinc-200/80 shadow-xs">
            <CheckCircle2 className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
            <h3 className="font-semibold text-zinc-900 text-sm">No leads in this pipeline stage</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Claim leads from the directory to start tracking them here.
            </p>
          </div>
        ) : (
          filteredActions.map((act) => {
            const lead = leadsMap.get(act.leadId);
            const isExpanded = expandedLeadIds.has(act.leadId);

            return (
              <div
                key={act.id}
                className="bg-white rounded-xl border border-zinc-200/80 shadow-xs transition-colors overflow-hidden"
              >
                {/* Header Row */}
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                    <button
                      onClick={() => toggleExpand(act.leadId)}
                      title={act.businessName}
                      className="text-left font-semibold text-zinc-900 text-sm hover:underline cursor-pointer truncate max-w-[280px]"
                    >
                      {act.businessName.length > 36
                        ? `${act.businessName.substring(0, 36)}...`
                        : act.businessName}
                    </button>

                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                      {act.tier} Tier
                    </span>

                    {lead && (
                      <span className="text-xs text-zinc-500 flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 text-zinc-400 shrink-0" />
                        <span>{lead.suburb}, NSW</span>
                        <span>•</span>
                        <span className="capitalize">{lead.trade}</span>
                      </span>
                    )}
                  </div>

                  {/* Right Controls */}
                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                    <select
                      value={act.outreachStatus}
                      onChange={(e) => onUpdateStatus(act.id, e.target.value as OutreachStatus)}
                      aria-label="Outreach Status"
                      className="bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
                    >
                      <option value="New">Status: New</option>
                      <option value="Contacted">Status: Contacted</option>
                      <option value="Follow-up">Status: Follow-up</option>
                      <option value="Converted">Status: Converted</option>
                      <option value="Not Interested">Status: Not Interested</option>
                    </select>

                    <button
                      onClick={() => toggleExpand(act.leadId)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border cursor-pointer ${
                        isExpanded
                          ? "bg-zinc-900 text-white border-zinc-900 shadow-sm"
                          : "bg-white hover:bg-zinc-50 text-zinc-700 border-zinc-200"
                      }`}
                      title={isExpanded ? "Collapse Details" : "View Details"}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isExpanded ? "Hide" : "Details"}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Expanded Details Drawer */}
                {isExpanded && lead && (
                  <div className="border-t border-zinc-100 bg-zinc-50/60 p-5 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      {/* Box 1: Decision Maker */}
                      <div className="bg-white p-3.5 rounded-lg border border-zinc-200/80 space-y-1">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <span>Decision Maker</span>
                        </div>
                        <div className="font-semibold text-zinc-900">
                          {lead.founder_name || "General Front-Desk"}
                        </div>
                        <div className="text-zinc-600 text-xs">
                          {lead.founder_role || "Sole Proprietor / Legal Owner"}
                        </div>
                      </div>

                      {/* Box 2: Contact Channels */}
                      <div className="bg-white p-3.5 rounded-lg border border-zinc-200/80 space-y-1">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <span>Direct Contact</span>
                        </div>
                        <div className="font-semibold text-zinc-900">{lead.phone}</div>
                        {lead.email_published ? (
                          <div className="text-zinc-600 truncate">
                            <a
                              href={`mailto:${lead.email_published}`}
                              className="hover:underline truncate"
                            >
                              {lead.email_published}
                            </a>
                          </div>
                        ) : (
                          <div className="text-zinc-400 italic text-[11px]">Web contact form only</div>
                        )}
                        <FacebookScraperBadge lead={lead} />
                      </div>

                      {/* Box 3: Verification */}
                      <div className="bg-white p-3.5 rounded-lg border border-zinc-200/80 space-y-1">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                          <Building className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <span>ABR Registry</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-medium text-zinc-900">
                            ABN {lead.abn || "Pending"}
                          </span>
                          {lead.abn && (
                            <a
                              href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-medium text-zinc-700 hover:text-zinc-950 flex items-center gap-1 underline underline-offset-2"
                            >
                              <span>ABR</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-500 capitalize">
                          {lead.entity_type} • Claimed {act.timestamp.substring(0, 10)}
                        </div>
                      </div>
                    </div>

                    {/* Footer Row */}
                    <div className="pt-3 border-t border-zinc-200/60 flex items-center justify-between text-xs text-zinc-500">
                      <span className="text-[11px]">
                        Active target • Excluded from general directory searches.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setNoteModalLead(lead)}
                          className="text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-white hover:bg-zinc-100 border border-zinc-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-zinc-500" />
                          <span>
                            {(notes || []).some(
                              (n) => n.leadId === lead.id && n.userId === currentUser.id
                            )
                              ? "Edit Note"
                              : "Add Note"}
                          </span>
                        </button>

                        <button
                          onClick={() => setModalLead(lead)}
                          className="text-xs font-medium text-zinc-900 hover:underline flex items-center gap-1 transition-colors cursor-pointer ml-1"
                        >
                          <span>Full Profile</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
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
        currentUser={currentUser}
        notes={notes}
        onOpenNotes={(l) => setNoteModalLead(l)}
        onClose={() => setModalLead(null)}
        onMarkAsUsed={() => {}}
      />

      {/* Lead Notes Modal */}
      <LeadNotesModal
        lead={noteModalLead}
        currentUser={currentUser}
        notes={notes}
        isOpen={Boolean(noteModalLead)}
        onClose={() => setNoteModalLead(null)}
        onSaveNote={onSaveNote || (() => {})}
        onDeleteNote={onDeleteNote}
      />
    </div>
  );
};
