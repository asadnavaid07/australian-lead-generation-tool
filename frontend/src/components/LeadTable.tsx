"use client";

import React, { useState, useMemo } from "react";
import { Lead, User, UserLeadAction, LeadNote, LeadQualityTag } from "../types";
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
  MessageSquare,
  UserPlus,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";
import { LeadNotesModal } from "./LeadNotesModal";

interface LeadTableProps {
  leads: Lead[];
  currentUser: User;
  allUsers?: User[];
  userActions: UserLeadAction[];
  notes?: LeadNote[];
  onMarkAsUsed: (lead: Lead) => void;
  onOpenEvidence: (lead: Lead) => void;
  onSaveNote?: (leadId: number, content: string, qualityTag: LeadQualityTag) => void;
  onDeleteNote?: (leadId: number) => void;
  onAssignLead?: (lead: Lead, targetUserId: string) => void;
}

export const LeadTable: React.FC<LeadTableProps> = ({
  leads,
  currentUser,
  allUsers = [],
  userActions,
  notes = [],
  onMarkAsUsed,
  onOpenEvidence,
  onSaveNote,
  onDeleteNote,
  onAssignLead,
}) => {
  const [noteModalLead, setNoteModalLead] = useState<Lead | null>(null);
  const [assignModalLead, setAssignModalLead] = useState<Lead | null>(null);
  const [selectedAssignRepId, setSelectedAssignRepId] = useState<string>("");

  const isAdmin = currentUser.role === "admin";
  const isManager = currentUser.role === "manager";

  // Reps assignable by manager
  const assignableReps = useMemo(() => {
    if (!allUsers) return [];
    if (isManager) {
      return allUsers.filter(
        (u) =>
          u.role === "member" &&
          (u.managerId === currentUser.id || (currentUser.managedUserIds || []).includes(u.id))
      );
    }
    return [];
  }, [allUsers, isManager, currentUser]);

  // Filter & View States
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedTrade, setSelectedTrade] = useState("all");
  const [selectedTier, setSelectedTier] = useState("all");
  const [onlyFounders, setOnlyFounders] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [modalLead, setModalLead] = useState<Lead | null>(null);

  // Server-side paginated state
  const [serverLeads, setServerLeads] = useState<Lead[]>(leads || []);
  const [serverTotal, setServerTotal] = useState<number>(leads ? leads.length : 0);
  const [serverPages, setServerPages] = useState<number>(leads ? Math.max(1, Math.ceil(leads.length / 25)) : 1);
  const [serverTrades, setServerTrades] = useState<string[]>([]);
  const [isFetching, setIsFetching] = useState<boolean>(false);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Debounce search input by 300ms
  React.useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 300);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // Reset to page 1 whenever any filter or search changes
  React.useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, selectedTrade, selectedTier, onlyFounders, pageSize]);

  // Fetch paginated leads from /api/leads (connected to `businesses` table)
  React.useEffect(() => {
    let isMounted = true;
    setIsFetching(true);

    const params = new URLSearchParams();
    params.set("page", String(currentPage));
    params.set("pageSize", String(pageSize));
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (selectedTrade !== "all") params.set("trade", selectedTrade);
    if (selectedTier !== "all") params.set("tier", selectedTier);
    if (onlyFounders) params.set("onlyFounders", "true");

    fetch(`/api/leads?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!isMounted) return;
        if (data && Array.isArray(data.leads)) {
          setServerLeads(data.leads);
          if (data.pagination) {
            setServerTotal(data.pagination.totalCount);
            setServerPages(data.pagination.totalPages);
          }
          if (Array.isArray(data.trades) && data.trades.length > 0) {
            setServerTrades(data.trades);
          }
        }
      })
      .catch((err) => {
        console.error("[LeadTable] Failed to fetch server leads:", err);
      })
      .finally(() => {
        if (isMounted) setIsFetching(false);
      });

    return () => {
      isMounted = false;
    };
  }, [currentPage, pageSize, debouncedSearch, selectedTrade, selectedTier, onlyFounders]);

  // Map of notes per lead
  const notesByLead = useMemo(() => {
    const map = new Map<number, LeadNote[]>();
    (notes || []).forEach((n) => {
      const list = map.get(n.leadId) || [];
      list.push(n);
      map.set(n.leadId, list);
    });
    return map;
  }, [notes]);

  // Set of lead IDs marked as used by current user
  const userUsedLeadIds = useMemo(() => {
    return new Set(
      userActions.filter((a) => a.userId === currentUser.id).map((a) => a.leadId)
    );
  }, [userActions, currentUser.id]);

  // Combined trades list
  const trades = useMemo(() => {
    if (serverTrades.length > 0) return serverTrades;
    const unique = new Set<string>();
    leads.forEach((l) => {
      if (l.trade) unique.add(l.trade);
    });
    return Array.from(unique);
  }, [leads, serverTrades]);

  // Active leads to display (paginated from server)
  const paginatedLeads = serverLeads;
  const displayLeads = serverLeads;

  // Derived pagination metrics
  const totalCount = serverTotal;
  const totalPages = Math.max(1, serverPages);
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalCount);

  // Generate numbered pagination pills with ellipsis
  const getPageNumbers = () => {
    const pages: (number | "...")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (safePage <= 4) {
        pages.push(1, 2, 3, 4, 5, "...", totalPages);
      } else if (safePage >= totalPages - 3) {
        pages.push(1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, "...", safePage - 1, safePage, safePage + 1, "...", totalPages);
      }
    }
    return pages;
  };

  return (
    <div className="space-y-4 text-zinc-900">
      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-xl p-4 border border-zinc-200/80 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          {/* Keyword Search */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search business name, suburb, trade, ABN, or owner..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          {/* Tier & Flag Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedTier}
              onChange={(e) => setSelectedTier(e.target.value)}
              aria-label="Quality Tier Filter"
              className="px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              <option value="all">All Tiers</option>
              <option value="Premium">Premium Tier</option>
              <option value="Standard">Standard Tier</option>
              <option value="Low">Low Tier</option>
            </select>

            <button
              onClick={() => setOnlyFounders(!onlyFounders)}
              className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border ${
                onlyFounders
                  ? "bg-zinc-900 text-white border-zinc-900 shadow-sm"
                  : "bg-zinc-50 hover:bg-zinc-100 text-zinc-700 border-zinc-200"
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Direct Owners Only</span>
            </button>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/60">
              <button
                onClick={() => setViewMode("table")}
                className={`p-1.5 rounded-md text-xs font-medium transition-colors ${
                  viewMode === "table"
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
                title="Table View"
                aria-label="Table View"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewMode("cards")}
                className={`p-1.5 rounded-md text-xs font-medium transition-colors ${
                  viewMode === "cards"
                    ? "bg-white text-zinc-900 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
                title="Cards View"
                aria-label="Cards View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Trade Category Selector Pills */}
        <div className="pt-2 border-t border-zinc-100 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider shrink-0 mr-1">
            Trade:
          </span>
          <button
            onClick={() => setSelectedTrade("all")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
              selectedTrade === "all"
                ? "bg-zinc-900 text-white shadow-sm"
                : "bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200/60"
            }`}
          >
            All Trades ({totalCount.toLocaleString()})
          </button>
          {trades.slice(0, 30).map((trade) => {
            const isSelected = selectedTrade === trade;
            return (
              <button
                key={trade}
                onClick={() => setSelectedTrade(trade)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap capitalize transition-colors ${
                  isSelected
                    ? "bg-zinc-900 text-white shadow-sm"
                    : "bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200/60"
                }`}
              >
                {trade}
              </button>
            );
          })}
        </div>

        {/* Results Counter */}
        <div className="pt-2 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <div className="flex items-center gap-2">
            <span>
              Showing{" "}
              <strong className="text-zinc-900 font-semibold">
                {totalCount === 0 ? "0" : `${(startIndex + 1).toLocaleString()}–${endIndex.toLocaleString()}`}
              </strong>{" "}
              of <strong className="text-zinc-900 font-semibold">{totalCount.toLocaleString()}</strong> businesses
            </span>
            {isFetching && (
              <span className="inline-flex items-center gap-1 text-[11px] text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                Loading...
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[11px] text-zinc-400">
            <span>
              Page <strong className="text-zinc-700 font-medium">{safePage}</strong> of {totalPages.toLocaleString()}
            </span>
            <span>•</span>
            <span>{displayLeads.filter((l) => l.tier === "Premium").length} on this page Premium</span>
            <span>•</span>
            <span>{displayLeads.filter((l) => l.founder_name).length} with Owner</span>
          </div>
        </div>
      </div>

      {/* VIEW MODE 1: CARDS VIEW */}
      {viewMode === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayLeads.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl p-12 text-center border border-zinc-200/80 shadow-xs">
              <AlertTriangle className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              <h3 className="font-semibold text-zinc-900 text-sm">No businesses match your filters</h3>
              <p className="text-xs text-zinc-400 mt-0.5">Try resetting search keywords or trade selections.</p>
            </div>
          ) : (
            paginatedLeads.map((lead) => {
              const isUsedByCurrent = userUsedLeadIds.has(lead.id);
              return (
                <div
                  key={lead.id}
                  className="bg-white rounded-xl p-4 border border-zinc-200/80 shadow-xs flex flex-col justify-between space-y-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-wider bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded border border-zinc-200">
                        {lead.trade}
                      </span>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                        {lead.tier}
                      </span>
                    </div>

                    <h4
                      title={lead.business_name}
                      onClick={() => setModalLead(lead)}
                      className="font-semibold text-zinc-900 text-sm leading-snug truncate cursor-pointer hover:underline"
                    >
                      {lead.business_name.length > 38
                        ? `${lead.business_name.substring(0, 38)}...`
                        : lead.business_name}
                    </h4>

                    <div className="flex items-center gap-1.5 text-xs text-zinc-500 mt-1 truncate">
                      <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{lead.suburb}, NSW</span>
                      {lead.abn && (
                        <span className="font-mono text-[11px] text-zinc-400 shrink-0">
                          • ABN: {lead.abn}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Decision Maker Box */}
                  <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/70 space-y-0.5">
                    <div className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider flex items-center gap-1">
                      <UserCheck className="w-3 h-3 text-zinc-500" />
                      <span>{lead.founder_name ? "Direct Owner" : "Company Line"}</span>
                    </div>
                    <div className="font-semibold text-zinc-900 text-xs">
                      {lead.founder_name || "Company Reception"}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {lead.founder_role || "Licensed Contractor"}
                    </div>
                  </div>

                  {/* Contact Channels */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 text-zinc-800 font-medium">
                      <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span>{lead.phone}</span>
                    </div>
                    {lead.email_published ? (
                      <div className="flex items-center gap-2 text-zinc-600 truncate">
                        <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate">{lead.email_published}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-zinc-400 italic text-[11px]">
                        <Mail className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                        <span>Web contact form only</span>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-zinc-100 flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => setModalLead(lead)}
                      className="p-1.5 bg-white hover:bg-zinc-100 text-zinc-700 rounded-lg text-xs border border-zinc-200 transition-colors"
                      title="View Profile"
                      aria-label="View Profile"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>

                    {isAdmin && (
                      <button
                        onClick={() => onOpenEvidence(lead)}
                        className="px-2.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-medium border border-zinc-200 transition-colors flex items-center gap-1"
                        title="Provenance Audit"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Audit</span>
                      </button>
                    )}

                    <button
                      onClick={() => onMarkAsUsed(lead)}
                      disabled={isUsedByCurrent}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                        isUsedByCurrent
                          ? "bg-zinc-100 text-zinc-400 border border-zinc-200 cursor-not-allowed"
                          : "bg-zinc-900 hover:bg-zinc-800 text-white shadow-sm"
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isUsedByCurrent ? "Claimed" : "Claim"}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* VIEW MODE 2: TABLE VIEW */
        <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Business & Trade</th>
                  <th className="py-3 px-4">Decision Maker</th>
                  <th className="py-3 px-4">Official ABN</th>
                  <th className="py-3 px-4">Phone & Email</th>
                  <th className="py-3 px-4">Tier</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {displayLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-zinc-400">
                      <AlertTriangle className="w-6 h-6 mx-auto mb-1 text-zinc-300" />
                      <p className="font-medium text-zinc-700">No matching leads found</p>
                      <p className="text-[11px] text-zinc-400">Adjust your search terms or active filters.</p>
                    </td>
                  </tr>
                ) : (
                  paginatedLeads.map((lead) => {
                    const isUsedByCurrent = userUsedLeadIds.has(lead.id);

                    return (
                      <tr
                        key={lead.id}
                        className={`hover:bg-zinc-50/70 transition-colors ${
                          isUsedByCurrent ? "bg-zinc-50/40" : ""
                        }`}
                      >
                        {/* Business Name */}
                        <td className="py-3 px-4 max-w-[260px]">
                          <button
                            onClick={() => setModalLead(lead)}
                            title={lead.business_name}
                            className="font-semibold text-zinc-900 hover:underline text-left block truncate max-w-[240px]"
                          >
                            {lead.business_name.length > 36
                              ? `${lead.business_name.substring(0, 36)}...`
                              : lead.business_name}
                          </button>
                          <div className="text-[11px] text-zinc-500 mt-0.5 flex items-center gap-1.5 truncate max-w-[240px]">
                            <span className="capitalize shrink-0">{lead.trade}</span>
                            <span>•</span>
                            <span className="truncate">{lead.suburb}, {lead.state || "NSW"}</span>
                          </div>
                        </td>

                        {/* Decision Maker */}
                        <td className="py-3 px-4 min-w-[180px]">
                          {lead.founder_name ? (
                            <div>
                              <div className="font-semibold text-zinc-900 flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                                <span className="truncate">{lead.founder_name}</span>
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                                {lead.founder_role || "Owner & Licensed Operator"}
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="font-medium text-zinc-600 flex items-center gap-1.5">
                                <Building className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                <span>Front-Desk / Office</span>
                              </div>
                              <div className="text-[11px] text-zinc-400">General Line</div>
                            </div>
                          )}
                        </td>

                        {/* ABN */}
                        <td className="py-3 px-4 min-w-[150px]">
                          {lead.abn ? (
                            <div>
                              <a
                                href={`https://abr.business.gov.au/ABN/View?id=${lead.abn}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono font-medium text-zinc-900 hover:underline inline-flex items-center gap-1"
                                title="Official ABR record"
                              >
                                <span>{lead.abn}</span>
                                <ExternalLink className="w-3 h-3 text-zinc-400" />
                              </a>
                              <div className="text-[11px] text-zinc-400 capitalize truncate mt-0.5">
                                {lead.entity_type}
                              </div>
                            </div>
                          ) : (
                            <span className="text-zinc-400 italic">Unverified</span>
                          )}
                        </td>

                        {/* Contact */}
                        <td className="py-3 px-4 min-w-[190px]">
                          <div className="font-medium text-zinc-900 flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            <span>{lead.phone}</span>
                          </div>
                          {lead.email_published ? (
                            <div className="text-[11px] text-zinc-500 truncate flex items-center gap-1.5 mt-0.5">
                              <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              <span className="truncate">{lead.email_published}</span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-zinc-400 italic mt-0.5 block">Web form only</span>
                          )}
                        </td>

                        {/* Tier */}
                        <td className="py-3 px-4 min-w-[90px]">
                          <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                            {lead.tier}
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 shrink-0">
                            {/* Notes Button: Members only see 'Note' and whether they added one; counts are hidden */}
                            {(() => {
                              const isPrivileged = isAdmin || isManager;
                              const leadNotesList = notesByLead.get(lead.id) || [];
                              const hasMyNote = leadNotesList.some((n) => n.userId === currentUser.id);

                              return (
                                <button
                                  onClick={() => setNoteModalLead(lead)}
                                  className={`px-2 py-1 rounded-md text-xs font-medium border flex items-center gap-1 transition-colors ${
                                    hasMyNote
                                      ? "bg-zinc-900 text-white border-zinc-900 shadow-sm"
                                      : isPrivileged && leadNotesList.length > 0
                                      ? "bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200"
                                      : "bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50"
                                  }`}
                                  title={
                                    hasMyNote
                                      ? "You added a note. Click to view or update."
                                      : isPrivileged && leadNotesList.length > 0
                                      ? `${leadNotesList.length} team notes logged. Click to view.`
                                      : "Add note"
                                  }
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>
                                    {isPrivileged && leadNotesList.length > 0
                                      ? leadNotesList.length
                                      : "Note"}
                                  </span>
                                </button>
                              );
                            })()}

                            {/* Manager Only: Assign Lead */}
                            {isManager && assignableReps.length > 0 && (
                              <button
                                onClick={() => {
                                  setAssignModalLead(lead);
                                  if (assignableReps.length > 0) setSelectedAssignRepId(assignableReps[0].id);
                                }}
                                className="px-2 py-1 bg-white hover:bg-zinc-50 text-zinc-700 rounded-md text-xs font-medium flex items-center gap-1 border border-zinc-200 transition-colors"
                                title="Assign to team rep"
                              >
                                <UserPlus className="w-3 h-3 text-zinc-500" />
                                <span>Assign</span>
                              </button>
                            )}

                            {/* Profile View */}
                            <button
                              onClick={() => setModalLead(lead)}
                              className="p-1 bg-white hover:bg-zinc-100 text-zinc-700 rounded-md text-xs border border-zinc-200 transition-colors"
                              title="View Profile"
                              aria-label="View Profile"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* Audit Button */}
                            {isAdmin && (
                              <button
                                onClick={() => onOpenEvidence(lead)}
                                className="px-2 py-1 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-md text-xs font-medium border border-zinc-200 transition-colors flex items-center gap-1"
                                title="Admin Audit"
                              >
                                <FileText className="w-3 h-3" />
                                <span>Audit</span>
                              </button>
                            )}

                            {/* Claim Button */}
                            <button
                              onClick={() => onMarkAsUsed(lead)}
                              disabled={isUsedByCurrent}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors flex items-center gap-1 ${
                                isUsedByCurrent
                                  ? "bg-zinc-100 text-zinc-400 border border-zinc-200 cursor-not-allowed"
                                  : "bg-zinc-900 hover:bg-zinc-800 text-white shadow-sm"
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isUsedByCurrent ? "Used" : "Claim"}</span>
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

      {/* Pagination Controls */}
      {totalCount > 0 && (
        <div className="bg-white rounded-xl p-4 border border-zinc-200/80 shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
          {/* Left: Per page selector & summary */}
          <div className="flex items-center gap-3 text-xs text-zinc-600">
            <span className="text-zinc-500 font-medium">Per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="Rows per page"
              className="px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
              <option value={500}>500</option>
            </select>
            <span className="text-zinc-300">|</span>
            <span className="text-zinc-500">
              Showing <strong className="text-zinc-900 font-semibold">{totalCount === 0 ? "0" : `${(startIndex + 1).toLocaleString()}–${endIndex.toLocaleString()}`}</strong> of{" "}
              <strong className="text-zinc-900 font-semibold">{totalCount.toLocaleString()}</strong> businesses
            </span>
          </div>

          {/* Right: Page navigation */}
          <div className="flex items-center gap-1.5">
            {/* First Page */}
            <button
              onClick={() => setCurrentPage(1)}
              disabled={safePage === 1}
              className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
              title="First Page"
              aria-label="First Page"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            {/* Previous Page */}
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors flex items-center gap-1"
              title="Previous Page"
              aria-label="Previous Page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prev</span>
            </button>

            {/* Number buttons */}
            <div className="flex items-center gap-1">
              {getPageNumbers().map((p, idx) => {
                if (p === "...") {
                  return (
                    <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-zinc-400 select-none">
                      ...
                    </span>
                  );
                }
                const isCurrent = p === safePage;
                return (
                  <button
                    key={p}
                    onClick={() => setCurrentPage(p as number)}
                    className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-medium transition-colors ${
                      isCurrent
                        ? "bg-zinc-900 text-white shadow-xs font-semibold"
                        : "border border-zinc-200 text-zinc-700 hover:bg-zinc-100 bg-white"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>

            {/* Next Page */}
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors flex items-center gap-1"
              title="Next Page"
              aria-label="Next Page"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {/* Last Page */}
            <button
              onClick={() => setCurrentPage(totalPages)}
              disabled={safePage === totalPages}
              className="p-1.5 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
              title="Last Page"
              aria-label="Last Page"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Business Detail Modal */}
      <BusinessDetailModal
        lead={modalLead}
        isUsed={modalLead ? userUsedLeadIds.has(modalLead.id) : false}
        currentUser={currentUser}
        notes={notes}
        onOpenNotes={(l) => setNoteModalLead(l)}
        onClose={() => setModalLead(null)}
        onMarkAsUsed={(lead) => onMarkAsUsed(lead)}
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

      {/* Assign Modal */}
      {assignModalLead && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setAssignModalLead(null)}
        >
          <div
            className="bg-white w-full max-w-md rounded-xl shadow-xl border border-zinc-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-zinc-700" />
                <h3 className="font-semibold text-zinc-900 text-sm">Assign Lead to Team Member</h3>
              </div>
              <button
                onClick={() => setAssignModalLead(null)}
                className="text-zinc-400 hover:text-zinc-700 text-xs"
              >
                Cancel
              </button>
            </div>

            <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/80">
              <div className="text-xs font-semibold text-zinc-900">
                {assignModalLead.business_name}
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                {assignModalLead.trade} • {assignModalLead.suburb}, NSW • {assignModalLead.tier} Tier
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                Assignee (Sales Representative):
              </label>
              <select
                value={selectedAssignRepId}
                onChange={(e) => setSelectedAssignRepId(e.target.value)}
                className="w-full text-xs p-2.5 bg-zinc-50 border border-zinc-200 rounded-lg font-medium text-zinc-900 focus:outline-none focus:border-zinc-900"
              >
                {assignableReps.map((r) => {
                  const tierKey = assignModalLead.tier.toLowerCase() as "low" | "standard" | "premium";
                  const left = Math.max(0, r.quota[tierKey].total - r.quota[tierKey].used);
                  return (
                    <option key={r.id} value={r.id}>
                      {r.name} — {left} {assignModalLead.tier} tokens left
                    </option>
                  );
                })}
              </select>
            </div>

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Deducts 1 {assignModalLead.tier} token from the selected representative and places this lead into their active pipeline.
            </p>

            <div className="pt-2 border-t border-zinc-100 flex items-center justify-end gap-2">
              <button
                onClick={() => setAssignModalLead(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 rounded-lg border border-zinc-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (onAssignLead && assignModalLead && selectedAssignRepId) {
                    onAssignLead(assignModalLead, selectedAssignRepId);
                    setAssignModalLead(null);
                  }
                }}
                className="px-4 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg shadow-sm transition-colors"
              >
                Confirm Allocation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
