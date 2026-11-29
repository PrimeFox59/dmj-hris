import { ApprovalItem } from '../types';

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
