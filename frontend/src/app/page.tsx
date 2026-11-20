"use client";

import React, { useState } from "react";
import { User, Lead, UserLeadAction, SuppressionItem, OutreachStatus, LeadNote, LeadQualityTag } from "../types";
import { MOCK_USERS, MOCK_LEADS, MOCK_USER_ACTIONS, MOCK_SUPPRESSIONS, MOCK_LEAD_NOTES } from "../data/mockData";
import { Header } from "../components/Header";
import { UserQuotaCard } from "../components/UserQuotaCard";
import { LeadTable } from "../components/LeadTable";
import { MyLeadsView } from "../components/MyLeadsView";
import { AdminUsersView } from "../components/AdminUsersView";
import { ManagerPortalView } from "../components/ManagerPortalView";
import { AdminAuditView } from "../components/AdminAuditView";
import { AdminScraperView } from "../components/AdminScraperView";
import { AdminSuppressionView } from "../components/AdminSuppressionView";
import { LeadDetailDrawer } from "../components/LeadDetailDrawer";
import { BusinessResearchTab } from "../components/BusinessResearchTab";
import { LeadTier } from "../types";
import { FEATURE_FLAGS } from "../config/features";
import { Loader2, Clock, Construction } from "lucide-react";
import { AuthView } from "../components/AuthView";

export default function Home() {
  // State: Initialized empty so mock data NEVER flashes before cloud DB responds
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [userActions, setUserActions] = useState<UserLeadAction[]>([]);
  const [suppressions, setSuppressions] = useState<SuppressionItem[]>([]);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [activeTab, setActiveTab] = useState<string>("leads");
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Authenticate session via HTTP cookie & load dashboard data
  const loadDashboardData = React.useCallback(() => {
    Promise.allSettled([
      fetch("/api/leads?pageSize=100").then((r) => r.json()),
      fetch("/api/users").then((r) => r.json()),
      fetch("/api/actions").then((r) => r.json()),
      fetch("/api/notes").then((r) => r.json()),
      fetch("/api/suppression").then((r) => r.json()),
    ])
      .then(([leadsRes, usersRes, actionsRes, notesRes, suppRes]) => {
        if (leadsRes.status === "fulfilled" && leadsRes.value?.leads) setLeads(leadsRes.value.leads);
        if (usersRes.status === "fulfilled" && usersRes.value?.users) setUsers(usersRes.value.users);
        if (actionsRes.status === "fulfilled" && actionsRes.value?.actions) setUserActions(actionsRes.value.actions);
        if (notesRes.status === "fulfilled" && notesRes.value?.notes) setNotes(notesRes.value.notes);
        if (suppRes.status === "fulfilled" && suppRes.value?.suppressions) setSuppressions(suppRes.value.suppressions);
      })
      .finally(() => setIsLoading(false));
  }, []);

  React.useEffect(() => {
    // 1. Verify HTTP Cookie Session on Mount
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((authData) => {
        if (authData.authenticated && authData.user) {
          setCurrentUser(authData.user);
          setActiveTab("leads");
          loadDashboardData();
        } else {
          // Check localStorage fallback
          let localBackup: User | null = null;
          try {
            const raw = typeof window !== "undefined" ? localStorage.getItem("ausleads_user") : null;
            if (raw) localBackup = JSON.parse(raw);
          } catch (e) {
            console.error("Local backup parse error:", e);
          }

          if (localBackup) {
            setCurrentUser(localBackup);
            setActiveTab("leads");
            loadDashboardData();
          } else {
            setCurrentUser(null);
            setIsLoading(false);
          }
        }
      })
      .catch(() => {
        setCurrentUser(null);
        setIsLoading(false);
      });
  }, [loadDashboardData]);

  // Drawers and Modals
  const [evidenceLead, setEvidenceLead] = useState<Lead | null>(null);

  // Sign out user, clear cookie and browser session
  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch (e) {
      console.error("Logout error:", e);
    }
    if (typeof window !== "undefined") {
      localStorage.removeItem("ausleads_user");
    }
    setCurrentUser(null);
    setLeads([]);
    setUserActions([]);
    setNotes([]);
    setUsers([]);
  };

  // Instant 1-Click Mark Lead as Used (No heavy modal or complex follow-up inputs)
  const handleMarkLeadAsUsed = (targetLead: Lead) => {
    if (!currentUser) return;
    // Check if already used by this user
    const alreadyUsed = userActions.some((a) => a.userId === currentUser.id && a.leadId === targetLead.id);
    if (alreadyUsed) return;

    // Check quota for members (only if FEATURE_FLAGS.ENABLE_QUOTA_LIMITS is enabled)
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role !== "admin") {
      const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
      if (currentUser.quota[tierKey].used >= currentUser.quota[tierKey].total) {
        alert(`You have reached your monthly discovery limit of ${currentUser.quota[tierKey].total} ${targetLead.tier} leads.`);
        return;
      }
    }

    // 1. Create audit action
    const newAction: UserLeadAction = {
      id: `act_${Date.now()}`,
      userId: currentUser.id,
      userName: currentUser.name,
      leadId: targetLead.id,
      businessName: targetLead.business_name,
      tier: targetLead.tier,
      action: "used",
      outreachStatus: "Contacted",
      notes: "Marked as used",
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
    };

    setUserActions((prev) => [newAction, ...prev]);

    // Sync to Next.js Backend API
    fetch("/api/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentUser.id,
        userName: currentUser.name,
        leadId: targetLead.id,
        businessName: targetLead.business_name,
        tier: targetLead.tier,
      }),
    }).catch(console.error);

    // 2. Deduct 1 from user's quota for that tier (if not admin and quota limits enabled)
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role !== "admin") {
      const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
      const updatedUser = {
        ...currentUser,
        quota: {
          ...currentUser.quota,
          [tierKey]: {
            ...currentUser.quota[tierKey],
            used: Math.min(currentUser.quota[tierKey].total, currentUser.quota[tierKey].used + 1),
          },
        },
      };

      setCurrentUser(updatedUser);
      setUsers((prev) => prev.map((u) => (u.id === updatedUser.id ? updatedUser : u)));
    }
  };

  // Add or Update Note: Strictly 1 note per user per lead
  const handleSaveNote = (leadId: number, content: string, qualityTag: LeadQualityTag) => {
    if (!currentUser) return;
    setNotes((prevNotes) => {
      const existingIndex = prevNotes.findIndex(
        (n) => n.leadId === leadId && n.userId === currentUser.id
      );
      const now = new Date().toISOString().replace("T", " ").substring(0, 19);

      if (existingIndex >= 0) {
        // Update existing note
        const updated = [...prevNotes];
        updated[existingIndex] = {
          ...updated[existingIndex],
          content,
          qualityTag,
          updatedAt: now,
        };
        return updated;
      } else {
        // Create new note
        const newNote: LeadNote = {
          id: `note_${Date.now()}_${currentUser.id}`,
          leadId,
          userId: currentUser.id,
          userName: currentUser.name,
          userRole: currentUser.role,
          userAvatar: currentUser.avatar,
          content,
          qualityTag,
          createdAt: now,
          updatedAt: now,
        };
        return [newNote, ...prevNotes];
      }
    });

    // Sync note to Next.js Backend API
    fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leadId,
        userId: currentUser.id,
        content,
        qualityTag,
      }),
    }).catch(console.error);
  };

  const handleDeleteNote = (leadId: number) => {
    if (!currentUser) return;
    setNotes((prevNotes) =>
      prevNotes.filter((n) => !(n.leadId === leadId && n.userId === currentUser.id))
    );
    fetch(`/api/notes?leadId=${leadId}&userId=${currentUser.id}`, {
      method: "DELETE",
    }).catch(console.error);
  };

  // Manager / Admin: Assign lead to team representative
  const handleAssignLeadToRep = (targetLead: Lead, targetUserId: string) => {
    if (!currentUser) return;
    const targetUser = users.find((u) => u.id === targetUserId);
    if (!targetUser) return;

    const tierKey = targetLead.tier.toLowerCase() as "low" | "standard" | "premium";
    if (FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && targetUser.role !== "admin") {
      if (targetUser.quota[tierKey].used >= targetUser.quota[tierKey].total) {
        alert(`${targetUser.name} has no remaining ${targetLead.tier} tokens.`);
        return;
      }
    }

    // Deduct 1 token from target user
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === targetUserId) {
          return {
            ...u,
            quota: {
              ...u.quota,
              [tierKey]: {
                ...u.quota[tierKey],
                used: u.quota[tierKey].used + 1,
              },
            },
          };
        }
        return u;
      })
    );

    // Create claimed action for this rep
    const newAction: UserLeadAction = {
      id: `act_${Date.now()}`,
      userId: targetUser.id,
      userName: targetUser.name,
      leadId: targetLead.id,
      businessName: targetLead.business_name,
      tier: targetLead.tier,
      action: "used",
      outreachStatus: "New",
      notes: `Assigned by Manager ${currentUser.name.split(" ")[0]}`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
    };

    setUserActions((prev) => [newAction, ...prev]);
    alert(`Assigned ${targetLead.business_name} to ${targetUser.name}!`);
  };

  // Manager: Reassign lead from one team member to another
  const handleReassignLead = (actionId: string, toUserId: string) => {
    if (!currentUser) return;
    const toUser = users.find((u) => u.id === toUserId);
    if (!toUser) return;

    setUserActions((prev) =>
      prev.map((act) => {
        if (act.id === actionId) {
          return {
            ...act,
            userId: toUser.id,
            userName: toUser.name,
            notes: `Reassigned to ${toUser.name.split(" ")[0]} by Manager ${currentUser.name.split(" ")[0]}`,
            timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
          };
        }
        return act;
      })
    );
  };

  // Update outreach status on a claimed lead
  const handleUpdateStatus = (actionId: string, newStatus: OutreachStatus) => {
    setUserActions((prev) =>
      prev.map((act) => (act.id === actionId ? { ...act, outreachStatus: newStatus } : act))
    );
    fetch("/api/actions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId, outreachStatus: newStatus }),
    }).catch(console.error);
  };

  // Research & Token Deduction Handlers
  const handleDeductResearchQuota = (tier: LeadTier, count: number) => {
    if (!currentUser) return;
    const quotaKey = tier.toLowerCase() as "low" | "standard" | "premium";
    setUsers((prevUsers) =>
      prevUsers.map((u) => {
        if (u.id === currentUser.id) {
          return {
            ...u,
            quota: {
              ...u.quota,
              [quotaKey]: {
                ...u.quota[quotaKey],
                used: Math.min(u.quota[quotaKey].total, u.quota[quotaKey].used + count),
              },
            },
          };
        }
        return u;
      })
    );

    setCurrentUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        quota: {
          ...prev.quota,
          [quotaKey]: {
            ...prev.quota[quotaKey],
            used: Math.min(prev.quota[quotaKey].total, prev.quota[quotaKey].used + count),
          },
        },
      };
    });
  };

  const handleAddResearchLeads = (newLeads: Lead[]) => {
    setLeads((prev) => [...newLeads, ...prev]);
  };

  // Admin: Toggle user status
  const handleToggleUserStatus = (userId: string) => {
    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, status: u.status === "active" ? "suspended" : "active" } : u))
    );
  };

  // Admin: Reset user quota
  const handleResetQuota = (userId: string) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === userId) {
          return {
            ...u,
            quota: {
              low: { ...u.quota.low, used: 0 },
              standard: { ...u.quota.standard, used: 0 },
              premium: { ...u.quota.premium, used: 0 },
            },
          };
        }
        return u;
      })
    );
    fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    }).catch(console.error);
  };

  // Admin: Add simulated scraped leads
  const handleAddScrapedLeads = (newLeads: Lead[]) => {
    setLeads((prev) => [...newLeads, ...prev]);
  };

  // Admin: Add suppression item
  const handleAddSuppression = (item: Omit<SuppressionItem, "id" | "addedAt">) => {
    const newItem: SuppressionItem = {
      ...item,
      id: `sup_${Date.now()}`,
      addedAt: new Date().toISOString().substring(0, 10),
    };
    setSuppressions((prev) => [newItem, ...prev]);
  };

  // Admin: Remove suppression item
  const handleRemoveSuppression = (id: string) => {
    setSuppressions((prev) => prev.filter((s) => s.id !== id));
  };

  // Minimal, elegant loader displayed while Neon cloud database records are retrieved
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f8f9fc] flex flex-col items-center justify-center p-6 text-zinc-900 font-sans">
        <div className="flex flex-col items-center text-center space-y-4 max-w-sm animate-in fade-in duration-200">
          {/* Logo Brand Badge */}
          <div className="w-11 h-11 rounded-xl bg-zinc-900 text-white flex items-center justify-center font-bold text-base shadow-sm">
            AL
          </div>

          <div className="space-y-1">
            <h1 className="text-sm font-semibold text-zinc-900 tracking-tight">
              AusLeads Commercial Registry
            </h1>
            <p className="text-xs text-zinc-400">
              Connecting to live cloud database...
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium text-zinc-600 bg-white px-3.5 py-1.5 rounded-lg border border-zinc-200/80 shadow-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-800" />
            <span>Loading registry data</span>
          </div>
        </div>
      </div>
    );
  }

  // If no user is logged in, show Auth Page (Login / Create Account)
  if (!currentUser) {
    return (
      <AuthView
        availableUsers={users}
        onSuccess={(authenticatedUser) => {
          setUsers((prev) => {
            const exists = prev.some((u) => u.id === authenticatedUser.id);
            return exists ? prev : [authenticatedUser, ...prev];
          });
          setCurrentUser(authenticatedUser);
          setActiveTab("leads");
          setIsLoading(true);
          loadDashboardData();
        }}
      />
    );
  }

  // If user account is pending approval by administrator
  if (currentUser.status === "pending") {
    return (
      <div className="min-h-screen bg-[#f8f9fc] flex flex-col justify-center items-center p-6 text-zinc-900 font-sans">
        <div className="max-w-md w-full bg-white p-8 rounded-2xl border border-zinc-200/80 shadow-sm text-center space-y-4 animate-in fade-in duration-150">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto shadow-2xs">
            <Clock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-zinc-900 tracking-tight">Account Pending Approval</h2>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Hello <strong className="text-zinc-800">{currentUser.name}</strong>, your account has been registered as a <strong>Member</strong> and is awaiting administrator review and approval.
          </p>
          <div className="p-3.5 bg-zinc-50 rounded-xl border border-zinc-200/70 text-[11px] text-zinc-600 text-left space-y-1.5">
            <div><span className="font-semibold text-zinc-800">Email:</span> {currentUser.email}</div>
            <div><span className="font-semibold text-zinc-800">Role:</span> Member (Default)</div>
            <div><span className="font-semibold text-zinc-800">Status:</span> Under Review by Admin</div>
          </div>
          <p className="text-[11px] text-zinc-400">
            Once an administrator approves your account, you will have access to the workspace.
          </p>
          <div className="pt-2 flex gap-2">
            <button
              onClick={handleSignOut}
              className="flex-1 py-2 px-3 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 rounded-lg border border-zinc-200 transition-colors"
            >
              Sign Out
            </button>
            <button
              onClick={() => window.location.reload()}
              className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors"
            >
              Check Status
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f9fc] text-slate-900 flex flex-col font-sans">
      {/* Top Header */}
      <Header
        currentUser={currentUser}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onSignOut={handleSignOut}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex-1 w-full">
        {/* Member View: Placeholder Screen as requested */}
        {currentUser.role === "member" && (
          <div className="bg-white rounded-2xl border border-zinc-200/80 p-12 text-center max-w-xl mx-auto shadow-xs my-8 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-zinc-100 text-zinc-600 flex items-center justify-center mx-auto border border-zinc-200/80 shadow-2xs">
              <Construction className="w-8 h-8 text-zinc-700" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-zinc-900 tracking-tight">
                Members Portal In Progress
              </h2>
              <p className="text-xs text-zinc-500 leading-relaxed max-w-md mx-auto">
                Members portal and its functionality is currently in progress and under development.
              </p>
            </div>
            <div className="pt-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-[11px] font-medium text-zinc-600">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>Account Approved • Role: Standard Member</span>
              </div>
            </div>
          </div>
        )}

        {/* Tier Quota Allowance Ribbon (Only shown if FEATURE_FLAGS.ENABLE_QUOTA_LIMITS is true) */}
        {FEATURE_FLAGS.ENABLE_QUOTA_LIMITS && currentUser.role === "admin" && (
          <UserQuotaCard
            user={currentUser}
            onResetQuota={() => handleResetQuota(currentUser.id)}
          />
        )}

        {/* Manager Portal: Assigned Team Members & Detail */}
        {activeTab === "manager-team" && currentUser.role === "manager" && (
          <ManagerPortalView
            currentManager={currentUser}
            allUsers={users}
            leads={leads}
            userActions={userActions}
            notes={notes}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
          />
        )}

        {/* Lead Directory (Only for Admins & Managers) */}
        {activeTab === "leads" && currentUser.role !== "member" && (
          <LeadTable
            leads={leads}
            currentUser={currentUser}
            allUsers={users}
            userActions={userActions}
            notes={notes}
            onMarkAsUsed={handleMarkLeadAsUsed}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
            onAssignLead={handleAssignLeadToRep}
          />
        )}

        {activeTab === "admin-users" && currentUser.role === "admin" && (
          <AdminUsersView
            users={users}
            onRefreshUsers={loadDashboardData}
          />
        )}

        {activeTab === "admin-audit" && currentUser.role === "admin" && (
          <AdminAuditView
            userActions={userActions}
            leads={leads}
            currentUser={currentUser}
            notes={notes}
            onOpenEvidence={(lead) => setEvidenceLead(lead)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === "admin-scraper" && currentUser.role === "admin" && (
          <AdminScraperView onAddScrapedLeads={handleAddScrapedLeads} />
        )}

        {activeTab === "admin-suppression" && currentUser.role === "admin" && (
          <AdminSuppressionView
            suppressions={suppressions}
            onAddSuppression={handleAddSuppression}
            onRemoveSuppression={handleRemoveSuppression}
          />
        )}
      </main>

      {/* Interactive Evidence Drawer - Restricted to Admin Only */}
      {currentUser.role === "admin" && (
        <LeadDetailDrawer lead={evidenceLead} onClose={() => setEvidenceLead(null)} />
      )}

      {/* Footer (AR Shakir / Financy Clean Footer) */}
      <footer className="border-t border-slate-100 bg-white py-8 mt-16 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-slate-800 text-sm tracking-tight">AusLeads<span className="text-indigo-600">.</span></span>
            <span>• Australian Business Register Verified Discovery</span>
          </div>
          <span className="text-slate-400">Spam Act 2003 Compliant • Commercial Electronic Messaging Verified</span>
        </div>
      </footer>
    </div>
  );
}
