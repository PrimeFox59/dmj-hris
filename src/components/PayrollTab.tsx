import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  Printer,
  Download,
  CheckCircle2,
  Calendar,
  Eye,
  EyeOff,
  X,
  CreditCard,
  Building,
  Shield,
  QrCode,
  Briefcase,
  TrendingUp,
  Clock,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  UserCheck,
  Edit3,
  ArrowRight,
  RotateCcw,
  Calculator,
  Check,
  Send,
  Search,
  MoreVertical,
  Lock,
  Unlock,
  Bell,
  FileText,
  SlidersHorizontal,
  CalendarDays
} from 'lucide-react';
import { Employee, PayrollRecord, Project, SalaryRuleConfig, AttendanceRecord, SystemRole, getEffectiveSystemRole, AnnualWorkCalendarConfig, WorkPeriodItem, getEmployeeAssignedProjects, KasbonRecord, KasbonRepaymentType, KasbonStatus, KasbonInstallmentSchedule, ApprovalItem, SalaryDailyDivisorMode } from '../types';
import { api } from '../services/api';
import { rtcService } from '../services/rtcService';
import { formatSalaryDisplay, calculateEmployeePayroll, EmployeeAuditOverride, isEmployeeInOffice, resolveDailySalaryDivisor } from '../utils/payrollCalculator';
import { getPtkpDetails, resolvePtkpStatus } from '../utils/taxHelper';
import { EmployeeTimesheetDetailModal } from './EmployeeTimesheetDetailModal';
import { PayrollDailyDivisorSettingsModal } from './PayrollDailyDivisorSettingsModal';
import { PayrollRulesAndVisibilityModal } from './PayrollRulesAndVisibilityModal';
import { ExcelHeaderCell, useExcelTable, ActiveFiltersBar, ExcelColumnDefinition } from './ExcelColumnFilter';

interface PayrollTabProps {
  currentUser?: Employee;
  employees: Employee[];
  projects: Project[];
  attendances: AttendanceRecord[];
  salaryRules: SalaryRuleConfig;
  onUpdateSalaryRules?: (rules: SalaryRuleConfig) => void;
  workCalendar?: AnnualWorkCalendarConfig | null;
  selectedProjectId?: string;
  onSelectProjectId?: (projectId: string) => void;
  onUpdateEmployee?: (emp: Employee) => void;
  onUpdateAttendance?: (record: AttendanceRecord) => void;
  approvals?: ApprovalItem[];
  onSubmitApproval?: (item: ApprovalItem) => void;
  onUpdateApproval?: (id: string, reviewerNote?: string) => void;
  onRejectApproval?: (id: string, reviewerNote?: string) => void;
}

export const PayrollTab: React.FC<PayrollTabProps> = ({
  currentUser,
  employees,
  projects,
  attendances,
  salaryRules,
  onUpdateSalaryRules,
  workCalendar,
  selectedProjectId = 'ALL',
  onSelectProjectId,
  onUpdateEmployee,
  onUpdateAttendance,
  approvals = [],
  onSubmitApproval,
  onUpdateApproval,
  onRejectApproval
}) => {
  const currentRole: SystemRole = getEffectiveSystemRole(currentUser);
  const isSuperuser = currentRole === 'superuser';
  const isFinance = currentRole === 'finance';
  const isHR = currentRole === 'admin' || currentRole === 'hr' || currentUser?.role === 'HR_Manager';
  const isStaff = currentRole === 'staff';
  
  // Permissions: HR Manager, Finance, and Superuser can prepare and manage payroll
  const canManagePayroll = isHR || isFinance || isSuperuser;
  const isSelfOnly = !canManagePayroll;
  const isHRManagerOrSuper = isHR || isSuperuser;
  const isFinanceOrSuper = isFinance || isSuperuser;

  // Selected Period & Project Filter
  const [selectedPeriod, setSelectedPeriod] = useState<string>(() => {
    return localStorage.getItem('prime_payroll_selected_period') || 'Periode Oktober 2026';
  });
  const [currentProjectFilter, setCurrentProjectFilter] = useState<string>(selectedProjectId);
  const [activeSubView, setActiveSubView] = useState<'REKAP_GAJI' | 'ALOKASI_PROYEK' | 'PROYEKSI_EAC' | 'KASBON_PRIBADI'>('REKAP_GAJI');
  const [searchQuery, setSearchQuery] = useState('');
  const [validationFilter, setValidationFilter] = useState<'ALL' | 'PENDING' | 'VALIDATED'>('ALL');

  // KASBON PRIBADI & CICILAN STATE (Synced with SQLite Approvals + SSOT)
  const [localKasbonRecords, setLocalKasbonRecords] = useState<KasbonRecord[]>(() => {
    try {
      const saved = localStorage.getItem('prime_kasbon_records');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [
      {
        id: 'KSB-202610-001',
        employeeId: 'EMP-003',
        employeeName: 'Ahmad Fauzi',
        employeeNik: '3578012304900001',
        department: 'Operasional Lapangan',
        position: 'Site Coordinator',
        projectId: 'PRJ-002',
        projectCode: 'PRJ-002',
        projectName: 'Proyek Smelter Manyar',
        amount: 3000000,
        reason: 'Keperluan renovasi atap rumah tinggal keluarga di desa',
        repaymentType: 'CICILAN',
        totalInstallments: 3,
        monthlyDeduction: 1000000,
        startPeriod: 'Periode Oktober 2026',
        disbursementBankName: 'BCA',
        disbursementAccountNumber: '8220194812',
        disbursementAccountHolder: 'Ahmad Fauzi',
        status: 'DISBURSED',
        submittedAt: '2026-09-25T08:00:00.000Z',
        hrApprovedBy: 'Wahyuningsih (HR Manager)',
        hrApprovedAt: '2026-09-26T10:00:00.000Z',
        disbursedBy: 'Finance DMJ',
        disbursedAt: '2026-09-27T09:00:00.000Z',
        totalPaid: 1000000,
        remainingBalance: 2000000,
        installments: [
          { installmentNumber: 1, period: 'Periode Oktober 2026', amount: 1000000, isDeducted: true, deductedAt: '2026-10-25' },
          { installmentNumber: 2, period: 'Periode November 2026', amount: 1000000, isDeducted: false },
          { installmentNumber: 3, period: 'Periode Desember 2026', amount: 1000000, isDeducted: false }
        ],
        notes: 'Disetujui PM & HR Manager'
      }
    ];
  });

  // Merge local state with any KASBON approvals
  const allKasbonRecords = useMemo(() => {
    const map = new Map<string, KasbonRecord>();
    localKasbonRecords.forEach(k => map.set(k.id, k));

    approvals.forEach(a => {
      if (a.type === 'KASBON' && a.kasbonData) {
        const k = a.kasbonData;
        let syncedStatus: KasbonStatus = k.status;
        if (a.status === 'APPROVED') syncedStatus = 'DISBURSED';
        if (a.status === 'REJECTED') syncedStatus = 'REJECTED';

        map.set(k.id, {
          ...k,
          status: syncedStatus,
          hrReviewNote: a.reviewNote || k.hrReviewNote
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }, [localKasbonRecords, approvals]);

  const saveKasbonList = useCallback((newList: KasbonRecord[]) => {
    setLocalKasbonRecords(newList);
    try {
      localStorage.setItem('prime_kasbon_records', JSON.stringify(newList));
    } catch (e) {}
  }, []);

  const activeKasbonRecords = useMemo(() => {
    return allKasbonRecords.filter(k => k.status === 'APPROVED' || k.status === 'DISBURSED' || k.status === 'COMPLETED');
  }, [allKasbonRecords]);

  // Kasbon UI state
  const [isKasbonModalOpen, setIsKasbonModalOpen] = useState<boolean>(false);
  const [selectedKasbonDetail, setSelectedKasbonDetail] = useState<KasbonRecord | null>(null);
  const [kasbonFilterStatus, setKasbonFilterStatus] = useState<string>('ALL');
  const [kasbonEmpId, setKasbonEmpId] = useState<string>(currentUser?.id || employees[0]?.id || '');
  const [kasbonAmount, setKasbonAmount] = useState<number>(1500000);
  const [kasbonReason, setKasbonReason] = useState<string>('');
  const [kasbonRepaymentType, setKasbonRepaymentType] = useState<KasbonRepaymentType>('CICILAN');
  const [kasbonInstallments, setKasbonInstallments] = useState<number>(3);
  const [kasbonStartPeriod, setKasbonStartPeriod] = useState<string>(selectedPeriod);
  const [kasbonBankName, setKasbonBankName] = useState<string>('BCA');
  const [kasbonAccountNumber, setKasbonAccountNumber] = useState<string>('');
  const [kasbonAccountHolder, setKasbonAccountHolder] = useState<string>('');
  const [kasbonSuccessMsg, setKasbonSuccessMsg] = useState<string | null>(null);
  const [kasbonSearchQuery, setKasbonSearchQuery] = useState<string>('');

  const handleCreateKasbonDirect = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find(x => x.id === kasbonEmpId);
    if (!emp) return;

    const installmentCount = kasbonRepaymentType === 'TOTAL_BULANAN' ? 1 : Math.max(2, kasbonInstallments);
    const monthlyAmt = Math.round(kasbonAmount / installmentCount);
    const now = new Date();
    const nowIso = now.toISOString();

    const monthNamesIndo = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const startMonthIdx = now.getMonth();
    const startYear = now.getFullYear();

    const schedules: KasbonInstallmentSchedule[] = [];
    for (let i = 1; i <= installmentCount; i++) {
      const curM = (startMonthIdx + i - 1) % 12;
      const curY = startYear + Math.floor((startMonthIdx + i - 1) / 12);
      const pLabel = `Periode ${monthNamesIndo[curM]} ${curY}`;
      schedules.push({
        installmentNumber: i,
        period: pLabel,
        amount: i === installmentCount ? kasbonAmount - (monthlyAmt * (installmentCount - 1)) : monthlyAmt,
        isDeducted: false
      });
    }

    const assignedProj = projects.find(p => p.id === emp.assignedProjectId || p.code === emp.assignedProjectId);
    const newRecord: KasbonRecord = {
      id: `KSB-${Date.now().toString().slice(-6)}`,
      employeeId: emp.id,
      employeeName: emp.name,
      employeeNik: emp.nik,
      department: emp.department,
      position: emp.position,
      projectId: assignedProj?.id,
      projectCode: assignedProj?.code,
      projectName: assignedProj?.name,
      amount: kasbonAmount,
      reason: kasbonReason || 'Kasbon pribadi karyawan',
      repaymentType: kasbonRepaymentType,
      totalInstallments: installmentCount,
      monthlyDeduction: monthlyAmt,
      startPeriod: schedules[0]?.period || selectedPeriod,
      disbursementBankName: kasbonBankName,
      disbursementAccountNumber: kasbonAccountNumber,
      disbursementAccountHolder: kasbonAccountHolder || emp.name,
      status: 'DISBURSED',
      submittedAt: nowIso,
      disbursedBy: currentUser?.name || 'Finance DMJ',
      disbursedAt: nowIso,
      totalPaid: 0,
      remainingBalance: kasbonAmount,
      installments: schedules,
      notes: 'Pencairan langsung oleh Divisi Finance'
    };

    saveKasbonList([newRecord, ...localKasbonRecords]);
    setIsKasbonModalOpen(false);
    setKasbonReason('');
    setKasbonSuccessMsg(`Kasbon Rp ${kasbonAmount.toLocaleString('id-ID')} untuk ${emp.name} berhasil dicatat & dicairkan!`);
    setTimeout(() => setKasbonSuccessMsg(null), 4000);
  };

  const handleToggleInstallment = (kasbonId: string, instNum: number) => {
    const updated = localKasbonRecords.map(k => {
      if (k.id !== kasbonId) return k;
      const nextInst = k.installments.map(inst => {
        if (inst.installmentNumber === instNum) {
          const nextDeducted = !inst.isDeducted;
          return {
            ...inst,
            isDeducted: nextDeducted,
            deductedAt: nextDeducted ? new Date().toISOString().slice(0, 10) : undefined
          };
        }
        return inst;
      });

      const totalPaid = nextInst.filter(i => i.isDeducted).reduce((sum, i) => sum + i.amount, 0);
      const remainingBalance = Math.max(0, k.amount - totalPaid);
      const isCompleted = remainingBalance === 0;

      const updatedRecord: KasbonRecord = {
        ...k,
        installments: nextInst,
        totalPaid,
        remainingBalance,
        status: isCompleted ? 'COMPLETED' : 'DISBURSED'
      };

      if (selectedKasbonDetail && selectedKasbonDetail.id === kasbonId) {
        setSelectedKasbonDetail(updatedRecord);
      }
      return updatedRecord;
    });

    saveKasbonList(updated);
  };

  // =========================================================================
  // RANGE DATE OF WORKING DAY & CUTOFF STATE
  // =========================================================================
  const [startDate, setStartDate] = useState<string>(() => {
    return localStorage.getItem('prime_payroll_start_date') || '2026-08-21';
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return localStorage.getItem('prime_payroll_end_date') || '2026-09-20';
  });
  const [customWorkingDays, setCustomWorkingDays] = useState<number>(() => {
    const saved = localStorage.getItem('prime_payroll_working_days');
    return saved ? Number(saved) : 22;
  });

  // =========================================================================
  // 2-STAGE PAYROLLING WORKFLOW STATE (HR Manager -> Finance)
  // =========================================================================
  const [batchStatus, setBatchStatus] = useState<'DRAFT_HR' | 'SUBMITTED_TO_FINANCE' | 'PROCESSED_BY_FINANCE'>(() => {
    return (localStorage.getItem('prime_payroll_batch_status') as any) || 'DRAFT_HR';
  });
  const [submittedAt, setSubmittedAt] = useState<string | null>(() => {
    return localStorage.getItem('prime_payroll_submitted_at') || null;
  });
  const [processedAt, setProcessedAt] = useState<string | null>(() => {
    return localStorage.getItem('prime_payroll_processed_at') || null;
  });

  // =========================================================================
  // HR MANAGER AUDIT OVERRIDES PER USER (Presensi, Cuti, Telat, Lembur)
  // =========================================================================
  const [auditOverrides, setAuditOverrides] = useState<Record<string, EmployeeAuditOverride>>(() => {
    try {
      const saved = localStorage.getItem('prime_payroll_audit_overrides');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // =========================================================================
  // PRIVACY NOMINAL MASKING STATE (Default: HIDE / Sensor)
  // =========================================================================
  const [showPayrollNominal, setShowPayrollNominal] = useState<boolean>(false);

  // =========================================================================
  // MODALS STATE
  // =========================================================================
  const [selectedSlip, setSelectedSlip] = useState<PayrollRecord | null>(null);
  const [editingSalaryEmp, setEditingSalaryEmp] = useState<Employee | null>(null);
  const [auditingEmployee, setAuditingEmployee] = useState<{ employee: Employee; record: PayrollRecord } | null>(null);
  const [viewingTimesheetEmp, setViewingTimesheetEmp] = useState<Employee | null>(null);
  const [isDivisorModalOpen, setIsDivisorModalOpen] = useState<boolean>(false);
  const [isPayrollRulesModalOpen, setIsPayrollRulesModalOpen] = useState<boolean>(false);

  // =========================================================================
  // FLOATING POINTER-FOLLOWING CALLOUT STATE
  // =========================================================================
  interface PointerTooltipState {
    title: string;
    subtitle?: string;
    color?: string;
    x: number;
    y: number;
  }
  const [pointerTooltip, setPointerTooltip] = useState<PointerTooltipState | null>(null);

  const handlePointerEnter = (
    e: React.MouseEvent,
    data: { title: string; subtitle?: string; color?: string }
  ) => {
    setPointerTooltip({
      ...data,
      x: e.clientX,
      y: e.clientY
    });
  };

  const handlePointerMove = (e: React.MouseEvent) => {
    setPointerTooltip(prev => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
  };

  const handlePointerLeave = () => {
    setPointerTooltip(null);
  };

  useEffect(() => {
    const handleScroll = () => {
      if (pointerTooltip) setPointerTooltip(null);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [pointerTooltip]);

  // Slip Access 10-Minute Window State (Finance Approval System)
  const canViewSlipFreely = isFinanceOrSuper;
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCountdown = (seconds: number): string => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const getEmployeeSlipAccess = useCallback((empId: string, periodName?: string) => {
    if (canViewSlipFreely) {
      return { isAllowed: true, remainingSeconds: 600, status: 'UNRESTRICTED' as const, approvalItem: null, approverName: 'Finance' };
    }

    const targetPeriod = (periodName || selectedPeriod).toLowerCase().trim();
    const matchingApprovals = approvals.filter(a => 
      a.type === 'SLIP_ACCESS' && 
      a.employeeId === empId &&
      (!a.slipPeriod || a.slipPeriod.toLowerCase().trim() === targetPeriod)
    ).sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    const latest = matchingApprovals[0];
    if (!latest) {
      return { isAllowed: false, remainingSeconds: 0, status: 'NONE' as const, approvalItem: null, approverName: '' };
    }

    if (latest.status === 'PENDING') {
      return { isAllowed: false, remainingSeconds: 0, status: 'PENDING' as const, approvalItem: latest, approverName: '' };
    }

    if (latest.status === 'REJECTED') {
      return { isAllowed: false, remainingSeconds: 0, status: 'REJECTED' as const, approvalItem: latest, approverName: '' };
    }

    if (latest.status === 'APPROVED' && latest.slipAccessExpiresAt) {
      const expiresAt = new Date(latest.slipAccessExpiresAt).getTime();
      const remainingMs = expiresAt - currentTimeMs;
      const remainingSec = Math.max(0, Math.floor(remainingMs / 1000));

      if (remainingSec > 0) {
        return {
          isAllowed: true,
          remainingSeconds: remainingSec,
          status: 'ACTIVE' as const,
          approvalItem: latest,
          expiresAt: latest.slipAccessExpiresAt,
          approverName: latest.financeApprovedBy || latest.reviewedBy || 'Finance'
        };
      } else {
        return {
          isAllowed: false,
          remainingSeconds: 0,
          status: 'EXPIRED' as const,
          approvalItem: latest,
          approverName: latest.financeApprovedBy || latest.reviewedBy || 'Finance'
        };
      }
    }

    return { isAllowed: false, remainingSeconds: 0, status: 'NONE' as const, approvalItem: null, approverName: '' };
  }, [canViewSlipFreely, approvals, selectedPeriod, currentTimeMs]);

  // Request Slip Access Modal State & Handlers
  const [isRequestSlipModalOpen, setIsRequestSlipModalOpen] = useState<boolean>(false);
  const [targetSlipRecordForRequest, setTargetSlipRecordForRequest] = useState<PayrollRecord | null>(null);
  const [slipRequestReason, setSlipRequestReason] = useState<string>('Pengecekan rincian upah, tunjangan, dan potongan gaji bulanan');
  const [slipRequestSuccessMsg, setSlipRequestSuccessMsg] = useState<string | null>(null);

  const handleOpenSlipRequestModal = (record: PayrollRecord) => {
    setTargetSlipRecordForRequest(record);
    setSlipRequestReason('Pengecekan rincian upah, tunjangan, dan potongan gaji bulanan');
    setIsRequestSlipModalOpen(true);
  };

  const handleSubmitSlipAccessRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSlipRecordForRequest) return;

    const targetEmp = employees.find(emp => emp.id === targetSlipRecordForRequest.employeeId) || currentUser || employees[0];
    const nowIso = new Date().toISOString();
    const period = targetSlipRecordForRequest.period || selectedPeriod;

    const newApprovalItem: ApprovalItem = {
      id: `SLIP-${Date.now()}`,
      type: 'SLIP_ACCESS',
      employeeId: targetEmp.id,
      employeeName: targetEmp.name,
      employeeNik: targetEmp.nik || '',
      department: targetEmp.department || 'Operasional',
      title: `Permohonan Izin Buka Slip Gaji (${period})`,
      description: `Keperluan: ${slipRequestReason.trim()} • Periode: ${period}. Akses otomatis terbuka selama 10 menit setelah disetujui Finance.`,
      startDate: nowIso.split('T')[0],
      status: 'PENDING',
      submittedAt: nowIso,
      slipPeriod: period,
      targetApproverRole: 'FINANCE',
      stage: 'FINANCE'
    };

    if (onSubmitApproval) {
      onSubmitApproval(newApprovalItem);
    }

    setIsRequestSlipModalOpen(false);
    setSlipRequestSuccessMsg(`Permohonan buka slip gaji periode ${period} berhasil dikirim ke Finance! Harap tunggu persetujuan.`);
    setTimeout(() => setSlipRequestSuccessMsg(null), 6000);
  };

  const handleQuickApproveSlipAccess = (approvalId: string, employeeName: string) => {
    if (onUpdateApproval) {
      onUpdateApproval(approvalId, `Disetujui oleh ${currentUser?.name || 'Finance'} (Akses Terbuka 10 Menit)`);
      setSlipRequestSuccessMsg(`Akses slip gaji untuk ${employeeName} berhasil disetujui selama 10 menit!`);
      setTimeout(() => setSlipRequestSuccessMsg(null), 5000);
    }
  };

  const pendingSlipRequests = useMemo(() => {
    return approvals.filter(a => a.type === 'SLIP_ACCESS' && a.status === 'PENDING');
  }, [approvals]);

  // Auto-close open slip modal if 10-minute access window expires
  useEffect(() => {
    if (selectedSlip && !canViewSlipFreely) {
      const access = getEmployeeSlipAccess(selectedSlip.employeeId, selectedSlip.period);
      if (!access.isAllowed) {
        setSelectedSlip(null);
        alert('Sesi akses slip gaji (10 menit) telah berakhir. Dokumen slip gaji telah dikunci kembali secara otomatis demi privasi dan keamanan data finansial.');
      }
    }
  }, [selectedSlip, canViewSlipFreely, getEmployeeSlipAccess]);

  // Re-active attendance state synced with prop
  const [localAttendances, setLocalAttendances] = useState<AttendanceRecord[]>(attendances);
  useEffect(() => {
    setLocalAttendances(attendances);
  }, [attendances]);

  // Lock subview to personal slip for staff
  useEffect(() => {
    if (!canManagePayroll && activeSubView !== 'REKAP_GAJI' && activeSubView !== 'KASBON_PRIBADI') {
      setActiveSubView('REKAP_GAJI');
    }
  }, [canManagePayroll, activeSubView]);

  const handleSaveTimesheetCorrection = (updatedRecord: AttendanceRecord, reason: string) => {
    setLocalAttendances(prev => {
      const idx = prev.findIndex(a => a.id === updatedRecord.id || (a.employeeId === updatedRecord.employeeId && a.date === updatedRecord.date));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updatedRecord;
        return next;
      }
      return [updatedRecord, ...prev];
    });

    if (onUpdateAttendance) {
      onUpdateAttendance(updatedRecord);
    }
  };

  // Form states for "Atur Gaji Karyawan" Modal
  const [salaryFormBase, setSalaryFormBase] = useState<number>(0);
  const [salaryFormFixed, setSalaryFormFixed] = useState<number>(0);
  const [salaryFormDaily, setSalaryFormDaily] = useState<number>(0);
  const [salaryFormProjectAllowance, setSalaryFormProjectAllowance] = useState<number>(0);
  const [salaryFormBankName, setSalaryFormBankName] = useState<string>('');
  const [salaryFormBankAcc, setSalaryFormBankAcc] = useState<string>('');
  const [salaryFormBankHolder, setSalaryFormBankHolder] = useState<string>('');
  const [salaryFormEmpType, setSalaryFormEmpType] = useState<'TETAP' | 'KONTRAK' | 'PROJECT_HIRE'>('TETAP');

  // Form states for "Audit & Validasi HR Manager" Modal
  const [auditFormPresentDays, setAuditFormPresentDays] = useState<number>(22);
  const [auditFormLeaveDays, setAuditFormLeaveDays] = useState<number>(0);
  const [auditFormUnpaidLeaveDays, setAuditFormUnpaidLeaveDays] = useState<number>(0);
  const [auditFormLateDays, setAuditFormLateDays] = useState<number>(0);
  const [auditFormLateMinutes, setAuditFormLateMinutes] = useState<number>(0);
  const [auditFormWaiveLate, setAuditFormWaiveLate] = useState<boolean>(false);
  const [auditFormLateMode, setAuditFormLateMode] = useState<'AUTO' | 'MANUAL_RP' | 'WAIVED'>('AUTO');
  const [auditFormCustomLatePenalty, setAuditFormCustomLatePenalty] = useState<number>(0);
  const [auditFormCustomDailyRate, setAuditFormCustomDailyRate] = useState<number>(0);
  const [auditFormAlphaDays, setAuditFormAlphaDays] = useState<number>(0);
  const [auditFormOvertimeHours, setAuditFormOvertimeHours] = useState<number>(16);
  const [auditFormNotes, setAuditFormNotes] = useState<string>('');
  const [activeActionMenu, setActiveActionMenu] = useState<string | null>(null);

  // Close floating action menu on outside click
  useEffect(() => {
    const handleOutsideClick = () => setActiveActionMenu(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Sync external project selection if prop changes
  useEffect(() => {
    if (selectedProjectId) {
      setCurrentProjectFilter(selectedProjectId);
    }
  }, [selectedProjectId]);

  // Lock body scroll when any modal is opened to ensure viewport stability
  useEffect(() => {
    if (selectedSlip || editingSalaryEmp || auditingEmployee || viewingTimesheetEmp) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [selectedSlip, editingSalaryEmp, auditingEmployee, viewingTimesheetEmp]);

  const handleFilterChange = (projId: string) => {
    setCurrentProjectFilter(projId);
    if (onSelectProjectId) {
      onSelectProjectId(projId);
    }
  };

  
  // Master Work Calendar State (Synchronized with prop and SQLite backend)
  const [selectedPayrollYear, setSelectedPayrollYear] = useState<number>(() => {
    return workCalendar?.year || new Date().getFullYear() || 2026;
  });

  const [activeWorkCalendar, setActiveWorkCalendar] = useState<AnnualWorkCalendarConfig | null>(workCalendar || null);

  const payrollAvailableYears = useMemo(() => {
    const minYear = Math.min(2024, selectedPayrollYear - 2);
    const maxYear = Math.max(2045, selectedPayrollYear + 10);
    const list: number[] = [];
    for (let y = minYear; y <= maxYear; y++) {
      list.push(y);
    }
    if (!list.includes(selectedPayrollYear)) {
      list.push(selectedPayrollYear);
      list.sort((a, b) => a - b);
    }
    return list;
  }, [selectedPayrollYear]);

  useEffect(() => {
    api.getWorkCalendar(selectedPayrollYear).then(res => {
      const cal = res?.calendar || res?.config;
      if (cal) setActiveWorkCalendar(cal);
    }).catch(err => console.warn('[PayrollTab] Could not load work calendar', err));
  }, [selectedPayrollYear, workCalendar]);

  useEffect(() => {
    const unsub = rtcService.subscribe('WORK_CALENDAR_UPDATED', (packet) => {
      if (packet.payload) {
        setActiveWorkCalendar(packet.payload);
      }
    });
    return () => unsub();
  }, []);

  // Derived active calendar periods from activeWorkCalendar
  const calendarPeriods: WorkPeriodItem[] = useMemo(() => {
    if (activeWorkCalendar?.periods && activeWorkCalendar.periods.length > 0) {
      return activeWorkCalendar.periods;
    }
    return [];
  }, [activeWorkCalendar]);

  const findMatchingPeriod = useCallback((nameOrId?: string | null): WorkPeriodItem | null => {
    if (!calendarPeriods.length || !nameOrId) return null;
    const clean = nameOrId.toLowerCase().trim();
    return calendarPeriods.find(p => 
      p.periodName.toLowerCase() === clean ||
      p.periodId.toLowerCase() === clean ||
      p.periodName.toLowerCase().replace('periode ', '') === clean.replace('periode ', '') ||
      p.periodName.toLowerCase().includes(clean) ||
      clean.includes(p.periodName.toLowerCase())
    ) || null;
  }, [calendarPeriods]);

  // Active Period Object based on selection or current month
  const currentPeriodObj = useMemo(() => {
    if (!calendarPeriods.length) return null;
    const matched = findMatchingPeriod(selectedPeriod);
    if (matched) return matched;
    const currentMonthIndex = new Date().getMonth();
    return calendarPeriods.find(p => p.monthIndex === currentMonthIndex) || calendarPeriods[0];
  }, [calendarPeriods, selectedPeriod, findMatchingPeriod]);

  const handleSelectPeriod = (target: WorkPeriodItem) => {
    if (!target) return;
    setSelectedPeriod(target.periodName);
    setStartDate(target.startDate);
    setEndDate(target.endDate);
    setCustomWorkingDays(target.effectiveWorkDays || 22);
    try {
      localStorage.setItem('prime_payroll_selected_period', target.periodName);
      localStorage.setItem('prime_payroll_start_date', target.startDate);
      localStorage.setItem('prime_payroll_end_date', target.endDate);
      localStorage.setItem('prime_payroll_working_days', String(target.effectiveWorkDays || 22));
    } catch (e) {}
  };

  // Auto-sync payroll period, cutoff dates, and working days with active calendar
  useEffect(() => {
    if (calendarPeriods.length > 0) {
      const savedPeriod = localStorage.getItem('prime_payroll_selected_period');
      const target = findMatchingPeriod(savedPeriod) || findMatchingPeriod(selectedPeriod) || calendarPeriods.find(p => p.monthIndex === new Date().getMonth()) || calendarPeriods[0];
      if (target) {
        setSelectedPeriod(target.periodName);
        setStartDate(target.startDate);
        setEndDate(target.endDate);
        setCustomWorkingDays(target.effectiveWorkDays || 22);
        try {
          localStorage.setItem('prime_payroll_selected_period', target.periodName);
          localStorage.setItem('prime_payroll_start_date', target.startDate);
          localStorage.setItem('prime_payroll_end_date', target.endDate);
          localStorage.setItem('prime_payroll_working_days', String(target.effectiveWorkDays || 22));
        } catch (e) {}
      }
    }
  }, [calendarPeriods, findMatchingPeriod]);

  const handleSyncFromCalendar = () => {
    if (currentPeriodObj) {
      handleSelectPeriod(currentPeriodObj);
    }
  };

  // Helper to set preset cutoff date ranges
  const handleSetPresetCutoff = (preset: 'STANDARD' | 'FULL_MONTH' | 'MONTH_END') => {
    if (preset === 'STANDARD') {
      if (currentPeriodObj) {
        handleSelectPeriod(currentPeriodObj);
        return;
      }
      setStartDate('2026-09-21');
      setEndDate('2026-10-20');
      setCustomWorkingDays(25);
      return;
    }

    if (preset === 'FULL_MONTH') {
      const monthIdx = currentPeriodObj?.monthIndex !== undefined ? currentPeriodObj.monthIndex : (new Date().getMonth());
      const yr = activeWorkCalendar?.year || 2026;
      const start = `${yr}-${String(monthIdx + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(yr, monthIdx + 1, 0).getDate();
      const end = `${yr}-${String(monthIdx + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      setStartDate(start);
      setEndDate(end);
      setCustomWorkingDays(currentPeriodObj?.effectiveWorkDays || 22);
      try {
        localStorage.setItem('prime_payroll_start_date', start);
        localStorage.setItem('prime_payroll_end_date', end);
        localStorage.setItem('prime_payroll_working_days', String(currentPeriodObj?.effectiveWorkDays || 22));
      } catch (e) {}
      return;
    }

    if (preset === 'MONTH_END') {
      const monthIdx = currentPeriodObj?.monthIndex !== undefined ? currentPeriodObj.monthIndex : (new Date().getMonth());
      const yr = activeWorkCalendar?.year || 2026;
      const prevMonth = monthIdx === 0 ? 12 : monthIdx;
      const prevYear = monthIdx === 0 ? yr - 1 : yr;
      const start = `${prevYear}-${String(prevMonth).padStart(2, '0')}-26`;
      const end = `${yr}-${String(monthIdx + 1).padStart(2, '0')}-25`;
      setStartDate(start);
      setEndDate(end);
      setCustomWorkingDays(currentPeriodObj?.effectiveWorkDays || 22);
      try {
        localStorage.setItem('prime_payroll_start_date', start);
        localStorage.setItem('prime_payroll_end_date', end);
        localStorage.setItem('prime_payroll_working_days', String(currentPeriodObj?.effectiveWorkDays || 22));
      } catch (e) {}
      return;
    }
  };

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    localStorage.setItem('prime_payroll_start_date', val);
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    localStorage.setItem('prime_payroll_end_date', val);
  };

  const handleWorkingDaysChange = (val: number) => {
    const clamped = Math.max(1, Math.min(31, val || 22));
    setCustomWorkingDays(clamped);
    localStorage.setItem('prime_payroll_working_days', String(clamped));
  };

  // =========================================================================
  // WORKFLOW ACTION HANDLERS
  // =========================================================================
  const handleSubmitToFinance = () => {
    if (!isHRManagerOrSuper) {
      alert('Hanya HR Manager atau Direksi yang berwenang mengajukan data payroll ke Finance.');
      return;
    }
    const unvalidatedCount = allPayrollRecords.filter(r => r.hrValidationStatus !== 'VALIDATED_BY_HR').length;
    const confirmMsg = unvalidatedCount > 0
      ? `Terdapat ${unvalidatedCount} karyawan yang belum divalidasi audit presensinya secara individual. Lanjutkan pengajuan seluruh data ke Finance?`
      : 'Seluruh karyawan telah divalidasi oleh HR Manager. Lanjutkan pengajuan data ke Finance?';

    if (window.confirm(confirmMsg)) {
      const now = new Date().toISOString();
      setBatchStatus('SUBMITTED_TO_FINANCE');
      setSubmittedAt(now);
      localStorage.setItem('prime_payroll_batch_status', 'SUBMITTED_TO_FINANCE');
      localStorage.setItem('prime_payroll_submitted_at', now);
    }
  };

  const handleProcessByFinance = () => {
    if (!isFinanceOrSuper) {
      alert('Hanya Divisi Finance atau Superuser yang berwenang mengotorisasi perhitungan payroll final.');
      return;
    }
    if (window.confirm('Otorisasi dan eksekusi perhitungan gaji akhir periode ini? Seluruh potongan cuti, keterlambatan, BPJS, dan PPh 21 akan dibukukan secara resmi.')) {
      const now = new Date().toISOString();
      setBatchStatus('PROCESSED_BY_FINANCE');
      setProcessedAt(now);
      localStorage.setItem('prime_payroll_batch_status', 'PROCESSED_BY_FINANCE');
      localStorage.setItem('prime_payroll_processed_at', now);
    }
  };

  const handleRevertToDraft = () => {
    if (window.confirm('Kembalikan status ke Draf Persiapan HR Manager untuk dilakukan penyesuaian audit ulang?')) {
      setBatchStatus('DRAFT_HR');
      localStorage.setItem('prime_payroll_batch_status', 'DRAFT_HR');
    }
  };

  // =========================================================================
  // MODAL TRIGGER HANDLERS
  // =========================================================================
  const handleOpenSalaryModal = (emp: Employee) => {
    setEditingSalaryEmp(emp);
    setSalaryFormBase(emp.baseSalary || 0);
    setSalaryFormFixed(emp.fixedAllowance || 0);
    setSalaryFormDaily(emp.dailyAllowance || 0);
    setSalaryFormProjectAllowance(emp.projectAllowance || 0);
    setSalaryFormBankName(emp.bankAccount?.bankName || 'BCA');
    setSalaryFormBankAcc(emp.bankAccount?.accountNumber || '');
    setSalaryFormBankHolder(emp.bankAccount?.accountHolder || emp.name);
    setSalaryFormEmpType(emp.employmentType || 'TETAP');
  };

  const handleSaveSalaryModal = () => {
    if (!editingSalaryEmp) return;
    const updated: Employee = {
      ...editingSalaryEmp,
      baseSalary: Number(salaryFormBase) || 0,
      fixedAllowance: Number(salaryFormFixed) || 0,
      dailyAllowance: Number(salaryFormDaily) || 0,
      projectAllowance: Number(salaryFormProjectAllowance) > 0 ? Number(salaryFormProjectAllowance) : undefined,
      employmentType: salaryFormEmpType,
      bankAccount: {
        bankName: salaryFormBankName,
        accountNumber: salaryFormBankAcc,
        accountHolder: salaryFormBankHolder
      }
    };

    if (onUpdateEmployee) {
      onUpdateEmployee(updated);
    }
    setEditingSalaryEmp(null);
  };

  const getAuditOverrideKey = (period: string, empId: string) => `${period}::${empId}`;

  const handleOpenAuditModal = (emp: Employee, rec: PayrollRecord) => {
    const existingOverride = auditOverrides[getAuditOverrideKey(selectedPeriod, emp.id)];
    setAuditingEmployee({ employee: emp, record: rec });
    setAuditFormPresentDays(existingOverride?.presentDays !== undefined ? existingOverride.presentDays : rec.presentDays);
    setAuditFormLeaveDays(existingOverride?.leaveDays !== undefined ? existingOverride.leaveDays : rec.leaveDays);
    setAuditFormUnpaidLeaveDays(existingOverride?.unpaidLeaveDays !== undefined ? existingOverride.unpaidLeaveDays : rec.unpaidLeaveDays);
    setAuditFormLateDays(existingOverride?.lateDays !== undefined ? existingOverride.lateDays : rec.lateDays);
    setAuditFormLateMinutes(existingOverride?.lateMinutes !== undefined ? existingOverride.lateMinutes : (rec.lateMinutes || 0));
    setAuditFormWaiveLate(existingOverride?.isLatePenaltyWaived || false);
    setAuditFormLateMode(
      existingOverride?.isLatePenaltyWaived
        ? 'WAIVED'
        : existingOverride?.customLatePenaltyAmount !== undefined
        ? 'MANUAL_RP'
        : 'AUTO'
    );
    setAuditFormOvertimeHours(existingOverride?.overtimeHours !== undefined ? existingOverride.overtimeHours : rec.overtimeHours);
    const divisorInfo = resolveDailySalaryDivisor(emp, projects, salaryRules, customWorkingDays);
    const defaultDaily = Math.round(emp.baseSalary / Math.max(1, divisorInfo.dailyDivisor));
    setAuditFormCustomDailyRate(existingOverride?.customDailyRate !== undefined ? existingOverride.customDailyRate : defaultDaily);
    setAuditFormAlphaDays(existingOverride?.alphaDays !== undefined ? existingOverride.alphaDays : (rec.alphaDays || 0));
    setAuditFormCustomLatePenalty(existingOverride?.customLatePenaltyAmount !== undefined ? existingOverride.customLatePenaltyAmount : (rec.unapprovedLateDeduction || 0));
    setAuditFormNotes(existingOverride?.notes || rec.validationNotes || '');
  };

  const handleSaveAuditModal = (validated: boolean) => {
    if (!auditingEmployee) return;
    const emp = auditingEmployee.employee;
    const divisorInfo = resolveDailySalaryDivisor(emp, projects, salaryRules, customWorkingDays);
    const defaultDaily = Math.round(emp.baseSalary / Math.max(1, divisorInfo.dailyDivisor));
    const parsedDailyRate = Number(auditFormCustomDailyRate);

    const newOverride: EmployeeAuditOverride = {
      presentDays: Number(auditFormPresentDays),
      leaveDays: Number(auditFormLeaveDays),
      unpaidLeaveDays: Number(auditFormUnpaidLeaveDays),
      alphaDays: Number(auditFormAlphaDays),
      customDailyRate: parsedDailyRate > 0 && parsedDailyRate !== defaultDaily ? parsedDailyRate : undefined,
      customLatePenaltyAmount: auditFormWaiveLate ? 0 : (auditFormLateMode === 'MANUAL_RP' ? Number(auditFormCustomLatePenalty) : undefined),
      lateDays: Number(auditFormLateDays),
      lateMinutes: Number(auditFormLateMinutes),
      isLatePenaltyWaived: auditFormWaiveLate,
      overtimeHours: Number(auditFormOvertimeHours),
      validated: validated,
      notes: auditFormNotes
    };

    const nextOverrides = {
      ...auditOverrides,
      [getAuditOverrideKey(selectedPeriod, emp.id)]: newOverride
    };

    setAuditOverrides(nextOverrides);
    localStorage.setItem('prime_payroll_audit_overrides', JSON.stringify(nextOverrides));
    setAuditingEmployee(null);
  };

  // =========================================================================
  // CALCULATE FULL PAYROLL RECORDS WITH AUDIT OVERRIDES & CUTOFF RANGE
  // =========================================================================
  const allPayrollRecords: PayrollRecord[] = employees.map(emp =>
    calculateEmployeePayroll(
      emp,
      localAttendances,
      projects,
      salaryRules,
      selectedPeriod,
      startDate,
      endDate,
      customWorkingDays,
      auditOverrides[getAuditOverrideKey(selectedPeriod, emp.id)],
      localKasbonRecords
    )
  );

  // For staff and regular employees, strictly limit to their own payroll record
  const basePayrollRecords = isSelfOnly
    ? allPayrollRecords.filter(p => p.employeeId === currentUser?.id)
    : allPayrollRecords;

  // Filter records based on selected project, search, & validation status
  const filteredRecords = basePayrollRecords.filter(p => {
    const matchesSearch =
      p.employeeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.nik.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.department.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    if (validationFilter === 'PENDING' && p.hrValidationStatus === 'VALIDATED_BY_HR') return false;
    if (validationFilter === 'VALIDATED' && p.hrValidationStatus !== 'VALIDATED_BY_HR') return false;

    if (isSelfOnly) return true;
    if (currentProjectFilter === 'ALL') return true;

    const emp = employees.find(e => e.id === p.employeeId);
    const isAssigned = emp?.assignedProjectId === currentProjectFilter;
    const hasAllocation = p.projectAllocations.some(a => a.projectId === currentProjectFilter);

    return isAssigned || hasAllocation;
  });

  // =========================================================================
  // EXCEL COLUMN SORTING & FILTERING
  // =========================================================================
  const excelColumns = useMemo<Record<string, ExcelColumnDefinition<PayrollRecord>>>(() => ({
    employee: {
      key: 'employee',
      title: 'Karyawan',
      dataType: 'text',
      extractor: (p) => p.employeeName,
      filterValueExtractor: (p) => {
        const emp = employees.find(e => e.id === p.employeeId);
        const employmentType = emp?.employmentType === 'KONTRAK' ? 'Kontrak' : emp?.workLocationType === 'NON_LOKAL' ? 'Roster' : 'Tetap';
        return [p.employeeName, employmentType];
      }
    },
    department: {
      key: 'department',
      title: 'Departemen & Posisi',
      dataType: 'text',
      extractor: (p) => p.department,
      filterValueExtractor: (p) => {
        const emp = employees.find(e => e.id === p.employeeId);
        return [p.department, emp?.position || '-'].filter(Boolean);
      }
    },
    attendance: {
      key: 'attendance',
      title: 'Presensi & Cuti',
      dataType: 'number',
      extractor: (p) => p.presentDays,
      filterValueExtractor: (p) => {
        const alpha = p.alphaDays || 0;
        return [
          `${p.presentDays}/${p.workingDays} Hadir`,
          alpha > 0 ? `${alpha} Alpha` : null,
          p.leaveDays > 0 ? `${p.leaveDays} Cuti` : null,
          p.unpaidLeaveDays > 0 ? `${p.unpaidLeaveDays} Unpaid` : null,
          p.lateDays > 0 ? `${p.lateDays} Terlambat` : null,
        ].filter(Boolean) as string[];
      }
    },
    statusHr: {
      key: 'statusHr',
      title: 'Status HR',
      dataType: 'text',
      extractor: (p) => p.hrValidationStatus === 'VALIDATED_BY_HR' ? 'Audit Selesai' : 'Perlu Audit',
      filterValueExtractor: (p) => [p.hrValidationStatus === 'VALIDATED_BY_HR' ? 'Audit Selesai' : 'Perlu Audit']
    }
  }), [employees]);

  const {
    processedData: excelProcessedRecords,
    sortConfig: payrollSortConfig,
    setSort: setPayrollSort,
    activeFilters: payrollActiveFilters,
    setColumnFilter: setPayrollColumnFilter,
    clearColumnFilter: clearPayrollColumnFilter,
    clearAllFilters: clearAllPayrollFilters,
    getUniqueValues: getPayrollUniqueValues,
    isColumnFiltered: isPayrollColumnFiltered,
    totalActiveFiltersCount: totalPayrollActiveFiltersCount
  } = useExcelTable({
    data: filteredRecords,
    columns: excelColumns
  });

  const [payrollDisplayLimit, setPayrollDisplayLimit] = useState(15);
  const visiblePayrollRecords = useMemo(() => {
    return excelProcessedRecords.slice(0, payrollDisplayLimit);
  }, [excelProcessedRecords, payrollDisplayLimit]);

  // Synchronized active slip: real-time updates when salary rules, rates, or visibility changes
  const activeSlip = useMemo(() => {
    if (!selectedSlip) return null;
    const current = filteredRecords.find(p => p.id === selectedSlip.id || p.employeeId === selectedSlip.employeeId);
    return current || selectedSlip;
  }, [selectedSlip, filteredRecords]);
  const hasMorePayroll = payrollDisplayLimit < excelProcessedRecords.length;

  useEffect(() => {
    setPayrollDisplayLimit(15);
  }, [searchQuery, currentProjectFilter, validationFilter, payrollActiveFilters, payrollSortConfig]);

  const selectedProjectObj = projects.find(p => p.id === currentProjectFilter);

  // Aggregated totals
  const totalPayrollBudget = filteredRecords.reduce((acc, p) => acc + p.netSalary, 0);
  const totalOvertimeSpent = filteredRecords.reduce((acc, p) => acc + p.overtimePay, 0);
  const totalLateDeductions = filteredRecords.reduce((acc, p) => acc + p.unapprovedLateDeduction, 0);
  const totalUnpaidDeductions = filteredRecords.reduce((acc, p) => acc + p.unpaidLeaveDeduction + (p.alphaDeduction || 0), 0);

  // Validation statistics
  const totalRecordsCount = allPayrollRecords.length;
  const validatedRecordsCount = allPayrollRecords.filter(r => r.hrValidationStatus === 'VALIDATED_BY_HR').length;
  const pendingRecordsCount = totalRecordsCount - validatedRecordsCount;

  // Total allocated cost specifically for selected project
  const projectSpecificCost = currentProjectFilter === 'ALL'
    ? totalPayrollBudget
    : filteredRecords.reduce((acc, p) => {
        const alloc = p.projectAllocations.find(a => a.projectId === currentProjectFilter);
        return acc + (alloc ? alloc.allocatedCost : 0);
      }, 0);

  const exportCSV = () => {
    const headers = [
      'ID Akun', 'Nama', 'Departemen', 'Posisi', 'Proyek Utama', 'Hari Kerja', 'Hadir', 'Cuti', 'Unpaid',
      'Gaji Pokok', 'Tunjangan Tetap', 'Uang Harian', 'Tunjangan Proyek', 'Potongan Unpaid', 'Potongan Terlambat',
      'BPJS Ketenagakerjaan', 'BPJS Kesehatan', 'PPh 21', 'Gaji Bersih (THP)', 'Status Validasi HR'
    ];

    const rows = filteredRecords.map(p => {
      const emp = employees.find(e => e.id === p.employeeId);
      const proj = projects.find(prj => prj.id === emp?.assignedProjectId);
      return [
        emp?.loginId || p.employeeId,
        `"${p.employeeName}"`,
        `"${p.department}"`,
        `"${p.position}"`,
        `"${proj?.name || '-'}"`,
        p.workingDays,
        p.presentDays,
        p.leaveDays,
        p.unpaidLeaveDays,
        p.baseSalary,
        p.fixedAllowance,
        p.dailyAllowanceTotal,
        p.projectAllowance,
        p.unpaidLeaveDeduction,
        p.unapprovedLateDeduction,
        p.bpjsKetenagakerjaan,
        p.bpjsKesehatan,
        p.pph21,
        p.netSalary,
        `"${p.hrValidationStatus}"`
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Payroll_DMJ_${currentProjectFilter}_${selectedPeriod.replace(/\s+/g, '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* ========================================================================= */}
      {/* 1. MASTER PAYROLL EXECUTIVE COCKPIT (Clean, Compact Header + Workflow)     */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/90 shadow-xs space-y-4">
        {/* Top Header Row with Direct Action Triggers */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="bg-[#FF6B00] text-white text-[10px] font-black px-2.5 py-0.5 tracking-wider uppercase font-mono-code rounded">
                {isStaff ? 'SLIP GAJI PERSONAL' : 'PAYROLL & COST ACCOUNTING'}
              </span>
              <div className="relative inline-flex items-center">
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200/90 text-slate-800 text-xs font-mono-code font-bold transition-all shadow-2xs">
                  <Calendar className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>Periode:</span>
                  {calendarPeriods.length > 0 ? (
                    <select
                      value={currentPeriodObj?.periodName || selectedPeriod}
                      onChange={e => {
                        const target = calendarPeriods.find(p => p.periodName === e.target.value);
                        if (target) handleSelectPeriod(target);
                      }}
                      className="bg-transparent text-xs font-bold text-slate-900 border-none outline-none cursor-pointer pr-1"
                      aria-label="Pilih Periode Penggajian"
                    >
                      {calendarPeriods.map(p => (
                        <option key={p.periodId || p.periodName} value={p.periodName} className="text-slate-900 bg-white">
                          {p.periodName} ({p.effectiveWorkDays || 22} Hari Kerja • Cutoff {p.startDate} s/d {p.endDate})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-bold text-slate-900">{selectedPeriod}</span>
                  )}
                </div>
              </div>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              {isSelfOnly ? 'Rincian Slip Gaji & Penerimaan Saya' : 'Penggajian Karyawan & Alokasi Anggaran Proyek'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isSelfOnly
                ? 'Rincian resmi kalkulasi upah pokok, tunjangan kerja, potongan BPJS & THP Anda.'
                : 'Workflow penggajian 2 tahap: Audit presensi & cuti oleh HR Manager disusul kalkulasi dan otorisasi disbursement Finance.'}
            </p>
          </div>

          {/* Action Cluster in Header (Button Icons Only, Clean & Tidy) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Privacy Nominal Toggle Button */}
            <button
              type="button"
              onClick={() => setShowPayrollNominal(prev => !prev)}
              onMouseEnter={e => handlePointerEnter(e, {
                title: showPayrollNominal ? 'Sensor Nilai (Privasi)' : 'Buka Sensor Nilai',
                subtitle: showPayrollNominal ? 'Samarkan angka nominal gaji dan take home pay untuk menjaga privasi data' : 'Tampilkan kembali seluruh rincian angka nominal gaji karyawan',
                color: '#3B82F6'
              })}
              onMouseMove={handlePointerMove}
              onMouseLeave={handlePointerLeave}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs ${
                showPayrollNominal
                  ? 'bg-orange-50 text-[#FF6B00] border-orange-200 hover:bg-orange-100'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {showPayrollNominal ? <EyeOff className="w-4 h-4 text-[#FF6B00]" /> : <Eye className="w-4 h-4 text-slate-500" />}
            </button>

            {/* Export CSV Button */}
            {canManagePayroll && (
              <button
                type="button"
                onClick={exportCSV}
                onMouseEnter={e => handlePointerEnter(e, {
                  title: 'Export CSV / Excel',
                  subtitle: 'Unduh rekapitulasi data payroll lengkap bulan ini ke format file spreadsheet CSV',
                  color: '#10B981'
                })}
                onMouseMove={handlePointerMove}
                onMouseLeave={handlePointerLeave}
                className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 shadow-2xs flex items-center justify-center transition-all cursor-pointer active:scale-95"
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            {/* Print Laporan Button */}
            <button
              type="button"
              onClick={handlePrint}
              onMouseEnter={e => handlePointerEnter(e, {
                title: isSelfOnly ? 'Cetak Slip Gaji Pribadi' : 'Cetak Laporan Payroll',
                subtitle: isSelfOnly ? 'Buka format cetak resmi slip gaji Anda' : 'Buka format cetak resmi / export PDF rekapitulasi penggajian seluruh karyawan',
                color: '#6366F1'
              })}
              onMouseMove={handlePointerMove}
              onMouseLeave={handlePointerLeave}
              className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 shadow-2xs flex items-center justify-center transition-all cursor-pointer active:scale-95"
            >
              <Printer className="w-4 h-4" />
            </button>

            {/* Master Payroll Rules & Visibility Config Button */}
            {canManagePayroll && (
              <button
                type="button"
                onClick={() => setIsPayrollRulesModalOpen(true)}
                onMouseEnter={e => handlePointerEnter(e, {
                  title: 'Atur Komponen & Tarif',
                  subtitle: 'Atur fleksibilitas persentase potongan (BPJS, PPh 21), standar tunjangan, dan sembunyikan nilai Rp 0',
                  color: '#FF6B00'
                })}
                onMouseMove={handlePointerMove}
                onMouseLeave={handlePointerLeave}
                className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 shadow-2xs flex items-center justify-center transition-all cursor-pointer active:scale-95"
              >
                <SlidersHorizontal className="w-4 h-4 text-[#FF6B00]" />
              </button>
            )}

            {/* Workflow CTA Buttons (Icon Only) */}
            {canManagePayroll && batchStatus === 'DRAFT_HR' && (
              <button
                type="button"
                onClick={handleSubmitToFinance}
                disabled={!isHRManagerOrSuper}
                onMouseEnter={e => handlePointerEnter(e, {
                  title: 'Ajukan Data ke Finance',
                  subtitle: isHRManagerOrSuper
                    ? 'Audit HR selesai, kirim batch payroll ke tim Finance untuk otorisasi & pencairan (disbursement)'
                    : 'Hanya HR Manager atau Superuser yang berwenang mengajukan batch payroll ini',
                  color: '#FF6B00'
                })}
                onMouseMove={handlePointerMove}
                onMouseLeave={handlePointerLeave}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs ${
                  isHRManagerOrSuper
                    ? 'bg-gradient-to-r from-orange-500 to-[#FF6B00] hover:from-orange-600 hover:to-[#e56000] text-white shadow-orange-500/20'
                    : 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            )}

            {canManagePayroll && batchStatus === 'SUBMITTED_TO_FINANCE' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRevertToDraft}
                  onMouseEnter={e => handlePointerEnter(e, {
                    title: 'Koreksi HR (Kembalikan ke Draf)',
                    subtitle: 'Tarik kembali batch payroll dari Finance untuk perbaikan atau penyesuaian data presensi/gaji',
                    color: '#F59E0B'
                  })}
                  onMouseMove={handlePointerMove}
                  onMouseLeave={handlePointerLeave}
                  className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200 shadow-2xs flex items-center justify-center transition-all cursor-pointer active:scale-95"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleProcessByFinance}
                  disabled={!isFinanceOrSuper}
                  onMouseEnter={e => handlePointerEnter(e, {
                    title: 'Otorisasi Payroll (Finance)',
                    subtitle: isFinanceOrSuper
                      ? 'Setujui pencairan dana gaji dan proses transfer payroll resmi ke seluruh rekening karyawan'
                      : 'Hanya Divisi Finance atau Superuser yang memiliki wewenang mengotorisasi pencairan payroll',
                    color: '#2563EB'
                  })}
                  onMouseMove={handlePointerMove}
                  onMouseLeave={handlePointerLeave}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-md ${
                    isFinanceOrSuper
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 text-white shadow-blue-500/25'
                      : 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                  }`}
                >
                  <Calculator className="w-4 h-4" />
                </button>
              </div>
            )}

            {canManagePayroll && batchStatus === 'PROCESSED_BY_FINANCE' && (
              <div className="flex items-center gap-1.5">
                <div
                  onMouseEnter={e => handlePointerEnter(e, {
                    title: 'Payroll Disbursed',
                    subtitle: 'Seluruh gaji karyawan pada periode ini telah selesai diotorisasi resmi dan dicairkan oleh Finance',
                    color: '#10B981'
                  })}
                  onMouseMove={handlePointerMove}
                  onMouseLeave={handlePointerLeave}
                  className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center justify-center shadow-2xs"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                {isSuperuser && (
                  <button
                    type="button"
                    onClick={handleRevertToDraft}
                    onMouseEnter={e => handlePointerEnter(e, {
                      title: 'Buka Ulang Audit (Superuser)',
                      subtitle: 'Hak istimewa Superuser untuk membuka kembali batch payroll yang telah dicairkan untuk audit khusus',
                      color: '#EF4444'
                    })}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerLeave}
                    className="w-9 h-9 rounded-xl bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 shadow-2xs flex items-center justify-center transition-all cursor-pointer active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Middle Row: Integrated Stepper & Slim KPI Tiles */}
        {canManagePayroll && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100">
            {/* Integrated 2-Stage Progress Stepper (5 Cols) */}
            <div className="md:col-span-5 rounded-2xl bg-slate-50/80 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
              {/* Step 1: HR Audit */}
              <div className={`flex items-center gap-2.5 ${batchStatus === 'DRAFT_HR' ? 'text-slate-900 font-bold' : 'text-slate-600'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                  batchStatus === 'DRAFT_HR' ? 'bg-[#FF6B00] text-white shadow-xs' : 'bg-emerald-600 text-white'
                }`}>
                  {batchStatus === 'DRAFT_HR' ? '1' : '✓'}
                </div>
                <div className="leading-tight">
                  <span className="text-[11px] block font-semibold">1. Audit Presensi HR</span>
                  <span className="text-[10px] font-mono-code text-slate-400">
                    <strong className="text-emerald-700">{validatedRecordsCount}</strong> / {totalRecordsCount} Valid
                  </span>
                </div>
              </div>

              <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />

              {/* Step 2: Finance Execution */}
              <div className={`flex items-center gap-2.5 ${batchStatus !== 'DRAFT_HR' ? 'text-slate-900 font-bold' : 'text-slate-400'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                  batchStatus === 'PROCESSED_BY_FINANCE'
                    ? 'bg-emerald-600 text-white'
                    : batchStatus === 'SUBMITTED_TO_FINANCE'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-200 text-slate-500'
                }`}>
                  {batchStatus === 'PROCESSED_BY_FINANCE' ? '✓' : '2'}
                </div>
                <div className="leading-tight">
                  <span className="text-[11px] block font-semibold">2. Otorisasi Finance</span>
                  <span className="text-[10px] font-mono-code text-slate-400">
                    {batchStatus === 'PROCESSED_BY_FINANCE' ? 'Final Disbursed' : batchStatus === 'SUBMITTED_TO_FINANCE' ? 'Reviewing' : 'Menunggu HR'}
                  </span>
                </div>
              </div>
            </div>

            {/* Slim KPI Metric Tiles (7 Cols) */}
            <div className="md:col-span-7 grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/80 p-2.5">
                <span className="text-[10px] uppercase font-bold text-slate-400 font-mono-code block">
                  Total THP (Gaji Bersih)
                </span>
                <span className="text-sm sm:text-base font-black text-slate-900 font-mono-code block truncate">
                  {formatSalaryDisplay(projectSpecificCost, showPayrollNominal)}
                </span>
                <span className="text-[10px] text-emerald-600 font-medium">
                  {filteredRecords.length} Karyawan
                </span>
              </div>

              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/80 p-2.5">
                <span className="text-[10px] uppercase font-bold text-slate-400 font-mono-code block">
                  Total Tunjangan Kerja
                </span>
                <span className="text-sm sm:text-base font-black text-indigo-600 font-mono-code block truncate">
                  {formatSalaryDisplay(filteredRecords.reduce((acc, p) => acc + p.fixedAllowance + p.dailyAllowanceTotal + p.projectAllowance, 0), showPayrollNominal)}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">
                  Tetap & Uang Harian
                </span>
              </div>

              <div className="rounded-2xl bg-slate-50/80 border border-slate-200/80 p-2.5">
                <span className="text-[10px] uppercase font-bold text-slate-400 font-mono-code block">
                  Potongan Telat & Unpaid
                </span>
                <span className="text-sm sm:text-base font-black text-rose-600 font-mono-code block truncate">
                  {formatSalaryDisplay(totalLateDeductions + totalUnpaidDeductions, showPayrollNominal)}
                </span>
                <span className="text-[10px] text-slate-400 font-medium truncate block">
                  {totalUnpaidDeductions > 0 ? `Unpaid: ${formatSalaryDisplay(totalUnpaidDeductions, showPayrollNominal)}` : 'Disiplin Terjaga'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Row: Direct Monthly Work Calendar Selector & Cutoff Range */}
        {canManagePayroll && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
            {/* Pilihan Langsung 12 Bulan / Periode Sesuai Kalender Kerja Resmi - Compact No Scroll */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10px] text-slate-400 font-mono-code uppercase font-bold shrink-0 mr-0.5 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#FF6B00]" />
                  Periode:
                </span>

                {/* Year Selector Stepper */}
                <div className="flex items-center gap-0.5 bg-slate-100 border border-slate-200 rounded-lg p-0.5 shrink-0 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setSelectedPayrollYear((prev) => Math.max(2020, prev - 1))}
                    onMouseEnter={e => handlePointerEnter(e, {
                      title: 'TAHUN SEBELUMNYA',
                      subtitle: `Pindah ke kalender penggajian tahun ${selectedPayrollYear - 1}`,
                      color: '#64748B'
                    })}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerLeave}
                    className="w-5 h-5 rounded flex items-center justify-center hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <select
                    value={selectedPayrollYear}
                    onChange={(e) => setSelectedPayrollYear(Number(e.target.value))}
                    className="bg-transparent text-[11px] font-bold text-slate-800 focus:outline-none cursor-pointer px-1 py-0.5 font-mono-code"
                  >
                    {payrollAvailableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSelectedPayrollYear((prev) => prev + 1)}
                    onMouseEnter={e => handlePointerEnter(e, {
                      title: 'TAHUN BERIKUTNYA',
                      subtitle: `Pindah ke kalender penggajian tahun ${selectedPayrollYear + 1}`,
                      color: '#64748B'
                    })}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerLeave}
                    className="w-5 h-5 rounded flex items-center justify-center hover:bg-slate-200 text-slate-600 transition cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* 12 Bulan Grid - Sederhana, rapi, pas di satu baris tanpa scroll kanan-kiri */}
              <div className="grid grid-cols-6 sm:grid-cols-12 gap-1 flex-1 w-full">
                {(calendarPeriods.length > 0 ? calendarPeriods : Array.from({ length: 12 }, (_, i) => ({
                  periodId: `PER-${selectedPayrollYear}-${String(i + 1).padStart(2, '0')}`,
                  monthIndex: i,
                  periodName: `Periode ${['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'][i]} ${selectedPayrollYear}`,
                  startDate: i === 0 ? `${selectedPayrollYear - 1}-12-21` : `${selectedPayrollYear}-${String(i).padStart(2, '0')}-21`,
                  endDate: `${selectedPayrollYear}-${String(i + 1).padStart(2, '0')}-20`,
                  paydayDate: `${selectedPayrollYear}-${String(i + 1).padStart(2, '0')}-25`,
                  attendanceOpen: i === 9,
                  payrollStatus: i < 9 ? 'CUTOFF_LOCKED' : (i === 9 ? 'OPEN' : 'DRAFT'),
                  effectiveWorkDays: i === 9 ? 25 : 22,
                  totalCalendarDays: 30,
                  weeklyOffDaysCount: 4,
                  holidaysCount: 1
                }))).map((p: any) => {
                  const isSelected = p.periodName === selectedPeriod || currentPeriodObj?.periodId === p.periodId || (currentPeriodObj?.monthIndex === p.monthIndex && selectedPeriod.includes(p.periodName.replace('Periode ', '')));
                  const isOpen = p.attendanceOpen;
                  const isLocked = p.payrollStatus === 'CUTOFF_LOCKED' || (!isOpen && p.monthIndex < (currentPeriodObj?.monthIndex ?? 9));
                  const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][p.monthIndex];

                  return (
                    <button
                      key={p.periodId || p.monthIndex}
                      type="button"
                      onClick={() => handleSelectPeriod(p)}
                      className={`py-1 px-1 rounded-lg text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        isSelected
                          ? 'bg-slate-900 text-white shadow-xs ring-2 ring-[#FF6B00]'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/90'
                      }`}
                      title={`${p.periodName}: ${p.startDate} s/d ${p.endDate} • ${p.effectiveWorkDays} Hari Kerja • Status: ${isOpen ? 'DIBUKA (OPEN)' : (isLocked ? 'CUTOFF DITUTUP' : 'DRAF')}`}
                    >
                      <span className="font-mono-code font-bold text-[10.5px] leading-tight">{monthShort}</span>
                      <div className="flex items-center gap-0.5 mt-0.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-emerald-500' : (isLocked ? 'bg-slate-400' : 'bg-amber-400')}`} />
                        {isLocked && <Lock className="w-2 h-2 text-slate-400" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cutoff Controls & Active Status Banner */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 text-slate-600 font-bold">
                  <span className="text-[11px] font-mono-code uppercase">Cutoff Rentang:</span>
                </div>

                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
                  <input
                    type="date"
                    value={startDate}
                    onChange={e => handleStartDateChange(e.target.value)}
                    className="bg-transparent border-none text-xs font-bold text-slate-800 font-mono-code focus:outline-none cursor-pointer"
                  />
                  <span className="text-slate-400 font-mono-code">s/d</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={e => handleEndDateChange(e.target.value)}
                    className="bg-transparent border-none text-xs font-bold text-slate-800 font-mono-code focus:outline-none cursor-pointer"
                  />
                </div>

                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
                  <span className="text-[11px] text-slate-500 font-medium">Hari Kerja:</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={customWorkingDays}
                    onChange={e => handleWorkingDaysChange(Number(e.target.value))}
                    className="w-12 bg-white border border-slate-200 rounded-md px-1 py-0.5 text-xs font-black text-slate-900 font-mono-code text-center focus:outline-none focus:ring-1 focus:ring-[#FF6B00]"
                  />
                  <span className="text-[11px] text-slate-500 font-semibold">Hari</span>
                </div>

                {/* Period Status Indicator */}
                {currentPeriodObj && (
                  <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold font-mono-code border ${
                    currentPeriodObj.attendanceOpen
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}>
                    <span className={`w-2 h-2 rounded-full ${currentPeriodObj.attendanceOpen ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    {currentPeriodObj.attendanceOpen ? 'OPEN (PRESENSI AKTIF)' : 'CUTOFF DITUTUP'}
                  </span>
                )}
              </div>

              {/* Quick Actions (Button Icon Saja Tanpa Teks - Compact & Rapi) */}
              <div className="flex items-center gap-1.5 shrink-0">
                {currentPeriodObj && (
                  <button
                    type="button"
                    onClick={handleSyncFromCalendar}
                    onMouseEnter={e => handlePointerEnter(e, {
                      title: 'SINKRONISASI HARI KERJA KALENDER',
                      subtitle: `Reset dan samakan kembali jumlah hari kerja cut-off (${currentPeriodObj.effectiveWorkDays} HK) sesuai master Kalender Kerja PT DMJ.`,
                      color: '#10B981'
                    })}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerLeave}
                    className="w-8 h-8 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSetPresetCutoff('FULL_MONTH')}
                  onMouseEnter={e => handlePointerEnter(e, {
                    title: 'PRESET CUT-OFF BULAN PENUH',
                    subtitle: 'Atur rentang tanggal perhitungan presensi & gaji dari tanggal 1 s/d hari terakhir bulan kalender.',
                    color: '#3B82F6'
                  })}
                  onMouseMove={handlePointerMove}
                  onMouseLeave={handlePointerLeave}
                  className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs"
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                </button>

                {/* Tombol Atur Pembagi Gaji Harian (Divisor By Day) - Icon Only */}
                <button
                  type="button"
                  onClick={() => setIsDivisorModalOpen(true)}
                  onMouseEnter={e => handlePointerEnter(e, {
                    title: 'ATUR PEMBAGI GAJI HARIAN',
                    subtitle: `Konfigurasi pembagi upah harian (HK) untuk personil kantor (${salaryRules.officeDailyDivisorMode === 'OFFICE_WORKING_DAYS' ? `${customWorkingDays || salaryRules.standardWorkDaysPerMonth || 22} HK` : salaryRules.officeDailyDivisorMode === 'PROJECT_25' ? '25 HK' : salaryRules.officeDailyDivisorMode === 'CALENDAR_30' ? '30 HK' : `${salaryRules.officeDailyDivisorDays || 22} HK`}) dan personil lapangan (${salaryRules.projectDailyDivisorMode === 'PROJECT_25' ? '25 HK' : salaryRules.projectDailyDivisorMode === 'OFFICE_WORKING_DAYS' ? `${customWorkingDays} HK` : '30 HK'}).`,
                    color: '#FF6B00'
                  })}
                  onMouseMove={handlePointerMove}
                  onMouseLeave={handlePointerLeave}
                  className="w-8 h-8 rounded-xl bg-gradient-to-r from-orange-500 to-[#FF6B00] hover:from-orange-600 text-white flex items-center justify-center shadow-xs transition-all cursor-pointer active:scale-95"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Access Notice for Staff Only */}
      {!canManagePayroll && (
        <div className="rounded-2xl p-4 border border-amber-200 bg-amber-50/70 flex items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-slate-900">Portal Slip Gaji Mandiri Karyawan</p>
              <p className="text-slate-600 text-[11px] mt-0.5">
                Anda hanya dapat meninjau rincian gaji dan mengunduh / mencetak slip gaji pribadi Anda.
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono-code font-bold px-2.5 py-1 rounded-full bg-amber-200/80 text-amber-900 uppercase shrink-0 border border-amber-300">
            👤 AKSES PRIBADI
          </span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. DATA WORKSPACE (INTEGRATED SUBVIEW TABS + FILTERS + TABLE)              */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Top Control Bar: Segmented Switcher & Search Filters */}
        <div className="p-3.5 sm:p-4 border-b border-slate-100 space-y-2.5 bg-slate-50/50">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            {/* Subview Segmented Pills */}
            <div className="flex items-center gap-1 p-1 bg-slate-200/60 rounded-xl w-fit">
              {[
                { id: 'REKAP_GAJI', label: 'Rekap Gaji & Slip', icon: Banknote },
                ...(canManagePayroll ? [
                  { id: 'ALOKASI_PROYEK', label: 'Alokasi Proyek', icon: Briefcase },
                  { id: 'PROYEKSI_EAC', label: 'Proyeksi EAC', icon: TrendingUp },
                  { id: 'KASBON_PRIBADI', label: 'Kasbon & Cicilan', icon: CreditCard }
                ] : [
                  { id: 'KASBON_PRIBADI', label: 'Kasbon & Cicilan Saya', icon: CreditCard }
                ])
              ].map(view => {
                const Icon = view.icon;
                const isActive = activeSubView === view.id;
                return (
                  <button
                    key={view.id}
                    onClick={() => setActiveSubView(view.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {view.label}
                  </button>
                );
              })}
            </div>

            {/* Right Command Cluster (Project select, Audit select, Search input) */}
            <div className="flex flex-wrap items-center gap-2">
              {canManagePayroll && (
                <>
                  {/* Project Selector */}
                  <select
                    value={currentProjectFilter}
                    onChange={e => handleFilterChange(e.target.value)}
                    className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30 cursor-pointer max-w-[200px] truncate"
                  >
                    <option value="ALL">Semua Proyek (Konsolidasi)</option>
                    {projects.map(prj => (
                      <option key={prj.id} value={prj.id}>
                        [{prj.code}] {prj.name}
                      </option>
                    ))}
                  </select>

                  {/* Validation Filter */}
                  <select
                    value={validationFilter}
                    onChange={e => setValidationFilter(e.target.value as any)}
                    className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30 cursor-pointer"
                  >
                    <option value="ALL">Semua Audit ({totalRecordsCount})</option>
                    <option value="PENDING">⏳ Menunggu ({pendingRecordsCount})</option>
                    <option value="VALIDATED">✓ Valid ({validatedRecordsCount})</option>
                  </select>
                </>
              )}

              {/* Search Bar */}
              <div className="relative">
                <input
                  type="text"
                  placeholder="Cari nama, ID akun, divisi..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="bg-white border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30 w-40 sm:w-52"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              </div>
            </div>
          </div>

          {/* Selected Project Quick Chip (only if project is selected) */}
          {canManagePayroll && selectedProjectObj && currentProjectFilter !== 'ALL' && (
            <div className="p-2.5 rounded-xl bg-orange-50/80 border border-orange-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#FF6B00] text-white text-[10px] font-black uppercase font-mono-code">
                  {selectedProjectObj.code}
                </span>
                <span className="font-bold text-slate-900">{selectedProjectObj.name}</span>
                <span className="text-slate-400">•</span>
                <span className="text-slate-600">{selectedProjectObj.client}</span>
              </div>
              <div className="flex items-center gap-3 font-mono-code text-[11px]">
                <span>Budget Labor: <strong>{formatSalaryDisplay(selectedProjectObj.allocatedBudget || 0, showPayrollNominal)}</strong></span>
                <span>Realisasi: <strong className="text-emerald-700">{formatSalaryDisplay(selectedProjectObj.actualLaborCost || 0, showPayrollNominal)}</strong></span>
                <button
                  onClick={() => handleFilterChange('ALL')}
                  className="text-xs text-[#FF6B00] hover:underline font-bold font-sans cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Slip Request Success Toast Banner */}
        {slipRequestSuccessMsg && (
          <div className="p-3 mx-4 sm:mx-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center justify-between shadow-xs animate-fadeIn">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {slipRequestSuccessMsg}
            </span>
            <button onClick={() => setSlipRequestSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-900 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Finance Pending Slip Requests Notification Banner */}
        {canManagePayroll && pendingSlipRequests.length > 0 && (
          <div className="p-3.5 mx-4 sm:mx-5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
                <Bell className="w-4 h-4 animate-bounce" />
              </div>
              <div>
                <span className="font-bold text-xs text-amber-950 block leading-tight">
                  Permohonan Akses Slip Gaji Menunggu Persetujuan Finance ({pendingSlipRequests.length})
                </span>
                <span className="text-[10.5px] text-amber-800">
                  Karyawan meminta izin membuka slip gaji resmi (akses terbuka 10 menit setelah disetujui).
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {pendingSlipRequests.slice(0, 3).map(req => (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => handleQuickApproveSlipAccess(req.id, req.employeeName)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1 shadow-xs transition-all cursor-pointer active:scale-95"
                >
                  <Check className="w-3 h-3" />
                  <span>Setujui: {req.employeeName} (10 Mnt)</span>
                </button>
              ))}
              {pendingSlipRequests.length > 3 && (
                <span className="text-[11px] font-bold text-amber-700 px-1">
                  +{pendingSlipRequests.length - 3} lainnya
                </span>
              )}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SUBVIEW 1: REKAP GAJI & SLIP GAJI TABLE                                   */}
        {/* ========================================================================= */}
        {activeSubView === 'REKAP_GAJI' && (
          <>
            {/* Active Excel Filters & Sort Bar */}
            <ActiveFiltersBar
              totalActiveFiltersCount={totalPayrollActiveFiltersCount}
              sortConfig={payrollSortConfig}
              onClearAll={clearAllPayrollFilters}
              className="mb-3 mx-4 sm:mx-5"
            />

            <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-500 uppercase font-mono-code text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <ExcelHeaderCell
                    title="Karyawan"
                    columnKey="employee"
                    dataType="text"
                    sortConfig={payrollSortConfig}
                    onSort={setPayrollSort}
                    isFiltered={isPayrollColumnFiltered('employee')}
                    uniqueValues={getPayrollUniqueValues('employee')}
                    activeFilterValues={payrollActiveFilters['employee']}
                    onApplyFilter={vals => setPayrollColumnFilter('employee', vals)}
                    onClearFilter={() => clearPayrollColumnFilter('employee')}
                    className="px-2.5 py-2.5 sm:px-3 min-w-[200px]"
                  />
                  <ExcelHeaderCell
                    title="Departemen & Posisi"
                    columnKey="department"
                    dataType="text"
                    sortConfig={payrollSortConfig}
                    onSort={setPayrollSort}
                    isFiltered={isPayrollColumnFiltered('department')}
                    uniqueValues={getPayrollUniqueValues('department')}
                    activeFilterValues={payrollActiveFilters['department']}
                    onApplyFilter={vals => setPayrollColumnFilter('department', vals)}
                    onClearFilter={() => clearPayrollColumnFilter('department')}
                    className="px-2.5 py-2.5 sm:px-3 min-w-[180px]"
                  />
                  <ExcelHeaderCell
                    title="Presensi & Cuti"
                    columnKey="attendance"
                    dataType="number"
                    align="center"
                    sortConfig={payrollSortConfig}
                    onSort={setPayrollSort}
                    isFiltered={isPayrollColumnFiltered('attendance')}
                    uniqueValues={getPayrollUniqueValues('attendance')}
                    activeFilterValues={payrollActiveFilters['attendance']}
                    onApplyFilter={vals => setPayrollColumnFilter('attendance', vals)}
                    onClearFilter={() => clearPayrollColumnFilter('attendance')}
                    className="px-2 py-2.5 text-center whitespace-nowrap min-w-[140px]"
                  />
                  <ExcelHeaderCell
                    title="Status HR"
                    columnKey="statusHr"
                    dataType="text"
                    align="center"
                    sortConfig={payrollSortConfig}
                    onSort={setPayrollSort}
                    isFiltered={isPayrollColumnFiltered('statusHr')}
                    uniqueValues={getPayrollUniqueValues('statusHr')}
                    activeFilterValues={payrollActiveFilters['statusHr']}
                    onApplyFilter={vals => setPayrollColumnFilter('statusHr', vals)}
                    onClearFilter={() => clearPayrollColumnFilter('statusHr')}
                    className="px-1.5 py-2.5 text-center whitespace-nowrap min-w-[110px]"
                  />
                  <th className="px-2 py-2.5 text-center whitespace-nowrap min-w-[130px]">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {excelProcessedRecords.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      Tidak ada karyawan yang sesuai dengan kriteria filter ini.
                    </td>
                  </tr>
                ) : (
                  visiblePayrollRecords.map((item: any, idx: number) => {
                    const emp = employees.find(e => e.id === item.employeeId);
                    const totalTunjangan = item.fixedAllowance + item.dailyAllowanceTotal + item.projectAllowance;
                    const isValidatedHR = item.hrValidationStatus === 'VALIDATED_BY_HR';

                    return (
                      <tr
                        key={item.id}
                        style={{ animationDelay: `${(idx + 1) * 30}ms` }}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        {/* 1. NIK & Karyawan (Klik untuk Buka Timesheet & Foto) */}
                        <td
                          className="px-2.5 py-2.5 sm:px-3 cursor-pointer group"
                          onClick={() => emp && setViewingTimesheetEmp(emp)}
                          title="Klik untuk Buka Detail Kalender Presensi & Verifikasi Foto Biometrik"
                        >
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#FF6B00] to-[#FF8533] text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-2xs group-hover:ring-2 group-hover:ring-[#FF6B00]/40 transition-all">
                              {item.employeeName.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 leading-tight truncate group-hover:text-[#FF6B00] transition-colors">
                                {item.employeeName}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                {emp?.employmentType && (
                                  <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-mono-code">
                                    {emp.employmentType}
                                  </span>
                                )}
                                {(() => {
                                  const prjs = emp ? getEmployeeAssignedProjects(emp, projects) : [];
                                  if (prjs.length > 1) {
                                    return (
                                      <span
                                        className="text-[9px] px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 font-mono-code font-bold"
                                        title={`Terlibat di ${prjs.length} Proyek: ${prjs.map(p => p.name).join(', ')}`}
                                      >
                                        ⚡ {prjs.length} Proyek
                                      </span>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Posisi & Departemen */}
                        <td className="px-2.5 py-2.5 sm:px-3">
                          <p className="text-slate-800 font-semibold truncate text-[11px] leading-tight">{item.position}</p>
                          <span className="text-[10px] text-slate-400 truncate block mt-0.5">{item.department}</span>
                        </td>

                        {/* 3. Presensi & Cuti (Klik untuk Buka Timesheet & Foto) */}
                        <td
                          className="px-2 py-2.5 text-center whitespace-nowrap cursor-pointer group hover:bg-orange-50/60 transition-colors rounded-lg"
                          onClick={() => emp && setViewingTimesheetEmp(emp)}
                          title="Klik untuk Buka Detail Kalender Presensi & Verifikasi Foto Biometrik"
                        >
                          <div className="inline-flex flex-col items-center">
                            <span className={`font-mono-code font-bold transition-colors ${
                              item.presentDays > 0 ? 'text-slate-800 group-hover:text-[#FF6B00]' : 'text-slate-400'
                            }`}>
                              {item.presentDays}/{item.workingDays} Hadir
                            </span>
                            <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5 flex-wrap justify-center">
                              <span className="font-mono-code text-[9px] text-slate-600 bg-slate-100 px-1 py-0.2 rounded" title={item.divisorExplanation}>
                                {item.isOfficeEmployee ? '🏢 Office' : '🏗️ Proyek'} • {item.dailyDivisor || item.workingDays}HK
                              </span>
                              {item.leaveDays > 0 && <span>Cuti: {item.leaveDays}h</span>}
                              {item.alphaDays > 0 && (
                                <span className={item.presentDays === 0 ? "text-slate-400 font-medium" : "text-amber-600 font-medium"}>
                                  Alpha: {item.alphaDays}h
                                </span>
                              )}
                              {item.unpaidLeaveDays > 0 && (
                                <span className="text-rose-600 font-bold">
                                  Unpaid: {item.unpaidLeaveDays}h
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        

                        {/* 8. Status Audit HR */}
                        <td className="px-1.5 py-2.5 text-center whitespace-nowrap">
                          {isValidatedHR ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold font-mono-code">
                              <CheckCircle2 className="w-3 h-3" />
                              Valid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold font-mono-code">
                              <Clock className="w-3 h-3" />
                              Audit
                            </span>
                          )}
                        </td>

                        {/* 5. Aksi Buttons (Tidy Icon Buttons, Slip Tanpa Teks) */}
                        <td className="px-2 py-2.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center justify-center gap-1">
                            {/* Kalender & Foto Presensi */}
                            {emp && (
                              <button
                                type="button"
                                onClick={() => setViewingTimesheetEmp(emp)}
                                onMouseEnter={e => handlePointerEnter(e, {
                                  title: 'Kalender Presensi & Foto',
                                  subtitle: `Lihat riwayat kehadiran harian, jam masuk/pulang, dan foto biometrik ${emp.name}`,
                                  color: '#10B981'
                                })}
                                onMouseMove={handlePointerMove}
                                onMouseLeave={handlePointerLeave}
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center justify-center"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* HR Audit Presensi & Cuti */}
                            {canManagePayroll && emp && (
                              <button
                                type="button"
                                onClick={() => handleOpenAuditModal(emp, item)}
                                onMouseEnter={e => handlePointerEnter(e, {
                                  title: 'Audit Presensi & Cuti',
                                  subtitle: `Penyesuaian manual hari hadir, dispensasi sakit, atau jam lembur ${emp.name}`,
                                  color: '#F59E0B'
                                })}
                                onMouseMove={handlePointerMove}
                                onMouseLeave={handlePointerLeave}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-800 transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center justify-center"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Atur Gaji Karyawan */}
                            {canManagePayroll && emp && (
                              <button
                                type="button"
                                onClick={() => handleOpenSalaryModal(emp)}
                                onMouseEnter={e => handlePointerEnter(e, {
                                  title: 'Atur Struktur Gaji',
                                  subtitle: `Ubah gaji pokok, tunjangan tetap, harian, proyek, dan rekening bank ${emp.name}`,
                                  color: '#3B82F6'
                                })}
                                onMouseMove={handlePointerMove}
                                onMouseLeave={handlePointerLeave}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-800 transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center justify-center"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Otorisasi Akses Slip Gaji: Wajib Approval Finance, Visible 10 Menit */}
                            {(() => {
                              const slipAccess = getEmployeeSlipAccess(item.employeeId, item.period);

                              if (canViewSlipFreely) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedSlip(item)}
                                    onMouseEnter={e => handlePointerEnter(e, {
                                      title: 'Buka Slip Gaji Resmi',
                                      subtitle: `Buka dokumen slip gaji resmi ${item.employeeName} (${item.period})`,
                                      color: '#FF6B00'
                                    })}
                                    onMouseMove={handlePointerMove}
                                    onMouseLeave={handlePointerLeave}
                                    className="p-1.5 rounded-lg bg-[#FF6B00] hover:bg-[#e56000] text-white transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center justify-center shrink-0"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                );
                              }

                              if (slipAccess.status === 'ACTIVE') {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedSlip(item)}
                                    onMouseEnter={e => handlePointerEnter(e, {
                                      title: 'Akses Slip Terbuka',
                                      subtitle: `Sisa waktu akses ${formatCountdown(slipAccess.remainingSeconds)} (Diotorisasi Finance)`,
                                      color: '#10B981'
                                    })}
                                    onMouseMove={handlePointerMove}
                                    onMouseLeave={handlePointerLeave}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 animate-pulse shrink-0"
                                  >
                                    <Unlock className="w-3.5 h-3.5 text-white" />
                                    <span className="font-mono-code font-bold text-[11px]">{formatCountdown(slipAccess.remainingSeconds)}</span>
                                  </button>
                                );
                              }

                              if (slipAccess.status === 'PENDING') {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => alert(`Permohonan buka slip gaji periode ${item.period} sedang menunggu persetujuan Divisi Finance.`)}
                                    onMouseEnter={e => handlePointerEnter(e, {
                                      title: 'Menunggu Persetujuan Finance',
                                      subtitle: 'Permohonan buka slip gaji 10 menit masih dalam antrean review Finance',
                                      color: '#F59E0B'
                                    })}
                                    onMouseMove={handlePointerMove}
                                    onMouseLeave={handlePointerLeave}
                                    className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold text-[10.5px] flex items-center gap-1 transition-all cursor-pointer shrink-0"
                                  >
                                    <Clock className="w-3 h-3 text-amber-700 animate-spin" />
                                    <span>Menunggu Finance</span>
                                  </button>
                                );
                              }

                              if (slipAccess.status === 'REJECTED') {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSlipRequestModal(item)}
                                    onMouseEnter={e => handlePointerEnter(e, {
                                      title: 'Izin Ditolak Finance',
                                      subtitle: 'Permohonan sebelumnya ditolak. Klik untuk mengajukan kembali ke Finance',
                                      color: '#EF4444'
                                    })}
                                    onMouseMove={handlePointerMove}
                                    onMouseLeave={handlePointerLeave}
                                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-bold text-[10.5px] flex items-center gap-1 transition-all cursor-pointer shrink-0"
                                  >
                                    <Lock className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Ditolak (Ajukan Lagi)</span>
                                  </button>
                                );
                              }

                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenSlipRequestModal(item)}
                                  onMouseEnter={e => handlePointerEnter(e, {
                                    title: 'Minta Izin Buka Slip',
                                    subtitle: 'Kirim permohonan ke Finance untuk membuka akses slip gaji selama 10 menit',
                                    color: '#FF6B00'
                                  })}
                                  onMouseMove={handlePointerMove}
                                  onMouseLeave={handlePointerLeave}
                                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-orange-500 to-[#FF6B00] hover:from-orange-600 hover:to-[#e56000] text-white font-bold text-[10.5px] shadow-2xs flex items-center gap-1 transition-all cursor-pointer active:scale-95 shrink-0"
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>{slipAccess.status === 'EXPIRED' ? 'Buka Lagi (Expired)' : 'Minta Izin Buka Slip'}</span>
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {excelProcessedRecords.length > 15 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50/80 border-t border-slate-200/70 text-xs">
              <span className="text-slate-500 font-mono-code text-[11px]">
                Menampilkan <span className="font-bold text-slate-800">{Math.min(payrollDisplayLimit, excelProcessedRecords.length)}</span> dari <span className="font-bold text-slate-800">{excelProcessedRecords.length}</span> rekaman penggajian
              </span>
              <div className="flex items-center gap-2">
                {hasMorePayroll ? (
                  <button
                    type="button"
                    onClick={() => setPayrollDisplayLimit(prev => Math.min(prev + 15, excelProcessedRecords.length))}
                    className="px-3.5 py-1.5 rounded-xl bg-orange-50 hover:bg-[#FF6B00] text-[#FF6B00] hover:text-white border border-orange-200 hover:border-[#FF6B00] font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-95"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Muat 15 Karyawan Lagi ({excelProcessedRecords.length - payrollDisplayLimit} Tersisa)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPayrollDisplayLimit(15)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-600 font-medium text-xs border border-slate-200 shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    <span>Ciutkan (Tampilkan 15)</span>
                  </button>
                )}
                {hasMorePayroll && (
                  <button
                    type="button"
                    onClick={() => setPayrollDisplayLimit(excelProcessedRecords.length)}
                    className="px-2.5 py-1.5 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 font-semibold text-xs transition-all cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
            </div>
          )}
          </>
        )}

        {/* ========================================================================= */}
        {/* SUBVIEW 2: ALOKASI JAM & BIAYA PROYEK                                     */}
        {/* ========================================================================= */}
        {canManagePayroll && activeSubView === 'ALOKASI_PROYEK' && (
          <div className="p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-[#FF6B00]" />
                Alokasi Biaya Tenaga Kerja Antar-Proyek (Cost Accounting)
              </h2>
              <p className="text-xs text-slate-500">
                Rincian jam kerja operasional dan pembagian proporsi gaji yang dibebankan langsung ke anggaran proyek DMJ HRIS Enterprise.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-mono-code text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Nama Karyawan & NIK</th>
                    <th className="px-4 py-2.5">Kode & Nama Proyek</th>
                    <th className="px-4 py-2.5 text-right">Jam Terlapor</th>
                    <th className="px-4 py-2.5 text-right">Persentase</th>
                    <th className="px-4 py-2.5 text-right font-bold text-slate-900">Beban Biaya Proyek</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredRecords.flatMap(rec =>
                    rec.projectAllocations
                      .filter(alloc => currentProjectFilter === 'ALL' || alloc.projectId === currentProjectFilter)
                      .map((alloc, idx) => {
                        const isMulti = alloc.totalProjectsCount && alloc.totalProjectsCount > 1;
                        return (
                          <tr key={`${rec.id}-${alloc.projectId}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-4 py-3">
                              <p className="font-bold text-slate-900">{rec.employeeName}</p>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span className="text-[10px] font-mono-code text-slate-400">{rec.nik}</span>
                                {isMulti && (
                                  <span className="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 border border-purple-200 text-[9.5px] font-black font-mono-code">
                                    ⚡ Multi ({alloc.totalProjectsCount} Proyek)
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-[#FF6B00] text-[10px] font-mono-code font-bold">
                                  {alloc.projectCode}
                                </span>
                                <span className="text-slate-800 font-semibold">{alloc.projectName}</span>
                              </div>
                              {isMulti && (
                                <p className="text-[10px] text-slate-500 mt-1 leading-snug">
                                  <span className="font-semibold text-purple-900">Alokasi 1/{alloc.totalProjectsCount}:</span>{' '}
                                  {alloc.allAssignedProjectCodes?.join(', ')}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-code font-bold text-slate-800">
                              {alloc.allocatedHours} Jam
                            </td>
                            <td className="px-4 py-3 text-right font-mono-code text-slate-600">
                              <span className="font-bold">{alloc.percentage}%</span>
                              {isMulti && (
                                <span className="block text-[9.5px] text-slate-400 font-normal">
                                  (1/{alloc.totalProjectsCount})
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono-code">
                              <span className="font-black text-emerald-700 block text-xs">
                                {formatSalaryDisplay(alloc.allocatedCost, showPayrollNominal)}
                              </span>
                              {isMulti && (
                                <span className="text-[9.5px] text-slate-400 block font-normal">
                                  Total: {formatSalaryDisplay(rec.grossSalary, showPayrollNominal)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SUBVIEW 3: PROYEKSI ANGGARAN & EAC                                        */}
        {/* ========================================================================= */}
        {canManagePayroll && activeSubView === 'PROYEKSI_EAC' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FF6B00]" />
                Proyeksi Anggaran & Estimate at Completion (EAC) Proyek Operasional
              </h2>
              <p className="text-xs text-slate-500">
                Model estimasi biaya tenaga kerja hingga proyek selesai, monitoring burn-rate, dan deteksi dini risiko pembengkakan anggaran.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(currentProjectFilter === 'ALL' ? projects : projects.filter(p => p.id === currentProjectFilter)).map(proj => {
                const hasBudget = (proj.allocatedBudget || 0) > 0;
                const variance = hasBudget ? proj.allocatedBudget - proj.projectedLaborCost : 0;
                const isOverBudget = hasBudget && variance < 0;
                const burnPercentage = hasBudget ? Math.round((proj.actualLaborCost / proj.allocatedBudget) * 100) : 0;

                return (
                  <div key={proj.id} className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 shadow-2xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-200 text-[#FF6B00] text-[10px] font-black uppercase font-mono-code">
                        {proj.code}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        !hasBudget
                          ? 'bg-slate-100 text-slate-600 border border-slate-200'
                          : isOverBudget
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}>
                        {!hasBudget ? 'Pagu TBD' : isOverBudget ? 'Risiko Overrun' : 'On Track'}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900">{proj.name}</h3>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                      <div className="p-2 rounded-xl bg-white border border-slate-100">
                        <span className="text-[10px] text-slate-400 block font-mono-code">Anggaran Awal:</span>
                        <span className="font-bold text-slate-800 font-mono-code">
                          {hasBudget ? formatSalaryDisplay(proj.allocatedBudget, showPayrollNominal) : <span className="text-slate-400 font-sans italic text-[11px]">TBD</span>}
                        </span>
                      </div>
                      <div className="p-2 rounded-xl bg-white border border-slate-100">
                        <span className="text-[10px] text-slate-400 block font-mono-code">Proyeksi EAC:</span>
                        <span className="font-bold text-slate-800 font-mono-code">{formatSalaryDisplay(proj.projectedLaborCost, showPayrollNominal)}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono-code">
                        <span className="text-slate-500">Burn Rate Jam: {proj.actualHoursSpent} / {proj.totalEstimatedHours} Jam</span>
                        <span className="font-bold text-slate-800">{hasBudget ? `${burnPercentage}%` : 'TBD'}</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            burnPercentage > 85 ? 'bg-rose-500' : burnPercentage > 60 ? 'bg-amber-500' : 'bg-[#00E2B0]'
                          }`}
                          style={{ width: `${hasBudget ? Math.min(burnPercentage, 100) : 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SUBVIEW 4: KASBON PRIBADI & SKEMA CICILAN POTONGAN PAYROLL                */}
        {/* ========================================================================= */}
        {activeSubView === 'KASBON_PRIBADI' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#FF6B00]" />
                  Pinjaman Kasbon Pribadi & Skema Cicilan Payroll
                </h2>
                <p className="text-xs text-slate-500">
                  {canManagePayroll
                    ? 'Manajemen pinjaman kasbon karyawan, otorisasi Finance, dan otomatisasi pemotongan angsuran pada slip gaji.'
                    : 'Rincian pinjaman kasbon aktif, sisa pokok angsuran, dan riwayat potongan gaji bulanan Anda.'}
                </p>
              </div>

              {canManagePayroll && (
                <button
                  type="button"
                  onClick={() => setIsKasbonModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-md shadow-emerald-500/20 flex items-center gap-2 cursor-pointer active:scale-95 transition-all w-fit"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>+ Tambah Kasbon Baru</span>
                </button>
              )}
            </div>

            {/* Success alert message */}
            {kasbonSuccessMsg && (
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{kasbonSuccessMsg}</span>
              </div>
            )}

            {/* 4 Metrics Summary Cards */}
            {(() => {
              const relevantKasbons = canManagePayroll
                ? allKasbonRecords
                : allKasbonRecords.filter(k => k.employeeId === currentUser?.id || (currentUser?.nik && k.employeeNik === currentUser.nik));
              
              const totalDisbursed = relevantKasbons
                .filter(k => k.status === 'DISBURSED' || k.status === 'COMPLETED')
                .reduce((acc, k) => acc + k.amount, 0);

              const totalRemaining = relevantKasbons
                .filter(k => k.status === 'DISBURSED')
                .reduce((acc, k) => acc + k.remainingBalance, 0);

              const totalPeriodDeduction = relevantKasbons
                .filter(k => k.status === 'DISBURSED')
                .reduce((acc, k) => {
                  const inst = k.installments?.find(i => !i.isDeducted && i.period.toLowerCase().trim() === selectedPeriod.toLowerCase().trim());
                  return acc + (inst ? inst.amount : (k.repaymentType === 'TOTAL_BULANAN' ? k.remainingBalance : k.monthlyDeduction));
                }, 0);

              const activeEmpCount = new Set(
                relevantKasbons.filter(k => k.status === 'DISBURSED').map(k => k.employeeId)
              ).size;

              return (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Total Kasbon Dicairkan</span>
                    <span className="text-base font-black text-slate-900 font-mono-code">Rp {totalDisbursed.toLocaleString('id-ID')}</span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">Kumulatif pinjaman sah</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block mb-1">Sisa Pokok Belum Lunas</span>
                    <span className="text-base font-black text-amber-900 font-mono-code">Rp {totalRemaining.toLocaleString('id-ID')}</span>
                    <span className="text-[10px] text-amber-700 block mt-0.5">Piutang berjalan karyawan</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block mb-1">Potongan {selectedPeriod.replace('Periode ', '')}</span>
                    <span className="text-base font-black text-emerald-900 font-mono-code">Rp {totalPeriodDeduction.toLocaleString('id-ID')}</span>
                    <span className="text-[10px] text-emerald-700 block mt-0.5">Otomatis potong slip gaji</span>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider block mb-1">Karyawan Berjalan</span>
                    <span className="text-base font-black text-indigo-900 font-mono-code">{activeEmpCount} Orang</span>
                    <span className="text-[10px] text-indigo-700 block mt-0.5">Memiliki pinjaman aktif</span>
                  </div>
                </div>
              );
            })()}

            {/* Filter & Search Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-1">
              <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto">
                {[
                  { id: 'ALL', label: 'Semua Status' },
                  { id: 'DISBURSED', label: 'Berjalan / Aktif' },
                  { id: 'PENDING', label: 'Menunggu Approval' },
                  { id: 'COMPLETED', label: 'Lunas' }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setKasbonFilterStatus(f.id)}
                    className={`px-3 py-1 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      kasbonFilterStatus === f.id
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Cari karyawan, NIK, ID..."
                  value={kasbonSearchQuery}
                  onChange={e => setKasbonSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#FF6B00]"
                />
              </div>
            </div>

            {/* Table of Kasbon Records */}
            {(() => {
              const baseList = canManagePayroll
                ? allKasbonRecords
                : allKasbonRecords.filter(k => k.employeeId === currentUser?.id || (currentUser?.nik && k.employeeNik === currentUser.nik));

              const filteredList = baseList.filter(k => {
                if (kasbonFilterStatus !== 'ALL' && k.status !== kasbonFilterStatus) return false;
                if (kasbonSearchQuery.trim()) {
                  const q = kasbonSearchQuery.toLowerCase();
                  const matchName = k.employeeName?.toLowerCase().includes(q);
                  const matchNik = k.employeeNik?.includes(q);
                  const matchId = k.id?.toLowerCase().includes(q);
                  const matchProj = k.projectName?.toLowerCase().includes(q) || k.projectCode?.toLowerCase().includes(q);
                  if (!matchName && !matchNik && !matchId && !matchProj) return false;
                }
                return true;
              });

              if (filteredList.length === 0) {
                return (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                    <CreditCard className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-700">Tidak ada data pinjaman kasbon</p>
                    <p className="text-[11px] text-slate-400">
                      {canManagePayroll
                        ? 'Gunakan tombol "+ Tambah Kasbon Baru" di atas untuk mencatat kasbon karyawan.'
                        : 'Anda belum memiliki riwayat pengajuan pinjaman kasbon.'}
                    </p>
                  </div>
                );
              }

              return (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 shadow-2xs">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/90 text-slate-500 uppercase font-mono-code text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2.5">Karyawan & Penugasan</th>
                        <th className="px-3 py-2.5">Nominal Kasbon</th>
                        <th className="px-3 py-2.5">Skema Potongan</th>
                        <th className="px-3 py-2.5">Cicilan / Bulan</th>
                        <th className="px-3 py-2.5">Pelunasan & Sisa Pokok</th>
                        <th className="px-3 py-2.5">Tujuan Pencairan</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredList.map(k => {
                        const paidPercent = Math.min(100, Math.round((k.totalPaid / k.amount) * 100));
                        return (
                          <tr key={k.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-3 py-2.5">
                              <div className="font-bold text-slate-900">{k.employeeName}</div>
                              <div className="text-[10px] text-slate-400 font-mono-code flex items-center gap-1">
                                <span>{k.employeeNik || k.employeeId}</span>
                                {k.projectCode && (
                                  <span className="px-1 py-0.2 rounded bg-orange-50 border border-orange-200 text-[#FF6B00] font-bold text-[9px]">
                                    {k.projectCode}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-3 py-2.5 font-mono-code font-bold text-slate-900">
                              Rp {k.amount.toLocaleString('id-ID')}
                            </td>

                            <td className="px-3 py-2.5">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono-code ${
                                k.repaymentType === 'TOTAL_BULANAN'
                                  ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                  : 'bg-purple-100 text-purple-800 border border-purple-200'
                              }`}>
                                {k.repaymentType === 'TOTAL_BULANAN' ? 'Lunas 1 Bulan' : `Cicilan ${k.totalInstallments}x Bulan`}
                              </span>
                            </td>

                            <td className="px-3 py-2.5 font-mono-code font-bold text-emerald-700">
                              Rp {k.monthlyDeduction.toLocaleString('id-ID')}
                            </td>

                            <td className="px-3 py-2.5 min-w-[150px]">
                              <div className="flex justify-between text-[10px] font-mono-code mb-1">
                                <span className="text-slate-500">Terbayar: Rp {k.totalPaid.toLocaleString('id-ID')}</span>
                                <span className="font-bold text-slate-800">{paidPercent}%</span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    paidPercent === 100 ? 'bg-emerald-500' : 'bg-[#FF6B00]'
                                  }`}
                                  style={{ width: `${paidPercent}%` }}
                                />
                              </div>
                              <div className="text-[9.5px] text-amber-700 font-mono-code font-bold mt-0.5">
                                Sisa: Rp {k.remainingBalance.toLocaleString('id-ID')}
                              </div>
                            </td>

                            <td className="px-3 py-2.5 text-[11px]">
                              <div className="font-bold text-slate-800">{k.disbursementBankName || 'BCA'}</div>
                              <div className="text-[10px] font-mono-code text-slate-500">{k.disbursementAccountNumber || '-'}</div>
                              <div className="text-[9px] text-slate-400 truncate max-w-[120px]">a/n {k.disbursementAccountHolder || k.employeeName}</div>
                            </td>

                            <td className="px-3 py-2.5">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono-code uppercase ${
                                k.status === 'COMPLETED'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : k.status === 'DISBURSED'
                                  ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                  : k.status === 'PENDING'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-rose-100 text-rose-800 border border-rose-200'
                              }`}>
                                {k.status === 'COMPLETED' ? 'LUNAS' : k.status === 'DISBURSED' ? 'BERJALAN' : k.status === 'PENDING' ? 'MENUNGGU APPROVAL' : 'DITOLAK'}
                              </span>
                            </td>

                            <td className="px-3 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => setSelectedKasbonDetail(k)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer transition-all"
                              >
                                Lihat Jadwal
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: ATUR GAJI KARYAWAN (SET SALARY PER USER)                          */}
      {/* ========================================================================= */}
      {editingSalaryEmp && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto"
          onClick={() => setEditingSalaryEmp(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate max-h-[92vh] overflow-y-auto custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setEditingSalaryEmp(null)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2.5 rounded-2xl bg-blue-50 text-blue-600 border border-blue-200">
                <Banknote className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">
                  Atur Struktur Gaji Karyawan
                </h3>
                <p className="text-xs text-slate-500">
                  {editingSalaryEmp.name} • NIK: {editingSalaryEmp.nik}
                </p>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              {/* Gaji Pokok */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Gaji Pokok (Base Salary) / Bulan:
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold font-mono-code text-xs">Rp</span>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={salaryFormBase}
                    onChange={e => setSalaryFormBase(Number(e.target.value))}
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-[#FF6B00] rounded-xl pl-9 pr-3 py-2 font-mono-code font-bold text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/20"
                  />
                </div>
                <span className="text-[10px] text-slate-400 font-mono-code mt-0.5 block">
                  Terbaca: {formatSalaryDisplay(salaryFormBase, showPayrollNominal)}
                </span>
              </div>

              {/* Tunjangan Tetap */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Tunjangan Tetap / Jabatan / Bulan:
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold font-mono-code text-xs">Rp</span>
                  <input
                    type="number"
                    min={0}
                    step={50000}
                    value={salaryFormFixed}
                    onChange={e => setSalaryFormFixed(Number(e.target.value))}
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-[#FF6B00] rounded-xl pl-9 pr-3 py-2 font-mono-code font-bold text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/20"
                  />
                </div>
                <span className="text-[10px] text-slate-400 font-mono-code mt-0.5 block">
                  Terbaca: {formatSalaryDisplay(salaryFormFixed, showPayrollNominal)}
                </span>
              </div>

              {/* Uang Makan / Harian per kehadiran */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Uang Makan / Harian (per Hari Hadir):
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold font-mono-code text-xs">Rp</span>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={salaryFormDaily}
                    onChange={e => setSalaryFormDaily(Number(e.target.value))}
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-[#FF6B00] rounded-xl pl-9 pr-3 py-2 font-mono-code font-bold text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/20"
                  />
                </div>
                <span className="text-[10px] text-slate-400 font-mono-code mt-0.5 block">
                  Terbaca: {formatSalaryDisplay(salaryFormDaily, showPayrollNominal)} / hari hadir kerja
                </span>
              </div>

              {/* Tunjangan Penugasan Proyek Kustom per Karyawan */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Tunjangan Penugasan Proyek (Kustom per Karyawan) / Bulan:
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold font-mono-code text-xs">Rp</span>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={salaryFormProjectAllowance}
                    onChange={e => setSalaryFormProjectAllowance(Number(e.target.value))}
                    placeholder={`Default Proyek: Rp ${(salaryRules.remoteProjectAllowance || 1500000).toLocaleString('id-ID')}`}
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-[#FF6B00] rounded-xl pl-9 pr-3 py-2 font-mono-code font-bold text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/20"
                  />
                </div>
                <span className="text-[10px] text-slate-400 font-mono-code mt-0.5 block">
                  {salaryFormProjectAllowance > 0
                    ? `Khusus Karyawan Ini: ${formatSalaryDisplay(salaryFormProjectAllowance, showPayrollNominal)} / bulan`
                    : `Mengikuti Standar Proyek: ${formatSalaryDisplay(salaryRules.remoteProjectAllowance || 1500000, showPayrollNominal)} / bulan`}
                </span>
              </div>

              {/* Tipe Kepegawaian */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Tipe Hubungan Kepegawaian:
                </label>
                <select
                  value={salaryFormEmpType}
                  onChange={e => setSalaryFormEmpType(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30"
                >
                  <option value="TETAP">Karyawan Tetap (PKWTT)</option>
                  <option value="KONTRAK">Karyawan Kontrak (PKWT)</option>
                  <option value="PROJECT_HIRE">Project Hire (Tenaga Lepas Proyek)</option>
                </select>
              </div>

              {/* Rekening Bank */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <span className="text-[10px] font-black uppercase text-slate-500 font-mono-code block">
                  Data Rekening Payroll Karyawan
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Nama Bank:</label>
                    <input
                      type="text"
                      value={salaryFormBankName}
                      onChange={e => setSalaryFormBankName(e.target.value)}
                      placeholder="e.g. BCA / Mandiri / BNI"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold text-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Nomor Rekening:</label>
                    <input
                      type="text"
                      value={salaryFormBankAcc}
                      onChange={e => setSalaryFormBankAcc(e.target.value)}
                      placeholder="e.g. 1234567890"
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono-code font-bold text-slate-800 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-500 mb-0.5">Atas Nama Rekening:</label>
                  <input
                    type="text"
                    value={salaryFormBankHolder}
                    onChange={e => setSalaryFormBankHolder(e.target.value)}
                    placeholder="Nama sesuai buku tabungan"
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold text-slate-800 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={() => setEditingSalaryEmp(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={handleSaveSalaryModal}
                className="px-5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#e56000] text-white text-xs font-bold shadow-md shadow-orange-500/25 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Simpan Struktur Gaji
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: AUDIT & VALIDASI PRESENSI HR MANAGER                              */}
      {/* ========================================================================= */}
      {auditingEmployee && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto"
          onClick={() => setAuditingEmployee(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-7 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate max-h-[92vh] overflow-y-auto custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setAuditingEmployee(null)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2.5 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">
                  Audit Presensi, Cuti & Absensi (HR Manager)
                </h3>
                <p className="text-xs text-slate-500">
                  {auditingEmployee.employee.name} • {auditingEmployee.employee.position} ({auditingEmployee.employee.department})
                </p>
              </div>
            </div>

            {/* Quick Status Pill with Finance Daily Rate Adjustment */}
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 mb-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <span className="text-[10px] text-slate-400 block font-mono-code">Gaji Pokok Karyawan:</span>
                <span className="font-bold text-slate-800 font-mono-code text-sm">
                  {formatSalaryDisplay(auditingEmployee.employee.baseSalary, showPayrollNominal)}
                </span>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block font-mono-code font-bold">
                  Gaji Per Hari (Daily Rate Finance):
                </label>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className="font-mono-code text-slate-400 text-xs">Rp</span>
                  <input
                    type="number"
                    min={0}
                    value={auditFormCustomDailyRate}
                    onChange={e => setAuditFormCustomDailyRate(Number(e.target.value))}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold font-mono-code text-slate-900 text-xs focus:outline-none focus:ring-1 focus:ring-[#FF6B00]"
                    title="Finance dapat menentukan tarif upah harian karyawan secara khusus atau menggunakan default (Gaji Pokok / Hari Kerja)"
                  />
                </div>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-mono-code">Hari Kerja Periode:</span>
                <span className="font-bold text-slate-800 font-mono-code text-sm">{customWorkingDays} Hari</span>
              </div>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Hari Hadir & Cuti */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">
                    Hari Hadir Efektif:
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={customWorkingDays}
                    value={auditFormPresentDays}
                    onChange={e => setAuditFormPresentDays(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 font-bold font-mono-code text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30"
                  />
                  <span className="text-[9px] text-slate-400 mt-0.5 block">Mendapat uang makan</span>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">
                    Cuti Resmi (Paid):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={auditFormLeaveDays}
                    onChange={e => setAuditFormLeaveDays(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 font-bold font-mono-code text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30"
                  />
                  <span className="text-[9px] text-emerald-600 mt-0.5 block">Gaji pokok utuh</span>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">
                    Cuti Unpaid (Izin):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={auditFormUnpaidLeaveDays}
                    onChange={e => setAuditFormUnpaidLeaveDays(Number(e.target.value))}
                    className="w-full bg-rose-50 border border-rose-300 rounded-xl px-3 py-1.5 font-bold font-mono-code text-rose-900 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400"
                  />
                  <span className="text-[9px] text-rose-600 mt-0.5 block">Potong gaji harian</span>
                </div>
              </div>

              {/* Input Alpha (Mangkir) & Potongan Rekap */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl bg-red-50/80 border border-red-200">
                  <label className="block text-red-900 font-bold mb-1">
                    Hari Alpha (Mangkir Tanpa Keterangan):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={auditingEmployee.record.workingDays || customWorkingDays}
                    value={auditFormAlphaDays}
                    onChange={e => setAuditFormAlphaDays(Number(e.target.value))}
                    className="w-full bg-white border border-red-300 rounded-xl px-3 py-1.5 font-bold font-mono-code text-red-950 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                  />
                  <span className="text-[9px] text-red-700 mt-0.5 block">
                    Memotong gaji: -{formatSalaryDisplay(auditFormAlphaDays * (auditFormCustomDailyRate || auditingEmployee.record.dailyRate || Math.round(auditingEmployee.employee.baseSalary / (auditingEmployee.record.dailyDivisor || customWorkingDays))), showPayrollNominal)}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-center text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Basis Hari / Divisor:</span>
                    <span className="font-mono-code font-bold">
                      {auditingEmployee.record.workingDays} Hari ({auditingEmployee.record.divisorExplanation || (auditingEmployee.record.isOfficeEmployee ? 'Office' : 'Proyek')})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Nilai Gaji Harian:</span>
                    <span className="font-mono-code font-bold text-slate-800">
                      {formatSalaryDisplay(auditFormCustomDailyRate || auditingEmployee.record.dailyRate || Math.round(auditingEmployee.employee.baseSalary / (auditingEmployee.record.dailyDivisor || customWorkingDays)), showPayrollNominal)} / hari
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Potongan Kehadiran:</span>
                    <span className="font-mono-code font-bold text-rose-600">
                      -{formatSalaryDisplay((auditFormUnpaidLeaveDays + auditFormAlphaDays) * (auditFormCustomDailyRate || auditingEmployee.record.dailyRate || Math.round(auditingEmployee.employee.baseSalary / (auditingEmployee.record.dailyDivisor || customWorkingDays))), showPayrollNominal)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Unpaid Leave Deduction Preview */}
              {auditFormUnpaidLeaveDays > 0 && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-center justify-between text-xs">
                  <span className="font-semibold">Beban Potongan Cuti Tanpa Upah (Unpaid):</span>
                  <span className="font-mono-code font-black text-rose-700">
                    -{formatSalaryDisplay(auditFormUnpaidLeaveDays * (auditFormCustomDailyRate || auditingEmployee.record.dailyRate || Math.round(auditingEmployee.employee.baseSalary / (auditingEmployee.record.dailyDivisor || customWorkingDays))), showPayrollNominal)}
                  </span>
                </div>
              )}

              {/* Late Check-in & Penalties */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Audit Keterlambatan Absensi:</span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auditFormWaiveLate}
                      onChange={e => setAuditFormWaiveLate(e.target.checked)}
                      className="w-4 h-4 rounded text-[#FF6B00] focus:ring-[#FF6B00]"
                    />
                    <span className="text-[11px] font-bold text-emerald-700">
                      Dispensasi HR (Bebaskan Denda)
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Frekuensi Terlambat (Kali):</label>
                    <input
                      type="number"
                      min={0}
                      value={auditFormLateDays}
                      onChange={e => setAuditFormLateDays(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold font-mono-code text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Total Menit Terlambat:</label>
                    <input
                      type="number"
                      min={0}
                      value={auditFormLateMinutes}
                      onChange={e => setAuditFormLateMinutes(Number(e.target.value))}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold font-mono-code text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Nominal Denda (Finance):</label>
                    <input
                      type="number"
                      min={0}
                      value={auditFormCustomLatePenalty}
                      onChange={e => {
                        setAuditFormCustomLatePenalty(Number(e.target.value));
                        setAuditFormLateMode('MANUAL_RP');
                      }}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold font-mono-code text-rose-600"
                      placeholder="Rp..."
                    />
                  </div>
                </div>

                <p className="text-[10px] text-slate-500">
                  {auditFormWaiveLate
                    ? '✓ HR Manager menyetujui dispensasi tugas luar / izin khusus: Denda keterlambatan diset Rp 0.'
                    : auditingEmployee && isEmployeeInOffice(auditingEmployee.employee, projects)
                    ? `🏢 Karyawan Kantor Pusat: Denda keterlambatan Rp 50.000 / jam (melewati grace period ${salaryRules.lateGracePeriodMinutes || 15} menit).`
                    : '🏗️ Karyawan Site Proyek: Bebas potongan keterlambatan (Aturan DMJ: selain office tidak ada potongan jika terlambat).'}
                </p>
              </div>



              {/* Catatan Verifikasi HR */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Catatan Justifikasi & Verifikasi HR:
                </label>
                <textarea
                  rows={2}
                  value={auditFormNotes}
                  onChange={e => setAuditFormNotes(e.target.value)}
                  placeholder="e.g. Presensi dan cuti telah diverifikasi sesuai kartu absensi fingerprint & SPT dinas luar."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FF6B00]/30"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                onClick={() => setAuditingEmployee(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={() => handleSaveAuditModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-all cursor-pointer"
              >
                Simpan Draf
              </button>
              <button
                onClick={() => handleSaveAuditModal(true)}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/25 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Validasi & Verifikasi Sah (HR)
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: OFFICIAL SLIP GAJI FOR PRIME ENTERPRISE                           */}
      {/* ========================================================================= */}
      {selectedSlip && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto"
          onClick={() => setSelectedSlip(null)}
        >
          <div 
            className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate max-h-[92vh] overflow-y-auto custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            {(() => {
              const curSlip = activeSlip || selectedSlip;
              const cleanPeriod = (curSlip.period || '').replace(/^Periode\s+/i, '').trim() || 'Desember 2026';
              const cleanDivisorExp = (curSlip.divisorExplanation || `${curSlip.dailyDivisor || curSlip.workingDays} HK`)
                .replace(/^\((.*)\)$/, '$1')
                .trim();
              
              const formatSlipDate = (dateStr?: string, periodStr?: string): string => {
                if (dateStr) {
                  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                  if (match) {
                    const year = match[1];
                    const monthNames = [
                      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
                      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
                    ];
                    const monthIndex = parseInt(match[2], 10) - 1;
                    const day = parseInt(match[3], 10);
                    if (monthIndex >= 0 && monthIndex < 12) {
                      return `${day} ${monthNames[monthIndex]} ${year}`;
                    }
                  }
                  try {
                    const d = new Date(dateStr);
                    if (!isNaN(d.getTime())) {
                      return d.toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric'
                      });
                    }
                  } catch {
                    // fallback
                  }
                }
                const p = (periodStr || '').replace(/^Periode\s+/i, '').trim();
                return p ? `25 ${p}` : '25 Desember 2026';
              };

              const emp = employees.find(e => e.id === curSlip.employeeId);
              const loginId = emp?.loginId || (curSlip.employeeId === 'EMP-001' ? 'admin' : curSlip.employeeId);
              const nikVal = curSlip.nik || emp?.nik || emp?.ktpNumber || '-';
              const rawBankName = emp?.bankAccount?.bankName || 'Bank';
              const shortBankName = rawBankName
                .replace(/Bank Central Asia/i, 'BCA')
                .replace(/Bank Rakyat Indonesia/i, 'BRI')
                .replace(/Bank Mandiri/i, 'Mandiri')
                .replace(/Bank Negara Indonesia/i, 'BNI')
                .replace(/\s*\([^)]*\)/g, '')
                .trim();
              const fullBankInfo = emp?.bankAccount?.accountNumber 
                ? `${emp.bankAccount.bankName} - ${emp.bankAccount.accountNumber}`
                : 'Payroll Resmi Bank DMJ';
              const bankDisplay = emp?.bankAccount?.accountNumber
                ? `${shortBankName} • ${emp.bankAccount.accountNumber}`
                : 'Payroll Resmi DMJ';
              const empType = emp?.employmentType || 'TETAP';
              const locType = emp?.workLocationType === 'NON_LOKAL' ? 'Non-Lokal (Roster)' : 'Lokal';
              const empPtkp = curSlip.ptkpStatus || emp?.ptkpStatus || resolvePtkpStatus(emp?.maritalStatus, emp?.dependents);
              const empPtkpDetails = getPtkpDetails(empPtkp);

              // Visibility Toggles & Dynamic Percentage Labels (Configured by Finance)
              const vis = salaryRules.slipVisibility || {};
              const hideZero = vis.hideZeroValues !== false;

              // A. Penerimaan:
              const showFixed = vis.showFixedAllowance !== false && (!hideZero || curSlip.fixedAllowance > 0);
              const showDaily = vis.showDailyAllowance !== false && (!hideZero || curSlip.dailyAllowanceTotal > 0);
              const showProject = vis.showProjectAllowance !== false && (!hideZero || curSlip.projectAllowance > 0);
              const showOvertime = vis.showOvertimePay !== false && (!hideZero || ((curSlip.overtimePay || 0) > 0 || (curSlip.overtimeHours || 0) > 0));

              // B. Potongan:
              const showUnpaid = vis.showUnpaidLeaveDeduction !== false && Boolean(curSlip.unpaidLeaveDays && curSlip.unpaidLeaveDays > 0 && curSlip.unpaidLeaveDeduction > 0);
              const showAlpha = vis.showAlphaDeduction !== false && Boolean(curSlip.alphaDays && curSlip.alphaDays > 0 && (curSlip.alphaDeduction || 0) > 0);
              const showBpjsTk = vis.showBpjsKetenagakerjaan !== false && (!hideZero || curSlip.bpjsKetenagakerjaan > 0);
              const showBpjsKes = vis.showBpjsKesehatan !== false && (!hideZero || curSlip.bpjsKesehatan > 0);
              const showPph = vis.showPph21 !== false && (!hideZero || curSlip.pph21 > 0);
              const showLate = vis.showLateDeduction !== false && (!hideZero || curSlip.unapprovedLateDeduction > 0);
              const showKasbon = vis.showKasbonDeduction !== false && (!hideZero || ((curSlip.kasbonDeduction || 0) > 0));

              const bpjsTkLabelPct = Math.round((salaryRules.bpjsKetenagakerjaanRate ?? 0.03) * 100 * 10) / 10;
              const bpjsKesLabelPct = Math.round((salaryRules.bpjsKesehatanRate ?? 0.01) * 100 * 10) / 10;

              return (
                <>
                  {/* Top Action Utility Bar (Clean Header - Eliminates Collision & Overlap) */}
                  <div className="flex items-center justify-between pb-3.5 mb-3.5 border-b border-slate-100 no-print">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10.5px] font-mono-code font-bold uppercase tracking-wider shadow-2xs">
                        <FileText className="w-3.5 h-3.5 text-[#FF6B00]" />
                        SLIP GAJI RESMI
                      </span>
                      <span className="hidden sm:inline-block text-[11px] font-medium text-slate-500 font-mono-code">
                        Periode: <strong className="text-slate-800">{cleanPeriod}</strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {(canManagePayroll || isFinanceOrSuper) && (
                        <button
                          type="button"
                          onClick={() => setIsPayrollRulesModalOpen(true)}
                          onMouseEnter={e => handlePointerEnter(e, {
                            title: 'PENGATURAN TARIF & VISIBILITAS',
                            subtitle: 'Atur fleksibilitas persentase potongan BPJS/PPh 21, standar tunjangan, dan sembunyikan nominal Rp 0 pada slip gaji resmi.',
                            color: '#FF6B00'
                          })}
                          onMouseMove={handlePointerMove}
                          onMouseLeave={handlePointerLeave}
                          className="px-2.5 py-1 rounded-lg border border-orange-200 bg-orange-50 hover:bg-orange-100 text-[#FF6B00] text-xs font-semibold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#FF6B00]" />
                          <span className="hidden sm:inline">Atur Komponen & Tarif</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowPayrollNominal(prev => !prev)}
                        onMouseEnter={e => handlePointerEnter(e, {
                          title: showPayrollNominal ? 'SENSOR NOMINAL SLIP' : 'BUKA SENSOR NOMINAL',
                          subtitle: showPayrollNominal ? 'Samarkan seluruh angka rupiah pada slip gaji resmi demi privasi saat ditampilkan di layar umum.' : 'Tampilkan seluruh rincian nominal penerimaan dan potongan gaji karyawan secara transparan.',
                          color: '#3B82F6'
                        })}
                        onMouseMove={handlePointerMove}
                        onMouseLeave={handlePointerLeave}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                      >
                        {showPayrollNominal ? <EyeOff className="w-3.5 h-3.5 text-slate-400" /> : <Eye className="w-3.5 h-3.5 text-[#FF6B00]" />}
                        <span>{showPayrollNominal ? 'Sensor Nilai' : 'Buka Nilai'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePrint}
                        onMouseEnter={e => handlePointerEnter(e, {
                          title: 'CETAK DOKUMEN SLIP GAJI',
                          subtitle: 'Cetak atau simpan dokumen slip gaji resmi PT DMJ ber-barcode QR verifikasi ke format PDF / fisik printer.',
                          color: '#10B981'
                        })}
                        onMouseMove={handlePointerMove}
                        onMouseLeave={handlePointerLeave}
                        className="px-3 py-1 rounded-lg bg-[#FF6B00] hover:bg-[#e56000] text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Cetak</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedSlip(null)}
                        onMouseEnter={e => handlePointerEnter(e, {
                          title: 'TUTUP SLIP GAJI',
                          subtitle: 'Tutup tampilan slip gaji resmi dan kembali ke tabel rekapitulasi penggajian.',
                          color: '#EF4444'
                        })}
                        onMouseMove={handlePointerMove}
                        onMouseLeave={handlePointerLeave}
                        className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all cursor-pointer ml-1"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Security & 10-Minute Finance Access Banner */}
                  {!canViewSlipFreely && (
                    <div className="p-3 mb-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 flex items-center justify-between shadow-2xs no-print">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">
                          <Clock className="w-4 h-4 animate-spin" />
                        </div>
                        <div>
                          <span className="font-bold text-xs text-emerald-950 block leading-tight">
                            SESI AKSES SLIP RESMI DIAWASI SISTEM
                          </span>
                          <span className="text-[10.5px] text-emerald-800">
                            Diotorisasi oleh Divisi Finance • Dokumen otomatis terkunci kembali saat waktu habis (10 Menit)
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[9.5px] uppercase font-bold text-emerald-700 block">Sisa Waktu Sesi</span>
                        <span className="text-sm font-black font-mono-code text-emerald-900 bg-white px-2.5 py-0.5 rounded-lg border border-emerald-300 shadow-2xs inline-block">
                          ⏱️ {formatCountdown(getEmployeeSlipAccess(curSlip.employeeId, curSlip.period).remainingSeconds)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Official Letterhead - DMJ HRIS Enterprise */}
                  <div className="border-b-2 border-slate-900 pb-3 mb-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="h-11 sm:h-12 px-2.5 py-1 rounded-xl bg-[#233360] border border-[#2e427b] shadow-xs flex items-center justify-center overflow-hidden shrink-0">
                          <img
                            src="/dmj-logo.png"
                            alt="PT Dwi Martha Jaya"
                            className="h-full w-auto object-contain"
                          />
                        </div>
                        <div>
                          <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 font-mono-code leading-tight">
                            PT DWI MARTHA JAYA
                          </h2>
                          <p className="text-[10px] text-slate-500 font-semibold tracking-wider uppercase mt-0.5">
                            General Contractor & Supplier • Sistem HRIS Enterprise
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[9px] font-bold text-slate-400 font-mono-code block uppercase tracking-wider">
                          DOKUMEN GAJI DIGITAL
                        </span>
                        <span className="text-xs font-black font-mono-code text-slate-800 block">
                          {cleanPeriod}
                        </span>
                        <span className="text-[9.5px] font-mono-code text-slate-400">
                          ID: {curSlip.id}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Employee Information */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 mb-4 text-xs space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">Nama Karyawan</span>
                        <span className="font-bold text-slate-900">{curSlip.employeeName}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">NIK / Identitas</span>
                        <span className="font-bold text-slate-900 font-mono-code">{nikVal}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">ID Login Akun</span>
                        <span className="font-bold text-slate-900 font-mono-code">{loginId}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">Departemen</span>
                        <span className="font-semibold text-slate-700">{curSlip.department}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-slate-200/60">
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">Jabatan / Posisi</span>
                        <span className="font-semibold text-slate-700">{curSlip.position}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">Status Kerja</span>
                        <span className="font-semibold text-slate-700">{empType} • {locType}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">PTKP / PPh 21</span>
                        <span className="font-bold text-indigo-700 font-mono-code">
                          {empPtkpDetails.code} ({empPtkpDetails.terCategory})
                        </span>
                      </div>
                      <div title={fullBankInfo}>
                        <span className="text-[10px] text-slate-400 font-mono-code uppercase block">Rekening Payroll</span>
                        <span className="font-semibold text-slate-800 font-mono-code text-[11px] block">{bankDisplay}</span>
                      </div>
                    </div>

                    {curSlip.projectAllocations && curSlip.projectAllocations.length > 1 && (
                      <div className="p-2.5 rounded-xl bg-purple-50/80 border border-purple-200 mt-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-purple-600 text-white font-mono-code font-black text-[9.5px]">
                            ⚡ MULTI-PROYEK ({curSlip.projectAllocations.length} PROYEK)
                          </span>
                          <span className="text-[10.5px] font-bold text-purple-950">
                            Beban Penggajian Terbagi Rata (1/{curSlip.projectAllocations.length})
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {curSlip.projectAllocations.map(a => (
                            <span key={a.projectId} className="px-2 py-0.5 rounded-md bg-white border border-purple-200/90 text-[10px] font-mono-code">
                              <strong className="text-purple-900">[{a.projectCode}]</strong> {a.projectName}: <span className="font-bold text-slate-700">{a.percentage}%</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Attendance & Audit Info Box */}
                  <div className="p-3 rounded-2xl bg-orange-50/70 border border-orange-200/80 mb-4 flex flex-wrap items-center justify-between text-xs gap-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700 text-[11.5px]">
                      <span>Presensi: <strong>{curSlip.presentDays}</strong> Hadir / <strong>{curSlip.workingDays}</strong> Hari Kerja</span>
                      {cleanDivisorExp && (
                        <span className="text-slate-500">• {cleanDivisorExp}</span>
                      )}
                      <span>• Upah Harian: <strong className="font-mono-code">{formatSalaryDisplay(curSlip.dailyRate || 0, showPayrollNominal)}</strong>/hari</span>
                      <span>• Cuti: <strong>{curSlip.leaveDays || 0}</strong>h</span>
                      {Boolean(curSlip.unpaidLeaveDays && curSlip.unpaidLeaveDays > 0) && (
                        <span>• Unpaid: <strong className="text-amber-700">{curSlip.unpaidLeaveDays}h</strong></span>
                      )}
                      {Boolean(curSlip.alphaDays && curSlip.alphaDays > 0) && (
                        <span>• Alpha: <strong className="text-rose-600 font-bold">{curSlip.alphaDays}h</strong></span>
                      )}
                      {Boolean((curSlip.overtimeHours && curSlip.overtimeHours > 0) || (curSlip.overtimePay && curSlip.overtimePay > 0)) && (
                        <span>• Lembur: <strong className="text-emerald-700">{curSlip.overtimeHours || 0} Jam</strong></span>
                      )}
                      {Boolean((curSlip.lateHours && curSlip.lateHours > 0) || (curSlip.lateMinutes && curSlip.lateMinutes > 0)) && (
                        <span>• Terlambat: <strong className="text-rose-600">{curSlip.lateHours || Math.ceil((curSlip.lateMinutes || 0) / 60)} Jam ({curSlip.lateMinutes || 0} mnt)</strong></span>
                      )}
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono-code shrink-0 ${
                      curSlip.hrValidationStatus === 'VALIDATED_BY_HR'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border border-amber-300'
                    }`}>
                      {curSlip.hrValidationStatus === 'VALIDATED_BY_HR' ? '✓ DIVERIFIKASI HR MANAGER' : '⏳ DRAF AUDIT'}
                    </span>
                  </div>

                  {/* Earnings and Deductions Table */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4 text-xs">
                    {/* Penerimaan */}
                    <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/70 border border-slate-200/90 flex flex-col justify-between">
                      <div>
                        <h4 className="font-bold text-emerald-800 text-[11px] uppercase tracking-wider font-mono-code border-b border-emerald-200/80 pb-1.5 mb-2">
                          A. PENERIMAAN / PENGHASILAN
                        </h4>
                        <div className="space-y-1.5">
                          <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                            <span className="text-slate-600 text-xs">Gaji Pokok:</span>
                            <span className="font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap text-slate-800">
                              {formatSalaryDisplay(curSlip.baseSalary, showPayrollNominal)}
                            </span>
                          </div>
                          {showFixed && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">Tunjangan Tetap / Jabatan:</span>
                              <span className="font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap text-slate-800">
                                {formatSalaryDisplay(curSlip.fixedAllowance, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showDaily && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">Uang Makan / Harian ({curSlip.presentDays} Hari):</span>
                              <span className="font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap text-slate-800">
                                {formatSalaryDisplay(curSlip.dailyAllowanceTotal, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showProject && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">Tunjangan Penugasan Proyek:</span>
                              <span className="font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap text-slate-800">
                                {formatSalaryDisplay(curSlip.projectAllowance, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showOvertime && Boolean((curSlip.overtimePay && curSlip.overtimePay > 0) || (curSlip.overtimeHours && curSlip.overtimeHours > 0)) && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-emerald-700 text-xs font-medium">Upah Lembur ({curSlip.overtimeHours || 0} Jam):</span>
                              <span className="font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap text-emerald-700">
                                {formatSalaryDisplay(curSlip.overtimePay || 0, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between pt-2.5 mt-3 border-t-2 border-slate-200/90 font-bold text-slate-900">
                        <span className="text-xs uppercase font-mono-code">Total Bruto:</span>
                        <span className="font-mono-code text-sm text-right shrink-0 min-w-[110px] whitespace-nowrap text-slate-950">
                          {formatSalaryDisplay(curSlip.grossSalary, showPayrollNominal)}
                        </span>
                      </div>
                    </div>

                    {/* Potongan */}
                    <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/70 border border-slate-200/90 flex flex-col justify-between">
                      <div>
                        <h4 className="font-bold text-rose-800 text-[11px] uppercase tracking-wider font-mono-code border-b border-rose-200/80 pb-1.5 mb-2">
                          B. POTONGAN / DEDUCTIONS
                        </h4>
                        <div className="space-y-1.5">
                          {showUnpaid && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-rose-700 text-xs leading-snug font-medium">
                                Potongan Cuti Unpaid ({curSlip.unpaidLeaveDays} Hari @ {formatSalaryDisplay(curSlip.dailyRate || 0, showPayrollNominal)}):
                              </span>
                              <span className="font-mono-code font-semibold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.unpaidLeaveDeduction, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showAlpha && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-rose-700 text-xs leading-snug font-medium">
                                Potongan Alpha / Mangkir ({curSlip.alphaDays} Hari @ {formatSalaryDisplay(curSlip.dailyRate || 0, showPayrollNominal)}):
                              </span>
                              <span className="font-mono-code font-semibold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.alphaDeduction || 0, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showBpjsTk && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">BPJS Ketenagakerjaan ({bpjsTkLabelPct}%):</span>
                              <span className="font-mono-code font-semibold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.bpjsKetenagakerjaan, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showBpjsKes && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">BPJS Kesehatan ({bpjsKesLabelPct}%):</span>
                              <span className="font-mono-code font-semibold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.bpjsKesehatan, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                          {showPph && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs" title="Pajak Penghasilan Pasal 21 dihitung proporsional dari penghasilan kena pajak setelah batas PTKP">
                                Estimasi Pajak PPh 21 ({empPtkpDetails.code}):
                              </span>
                              <span className="font-mono-code font-semibold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.pph21, showPayrollNominal)}
                              </span>
                            </div>
                          )}

                          {/* Potongan Keterlambatan */}
                          {showLate && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-slate-600 text-xs">
                                {curSlip.unapprovedLateDeduction > 0 
                                  ? `Potongan Keterlambatan (${curSlip.lateHours || Math.ceil((curSlip.lateMinutes || 0) / 60)} Jam @ Rp ${(curSlip.lateDeductionRate || 50000).toLocaleString('id-ID')}/jam):`
                                  : 'Potongan Keterlambatan:'
                                }
                              </span>
                              <span className={`font-mono-code font-semibold text-xs text-right shrink-0 min-w-[110px] whitespace-nowrap ${curSlip.unapprovedLateDeduction > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                                {curSlip.unapprovedLateDeduction > 0 ? `- ${formatSalaryDisplay(curSlip.unapprovedLateDeduction, showPayrollNominal)}` : 'Rp 0'}
                              </span>
                            </div>
                          )}

                          {/* Potongan Kasbon Pribadi */}
                          {showKasbon && Boolean(curSlip.kasbonDeduction && curSlip.kasbonDeduction > 0) && (
                            <div className="flex items-baseline justify-between py-0.5 gap-2 border-b border-slate-100/80">
                              <span className="text-rose-700 text-xs leading-snug font-medium" title={curSlip.kasbonDeductionNote || 'Potongan Cicilan Kasbon Pribadi'}>
                                Potongan Kasbon Pribadi {curSlip.kasbonRemainingBalance !== undefined ? `(Sisa: ${formatSalaryDisplay(curSlip.kasbonRemainingBalance, showPayrollNominal)})` : ''}:
                              </span>
                              <span className="font-mono-code font-bold text-xs text-rose-600 text-right shrink-0 min-w-[110px] whitespace-nowrap">
                                - {formatSalaryDisplay(curSlip.kasbonDeduction || 0, showPayrollNominal)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between pt-2.5 mt-3 border-t-2 border-slate-200/90 font-bold text-slate-900">
                        <span className="text-xs uppercase font-mono-code">Total Potongan:</span>
                        <span className="font-mono-code text-sm text-right shrink-0 min-w-[110px] whitespace-nowrap text-rose-600">
                          - {formatSalaryDisplay(curSlip.totalDeductions, showPayrollNominal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Net Salary Highlight - Executive Gradient Card */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50/70 to-emerald-50 border-2 border-emerald-300 shadow-xs mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-black font-mono-code uppercase tracking-wider shadow-2xs">
                          TAKE HOME PAY
                        </span>
                        <span className="text-[11px] font-bold text-emerald-950 font-mono-code uppercase">
                          TOTAL GAJI BERSIH DITERIMA
                        </span>
                      </div>
                      <p className="text-xs text-emerald-800">
                        Ditransfer ke rekening payroll: <strong className="font-mono-code">{bankDisplay}</strong>
                      </p>
                    </div>
                    <div className="text-left sm:text-right sm:shrink-0 w-full sm:w-auto">
                      <span className="text-2xl sm:text-3xl font-black text-emerald-900 font-mono-code tracking-tight block">
                        {formatSalaryDisplay(curSlip.netSalary, showPayrollNominal)}
                      </span>
                      <span className="text-[10px] text-emerald-700 font-mono-code">
                        (Bruto {formatSalaryDisplay(curSlip.grossSalary, showPayrollNominal)} - Potongan {formatSalaryDisplay(curSlip.totalDeductions, showPayrollNominal)})
                      </span>
                    </div>
                  </div>

                  {/* Footer with QR and Signatures */}
                  <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl border border-slate-300 p-1 bg-white flex items-center justify-center shrink-0 shadow-2xs">
                        <QrCode className="w-12 h-12 text-slate-800" />
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 font-mono-code block tracking-wider">
                          DIGITAL VERIFICATION CODE
                        </span>
                        <span className="text-[10.5px] font-mono-code font-bold text-slate-800 block">
                          DMJ-VERIFIED-2026-PAYROLL
                        </span>
                        <p className="text-[9.5px] text-slate-500 mt-0.5">
                          Sistem Dokumen Sah DMJ HRIS Enterprise • Anti-Tamper SHA-256
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-[10.5px] text-slate-500 font-medium">
                        Surabaya, {formatSlipDate(curSlip.paymentDate, curSlip.period)}
                      </p>
                      <p className="text-xs font-bold text-slate-800 mt-3">Direksi & Finance PT Dwi Martha Jaya</p>
                      <span className="text-[9.5px] text-emerald-700 font-semibold font-mono-code inline-flex items-center gap-1 mt-0.5">
                        ✓ Digitally Signed & Stamped
                      </span>
                    </div>
                  </div>

                  {/* Bottom Modal Actions (No-Print) */}
                  <div className="mt-5 flex items-center justify-between gap-3 pt-3 border-t border-slate-100 no-print">
                    <button
                      onClick={() => setShowPayrollNominal(prev => !prev)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                    >
                      {showPayrollNominal ? <EyeOff className="w-3.5 h-3.5 text-slate-400" /> : <Eye className="w-3.5 h-3.5 text-[#FF6B00]" />}
                      <span>{showPayrollNominal ? 'Sensor Nilai' : 'Buka Nilai'}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setSelectedSlip(null)}
                        className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        onClick={handlePrint}
                        className="px-5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#e56000] text-white text-xs font-bold shadow-md shadow-orange-500/25 flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Printer className="w-4 h-4" />
                        Cetak Slip Sekarang
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 3B: PERMOHONAN IZIN BUKA SLIP GAJI (APPROVAL FINANCE 10 MENIT)       */}
      {/* ========================================================================= */}
      {isRequestSlipModalOpen && targetSlipRecordForRequest && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[10000] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setIsRequestSlipModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setIsRequestSlipModalOpen(false)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-orange-100 text-[#FF6B00] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Permohonan Izin Buka Slip Gaji
                </h3>
                <p className="text-xs text-slate-500">
                  Approval Divisi Finance • Akses Terbuka 10 Menit
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmitSlipAccessRequest} className="mt-5 space-y-4">
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 leading-relaxed">
                💡 <strong>Ketentuan Privasi Finansial:</strong> Setelah disetujui Finance, dokumen slip gaji dan rincian nominal Anda akan terbuka otomatis selama <strong>10 menit</strong> dan terkunci kembali setelah waktu berakhir.
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Karyawan Pemohon
                </label>
                <div className="p-2.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold flex justify-between">
                  <span>{targetSlipRecordForRequest.employeeName} ({employees.find(e => e.id === targetSlipRecordForRequest.employeeId)?.loginId || employees.find(e => e.id === targetSlipRecordForRequest.employeeId)?.nik || targetSlipRecordForRequest.employeeId})</span>
                  <span className="text-slate-500">{targetSlipRecordForRequest.department}</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Periode Penggajian
                </label>
                <input
                  type="text"
                  disabled
                  value={targetSlipRecordForRequest.period || selectedPeriod}
                  className="w-full p-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-mono-code font-bold border border-slate-200"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Alasan / Keperluan Permohonan <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={slipRequestReason}
                  onChange={e => setSlipRequestReason(e.target.value)}
                  placeholder="Contoh: Pengecekan rincian upah, tunjangan, dan potongan gaji bulanan"
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-[#FF6B00] focus:border-transparent outline-none transition-all"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsRequestSlipModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-[#FF6B00] hover:from-orange-600 hover:to-[#e56000] text-white text-xs font-bold shadow-md shadow-orange-500/25 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Kirim Permohonan ke Finance
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: EMPLOYEE TIMESHEET & BIOMETRIC PHOTO VERIFICATION MATRIX         */}
      {/* ========================================================================= */}
      {viewingTimesheetEmp && (
        <EmployeeTimesheetDetailModal
          isOpen={!!viewingTimesheetEmp}
          onClose={() => setViewingTimesheetEmp(null)}
          employee={viewingTimesheetEmp}
          project={projects.find(p => p.id === viewingTimesheetEmp.assignedProjectId)}
          attendances={localAttendances}
          startDate={startDate}
          endDate={endDate}
          currentUser={currentUser || employees[0]}
          canManagePayroll={canManagePayroll}
          onSaveCorrection={handleSaveTimesheetCorrection}
          salaryRules={salaryRules}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: TAMBAH PINJAMAN KASBON BARU (DIVISI FINANCE / HR)                 */}
      {/* ========================================================================= */}
      {isKasbonModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[10000] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setIsKasbonModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate max-h-[92vh] overflow-y-auto custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setIsKasbonModalOpen(false)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2.5 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">
                  Pemberian Pinjaman Kasbon Pribadi
                </h3>
                <p className="text-xs text-slate-500">
                  Otorisasi langsung Divisi Finance & penjadwalan cicilan payroll otomatis.
                </p>
              </div>
            </div>

            <form onSubmit={handleCreateKasbonDirect} className="space-y-4 text-xs">
              {/* Pilih Karyawan */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Pilih Karyawan Penerima:
                </label>
                <select
                  value={kasbonEmpId}
                  onChange={e => {
                    setKasbonEmpId(e.target.value);
                    const target = employees.find(x => x.id === e.target.value);
                    if (target?.bankAccount) {
                      setKasbonBankName(target.bankAccount.bankName || 'BCA');
                      setKasbonAccountNumber(target.bankAccount.accountNumber || '');
                      setKasbonAccountHolder(target.bankAccount.accountHolder || target.name);
                    }
                  }}
                  className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-semibold focus:outline-none focus:border-[#FF6B00]"
                  required
                >
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.nik}) — {emp.position}
                    </option>
                  ))}
                </select>
              </div>

              {/* Nominal Kasbon */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-700 font-bold">
                    Nominal Pinjaman Pokok (Rp):
                  </label>
                  <span className="font-mono-code font-bold text-emerald-700 text-sm">
                    Rp {kasbonAmount.toLocaleString('id-ID')}
                  </span>
                </div>
                <input
                  type="number"
                  step="50000"
                  min="100000"
                  max="50000000"
                  value={kasbonAmount}
                  onChange={e => setKasbonAmount(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 font-mono-code font-bold text-slate-900 text-sm focus:outline-none focus:border-[#FF6B00]"
                  required
                />
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  {[500000, 1000000, 2000000, 3000000, 5000000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setKasbonAmount(amt)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-mono-code font-semibold border cursor-pointer transition-all ${
                        kasbonAmount === amt
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Rp {(amt / 1000).toLocaleString('id-ID')}rb
                    </button>
                  ))}
                </div>
              </div>

              {/* Skema Pelunasan */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Metode Pemotongan Gaji:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setKasbonRepaymentType('TOTAL_BULANAN')}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                      kasbonRepaymentType === 'TOTAL_BULANAN'
                        ? 'bg-emerald-50/50 border-emerald-500 shadow-xs ring-2 ring-emerald-400/20'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <span className="font-bold text-slate-900 block text-xs">Lunas 1 Bulan</span>
                    <span className="text-[10px] text-slate-500">Dipotong penuh bulan depan.</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setKasbonRepaymentType('CICILAN')}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                      kasbonRepaymentType === 'CICILAN'
                        ? 'bg-emerald-50/50 border-emerald-500 shadow-xs ring-2 ring-emerald-400/20'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                    }`}
                  >
                    <span className="font-bold text-slate-900 block text-xs">Cicilan Bertahap</span>
                    <span className="text-[10px] text-slate-500">Angsuran 2 s/d 12 bulan.</span>
                  </button>
                </div>

                {kasbonRepaymentType === 'CICILAN' && (
                  <div className="mt-2.5">
                    <label className="text-[10.5px] font-bold text-slate-600 uppercase block mb-1">
                      Pilihan Tenor Cicilan:
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[2, 3, 4, 6, 10, 12].map(tenor => (
                        <button
                          key={tenor}
                          type="button"
                          onClick={() => setKasbonInstallments(tenor)}
                          className={`px-3 py-1 rounded-xl text-xs font-mono-code font-bold border cursor-pointer transition-all ${
                            kasbonInstallments === tenor
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {tenor}x Bln
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Rincian Rekening Transfer */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <span className="font-bold text-slate-800 block text-[11px]">
                  Rekening Tujuan Pencairan
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">Nama Bank</label>
                    <input
                      type="text"
                      value={kasbonBankName}
                      onChange={e => setKasbonBankName(e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">No. Rekening</label>
                    <input
                      type="text"
                      value={kasbonAccountNumber}
                      onChange={e => setKasbonAccountNumber(e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs font-mono-code border border-slate-200 bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">Atas Nama</label>
                    <input
                      type="text"
                      value={kasbonAccountHolder}
                      onChange={e => setKasbonAccountHolder(e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs border border-slate-200 bg-white"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Keterangan */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Keterangan / Alasan Pinjaman:
                </label>
                <textarea
                  rows={2}
                  value={kasbonReason}
                  onChange={e => setKasbonReason(e.target.value)}
                  placeholder="Kebutuhan mendesak operasional / keluarga..."
                  className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#FF6B00]"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsKasbonModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-bold shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Simpan & Cairkan Kasbon
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: DETAIL JADWAL ANGSURAN CICILAN KASBON                             */}
      {/* ========================================================================= */}
      {selectedKasbonDetail && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[10000] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setSelectedKasbonDetail(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 relative my-auto modal-dialog-animate max-h-[92vh] overflow-y-auto custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedKasbonDetail(null)}
              className="absolute top-5 right-5 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2.5 rounded-2xl bg-purple-50 text-purple-600 border border-purple-200">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">
                  Jadwal Angsuran & Pelunasan Kasbon
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedKasbonDetail.employeeName} • {selectedKasbonDetail.id}
                </p>
              </div>
            </div>

            {/* Loan Card Summary */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-50 to-indigo-50 border border-purple-200 text-xs space-y-2 mb-4">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Total Pinjaman Pokok:</span>
                <span className="font-mono-code font-bold text-slate-900 text-sm">
                  Rp {selectedKasbonDetail.amount.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Total Terbayar:</span>
                <span className="font-mono-code font-bold text-emerald-700">
                  Rp {selectedKasbonDetail.totalPaid.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-purple-200/60">
                <span className="text-slate-700 font-bold">Sisa Pokok:</span>
                <span className="font-mono-code font-bold text-amber-900 text-sm">
                  Rp {selectedKasbonDetail.remainingBalance.toLocaleString('id-ID')}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-500 pt-1">
                Tujuan Transfer: <b>{selectedKasbonDetail.disbursementBankName}</b> {selectedKasbonDetail.disbursementAccountNumber} a/n {selectedKasbonDetail.disbursementAccountHolder || selectedKasbonDetail.employeeName}
              </div>
            </div>

            {/* Installments Table */}
            <div className="space-y-2">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Tabel Angsuran per Periode Payroll:
              </span>
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-mono-code text-[10px] uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">Cicilan</th>
                      <th className="px-3 py-2">Periode Gaji</th>
                      <th className="px-3 py-2">Nominal</th>
                      <th className="px-3 py-2">Status</th>
                      {canManagePayroll && <th className="px-3 py-2 text-center">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {selectedKasbonDetail.installments?.map((inst, idx) => (
                      <tr key={idx} className={inst.isDeducted ? 'bg-emerald-50/40' : ''}>
                        <td className="px-3 py-2 font-mono-code font-bold text-slate-900">
                          Ke-{inst.installmentNumber}
                        </td>
                        <td className="px-3 py-2 text-slate-700 font-medium">
                          {inst.period}
                        </td>
                        <td className="px-3 py-2 font-mono-code font-bold text-slate-900">
                          Rp {inst.amount.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono-code ${
                            inst.isDeducted
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                            {inst.isDeducted ? 'TERPOTONG' : 'PENDING'}
                          </span>
                        </td>
                        {canManagePayroll && (
                          <td className="px-3 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleInstallment(selectedKasbonDetail.id, inst.installmentNumber)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                                inst.isDeducted
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              {inst.isDeducted ? 'Batal Potong' : 'Tandai Lunas'}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedKasbonDetail(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
              >
                Tutup Rincian
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Pengaturan Pembagi Gaji Harian (Divisor By Day) & Hari Kerja */}
      <PayrollDailyDivisorSettingsModal
        isOpen={isDivisorModalOpen}
        onClose={() => setIsDivisorModalOpen(false)}
        salaryRules={salaryRules}
        currentWorkingDays={customWorkingDays}
        onSaveSalaryRules={newRules => {
          if (onUpdateSalaryRules) {
            onUpdateSalaryRules(newRules);
          } else {
            api.saveSalaryRules(newRules).catch(console.error);
          }
        }}
        projects={projects}
      />

      {/* Modal Fleksibilitas Tarif Potongan, Tunjangan & Visibilitas Slip Gaji */}
      <PayrollRulesAndVisibilityModal
        isOpen={isPayrollRulesModalOpen}
        onClose={() => setIsPayrollRulesModalOpen(false)}
        salaryRules={salaryRules}
        onSaveSalaryRules={newRules => {
          if (onUpdateSalaryRules) {
            onUpdateSalaryRules(newRules);
          } else {
            api.saveSalaryRules(newRules).catch(console.error);
          }
        }}
      />

      {/* Floating Pointer-Following Callout Tooltip (Portal to document.body) */}
      {pointerTooltip && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed z-[999999] pointer-events-none select-none transition-transform duration-75 ease-out"
          style={{
            left: `${pointerTooltip.x}px`,
            top: `${pointerTooltip.y}px`,
            transform: `translate(${
              pointerTooltip.x > (typeof window !== 'undefined' ? window.innerWidth - 300 : 800)
                ? '-105%'
                : '14px'
            }, ${
              pointerTooltip.y > (typeof window !== 'undefined' ? window.innerHeight - 110 : 600)
                ? '-110%'
                : '16px'
            })`
          }}
        >
          <div className="w-64 sm:w-72 bg-slate-900/95 backdrop-blur-md text-white rounded-2xl p-3 shadow-2xl border border-slate-700/60 pointer-events-none z-[999999] animate-in fade-in zoom-in-95 duration-100">
            <div className="flex items-center justify-between mb-1">
              <span
                className="text-[11px] font-black tracking-wider uppercase font-mono-code"
                style={{ color: pointerTooltip.color || '#FF8533' }}
              >
                {pointerTooltip.title}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>
            {pointerTooltip.subtitle && (
              <p className="text-xs text-slate-300 leading-snug">
                {pointerTooltip.subtitle}
              </p>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
