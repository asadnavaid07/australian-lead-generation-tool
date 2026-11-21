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
  Eye,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { LeadNotesModal } from "./LeadNotesModal";
import { BusinessDetailModal } from "./BusinessDetailModal";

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
  const [activeSubTab, setActiveSubTab] = useState<"quality-review" | "activity">("activity");
  const [noteModalLead, setNoteModalLead] = useState<Lead | null>(null);

  // Lead Detail Modal State
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [loadingLeadId, setLoadingLeadId] = useState<number | null>(null);

  // Map of leads
  const leadsMap = useMemo(() => {
    const map = new Map<number, Lead>();
    leads.forEach((l) => map.set(l.id, l));
    return map;
  }, [leads]);

  // Open Lead Detail Handler
  const handleOpenLeadDetail = async (leadId: number) => {
    const existing = leadsMap.get(leadId);
    if (existing) {
      setSelectedLead(existing);
      return;
    }

    setLoadingLeadId(leadId);
    try {
      const res = await fetch(`/api/leads?id=${leadId}`);
      const data = await res.json();
      if (data && data.lead) {
        setSelectedLead(data.lead);
      } else if (data && Array.isArray(data.leads) && data.leads.length > 0) {
        setSelectedLead(data.leads[0]);
      }
    } catch (err) {
      console.error("Failed to load lead details:", err);
    } finally {
      setLoadingLeadId(null);
    }
  };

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

  // Filtered raw activity
  const filteredActions = useMemo(() => {
    if (!searchTerm.trim()) return userActions;
    const q = searchTerm.toLowerCase();
    return userActions.filter(
      (a) =>
        a.businessName.toLowerCase().includes(q) ||
        a.userName.toLowerCase().includes(q) ||
        a.notes.toLowerCase().includes(q)
    );
  }, [userActions, searchTerm]);

  const adminUser: User = currentUser || {
    id: "admin",
    name: "Alex",
    email: "alex@company.com.au",
    role: "admin",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150",
    status: "active",
    quota: {
      low: { used: 0, total: 100 },
      standard: { used: 0, total: 50 },
      premium: { used: 0, total: 25 },
    },
    joinedAt: "2026-01-01",
    lastActive: "Just now",
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-xl p-6 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-zinc-900 tracking-tight">
                Admin Audit &amp; Intelligence Ledger
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-100 text-zinc-800 border border-zinc-200">
                Admin
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              Review team outreach claims and click any lead to inspect full commercial details, contacts, and verification provenance.
            </p>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search business, rep, or notes..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>

        {/* Sub Navigation */}
        <div className="flex items-center gap-2 mt-6 pt-4 border-t border-zinc-100">
          <button
            onClick={() => setActiveSubTab("activity")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              activeSubTab === "activity"
                ? "bg-zinc-900 text-white shadow-xs"
                : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Recent Outreach Claims ({userActions.length})</span>
          </button>

          <button
            onClick={() => setActiveSubTab("quality-review")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              activeSubTab === "quality-review"
                ? "bg-zinc-900 text-white shadow-xs"
                : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Lead Quality &amp; Notes ({reviewedLeads.length})</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: QUALITY REVIEW */}
      {activeSubTab === "quality-review" && (
        <div className="space-y-3">
          {reviewedLeads.length === 0 ? (
            <div className="bg-white rounded-xl border border-zinc-200 p-12 text-center text-zinc-500 text-xs">
              <MessageSquare className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              <p className="font-semibold text-zinc-700">No Lead Assessments Found</p>
              <p className="text-zinc-400 mt-1">
                When sales representatives submit call notes or observations, they will appear here.
              </p>
            </div>
          ) : (
            reviewedLeads.map(({ lead, notes: leadNotes }) => (
              <div
                key={lead.id}
                className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs space-y-4 hover:border-zinc-300 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-zinc-900 text-base">{lead.business_name}</h3>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200">
                        {lead.tier}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      {lead.trade} • {lead.suburb}, {lead.state} • ABN: {lead.abn || "Unmasked"}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      onClick={() => handleOpenLeadDetail(lead.id)}
                      className="px-3 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-medium border border-zinc-200 transition-colors flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-zinc-600" />
                      <span>View Details</span>
                    </button>

                    <button
                      onClick={() => onOpenEvidence(lead)}
                      className="px-3 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-medium border border-zinc-200 transition-colors flex items-center gap-1.5"
                      title="Inspect Verification Audit"
                    >
                      <FileText className="w-3.5 h-3.5 text-zinc-600" />
                      <span>Audit Verification</span>
                    </button>

                    <button
                      onClick={() => setNoteModalLead(lead)}
                      className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 shadow-xs"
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

      {/* SUB-TAB 2: RAW ACTIVITY LOG / CLAIMS LEDGER */}
      {activeSubTab === "activity" && (
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
          {filteredActions.length === 0 ? (
            <div className="p-12 text-center text-zinc-400 text-xs">
              No outreach claims logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Sales Representative</th>
                    <th className="py-3 px-4">Target Business</th>
                    <th className="py-3 px-4">Lead Tier</th>
                    <th className="py-3 px-4">Outreach Stage</th>
                    <th className="py-3 px-4">Field Notes</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filteredActions.map((act) => (
                    <tr key={act.id} className="hover:bg-zinc-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-zinc-400 text-[11px]">
                        {act.timestamp.substring(0, 16).replace("T", " ")}
                      </td>
                      <td className="py-3 px-4 font-medium text-zinc-900">
                        {act.userName}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          onClick={() => handleOpenLeadDetail(act.leadId)}
                          className="font-semibold text-zinc-900 hover:text-purple-600 hover:underline text-left inline-flex items-center gap-1.5 transition-colors cursor-pointer group"
                          title="Click to view full lead details"
                        >
                          <span>{act.businessName}</span>
                          <ExternalLink className="w-3 h-3 text-zinc-400 opacity-60 group-hover:opacity-100 group-hover:text-purple-600" />
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            String(act.tier).toLowerCase().includes("premium")
                              ? "bg-purple-100 text-purple-800 border-purple-200"
                              : "bg-zinc-100 text-zinc-700 border-zinc-200"
                          }`}
                        >
                          {act.tier}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {act.outreachStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-zinc-600 max-w-xs truncate">
                        {act.notes || "—"}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => handleOpenLeadDetail(act.leadId)}
                          disabled={loadingLeadId === act.leadId}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-white shadow-2xs transition-colors disabled:opacity-50"
                        >
                          {loadingLeadId === act.leadId ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          <span>View Details</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Business Detail Modal */}
      <BusinessDetailModal
        lead={selectedLead}
        isUsed={true}
        currentUser={adminUser}
        notes={notes}
        onOpenNotes={(lead) => setNoteModalLead(lead)}
        onClose={() => setSelectedLead(null)}
        onMarkAsUsed={() => {}}
      />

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
