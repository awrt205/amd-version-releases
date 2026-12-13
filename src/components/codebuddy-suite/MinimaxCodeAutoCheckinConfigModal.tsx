import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LOCAL_HISTORY_TIMEOUT, useLocalHistory } from '../../hooks/useLocalHistory';
import {
  X,
  Clock,
  AlertCircle,
  Settings,
  History,
  Trash2,
  Play,
  CheckCircle,
  XCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useEscClose } from '../../hooks/useEscClose';
import {
  MinimaxCodeAutoCheckinConfig,
  parseTimeToMinutes,
  getMinimaxCodeAutoCheckinLogsAsync,
  clearMinimaxCodeAutoCheckinLogs,
  runMinimaxCodeAutoCheckinCycleIfNeeded,
  MINIMAX_CODE_AUTO_CHECKIN_LOGS_CHANGED_EVENT,
} from '../../services/minimaxCodeAutoCheckinService';

interface MinimaxCodeAutoCheckinConfigModalProps {
  config: MinimaxCodeAutoCheckinConfig;
  onSave: (newConfig: MinimaxCodeAutoCheckinConfig) => Promise<void>;
  onClose: () => void;
}

export function MinimaxCodeAutoCheckinConfigModal({
  config,
  onSave,
  onClose,
}: MinimaxCodeAutoCheckinConfigModalProps) {
  const { t } = useTranslation();
  useEscClose(true, onClose);

  const [activeTab, setActiveTab] = useState<'settings' | 'history'>('settings');
  const [enabled, setEnabled] = useState(config.enabled);
  const [startTime, setStartTime] = useState(config.startTime || '06:00');
  const [endTime, setEndTime] = useState(config.endTime || '12:00');
  const [error, setError] = useState<string | null>(null);

  const {
    records: logs, loading: logsLoading, error: logsError, migrationPending, refresh: refreshLogs, cleared: clearVisibleLogs,
  } = useLocalHistory(getMinimaxCodeAutoCheckinLogsAsync, MINIMAX_CODE_AUTO_CHECKIN_LOGS_CHANGED_EVENT);
  const [saving, setSaving] = useState(false);
  const [manualTesting, setManualTesting] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});

  const handleSave = async () => {
    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);

    if (startMin > endMin) {
      setError(t('minimaxCode.checkin.timeRangeError', 'Thời gian bắt đầu không thể sau thời gian kết thúc'));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...config,
        enabled,
        startTime,
        endTime,
        accountSchedules: undefined,
      });
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        t('common.shared.checkin.saveFailed', 'Lưu cài đặt điểm danh tự động thất bại: {{message}}', { message }),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleManualTest = async () => {
    setManualTesting(true);
    setError(null);
    try {
      const result = await runMinimaxCodeAutoCheckinCycleIfNeeded(true);
      refreshLogs();
      if (result === 'retry') {
        setError(
          t(
            'common.shared.checkin.manualTestPartialFailure',
            'Điểm danh thất bại cho một số tài khoản. Xem lịch sử; hệ thống sẽ tự động thử lại sau.',
          ),
        );
      } else if (result === 'waiting') {
        setError(
          t('common.shared.checkin.manualTestAlreadyRunning', 'Tác vụ điểm danh tự động đang chạy. Vui lòng xem lịch sử sau.'),
        );
      }
    } catch (err) {
      console.warn('[MinimaxCodeAutoCheckin] Kiểm tra thủ công điểm danh tự động bất thường:', err);
      const message = err instanceof Error ? err.message : String(err);
      setError(
        t('common.shared.checkin.manualTestFailed', 'Chạy thử thất bại: {{message}}', { message }),
      );
    } finally {
      setManualTesting(false);
    }
  };

  const handleClearLogs = async () => {
    setError(null);
    try {
      await clearMinimaxCodeAutoCheckinLogs();
      clearVisibleLogs();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        t('common.shared.checkin.clearLogsFailed', 'Xóa lịch sử điểm danh thất bại: {{message}}', { message }),
      );
    }
  };

  const toggleExpand = (logId: string) => {
    setExpandedLogIds((prev) => ({
      ...prev,
      [logId]: !prev[logId],
    }));
  };

  const formatDuration = (ms: number): string => {
    if (ms < 1000) {
      return t('trae.checkin.durationMs', '{{ms}} ms', { ms });
    }
    return t('trae.checkin.durationSeconds', '{{seconds}} s', {
      seconds: (ms / 1000).toFixed(2),
    });
  };

  return (
    <div className="modal-overlay auto-checkin-config-overlay">
      <div
        className="modal-content auto-checkin-config-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header auto-checkin-modal-header">
          <div className="auto-checkin-tabs-nav">
            <button
              className={`auto-checkin-tab-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={14} />
              {t('common.shared.checkin.tabSettings', 'Cài đặt điểm danh tự động')}
            </button>
            <button
              className={`auto-checkin-tab-item ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveTab('history')}
            >
              <History size={14} />
              {t('common.shared.checkin.tabHistory', 'Lịch sử điểm danh tự động')}
              {logs.length > 0 && <span className="tab-count-badge">{logs.length}</span>}
            </button>
          </div>

          <button className="modal-close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body auto-checkin-config-body">
          {activeTab === 'settings' ? (
            <>
              <div className="config-form-item toggle-item">
                <div className="toggle-label">
                  <span className="label-title">
                    {t('minimaxCode.checkin.enableAutoCheckin', 'Bật điểm danh tự động')}
                  </span>
                  <span className="label-desc">
                    {t(
                      'minimaxCode.checkin.enableAutoCheckinDesc',
                      'Tự động điểm danh ngẫu nhiên mỗi ngày trong khoảng thời gian quy định',
                    )}
                  </span>
                </div>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  <span className="slider round"></span>
                </label>
              </div>

              <div className={`config-form-section ${!enabled ? 'disabled' : ''}`}>
                <h3 className="section-title">
                  {t('minimaxCode.checkin.randomTimeRange', 'Khoảng thời gian điểm danh ngẫu nhiên')}
                </h3>

                <div className="time-range-inputs">
                  <div className="time-input-group">
                    <label>{t('minimaxCode.checkin.startTime', 'Thời gian bắt đầu')}</label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => {
                        setStartTime(e.target.value);
                        setError(null);
                      }}
                      disabled={!enabled}
                    />
                  </div>

                  <span className="time-separator">{t('common.to', 'đến')}</span>

                  <div className="time-input-group">
                    <label>{t('minimaxCode.checkin.endTime', 'Thời gian kết thúc')}</label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => {
                        setEndTime(e.target.value);
                        setError(null);
                      }}
                      disabled={!enabled}
                    />
                  </div>
                </div>

                <p className="section-hint">
                  {t(
                    'minimaxCode.checkin.timeRangeHint',
                    'Tự động chọn một thời điểm ngẫu nhiên mỗi ngày trong khoảng này để điểm danh chạy ngầm.',
                  )}
                </p>
              </div>
            </>
          ) : (
            <div className="auto-checkin-history-container">
              <div className="history-toolbar">
                <span className="history-hint">
                  {!logsLoading && !migrationPending && !logsError && t(
                    'common.shared.checkin.historyRangeHint',
                    'Chỉ giữ lại lịch sử điểm danh tự động trong 30 ngày gần đây (tổng cộng {{count}})',
                    { count: logs.length },
                  )}
                </span>
                <div className="history-toolbar-actions">
                  <button
                    className="btn btn-secondary btn-xs"
                    onClick={() => void handleManualTest()}
                    disabled={manualTesting}
                    title={t('common.shared.checkin.manualTest', 'Chạy thử')}
                  >
                    {manualTesting ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Play size={12} />
                    )}
                    {t('common.shared.checkin.manualTest', 'Chạy thử')}
                  </button>
                  {logs.length > 0 && (
                    <button
                      className="btn btn-secondary btn-xs"
                      onClick={() => void handleClearLogs()}
                      title={t('common.shared.checkin.clearLogs', 'Xóa')}
                    >
                      <Trash2 size={12} />
                      {t('common.shared.checkin.clearLogs', 'Xóa')}
                    </button>
                  )}
                </div>
              </div>

              {migrationPending && <p className="section-hint" role="status">{t('common.historyRestoring')}</p>}
              {logsError && (
                <div className="history-toolbar" role="alert">
                  <span>{t('common.shared.checkin.historyLoadFailed', 'Đọc lịch sử điểm danh tự động thất bại: {{message}}', {
                    message: logsError === LOCAL_HISTORY_TIMEOUT ? t('common.dataQueryBusy') : logsError,
                  })}</span>
                  <button type="button" className="btn btn-secondary btn-xs" onClick={() => refreshLogs(true)}>
                    {t('common.retry')}
                  </button>
                </div>
              )}
              {logsLoading && logs.length === 0 && !migrationPending ? (
                <div className="auto-checkin-empty-history">
                  <Loader2 size={32} className="animate-spin" />
                  <span>{t('common.shared.checkin.historyLoading', 'Đang đọc lịch sử điểm danh tự động...')}</span>
                </div>
              ) : logs.length === 0 ? (
                !migrationPending && !logsError && (
                  <div className="auto-checkin-empty-history">
                    <Clock size={32} />
                    <span>{t('common.shared.checkin.noHistory', 'Không có lịch sử điểm danh tự động trong 30 ngày gần đây')}</span>
                  </div>
                )
              ) : (
                <div className="auto-checkin-history-list">
                  {logs.map((log) => {
                    const isExpanded = !!expandedLogIds[log.id];
                    const isSuccess = log.status === 'success';
                    const isPartial = log.status === 'partial';

                    return (
                      <div key={log.id} className="history-log-item">
                        <div className="history-log-header" onClick={() => toggleExpand(log.id)}>
                          <div className="history-log-main-info">
                            <span className="log-timestamp">{log.timestamp}</span>
                            <span
                              className="log-duration-badge"
                              title={t('trae.checkin.durationTitle', 'Tổng thời gian điểm danh')}
                            >
                              <Clock size={11} />
                              {formatDuration(log.durationMs)}
                            </span>
                          </div>

                          <div className="history-log-meta">
                            <span
                              className={`log-status-badge ${
                                isSuccess ? 'success' : isPartial ? 'partial' : 'failed'
                              }`}
                            >
                              {isSuccess ? (
                                <CheckCircle size={12} />
                              ) : (
                                <XCircle size={12} />
                              )}
                              {isSuccess
                                ? t('trae.checkin.logSuccess', 'Thành công ({{done}}/{{total}})', {
                                    done: log.successCount + log.alreadyCheckedCount,
                                    total: log.totalAccounts,
                                  })
                                : isPartial
                                  ? t('trae.checkin.logPartial', 'Thành công một phần ({{done}}/{{total}})', {
                                      done: log.successCount + log.alreadyCheckedCount,
                                      total: log.totalAccounts,
                                    })
                                  : t('trae.checkin.logIncomplete', 'Chưa hoàn tất')}
                            </span>
                            {log.details && log.details.length > 0 && (
                              <button className="btn-icon-toggle">
                                {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && log.details && log.details.length > 0 && (
                          <div className="history-log-details">
                            {log.details.map((item, idx) => (
                              <div key={idx} className="log-detail-row">
                                <div className="detail-account-info">
                                  <span className="detail-account" title={item.email}>
                                    {item.email}
                                  </span>
                                  {item.time && <span className="detail-time">{item.time}</span>}
                                </div>
                                <span
                                  className={`detail-status ${
                                    item.status === 'success' || item.status === 'already_checked'
                                      ? 'success'
                                      : 'failed'
                                  }`}
                                >
                                  {item.status === 'success'
                                    ? `${t('trae.checkin.detailSuccess', 'Điểm danh thành công')}${item.credit ? ` (+${item.credit})` : ''}`
                                    : item.status === 'already_checked'
                                      ? t('trae.checkin.detailAlreadyClaimed', 'Đã nhận hôm nay')
                                      : item.message || t('trae.checkin.detailError', 'Điểm danh bất thường')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {error && (
            <div className="config-error-message">
              <AlertCircle size={14} /> {error}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {activeTab === 'settings' ? (
            <>
              <button className="btn btn-secondary" onClick={onClose}>
                {t('common.cancel', 'Hủy')}
              </button>
              <button
                className="btn btn-primary"
                onClick={() => void handleSave()}
                disabled={saving}
              >
                {saving && <Loader2 size={14} className="animate-spin" />}
                {t('common.save', 'Lưu')}
              </button>
            </>
          ) : (
            <button className="btn btn-secondary" onClick={onClose}>
              {t('common.close', 'Đóng')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

