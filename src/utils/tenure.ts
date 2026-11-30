export interface TenureInfo {
  years: number;
  months: number;
  days: number;
  isEligibleForAnnualLeave: boolean;
  label: string;
}

/**
 * Menghitung masa kerja (tenure) berdasarkan joinDate (YYYY-MM-DD)
 * terhadap tanggal hari ini di zona waktu Asia/Jakarta.
 * Karyawan dengan masa kerja < 1 tahun belum berhak atas jatah cuti tahunan.
 */
export function calculateTenure(joinDate?: string | null): TenureInfo {
  if (!joinDate || typeof joinDate !== 'string') {
    return { years: 0, months: 0, days: 0, isEligibleForAnnualLeave: false, label: 'Belum Diatur' };
  }

  const match = joinDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return { years: 0, months: 0, days: 0, isEligibleForAnnualLeave: false, label: 'Belum Diatur' };
  }

  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);

  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const [ty, tm, td] = todayStr.split('-').map(Number);

  if (ty < jy || (ty === jy && tm < jm) || (ty === jy && tm === jm && td < jd)) {
    return { years: 0, months: 0, days: 0, isEligibleForAnnualLeave: false, label: 'Belum Bergabung' };
  }

  let years = ty - jy;
  let months = tm - jm;
  let days = td - jd;

  if (days < 0) {
    const prevMonthLastDay = new Date(ty, tm - 1, 0).getDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }

  const isEligibleForAnnualLeave = years >= 1;
  let label = '';
  if (years >= 1) {
    label = months > 0 ? `${years} Tahun ${months} Bulan` : `${years} Tahun`;
  } else if (months > 0) {
    label = days > 0 ? `${months} Bulan ${days} Hari` : `${months} Bulan`;
  } else {
    label = `${days} Hari`;
  }

  return { years, months, days, isEligibleForAnnualLeave, label };
}

/**
 * Mengembalikan jatah cuti tahunan efektif:
 * Otomatis 0 apabila masa kerja < 1 tahun.
 */
export function resolveEffectiveLeaveQuota(
  emp?: { joinDate?: string | null; leaveQuota?: number | null } | null
): number {
  if (!emp) return 0;
  if (!calculateTenure(emp.joinDate).isEligibleForAnnualLeave) return 0;
  return typeof emp.leaveQuota === 'number' ? emp.leaveQuota : 12;
}
