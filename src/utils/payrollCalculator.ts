import { Employee, Project, PayrollRecord, SalaryRuleConfig, AttendanceRecord, ProjectPayrollAllocation, getEmployeeAssignedProjects, KasbonRecord, SalaryDailyDivisorMode, ApprovalItem } from '../types';
import { getPtkpDetails, resolvePtkpStatus } from './taxHelper';
import { matchesEmployeeRecord, parseLocalYMD, resolveApprovalDates } from './workDateHelper';

export function formatIDR(amount: number, isMasked: boolean = false): string {
  if (isMasked) {
    return 'Rp ••••••••';
  }
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(amount);
}

export function formatSalaryDisplay(amount: number, isVisible: boolean = false): string {
  if (!isVisible) {
    return 'Rp ••••••••';
  }
  return formatIDR(amount);
}

export interface DailySalaryDivisorResult {
  workingDays: number;
  dailyDivisor: number;
  divisorMode: SalaryDailyDivisorMode;
  isOffice: boolean;
  categoryLabel: string;
  explanation: string;
}

/**
 * Menghitung pembagi hari kerja (Divisor By Day) dan target hari kerja:
 * - Office (Kantor Pusat): Mengikuti hari kerja yang di-set oleh HRD (default 21/22 HK), 25 HK, 30 HK, atau custom
 * - Proyek (Site Lapangan): Standar 30 hari kalender, 25 hari kerja, mengikuti hari kerja HRD, atau custom
 */
export function resolveDailySalaryDivisor(
  employee: Employee,
  projects: Project[] = [],
  rules?: SalaryRuleConfig,
  customWorkingDays?: number
): DailySalaryDivisorResult {
  const isOffice = isEmployeeInOffice(employee, projects);
  const assignedProject = projects?.find(p => p.id === employee.assignedProjectId || p.code === employee.assignedProjectId);
  const hasCustomWorkingDays = customWorkingDays !== undefined && customWorkingDays > 0;

  if (isOffice) {
    const mode: SalaryDailyDivisorMode = rules?.officeDailyDivisorMode || 'OFFICE_WORKING_DAYS';
    const workingDays = hasCustomWorkingDays
      ? customWorkingDays
      : (rules?.standardWorkDaysPerMonth || 22);
    let divisorDays = 22;

    if (mode === 'OFFICE_WORKING_DAYS') {
      divisorDays = workingDays;
    } else if (mode === 'PROJECT_25') {
      divisorDays = 25;
    } else if (mode === 'CALENDAR_30') {
      divisorDays = 30;
    } else if (mode === 'CUSTOM') {
      divisorDays = rules?.officeDailyDivisorDays || 22;
    }

    const explanation = mode === 'OFFICE_WORKING_DAYS'
      ? `Hari Kerja HRD (${divisorDays} HK Office)`
      : mode === 'PROJECT_25'
      ? `25 Hari Kerja (Office)`
      : mode === 'CALENDAR_30'
      ? `30 Hari Kalender (Office)`
      : `Kustom (${divisorDays} Hari Office)`;

    return {
      workingDays,
      dailyDivisor: Math.max(1, divisorDays),
      divisorMode: mode,
      isOffice: true,
      categoryLabel: 'Office / Kantor Pusat',
      explanation
    };
  } else {
    // Proyek (Site Lapangan / Smelter / Konstruksi)
    const projectPayrollRule = assignedProject?.customRules?.payrollRule;
    const mode: SalaryDailyDivisorMode = projectPayrollRule?.dailyDivisorMode || rules?.projectDailyDivisorMode || 'CALENDAR_30';
    let divisorDays = 30;

    if (mode === 'CALENDAR_30') {
      divisorDays = 30;
    } else if (mode === 'PROJECT_25') {
      divisorDays = 25;
    } else if (mode === 'OFFICE_WORKING_DAYS') {
      divisorDays = hasCustomWorkingDays ? customWorkingDays : (rules?.standardWorkDaysPerMonth || 22);
    } else if (mode === 'CUSTOM') {
      divisorDays = projectPayrollRule?.customDailyDivisorDays || rules?.projectDailyDivisorDays || 30;
    }

    const workingDays = hasCustomWorkingDays
      ? customWorkingDays
      : mode === 'OFFICE_WORKING_DAYS'
      ? (rules?.standardWorkDaysPerMonth || divisorDays)
      : (rules?.projectStandardWorkDaysPerMonth || divisorDays);

    const projectName = assignedProject?.name || 'Site Proyek';
    const explanation = mode === 'CALENDAR_30'
      ? `30 Hari Kalender (${projectName})`
      : mode === 'PROJECT_25'
      ? `25 Hari Kerja Proyek (${projectName})`
      : mode === 'OFFICE_WORKING_DAYS'
      ? `Hari Kerja HRD (${divisorDays} HK - ${projectName})`
      : `Kustom (${divisorDays} Hari - ${projectName})`;

    return {
      workingDays,
      dailyDivisor: Math.max(1, divisorDays),
      divisorMode: mode,
      isOffice: false,
      categoryLabel: projectName,
      explanation
    };
  }
}

export interface EmployeeAuditOverride {
  customLatePenaltyAmount?: number;
  customDailyRate?: number;
  customKasbonDeduction?: number;
  customKasbonNote?: string;
  presentDays?: number;
  leaveDays?: number;
  unpaidLeaveDays?: number;
  alphaDays?: number;
  lateDays?: number;
  lateMinutes?: number;
  overtimeHours?: number;
  isLatePenaltyWaived?: boolean;
  validated?: boolean;
  notes?: string;
}

/**
 * Cek apakah karyawan bertugas di Kantor Pusat (Office).
 * Sesuai aturan:
 * - Karyawan Office: Denda keterlambatan Rp 50.000 / jam
 * - Selain Office (Site Proyek Lapangan): Bebas denda keterlambatan (Rp 0)
 */
export function isEmployeeInOffice(employee: Employee, projects: Project[] = []): boolean {
  if (!employee) return false;

  const assignedProj = projects?.find(p => p.id === employee.assignedProjectId || p.code === employee.assignedProjectId);
  if (assignedProj) {
    if (
      assignedProj.isHeadOffice ||
      assignedProj.code === 'PRJ-001' ||
      assignedProj.id === 'PRJ-001' ||
      (assignedProj.name && assignedProj.name.toUpperCase().includes('KANTOR PUSAT'))
    ) {
      return true;
    }
    return false;
  }

  const pid = String(employee.assignedProjectId || '').toUpperCase();
  if (pid === 'PRJ-001' || pid.includes('HEAD_OFFICE') || pid === 'OFFICE') {
    return true;
  }

  const dept = String(employee.department || '').toUpperCase();
  if (
    dept.includes('HEAD OFFICE') || 
    dept.includes('MANAGEMENT SUPPORT') ||
    dept.includes('DIREKSI') ||
    dept.includes('FINANCE') ||
    dept.includes('ACCOUNTING') ||
    dept.includes('HR')
  ) {
    return true;
  }

  return false;
}

const NON_PRESENT_ATTENDANCE_STATUSES = new Set<string>(['LEAVE', 'SICK', 'PERMIT', 'ALPA']);

export function calculateEmployeePayroll(
  employee: Employee,
  attendances: AttendanceRecord[],
  projects: Project[],
  rules: SalaryRuleConfig,
  periodStr: string = "September 2026",
  startDate?: string,
  endDate?: string,
  customWorkingDays?: number,
  auditOverride?: EmployeeAuditOverride,
  activeKasbonRecords?: KasbonRecord[],
  approvals?: ApprovalItem[],
  weeklyOffDays?: number[]
): PayrollRecord {
  const normStart = startDate ? startDate.slice(0, 10) : undefined;
  const normEnd = endDate ? endDate.slice(0, 10) : undefined;

  // Filter attendance records by employee and optional date range [startDate, endDate]
  const rawEmpAttendances = attendances.filter(a => {
    if (!matchesEmployeeRecord(employee, a)) return false;
    const attDate = a.date ? a.date.slice(0, 10) : '';
    if (normStart && attDate < normStart) return false;
    if (normEnd && attDate > normEnd) return false;
    return true;
  });

  // Deduplicate multiple attendance logs on the same date to prevent double-counting presentDays & late fines
  const uniqueAttendanceByDate = new Map<string, AttendanceRecord>();
  rawEmpAttendances.forEach((a, idx) => {
    const dateKey = a.date ? a.date.slice(0, 10) : `__nodate_${a.id || idx}`;
    const existing = uniqueAttendanceByDate.get(dateKey);
    if (!existing) {
      uniqueAttendanceByDate.set(dateKey, a);
    } else if (
      (NON_PRESENT_ATTENDANCE_STATUSES.has(existing.status) && !NON_PRESENT_ATTENDANCE_STATUSES.has(a.status)) ||
      (existing.isLate && !a.isLate) ||
      (existing.approvalStatus !== 'APPROVED' && a.approvalStatus === 'APPROVED')
    ) {
      uniqueAttendanceByDate.set(dateKey, a);
    }
  });
  const empAttendances = Array.from(uniqueAttendanceByDate.values());
  const presentAttendances = empAttendances.filter(a => !NON_PRESENT_ATTENDANCE_STATUSES.has(a.status));
  const presentDateSet = new Set(
    presentAttendances.map(a => (a.date || '').slice(0, 10)).filter(Boolean)
  );

  const divisorInfo = resolveDailySalaryDivisor(employee, projects, rules, customWorkingDays);
  const workingDays = divisorInfo.workingDays;
  const dailyDivisor = divisorInfo.dailyDivisor;
  const isOffice = divisorInfo.isOffice;

  // Actual count: STRICTLY REAL PRESENT ATTENDANCES (NO DUMMY FALLBACK)
  const actualPresentDays = presentAttendances.length;

  const presentDays = auditOverride?.presentDays !== undefined 
    ? auditOverride.presentDays 
    : actualPresentDays;

  // Compute paid leave & unpaid leave days from APPROVED approvals within [startDate, endDate]
  const offDaysSet = Array.isArray(weeklyOffDays) && weeklyOffDays.length > 0 ? new Set(weeklyOffDays) : null;
  const isWorkingDate = (dStr: string): boolean => {
    if (!offDaysSet) return true;
    const dt = parseLocalYMD(dStr);
    return dt ? !offDaysSet.has(dt.getDay()) : true;
  };
  const isInPeriodRange = (dStr: string): boolean => {
    if (normStart && dStr < normStart) return false;
    if (normEnd && dStr > normEnd) return false;
    return true;
  };

  const paidLeaveDateSet = new Set<string>();
  const unpaidLeaveDateSet = new Set<string>();

  if (Array.isArray(approvals) && approvals.length > 0) {
    approvals.forEach(a => {
      if (a.status !== 'APPROVED') return;
      if (!matchesEmployeeRecord(employee, a)) return;

      const isSick = a.leaveType === 'CUTI_SAKIT' || (a.type === 'PERMIT' && Boolean(a.title?.toLowerCase().includes('sakit')));
      const isLeaveType = a.type === 'LEAVE';
      const isPermitType = a.type === 'PERMIT';
      if (!isLeaveType && !isPermitType && !isSick) return;

      const allWorkingDates = resolveApprovalDates(a).filter(isWorkingDate);
      if (allWorkingDates.length === 0) return;

      const datesInRange = allWorkingDates.filter(isInPeriodRange);
      if (datesInRange.length === 0) return;

      const explicitUnpaid = Math.max(0, Number(a.unpaidLeaveDays) || 0);

      if (isLeaveType || isSick) {
        if (explicitUnpaid > 0) {
          // Proportional/capped unpaid days: earlier days covered by quota, trailing days unpaid
          const unpaidTotal = (a.coveredByQuotaDays !== undefined && a.coveredByQuotaDays + explicitUnpaid === allWorkingDates.length)
            ? explicitUnpaid
            : Math.min(allWorkingDates.length, explicitUnpaid);
          const paidTotal = Math.max(0, allWorkingDates.length - unpaidTotal);
          allWorkingDates.forEach((dStr, idx) => {
            if (!isInPeriodRange(dStr) || presentDateSet.has(dStr)) return;
            if (idx < paidTotal) {
              paidLeaveDateSet.add(dStr);
            } else {
              unpaidLeaveDateSet.add(dStr);
            }
          });
        } else {
          datesInRange.forEach(dStr => {
            if (!presentDateSet.has(dStr)) {
              paidLeaveDateSet.add(dStr);
            }
          });
        }
      } else {
        // Non-sick PERMIT: unpaid if explicit unpaidLeaveDays / over-quota / unpaid title / non-dispensation permit without quota coverage
        const titleLower = (a.title || '').toLowerCase();
        const isPermitUnpaid =
          explicitUnpaid > 0 ||
          Boolean(a.isOverQuota) ||
          titleLower.includes('unpaid') ||
          titleLower.includes('potong gaji') ||
          titleLower.includes('tanpa upah') ||
          (a.unpaidLeaveDays === undefined && !a.coveredByQuotaDays && !a.leaveDeductionWaived && a.leaveType !== 'IZIN_DUKA' && !/dispensasi|duka|resmi/i.test(titleLower));

        if (isPermitUnpaid) {
          if (explicitUnpaid > 0 && explicitUnpaid < allWorkingDates.length) {
            const unpaidTotal = Math.min(allWorkingDates.length, explicitUnpaid);
            const paidTotal = Math.max(0, allWorkingDates.length - unpaidTotal);
            allWorkingDates.forEach((dStr, idx) => {
              if (!isInPeriodRange(dStr) || presentDateSet.has(dStr)) return;
              if (idx < paidTotal) {
                paidLeaveDateSet.add(dStr);
              } else {
                unpaidLeaveDateSet.add(dStr);
              }
            });
          } else {
            datesInRange.forEach(dStr => {
              if (!presentDateSet.has(dStr)) {
                unpaidLeaveDateSet.add(dStr);
              }
            });
          }
        } else {
          datesInRange.forEach(dStr => {
            if (!presentDateSet.has(dStr)) {
              paidLeaveDateSet.add(dStr);
            }
          });
        }
      }
    });
  }

  // Also include HR-corrected attendance records with LEAVE/SICK/PERMIT not already covered by approvals
  empAttendances.forEach(att => {
    const dStr = (att.date || '').slice(0, 10);
    if (!dStr || !isWorkingDate(dStr) || presentDateSet.has(dStr)) return;
    if (paidLeaveDateSet.has(dStr) || unpaidLeaveDateSet.has(dStr)) return;
    if (att.status === 'LEAVE' || att.status === 'SICK') {
      paidLeaveDateSet.add(dStr);
    } else if (att.status === 'PERMIT') {
      unpaidLeaveDateSet.add(dStr);
    }
  });

  // Ensure disjoint sets (paid leave takes precedence if overlapping on same date)
  paidLeaveDateSet.forEach(dStr => {
    unpaidLeaveDateSet.delete(dStr);
  });

  const actualLeaveDays = paidLeaveDateSet.size;
  const actualUnpaidLeaveDays = unpaidLeaveDateSet.size;

  const leaveDays = auditOverride?.leaveDays ?? actualLeaveDays;

  const unpaidLeaveDays = auditOverride?.unpaidLeaveDays ?? actualUnpaidLeaveDays;

  // Gaji Pokok Harian (Ditentukan Finance / Audit Override atau Otomatis Gaji Pokok / Pembagi Hari Kerja)
  const defaultDailyBase = Math.round(employee.baseSalary / Math.max(1, dailyDivisor));
  const dailyBaseSalary = (auditOverride?.customDailyRate !== undefined && auditOverride.customDailyRate > 0)
    ? auditOverride.customDailyRate
    : defaultDailyBase;

  // Alpha / Mangkir (Hari Kerja Target - Hadir - Cuti - Unpaid)
  const calculatedAlphaDays = Math.max(0, workingDays - presentDays - leaveDays - unpaidLeaveDays);
  const alphaDays = auditOverride?.alphaDays !== undefined
    ? auditOverride.alphaDays
    : calculatedAlphaDays;

  const alphaDeduction = alphaDays * dailyBaseSalary;
  const unpaidLeaveDeduction = unpaidLeaveDays * dailyBaseSalary;

  // Calculate late statistics & deductions
  // Keterlambatan dianggap bebas denda (waived) jika disetujui HR tanpa potongan (deductionWaived === true),
  // namun TETAP dihitung terlambat di statistik hari/menit keterlambatan (allLates).
  const isLateWaived = (a: AttendanceRecord) => {
    if (a.deductionWaived === true || a.isLateDeductionWaived === true) return true;
    if (a.deductionWaived === false || a.isLateDeductionWaived === false) return false;
    return a.approvalStatus === 'APPROVED';
  };

  const allLates = presentAttendances.filter(a => a.isLate);
  const waivedLates = presentAttendances.filter(a => a.isLate && isLateWaived(a));
  const penalizedLates = presentAttendances.filter(a => a.isLate && !isLateWaived(a));
  const lateDays = auditOverride?.lateDays !== undefined ? auditOverride.lateDays : allLates.length;

  let totalLateMinutes = 0;
  let penalizedLateMinutes = 0;
  allLates.forEach(late => {
    totalLateMinutes += (late.lateMinutes || 0);
  });
  penalizedLates.forEach(late => {
    penalizedLateMinutes += (late.lateMinutes || 0);
  });

  if (auditOverride?.lateMinutes !== undefined) {
    totalLateMinutes = auditOverride.lateMinutes;
    penalizedLateMinutes = auditOverride.lateMinutes;
  }

  // Aturan Pemotongan Keterlambatan DMJ HRIS:
  // - Karyawan di Office / Kantor Pusat: Denda keterlambatan Rp 50.000 / jam
  // - Selain Office (Site Proyek Lapangan): Bebas potongan jika terlambat (Rp 0)
  const officeHourlyPenalty = rules.officeLatePenaltyPerHour || 50000;
  const gracePeriod = rules.lateGracePeriodMinutes ?? 15;

  let unapprovedLateDeduction = 0;
  let lateHours = 0;
  let lateDeductionNote = '';

  if (isOffice) {
    if (auditOverride?.isLatePenaltyWaived) {
      unapprovedLateDeduction = 0;
      lateDeductionNote = 'Dispensasi HR Manager (Denda Dibebaskan)';
    } else if (auditOverride?.customLatePenaltyAmount !== undefined) {
      unapprovedLateDeduction = Math.max(0, auditOverride.customLatePenaltyAmount);
      lateHours = Math.ceil(unapprovedLateDeduction / officeHourlyPenalty);
      lateDeductionNote = `${lateHours} Jam Terlambat (@ Rp ${officeHourlyPenalty.toLocaleString('id-ID')}/jam)`;
    } else if (auditOverride?.lateMinutes !== undefined) {
      const effectiveMinutes = Math.max(0, auditOverride.lateMinutes - gracePeriod);
      lateHours = Math.ceil(effectiveMinutes / 60);
      unapprovedLateDeduction = lateHours * officeHourlyPenalty;
      lateDeductionNote = `${lateHours} Jam Terlambat (${auditOverride.lateMinutes} mnt) @ Rp ${officeHourlyPenalty.toLocaleString('id-ID')}/jam`;
    } else {
      penalizedLates.forEach(late => {
        const effectiveMinutes = Math.max(0, (late.lateMinutes || 0) - gracePeriod);
        if (effectiveMinutes > 0) {
          const hours = Math.ceil(effectiveMinutes / 60);
          lateHours += hours;
          unapprovedLateDeduction += hours * officeHourlyPenalty;
        }
      });
      if (unapprovedLateDeduction > 0) {
        lateDeductionNote = `${lateHours} Jam Terlambat (${penalizedLateMinutes} mnt, ${penalizedLates.length} hari) @ Rp ${officeHourlyPenalty.toLocaleString('id-ID')}/jam${waivedLates.length > 0 ? ` • ${waivedLates.length}x Bebas Denda` : ''}`;
      } else if (waivedLates.length > 0) {
        lateDeductionNote = `${waivedLates.length}x Terlambat (${totalLateMinutes} mnt) — Disetujui HR Bebas Denda`;
      } else if (totalLateMinutes > 0 && totalLateMinutes <= gracePeriod) {
        lateDeductionNote = `Terlambat ${totalLateMinutes} mnt (Toleransi ${gracePeriod} mnt)`;
      } else {
        lateDeductionNote = 'Tepat Waktu (0 Menit Terlambat)';
      }
    }
  } else {
    // Selain office (Site Lapangan) bebas potongan keterlambatan
    unapprovedLateDeduction = 0;
    if (allLates.length > 0) {
      lateDeductionNote = `${allLates.length}x Terlambat (${totalLateMinutes} mnt) • Bebas Potongan Denda Site`;
    } else {
      lateDeductionNote = 'Bebas Potongan Denda Site (Nihil)';
    }
  }

  // Calculate Overtime: STRICTLY 0 UNLESS AUDITED/APPROVED (NO DUMMY 16 HOURS!)
  const hourlyBaseRate = Math.round(employee.baseSalary / rules.overtimeFormula.hourlyRateDivisor);
  const overtimeHours = auditOverride?.overtimeHours !== undefined 
    ? auditOverride.overtimeHours 
    : 0;
  const overtimePay = Math.round(
    overtimeHours * (rules.overtimeFormula.subsequentHourRateMultiplier * hourlyBaseRate)
  );

  // Allowances (Daily allowance strictly paid for actual days present!)
  const dailyAllowanceRate = (employee.dailyAllowance !== undefined && employee.dailyAllowance !== null)
    ? employee.dailyAllowance
    : (rules.defaultDailyAllowance ?? 50000);
  const dailyAllowanceTotal = presentDays * dailyAllowanceRate;

  const isRemoteSite = employee.assignedProjectId !== 'PRJ-HQ-04' && employee.workLocationType === 'NON_LOKAL';
  const defaultProjectAllowance = rules.remoteProjectAllowance ?? 1500000;
  const projectAllowance = (employee.projectAllowance !== undefined && employee.projectAllowance !== null)
    ? employee.projectAllowance
    : (isRemoteSite ? defaultProjectAllowance : 0);

  const grossSalary = employee.baseSalary + (employee.fixedAllowance || 0) + dailyAllowanceTotal + projectAllowance + overtimePay;

  // Deductions (Flexible BPJS rates configured by Finance)
  const bpjsTkRate = rules.bpjsKetenagakerjaanRate !== undefined ? rules.bpjsKetenagakerjaanRate : 0.03;
  const bpjsKesRate = rules.bpjsKesehatanRate !== undefined ? rules.bpjsKesehatanRate : 0.01;
  const bpjsKetenagakerjaan = Math.round(employee.baseSalary * bpjsTkRate);
  const bpjsKesehatan = Math.round(employee.baseSalary * bpjsKesRate);
  
  // Tax PPh 21 estimation (progressive basic tier 5% on taxable income after PTKP or customizable rate)
  const ptkpInfo = getPtkpDetails(employee.ptkpStatus || (employee.maritalStatus ? resolvePtkpStatus(employee.maritalStatus, employee.dependents) : 'TK/0'));
  let pph21 = 0;
  if (rules.pph21Enabled !== false) {
    const annualGross = grossSalary * 12;
    const ptkp = ptkpInfo.annualAmount;
    const taxableAnnual = Math.max(0, annualGross - ptkp - (bpjsKetenagakerjaan * 12));
    const effectivePphRate = rules.pph21CustomRate !== undefined ? rules.pph21CustomRate : 0.05;
    pph21 = Math.round((taxableAnnual * effectivePphRate) / 12);
  }

  // Kasbon Pribadi & Cicilan Pinjaman Karyawan
  let kasbonDeduction = 0;
  let kasbonDeductionNote = '';
  let kasbonRemainingBalance = 0;
  let kasbonRecordId = '';

  if (auditOverride?.customKasbonDeduction !== undefined) {
    kasbonDeduction = auditOverride.customKasbonDeduction;
    kasbonDeductionNote = auditOverride.customKasbonNote || `Potongan Kasbon Disesuaikan Manual: Rp ${kasbonDeduction.toLocaleString('id-ID')}`;
  } else if (Array.isArray(activeKasbonRecords) && activeKasbonRecords.length > 0) {
    const empKasbons = activeKasbonRecords.filter(k =>
      (k.employeeId === employee.id || (employee.nik && k.employeeNik === employee.nik)) &&
      (k.status === 'APPROVED' || k.status === 'DISBURSED' || (k as any).status === 'ACTIVE') &&
      k.remainingBalance > 0
    );

    const normalizePeriod = (p?: string) => (p || '').toLowerCase().replace(/^periode\s+/i, '').trim();
    const targetPeriodNorm = normalizePeriod(periodStr);

    empKasbons.forEach(k => {
      // Periksa apakah jadwal cicilan kasbon ini jatuh tempo pada periode ini
      const matchingSchedule = Array.isArray(k.installments)
        ? k.installments.find(inst => normalizePeriod(inst.period) === targetPeriodNorm)
        : undefined;

      if (matchingSchedule && !matchingSchedule.isDeducted) {
        const dueAmount = Math.min(k.remainingBalance, matchingSchedule.amount);
        kasbonDeduction += dueAmount;
        kasbonRecordId = k.id;
        const remainingAfter = Math.max(0, k.remainingBalance - dueAmount);
        kasbonRemainingBalance += remainingAfter;

        if (k.repaymentType === 'TOTAL_BULANAN') {
          kasbonDeductionNote = `Pelunasan Kasbon Sekaligus (Lunas)`;
        } else {
          kasbonDeductionNote = `Cicilan Kasbon Ke-${matchingSchedule.installmentNumber} dari ${k.totalInstallments} Bulan (Sisa Pokok: Rp ${remainingAfter.toLocaleString('id-ID')})`;
        }
      } else if (!matchingSchedule && k.startPeriod && normalizePeriod(k.startPeriod) === targetPeriodNorm) {
        const dueAmount = k.repaymentType === 'TOTAL_BULANAN'
          ? Math.min(k.remainingBalance, k.amount)
          : Math.min(k.remainingBalance, k.monthlyDeduction);
        kasbonDeduction += dueAmount;
        kasbonRecordId = k.id;
        const remainingAfter = Math.max(0, k.remainingBalance - dueAmount);
        kasbonRemainingBalance += remainingAfter;

        if (k.repaymentType === 'TOTAL_BULANAN') {
          kasbonDeductionNote = `Pelunasan Kasbon Sekaligus (Lunas)`;
        } else {
          kasbonDeductionNote = `Cicilan Kasbon Ke-1 dari ${k.totalInstallments} Bulan (Sisa Pokok: Rp ${remainingAfter.toLocaleString('id-ID')})`;
        }
      }
    });
  }

  const totalDeductions = unapprovedLateDeduction + unpaidLeaveDeduction + alphaDeduction + bpjsKetenagakerjaan + bpjsKesehatan + pph21 + kasbonDeduction;
  const netSalary = Math.max(0, grossSalary - totalDeductions);

  // Proportional Multi-Project Payroll Allocation
  // Jika 1 user terlibat banyak proyek (misal 3 proyek), maka beban gaji & biaya tenaga kerja
  // dibagi rata ke seluruh proyek tersebut (1/N porsi tiap proyek).
  // Total akumulasi di resume konsolidasi enterprise tetap 100% akurat sesuai data aktual tanpa duplikasi.
  const assignedProjects = getEmployeeAssignedProjects(employee, projects);
  const numProjects = Math.max(1, assignedProjects.length);

  const projectAllocations: ProjectPayrollAllocation[] = [];
  const baseCostPerProject = Math.floor(grossSalary / numProjects);
  const remainderCost = grossSalary - (baseCostPerProject * numProjects);

  const baseHoursPerProject = Math.floor((presentDays * 8) / numProjects);
  const remainderHours = (presentDays * 8) - (baseHoursPerProject * numProjects);

  const basePercentage = Math.floor(100 / numProjects);
  const remainderPercentage = 100 - (basePercentage * numProjects);

  assignedProjects.forEach((proj, idx) => {
    const allocatedCost = idx === 0 ? baseCostPerProject + remainderCost : baseCostPerProject;
    const allocatedHours = idx === 0 ? baseHoursPerProject + remainderHours : baseHoursPerProject;
    const percentage = idx === 0 ? basePercentage + remainderPercentage : basePercentage;

    const otherProjects = assignedProjects.filter(p => p.id !== proj.id);
    const otherProjectCodes = otherProjects.map(p => p.code || p.id);
    const otherProjectNames = otherProjects.map(p => p.name);
    const allAssignedProjectCodes = assignedProjects.map(p => p.code || p.id);
    const allAssignedProjectNames = assignedProjects.map(p => p.name);

    const note = numProjects > 1
      ? `Terlibat di ${numProjects} Proyek: ${assignedProjects.map(p => `[${p.code || p.id}] ${p.name}`).join(', ')} (Alokasi 1/${numProjects} Beban Gaji)`
      : 'Penugasan Penuh Proyek Tunggal (100%)';

    projectAllocations.push({
      projectId: proj.id,
      projectCode: proj.code || proj.id,
      projectName: proj.name,
      allocatedHours,
      allocatedCost,
      percentage,
      totalProjectsCount: numProjects,
      otherProjectCodes,
      otherProjectNames,
      allAssignedProjectCodes,
      allAssignedProjectNames,
      note
    });
  });

  return {
    id: `PAY-${employee.id}-${periodStr.replace(/\s+/g, '')}`,
    employeeId: employee.id,
    employeeName: employee.name,
    nik: employee.nik,
    department: employee.department,
    position: employee.position,
    period: periodStr,
    workingDays,
    presentDays,
    lateDays,
    lateMinutes: totalLateMinutes,
    lateHours,
    isOfficeEmployee: isOffice,
    lateDeductionRate: officeHourlyPenalty,
    lateDeductionNote,
    unapprovedLateDeduction,
    overtimeHours,
    overtimePay,
    leaveDays,
    unpaidLeaveDays,
    unpaidLeaveDeduction,
    alphaDays,
    alphaDeduction,
    dailyRate: dailyBaseSalary,
    dailyDivisor,
    dailyDivisorMode: divisorInfo.divisorMode,
    divisorExplanation: divisorInfo.explanation,
    hrValidationStatus: auditOverride?.validated ? 'VALIDATED_BY_HR' : 'PENDING_VALIDATION',
    validationNotes: auditOverride?.notes,
    baseSalary: employee.baseSalary,
    fixedAllowance: employee.fixedAllowance,
    dailyAllowanceTotal,
    projectAllowance,
    grossSalary,
    bpjsKetenagakerjaan,
    bpjsKesehatan,
    pph21,
    ptkpStatus: ptkpInfo.code,
    ptkpAnnual: ptkpInfo.annualAmount,
    terCategory: ptkpInfo.terCategory,
    kasbonDeduction,
    kasbonDeductionNote,
    kasbonRemainingBalance,
    kasbonRecordId,
    totalDeductions,
    netSalary,
    projectAllocations,
    status: 'APPROVED',
    paymentDate: '2026-09-25'
  };
}
