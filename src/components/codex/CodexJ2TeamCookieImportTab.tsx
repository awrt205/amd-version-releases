import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import {
  AlertTriangle,
  Check,
  CircleAlert,
  Download,
  FileUp,
  Lock,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import {
  cancelCodexJ2TeamCookieImport,
  deleteSavedJ2TeamCookies,
  importCodexJ2TeamCookies,
  listSavedJ2TeamCookieAccounts,
  listenJ2TeamCookieImportProgress,
  parseCookieImportError,
  refreshCodexFromSavedJ2TeamCookies,
  type CookieImportItemResult,
  type J2TeamBatchImportResult,
  type SavedCookieAccountMeta,
} from "../../services/codexCookieImportService";
import "../../styles/components/j2team-cookie-import.css";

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

export function CodexJ2TeamCookieImportTab(props: {
  disabled: boolean;
  onImportedAccounts: () => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const [jsonInput, setJsonInput] = useState("");
  const [proxyInput, setProxyInput] = useState("");
  const [saveDpapi, setSaveDpapi] = useState(true);
  const [running, setRunning] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [liveItems, setLiveItems] = useState<CookieImportItemResult[]>([]);
  const [finalResult, setFinalResult] = useState<J2TeamBatchImportResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [savedList, setSavedList] = useState<SavedCookieAccountMeta[]>([]);
  const [savedBusyId, setSavedBusyId] = useState<string | null>(null);
  const [savedStatusMsg, setSavedStatusMsg] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeJobIdRef = useRef<string | null>(null);

  const loadSavedList = useCallback(async () => {
    try {
      const list = await listSavedJ2TeamCookieAccounts();
      if (mountedRef.current) setSavedList(list);
    } catch {
      // Ignore vault read errors in UI preview
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadSavedList();
    return () => {
      mountedRef.current = false;
      if (activeJobIdRef.current) {
        void cancelCodexJ2TeamCookieImport(activeJobIdRef.current);
      }
    };
  }, [loadSavedList]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listenJ2TeamCookieImportProgress((ev) => {
      if (!mountedRef.current) return;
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
  }, []);

  const handleChooseJsonFile = async () => {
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
        setErrorText(parseCookieImportError(err).message);
      }
    }
  };

  const handleImport = async () => {
    if (running || !jsonInput.trim()) return;
    setRunning(true);
    setErrorText(null);
    setFinalResult(null);
    setLiveItems([]);
    setProgress(null);
    setSavedStatusMsg(null);
    try {
      const res = await importCodexJ2TeamCookies({
        payload: jsonInput,
        proxyUrl: proxyInput.trim() || null,
        saveCookiesDpapi: saveDpapi,
      });
      if (!mountedRef.current) return;
      setFinalResult(res);
      setLiveItems(res.items);
      // Clear raw cookies from UI state immediately after successful import
      if (res.importedCount > 0) {
        setJsonInput("");
        await props.onImportedAccounts();
        await loadSavedList();
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parseCookieImportError(err).message);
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
      await cancelCodexJ2TeamCookieImport(activeJobId);
    }
  };

  const handleRefreshSaved = async (accountId: string) => {
    setSavedBusyId(accountId);
    setErrorText(null);
    setSavedStatusMsg(null);
    try {
      const res = await refreshCodexFromSavedJ2TeamCookies(
        accountId,
        proxyInput.trim() || null,
      );
      if (!mountedRef.current) return;
      if (res.status === "imported") {
        setSavedStatusMsg(
          `Đã làm mới phiên web cho ${res.email || accountId}.`,
        );
        await props.onImportedAccounts();
      } else {
        setErrorText(res.message);
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parseCookieImportError(err).message);
      }
    } finally {
      if (mountedRef.current) setSavedBusyId(null);
    }
  };

  const handleDeleteSaved = async (accountId: string) => {
    setSavedBusyId(accountId);
    setErrorText(null);
    try {
      await deleteSavedJ2TeamCookies(accountId);
      if (mountedRef.current) {
        setSavedStatusMsg("Đã xóa cookies mã hóa DPAPI khỏi máy.");
        await loadSavedList();
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorText(parseCookieImportError(err).message);
      }
    } finally {
      if (mountedRef.current) setSavedBusyId(null);
    }
  };

  return (
    <div className="add-section">
      <div className="j2team-cookie-warning">
        <AlertTriangle size={16} />
        <span>
          {t(
            "codex.j2teamCookies.originWarning",
            "Chỉ nhập file cookies của chính bạn. File này cho phép đăng nhập mà không cần mật khẩu. Cookies chỉ gửi tới chatgpt.com và không bao giờ ghi ra log.",
          )}
        </span>
      </div>

      <details className="token-format-collapse" style={{ marginBottom: 10 }}>
        <summary className="token-format-collapse-summary">
          {t(
            "codex.j2teamCookies.guideTitle",
            "Hướng dẫn xuất file JSON từ J2TEAM Cookies (bấm để xem)",
          )}
        </summary>
        <div className="token-format">
          <p className="token-format-required" style={{ marginBottom: 6 }}>
            1. Mở tab <code>https://chatgpt.com/</code> đã đăng nhập tài khoản của bạn.
            <br />
            2. Bấm biểu tượng extension <strong>J2TEAM Cookies</strong> → chọn <strong>Export</strong> →{" "}
            <strong>KHÔNG đặt mật khẩu</strong> rồi lưu tệp <code>.json</code>.
            <br />
            3. Hỗ trợ dán 1 object JSON hoặc mảng nhiều object <code>[{`{...}`}, {`{...}`}]</code> để nhập nhiều tài khoản một lượt (tối đa 1 yêu cầu/giây).
          </p>
        </div>
      </details>

      <div className="j2team-cookie-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={running || props.disabled}
          onClick={() => void handleChooseJsonFile()}
        >
          <FileUp size={15} />
          {t("codex.j2teamCookies.chooseFile", "Chọn tệp .json")}
        </button>
        <input
          type="text"
          className="j2team-cookie-proxy-input"
          value={proxyInput}
          onChange={(e) => setProxyInput(e.target.value)}
          disabled={running || props.disabled}
          placeholder={t(
            "codex.j2teamCookies.proxyPlaceholder",
            "Proxy tùy chọn (vd: http://127.0.0.1:7890 hoặc socks5://... — để trống dùng mặc định)",
          )}
        />
      </div>

      <textarea
        className="token-input"
        value={jsonInput}
        onChange={(e) => setJsonInput(e.target.value)}
        disabled={running || props.disabled}
        placeholder={t(
          "codex.j2teamCookies.placeholder",
          'Dán JSON xuất từ J2TEAM Cookies tại đây (không đặt mật khẩu): {"url":"https://chatgpt.com/","cookies":[...]}',
        )}
      />

      <label className="j2team-cookie-dpapi-toggle">
        <span className="j2team-cookie-dpapi-copy">
          <strong>
            <Lock size={13} />
            {t(
              "codex.j2teamCookies.saveDpapiLabel",
              "Lưu tạm cookies mã hóa DPAPI (Windows)",
            )}
          </strong>
          <small>
            {t(
              "codex.j2teamCookies.saveDpapiDesc",
              "Bật để lưu riêng trong kho mã hóa DPAPI theo tài khoản Windows, giúp bấm làm mới phiên khi access token hết hạn. Tắt để xóa cookies khỏi RAM ngay sau khi nhập.",
            )}
          </small>
        </span>
        <input
          type="checkbox"
          className="j2team-cookie-switch-input"
          checked={saveDpapi}
          disabled={running || props.disabled}
          onChange={(e) => setSaveDpapi(e.target.checked)}
        />
      </label>

      <div className="j2team-cookie-actions">
        <button
          type="button"
          className="btn btn-primary btn-full"
          disabled={running || props.disabled || !jsonInput.trim()}
          onClick={() => void handleImport()}
        >
          {running ? (
            <RefreshCw size={16} className="loading-spinner" />
          ) : (
            <Download size={16} />
          )}
          {running && progress
            ? `Đang kiểm tra & nhập (${progress.current}/${progress.total})...`
            : t("codex.j2teamCookies.submitButton", "Kiểm tra & Nhập")}
        </button>
        {running && activeJobId && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void handleCancel()}
          >
            <Square size={14} /> Dừng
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
              Kết quả: ✅ {finalResult.importedCount} đã nhập · 🔴 {finalResult.expiredCount} hết hạn · 🟡{" "}
              {finalResult.blockedCount} bị chặn · Lỗi khác: {finalResult.errorCount}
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
            {t(
              "codex.j2teamCookies.savedVaultTitle",
              "Cookies đã lưu tạm (mã hóa DPAPI)",
            )}{" "}
            ({savedList.length})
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
                  Làm mới phiên
                </button>
                <button
                  type="button"
                  className="btn btn-danger compact"
                  disabled={savedBusyId === entry.accountId || running}
                  onClick={() => void handleDeleteSaved(entry.accountId)}
                  title="Xóa cookies mã hóa khỏi máy"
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
