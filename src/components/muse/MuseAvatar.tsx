import { AlertTriangle, Moon, Pause, ShieldAlert, Unplug } from 'lucide-react';
import type { MuseAccount } from '../../types/muse';
import { getMuseAvatarSrc } from './museAvatars';

export interface MuseAccountStatusMeta {
  label: string;
  tone: 'ok' | 'accent' | 'attention' | 'danger' | 'neutral';
  dotColor: string;
}

export function getMuseAccountStatusMeta(acc: Pick<MuseAccount, 'state' | 'runningJobs'>): MuseAccountStatusMeta {
  if (acc.state === 'busy' || acc.runningJobs > 0) {
    return { label: 'Đang tạo', tone: 'accent', dotColor: 'var(--m-accent)' };
  }
  switch (acc.state) {
    case 'ready':
      return { label: 'Sẵn sàng', tone: 'ok', dotColor: 'var(--m-ok)' };
    case 'logging_in':
      return { label: 'Đang đăng nhập', tone: 'accent', dotColor: 'var(--m-accent)' };
    case 'takeover':
      return { label: 'Đang tiếp quản', tone: 'accent', dotColor: 'var(--m-accent)' };
    case 'cooling_down':
      return { label: 'Đang nghỉ', tone: 'attention', dotColor: 'var(--m-attention)' };
    case 'limit_reached':
      return { label: 'Hết hạn mức', tone: 'attention', dotColor: 'var(--m-attention)' };
    case 'needs_login':
      return { label: 'Cần đăng nhập lại', tone: 'danger', dotColor: 'var(--m-danger)' };
    case 'checkpoint':
      return { label: 'Cần xác minh', tone: 'danger', dotColor: 'var(--m-danger)' };
    case 'proxy_error':
      return { label: 'Lỗi Proxy', tone: 'danger', dotColor: 'var(--m-danger)' };
    case 'paused':
      return { label: 'Tạm dừng', tone: 'neutral', dotColor: 'var(--m-neutral)' };
    default:
      return { label: 'Chưa đăng nhập', tone: 'attention', dotColor: 'var(--m-attention)' };
  }
}

interface MuseAvatarProps {
  avatar?: number | null;
  alias?: string;
  state?: string;
  runningJobs?: number;
  size?: number;
  showStatus?: boolean;
}

export function MuseAvatar({
  avatar = 0,
  alias = 'Muse',
  state = 'ready',
  runningJobs = 0,
  size = 40,
  showStatus = true,
}: MuseAvatarProps) {
  const st = getMuseAccountStatusMeta({ state, runningJobs });
  const working = state === 'busy' || state === 'logging_in' || state === 'takeover' || runningJobs > 0;
  const muted = state === 'paused' || state === 'new';
  const showDot = showStatus && size >= 28 && !working;
  const dotSize = state === 'ready' ? Math.max(10, Math.round(size * 0.26)) : Math.max(14, Math.round(size * 0.34));

  return (
    <span
      className="muse-avatar-wrap"
      style={{ width: size, height: size }}
      title={`${alias} — ${st.label}`}
    >
      {working && showStatus && <span className="muse-avatar-ring" aria-hidden="true" />}
      <span className={`muse-avatar-img-box${muted ? ' muted' : ''}`}>
        <img
          src={getMuseAvatarSrc(avatar)}
          alt={alias}
          width={size}
          height={size}
          draggable={false}
          className={working ? 'breathing' : undefined}
        />
      </span>
      {showDot && (
        <span
          className="muse-avatar-dot"
          style={{ width: dotSize, height: dotSize, background: st.dotColor }}
          aria-hidden="true"
        >
          {(state === 'cooling_down' || state === 'limit_reached') && <Moon size={Math.round(dotSize * 0.6)} />}
          {(state === 'needs_login' || state === 'checkpoint') && <ShieldAlert size={Math.round(dotSize * 0.6)} />}
          {state === 'proxy_error' && <Unplug size={Math.round(dotSize * 0.6)} />}
          {state === 'paused' && <Pause size={Math.round(dotSize * 0.56)} />}
          {state === 'new' && <AlertTriangle size={Math.round(dotSize * 0.56)} />}
        </span>
      )}
    </span>
  );
}
