import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  Inbox,
  LogIn,
  MailCheck,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { SingleSelectDropdown, type SingleSelectOption } from "../../SingleSelectDropdown";
import { useEscCloseTopmost } from "../../../hooks/useEscClose";
import { useModalScrollLock } from "../../../hooks/useModalScrollLock";
import type { CodexAccount } from "../../../types/codex";
import {
  isEmailDieStatus,
  parseTeamError,
  type BulkMembershipReceipt,
  type BulkReceiptFailure,
  type EmailCheckResult,
  type InviteSubmissionSummary,
  type TeamInvitesPage,
  type TeamMember,
  type TeamOverview,
  type TeamProbeResult,
  type TeamUsersPage,
} from "../../../types/codexTeam";
import {
  acceptAllCodexTeamRequests,
  acceptCodexTeamRequest,
  bulkRemoveCodexTeamMembers,
  cancelCodexTeamEmailCheck,
  cancelCodexTeamInvite,
  changeCodexTeamRole,
  changeCodexTeamSeat,
  checkCodexTeamEmails,
  clearCodexTeamCache,
  clearCodexTeamWebSession,
  exportCodexTeamCsv,
  fetchCodexTeamBulkStatus,
  fetchCodexTeamInvites,
  fetchCodexTeamJoinRequests,
  fetchCodexTeamMembers,
  fetchCodexTeamOverview,
  inviteCodexTeamMembers,
  listenCodexTeamEmailProgress,
  probeCodexTeam,
  probeCodexTeamEmailNetwork,
  removeCodexTeamMember,
  resendCodexTeamInvite,
  startCodexTeamWebSession,
} from "../../../services/codexTeamService";
import {
  CodexTeamActionConfirmModal,
  CodexTeamFirstUseWarning,
  CodexTeamInviteDialog,
  CodexTeamMemberDetailDrawer,
  CodexTeamRemoveDialog,
  formatEmailStatusMeta,
  formatRoleLabel,
  formatSeatLabel,
  formatVnTime,
  type TeamActionConfirmConfig,
} from "./CodexTeamDialogs";
import "../../../styles/pages/codex-team-members.css";
import { toast, toastKindFromTone } from "../../../utils/toast";

type ActiveTab = "members" | "invites" | "requests";
type EmailFilter = "all" | "live" | "die" | "unknown" | "unchecked";

interface ToastItem {
  id: number;
  tone: "success" | "warning" | "error";
  text: string;
}

const WARNING_ACK_KEY = "amd_codex_team_warning_ack_v1";
const PAGE_SIZE = 25;

const ROLE_FILTER_OPTIONS: SingleSelectOption[] = [
  { value: "all", label: "Mọi vai trò" },
  { value: "account-owner", label: "Owner" },
  { value: "account-admin", label: "Admin" },
  { value: "standard-user", label: "Member" },
];

const SEAT_FILTER_OPTIONS: SingleSelectOption[] = [
  { value: "all", label: "Mọi loại ghế" },
  { value: "default", label: "Standard" },
  { value: "usage_based", label: "Usage-based" },
  { value: "prolite", label: "Premium" },
];

const EMAIL_FILTER_OPTIONS: SingleSelectOption[] = [
  { value: "all", label: "Mọi trạng thái email" },
  { value: "live", label: "🟢 Email Live" },
  { value: "die", label: "🔴 Email Die" },
  { value: "unknown", label: "🟡 Không xác định" },
  { value: "unchecked", label: "⚪ Chưa kiểm" },
];

const INLINE_SEAT_OPTIONS: SingleSelectOption[] = [
  { value: "default", label: "Standard" },
  { value: "usage_based", label: "Usage-based" },
];

function readWarningAck(): boolean {
  try {
    return localStorage.getItem(WARNING_ACK_KEY) === "1";
  } catch {
    return false;
  }
}

function writeWarningAck() {
  try {
    localStorage.setItem(WARNING_ACK_KEY, "1");
  } catch {
    // Ignore storage errors
  }
}

function formatTrialText(member: TeamMember): string {
  if (!member.is_trial) return "—";
  if (member.trial_state && typeof member.trial_state === "object") {
    const obj = member.trial_state as Record<string, unknown>;
    const rawDate = obj.ends_at ?? obj.end_date ?? obj.expires_at;
    if (typeof rawDate === "string") {
      const dt = new Date(rawDate);
      if (!Number.isNaN(dt.getTime())) {
        const dd = String(dt.getDate()).padStart(2, "0");
        const mm = String(dt.getMonth() + 1).padStart(2, "0");
        return `Trial đến ${dd}/${mm}`;
      }
    }
  }
  return "Trial";
}

function formatSourceText(source?: string | null): string {
  switch ((source || "").trim().toLowerCase()) {
    case "invite":
    case "invitation":
      return "Lời mời";
    case "self_serve":
    case "auto_join":
    case "join_request":
      return "Tự tham gia";
    case "scim":
      return "SCIM";
    default:
      return source || "—";
  }
}

export function CodexTeamMembersPanel(props: {
  account: CodexAccount;
  onClose: () => void;
}) {
  const { account, onClose } = props;
  const { t } = useTranslation();

  const [warningAck, setWarningAck] = useState<boolean>(readWarningAck);
  const [activeTab, setActiveTab] = useState<ActiveTab>("members");

  const [probeLoading, setProbeLoading] = useState(true);
  const [probe, setProbe] = useState<TeamProbeResult | null>(null);
  const [webSessionBusy, setWebSessionBusy] = useState(false);

  const [overview, setOverview] = useState<TeamOverview | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Filters & Pagination (debounced search)
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [seatFilter, setSeatFilter] = useState("all");
  const [emailFilter, setEmailFilter] = useState<EmailFilter>("all");
  const [showTechCols, setShowTechCols] = useState(false);
  const [offset, setOffset] = useState(0);

  // Tab data
  const [loadingTab, setLoadingTab] = useState(false);
  const [membersPage, setMembersPage] = useState<TeamUsersPage | null>(null);
  const [invitesPage, setInvitesPage] = useState<TeamInvitesPage | null>(null);
  const [requestsPage, setRequestsPage] = useState<TeamInvitesPage | null>(null);

  // Selection & Detail
  const [selectedEmails, setSelectedEmails] = useState<Set<string>>(new Set());
  const [detailMember, setDetailMember] = useState<TeamMember | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  // Dialogs
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSummary, setInviteSummary] = useState<InviteSubmissionSummary | null>(null);

  const [removeDialog, setRemoveDialog] = useState<{
    mode: "single" | "bulk";
    singleMember?: TeamMember;
    bulkEmails?: string[];
  } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<TeamActionConfirmConfig | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);

  // Bulk progress polling (R6)
  const [activeBulkReceipt, setActiveBulkReceipt] = useState<BulkMembershipReceipt | null>(null);
  const [activeBulkFailures, setActiveBulkFailures] = useState<BulkReceiptFailure[]>([]);

  // Email Live/Die checking (5B)
  const [emailResults, setEmailResults] = useState<Record<string, EmailCheckResult>>({});
  const [emailCheckRunning, setEmailCheckRunning] = useState(false);
  const [emailCheckProgress, setEmailCheckProgress] = useState<{ current: number; total: number } | null>(null);
  const [networkProbeLoading, setNetworkProbeLoading] = useState(false);

  const mountedRef = useRef(true);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const toastTimersRef = useRef<number[]>([]);

  // Dùng toast chung góc phải của app (tự ẩn 2s, chống spam) thay cho toast riêng của bảng.
  const pushToast = useCallback((tone: ToastItem["tone"], text: string) => {
    toast.show(toastKindFromTone(tone, "info"), text);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const hasSubOverlay =
    !warningAck ||
    showInviteDialog ||
    Boolean(removeDialog) ||
    Boolean(detailMember) ||
    Boolean(confirmAction);

  useModalScrollLock(true);
  useEscCloseTopmost(!hasSubOverlay, onClose, panelRef);

  // Debounce search input (300ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Clear RAM page cache, cancel email check & timers on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const id of toastTimersRef.current) window.clearTimeout(id);
      toastTimersRef.current = [];
      void clearCodexTeamCache(account.id);
    };
  }, [account.id]);

  // Listen for email check progress events (cleaned up on unmount)
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenCodexTeamEmailProgress((ev) => {
      if (!mountedRef.current || ev.accountId !== account.id) return;
      if (ev.result) {
        const res = ev.result;
        setEmailResults((prev) => ({
          ...prev,
          [res.email.toLowerCase()]: res,
        }));
      }
      setEmailCheckProgress({ current: ev.current, total: ev.total });
      if (ev.done || ev.cancelled) {
        setEmailCheckRunning(false);
      }
    }).then((fn) => {
      if (mountedRef.current) unlisten = fn;
      else fn();
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [account.id]);

  const loadOverviewAndProbe = useCallback(async () => {
    setProbeLoading(true);
    setBannerError(null);
    try {
      const p = await probeCodexTeam(account.id);
      if (!mountedRef.current) return;
      setProbe(p);
      if (p.ok) {
        const ov = await fetchCodexTeamOverview(account.id);
        if (!mountedRef.current) return;
        setOverview(ov);
      } else {
        setOverview(null);
        if (p.errorMessage) setBannerError(p.errorMessage);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setBannerError(parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setProbeLoading(false);
    }
  }, [account.id]);

  useEffect(() => {
    if (warningAck) {
      void loadOverviewAndProbe();
    }
  }, [warningAck, loadOverviewAndProbe]);

  const loadCurrentTab = useCallback(
    async (forceRefresh = false) => {
      if (!probe?.ok) return;
      setLoadingTab(true);
      setBannerError(null);
      try {
        if (activeTab === "members") {
          const page = await fetchCodexTeamMembers({
            accountId: account.id,
            offset,
            limit: PAGE_SIZE,
            query: debouncedQuery,
            role: roleFilter === "all" ? null : roleFilter,
            seatType: seatFilter === "all" ? null : seatFilter,
            forceRefresh,
          });
          if (!mountedRef.current) return;
          setMembersPage(page);
          setSelectedEmails(new Set());
        } else if (activeTab === "invites") {
          const page = await fetchCodexTeamInvites({
            accountId: account.id,
            offset,
            limit: PAGE_SIZE,
            query: debouncedQuery,
            forceRefresh,
          });
          if (!mountedRef.current) return;
          setInvitesPage(page);
        } else {
          const page = await fetchCodexTeamJoinRequests({
            accountId: account.id,
            offset,
            limit: PAGE_SIZE,
            query: debouncedQuery,
            forceRefresh,
          });
          if (!mountedRef.current) return;
          setRequestsPage(page);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setBannerError(parseTeamError(err).message);
      } finally {
        if (mountedRef.current) setLoadingTab(false);
      }
    },
    [account.id, activeTab, debouncedQuery, offset, probe?.ok, roleFilter, seatFilter],
  );

  useEffect(() => {
    if (warningAck && probe?.ok) {
      void loadCurrentTab(false);
    }
  }, [warningAck, probe?.ok, loadCurrentTab]);

  // Poll R6 bulk receipt every 2s while status is queued/running
  useEffect(() => {
    if (!activeBulkReceipt) return;
    if (activeBulkReceipt.status !== "queued" && activeBulkReceipt.status !== "running") {
      return;
    }
    const submissionId = activeBulkReceipt.submission_id;
    const timer = window.setTimeout(async () => {
      try {
        const next = await fetchCodexTeamBulkStatus(account.id, submissionId, 0);
        if (!mountedRef.current) return;
        let allFailures = [...next.failures];
        let nextOff = next.next_offset;
        while (nextOff != null && nextOff > 0 && nextOff <= 1000 && allFailures.length < 1000) {
          const more = await fetchCodexTeamBulkStatus(account.id, submissionId, nextOff);
          if (!mountedRef.current) return;
          allFailures = [...allFailures, ...more.failures];
          if (more.next_offset == null || more.next_offset <= nextOff) break;
          nextOff = more.next_offset;
        }
        setActiveBulkReceipt(next);
        setActiveBulkFailures(allFailures);
        if (next.status === "completed" || next.status === "failed") {
          pushToast(
            next.status === "completed" ? "success" : "warning",
            `Tác vụ hàng loạt kết thúc (${next.status}): thành công ${next.succeeded}/${next.submitted}.`,
          );
          void loadOverviewAndProbe();
          if (activeTab === "members") {
            void loadCurrentTab(true);
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setBannerError(parseTeamError(err).message);
        }
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [account.id, activeBulkReceipt, activeTab, loadCurrentTab, loadOverviewAndProbe, pushToast]);

  const handleStartWebSession = async () => {
    setWebSessionBusy(true);
    setBannerError(null);
    pushToast(
      "warning",
      "Đang mở cửa sổ ChatGPT ẩn danh (chỉ lưu token trong RAM). Hãy đăng nhập và chọn đúng workspace Team...",
    );
    try {
      await startCodexTeamWebSession(account.id);
      if (!mountedRef.current) return;
      pushToast("success", "Đã kết nối phiên Web ChatGPT Team trong RAM.");
      await loadOverviewAndProbe();
    } catch (err) {
      if (mountedRef.current) {
        setBannerError(parseTeamError(err).message);
      }
    } finally {
      if (mountedRef.current) setWebSessionBusy(false);
    }
  };

  const handleClearWebSession = async () => {
    await clearCodexTeamWebSession(account.id);
    pushToast("success", "Đã xóa phiên Web RAM.");
    await loadOverviewAndProbe();
  };

  const handleProbePort25 = async () => {
    setNetworkProbeLoading(true);
    try {
      const res = await probeCodexTeamEmailNetwork(account.id);
      if (mountedRef.current) {
        pushToast(res.port25Reachable ? "success" : "warning", res.message);
      }
    } catch (err) {
      if (mountedRef.current) pushToast("error", parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setNetworkProbeLoading(false);
    }
  };

  const handleCopyEmail = async (email: string) => {
    try {
      await writeText(email);
    } catch {
      void navigator.clipboard?.writeText(email);
    }
    setCopiedEmail(email);
    pushToast("success", `Đã sao chép ${email}`);
    window.setTimeout(() => {
      if (mountedRef.current) setCopiedEmail((curr) => (curr === email ? null : curr));
    }, 1500);
  };

  const handleRunEmailCheck = async (emails: string[], forceRefresh = false) => {
    if (emails.length === 0 || emailCheckRunning) return;
    setEmailCheckRunning(true);
    setEmailCheckProgress({ current: 0, total: emails.length });
    setBannerError(null);
    try {
      const list = await checkCodexTeamEmails(account.id, emails, forceRefresh);
      if (!mountedRef.current) return;
      setEmailResults((prev) => {
        const next = { ...prev };
        for (const item of list) {
          next[item.email.toLowerCase()] = item;
        }
        return next;
      });
      pushToast("success", `Đã hoàn tất kiểm tra ${list.length} email.`);
    } catch (err) {
      if (mountedRef.current) pushToast("error", parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setEmailCheckRunning(false);
    }
  };

  const handleCancelEmailCheck = async () => {
    await cancelCodexTeamEmailCheck(account.id);
    setEmailCheckRunning(false);
    pushToast("warning", "Đã dừng kiểm tra email.");
  };

  const filteredMembers = useMemo(() => {
    const items = membersPage?.items ?? [];
    if (emailFilter === "all") return items;
    return items.filter((m) => {
      const res = emailResults[m.email.toLowerCase()];
      if (emailFilter === "unchecked") return !res;
      if (!res) return false;
      if (emailFilter === "live") return res.status === "live";
      if (emailFilter === "die") return isEmailDieStatus(res.status);
      return res.status === "unknown";
    });
  }, [membersPage?.items, emailFilter, emailResults]);

  const dieMemberEmailsOnPage = useMemo(() => {
    const actorId = overview?.actorUserId;
    return (membersPage?.items ?? [])
      .filter((m) => {
        if (actorId && m.id === actorId) return false;
        if (m.is_scim_managed || m.is_tenant_managed) return false;
        const res = emailResults[m.email.toLowerCase()];
        return isEmailDieStatus(res?.status);
      })
      .map((m) => m.email);
  }, [membersPage?.items, emailResults, overview?.actorUserId]);

  const handleSelectAllDieAndRemove = () => {
    if (dieMemberEmailsOnPage.length === 0) {
      pushToast("warning", "Chưa phát hiện thành viên nào có email Die trên trang hiện tại. Hãy chạy 'Kiểm tra email' trước.");
      return;
    }
    setSelectedEmails(new Set(dieMemberEmailsOnPage));
    setRemoveError(null);
    setRemoveDialog({
      mode: "bulk",
      bulkEmails: dieMemberEmailsOnPage,
    });
  };

  const handleInviteSubmit = async (
    emails: string[],
    role: string,
    seatType: string | null,
  ) => {
    setInviteBusy(true);
    setInviteError(null);
    try {
      const summary = await inviteCodexTeamMembers({
        accountId: account.id,
        emails,
        role,
        seatType,
      });
      if (!mountedRef.current) return;
      setInviteSummary(summary);
      pushToast("success", `Đã gửi lời mời: ${summary.invitedEmails.length} thành công.`);
      void loadOverviewAndProbe();
      void loadCurrentTab(true);
    } catch (err) {
      if (mountedRef.current) setInviteError(parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setInviteBusy(false);
    }
  };

  const openConfirmAction = (cfg: TeamActionConfirmConfig) => {
    setConfirmAction(cfg);
  };

  const requestChangeRole = (member: TeamMember, newRole: string) => {
    if (member.role === newRole) return;
    openConfirmAction({
      title: "Xác nhận đổi vai trò",
      description: `Đổi vai trò của ${member.email} từ ${formatRoleLabel(member.role)} sang ${formatRoleLabel(newRole)}?`,
      tone: "warning",
      confirmLabel: "Đổi vai trò",
      onConfirm: async () => {
        setConfirmBusy(true);
        setActionBusyKey(`role:${member.id}`);
        try {
          await changeCodexTeamRole(account.id, member.id, newRole);
          if (!mountedRef.current) return;
          setConfirmAction(null);
          setDetailMember(null);
          pushToast("success", `Đã cập nhật vai trò của ${member.email} thành ${formatRoleLabel(newRole)}.`);
          await loadCurrentTab(true);
        } catch (err) {
          if (mountedRef.current) pushToast("error", parseTeamError(err).message);
        } finally {
          if (mountedRef.current) {
            setConfirmBusy(false);
            setActionBusyKey(null);
          }
        }
      },
    });
  };

  const requestChangeSeat = (member: TeamMember, newSeat: string) => {
    if ((member.seat_type || "default") === newSeat) return;
    openConfirmAction({
      title: "Xác nhận đổi loại ghế",
      description: `Chuyển loại ghế của ${member.email} sang ${formatSeatLabel(newSeat)}?`,
      tone: "info",
      confirmLabel: "Đổi loại ghế",
      onConfirm: async () => {
        setConfirmBusy(true);
        setActionBusyKey(`seat:${member.id}`);
        try {
          await changeCodexTeamSeat(account.id, member.id, newSeat);
          if (!mountedRef.current) return;
          setConfirmAction(null);
          setDetailMember(null);
          pushToast("success", `Đã đổi loại ghế của ${member.email} sang ${formatSeatLabel(newSeat)}.`);
          void loadOverviewAndProbe();
          await loadCurrentTab(true);
        } catch (err) {
          if (mountedRef.current) pushToast("error", parseTeamError(err).message);
        } finally {
          if (mountedRef.current) {
            setConfirmBusy(false);
            setActionBusyKey(null);
          }
        }
      },
    });
  };

  const handleConfirmRemove = async () => {
    if (!removeDialog) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      if (removeDialog.mode === "single" && removeDialog.singleMember) {
        await removeCodexTeamMember(account.id, removeDialog.singleMember.id);
        if (!mountedRef.current) return;
        pushToast("success", `Đã gỡ thành viên ${removeDialog.singleMember.email}.`);
        setRemoveDialog(null);
        setDetailMember(null);
        void loadOverviewAndProbe();
        await loadCurrentTab(true);
      } else if (removeDialog.mode === "bulk" && removeDialog.bulkEmails?.length) {
        const receipt = await bulkRemoveCodexTeamMembers(account.id, removeDialog.bulkEmails);
        if (!mountedRef.current) return;
        setActiveBulkReceipt(receipt);
        setActiveBulkFailures(receipt.failures || []);
        setRemoveDialog(null);
        setSelectedEmails(new Set());
        setActiveTab("members");
        pushToast("success", `Đã gửi tác vụ gỡ hàng loạt (${receipt.submitted} email). Đang theo dõi tiến độ...`);
      }
    } catch (err) {
      if (mountedRef.current) setRemoveError(parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setRemoveBusy(false);
    }
  };

  const handleResendInvite = async (inviteId: string, email: string) => {
    setActionBusyKey(`resend:${inviteId}`);
    try {
      await resendCodexTeamInvite(account.id, inviteId);
      if (mountedRef.current) pushToast("success", `Đã gửi lại lời mời tới ${email}.`);
    } catch (err) {
      if (mountedRef.current) pushToast("error", parseTeamError(err).message);
    } finally {
      if (mountedRef.current) setActionBusyKey(null);
    }
  };

  const requestCancelInvite = (email: string) => {
    openConfirmAction({
      title: "Xác nhận hủy lời mời / từ chối",
      description: `Bạn chắc chắn muốn hủy lời mời hoặc từ chối yêu cầu tham gia của ${email}?`,
      tone: "danger",
      confirmLabel: "Xác nhận hủy",
      onConfirm: async () => {
        setConfirmBusy(true);
        setActionBusyKey(`cancel:${email}`);
        try {
          await cancelCodexTeamInvite(account.id, email);
          if (!mountedRef.current) return;
          setConfirmAction(null);
          pushToast("success", `Đã hủy lời mời / từ chối ${email}.`);
          await loadCurrentTab(true);
        } catch (err) {
          if (mountedRef.current) pushToast("error", parseTeamError(err).message);
        } finally {
          if (mountedRef.current) {
            setConfirmBusy(false);
            setActionBusyKey(null);
          }
        }
      },
    });
  };

  const requestAcceptRequest = (inviteId: string, email: string) => {
    openConfirmAction({
      title: "Duyệt yêu cầu tham gia",
      description: `Chấp nhận ${email} vào workspace với vai trò Member (ghế Standard)?`,
      tone: "info",
      confirmLabel: "Duyệt vào Team",
      onConfirm: async () => {
        setConfirmBusy(true);
        setActionBusyKey(`accept:${inviteId}`);
        try {
          await acceptCodexTeamRequest(account.id, inviteId, "default");
          if (!mountedRef.current) return;
          setConfirmAction(null);
          pushToast("success", `Đã duyệt yêu cầu tham gia của ${email}.`);
          void loadOverviewAndProbe();
          await loadCurrentTab(true);
        } catch (err) {
          if (mountedRef.current) pushToast("error", parseTeamError(err).message);
        } finally {
          if (mountedRef.current) {
            setConfirmBusy(false);
            setActionBusyKey(null);
          }
        }
      },
    });
  };

  const requestAcceptAllRequests = () => {
    const count = requestsPage?.total ?? requestsPage?.items.length ?? 0;
    openConfirmAction({
      title: "Duyệt tất cả yêu cầu tham gia",
      description: `Bạn sắp duyệt TẤT CẢ (${count}) yêu cầu tham gia đang chờ vào workspace này.`,
      detailNote: "Hãy chắc chắn số ghế còn lại đủ cho toàn bộ danh sách yêu cầu đang chờ.",
      tone: "warning",
      confirmLabel: "Xác nhận duyệt tất cả",
      requireDoubleStep: true,
      onConfirm: async () => {
        setConfirmBusy(true);
        setActionBusyKey("accept_all");
        try {
          await acceptAllCodexTeamRequests(account.id);
          if (!mountedRef.current) return;
          setConfirmAction(null);
          pushToast("success", "Đã duyệt toàn bộ yêu cầu tham gia.");
          void loadOverviewAndProbe();
          await loadCurrentTab(true);
        } catch (err) {
          if (mountedRef.current) pushToast("error", parseTeamError(err).message);
        } finally {
          if (mountedRef.current) {
            setConfirmBusy(false);
            setActionBusyKey(null);
          }
        }
      },
    });
  };

  const handleExportCsv = async () => {
    try {
      if (activeTab === "members") {
        const headers = [
          "Email",
          "VerifiedEmail",
          "Name",
          "Role",
          "SeatType",
          "PendingSeatType",
          "ReclaimableSeatType",
          "IsTrial",
          "CreationSource",
          "IsScimManaged",
          "CreatedTimeVN",
          "ChatGPTStatus",
          "EmailLiveStatus",
          "EmailSmtpCode",
          "EmailReason",
          "UserId",
          "AccountUserId",
        ];
        const rows = filteredMembers.map((m) => {
          const check = emailResults[m.email.toLowerCase()];
          return [
            m.email,
            m.verified_email ?? "",
            m.name ?? "",
            m.role,
            m.seat_type ?? "",
            m.pending_seat_type ?? "",
            m.reclaimable_seat_type ?? "",
            m.is_trial ?? "",
            m.creation_source ?? "",
            m.is_scim_managed,
            formatVnTime(m.created_time),
            m.deactivated_time ? `Deactivated (${formatVnTime(m.deactivated_time)})` : "Active",
            check?.status ?? "unchecked",
            check?.smtpCode ?? "",
            check?.reason ?? "",
            m.id,
            m.account_user_id ?? "",
          ];
        });
        const saved = await exportCodexTeamCsv("codex-team-members.csv", headers, rows);
        if (saved && mountedRef.current) pushToast("success", `Đã xuất CSV: ${saved}`);
      } else if (activeTab === "invites" || activeTab === "requests") {
        const list = (activeTab === "invites" ? invitesPage?.items : requestsPage?.items) ?? [];
        const headers = [
          "Email",
          "Role",
          "SeatType",
          "Status",
          "CreatedTimeVN",
          "IsTrial",
          "EmailLiveStatus",
          "EmailSmtpCode",
          "InviteId",
        ];
        const rows = list.map((item) => {
          const check = emailResults[item.email_address.toLowerCase()];
          return [
            item.email_address,
            item.role,
            item.seat_type || item.current_seat_type || "",
            item.status ?? "",
            formatVnTime(item.created_time),
            item.current_is_trial ?? "",
            check?.status ?? "unchecked",
            check?.smtpCode ?? "",
            item.id,
          ];
        });
        const saved = await exportCodexTeamCsv(`codex-team-${activeTab}.csv`, headers, rows);
        if (saved && mountedRef.current) pushToast("success", `Đã xuất CSV: ${saved}`);
      }
    } catch (err) {
      if (mountedRef.current) pushToast("error", parseTeamError(err).message);
    }
  };

  const capabilities = overview?.capabilities;
  const maxSeats = overview?.seatCounts?.maximum_seats;
  const seatPercent =
    overview && maxSeats && maxSeats > 0
      ? Math.min(100, Math.round((overview.usedSeats / maxSeats) * 100))
      : 0;

  const totalForCurrentTab =
    activeTab === "members"
      ? (membersPage?.total ?? membersPage?.items.length ?? 0)
      : activeTab === "invites"
        ? (invitesPage?.total ?? invitesPage?.items.length ?? 0)
        : (requestsPage?.total ?? requestsPage?.items.length ?? 0);

  const modalContent = (
    <div className="modal-overlay codex-team-overlay" onClick={onClose}>
      <div
        ref={panelRef}
        className="modal-content codex-team-panel"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header codex-team-header">
          <div className="codex-team-header-left">
            <div className="codex-team-header-icon">
              <Users size={19} />
            </div>
            <div>
              <h2>{t("codex.teamMembers.title", "Quản lý thành viên Team")}</h2>
              <div className="codex-team-subtitle">
                <span>{account.account_name || account.email}</span>
                {overview && (
                  <>
                    <span className="codex-team-meta-pill accent">
                      {formatRoleLabel(overview.actorRole)}
                    </span>
                    <span
                      className="codex-team-seat-meter"
                      title={`Standard: ${overview.seatCounts.seat_type_counts.default}, Usage-based: ${overview.seatCounts.seat_type_counts.usage_based}, Premium: ${overview.seatCounts.seat_type_counts.prolite}, Automation: ${overview.seatCounts.seat_type_counts.automation}`}
                    >
                      <span>
                        Ghế: <strong>{overview.usedSeats}</strong>
                        {maxSeats != null ? ` / ${maxSeats}` : ""}
                      </span>
                      {maxSeats != null && maxSeats > 0 && (
                        <span className="codex-team-seat-bar">
                          <span
                            className="codex-team-seat-bar-fill"
                            style={{ width: `${seatPercent}%` }}
                          />
                        </span>
                      )}
                    </span>
                    <span className="codex-team-meta-pill">
                      {overview.tokenSource === "web_session" ? "Phiên Web (RAM)" : "Codex OAuth"}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="codex-team-header-actions">
            <button
              type="button"
              className="btn btn-secondary compact"
              onClick={() => void handleProbePort25()}
              disabled={networkProbeLoading}
              title="Kiểm tra khả năng mở cổng 25 để kiểm tra email live/die (không hỏi email nào)"
            >
              <Globe size={14} />
              {networkProbeLoading ? "Đang kiểm..." : "Kiểm cổng 25"}
            </button>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Inline Action Messages — đồng bộ chuẩn .action-message toàn ứng dụng */}
        {toasts.length > 0 && (
          <div className="codex-team-notice-stack" role="status" aria-live="polite">
            {toasts.map((item) => (
              <div key={item.id} className={`action-message ${item.tone}`}>
                <span className="action-message-icon" aria-hidden="true">
                  {item.tone === "success" ? (
                    <CheckCircle2 size={15} />
                  ) : item.tone === "warning" ? (
                    <AlertTriangle size={15} />
                  ) : (
                    <ShieldAlert size={15} />
                  )}
                </span>
                <span className="action-message-text">{item.text}</span>
                <button
                  type="button"
                  className="action-message-close"
                  onClick={() => dismissToast(item.id)}
                  aria-label="Đóng thông báo"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Persistent Callouts */}
        {bannerError && (
          <div className="codex-team-callout err" role="alert">
            <div className="codex-team-callout-main">
              <ShieldAlert size={15} />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              className="codex-team-toast-close"
              onClick={() => setBannerError(null)}
              aria-label="Đóng"
            >
              <X size={13} />
            </button>
          </div>
        )}
        {overview && !overview.capabilities.mutationsEnabledByConfig && (
          <div className="codex-team-callout warn">
            <div className="codex-team-callout-main">
              <AlertTriangle size={15} />
              <span>Chế độ chỉ đọc: thao tác thay đổi thành viên đang tạm tắt qua remote-config.</span>
            </div>
          </div>
        )}
        {overview?.capabilities.mutationsLockedBySchema && (
          <div className="codex-team-callout err">
            <div className="codex-team-callout-main">
              <ShieldAlert size={15} />
              <span>Đã khóa thao tác thay đổi trong phiên này do phản hồi từ OpenAI không khớp schema an toàn.</span>
            </div>
          </div>
        )}

        {/* Option B Fallback Banner */}
        {!probeLoading && probe && !probe.ok && probe.needsWebSession && (
          <div className="codex-team-option-b-card">
            <p style={{ margin: 0 }}>
              Token OAuth của Codex không được endpoint quản trị Team chấp nhận. Bạn có thể dùng{" "}
              <strong>Phương án B</strong>: tự đăng nhập <code>chatgpt.com</code> trong cửa sổ ẩn danh — token chỉ giữ trong RAM (không lưu đĩa).
            </p>
            <div className="codex-team-option-b-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={webSessionBusy}
                onClick={() => void handleStartWebSession()}
              >
                <LogIn size={14} />
                {webSessionBusy ? "Đang chờ đăng nhập..." : "Đăng nhập phiên Web Team (RAM)"}
              </button>
            </div>
          </div>
        )}

        {/* Tabs */}
        {probe?.ok && (
          <>
            <div className="codex-team-tabs-row">
              <div className="modal-tabs">
                <button
                  type="button"
                  className={`modal-tab codex-team-tab ${activeTab === "members" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("members");
                    setOffset(0);
                  }}
                >
                  <Users size={14} /> Thành viên
                  {membersPage?.total != null && (
                    <span className="codex-team-tab-count">{membersPage.total}</span>
                  )}
                </button>
                <button
                  type="button"
                  className={`modal-tab codex-team-tab ${activeTab === "invites" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("invites");
                    setOffset(0);
                  }}
                >
                  <Send size={14} /> Lời mời
                  {invitesPage?.total != null && (
                    <span className="codex-team-tab-count">{invitesPage.total}</span>
                  )}
                </button>
                <button
                  type="button"
                  className={`modal-tab codex-team-tab ${activeTab === "requests" ? "active" : ""}`}
                  onClick={() => {
                    setActiveTab("requests");
                    setOffset(0);
                  }}
                >
                  <Inbox size={14} /> Yêu cầu tham gia
                  {requestsPage?.total != null && (
                    <span className="codex-team-tab-count">{requestsPage.total}</span>
                  )}
                </button>
              </div>

              <div className="codex-team-tabs-right">
                {overview?.tokenSource === "web_session" && (
                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void handleClearWebSession()}
                    title="Xóa token phiên web khỏi RAM"
                  >
                    Đăng xuất phiên RAM
                  </button>
                )}
                {capabilities?.canInvite && (
                  <button
                    type="button"
                    className="btn btn-primary compact"
                    onClick={() => {
                      setInviteSummary(null);
                      setInviteError(null);
                      setShowInviteDialog(true);
                    }}
                  >
                    <UserPlus size={14} /> Mời thành viên
                  </button>
                )}
              </div>
            </div>

            {/* Toolbar with SingleSelectDropdown */}
            <div className="codex-team-toolbar">
                <div className="codex-team-search-wrap">
                  <Search size={14} />
                  <input
                    type="text"
                    className="codex-team-search-input"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Tìm theo email hoặc tên..."
                  />
                </div>

                {activeTab === "members" && (
                  <>
                    <SingleSelectDropdown
                      className="codex-team-filter-dropdown"
                      variant="compact"
                      ariaLabel="Lọc theo vai trò"
                      value={roleFilter}
                      options={ROLE_FILTER_OPTIONS}
                      onChange={(val) => {
                        setRoleFilter(val);
                        setOffset(0);
                      }}
                    />
                    <SingleSelectDropdown
                      className="codex-team-filter-dropdown"
                      variant="compact"
                      ariaLabel="Lọc theo loại ghế"
                      value={seatFilter}
                      options={SEAT_FILTER_OPTIONS}
                      onChange={(val) => {
                        setSeatFilter(val);
                        setOffset(0);
                      }}
                    />
                    <SingleSelectDropdown
                      className="codex-team-filter-dropdown codex-team-filter-dropdown--wide"
                      variant="compact"
                      ariaLabel="Lọc theo trạng thái email"
                      value={emailFilter}
                      options={EMAIL_FILTER_OPTIONS}
                      onChange={(val) => setEmailFilter(val as EmailFilter)}
                    />
                    <label className="codex-team-checkbox-label">
                      <input
                        type="checkbox"
                        checked={showTechCols}
                        onChange={(e) => setShowTechCols(e.target.checked)}
                      />
                      Hiện cột kỹ thuật
                    </label>
                  </>
                )}

                <div className="codex-team-toolbar-actions">
                  {emailCheckRunning ? (
                    <button
                      type="button"
                      className="btn btn-danger compact"
                      onClick={() => void handleCancelEmailCheck()}
                    >
                      <Square size={12} /> Dừng ({emailCheckProgress?.current ?? 0}/
                      {emailCheckProgress?.total ?? 0})
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary compact"
                      onClick={() => {
                        const emails =
                          activeTab === "members"
                            ? selectedEmails.size > 0
                              ? Array.from(selectedEmails)
                              : filteredMembers.map((m) => m.email)
                            : ((activeTab === "invites" ? invitesPage?.items : requestsPage?.items) ??
                              []).map((i) => i.email_address);
                        void handleRunEmailCheck(emails, false);
                      }}
                      title="Kiểm tra email live/die qua DNS MX + SMTP RCPT (tối đa 1 email / 3 giây, không gửi thư)"
                    >
                      <MailCheck size={14} /> Kiểm tra email
                    </button>
                  )}

                  {activeTab === "members" && capabilities?.canBulkRemove && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary compact"
                        onClick={handleSelectAllDieAndRemove}
                        disabled={dieMemberEmailsOnPage.length === 0}
                        title="Đưa tất cả email Die trên trang hiện tại vào hộp thoại gỡ hàng loạt"
                      >
                        Chọn tất cả email Die ({dieMemberEmailsOnPage.length})
                      </button>
                      {selectedEmails.size > 0 && (
                        <button
                          type="button"
                          className="btn btn-danger compact"
                          onClick={() => {
                            setRemoveError(null);
                            setRemoveDialog({
                              mode: "bulk",
                              bulkEmails: Array.from(selectedEmails),
                            });
                          }}
                        >
                          <Trash2 size={13} /> Gỡ đã chọn ({selectedEmails.size})
                        </button>
                      )}
                    </>
                  )}

                  {activeTab === "requests" && capabilities?.canAcceptRequests && (
                    <button
                      type="button"
                      className="btn btn-primary compact"
                      disabled={
                        actionBusyKey === "accept_all" || (requestsPage?.items.length ?? 0) === 0
                      }
                      onClick={requestAcceptAllRequests}
                    >
                      <CheckCheck size={14} /> Duyệt tất cả
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void handleExportCsv()}
                    title="Xuất danh sách đang hiển thị ra tệp CSV do bạn chọn"
                  >
                    <Download size={14} /> Xuất CSV
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    disabled={loadingTab}
                    onClick={() => {
                      void loadOverviewAndProbe();
                      void loadCurrentTab(true);
                    }}
                    title="Làm mới dữ liệu"
                  >
                    <RefreshCw size={14} className={loadingTab ? "loading-spinner" : ""} />
                  </button>
                </div>
              </div>

            {/* Tab Content */}
            <div className="codex-team-body">
              {activeTab === "members" && activeBulkReceipt && (
                <div className="codex-team-bulk-card">
                  <div className="codex-team-bulk-head">
                    <strong>
                      Tác vụ {activeBulkReceipt.operation === "remove" ? "Gỡ hàng loạt" : "Mời hàng loạt"} ·{" "}
                      <code>{activeBulkReceipt.submission_id}</code>
                    </strong>
                    <span className="codex-team-role-pill">{activeBulkReceipt.status}</span>
                  </div>
                  <div className="codex-team-bulk-stats">
                    <span>Tổng gửi: {activeBulkReceipt.submitted}</span>
                    <span className="ok">Thành công: {activeBulkReceipt.succeeded}</span>
                    <span>Bỏ qua: {activeBulkReceipt.skipped}</span>
                    <span className="err">Lỗi: {activeBulkReceipt.failed}</span>
                    <span>Chưa rõ: {activeBulkReceipt.unknown}</span>
                    <span>Đang xử lý: {activeBulkReceipt.pending}</span>
                  </div>
                  {activeBulkFailures.length > 0 && (
                    <div className="codex-team-bulk-failures">
                      <strong>Danh sách lỗi ({activeBulkFailures.length}):</strong>
                      <ul>
                        {activeBulkFailures.map((f, idx) => (
                          <li key={`${f.email_address}-${idx}`}>
                            <code>{f.email_address}</code> — {f.outcome} ({f.reason})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {loadingTab && (
                <div className="codex-team-loading">
                  <RefreshCw size={18} className="loading-spinner" /> Đang tải dữ liệu...
                </div>
              )}

              {/* MEMBERS TAB */}
              {!loadingTab && activeTab === "members" && (
                <div className="codex-team-table-wrap">
                  <table className="codex-team-table">
                    <thead>
                      <tr>
                        {capabilities?.canBulkRemove && <th style={{ width: 32 }} />}
                        <th>Email</th>
                        <th>Tên</th>
                        <th>Vai trò</th>
                        <th>Loại ghế</th>
                        <th>Dùng thử</th>
                        <th>Nguồn vào</th>
                        <th>Ngày vào (VN)</th>
                        <th>Trạng thái (ChatGPT / Email)</th>
                        {showTechCols && <th>ID kỹ thuật</th>}
                        <th style={{ width: 76 }}>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMembers.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              (capabilities?.canBulkRemove ? 1 : 0) + 9 + (showTechCols ? 1 : 0)
                            }
                            className="codex-team-empty"
                          >
                            Không có thành viên nào khớp bộ lọc.
                          </td>
                        </tr>
                      ) : (
                        filteredMembers.map((m) => {
                          const isSelf =
                            Boolean(overview?.actorUserId) && m.id === overview?.actorUserId;
                          const managedLock = m.is_scim_managed || m.is_tenant_managed;
                          const check = emailResults[m.email.toLowerCase()];
                          const emailMeta = formatEmailStatusMeta(check);
                          const selectable = !isSelf && !managedLock;
                          const isChecked = selectedEmails.has(m.email);
                          const rowRoleOptions: SingleSelectOption[] =
                            m.role === "account-owner"
                              ? [
                                  { value: "standard-user", label: "Member" },
                                  { value: "account-admin", label: "Admin" },
                                  { value: "account-owner", label: "Owner" },
                                ]
                              : [
                                  { value: "standard-user", label: "Member" },
                                  { value: "account-admin", label: "Admin" },
                                ];

                          return (
                            <tr
                              key={m.id || m.email}
                              className="codex-team-row"
                              onClick={() => setDetailMember(m)}
                            >
                              {capabilities?.canBulkRemove && (
                                <td onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    disabled={!selectable}
                                    checked={isChecked}
                                    onChange={(e) => {
                                      setSelectedEmails((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(m.email);
                                        else next.delete(m.email);
                                        return next;
                                      });
                                    }}
                                  />
                                </td>
                              )}
                              <td>
                                <div className="codex-team-email-cell">
                                  <span className="codex-team-email-text">{m.email || "—"}</span>
                                  <button
                                    type="button"
                                    className="codex-team-icon-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleCopyEmail(m.email);
                                    }}
                                    title="Sao chép email"
                                  >
                                    {copiedEmail === m.email ? (
                                      <Check size={12} />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>
                                </div>
                                {m.verified_email === false && (
                                  <span className="codex-team-mini-badge warn">Chưa xác minh</span>
                                )}
                              </td>
                              <td>{m.name || "—"}</td>
                              <td onClick={(e) => e.stopPropagation()}>
                                {capabilities?.canChangeRole && !managedLock && !isSelf ? (
                                  <SingleSelectDropdown
                                    className="codex-team-inline-dropdown"
                                    variant="compact"
                                    ariaLabel={`Đổi vai trò cho ${m.email}`}
                                    disabled={actionBusyKey === `role:${m.id}`}
                                    value={m.role}
                                    options={rowRoleOptions}
                                    onChange={(val) => requestChangeRole(m, val)}
                                  />
                                ) : (
                                  <span className="codex-team-role-pill">
                                    {formatRoleLabel(m.role)}
                                    {isSelf ? " (Bạn)" : ""}
                                  </span>
                                )}
                              </td>
                              <td onClick={(e) => e.stopPropagation()}>
                                {capabilities?.canChangeSeat &&
                                !managedLock &&
                                m.seat_type !== "prolite" ? (
                                  <SingleSelectDropdown
                                    className="codex-team-inline-dropdown"
                                    variant="compact"
                                    ariaLabel={`Đổi ghế cho ${m.email}`}
                                    disabled={actionBusyKey === `seat:${m.id}`}
                                    value={m.seat_type || "default"}
                                    options={INLINE_SEAT_OPTIONS}
                                    onChange={(val) => requestChangeSeat(m, val)}
                                  />
                                ) : (
                                  <span>{formatSeatLabel(m.seat_type)}</span>
                                )}
                                {m.pending_seat_type && (
                                  <div className="codex-team-subtext">
                                    → {formatSeatLabel(m.pending_seat_type)} (đang chờ)
                                  </div>
                                )}
                                {m.reclaimable_seat_type && (
                                  <span className="codex-team-mini-badge info">Ghế thu hồi được</span>
                                )}
                              </td>
                              <td>{formatTrialText(m)}</td>
                              <td>
                                <div>{formatSourceText(m.creation_source)}</div>
                                {managedLock && (
                                  <span className="codex-team-mini-badge warn">Quản lý bởi SCIM</span>
                                )}
                              </td>
                              <td className="codex-team-nowrap">{formatVnTime(m.created_time)}</td>
                              <td>
                                <div className="codex-team-status-stack">
                                  <span
                                    className={`codex-team-chatgpt-pill ${m.deactivated_time ? "off" : "on"}`}
                                  >
                                    ChatGPT:{" "}
                                    {m.deactivated_time
                                      ? `Vô hiệu hóa (${formatVnTime(m.deactivated_time)})`
                                      : "Hoạt động"}
                                  </span>
                                  <span
                                    className={`codex-team-email-pill ${emailMeta.badgeClass}`}
                                    title={emailMeta.tooltip}
                                  >
                                    {emailMeta.label}
                                  </span>
                                </div>
                              </td>
                              {showTechCols && (
                                <td>
                                  <code>{m.id || "—"}</code>
                                  <div className="codex-team-subtext">
                                    <code>{m.account_user_id || "—"}</code>
                                  </div>
                                </td>
                              )}
                              <td onClick={(e) => e.stopPropagation()}>
                                <div className="codex-team-row-actions">
                                  <button
                                    type="button"
                                    className="codex-team-icon-btn"
                                    disabled={emailCheckRunning}
                                    onClick={() => void handleRunEmailCheck([m.email], true)}
                                    title="Kiểm tra email này"
                                  >
                                    <MailCheck size={14} />
                                  </button>
                                  {capabilities?.canRemoveMember && !managedLock && !isSelf && (
                                    <button
                                      type="button"
                                      className="codex-team-icon-btn danger"
                                      onClick={() => {
                                        setRemoveError(null);
                                        setRemoveDialog({ mode: "single", singleMember: m });
                                      }}
                                      title="Gỡ thành viên"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* INVITES TAB */}
              {!loadingTab && activeTab === "invites" && (
                <div className="codex-team-table-wrap">
                  <table className="codex-team-table">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Vai trò</th>
                        <th>Loại ghế</th>
                        <th>Trạng thái</th>
                        <th>Ngày tạo (VN)</th>
                        <th>Dùng thử</th>
                        <th>Gmail / Email</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(invitesPage?.items.length ?? 0) === 0 ? (
                        <tr>
                          <td colSpan={8} className="codex-team-empty">
                            Không có lời mời nào đang chờ.
                          </td>
                        </tr>
                      ) : (
                        invitesPage!.items.map((inv) => {
                          const emailMeta = formatEmailStatusMeta(
                            emailResults[inv.email_address.toLowerCase()],
                          );
                          return (
                            <tr key={inv.id || inv.email_address}>
                              <td><strong>{inv.email_address}</strong></td>
                              <td><span className="codex-team-role-pill">{formatRoleLabel(inv.role)}</span></td>
                              <td>{formatSeatLabel(inv.seat_type || inv.current_seat_type)}</td>
                              <td>{inv.status || "pending"}</td>
                              <td className="codex-team-nowrap">{formatVnTime(inv.created_time)}</td>
                              <td>{inv.current_is_trial ? "Trial" : "—"}</td>
                              <td>
                                <span
                                  className={`codex-team-email-pill ${emailMeta.badgeClass}`}
                                  title={emailMeta.tooltip}
                                >
                                  {emailMeta.label}
                                </span>
                              </td>
                              <td>
                                <div className="codex-team-row-actions">
                                  <button
                                    type="button"
                                    className="codex-team-icon-btn"
                                    disabled={emailCheckRunning}
                                    onClick={() =>
                                      void handleRunEmailCheck([inv.email_address], true)
                                    }
                                    title="Kiểm tra email"
                                  >
                                    <MailCheck size={14} />
                                  </button>
                                  {capabilities?.canResendInvite && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary compact"
                                      disabled={actionBusyKey === `resend:${inv.id}`}
                                      onClick={() =>
                                        void handleResendInvite(inv.id, inv.email_address)
                                      }
                                    >
                                      Gửi lại
                                    </button>
                                  )}
                                  {capabilities?.canCancelInvite && (
                                    <button
                                      type="button"
                                      className="btn btn-danger compact"
                                      disabled={actionBusyKey === `cancel:${inv.email_address}`}
                                      onClick={() => requestCancelInvite(inv.email_address)}
                                    >
                                      Hủy
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* JOIN REQUESTS TAB */}
              {!loadingTab && activeTab === "requests" && (
                <div className="codex-team-table-wrap">
                  <table className="codex-team-table">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Người yêu cầu</th>
                        <th>Loại ghế</th>
                        <th>Trạng thái</th>
                        <th>Ngày tạo (VN)</th>
                        <th>Gmail / Email</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(requestsPage?.items.length ?? 0) === 0 ? (
                        <tr>
                          <td colSpan={7} className="codex-team-empty">
                            Không có yêu cầu tham gia nào đang chờ.
                          </td>
                        </tr>
                      ) : (
                        requestsPage!.items.map((req) => {
                          const emailMeta = formatEmailStatusMeta(
                            emailResults[req.email_address.toLowerCase()],
                          );
                          return (
                            <tr key={req.id || req.email_address}>
                              <td><strong>{req.email_address}</strong></td>
                              <td>{req.account_user_name || "—"}</td>
                              <td>{formatSeatLabel(req.seat_type || req.current_seat_type)}</td>
                              <td>{req.status || "pending"}</td>
                              <td className="codex-team-nowrap">{formatVnTime(req.created_time)}</td>
                              <td>
                                <span
                                  className={`codex-team-email-pill ${emailMeta.badgeClass}`}
                                  title={emailMeta.tooltip}
                                >
                                  {emailMeta.label}
                                </span>
                              </td>
                              <td>
                                <div className="codex-team-row-actions">
                                  {capabilities?.canAcceptRequests && (
                                    <button
                                      type="button"
                                      className="btn btn-primary compact"
                                      disabled={actionBusyKey === `accept:${req.id}`}
                                      onClick={() =>
                                        requestAcceptRequest(req.id, req.email_address)
                                      }
                                    >
                                      Duyệt
                                    </button>
                                  )}
                                  {capabilities?.canCancelInvite && (
                                    <button
                                      type="button"
                                      className="btn btn-danger compact"
                                      disabled={actionBusyKey === `cancel:${req.email_address}`}
                                      onClick={() => requestCancelInvite(req.email_address)}
                                    >
                                      Từ chối
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Pagination Footer */}
            <div className="codex-team-footer">
              <span>
                Hiển thị {totalForCurrentTab === 0 ? 0 : offset + 1}–
                {Math.min(offset + PAGE_SIZE, totalForCurrentTab)} / {totalForCurrentTab}
              </span>
              <div className="codex-team-pagination">
                <button
                  type="button"
                  className="btn btn-secondary compact"
                  disabled={offset === 0 || loadingTab}
                  onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  className="btn btn-secondary compact"
                  disabled={offset + PAGE_SIZE >= totalForCurrentTab || loadingTab}
                  onClick={() => setOffset((o) => o + PAGE_SIZE)}
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}

        {/* First-use Warning Modal */}
        {!warningAck && (
          <CodexTeamFirstUseWarning
            onAcknowledge={() => {
              writeWarningAck();
              setWarningAck(true);
            }}
            onClose={onClose}
          />
        )}

        {/* Invite Dialog */}
        {showInviteDialog && capabilities && (
          <CodexTeamInviteDialog
            capabilities={capabilities}
            busy={inviteBusy}
            error={inviteError}
            summary={inviteSummary}
            onSubmit={handleInviteSubmit}
            onClose={() => setShowInviteDialog(false)}
          />
        )}

        {/* Remove Confirm Dialog */}
        {removeDialog && (
          <CodexTeamRemoveDialog
            mode={removeDialog.mode}
            singleMember={removeDialog.singleMember}
            bulkEmails={removeDialog.bulkEmails}
            busy={removeBusy}
            error={removeError}
            onConfirm={handleConfirmRemove}
            onClose={() => setRemoveDialog(null)}
          />
        )}

        {/* Member Detail Drawer */}
        {detailMember && capabilities && (
          <CodexTeamMemberDetailDrawer
            member={detailMember}
            emailCheck={emailResults[detailMember.email.toLowerCase()]}
            capabilities={capabilities}
            isSelf={Boolean(overview?.actorUserId) && detailMember.id === overview?.actorUserId}
            checkingEmail={emailCheckRunning}
            onCopyEmail={(em) => void handleCopyEmail(em)}
            onCheckEmail={(em) => void handleRunEmailCheck([em], true)}
            onChangeRole={requestChangeRole}
            onChangeSeat={requestChangeSeat}
            onRemove={(m) => {
              setRemoveError(null);
              setRemoveDialog({ mode: "single", singleMember: m });
            }}
            onClose={() => setDetailMember(null)}
          />
        )}

        {/* In-App Confirmation Modal (replaces native OS MessageBox) */}
        {confirmAction && (
          <CodexTeamActionConfirmModal
            config={confirmAction}
            busy={confirmBusy}
            onClose={() => setConfirmAction(null)}
          />
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
