"use client";

import React, { useEffect } from "react";
import { Lead } from "../types";
import {
  X,
  UserCheck,
  Phone,
  Mail,
  Globe,
  CheckCircle2,
  MapPin,
} from "lucide-react";

interface BusinessDetailModalProps {
  lead: Lead | null;
  isUsed: boolean;
  onClose: () => void;
  onMarkAsUsed: (lead: Lead) => void;
}

export const BusinessDetailModal: React.FC<BusinessDetailModalProps> = ({
  lead,
  isUsed,
  onClose,
  onMarkAsUsed,
}) => {
  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (!lead) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6"
      onClick={onClose}
    >
      <div
        className="relative bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-100 flex flex-col max-h-[90vh] my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header - Always visible, never cut off */}
        <div className="p-5 sm:p-6 bg-slate-50/95 backdrop-blur-md border-b border-slate-100 flex items-start justify-between shrink-0 sticky top-0 z-10">
          <div className="pr-3 min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="text-[10px] font-extrabold uppercase tracking-wider bg-slate-200 text-slate-700 px-2.5 py-0.5 rounded-lg">
                {lead.trade}
              </span>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                  lead.tier === "Premium"
                    ? "bg-amber-50 text-amber-700 border-amber-200/60"
                    : lead.tier === "Standard"
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200/60"
                    : "bg-slate-100 text-slate-600 border-slate-200/60"
                }`}
              >
                {lead.tier} Lead
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
              {lead.business_name}
            </h3>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 font-medium truncate">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{lead.address || `${lead.suburb}, NSW ${lead.postcode || ""}`}</span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-2 rounded-xl hover:bg-slate-200/60 transition-colors shrink-0 cursor-pointer"
            title="Close modal (Esc)"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body - Smooth vertical scrolling when needed */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
          {/* Decision Maker Card */}
          <div className="bg-gradient-to-br from-amber-50/90 via-amber-50/30 to-white p-4 sm:p-5 rounded-2xl border border-amber-200/70 shadow-2xs">
            <div className="text-[10px] font-extrabold text-amber-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Direct Decision Maker / Legal Owner</span>
            </div>
            {lead.founder_name ? (
              <div>
                <div className="text-base font-bold text-slate-900">{lead.founder_name}</div>
                <div className="text-xs text-amber-900/80 font-medium mt-0.5">{lead.founder_role || "Owner & Licensed Operator"}</div>
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                <div className="font-bold text-slate-900">General Front-Desk / Reception</div>
                <div className="text-[11px] text-slate-400">Direct owner unlisted on public directory</div>
              </div>
            )}
          </div>

          {/* Contact Details */}
          <div className="space-y-2.5">
            <h4 className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Contact Channels</h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={`tel:${lead.phone}`}
                className="flex items-center gap-3 p-3 rounded-2xl bg-emerald-50/60 hover:bg-emerald-50 border border-emerald-100/80 transition-all group"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs shadow-emerald-500/20 group-hover:scale-105 transition-transform">
                  <Phone className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[9px] text-emerald-700 font-bold uppercase">Phone</div>
                  <div className="text-xs font-bold text-slate-900 truncate">{lead.phone}</div>
                </div>
              </a>

              {lead.email_published ? (
                <a
                  href={`mailto:${lead.email_published}`}
                  className="flex items-center gap-3 p-3 rounded-2xl bg-indigo-50/60 hover:bg-indigo-50 border border-indigo-100/80 transition-all group"
                >
                  <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs shadow-indigo-500/20 group-hover:scale-105 transition-transform">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 truncate">
                    <div className="text-[9px] text-indigo-700 font-bold uppercase">Email</div>
                    <div className="text-xs font-bold text-slate-900 truncate">{lead.email_published}</div>
                  </div>
                </a>
              ) : (
                <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 opacity-60 border border-slate-100">
                  <div className="w-8 h-8 rounded-xl bg-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <div className="text-[9px] text-slate-400 font-bold uppercase">Email</div>
                    <div className="text-xs font-medium text-slate-500 italic">Web form only</div>
                  </div>
                </div>
              )}
            </div>

            {lead.website && (
              <a
                href={lead.website}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-xs text-indigo-600 hover:text-indigo-800 hover:underline pt-1 font-bold"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-500" />
                <span>Visit Company Website</span>
              </a>
            )}
          </div>

          {/* Business Entity Structure */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h4 className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider">Business Verification</h4>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-gradient-to-br from-indigo-50/50 via-white to-indigo-50/30 p-3 rounded-2xl border border-indigo-100/70">
                <div className="text-[9px] text-indigo-700 font-bold uppercase tracking-wider">Official ABN</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5 text-xs">{lead.abn || "Pending"}</div>
              </div>
              <div className="bg-gradient-to-br from-slate-50 via-white to-slate-50/50 p-3 rounded-2xl border border-slate-200/70">
                <div className="text-[9px] text-slate-500 font-bold uppercase tracking-wider">Entity Type</div>
                <div className="font-bold text-slate-900 capitalize mt-0.5 text-xs truncate">{lead.entity_type}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer - Always visible, never cut off */}
        <div className="p-4 sm:p-5 bg-slate-50/95 backdrop-blur-md border-t border-slate-100 flex items-center justify-between gap-3 shrink-0 sticky bottom-0 z-10">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">Status:</span>
            {isUsed ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/60">
                <CheckCircle2 className="w-3.5 h-3.5" /> Used
              </span>
            ) : (
              <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
                Not Used
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              onClick={() => {
                onClose();
                onMarkAsUsed(lead);
              }}
              disabled={isUsed}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer ${
                isUsed
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60 cursor-default"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20 active:scale-95"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isUsed ? "Claimed / Used" : "Mark as Used"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
