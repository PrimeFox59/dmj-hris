import { ApprovalItem } from '../types';

export type ApprovalBadgeCategory = 'SICK' | 'LEAVE' | 'PERMIT' | 'DINAS_LUAR';

const LEAVE_TYPE_BADGE_MAP: Record<string, { category: ApprovalBadgeCategory; label: string }> = {
  CUTI_TAHUNAN: { category: 'LEAVE', label: 'Cuti Tahunan' },
  CUTI_ROSTER_NON_LOKAL: { category: 'LEAVE', label: 'Cuti Roster' },
  CUTI_SAKIT: { category: 'SICK', label: 'Cuti Sakit (SKD)' },
  CUTI_MELAHIRKAN: { category: 'LEAVE', label: 'Cuti Melahirkan' },
  CUTI_MENIKAH: { category: 'LEAVE', label: 'Cuti Menikah' },
  CUTI_BESAR: { category: 'LEAVE', label: 'Cuti Besar' },
  CUTI_KHUSUS: { category: 'LEAVE', label: 'Cuti Khusus' },
  IZIN_DUKA: { category: 'PERMIT', label: 'Izin Duka' },
  IZIN_KEPERLUAN_PRIBADI: { category: 'PERMIT', label: 'Izin Pribadi' },
  IZIN_PRIBADI: { category: 'PERMIT', label: 'Izin Pribadi' },
  IZIN_KHUSUS: { category: 'PERMIT', label: 'Izin Khusus' }
};

const TEXT_BADGE_RULES: Array<{ pattern: RegExp; category: ApprovalBadgeCategory; label: string }> = [
  { pattern: /\bdinas\s*luar\b/, category: 'DINAS_LUAR', label: 'Dinas Luar' },
  { pattern: /\b(sakit|skd)\b/, category: 'SICK', label: 'Cuti Sakit (SKD)' },
  { pattern: /\bcuti\s+tahunan\b/, category: 'LEAVE', label: 'Cuti Tahunan' },
  { pattern: /\bcuti\s+roster\b/, category: 'LEAVE', label: 'Cuti Roster' },
  { pattern: /\bmelahirkan\b/, category: 'LEAVE', label: 'Cuti Melahirkan' },
  { pattern: /\b(menikah|nikah)\b/, category: 'LEAVE', label: 'Cuti Menikah' },
  { pattern: /\bcuti\s+besar\b/, category: 'LEAVE', label: 'Cuti Besar' },
  { pattern: /\bcuti\s+khusus\b/, category: 'LEAVE', label: 'Cuti Khusus' },
  { pattern: /\bcuti\b/, category: 'LEAVE', label: 'Cuti' },
  { pattern: /\b(duka|meninggal|takziah)\b/, category: 'PERMIT', label: 'Izin Duka' },
  { pattern: /\b(keperluan\s+pribadi|izin\s+pribadi)\b/, category: 'PERMIT', label: 'Izin Pribadi' },
  { pattern: /\bizin\s+khusus\b/, category: 'PERMIT', label: 'Izin Khusus' }
];

function formatLeaveCodeLabel(rawCode: string): string {
  return rawCode
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Resolves the canonical category and display label for an approved
 * LEAVE, PERMIT, or DINAS_LUAR request across HR tables, exports, and calendars.
 */
export function resolveApprovalBadge(app: ApprovalItem): { category: ApprovalBadgeCategory; label: string } {
  if (app.type === 'DINAS_LUAR') {
    return { category: 'DINAS_LUAR', label: 'Dinas Luar' };
  }

  const rawLeaveType = String(app.leaveType || '').toUpperCase().trim();
  if (rawLeaveType) {
    if (LEAVE_TYPE_BADGE_MAP[rawLeaveType]) {
      return LEAVE_TYPE_BADGE_MAP[rawLeaveType];
    }
    if (rawLeaveType.includes('SAKIT')) {
      return { category: 'SICK', label: 'Cuti Sakit (SKD)' };
    }
    if (rawLeaveType.startsWith('CUTI_')) {
      return { category: 'LEAVE', label: formatLeaveCodeLabel(rawLeaveType) };
    }
    if (rawLeaveType.startsWith('IZIN_')) {
      return { category: 'PERMIT', label: formatLeaveCodeLabel(rawLeaveType) };
    }
  }

  // Strip "potong cuti" (often appended to sick/permit titles) before scanning for generic "cuti".
  const combinedText = `${app.title || ''} ${app.description || ''}`
    .toLowerCase()
    .replace(/potong\s+cuti/g, ' ');

  for (const rule of TEXT_BADGE_RULES) {
    if (rule.pattern.test(combinedText)) {
      return { category: rule.category, label: rule.label };
    }
  }

  if (app.type === 'LEAVE') {
    return { category: 'LEAVE', label: 'Cuti' };
  }
  return { category: 'PERMIT', label: 'Izin Resmi' };
}

export function formatLocalYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalYMD(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return isNaN(dt.getTime()) ? null : dt;
}

export function expandLocalDateRange(startStr?: string, endStr?: string): string[] {
  const start = parseLocalYMD(startStr);
  const end = parseLocalYMD(endStr || startStr);
  if (!start || !end || start > end) return [];

  const dates: string[] = [];
  const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let guard = 0;
  while (cur <= end && guard < 366) {
    dates.push(formatLocalYMD(cur));
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return dates;
}

export function resolveApprovalDates(item: ApprovalItem): string[] {
  if (item.isEarlyReturnClosed && item.actualUsedDays === 0) {
    return [];
  }

  let dates: string[];
  if (Array.isArray(item.selectedDates) && item.selectedDates.length > 0) {
    dates = Array.from(
      new Set(
        item.selectedDates
          .map(d => String(d).slice(0, 10))
          .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      )
    ).sort();
  } else {
    dates = expandLocalDateRange(item.startDate, item.endDate || item.startDate);
  }

  if (item.isEarlyReturnClosed && item.endDate) {
    const truncatedEnd = item.endDate.slice(0, 10);
    dates = dates.filter(d => d <= truncatedEnd);
  }

  return dates;
}

export function matchesEmployeeRecord(
  employee: { id: string; nik?: string; name?: string },
  record: { employeeId?: string; employeeNik?: string; employeeName?: string }
): boolean {
  if (record.employeeId && record.employeeId === employee.id) return true;
  if (employee.nik && record.employeeNik && record.employeeNik.trim().toLowerCase() === employee.nik.trim().toLowerCase()) return true;
  if (employee.name && record.employeeName && record.employeeName.trim().toLowerCase() === employee.name.trim().toLowerCase()) return true;
  return false;
}

export function getNationalHolidays(year: number): Record<string, string> {
  return {
    [`${year}-01-01`]: 'Tahun Baru Masehi',
    [`${year}-01-29`]: 'Tahun Baru Imlek',
    [`${year}-03-20`]: 'Hari Raya Nyepi',
    [`${year}-03-21`]: 'Hari Raya Idul Fitri (Hari 1)',
    [`${year}-03-22`]: 'Hari Raya Idul Fitri (Hari 2)',
    [`${year}-04-03`]: 'Wafat Yesus Kristus',
    [`${year}-05-01`]: 'Hari Buruh Internasional',
    [`${year}-05-14`]: 'Kenaikan Yesus Kristus',
    [`${year}-05-31`]: 'Hari Raya Waisak',
    [`${year}-06-01`]: 'Hari Lahir Pancasila',
    [`${year}-06-27`]: 'Hari Raya Idul Adha',
    [`${year}-07-16`]: 'Tahun Baru Islam',
    [`${year}-08-17`]: 'Hari Kemerdekaan RI',
    [`${year}-09-25`]: 'Maulid Nabi Muhammad SAW',
    [`${year}-12-25`]: 'Hari Raya Natal'
  };
}
