"use client";

import React, { useState, useMemo } from "react";
import { User, Lead, UserLeadAction, LeadNote, LeadQualityTag } from "../types";
import {
  FileText,
  Search,
  MessageSquare,
  CheckCircle2,
  Clock,
  Briefcase,
  Layers,
  Sparkles,
} from "lucide-react";
import { LeadNotesModal } from "./LeadNotesModal";

interface AdminAuditViewProps {
  currentUser?: User;
  users?: User[];
  leads: Lead[];
  userActions: UserLeadAction[];
  notes: LeadNote[];
  onOpenEvidence: (lead: Lead) => void;
  onSaveNote?: (leadId: number, content: string, qualityTag: LeadQualityTag) => void;
  onDeleteNote?: (leadId: number) => void;
}

export const AdminAuditView: React.FC<AdminAuditViewProps> = ({
  currentUser,
  users = [],
  leads,
  userActions,
  notes,
  onOpenEvidence,
  onSaveNote,
  onDeleteNote,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [activeSubTab, setActiveSubTab] = useState<"quality-review" | "activity">("quality-review");
  const [noteModalLead, setNoteModalLead] = useState<Lead | null>(null);

  // Map of leads
  const leadsMap = useMemo(() => {
    const map = new Map<number, Lead>();
    leads.forEach((l) => map.set(l.id, l));
    return map;
  }, [leads]);

  // Group notes by lead ID
  const notesByLead = useMemo(() => {
    const map = new Map<number, LeadNote[]>();
    notes.forEach((n) => {
      const list = map.get(n.leadId) || [];
      list.push(n);
      map.set(n.leadId, list);
    });
    return map;
  }, [notes]);

  // Leads that have at least one note
  const reviewedLeads = useMemo(() => {
    const leadsWithNotes: { lead: Lead; notes: LeadNote[] }[] = [];
    notesByLead.forEach((notesList, leadId) => {
      const lead = leadsMap.get(leadId);
      if (lead) {
        leadsWithNotes.push({ lead, notes: notesList });
      }
    });

    if (!searchTerm.trim()) return leadsWithNotes;
    const q = searchTerm.toLowerCase();
    return leadsWithNotes.filter(
      ({ lead, notes: nList }) =>
        lead.business_name.toLowerCase().includes(q) ||
        lead.suburb.toLowerCase().includes(q) ||
        lead.trade.toLowerCase().includes(q) ||
        nList.some((n) => n.content.toLowerCase().includes(q) || n.userName.toLowerCase().includes(q))
    );
  }, [notesByLead, leadsMap, searchTerm]);

  // Current admin user for notes modal
  const adminUser = useMemo(
    () => currentUser || users.find((u) => u.role === "admin") || users[0],
    [currentUser, users]
  );

  return (
    <div className="space-y-6 text-zinc-900">
      {/* Top Banner */}
      <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
                Admin Audit & Intelligence Ledger
              </h2>
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                Admin
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              Review team outreach claims and preview qualitative feedback notes from all sales representatives.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search business, rep, or note..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex items-center gap-1.5 mt-4 pt-4 border-t border-zinc-100">
          <button
            onClick={() => setActiveSubTab("quality-review")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
              activeSubTab === "quality-review"
                ? "bg-zinc-900 text-white shadow-sm"
                : "bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200/60"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Lead Quality & Notes ({reviewedLeads.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab("activity")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
              activeSubTab === "activity"
                ? "bg-zinc-900 text-white shadow-sm"
                : "bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200/60"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Recent Outreach Claims ({userActions.length})</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: QUALITY & NOTES REVIEW */}
      {activeSubTab === "quality-review" && (
        <div className="space-y-4">
          {reviewedLeads.length === 0 ? (
            <div className="bg-white rounded-xl p-12 text-center border border-zinc-200/80 shadow-xs">
              <MessageSquare className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              <h3 className="font-semibold text-zinc-900 text-sm">No lead notes found</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                When sales representatives submit feedback on leads, notes will be organized here.
              </p>
            </div>
          ) : (
            reviewedLeads.map(({ lead, notes: leadNotes }) => (
              <div
                key={lead.id}
                className="bg-white rounded-xl border border-zinc-200/80 shadow-xs p-5 space-y-4"
              >
                {/* Header Row */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-zinc-100">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                      <span className="text-[10px] font-medium uppercase tracking-wider bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded border border-zinc-200">
                        {lead.trade}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200">
                        {lead.tier} Tier
                      </span>
                      <span className="text-xs text-zinc-400">
                        • {lead.suburb}, NSW
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                      <span className="truncate max-w-[280px]" title={lead.business_name}>
                        {lead.business_name.length > 36
                          ? `${lead.business_name.substring(0, 36)}...`
                          : lead.business_name}
                      </span>
                      {lead.abn && (
                        <span className="text-xs font-mono font-normal text-zinc-400">
                          (ABN {lead.abn})
                        </span>
                      )}
                    </h3>

                    {lead.founder_name && (
                      <div className="text-xs text-zinc-600 mt-0.5">
                        Owner: <strong className="text-zinc-900">{lead.founder_name}</strong> ({lead.founder_role})
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    <button
                      onClick={() => onOpenEvidence(lead)}
                      className="px-2.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 border border-zinc-200"
                      title="View Provenance"
                    >
                      <FileText className="w-3.5 h-3.5 text-zinc-500" />
                      <span>Audit</span>
                    </button>

                    <button
                      onClick={() => setNoteModalLead(lead)}
                      className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 shadow-sm"
                      title="Manage Notes"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Manage Notes ({leadNotes.length})</span>
                    </button>
                  </div>
                </div>

                {/* Team Feedback Cards on this Lead */}
                <div className="space-y-2">
                  <div className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                    Team Assessments ({leadNotes.length})
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {leadNotes.map((note) => (
                      <div
                        key={note.id}
                        className="bg-zinc-50/80 rounded-lg p-3 border border-zinc-200/80 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 min-w-0">
                            {note.userAvatar ? (
                              <img
                                src={note.userAvatar}
                                alt={note.userName}
                                className="w-5 h-5 rounded-full object-cover shrink-0 border border-zinc-200"
                              />
                            ) : (
                              <div className="w-5 h-5 rounded-full bg-zinc-200 text-zinc-700 font-medium text-[9px] flex items-center justify-center shrink-0">
                                {note.userName.substring(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="truncate">
                              <span className="font-semibold text-zinc-900">{note.userName}</span>
                              <span className="text-[10px] text-zinc-400 ml-1">
                                ({note.userRole})
                              </span>
                            </div>
                          </div>

                          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                            {note.qualityTag}
                          </span>
                        </div>

                        <p className="text-zinc-600 leading-relaxed whitespace-pre-wrap pl-7">
                          {note.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SUB-TAB 2: RAW ACTIVITY LOG */}
      {activeSubTab === "activity" && (
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Sales Representative</th>
                <th className="py-3 px-4">Target Business</th>
                <th className="py-3 px-4">Lead Tier</th>
                <th className="py-3 px-4">Outreach Stage</th>
                <th className="py-3 px-4">Field Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {userActions.map((act) => (
                <tr key={act.id} className="hover:bg-zinc-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-zinc-400 text-[11px]">
                    {act.timestamp.substring(0, 16).replace("T", " ")}
                  </td>
                  <td className="py-3 px-4 font-medium text-zinc-900">
                    {act.userName}
                  </td>
                  <td className="py-3 px-4 font-semibold text-zinc-900">
                    {act.businessName}
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                      {act.tier}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                      {act.outreachStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-zinc-600 max-w-xs truncate">
                    {act.notes || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Lead Notes Modal */}
      <LeadNotesModal
        lead={noteModalLead}
        currentUser={adminUser}
        notes={notes}
        isOpen={Boolean(noteModalLead)}
        onClose={() => setNoteModalLead(null)}
        onSaveNote={onSaveNote || (() => {})}
        onDeleteNote={onDeleteNote}
      />
    </div>
  );
};
