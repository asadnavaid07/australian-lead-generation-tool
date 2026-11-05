"use client";

import React from "react";
import { Lead } from "../types";
import { X, ShieldCheck, ExternalLink, UserCheck, CheckCircle2 } from "lucide-react";

interface LeadDetailDrawerProps {
  lead: Lead | null;
  onClose: () => void;
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({ lead, onClose }) => {
  if (!lead) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-black/40 backdrop-blur-sm flex justify-end"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-xl h-full shadow-2xl border-l border-zinc-200 overflow-y-auto flex flex-col text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="p-5 border-b border-zinc-100 bg-white flex items-start justify-between sticky top-0 z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-medium bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded-md border border-zinc-200">
                Admin Provenance & Audit Ledger
              </span>
              <span className="text-[11px] text-zinc-500 capitalize">{lead.trade}</span>
            </div>
            <h3 className="text-lg font-semibold text-zinc-900 tracking-tight">{lead.business_name}</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              {lead.address || `${lead.suburb}, NSW ${lead.postcode || ""}`}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 p-1.5 rounded-lg hover:bg-zinc-100 transition-colors"
            title="Close"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="p-5 space-y-5 flex-1">
          {/* Decision Maker Card */}
          <div className="bg-zinc-50 p-4 rounded-lg border border-zinc-200/80 space-y-1">
            <div className="flex items-center gap-1.5 text-zinc-500 text-[11px] font-medium">
              <UserCheck className="w-3.5 h-3.5 text-zinc-500" />
              <span>Verified Direct Decision Maker</span>
            </div>

            {lead.founder_name ? (
              <div>
                <div className="text-base font-semibold text-zinc-900">{lead.founder_name}</div>
                <div className="text-xs text-zinc-600 mt-0.5">{lead.founder_role}</div>
                {lead.founder_source_url && (
                  <a
                    href={lead.founder_source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 text-xs text-zinc-700 hover:text-zinc-950 underline underline-offset-4 flex items-center gap-1 font-medium"
                  >
                    <span>Source Evidence</span>
                    <ExternalLink className="w-3 h-3 text-zinc-400" />
                  </a>
                )}
              </div>
            ) : (
              <div>
                <div className="text-xs font-medium text-zinc-700">Company Front-Desk / Dispatch</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Private Company entity. No sole proprietor listed on public registries.
                </div>
              </div>
            )}
          </div>

          {/* Official Registry Verification */}
          <div>
            <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-zinc-500" />
              <span>Government Registry Verification</span>
            </h4>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <span className="text-zinc-400 block text-[10px] font-medium uppercase">
                  Australian Business Number (ABN)
                </span>
                <a
                  href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono font-medium text-zinc-900 hover:underline flex items-center gap-1 mt-0.5"
                >
                  {lead.abn}
                  <ExternalLink className="w-3 h-3 text-zinc-400" />
                </a>
                <span className="text-[11px] text-zinc-500 mt-0.5 inline-block">
                  Status: {lead.abn_status}
                </span>
              </div>

              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <span className="text-zinc-400 block text-[10px] font-medium uppercase">
                  Entity Structure
                </span>
                <span className="font-semibold text-zinc-900 block mt-0.5">{lead.entity_type}</span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">State: {lead.state}</span>
              </div>

              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <span className="text-zinc-400 block text-[10px] font-medium uppercase">
                  NSW Trade Licence
                </span>
                <span className="font-semibold text-zinc-900 block mt-0.5">
                  {lead.licence_number || "Unlisted"}
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  {lead.licence_status || "Standard"}
                </span>
              </div>

              <div className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70">
                <span className="text-zinc-400 block text-[10px] font-medium uppercase">
                  Quality Score
                </span>
                <span className="font-semibold text-zinc-900 block mt-0.5">
                  {lead.score} / 100
                </span>
                <span className="text-[11px] text-zinc-500 block mt-0.5">
                  {lead.tier} Tier
                </span>
              </div>
            </div>
          </div>

          {/* Spam Act Compliance */}
          <div className="bg-zinc-50 p-4 rounded-lg border border-zinc-200/80">
            <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500" />
              <span>Australian Spam Act 2003 Compliance Audit</span>
            </h4>
            <ul className="text-xs text-zinc-600 space-y-1.5">
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 shrink-0"></span>
                <span>Directly published for commercial enquiry on official website.</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 shrink-0"></span>
                <span>Active MX records verified via DNS-over-HTTPS (DoH).</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 shrink-0"></span>
                <span>Screened against global opt-out & suppression registry.</span>
              </li>
            </ul>
          </div>

          {/* Evidence Ledger */}
          <div>
            <h4 className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2">
              Field-Level Evidence Ledger
            </h4>
            <div className="space-y-2">
              {lead.evidence.map((ev, idx) => (
                <div key={idx} className="bg-zinc-50/70 p-3 rounded-lg border border-zinc-200/70 text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-zinc-900 capitalize">
                      {ev.field.replace("_", " ")}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">{ev.retrieved_at}</span>
                  </div>
                  <div className="font-mono text-zinc-700 bg-white p-2 rounded border border-zinc-200/60 break-all text-[11px]">
                    {ev.value}
                  </div>
                  {ev.verbatim_quote && (
                    <div className="mt-2 text-[11px] text-zinc-600 italic bg-zinc-100 p-2 rounded border border-zinc-200/60">
                      <strong>Verbatim proof:</strong> "{ev.verbatim_quote}"
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-zinc-400 mt-2 pt-1 border-t border-zinc-200/60">
                    <span>Source: {ev.source_name}</span>
                    {ev.source_url && (
                      <a
                        href={ev.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline truncate max-w-[200px]"
                      >
                        {ev.source_url}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-zinc-50 border-t border-zinc-100 flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-medium transition-colors"
          >
            Close Audit
          </button>
        </div>
      </div>
    </div>
  );
};
