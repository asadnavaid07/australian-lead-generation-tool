"use client";

import React, { useState } from "react";
import { UserLeadAction, Lead } from "../types";
import { History, Search, Filter, UserCheck, Building2, Calendar, FileText, CheckCircle2 } from "lucide-react";

interface AdminAuditViewProps {
  userActions: UserLeadAction[];
  leads: Lead[];
  onOpenEvidence: (lead: Lead) => void;
}

export const AdminAuditView: React.FC<AdminAuditViewProps> = ({
  userActions,
  leads,
  onOpenEvidence,
}) => {
  const [searchTerm, setSearchTerm] = useState("");

  const leadsMap = new Map<number, Lead>();
  leads.forEach((l) => leadsMap.set(l.id, l));

  const filtered = userActions.filter(
    (act) =>
      act.businessName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      act.userName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      act.notes.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">Global Lead Usage & Conflict Audit</h2>
              <span className="text-xs bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded">
                Admin Exclusive
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological ledger of every lead marked as used across the company. Monitor sales activity, customer touchpoints, and prevent team collision.
            </p>
          </div>

          <div className="relative max-w-xs w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search user, lead, or note..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th className="py-3.5 px-4">Timestamp</th>
              <th className="py-3.5 px-4">Sales Representative</th>
              <th className="py-3.5 px-4">Business & Tier</th>
              <th className="py-3.5 px-4">Outreach Status</th>
              <th className="py-3.5 px-4">Call Notes / Summary</th>
              <th className="py-3.5 px-4 text-right">Evidence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((act) => {
              const lead = leadsMap.get(act.leadId);
              return (
                <tr key={act.id} className="hover:bg-slate-50/70 transition-colors">
                  {/* Timestamp */}
                  <td className="py-3.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {act.timestamp}
                  </td>

                  {/* User */}
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                      <span>{act.userName}</span>
                    </div>
                  </td>

                  {/* Business & Tier */}
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900 text-xs">{act.businessName}</div>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded mt-0.5 inline-block ${
                        act.tier === "Premium"
                          ? "bg-amber-100 text-amber-800"
                          : act.tier === "Standard"
                          ? "bg-blue-100 text-blue-800"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {act.tier} Lead
                    </span>
                  </td>

                  {/* Status */}
                  <td className="py-3.5 px-4">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                      {act.outreachStatus}
                    </span>
                  </td>

                  {/* Notes */}
                  <td className="py-3.5 px-4 max-w-sm">
                    <p className="text-xs text-slate-600 line-clamp-2">{act.notes || "No notes logged."}</p>
                  </td>

                  {/* Audit button */}
                  <td className="py-3.5 px-4 text-right">
                    {lead && (
                      <button
                        onClick={() => onOpenEvidence(lead)}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1"
                        title="View Evidence Ledger"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Audit</span>
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
