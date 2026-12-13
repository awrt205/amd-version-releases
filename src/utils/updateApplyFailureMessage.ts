import type { TFunction } from 'i18next';

export type UpdateApplyFailureStage = 'prepare' | 'install' | 'relaunch';

export function resolveUpdateApplyFailureMessage(
  t: TFunction,
  stage: UpdateApplyFailureStage,
  isTranslocated: boolean,
): string {
  if (stage === 'prepare') {
    return t('update_notification.stopApiServiceFailed', 'Không thể dừng dịch vụ API. Hãy tắt dịch vụ trước rồi thử lại.');
  }
  if (stage === 'relaunch') {
    return t('update_notification.restartRequiredAfterInstall', 'Bản cập nhật đã được cài. Hãy khởi động lại ứng dụng thủ công để hoàn tất chuyển đổi.');
  }
  // A translocated app runs from a read-only mount, so retrying the install can never succeed.
  if (isTranslocated) {
    return t(
      'update_notification.installFailedTranslocated',
      'Ứng dụng đang chạy từ vị trí chỉ đọc (macOS App Translocation) nên không thể cài đặt bản cập nhật. Hãy thoát AMD+, di chuyển ứng dụng vào thư mục Applications trong Finder rồi mở lại và thử cập nhật lại.',
    );
  }
  return t('update_notification.installFailed', 'Cài đặt hệ thống thất bại. Hãy thử lại sau hoặc tải gói về thủ công.');
}
