export type UILang = 'vi' | 'en';

const dict = {
  vi: {
    brandSub: 'Studio hoạt hình 9:16 Offline',
    nav: {
      dashboard: 'Tổng quan',
      import: 'Nhập kịch bản',
      create: 'Tạo phim mới',
      storyboard: 'Kịch bản cảnh',
      assets: 'Thư viện tài nguyên',
      audio: 'Phòng thu & Phụ đề',
      queue: 'Hàng đợi dựng',
      films: 'Phim của tôi',
      analytics: 'Thống kê TikTok',
      settings: 'Cài đặt',
    },
    offlineBadge: '100% Offline · Không cần AI API',
    status: {
      imported: 'Đã nhập',
      queued: 'Đang chờ',
      validating: 'Kiểm tra kịch bản',
      planning: 'Lập kế hoạch cảnh',
      assets: 'Liên kết tài nguyên',
      audio: 'Dựng âm thanh',
      animation: 'Tổng hợp cảnh 2.5D',
      rendering: 'Đang dựng video',
      quality: 'Kiểm tra kỹ thuật',
      completed: 'Hoàn thành',
      failed: 'Cần xem lại',
      paused: 'Tạm dừng',
      canceled: 'Đã hủy',
      skipped: 'Đã bỏ qua',
    },
  },
  en: {
    brandSub: 'Offline 9:16 Animation Studio',
    nav: {
      dashboard: 'Dashboard',
      import: 'Import Script',
      create: 'Create Production',
      storyboard: 'Storyboard',
      assets: 'Asset Library',
      audio: 'Audio Studio',
      queue: 'Render Queue',
      films: 'My Films',
      analytics: 'TikTok Analytics',
      settings: 'Settings',
    },
    offlineBadge: '100% Offline · No AI API Required',
    status: {
      imported: 'Imported',
      queued: 'Queued',
      validating: 'Validating',
      planning: 'Scene Planning',
      assets: 'Asset Binding',
      audio: 'Audio Mastering',
      animation: '2.5D Compositing',
      rendering: 'Rendering Video',
      quality: 'Quality Check',
      completed: 'Completed',
      failed: 'Failed',
      paused: 'Paused',
      canceled: 'Canceled',
      skipped: 'Skipped',
    },
  },
} as const;

export function t(lang: UILang) {
  return dict[lang] ?? dict.vi;
}

export function statusLabel(status: string, lang: UILang): string {
  const map = (dict[lang] ?? dict.vi).status as Record<string, string>;
  return map[status] ?? status;
}
