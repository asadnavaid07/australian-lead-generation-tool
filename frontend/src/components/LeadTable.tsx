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
  Briefcase,
  Shield,
  Download,
  Loader2,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";
import { FacebookScraperBadge } from "./FacebookScraperBadge";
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
  const [selectedPhoneType, setSelectedPhoneType] = useState("all");
  const [selectedSource, setSelectedSource] = useState("all");
  const [onlyFounders, setOnlyFounders] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [modalLead, setModalLead] = useState<Lead | null>(null);

  // Server-side paginated state
  const [serverLeads, setServerLeads] = useState<Lead[]>(leads || []);
  const [serverTotal, setServerTotal] = useState<number>(leads ? leads.length : 0);
  const [serverPages, setServerPages] = useState<number>(leads ? Math.max(1, Math.ceil(leads.length / 25)) : 1);
  const [serverTrades, setServerTrades] = useState<string[]>([]);
  const [isFetching, setIsFetching] = useState<boolean>(false);

  // Manager Assignment State (Admin -> Managers)
  const [selectedAssignedFilter, setSelectedAssignedFilter] = useState("all");
  const [availableManagers, setAvailableManagers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [assignManagerModalLead, setAssignManagerModalLead] = useState<Lead | null>(null);
  const [isBulkAssignModalOpen, setIsBulkAssignModalOpen] = useState<boolean>(false);
  const [selectedManagerId, setSelectedManagerId] = useState<string>("");
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<number>>(new Set());
  const [isAssigning, setIsAssigning] = useState<boolean>(false);

  // Member Delegation State (Manager -> Members)
  const [availableMembers, setAvailableMembers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [selectedMemberFilter, setSelectedMemberFilter] = useState("all");
  const [assignMemberModalLead, setAssignMemberModalLead] = useState<Lead | null>(null);
  const [isBulkAssignMemberModalOpen, setIsBulkAssignMemberModalOpen] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");

  // Consolidated managers list for assignment dropdowns
  const allManagers = useMemo(() => {
    const list: { id: string; name: string; email: string }[] = [];
    const seen = new Set<string>();

    (allUsers || []).filter((u) => u.role === "manager").forEach((u) => {
      seen.add(u.id);
      list.push({ id: u.id, name: u.name, email: u.email });
    });

    availableManagers.forEach((m) => {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        list.push(m);
      }
    });

    return list;
  }, [allUsers, availableManagers]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Export All Leads Available at Portal to CSV (Role-Enforced)
  const handleExportCSV = async () => {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (selectedTrade !== "all") params.set("trade", selectedTrade);
      if (selectedTier !== "all") params.set("tier", selectedTier);
      if (selectedPhoneType !== "all") params.set("phoneType", selectedPhoneType);
      if (selectedSource !== "all") params.set("source", selectedSource);
      if (onlyFounders) params.set("onlyFounders", "true");
      if (isAdmin && selectedAssignedFilter !== "all") params.set("assigned", selectedAssignedFilter);
      if (isManager && selectedMemberFilter !== "all") params.set("memberAssigned", selectedMemberFilter);
      if (currentUser?.id) params.set("userId", currentUser.id);

      const res = await fetch(`/api/leads/export?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`Export failed with HTTP ${res.status}`);
      }

      const disposition = res.headers.get("Content-Disposition");
      let filename = `AusLeads_${currentUser.role}_leads.csv`;
      if (disposition && disposition.includes("filename=")) {
        const match = disposition.match(/filename="?([^";]+)"?/);
        if (match && match[1]) filename = match[1].trim();
      }

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      window.URL.revokeObjectURL(downloadUrl);
      document.body.removeChild(link);
    } catch (err) {
      console.error("Export leads error:", err);
      alert("Failed to export leads. Please check your connection and try again.");
    } finally {
      setIsExporting(false);
    }
  };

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
    setSelectedLeadIds(new Set());
  }, [debouncedSearch, selectedTrade, selectedTier, selectedPhoneType, selectedSource, selectedMemberFilter, onlyFounders, pageSize, selectedAssignedFilter]);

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
    if (selectedPhoneType !== "all") params.set("phoneType", selectedPhoneType);
    if (selectedSource !== "all") params.set("source", selectedSource);
    if (onlyFounders) params.set("onlyFounders", "true");

    // STRICT ROLE ISOLATION:
    if (isManager) {
      params.set("managerId", currentUser.id);
      if (selectedMemberFilter !== "all") {
        params.set("memberAssigned", selectedMemberFilter);
      }
    } else if (isAdmin && selectedAssignedFilter !== "all") {
      params.set("assigned", selectedAssignedFilter);
    } else if (!isAdmin && !isManager) {
      params.set("memberId", currentUser.id);
    }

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
          if (Array.isArray(data.managers) && data.managers.length > 0) {
            setAvailableManagers(data.managers);
          }
          if (Array.isArray(data.members)) {
            setAvailableMembers(data.members);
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
  }, [currentPage, pageSize, debouncedSearch, selectedTrade, selectedTier, selectedPhoneType, selectedSource, selectedMemberFilter, onlyFounders, selectedAssignedFilter, isManager, isAdmin, currentUser.id]);

  // Manager Assign to Member Handler (Single or Bulk)
  const handleAssignToMember = async (memberIdToAssign: string | null) => {
    const targetLeadIds = assignMemberModalLead
      ? [assignMemberModalLead.id]
      : Array.from(selectedLeadIds);

    if (targetLeadIds.length === 0) return;

    setIsAssigning(true);
    try {
      const res = await fetch("/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: targetLeadIds,
          memberId: memberIdToAssign,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        alert(data.error || "Failed to delegate leads to team member");
        return;
      }

      const assignedMember = availableMembers.find((m) => m.id === memberIdToAssign);
      const memberName = assignedMember ? assignedMember.name : null;

      // Update in local state for instantaneous feedback
      setServerLeads((prev) =>
        prev.map((l) => {
          if (targetLeadIds.includes(l.id)) {
            return {
              ...l,
              assigned_member_id: memberIdToAssign,
              assigned_member_name: memberName,
              assigned_member_at: memberIdToAssign ? new Date().toISOString() : null,
            };
          }
          return l;
        })
      );

      setAssignMemberModalLead(null);
      setIsBulkAssignMemberModalOpen(false);
      setSelectedLeadIds(new Set());
    } catch (e) {
      console.error("Member assignment error:", e);
      alert("Failed to delegate leads. Please check your network connection.");
    } finally {
      setIsAssigning(false);
    }
  };

  // Admin Assign to Manager Handler (Single or Bulk)
  const handleAssignToManager = async (managerIdToAssign: string | null) => {
    const targetLeadIds = assignManagerModalLead
      ? [assignManagerModalLead.id]
      : Array.from(selectedLeadIds);

    if (targetLeadIds.length === 0) return;

    setIsAssigning(true);
    try {
      const res = await fetch("/api/leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadIds: targetLeadIds,
          managerId: managerIdToAssign,
          assignedBy: currentUser.id,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        alert(data.error || "Failed to update lead assignment");
        return;
      }

      const assignedMgr = allManagers.find((m) => m.id === managerIdToAssign);
      const managerName = assignedMgr ? assignedMgr.name : null;

      // Update in local state for instantaneous feedback
      setServerLeads((prev) =>
        prev.map((l) => {
          if (targetLeadIds.includes(l.id)) {
            return {
              ...l,
              assigned_manager_id: managerIdToAssign,
              assigned_manager_name: managerName,
              assigned_at: managerIdToAssign ? new Date().toISOString() : null,
              assigned_by: currentUser.id,
            };
          }
          return l;
        })
      );

      setAssignManagerModalLead(null);
      setIsBulkAssignModalOpen(false);
      setSelectedLeadIds(new Set());
    } catch (e) {
      console.error("Assignment error:", e);
      alert("Failed to assign leads. Please check your network connection.");
    } finally {
      setIsAssigning(false);
    }
  };

  const toggleSelectRow = (leadId: number) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedLeadIds.size === paginatedLeads.length && paginatedLeads.length > 0) {
      setSelectedLeadIds(new Set());
    } else {
      setSelectedLeadIds(new Set(paginatedLeads.map((l) => l.id)));
    }
  };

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
      {/* Manager Dedicated Workspace Banner */}
      {isManager && (
        <div className="bg-gradient-to-r from-purple-50 via-white to-purple-50/40 p-4 rounded-xl border border-purple-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-purple-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <Briefcase className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {currentUser.name}’s Assigned Leads
                </h2>
                <span className="text-[10px] font-semibold text-purple-700 bg-purple-100/70 px-2 py-0.5 rounded-full">
                  Manager Account
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Displaying only leads assigned specifically to your management by workspace administration.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleExportCSV}
              disabled={isExporting || totalCount === 0}
              className="px-3.5 py-1.5 bg-white hover:bg-purple-50 text-purple-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 border border-purple-200 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              title="Export all leads assigned to you in CSV format"
            >
              {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600" /> : <Download className="w-3.5 h-3.5 text-purple-600" />}
              <span>Export CSV</span>
            </button>
            <span className="text-xs font-semibold text-purple-900 bg-white px-3 py-1.5 rounded-lg border border-purple-200 shadow-xs">
              {totalCount.toLocaleString()} Leads Assigned
            </span>
          </div>
        </div>
      )}

      {/* Member Dedicated Workspace Banner */}
      {currentUser.role === "member" && (
        <div className="bg-gradient-to-r from-emerald-50 via-white to-emerald-50/40 p-4 rounded-xl border border-emerald-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <Briefcase className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {currentUser.name}’s Assigned Pipeline
                </h2>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded-full">
                  Team Member
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Displaying only leads allocated to you by your overseeing manager for outreach and contact.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleExportCSV}
              disabled={isExporting || totalCount === 0}
              className="px-3.5 py-1.5 bg-white hover:bg-emerald-50 text-emerald-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 border border-emerald-200 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              title="Export all leads allocated to you in CSV format"
            >
              {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" /> : <Download className="w-3.5 h-3.5 text-emerald-600" />}
              <span>Export CSV</span>
            </button>
            <span className="text-xs font-semibold text-emerald-900 bg-white px-3 py-1.5 rounded-lg border border-emerald-200 shadow-xs">
              {totalCount.toLocaleString()} Leads Assigned
            </span>
          </div>
        </div>
      )}

      {/* Admin: Bulk Selection Action Ribbon */}
      {isAdmin && selectedLeadIds.size > 0 && (
        <div className="bg-zinc-900 text-white px-4 py-3 rounded-xl shadow-md flex items-center justify-between animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5 text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold text-white">{selectedLeadIds.size}</span>
            <span className="text-zinc-300">businesses selected on this page</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (allManagers.length > 0) setSelectedManagerId(allManagers[0].id);
                setIsBulkAssignModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Assign to Manager</span>
            </button>
            <button
              onClick={() => handleAssignToManager(null)}
              disabled={isAssigning}
              className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors"
            >
              Unassign
            </button>
            <button
              onClick={() => setSelectedLeadIds(new Set())}
              className="px-2.5 py-1.5 text-zinc-400 hover:text-white text-xs transition-colors"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Manager: Bulk Selection Action Ribbon (Delegate to Member) */}
      {isManager && selectedLeadIds.size > 0 && (
        <div className="bg-zinc-900 text-white px-4 py-3 rounded-xl shadow-md flex items-center justify-between animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5 text-xs">
            <CheckCircle2 className="w-4 h-4 text-purple-400 shrink-0" />
            <span className="font-semibold text-white">{selectedLeadIds.size}</span>
            <span className="text-zinc-300">leads selected on this page</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (availableMembers.length > 0) setSelectedMemberId(availableMembers[0].id);
                setIsBulkAssignMemberModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Delegate to Team Member</span>
            </button>
            <button
              onClick={() => handleAssignToMember(null)}
              disabled={isAssigning}
              className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs font-medium transition-colors"
            >
              Unassign
            </button>
            <button
              onClick={() => setSelectedLeadIds(new Set())}
              className="px-2.5 py-1.5 text-zinc-400 hover:text-white text-xs transition-colors"
            >
              Clear
            </button>
          </div>
        </div>
      )}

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
            {/* Admin Only: Manager Assignment Filter */}
            {isAdmin && (
              <select
                value={selectedAssignedFilter}
                onChange={(e) => setSelectedAssignedFilter(e.target.value)}
                aria-label="Manager Assignment Filter"
                className="px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
              >
                <option value="all">All Assignments</option>
                <option value="unassigned">Unassigned Only</option>
                <option value="assigned">Assigned to Any Manager</option>
                {allManagers.map((m) => (
                  <option key={m.id} value={m.id}>
                    Assigned: {m.name}
                  </option>
                ))}
              </select>
            )}

            {/* Manager Only: Member Delegation Filter */}
            {isManager && (
              <select
                value={selectedMemberFilter}
                onChange={(e) => {
                  setSelectedMemberFilter(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Member Delegation Filter"
                className="px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-purple-600 cursor-pointer"
              >
                <option value="all">All My Leads</option>
                <option value="unassigned">Unassigned to Team</option>
                <option value="assigned">Delegated to Any Member</option>
                {availableMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    Assigned: {m.name}
                  </option>
                ))}
              </select>
            )}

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

            {/* Phone Number Filter */}
            <select
              value={selectedPhoneType}
              onChange={(e) => {
                setSelectedPhoneType(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Phone Type Filter"
              className="px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              <option value="all">All Phone Types</option>
              <option value="mobile">AU Mobile (04... / +61 4...)</option>
              <option value="landline">Landline / Other</option>
              <option value="no_phone">No Phone</option>
            </select>

            {/* Lead Source Filter */}
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              aria-label="Lead Source Filter"
              className="px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-900 cursor-pointer"
            >
              <option value="all">All Sources</option>
              <option value="facebook_scraper">Facebook Scraper</option>
            </select>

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

            {/* Universal Export CSV Button (Admin, Manager, Member) */}
            <button
              onClick={handleExportCSV}
              disabled={isExporting || totalCount === 0}
              className="px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer shrink-0"
              title={`Download all ${totalCount.toLocaleString()} leads available at your portal in CSV format`}
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />
              ) : (
                <Download className="w-3.5 h-3.5 text-zinc-300" />
              )}
              <span>Export CSV ({totalCount.toLocaleString()})</span>
            </button>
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
            <div className="col-span-full bg-white rounded-xl p-16 text-center border border-dashed border-zinc-300 shadow-xs">
              {isManager ? (
                <div className="max-w-md mx-auto space-y-2">
                  <div className="w-12 h-12 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mx-auto mb-3">
                    <Briefcase className="w-6 h-6" />
                  </div>
                  <h3 className="font-semibold text-zinc-900 text-sm">No Leads Assigned Yet</h3>
                  <p className="text-xs text-zinc-500 max-w-sm mx-auto mt-1 leading-relaxed">
                    Your workspace administrator has not assigned any leads to your manager account yet. 
                    Once leads are allocated to you, they will appear here with full verified contacts and owner intelligence.
                  </p>
                </div>
              ) : (
                <div>
                  <AlertTriangle className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
                  <h3 className="font-semibold text-zinc-900 text-sm">No businesses match your filters</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">Try resetting search keywords or trade selections.</p>
                </div>
              )}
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
                      <div className="flex items-center gap-1.5">
                        {isAdmin && (
                          <input
                            type="checkbox"
                            checked={selectedLeadIds.has(lead.id)}
                            onChange={() => toggleSelectRow(lead.id)}
                            className="rounded border-zinc-300 text-purple-600 focus:ring-purple-500 cursor-pointer mr-1"
                          />
                        )}
                        <span className="text-[10px] font-medium uppercase tracking-wider bg-zinc-100 text-zinc-700 px-2 py-0.5 rounded border border-zinc-200">
                          {lead.trade}
                        </span>
                      </div>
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
                    <div className="flex items-center gap-2 text-zinc-800 font-medium flex-wrap">
                      <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span>{lead.phone || <span className="text-zinc-400 italic font-normal">No phone</span>}</span>
                      {lead.phone && (lead.has_mobile || lead.phone.startsWith("+614") || lead.phone.startsWith("04")) && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                          Mobile
                        </span>
                      )}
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
                    <FacebookScraperBadge lead={lead} />
                  </div>

                  {/* Manager Provenance Tag */}
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-zinc-100">
                    <span className="text-zinc-400 font-medium">Assigned:</span>
                    {lead.assigned_manager_name ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-purple-700 bg-purple-50 border border-purple-200/80 px-2 py-0.5 rounded-full">
                        <UserCheck className="w-3 h-3 text-purple-600" />
                        <span className="truncate max-w-[150px]">{lead.assigned_manager_name}</span>
                      </span>
                    ) : (
                      <span className="text-zinc-400 italic">Unassigned</span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="pt-2 border-t border-zinc-100 flex items-center justify-end gap-1.5">
                    {/* Admin: Assign to Manager */}
                    {isAdmin && (
                      <button
                        onClick={() => {
                          setAssignManagerModalLead(lead);
                          setSelectedManagerId(lead.assigned_manager_id || (allManagers.length > 0 ? allManagers[0].id : ""));
                        }}
                        className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg text-xs font-semibold flex items-center gap-1 border border-purple-200 transition-colors"
                        title="Assign lead to manager"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-purple-600" />
                        <span>{lead.assigned_manager_id ? "Reassign" : "Assign"}</span>
                      </button>
                    )}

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
                  {(isAdmin || isManager) && (
                    <th className="py-3 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={paginatedLeads.length > 0 && selectedLeadIds.size === paginatedLeads.length}
                        onChange={toggleSelectAll}
                        className="rounded border-zinc-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        title="Select All on page"
                      />
                    </th>
                  )}
                  <th className="py-3 px-4">Business & Trade</th>
                  <th className="py-3 px-4">Decision Maker</th>
                  <th className="py-3 px-4">Official ABN</th>
                  <th className="py-3 px-4">Phone & Email</th>
                  <th className="py-3 px-4">Tier</th>
                  {isAdmin && <th className="py-3 px-4">Assigned Manager</th>}
                  {isManager && <th className="py-3 px-4">Assigned Member</th>}
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {displayLeads.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 8 : isManager ? 8 : 6} className="text-center py-16 text-zinc-400">
                      {isManager ? (
                        <div className="max-w-md mx-auto space-y-2">
                          <div className="w-10 h-10 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center mx-auto mb-2">
                            <Briefcase className="w-5 h-5" />
                          </div>
                          <p className="font-semibold text-zinc-800 text-sm">No Leads Assigned Yet</p>
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            Your administrator has not assigned any leads to your account yet. When leads are allocated to you, they will appear here with full business, phone, and owner intelligence.
                          </p>
                        </div>
                      ) : currentUser.role === "member" ? (
                        <div className="max-w-md mx-auto space-y-2">
                          <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-2">
                            <Briefcase className="w-5 h-5" />
                          </div>
                          <p className="font-semibold text-zinc-800 text-sm">No Leads In Your Pipeline</p>
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            Your overseeing manager has not assigned any leads to your pipeline yet. Once assigned, they will appear here ready for outreach.
                          </p>
                        </div>
                      ) : (
                        <div>
                          <AlertTriangle className="w-6 h-6 mx-auto mb-1 text-zinc-300" />
                          <p className="font-medium text-zinc-700">No matching leads found</p>
                          <p className="text-[11px] text-zinc-400">Adjust your search terms or active filters.</p>
                        </div>
                      )}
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
                        {/* Checkbox for Admin or Manager */}
                        {(isAdmin || isManager) && (
                          <td className="py-3 px-3 w-8">
                            <input
                              type="checkbox"
                              checked={selectedLeadIds.has(lead.id)}
                              onChange={() => toggleSelectRow(lead.id)}
                              className="rounded border-zinc-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                            />
                          </td>
                        )}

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
                          <div className="font-medium text-zinc-900 flex items-center gap-1.5 flex-wrap">
                            <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            <span>{lead.phone || <span className="text-zinc-400 italic font-normal">None</span>}</span>
                            {lead.phone && (lead.has_mobile || lead.phone.startsWith("+614") || lead.phone.startsWith("04")) && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                Mobile
                              </span>
                            )}
                          </div>
                          {lead.email_published ? (
                            <div className="text-[11px] text-zinc-500 truncate flex items-center gap-1.5 mt-0.5">
                              <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                              <span className="truncate">{lead.email_published}</span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-zinc-400 italic mt-0.5 block">Web form only</span>
                          )}
                          <FacebookScraperBadge lead={lead} />
                        </td>

                        {/* Tier */}
                        <td className="py-3 px-4 min-w-[90px]">
                          <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                            {lead.tier}
                          </span>
                        </td>

                        {/* Assigned Manager (Admin Only) */}
                        {isAdmin && (
                          <td className="py-3 px-4 min-w-[140px]">
                            {lead.assigned_manager_name ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 bg-purple-50 border border-purple-200/80 px-2.5 py-0.5 rounded-full">
                                <UserCheck className="w-3 h-3 text-purple-600" />
                                <span className="truncate max-w-[120px]">{lead.assigned_manager_name}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-zinc-400 italic">Unassigned</span>
                            )}
                          </td>
                        )}

                        {/* Assigned Member (Manager Only) */}
                        {isManager && (
                          <td className="py-3 px-4 min-w-[140px]">
                            {lead.assigned_member_name ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 bg-purple-50 border border-purple-200/80 px-2.5 py-0.5 rounded-full">
                                <UserCheck className="w-3 h-3 text-purple-600" />
                                <span className="truncate max-w-[120px]">{lead.assigned_member_name}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-zinc-400 italic">Unassigned</span>
                            )}
                          </td>
                        )}

                        {/* Actions */}
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 shrink-0">
                            {/* Admin: Assign to Manager Button */}
                            {isAdmin && (
                              <button
                                onClick={() => {
                                  setAssignManagerModalLead(lead);
                                  setSelectedManagerId(lead.assigned_manager_id || (allManagers.length > 0 ? allManagers[0].id : ""));
                                }}
                                className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-md text-xs font-semibold flex items-center gap-1 border border-purple-200 transition-colors"
                                title="Assign lead to manager"
                              >
                                <UserPlus className="w-3 h-3 text-purple-600" />
                                <span>{lead.assigned_manager_id ? "Reassign" : "Assign"}</span>
                              </button>
                            )}

                            {/* Manager: Delegate to Member Button */}
                            {isManager && (
                              <button
                                onClick={() => {
                                  setAssignMemberModalLead(lead);
                                  setSelectedMemberId(lead.assigned_member_id || (availableMembers.length > 0 ? availableMembers[0].id : ""));
                                }}
                                className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-md text-xs font-semibold flex items-center gap-1 border border-purple-200 transition-colors"
                                title="Delegate lead to team member"
                              >
                                <UserPlus className="w-3 h-3 text-purple-600" />
                                <span>{lead.assigned_member_id ? "Reassign" : "Delegate"}</span>
                              </button>
                            )}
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

      {/* Assign Modal (Manager to Rep) */}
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

      {/* Manager: Delegate Lead to Member Modal (Single or Bulk) */}
      {(assignMemberModalLead || isBulkAssignMemberModalOpen) && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-100"
          onClick={() => {
            setAssignMemberModalLead(null);
            setIsBulkAssignMemberModalOpen(false);
          }}
        >
          <div
            className="bg-white w-full max-w-md rounded-xl shadow-2xl border border-zinc-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-semibold text-zinc-900 text-sm">
                    {isBulkAssignMemberModalOpen
                      ? `Delegate ${selectedLeadIds.size} Leads to Team Member`
                      : "Delegate Lead to Team Member"}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    This lead will appear in the selected member&apos;s pipeline.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setAssignMemberModalLead(null);
                  setIsBulkAssignMemberModalOpen(false);
                }}
                className="text-zinc-400 hover:text-zinc-700 text-sm p-1"
              >
                ✕
              </button>
            </div>

            {assignMemberModalLead && (
              <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/80">
                <div className="text-xs font-semibold text-zinc-900">
                  {assignMemberModalLead.business_name}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {assignMemberModalLead.trade} • {assignMemberModalLead.suburb}, NSW • {assignMemberModalLead.tier} Tier
                </div>
                {assignMemberModalLead.assigned_member_name && (
                  <div className="mt-2 pt-2 border-t border-zinc-200/60 text-[11px] text-purple-700 font-medium flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-purple-600" />
                    <span>Currently assigned to: {assignMemberModalLead.assigned_member_name}</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                Designated Team Member:
              </label>
              {availableMembers.length === 0 ? (
                <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-xs border border-amber-200">
                  No members are currently assigned to your team. Please request your administrator to attach members to your team.
                </div>
              ) : (
                <select
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="w-full text-xs p-2.5 bg-zinc-50 border border-zinc-200 rounded-lg font-medium text-zinc-900 focus:outline-none focus:border-purple-600"
                >
                  <option value="">-- Choose Member --</option>
                  {availableMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2">
              <div>
                {assignMemberModalLead?.assigned_member_id && (
                  <button
                    type="button"
                    onClick={() => handleAssignToMember(null)}
                    disabled={isAssigning}
                    className="px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg border border-red-200 transition-colors"
                  >
                    Unassign Member
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAssignMemberModalLead(null);
                    setIsBulkAssignMemberModalOpen(false);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 rounded-lg border border-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleAssignToMember(selectedMemberId)}
                  disabled={!selectedMemberId || isAssigning}
                  className="px-4 py-1.5 text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white rounded-lg shadow-sm transition-colors disabled:opacity-50"
                >
                  {isAssigning ? "Assigning..." : "Confirm Delegation"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin: Assign Lead to Manager Modal (Single or Bulk) */}
      {(assignManagerModalLead || isBulkAssignModalOpen) && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-100"
          onClick={() => {
            setAssignManagerModalLead(null);
            setIsBulkAssignModalOpen(false);
          }}
        >
          <div
            className="bg-white w-full max-w-md rounded-xl shadow-2xl border border-zinc-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-semibold text-zinc-900 text-sm">
                    {isBulkAssignModalOpen
                      ? `Assign ${selectedLeadIds.size} Leads to Manager`
                      : "Assign Lead to Manager"}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Allocated leads will only be visible to the designated manager.
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setAssignManagerModalLead(null);
                  setIsBulkAssignModalOpen(false);
                }}
                className="text-zinc-400 hover:text-zinc-700 text-sm p-1"
              >
                ✕
              </button>
            </div>

            {assignManagerModalLead && (
              <div className="bg-zinc-50 p-3 rounded-lg border border-zinc-200/80">
                <div className="text-xs font-semibold text-zinc-900">
                  {assignManagerModalLead.business_name}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {assignManagerModalLead.trade} • {assignManagerModalLead.suburb}, NSW • {assignManagerModalLead.tier} Tier
                </div>
                {assignManagerModalLead.assigned_manager_name && (
                  <div className="mt-2 pt-2 border-t border-zinc-200/60 text-[11px] text-purple-700 font-medium flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-purple-600" />
                    <span>Currently assigned to: {assignManagerModalLead.assigned_manager_name}</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                Designated Manager:
              </label>
              {allManagers.length === 0 ? (
                <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-xs border border-amber-200">
                  No accounts with the <b>Manager</b> role were found.
                </div>
              ) : (
                <select
                  value={selectedManagerId}
                  onChange={(e) => setSelectedManagerId(e.target.value)}
                  className="w-full text-xs p-2.5 bg-zinc-50 border border-zinc-200 rounded-lg font-medium text-zinc-900 focus:outline-none focus:border-purple-600"
                >
                  <option value="">-- Choose Manager --</option>
                  {allManagers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.email})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              When assigned, this lead will appear exclusively in the selected manager’s dashboard. General members and other managers cannot access it.
            </p>

            <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2">
              <div>
                {assignManagerModalLead?.assigned_manager_id && (
                  <button
                    type="button"
                    onClick={() => handleAssignToManager(null)}
                    disabled={isAssigning}
                    className="px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg border border-red-200 transition-colors"
                  >
                    Unassign
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAssignManagerModalLead(null);
                    setIsBulkAssignModalOpen(false);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 rounded-lg border border-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleAssignToManager(selectedManagerId)}
                  disabled={!selectedManagerId || isAssigning}
                  className="px-4 py-1.5 text-xs font-semibold bg-purple-600 hover:bg-purple-700 text-white rounded-lg shadow-sm transition-colors disabled:opacity-50"
                >
                  {isAssigning ? "Assigning..." : "Confirm Assignment"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
