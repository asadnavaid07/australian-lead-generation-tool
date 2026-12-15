"use client";

import React, { useState, useMemo, useEffect } from "react";
import { User, Lead, UserLeadAction, LeadNote } from "../types";
import {
  Users,
  Search,
  ChevronRight,
  ChevronLeft,
  Clock,
  Briefcase,
  MessageSquare,
  MapPin,
  ExternalLink,
  Phone,
  CheckCircle2,
  Download,
  Loader2,
} from "lucide-react";
import { BusinessDetailModal } from "./BusinessDetailModal";
import { FacebookScraperBadge } from "./FacebookScraperBadge";
import { LeadNotesModal } from "./LeadNotesModal";
import { FEATURE_FLAGS } from "../config/features";

interface ManagerPortalViewProps {
  currentManager: User;
  allUsers: User[];
  leads: Lead[];
  userActions: UserLeadAction[];
  notes: LeadNote[];
  onOpenEvidence?: (lead: Lead) => void;
}

export const ManagerPortalView: React.FC<ManagerPortalViewProps> = ({
  currentManager,
  allUsers,
  leads,
  userActions,
  notes,
  onOpenEvidence,
}) => {
  // Live leads assigned to this manager from server
  const [managerLeads, setManagerLeads] = useState<Lead[]>(leads || []);
  const [isFetchingLeads, setIsFetchingLeads] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    setIsFetchingLeads(true);
    fetch(`/api/leads?managerId=${currentManager.id}&pageSize=500`)
      .then((r) => r.json())
      .then((data) => {
        if (!isMounted) return;
        if (data && Array.isArray(data.leads)) {
          setManagerLeads(data.leads);
        }
      })
      .catch((err) => console.error("Error loading manager leads in ManagerPortalView:", err))
      .finally(() => {
        if (isMounted) setIsFetchingLeads(false);
      });

    return () => {
      isMounted = false;
    };
  }, [currentManager.id]);

  // Combined Map of leads by ID
  const leadsMap = useMemo(() => {
    const map = new Map<number, Lead>();
    leads.forEach((l) => map.set(l.id, l));
    managerLeads.forEach((l) => map.set(l.id, l));
    return map;
  }, [leads, managerLeads]);

  // Find reps assigned to this manager
  const assignedReps = useMemo(() => {
    return allUsers.filter(
      (u) =>
        u.role === "member" &&
        (u.managerId === currentManager.id ||
          (currentManager.teamName && u.teamName === currentManager.teamName) ||
          (currentManager.managedUserIds || []).includes(u.id))
    );
  }, [allUsers, currentManager]);

  // Count leads delegated per rep
  const repAssignedMap = useMemo(() => {
    const map = new Map<string, number>();
    managerLeads.forEach((l) => {
      if (l.assigned_member_id) {
        map.set(l.assigned_member_id, (map.get(l.assigned_member_id) || 0) + 1);
      }
    });
    return map;
  }, [managerLeads]);

  // State: selected assigned user (default to first rep)
  const [selectedUserId, setSelectedUserId] = useState<string>(
    assignedReps.length > 0 ? assignedReps[0].id : ""
  );

  // Sub-tab inside user detail: "assigned-leads" vs "used-leads" vs "notes"
  const [userViewTab, setUserViewTab] = useState<"assigned-leads" | "used-leads" | "notes">("assigned-leads");
  const [searchRepQuery, setSearchRepQuery] = useState("");

  // Pagination for Left Sidebar (3 users max per page)
  const USERS_PER_PAGE = 3;
  const [currentPage, setCurrentPage] = useState(1);

  // Modals
  const [modalLead, setModalLead] = useState<Lead | null>(null);
  const [noteModalLead, setNoteModalLead] = useState<Lead | null>(null);
  const [isExportingAll, setIsExportingAll] = useState<boolean>(false);
  const [isExportingRep, setIsExportingRep] = useState<boolean>(false);

  // Export All Leads Assigned to this Manager
  const handleExportAllManagerLeads = async () => {
    setIsExportingAll(true);
    try {
      const params = new URLSearchParams();
      params.set("managerId", currentManager.id);
      params.set("userId", currentManager.id);

      const res = await fetch(`/api/leads/export?${params.toString()}`);
      if (!res.ok) throw new Error("Export failed");

      const disposition = res.headers.get("Content-Disposition");
      let filename = `AusLeads_Manager_${currentManager.name.replace(/[^a-zA-Z0-9]/g, "_")}_leads.csv`;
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
      console.error("Manager leads export error:", err);
      alert("Failed to export manager leads. Please try again.");
    } finally {
      setIsExportingAll(false);
    }
  };

  // Export Leads Assigned to the Selected Rep
  const handleExportRepLeads = async (repId: string, repName: string) => {
    setIsExportingRep(true);
    try {
      const params = new URLSearchParams();
      params.set("managerId", currentManager.id);
      params.set("memberId", repId);
      params.set("userId", currentManager.id);

      const res = await fetch(`/api/leads/export?${params.toString()}`);
      if (!res.ok) throw new Error("Export failed");

      const disposition = res.headers.get("Content-Disposition");
      let filename = `AusLeads_Rep_${repName.replace(/[^a-zA-Z0-9]/g, "_")}_leads.csv`;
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
      console.error("Rep leads export error:", err);
      alert("Failed to export representative leads. Please try again.");
    } finally {
      setIsExportingRep(false);
    }
  };

  // Filtered reps in sidebar based on search query
  const filteredReps = useMemo(() => {
    if (!searchRepQuery.trim()) return assignedReps;
    const q = searchRepQuery.toLowerCase();
    return assignedReps.filter(
      (r) => r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
    );
  }, [assignedReps, searchRepQuery]);

  // Reset page when search changes
  const handleSearchChange = (val: string) => {
    setSearchRepQuery(val);
    setCurrentPage(1);
  };

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredReps.length / USERS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedReps = useMemo(() => {
    const start = (safePage - 1) * USERS_PER_PAGE;
    return filteredReps.slice(start, start + USERS_PER_PAGE);
  }, [filteredReps, safePage]);

  // Selected User Object
  const selectedUser = useMemo(() => {
    return assignedReps.find((r) => r.id === selectedUserId) || assignedReps[0] || null;
  }, [assignedReps, selectedUserId]);

  // Leads actually assigned/given to the selected user by this manager
  const userAssignedLeads = useMemo(() => {
    if (!selectedUser) return [];
    return managerLeads.filter((l) => l.assigned_member_id === selectedUser.id);
  }, [managerLeads, selectedUser]);

  // Leads marked as used / claimed by selected user
  const userClaimedActions = useMemo(() => {
    if (!selectedUser) return [];
    return userActions.filter((a) => a.userId === selectedUser.id);
  }, [userActions, selectedUser]);

  // Notes added by selected user
  const userAddedNotes = useMemo(() => {
    if (!selectedUser) return [];
    return notes
      .filter((n) => n.userId === selectedUser.id)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [notes, selectedUser]);

  // Total team stats
  const totalTeamLeadsGiven = useMemo(() => {
    return managerLeads.filter((l) => Boolean(l.assigned_member_id)).length;
  }, [managerLeads]);

  const totalTeamLeadsUsed = useMemo(() => {
    const repIds = new Set(assignedReps.map((r) => r.id));
    return userActions.filter((a) => repIds.has(a.userId)).length;
  }, [userActions, assignedReps]);

  const totalTeamNotes = useMemo(() => {
    const repIds = new Set(assignedReps.map((r) => r.id));
    return notes.filter((n) => repIds.has(n.userId)).length;
  }, [notes, assignedReps]);

  return (
    <div className="space-y-6 text-zinc-900">
      {/* Top Team Header Banner */}
      <div className="bg-white rounded-xl p-6 border border-zinc-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-md">
                Manager Workspace
              </span>
              <span className="text-xs text-zinc-400">
                • {currentManager.teamName || "Commercial Sales Team"}
              </span>
            </div>
            <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">
              Assigned Team Members & Performance
            </h2>
            <p className="text-xs text-zinc-500">
              Logged in as <strong className="text-zinc-700">{currentManager.name}</strong>. Inspect your assigned representatives, leads claimed, and field notes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleExportAllManagerLeads}
              disabled={isExportingAll || managerLeads.length === 0}
              className="px-3.5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
              title="Download all leads assigned to your manager account in CSV format"
            >
              {isExportingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Export Portal Leads (CSV)</span>
            </button>
            <div className="bg-zinc-50 rounded-lg px-4 py-2.5 text-center border border-zinc-200/80 min-w-[95px]">
              <div className="text-lg font-semibold text-zinc-900">{assignedReps.length}</div>
              <div className="text-[10px] text-zinc-500 uppercase font-medium mt-0.5">Assigned Reps</div>
            </div>
            <div className="bg-purple-50 rounded-lg px-4 py-2.5 text-center border border-purple-200 min-w-[95px]">
              <div className="text-lg font-bold text-purple-900">{totalTeamLeadsGiven}</div>
              <div className="text-[10px] text-purple-700 uppercase font-medium mt-0.5">Leads Given</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2.5 text-center border border-zinc-200/80 min-w-[95px]">
              <div className="text-lg font-semibold text-zinc-900">{totalTeamLeadsUsed}</div>
              <div className="text-[10px] text-zinc-500 uppercase font-medium mt-0.5">Team Leads Used</div>
            </div>
            <div className="bg-zinc-50 rounded-lg px-4 py-2.5 text-center border border-zinc-200/80 min-w-[95px]">
              <div className="text-lg font-semibold text-zinc-900">{totalTeamNotes}</div>
              <div className="text-[10px] text-zinc-500 uppercase font-medium mt-0.5">Notes Logged</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Master-Detail Layout with Stretched Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* ========================================================= */}
        {/* LEFT COLUMN: Assigned Users List (Stretched to Bottom)     */}
        {/* ========================================================= */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-zinc-200/80 shadow-xs p-4 flex flex-col justify-between h-full min-h-[580px]">
          <div className="space-y-3">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 px-1">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-zinc-500" />
                <h3 className="font-semibold text-zinc-900 text-xs">Assigned Representatives</h3>
              </div>
              <span className="text-[11px] text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded-md border border-zinc-200/80">
                {assignedReps.length} Total
              </span>
            </div>

            {/* Search Box */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search assigned user..."
                value={searchRepQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900"
              />
            </div>

            {/* User List (Paginated, Max 3 users at a time) */}
            <div className="space-y-2 pt-1">
              {paginatedReps.length === 0 ? (
                <div className="text-center py-12 text-xs text-zinc-400">
                  No users match &ldquo;{searchRepQuery}&rdquo;
                </div>
              ) : (
                paginatedReps.map((rep) => {
                  const isSelected = selectedUser?.id === rep.id;
                  const repGivenCount = repAssignedMap.get(rep.id) || 0;
                  const repActionsCount = userActions.filter((a) => a.userId === rep.id).length;
                  const repNotesCount = notes.filter((n) => n.userId === rep.id).length;

                  return (
                    <button
                      key={rep.id}
                      onClick={() => {
                        setSelectedUserId(rep.id);
                        setUserViewTab("assigned-leads");
                      }}
                      className={`w-full text-left p-3 rounded-lg transition-colors border flex items-center justify-between gap-3 ${
                        isSelected
                          ? "bg-zinc-100/90 border-zinc-300 text-zinc-900 shadow-xs"
                          : "bg-white hover:bg-zinc-50 border-zinc-100 text-zinc-700"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={rep.avatar}
                          alt={rep.name}
                          className="w-9 h-9 rounded-full object-cover border border-zinc-200 shrink-0"
                        />

                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-900 text-xs truncate">
                            {rep.name.split(" (")[0]}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">
                            {rep.email}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400 flex-wrap">
                            <span className="font-semibold text-purple-700">{repGivenCount} given</span>
                            <span>•</span>
                            <span>{repActionsCount} used</span>
                            <span>•</span>
                            <span>{repNotesCount} notes</span>
                          </div>
                        </div>
                      </div>

                      <ChevronRight
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? "text-zinc-900" : "text-zinc-300"
                        }`}
                      />
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Bottom Pagination Strip (Max 3 per page) */}
          <div className="mt-auto pt-4 border-t border-zinc-100 flex items-center justify-between text-xs text-zinc-500">
            <div className="text-[11px] text-zinc-500">
              Page <span className="font-semibold text-zinc-900">{safePage}</span> of{" "}
              <span className="font-semibold text-zinc-900">{totalPages}</span>
              <span className="text-zinc-400 ml-1">({filteredReps.length} reps)</span>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="p-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Previous page"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {Array.from({ length: totalPages }).map((_, idx) => {
                const pageNum = idx + 1;
                const isActive = pageNum === safePage;
                return (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`w-6 h-6 rounded-md text-[11px] font-medium transition-colors flex items-center justify-center ${
                      isActive
                        ? "bg-zinc-900 text-white shadow-xs"
                        : "bg-white text-zinc-600 hover:bg-zinc-100 border border-zinc-200"
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                title="Next page"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* RIGHT COLUMN: Selected User Details, Leads & Notes        */}
        {/* ========================================================= */}
        <div className="lg:col-span-8 space-y-4">
          {selectedUser ? (
            <>
              {/* Selected User Header Card */}
              <div className="bg-white rounded-xl p-5 border border-zinc-200/80 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-100">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={selectedUser.avatar}
                      alt={selectedUser.name}
                      className="w-12 h-12 rounded-xl object-cover border border-zinc-200 shadow-sm shrink-0"
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-semibold text-zinc-900">{selectedUser.name}</h3>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                          {selectedUser.status}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5">{selectedUser.email}</p>
                      <div className="text-[11px] text-zinc-500 mt-0.5 flex items-center gap-2">
                        <span>Role: <strong className="text-zinc-700 capitalize">{selectedUser.role}</strong></span>
                        <span>•</span>
                        <span>Joined: {selectedUser.joinedAt}</span>
                      </div>
                    </div>
                  </div>

                  {/* Summary Counts */}
                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <div className="bg-purple-50 px-3 py-1.5 rounded-lg border border-purple-200 text-center">
                      <div className="text-xs font-bold text-purple-900">{userAssignedLeads.length}</div>
                      <div className="text-[10px] text-purple-700 font-medium">Leads Given</div>
                    </div>
                    <div className="bg-zinc-50 px-3 py-1.5 rounded-lg border border-zinc-200 text-center">
                      <div className="text-xs font-semibold text-zinc-900">{userClaimedActions.length}</div>
                      <div className="text-[10px] text-zinc-500">Claimed / Used</div>
                    </div>
                    <div className="bg-zinc-50 px-3 py-1.5 rounded-lg border border-zinc-200 text-center">
                      <div className="text-xs font-semibold text-zinc-900">{userAddedNotes.length}</div>
                      <div className="text-[10px] text-zinc-500">Notes</div>
                    </div>
                  </div>
                </div>

                {/* Quota Usage (Only shown when FEATURE_FLAGS.ENABLE_QUOTA_LIMITS is true) */}
                {FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">Monthly Discovery Allowance</span>
                      <span className="font-semibold text-zinc-900">
                        {selectedUser.quota.low.used + selectedUser.quota.standard.used + selectedUser.quota.premium.used} /{" "}
                        {selectedUser.quota.low.total + selectedUser.quota.standard.total + selectedUser.quota.premium.total} leads used
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200/80">
                        <div className="text-[10px] text-zinc-500 font-medium">Low Tier</div>
                        <div className="font-semibold text-zinc-900 mt-0.5">
                          {selectedUser.quota.low.used} / {selectedUser.quota.low.total}
                        </div>
                      </div>
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200/80">
                        <div className="text-[10px] text-zinc-500 font-medium">Standard Tier</div>
                        <div className="font-semibold text-zinc-900 mt-0.5">
                          {selectedUser.quota.standard.used} / {selectedUser.quota.standard.total}
                        </div>
                      </div>
                      <div className="bg-zinc-50 p-2 rounded-lg border border-zinc-200/80">
                        <div className="text-[10px] text-zinc-500 font-medium">Premium Tier</div>
                        <div className="font-semibold text-zinc-900 mt-0.5">
                          {selectedUser.quota.premium.used} / {selectedUser.quota.premium.total}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-tabs: Leads Given / Assigned vs Claimed vs Notes */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 border-b border-zinc-200/80 pb-2 flex-wrap">
                  <button
                    onClick={() => setUserViewTab("assigned-leads")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      userViewTab === "assigned-leads"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "bg-white text-zinc-600 hover:bg-zinc-50 border border-zinc-200/80"
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Leads Given / Assigned ({userAssignedLeads.length})</span>
                  </button>

                  <button
                    onClick={() => setUserViewTab("used-leads")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      userViewTab === "used-leads"
                        ? "bg-zinc-900 text-white shadow-xs"
                        : "bg-white text-zinc-600 hover:bg-zinc-50 border border-zinc-200/80"
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Claimed / Marked as Used ({userClaimedActions.length})</span>
                  </button>

                  <button
                    onClick={() => setUserViewTab("notes")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                      userViewTab === "notes"
                        ? "bg-zinc-900 text-white shadow-xs"
                        : "bg-white text-zinc-600 hover:bg-zinc-50 border border-zinc-200/80"
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Notes Added ({userAddedNotes.length})</span>
                  </button>

                  {userViewTab === "assigned-leads" && userAssignedLeads.length > 0 && selectedUser && (
                    <button
                      onClick={() => handleExportRepLeads(selectedUser.id, selectedUser.name)}
                      disabled={isExportingRep}
                      className="ml-auto px-2.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1.5 border border-zinc-200/80 cursor-pointer"
                      title={`Export all ${userAssignedLeads.length} leads assigned to ${selectedUser.name}`}
                    >
                      {isExportingRep ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                      <span>Export Rep Leads (CSV)</span>
                    </button>
                  )}
                </div>

                {/* VIEW 0: LEADS GIVEN / ASSIGNED TO THIS MEMBER */}
                {userViewTab === "assigned-leads" && (
                  <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
                    {userAssignedLeads.length === 0 ? (
                      <div className="p-10 text-center text-zinc-400">
                        <Briefcase className="w-6 h-6 mx-auto mb-1 text-zinc-300" />
                        <p className="font-medium text-zinc-700 text-xs">No leads currently assigned to {selectedUser.name.split(" ")[0]}</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          You can delegate leads from your allocated pool to this representative via the &quot;My Assigned Leads&quot; tab.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                              <th className="py-3 px-4">Business & Location</th>
                              <th className="py-3 px-4">Trade</th>
                              <th className="py-3 px-4">Phone / Contact</th>
                              <th className="py-3 px-4">Tier</th>
                              <th className="py-3 px-4">Date Given</th>
                              <th className="py-3 px-4">Pipeline Status</th>
                              <th className="py-3 px-4 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {userAssignedLeads.map((lead) => {
                              const isClaimed = userClaimedActions.some((a) => a.leadId === lead.id);
                              const isMobile = lead.phone && (lead.has_mobile || lead.phone.startsWith("+614") || lead.phone.startsWith("04"));
                              return (
                                <tr key={lead.id} className="hover:bg-zinc-50/70 transition-colors">
                                  <td className="py-3 px-4">
                                    <div className="font-semibold text-zinc-900 truncate max-w-[200px]">
                                      {lead.business_name}
                                    </div>
                                    <div className="text-[11px] text-zinc-400 mt-0.5">
                                      {lead.suburb}, {lead.state || "NSW"}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 text-zinc-700 capitalize">
                                    {lead.trade}
                                  </td>
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-800">
                                      <Phone className="w-3 h-3 text-zinc-400 shrink-0" />
                                      <span>{lead.phone || "—"}</span>
                                      {isMobile && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                          Mobile
                                        </span>
                                      )}
                                    </div>
                                    <FacebookScraperBadge lead={lead} />
                                  </td>
                                  <td className="py-3 px-4">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                        lead.tier === "Premium"
                                          ? "bg-purple-100 text-purple-800 border border-purple-200"
                                          : "bg-zinc-100 text-zinc-700 border border-zinc-200"
                                      }`}
                                    >
                                      {lead.tier}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-zinc-500 font-mono text-[11px]">
                                    {lead.assigned_member_at
                                      ? new Date(lead.assigned_member_at).toISOString().substring(0, 10)
                                      : "Active"}
                                  </td>
                                  <td className="py-3 px-4">
                                    {isClaimed ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                        <span>Claimed</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 border border-amber-200">
                                        <Clock className="w-3 h-3 text-amber-600" />
                                        <span>Pending Outreach</span>
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 text-right">
                                    <button
                                      onClick={() => setModalLead(lead)}
                                      className="text-xs font-semibold text-purple-700 hover:text-purple-900 underline underline-offset-4"
                                    >
                                      View
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* VIEW 1: LEADS MARKED AS USED */}
                {userViewTab === "used-leads" && (
                  <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
                    {userClaimedActions.length === 0 ? (
                      <div className="p-10 text-center text-zinc-400">
                        <Briefcase className="w-6 h-6 mx-auto mb-1 text-zinc-300" />
                        <p className="font-medium text-zinc-700 text-xs">No leads marked as used yet</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          When {selectedUser.name.split(" ")[0]} claims leads, they will appear here.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-zinc-50 border-b border-zinc-200/80 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                              <th className="py-3 px-4">Business & Suburb</th>
                              <th className="py-3 px-4">Tier</th>
                              <th className="py-3 px-4">Stage</th>
                              <th className="py-3 px-4">Claimed Date</th>
                              <th className="py-3 px-4">Rep Notes</th>
                              <th className="py-3 px-4 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {userClaimedActions.map((action) => {
                              const lead = leadsMap.get(action.leadId);
                              return (
                                <tr key={action.id} className="hover:bg-zinc-50/70 transition-colors">
                                  <td className="py-3 px-4">
                                    <div className="font-semibold text-zinc-900 truncate max-w-[180px]">
                                      {action.businessName}
                                    </div>
                                    <div className="text-[11px] text-zinc-400 mt-0.5">
                                      {lead ? `${lead.trade} • ${lead.suburb}` : "NSW Business"}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4">
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                                      {action.tier}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4">
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                                      {action.outreachStatus}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-zinc-500 font-mono text-[11px]">
                                    {action.timestamp.substring(0, 10)}
                                  </td>
                                  <td className="py-3 px-4 text-zinc-600 max-w-[200px] truncate">
                                    {action.notes || "No notes logged"}
                                  </td>
                                  <td className="py-3 px-4 text-right">
                                    {lead && (
                                      <button
                                        onClick={() => setModalLead(lead)}
                                        className="text-xs font-medium text-zinc-700 hover:text-zinc-950 underline underline-offset-4"
                                      >
                                        View
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* VIEW 2: NOTES ADDED BY THIS REP */}
                {userViewTab === "notes" && (
                  <div className="bg-white rounded-xl border border-zinc-200/80 shadow-xs overflow-hidden">
                    {userAddedNotes.length === 0 ? (
                      <div className="p-10 text-center text-zinc-400">
                        <MessageSquare className="w-6 h-6 mx-auto mb-1 text-zinc-300" />
                        <p className="font-medium text-zinc-700 text-xs">No feedback notes recorded</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Notes submitted by {selectedUser.name.split(" ")[0]} on any lead will appear here.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-zinc-100">
                        {userAddedNotes.map((note) => {
                          const lead = leadsMap.get(note.leadId);
                          return (
                            <div key={note.id} className="p-4 hover:bg-zinc-50/70 transition-colors space-y-2">
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-semibold text-zinc-900 text-xs">
                                      {lead?.business_name || `Lead #${note.leadId}`}
                                    </h4>
                                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                                      {note.qualityTag}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1.5">
                                    <Clock className="w-3 h-3 text-zinc-400" />
                                    <span>Updated {note.updatedAt.substring(0, 16).replace("T", " ")}</span>
                                    {lead && <span>• {lead.suburb}, NSW</span>}
                                  </div>
                                </div>

                                {lead && (
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      onClick={() => setNoteModalLead(lead)}
                                      className="text-xs font-medium text-zinc-700 hover:text-zinc-950 underline underline-offset-4"
                                    >
                                      Edit Note
                                    </button>
                                    <button
                                      onClick={() => setModalLead(lead)}
                                      className="text-xs font-medium text-zinc-700 hover:text-zinc-950 underline underline-offset-4 ml-1"
                                    >
                                      Profile
                                    </button>
                                  </div>
                                )}
                              </div>

                              <p className="text-xs text-zinc-700 leading-relaxed bg-zinc-50 p-3 rounded-lg border border-zinc-200/70">
                                {note.content}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="bg-white rounded-xl p-12 text-center border border-zinc-200/80 shadow-xs">
              <Users className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              <h3 className="font-semibold text-zinc-900 text-sm">No Representative Selected</h3>
              <p className="text-xs text-zinc-400 mt-0.5">Select a sales representative from the left column to view their details.</p>
            </div>
          )}
        </div>
      </div>

      {/* Business Detail Modal */}
      <BusinessDetailModal
        lead={modalLead}
        isUsed={modalLead ? userActions.some((a) => a.leadId === modalLead.id) : false}
        currentUser={currentManager}
        notes={notes}
        onOpenNotes={(l) => setNoteModalLead(l)}
        onClose={() => setModalLead(null)}
        onMarkAsUsed={() => {}}
      />

      {/* Lead Notes Modal */}
      <LeadNotesModal
        lead={noteModalLead}
        currentUser={currentManager}
        notes={notes}
        isOpen={Boolean(noteModalLead)}
        onClose={() => setNoteModalLead(null)}
        onSaveNote={() => {}}
      />
    </div>
  );
};
