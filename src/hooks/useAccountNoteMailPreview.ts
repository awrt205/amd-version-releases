import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AntigravityAccountNoteMailPreviewState } from '../pages/antigravityAccountOverviewModel';
import { fetchAccountNoteMailUrl } from '../services/accountService';
import { findFirstMailVerificationCode } from '../utils/mailVerificationCode';

export function useAccountNoteMailPreview() {
  const { t } = useTranslation();
  const [accountNoteMailPreview, setAccountNoteMailPreview] = useState<AntigravityAccountNoteMailPreviewState | null>(null)
  const [accountNoteMailPreviewLoading, setAccountNoteMailPreviewLoading] = useState(false)
  const [accountNoteMailPreviewError, setAccountNoteMailPreviewError] = useState<string | null>(null)
  const accountNoteMailPreviewSeqRef = useRef(0)
  const accountNoteMailPreviewSnapshotRef = useRef<{ mailUrl: string; code: string } | null>(null)

  const resetAccountNoteMailPreview = useCallback(() => {
    accountNoteMailPreviewSeqRef.current += 1
    accountNoteMailPreviewSnapshotRef.current = null
    setAccountNoteMailPreview(null)
    setAccountNoteMailPreviewError(null)
    setAccountNoteMailPreviewLoading(false)
  }, [])

  const fetchAccountNoteMailPreviewForUrl = useCallback(async (rawUrl: string) => {
    const mailUrl = rawUrl.trim()
    accountNoteMailPreviewSeqRef.current += 1
    const requestSeq = accountNoteMailPreviewSeqRef.current
    setAccountNoteMailPreview(null)
    setAccountNoteMailPreviewError(null)
    if (!mailUrl) {
      accountNoteMailPreviewSnapshotRef.current = null
      setAccountNoteMailPreviewLoading(false)
      return
    }
    setAccountNoteMailPreviewLoading(true)
    try {
      const response = await fetchAccountNoteMailUrl(mailUrl)
      if (accountNoteMailPreviewSeqRef.current !== requestSeq) return
      const preview = findFirstMailVerificationCode(response.body)
      if (!preview) {
        setAccountNoteMailPreviewError(t('accounts.accountNote.mailPreviewNoCode', 'Không tìm thấy mã 6 chữ số liên tiếp'))
        return
      }
      const previous = accountNoteMailPreviewSnapshotRef.current
      const status = previous?.mailUrl === mailUrl
        ? previous.code === preview.code ? 'unchanged' : 'changed'
        : 'initial'
      accountNoteMailPreviewSnapshotRef.current = { mailUrl, code: preview.code }
      setAccountNoteMailPreview({ ...preview, fetchedAt: Date.now(), truncated: response.truncated, status })
    } catch (error) {
      if (accountNoteMailPreviewSeqRef.current !== requestSeq) return
      const rawError = String(error).replace(/^Error:\s*/, '')
      const httpError = rawError.match(/^MAIL_PREVIEW_HTTP_FAILED:(\d+)$/)
      const detail = rawError === 'MAIL_URL_EMPTY'
        ? t('accounts.accountNote.mailPreviewUrlRequired', 'Nhập URL email')
        : rawError === 'MAIL_URL_INVALID'
          ? t('accounts.accountNote.mailPreviewUrlInvalid', 'URL email không hợp lệ. Nhập địa chỉ http:// hoặc https:// đầy đủ.')
          : rawError === 'MAIL_URL_UNSUPPORTED_SCHEME'
            ? t('accounts.accountNote.mailPreviewUnsupportedProtocol', 'URL email chỉ hỗ trợ http hoặc https.')
            : httpError
              ? t('accounts.accountNote.mailPreviewHttpFailed', { defaultValue: 'Yêu cầu URL email thất bại: HTTP {{status}}', status: httpError[1] })
              : rawError.replace(/^MAIL_PREVIEW_[A-Z_]+:\s*/, '')
      setAccountNoteMailPreviewError(t('accounts.accountNote.mailPreviewFetchFailed', { defaultValue: 'Không đọc được email: {{error}}', error: detail }))
    } finally {
      if (accountNoteMailPreviewSeqRef.current === requestSeq) setAccountNoteMailPreviewLoading(false)
    }
  }, [t])

  useEffect(() => () => {
    accountNoteMailPreviewSeqRef.current += 1;
  }, []);

  return {
    accountNoteMailPreview,
    accountNoteMailPreviewError,
    accountNoteMailPreviewLoading,
    resetAccountNoteMailPreview,
    fetchAccountNoteMailPreviewForUrl,
  };
}
