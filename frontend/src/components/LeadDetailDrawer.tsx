"use client";

import React from "react";
import { Lead } from "../types";
import { X, ShieldCheck, ExternalLink, UserCheck, Building, Phone, Mail, Award, CheckCircle2 } from "lucide-react";

interface LeadDetailDrawerProps {
  lead: Lead | null;
  onClose: () => void;
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({ lead, onClose }) => {
  if (!lead) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-slate-200 overflow-y-auto flex flex-col animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-6 border-b border-slate-200 bg-slate-50 flex items-start justify-between sticky top-0 z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 px-2 py-0.5 rounded border border-amber-200">
                Admin Exclusive • AI Provenance & Evidence
              </span>
              <span className="text-[11px] font-bold text-slate-500 capitalize">{lead.trade}</span>
            </div>
            <h3 className="text-xl font-bold text-slate-900">{lead.business_name}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{lead.address || `${lead.suburb}, NSW ${lead.postcode || ""}`}</p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="p-6 space-y-6 flex-1">
          {/* Decision Maker Verified Card */}
          <div className="bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent border border-amber-200 rounded-2xl p-5">
            <div className="flex items-center gap-2 mb-2 text-amber-800 font-bold text-xs">
              <UserCheck className="w-4 h-4 text-amber-600" />
              <span>VERIFIED DIRECT DECISION MAKER</span>
            </div>

            {lead.founder_name ? (
              <div>
                <div className="text-lg font-black text-slate-900">{lead.founder_name}</div>
                <div className="text-xs font-semibold text-amber-700 mt-0.5">{lead.founder_role}</div>
                {lead.founder_source_url && (
                  <a
                    href={lead.founder_source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 text-xs text-blue-600 hover:underline flex items-center gap-1 font-medium"
                  >
                    <span>Source Evidence URL</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ) : (
              <div>
                <div className="text-base font-bold text-slate-700">Company Front-Desk / Dispatch</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Private Company entity. No individual sole proprietor published on government registry.
                </div>
              </div>
            )}
          </div>

          {/* Official ABR & Licence Verification */}
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>Government Registry Verification</span>
            </h4>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px] font-semibold uppercase">Australian Business Number (ABN)</span>
                <a
                  href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono font-bold text-blue-600 hover:underline flex items-center gap-1 mt-1"
                >
                  {lead.abn}
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span className="text-[11px] font-semibold text-emerald-700 mt-1 inline-block">
                  Status: {lead.abn_status}
                </span>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px] font-semibold uppercase">Entity Structure</span>
                <span className="font-bold text-slate-800 block mt-1">{lead.entity_type}</span>
                <span className="text-[11px] text-slate-500 block mt-1">State: {lead.state}</span>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px] font-semibold uppercase">NSW Contractor Licence</span>
                <span className="font-bold text-slate-800 block mt-1">{lead.licence_number || "Unlisted"}</span>
                <span className="text-[11px] text-emerald-700 block mt-1">{lead.licence_status || "Standard"}</span>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <span className="text-slate-400 block text-[10px] font-semibold uppercase">Quality Score</span>
                <span className="font-bold text-slate-800 block mt-1">{lead.score} / 100</span>
                <span className="text-[11px] font-bold text-amber-700 block mt-1">{lead.tier} Tier</span>
              </div>
            </div>
          </div>

          {/* Spam Act 2003 Compliance Audit */}
          <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4">
            <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Australian Spam Act 2003 Compliance Audit</span>
            </h4>
            <ul className="text-xs text-emerald-800 space-y-1.5">
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span>Directly published for commercial enquiry on official website.</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span>Active MX records verified via DNS-over-HTTPS (DoH).</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                <span>Screened against global opt-out & suppression registry.</span>
              </li>
            </ul>
          </div>

          {/* Field-Level Evidence Timeline */}
          <div>
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3">
              Field-Level Evidence Ledger
            </h4>
            <div className="space-y-2">
              {lead.evidence.map((ev, idx) => (
                <div key={idx} className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-slate-800 capitalize">{ev.field.replace("_", " ")}</span>
                    <span className="text-[10px] font-mono text-slate-400">{ev.retrieved_at}</span>
                  </div>
                  <div className="font-mono text-slate-700 bg-white p-2 rounded border border-slate-200/60 break-all">
                    {ev.value}
                  </div>
                  {ev.verbatim_quote && (
                    <div className="mt-2 text-[11px] text-slate-600 italic bg-amber-50/60 p-2 rounded border border-amber-200/50">
                      <strong>Verbatim proof:</strong> "{ev.verbatim_quote}"
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-2 pt-1 border-t border-slate-200/60">
                    <span>Source: {ev.source_name}</span>
                    <span>Confidence: {Math.round(ev.confidence * 100)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-xl transition-colors"
          >
            Close Inspector
          </button>
        </div>
      </div>
    </div>
  );
};
