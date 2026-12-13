import { invoke } from '@tauri-apps/api/core';
import { subscribeTauriEvent } from '../utils/tauriEventListener';

export interface OnlineUpdaterInfo {
  currentVersion: string;
  buildChannel: string;
  updateRepo: string;
  configured: boolean;
  autoCheckSupported: boolean;
}

export interface OnlineUpdateCheckResult {
  status: 'unconfigured' | 'up_to_date' | 'has_update';
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string | null;
  pubDate: string | null;
  notes: string;
  notesVi: string;
  downloadUrl: string | null;
  sha256: string | null;
  fileSize: number | null;
  buildChannel: string;
}

export interface OnlineUpdateProgressPayload {
  version: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  phase: 'downloading' | 'verifying' | 'ready' | 'cancelled' | 'error';
}

export interface OnlineUpdateDownloadResult {
  version: string;
  filePath: string;
  sha256: string;
  fileSize: number;
}

export const onlineUpdaterService = {
  getInfo(): Promise<OnlineUpdaterInfo> {
    return invoke<OnlineUpdaterInfo>('online_updater_get_info');
  },
  checkForUpdate(force = false): Promise<OnlineUpdateCheckResult> {
    return invoke<OnlineUpdateCheckResult>('online_updater_check', { force });
  },
  downloadUpdate(params: {
    url: string;
    expectedSha256: string;
    expectedVersion: string;
  }): Promise<OnlineUpdateDownloadResult> {
    return invoke<OnlineUpdateDownloadResult>('online_updater_download', {
      url: params.url,
      expectedSha256: params.expectedSha256,
      expectedVersion: params.expectedVersion,
    });
  },
  cancelDownload(): Promise<void> {
    return invoke<void>('online_updater_cancel_download');
  },
  applyAndRestart(): Promise<void> {
    return invoke<void>('online_updater_apply_and_restart');
  },
  subscribeProgress(handler: (payload: OnlineUpdateProgressPayload) => void): () => void {
    return subscribeTauriEvent<OnlineUpdateProgressPayload>('online-update://progress', (event) => {
      if (event.payload) {
        handler(event.payload);
      }
    });
  },
};
