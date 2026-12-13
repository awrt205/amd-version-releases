import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  FileUp,
  Info,
  Lock,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import {
  cancelPlatformJ2TeamCookieImport,
  deletePlatformSavedJ2TeamCookies,
  getPlatformCookieSupport,
  importPlatformJ2TeamCookies,
  listPlatformSavedJ2TeamCookies,
  listenPlatformJ2TeamCookieProgress,
  parsePlatformCookieError,
  refreshPlatformFromSavedJ2TeamCookies,
  type PlatformCookieBatchResult,
  type PlatformCookieImportItemResult,
  type PlatformCookieSupportInfo,
  type PlatformSavedCookieMeta,
  type SupportedCookiePlatform,
} from "../services/platformCookieImportService";
import "../styles/components/j2team-cookie-import.css";

interface PlatformGuideConfig {
  label: string;
  supported: boolean;
  siteUrl: string;
  domainLabel: string;
  requiredCookieHint: string;
  placeholder: string;
  unsupportedReason?: string;
  recommendedTab: string;
  recommendedTabLabel?: string;
}

const PLATFORM_GUIDES: Record<SupportedCookiePlatform, PlatformGuideConfig> = {
  cursor: {
    label: "Cursor",
    supported: true,
    siteUrl: "https://cursor.com/dashboard",
    domainLabel: "cursor.com",
    requiredCookieHint: "WorkosCursorSessionToken",
    placeholder:
      'Dán JSON xuất từ J2TEAM Cookies tại đây (không đặt mật khẩu): {"url":"https://cursor.com/","cookies":[...]}',
    recommendedTab: "j2team",
  },
  claude: {
    label: "Claude",
    supported: true,
    siteUrl: "https://claude.ai/",
    domainLabel: "claude.ai",
    requiredCookieHint: "sessionKey",
    placeholder:
      'Dán JSON xuất từ J2TEAM Cookies tại đây (không đặt mật khẩu): {"url":"https://claude.ai/","cookies":[...]}',
    recommendedTab: "j2team",
  },
  muse: {
    label: "Muse",
    supported: true,
    siteUrl: "https://muse.ai/",
    domainLabel: "muse.ai",
    requiredCookieHint: "Cookie phiên muse.ai (đã đăng nhập, status=assigned)",
    placeholder:
      'Dán JSON xuất từ J2TEAM Cookies tại đây (không đặt mật khẩu): {"url":"https://muse.ai/","cookies":[...]}',
    recommendedTab: "j2team",
  },
  antigravity: {
    label: "Antigravity",
    supported: false,
    siteUrl: "https://antigravity.google/",
    domainLabel: "antigravity.google",
    requiredCookieHint: "Google OAuth refresh_token",
    placeholder: "Antigravity chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Antigravity xác thực qua Google OAuth Desktop (refresh_token), không hỗ trợ chuyển đổi trực tiếp từ cookie trình duyệt J2TEAM.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  antigravity_ide: {
    label: "Antigravity IDE",
    supported: false,
    siteUrl: "https://antigravity.google/",
    domainLabel: "antigravity.google",
    requiredCookieHint: "Google OAuth refresh_token",
    placeholder: "Antigravity IDE chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Antigravity IDE xác thực qua Google OAuth Desktop (refresh_token), không hỗ trợ chuyển đổi trực tiếp từ cookie trình duyệt J2TEAM.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  gemini: {
    label: "Gemini",
    supported: false,
    siteUrl: "https://gemini.google.com/",
    domainLabel: "gemini.google.com",
    requiredCookieHint: "OAuth PKCE / hồ sơ Chromium cục bộ",
    placeholder: "Gemini chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Gemini Desktop dùng OAuth PKCE / hồ sơ Chromium gắn khóa thiết bị (DPAPI + DBSC), không thể nhập phiên chỉ từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  github_copilot: {
    label: "GitHub Copilot",
    supported: false,
    siteUrl: "https://github.com/login/device",
    domainLabel: "github.com",
    requiredCookieHint: "GitHub Device OAuth token (ghu_)",
    placeholder: "GitHub Copilot chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "GitHub Copilot xác thực bằng Device OAuth (token ghu_), không sử dụng cookie đăng nhập trình duyệt.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  windsurf: {
    label: "Windsurf",
    supported: false,
    siteUrl: "https://windsurf.com/",
    domainLabel: "windsurf.com",
    requiredCookieHint: "Firebase JWT / Auth Token Windsurf",
    placeholder: "Windsurf chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Windsurf xác thực bằng Devin Auth / Firebase JWT (devin-session-token$), chưa có chuẩn đổi trực tiếp từ cookie web J2TEAM an toàn.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth / Token",
  },
  kiro: {
    label: "Kiro",
    supported: false,
    siteUrl: "https://kiro.dev/",
    domainLabel: "kiro.dev",
    requiredCookieHint: "AWS SSO OIDC / Desktop OAuth token",
    placeholder: "Kiro chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Kiro dùng AWS SSO OIDC / Desktop OAuth (refresh_token), không hỗ trợ nhập từ cookie trình duyệt.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  trae: {
    label: "Trae",
    supported: false,
    siteUrl: "https://www.trae.ai/",
    domainLabel: "trae.ai",
    requiredCookieHint: "OAuth refresh_token + ClientID/ClientSecret",
    placeholder: "Trae chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Trae bắt buộc OAuth refresh_token kèm ClientID/ClientSecret, chưa hỗ trợ chuyển đổi từ cookie web J2TEAM.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  zed: {
    label: "Zed",
    supported: false,
    siteUrl: "https://zed.dev/",
    domainLabel: "zed.dev",
    requiredCookieHint: "Native RSA OAuth token",
    placeholder: "Zed chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Zed xác thực bằng Native RSA OAuth callback qua localhost, không sử dụng phiên đăng nhập bằng cookie web.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  qoder: {
    label: "Qoder",
    supported: false,
    siteUrl: "https://qoder.com/",
    domainLabel: "qoder.com",
    requiredCookieHint: "Device PKCE OAuth + machine_token",
    placeholder: "Qoder chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Qoder dùng Device PKCE OAuth gắn định danh thiết bị (machine_token), không thể tái tạo phiên từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  codebuddy: {
    label: "CodeBuddy",
    supported: false,
    siteUrl: "https://copilot.tencent.com/",
    domainLabel: "copilot.tencent.com",
    requiredCookieHint: "OAuth Bearer access_token",
    placeholder: "CodeBuddy chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "CodeBuddy xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  codebuddy_cn: {
    label: "CodeBuddy CN",
    supported: false,
    siteUrl: "https://copilot.tencent.com/",
    domainLabel: "copilot.tencent.com",
    requiredCookieHint: "OAuth Bearer access_token",
    placeholder: "CodeBuddy CN chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "CodeBuddy CN xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  workbuddy: {
    label: "WorkBuddy",
    supported: false,
    siteUrl: "https://copilot.tencent.com/",
    domainLabel: "copilot.tencent.com",
    requiredCookieHint: "OAuth Bearer access_token",
    placeholder: "WorkBuddy chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "WorkBuddy xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  workbuddy_ai: {
    label: "WorkBuddy AI",
    supported: false,
    siteUrl: "https://copilot.tencent.com/",
    domainLabel: "copilot.tencent.com",
    requiredCookieHint: "OAuth Bearer access_token",
    placeholder: "WorkBuddy AI chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "WorkBuddy AI xác thực bằng OAuth Bearer access_token, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  minimaxcode: {
    label: "MiniMax Code",
    supported: false,
    siteUrl: "https://www.minimaxi.com/",
    domainLabel: "minimaxi.com",
    requiredCookieHint: "OAuth / API token MiniMax Code",
    placeholder: "MiniMax Code chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "MiniMax Code dùng OAuth / API token ứng dụng riêng, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  grok: {
    label: "Grok",
    supported: false,
    siteUrl: "https://grok.com/",
    domainLabel: "grok.com",
    requiredCookieHint: "OAuth / token phiên chuẩn Grok",
    placeholder: "Grok chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "Grok trong AMD+ sử dụng luồng OAuth / nhập token chuẩn riêng, hiện chưa hỗ trợ đổi trực tiếp từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
  zcode: {
    label: "ZCode",
    supported: false,
    siteUrl: "",
    domainLabel: "zcode",
    requiredCookieHint: "OAuth / token ứng dụng ZCode",
    placeholder: "ZCode chưa hỗ trợ nhập từ J2TEAM Cookies.",
    unsupportedReason:
      "ZCode sử dụng OAuth / token ứng dụng riêng, hiện chưa hỗ trợ chuyển đổi từ J2TEAM Cookies.",
    recommendedTab: "oauth",
    recommendedTabLabel: "Đăng nhập OAuth",
  },
};

function formatShortTime(unixSeconds: number): string {
  if (!unixSeconds) return "—";
  const d = new Date(unixSeconds * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function J2TeamCookieImportTab(props: {
  platform: SupportedCookiePlatform;
  disabled?: boolean;
  onImportedAccounts: () => Promise<void> | void;
  onSwitchToRecommendedTab?: (tabKey: string) => void;
  recommendedTabLabel?: string;
}) {
  const { t } = useTranslation();
  const guide = PLATFORM_GUIDES[props.platform] ?? PLATFORM_GUIDES.cursor;

  const [supportInfo, setSupportInfo] = useState<PlatformCookieSupportInfo | null>(null);
  const [jsonInput, setJsonInput] = useState("");
  const [saveDpapi, setSaveDpapi] = useState(true);
  const [running, setRunning] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [liveItems, setLiveItems] = useState<PlatformCookieImportItemResult[]>([]);
  const [finalResult, setFinalResult] = useState<PlatformCookieBatchResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [savedList, setSavedList] = useState<PlatformSavedCookieMeta[]>([]);
  const [savedBusyId, setSavedBusyId] = useState<string | null>(null);
  const [savedStatusMsg, setSavedStatusMsg] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeJobIdRef = useRef<string | null>(null);

  const isSupported = supportInfo ? supportInfo.supported : guide.supported;
  const dpapiSupported = supportInfo ? supportInfo.dpapiSupported : true;
  const effectiveReason =
    supportInfo?.reason ||
    guide.unsupportedReason ||
    `Nền tảng ${guide.label} chưa hỗ trợ nhập bằng J2TEAM Cookies.`;
  const effectiveRequiredCookie = supportInfo?.requiredCookie || guide.requiredCookieHint;
  const recommendedTabKey = supportInfo?.recommendedTab || guide.recommendedTab || "oauth";
  const recommendedLabel =
    props.recommendedTabLabel || guide.recommendedTabLabel || "Đăng nhập OAuth";

  const loadSavedList = useCallback(async () => {
    if (!guide.supported) {
      setSavedList([]);
      return;
    }
    try {
      const list = await listPlatformSavedJ2TeamCookies(props.platform);
      if (mountedRef.current) setSavedList(list);
    } catch {
      // Bỏ qua lỗi đọc kho DPAPI khi xem trước giao diện
    }
  }, [guide.supported, props.platform]);

  useEffect(() => {
    mountedRef.current = true;
    void getPlatformCookieSupport(props.platform)
      .then((info) => {
        if (!mountedRef.current) return;
        setSupportInfo(info);
        if (!info.dpapiSupported) {
          setSaveDpapi(false);
        }
      })
      .catch(() => {
        // Dùng cấu hình cục bộ nếu chưa kết nối IPC
      });
    void loadSavedList();
    return () => {
      mountedRef.current = false;
      if (activeJobIdRef.current) {
        void cancelPlatformJ2TeamCookieImport(activeJobIdRef.current);
      }
    };
  }, [loadSavedList, props.platform]);

  useEffect(() => {
    if (!isSupported) return;
    let unlisten: (() => void) | null = null;
    void listenPlatformJ2TeamCookieProgress((ev) => {
      if (!mountedRef.current || ev.platform !== props.platform) return;
      activeJobIdRef.current = ev.jobId;
      setActiveJobId(ev.jobId);
      setProgress({ current: ev.current, total: ev.total });
      if (ev.item) {
        const item = ev.item;
        setLiveItems((prev) => {
          const next = prev.filter((x) => x.index !== item.index);
          next.push(item);
          next.sort((a, b) => a.index - b.index);
          return next;
        });
      }
    }).then((fn) => {
      if (mountedRef.current) unlisten = fn;
      else fn();
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [isSupported, props.platform]);

  const handleChooseJsonFile = async () => {
    if (!isSupported) return;
    setErrorText(null);
    try {
      const selected = await openFileDialog({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json", "txt"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      const content = await readTextFile(selected);
      if (mountedRef.current) {
        setJsonInput(content);
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parsePlatformCookieError(err).message);
      }
    }
  };

  const handleImport = async () => {
    if (!isSupported || running || !jsonInput.trim()) return;
    setRunning(true);
    setErrorText(null);
    setFinalResult(null);
    setLiveItems([]);
    setProgress(null);
    setSavedStatusMsg(null);
    try {
      const res = await importPlatformJ2TeamCookies({
        platform: props.platform,
        payload: jsonInput,
        saveCookiesDpapi: saveDpapi,
      });
      if (!mountedRef.current) return;
      setFinalResult(res);
      setLiveItems(res.items);
      if (res.importedCount > 0) {
        setJsonInput("");
        await props.onImportedAccounts();
        await loadSavedList();
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parsePlatformCookieError(err).message);
      }
    } finally {
      if (mountedRef.current) {
        setRunning(false);
        setActiveJobId(null);
        activeJobIdRef.current = null;
      }
    }
  };

  const handleCancel = async () => {
    if (activeJobId) {
      await cancelPlatformJ2TeamCookieImport(activeJobId);
    }
  };

  const handleRefreshSaved = async (accountId: string) => {
    setSavedBusyId(accountId);
    setErrorText(null);
    setSavedStatusMsg(null);
    try {
      const res = await refreshPlatformFromSavedJ2TeamCookies(
        props.platform,
        accountId,
      );
      if (!mountedRef.current) return;
      if (res.status === "imported") {
        setSavedStatusMsg(
          t("common.j2teamCookies.refreshSuccess", "Đã làm mới phiên {{platform}} cho {{account}}.", {
            platform: guide.label,
            account: res.email || accountId,
          }),
        );
        await props.onImportedAccounts();
      } else {
        setErrorText(res.message);
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parsePlatformCookieError(err).message);
      }
    } finally {
      if (mountedRef.current) setSavedBusyId(null);
    }
  };

  const handleDeleteSaved = async (accountId: string) => {
    setSavedBusyId(accountId);
    setErrorText(null);
    try {
      await deletePlatformSavedJ2TeamCookies(props.platform, accountId);
      if (mountedRef.current) {
        setSavedStatusMsg(
          t("common.j2teamCookies.deleteSuccess", "Đã xóa cookies mã hóa DPAPI khỏi máy."),
        );
        await loadSavedList();
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parsePlatformCookieError(err).message);
      }
    } finally {
      if (mountedRef.current) setSavedBusyId(null);
    }
  };

  const isFormDisabled = running || Boolean(props.disabled) || !isSupported;

  return (
    <div className="add-section">
      {!isSupported ? (
        <div className="j2team-cookie-unsupported-box" role="status">
          <div className="j2team-cookie-unsupported-header">
            <Info size={16} />
            <strong>
              {guide.label} — J2TEAM Cookies
            </strong>
            <span className="j2team-cookie-unsupported-badge">
              Chưa hỗ trợ / Đang phát triển
            </span>
          </div>
          <p className="j2team-cookie-unsupported-reason">{effectiveReason}</p>
          {effectiveRequiredCookie && (
            <div className="j2team-cookie-unsupported-meta">
              <span>Cơ chế xác thực yêu cầu:</span>{" "}
              <code>{effectiveRequiredCookie}</code>
            </div>
          )}
          {props.onSwitchToRecommendedTab && (
            <div className="j2team-cookie-unsupported-actions">
              <button
                type="button"
                className="btn btn-primary compact"
                onClick={() => props.onSwitchToRecommendedTab?.(recommendedTabKey)}
              >
                <ArrowRight size={14} />
                Chuyển sang {recommendedLabel}
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="j2team-cookie-warning">
            <AlertTriangle size={16} />
            <span>
              {t(
                "common.j2teamCookies.originWarning",
                "Chỉ nhập file cookies của chính bạn. File này cho phép đăng nhập mà không cần mật khẩu. Cookies chỉ gửi tới {{domain}} và không bao giờ ghi ra log.",
                { domain: guide.domainLabel },
              )}
            </span>
          </div>

          <details className="token-format-collapse" style={{ marginBottom: 10 }}>
            <summary className="token-format-collapse-summary">
              {t(
                "common.j2teamCookies.guideTitle",
                "Hướng dẫn xuất file JSON từ J2TEAM Cookies cho {{platform}} (bấm để xem)",
                { platform: guide.label },
              )}
            </summary>
            <div className="token-format">
              <p className="token-format-required" style={{ marginBottom: 6 }}>
                1. Mở tab <code>{guide.siteUrl}</code> đã đăng nhập tài khoản {guide.label} của bạn.
                <br />
                2. Bấm biểu tượng extension <strong>J2TEAM Cookies</strong> → chọn{" "}
                <strong>Export</strong> → <strong>KHÔNG đặt mật khẩu</strong> rồi lưu tệp{" "}
                <code>.json</code> (cần chứa cookie <code>{guide.requiredCookieHint}</code>).
                <br />
                3. Hỗ trợ dán 1 object JSON hoặc mảng nhiều object{" "}
                <code>[{`{...}`}, {`{...}`}]</code> để nhập nhiều tài khoản một lượt (tối đa 1 yêu cầu/giây).
              </p>
            </div>
          </details>
        </>
      )}

      <div className="j2team-cookie-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isFormDisabled}
          onClick={() => void handleChooseJsonFile()}
        >
          <FileUp size={15} />
          {t("common.j2teamCookies.chooseFile", "Chọn tệp .json")}
        </button>
      </div>

      <textarea
        className="token-input"
        value={jsonInput}
        onChange={(e) => setJsonInput(e.target.value)}
        disabled={isFormDisabled}
        placeholder={
          isSupported
            ? t(`${props.platform}.j2teamCookies.placeholder`, guide.placeholder)
            : guide.placeholder
        }
      />

      {isSupported && (
        <label className="j2team-cookie-dpapi-toggle">
          <span className="j2team-cookie-dpapi-copy">
            <strong>
              <Lock size={13} />
              {t(
                "common.j2teamCookies.saveDpapiLabel",
                "Lưu tạm cookies mã hóa DPAPI (Windows)",
              )}
            </strong>
            <small>
              {dpapiSupported
                ? t(
                    "common.j2teamCookies.saveDpapiDesc",
                    "Lưu riêng trong kho mã hóa DPAPI theo tài khoản Windows để bấm làm mới phiên sau này. Tắt để xóa cookies khỏi RAM ngay sau khi nhập.",
                  )
                : "Hệ điều hành hiện tại không hỗ trợ mã hóa DPAPI Windows, cookies sẽ không được lưu xuống đĩa."}
            </small>
          </span>
          <input
            type="checkbox"
            className="j2team-cookie-switch-input"
            checked={dpapiSupported && saveDpapi}
            disabled={isFormDisabled || !dpapiSupported}
            onChange={(e) => setSaveDpapi(e.target.checked)}
          />
        </label>
      )}

      <div className="j2team-cookie-actions">
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={isFormDisabled || !jsonInput.trim()}
          onClick={() => void handleImport()}
        >
          {running ? (
            <RefreshCw size={16} className="loading-spinner" />
          ) : (
            <Download size={16} />
          )}
          {running && progress
            ? `Đang kiểm tra & nhập (${progress.current}/${progress.total})...`
            : t("common.j2teamCookies.submitButton", "Kiểm tra & Nhập")}
        </button>
        {running && activeJobId && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void handleCancel()}
          >
            <Square size={14} /> {t("common.stop", "Dừng")}
          </button>
        )}
      </div>

      {errorText && (
        <div className="add-status error" role="alert" style={{ marginTop: 10 }}>
          <CircleAlert size={16} />
          <span>{errorText}</span>
        </div>
      )}

      {savedStatusMsg && (
        <div className="add-status success" role="status" style={{ marginTop: 10 }}>
          <Check size={16} />
          <span>{savedStatusMsg}</span>
        </div>
      )}

      {liveItems.length > 0 && (
        <div className="j2team-cookie-card">
          {finalResult && (
            <div className="j2team-cookie-card-title">
              Kết quả: ✅ {finalResult.importedCount} đã nhập · 🔴 {finalResult.expiredCount} hết
              hạn · 🟡 {finalResult.blockedCount} bị chặn · Lỗi khác: {finalResult.errorCount}
            </div>
          )}
          {liveItems.map((item) => (
            <div key={item.index} className="j2team-cookie-row">
              <div className="j2team-cookie-row-main">
                <span>
                  {item.status === "imported"
                    ? "✅"
                    : item.status === "expired"
                      ? "🔴"
                      : item.status === "blocked"
                        ? "🟡"
                        : "❌"}{" "}
                  <strong>{item.email || `Mục #${item.index + 1}`}</strong>
                  {item.planType ? ` (${item.planType})` : ""}
                  {item.savedCookiesDpapi && (
                    <span className="j2team-cookie-dpapi-badge">
                      <Lock size={10} /> DPAPI
                    </span>
                  )}
                </span>
              </div>
              <span className="j2team-cookie-row-msg">{item.message}</span>
            </div>
          ))}
        </div>
      )}

      {savedList.length > 0 && (
        <div className="j2team-cookie-card">
          <div className="j2team-cookie-card-title">
            <Lock size={13} />
            {t("common.j2teamCookies.savedVaultTitle", "Cookies đã lưu tạm (mã hóa DPAPI)")} (
            {savedList.length})
          </div>
          {savedList.map((entry) => (
            <div key={entry.accountId} className="j2team-cookie-row">
              <div className="j2team-cookie-row-main">
                <strong>{entry.email || entry.accountId}</strong>
                <div className="j2team-cookie-row-sub">
                  {entry.cookieCount} cookies · Lưu lúc {formatShortTime(entry.savedAt)}
                </div>
              </div>
              <div className="j2team-cookie-row-actions">
                <button
                  type="button"
                  className="btn btn-secondary compact"
                  disabled={savedBusyId === entry.accountId || running}
                  onClick={() => void handleRefreshSaved(entry.accountId)}
                >
                  <RefreshCw
                    size={12}
                    className={savedBusyId === entry.accountId ? "loading-spinner" : ""}
                  />
                  {t("common.j2teamCookies.refreshSession", "Làm mới phiên")}
                </button>
                <button
                  type="button"
                  className="btn btn-danger compact"
                  disabled={savedBusyId === entry.accountId || running}
                  onClick={() => void handleDeleteSaved(entry.accountId)}
                  title={t("common.j2teamCookies.deleteSaved", "Xóa cookies mã hóa khỏi máy")}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
