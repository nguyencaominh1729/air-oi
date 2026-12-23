export type AppMode = 'lab' | 'stage';

export interface QuickJumpCommand {
  id: string;
  label: string;
  subtitle: string;
  mode: AppMode;
  category: 'Data Lab' | 'Stage Showcase';
  keywords: readonly string[];
}

export const QUICK_JUMP_COMMANDS: readonly QuickJumpCommand[] = [
  {
    id: 'hanoi-baseline',
    label: 'Hà Nội ô nhiễm nền',
    subtitle: 'US AQI trung bình 118,06 và tỷ lệ ngày vượt ngưỡng 150 cao nhất',
    mode: 'lab',
    category: 'Data Lab',
    keywords: ['ha noi', 'hanoi', 'nen', 'pm2.5', 'aqi'],
  },
  {
    id: 'haiphong-peak',
    label: 'Hải Phòng 19/05/2023',
    subtitle: 'Đỉnh ô nhiễm cực đoan US AQI 280,54 và PM2.5 228,02 µg/m³',
    mode: 'lab',
    category: 'Data Lab',
    keywords: ['hai phong', 'haiphong', '19/05/2023', '2023-05-19', 'outlier', 'dinh'],
  },
  {
    id: 'hcmc-no2',
    label: 'TP.HCM NO2',
    subtitle: 'Nồng độ NO2 đô thị nổi bật dù US AQI trung bình thấp hơn miền Bắc',
    mode: 'lab',
    category: 'Data Lab',
    keywords: ['tp.hcm', 'tphcm', 'ho chi minh', 'sai gon', 'no2', 'giao thong'],
  },
  {
    id: 'who-2021',
    label: 'Chuẩn WHO 2021',
    subtitle: 'Đối chiếu tỷ lệ ngày vượt ngưỡng khuyến nghị 6 chỉ tiêu khí quyển',
    mode: 'lab',
    category: 'Data Lab',
    keywords: ['who', '2021', 'chuan', 'vuot nguong', 'pm2.5', 'pm10'],
  },
  {
    id: 'rf-model',
    label: 'Random Forest R2=0.84',
    subtitle: 'Dự báo US AQI ngày tiếp theo với 150 cây quyết định (lazy-load)',
    mode: 'lab',
    category: 'Data Lab',
    keywords: ['random forest', 'rf', 'ml', 'r2', '0.84', 'du bao'],
  },
  {
    id: '3d-storytelling',
    label: '3D Storytelling',
    subtitle: 'Trình diễn không gian 3D diễn biến chất lượng không khí 2022–2026',
    mode: 'stage',
    category: 'Stage Showcase',
    keywords: ['3d', 'storytelling', 'stage', 'trinh dien', 'three'],
  },
  {
    id: 'air-ninja',
    label: 'Air Ninja (Chém bụi mịn)',
    subtitle: 'Mini-game CV 35s: vung 2 tay chém bụi PM2.5, né bẫy NO2 & hạ Boss Hải Phòng',
    mode: 'stage',
    category: 'Stage Showcase',
    keywords: ['air ninja', 'ninja', 'chem bui', 'bui min', 'game', 'choi', 'stage', 'cv', 'boss'],
  },
];

export function parseModeFromHash(hash: string): AppMode {
  return hash.trim().toLowerCase() === '#stage' ? 'stage' : 'lab';
}

export function modeToHash(mode: AppMode): '#lab' | '#stage' {
  return mode === 'stage' ? '#stage' : '#lab';
}

interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

export function shouldIgnoreModeShortcut(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as EditableTargetLike;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(el.isContentEditable);
}

function normalizeVietnamese(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function filterQuickJumpCommands(query: string): QuickJumpCommand[] {
  const normalizedQuery = normalizeVietnamese(query.trim());
  if (!normalizedQuery) {
    return [...QUICK_JUMP_COMMANDS];
  }
  return QUICK_JUMP_COMMANDS.filter((command) => {
    const haystack = normalizeVietnamese(
      `${command.label} ${command.subtitle} ${command.category} ${command.keywords.join(' ')}`,
    );
    return haystack.includes(normalizedQuery);
  });
}
