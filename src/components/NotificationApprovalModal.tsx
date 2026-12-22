import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { resolveEffectiveLeaveQuota } from '../utils/tenure';
import {
  Bell,
  CheckCircle2,
  XCircle,
  Clock,
  Briefcase,
  Calendar,
  Filter,
  Plus,
  Search,
  Sparkles,
  Send,
  X,
  AlertCircle,
  AlertTriangle,
  CheckSquare,
  MessageSquare,
  Shield,
  Banknote,
  Check,
  ChevronRight,
  User,
  Info,
  Plane,
  Zap,
  Crown,
  Building2,
  MapPin,
  Sliders,
  CreditCard,
  Paperclip,
  Eye,
  LogIn,
  LogOut,
  Lock,
  Syringe,
  Wallet
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Employee, ApprovalItem, AttendanceRecord, LeaveType, SystemRole, getEffectiveSystemRole, Project, KasbonRecord, KasbonRepaymentType, KasbonInstallmentSchedule, AnnualWorkCalendarConfig } from '../types';
import { 
  isItemWithinUserAuthority, 
  isFinanceEmployee, 
  UserAuthorityContext,
  hasDocumentAttachment,
  getAttendanceCorrectionAvailability,
  resolveEffectiveCorrectionScope,
  getDefaultCorrectionPreset
} from '../utils/approvalAuthorityHelper';
import { 
  getNotificationPermission, 
  requestNotificationPermission 
} from '../utils/pwaNotificationService';
import { PwaNotificationSettingsPanel } from './PwaNotificationSettingsPanel';
import { DocumentAttachmentUpload, DocumentAttachmentData } from './DocumentAttachmentUpload';
import { DocumentViewerModal } from './DocumentViewerModal';
import { LeaveCalendarDatePicker } from './LeaveCalendarDatePicker';

interface NotificationApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  approvals: ApprovalItem[];
  attendances?: AttendanceRecord[];
  employees: Employee[];
  projects?: Project[];
  currentUser: Employee;
  onApprove: (id: string, reviewerNote?: string, options?: { waiveLateDeduction?: boolean; deductionWaived?: boolean }) => void;
  onReject: (id: string, reviewerNote?: string) => void;
  onRequestRevision: (id: string, reviewerNote?: string) => void;
  onSubmitNewLeaveRequest: (item: ApprovalItem) => void;
  onNavigateToTab?: (tabId: string, projectId?: string) => void;
  workCalendar?: AnnualWorkCalendarConfig | null;
}

export const NotificationApprovalModal: React.FC<NotificationApprovalModalProps> = ({
  isOpen,
  onClose,
  approvals,
  attendances = [],
  employees,
  projects = [],
  currentUser,
  onApprove,
  onReject,
  onRequestRevision,
  onSubmitNewLeaveRequest,
  onNavigateToTab,
  workCalendar
}) => {
  const currentRole: SystemRole = getEffectiveSystemRole(currentUser);
  const isHrManager = Boolean(
    currentRole === 'hr' || 
    currentUser.role === 'HR_Manager' || 
    (currentUser.position && /HR|HRD|Human Resources/i.test(currentUser.position)) || 
    (currentUser.department && /HR|HRD|Human Resources/i.test(currentUser.department))
  );

  const managedProjects = React.useMemo(() => {
    return (projects || []).filter(p => p.projectManagerId === currentUser.id);
  }, [projects, currentUser.id]);

  const adminProjects = React.useMemo(() => {
    return (projects || []).filter(p => p.projectAdminIds?.includes(currentUser.id));
  }, [projects, currentUser.id]);

  const isProjectManager = managedProjects.length > 0 || currentUser.role === 'Project_Manager';
  const isProjectAdmin = adminProjects.length > 0;

  const managedProjectIds = React.useMemo(() => {
    return new Set(managedProjects.map(p => p.id));
  }, [managedProjects]);

  const adminProjectIds = React.useMemo(() => {
    return new Set(adminProjects.map(p => p.id));
  }, [adminProjects]);

  const isStaff = currentRole === 'staff' && !isHrManager && !isProjectManager && !isProjectAdmin;
  const isApprover = (currentRole === 'superuser' || currentRole === 'admin' || currentRole === 'hr' || isHrManager || isProjectManager || isProjectAdmin) && !isStaff;

  const canUserApproveItem = React.useCallback((item: ApprovalItem): boolean => {
    if (item.employeeId === currentUser.id) return false;
    if (item.status === 'APPROVED' || item.status === 'REJECTED') return false;
    if (currentRole === 'superuser') return true;

    const applicantProj = (projects || []).find(p => 
      p.id === item.projectId || 
      p.code === item.projectCode ||
      p.id === employees.find(e => e.id === item.employeeId)?.assignedProjectId
    );
    const pmId = item.projectManagerId || applicantProj?.projectManagerId;
    const isApplicantThePm = Boolean(pmId && pmId === item.employeeId);
    const hasProjectPm = Boolean(pmId && !isApplicantThePm);

    const projectAdminIds = item.projectAdminIds || applicantProj?.projectAdminIds || [];
    const isUserProjectAdmin = projectAdminIds.includes(currentUser.id);
    const hasProjectAdmins = projectAdminIds.filter(id => id !== item.employeeId).length > 0;

    const isWaitingForPmOrAdmin = (hasProjectPm || hasProjectAdmins) && !item.pmApprovedBy && (item.targetApproverRole === 'PM' || item.stage === 'PM' || !item.stage);

    if (isWaitingForPmOrAdmin) {
      if (pmId === currentUser.id || applicantProj?.projectManagerId === currentUser.id || isUserProjectAdmin) {
        return true;
      }
      return false;
    }

    if (isHrManager || currentRole === 'hr' || currentRole === 'admin') {
      return true;
    }

    return false;
  }, [currentUser.id, currentRole, isHrManager, projects, employees]);

  // Modal active tab: 'reviews' | 'notifications' | 'new_request' | 'settings'
  const [activeTab, setActiveTab] = useState<'reviews' | 'notifications' | 'new_request' | 'settings'>('reviews');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [notificationPerm, setNotificationPerm] = useState<NotificationPermission | 'unsupported'>(() => getNotificationPermission());

  // Review confirmation / note state
  const [activeReviewAction, setActiveReviewAction] = useState<{
    item: ApprovalItem;
    action: 'APPROVE' | 'REJECT' | 'REVISE';
  } | null>(null);
  const [reviewerNote, setReviewerNote] = useState('');
  const [waiveLateDeduction, setWaiveLateDeduction] = useState<boolean>(true);

  // Perhitungan Hak & Saldo Cuti Karyawan
  const annualLeaveQuota = resolveEffectiveLeaveQuota(currentUser);
  const annualLeaveUsed = typeof currentUser.usedLeave === 'number' ? currentUser.usedLeave : 0;

  const pendingAnnualLeaveDays = React.useMemo(() => {
    return approvals
      .filter(a => a.employeeId === currentUser.id && a.type === 'LEAVE' && a.status === 'PENDING' && (a.leaveType === 'CUTI_TAHUNAN' || !a.leaveType))
      .reduce((sum, a) => sum + (a.daysCount || 0), 0);
  }, [approvals, currentUser.id]);

  const currentRemainingLeave = Math.max(0, annualLeaveQuota - annualLeaveUsed - pendingAnnualLeaveDays);

  // Date helper functions
  const calculateDaysDiff = (startDateStr: string, endDateStr: string): number => {
    if (!startDateStr || !endDateStr) return 1;
    const start = new Date(startDateStr + 'T00:00:00');
    const end = new Date(endDateStr + 'T00:00:00');
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 1;
    if (end < start) return 1;
    const diffTime = end.getTime() - start.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diffDays);
  };

  const addDaysToDate = (startDateStr: string, days: number): string => {
    if (!startDateStr) return '';
    const d = new Date(startDateStr + 'T00:00:00');
    if (isNaN(d.getTime())) return startDateStr;
    d.setDate(d.getDate() + Math.max(0, days - 1));
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const formatIndonesianDateDisplay = (dateStr: string): string => {
    if (!dateStr) return '-';
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const todayWib = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  // Submit Leave Request State
  const [newRequestType, setNewRequestType] = useState<'LEAVE' | 'PERMIT' | 'ATTENDANCE_CORRECTION' | 'KASBON'>('LEAVE');
  const [newLeaveType, setNewLeaveType] = useState<LeaveType>('CUTI_TAHUNAN');
  const [newStartDate, setNewStartDate] = useState(todayWib || '2026-10-10');
  const [newEndDate, setNewEndDate] = useState(todayWib || '2026-10-10');
  const [newDaysCount, setNewDaysCount] = useState(1);
  const [selectedLeaveDates, setSelectedLeaveDates] = useState<string[]>([todayWib || '2026-10-10']);
  const [newTitle, setNewTitle] = useState('Permohonan Cuti Tahunan');
  const [newDescription, setNewDescription] = useState('Keperluan keluarga di luar kota.');
  const [isEarlySubmission, setIsEarlySubmission] = useState(false);
  const [earlyReason, setEarlyReason] = useState('');
  const [agreeUnpaidDeduction, setAgreeUnpaidDeduction] = useState(false);
  const [offScheduleReason, setOffScheduleReason] = useState('');

  // State Khusus Kasbon Pribadi
  const [kasbonAmount, setKasbonAmount] = useState<number>(1500000);
  const [kasbonRepaymentType, setKasbonRepaymentType] = useState<KasbonRepaymentType>('CICILAN');
  const [kasbonInstallments, setKasbonInstallments] = useState<number>(3);
  const [kasbonBankName, setKasbonBankName] = useState<string>(currentUser?.bankAccount?.bankName || 'BCA');
  const [kasbonAccountNumber, setKasbonAccountNumber] = useState<string>(currentUser?.bankAccount?.accountNumber || '');
  const [kasbonAccountHolder, setKasbonAccountHolder] = useState<string>(currentUser?.bankAccount?.accountHolder || currentUser?.name || '');
  const [kasbonReason, setKasbonReason] = useState<string>('Kebutuhan operasional / mendesak');

  // Dokumen Bukti Lampiran & In-App Lightbox Viewer State
  const [newAttachment, setNewAttachment] = useState<DocumentAttachmentData | null>(null);
  const [viewingDocument, setViewingDocument] = useState<{
    url: string;
    name?: string;
    type?: string;
    title?: string;
    submittedBy?: string;
  } | null>(null);

  // Floating Pointer-Following Tooltip State untuk Action & Tab Buttons
  interface PointerTooltipState {
    title: string;
    subtitle?: string;
    color: string;
    x: number;
    y: number;
  }
  const [pointerTooltip, setPointerTooltip] = useState<PointerTooltipState | null>(null);

  const handlePointerEnter = (
    e: React.MouseEvent,
    data: { title: string; subtitle?: string; color: string }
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

  const SUBMISSION_ACTIONS = [
    {
      type: 'LEAVE' as const,
      icon: Calendar,
      bgClass: 'bg-[#FF6B00] hover:bg-[#E05E00]',
      color: '#FF6B00',
      title: 'Ajukan Cuti Kerja',
      subtitle: 'Cuti Tahunan & Roster Non-Lokal'
    },
    {
      type: 'PERMIT' as const,
      icon: Syringe,
      bgClass: 'bg-[#2563EB] hover:bg-[#1D4ED8]',
      color: '#2563EB',
      title: 'Ajukan Izin / Sakit',
      subtitle: 'Izin Resmi, Dispensasi & Cuti Sakit'
    },
    {
      type: 'ATTENDANCE_CORRECTION' as const,
      icon: Clock,
      bgClass: 'bg-[#0D9488] hover:bg-[#0F766E]',
      color: '#0D9488',
      title: 'Ajukan Koreksi Absen',
      subtitle: 'Kendala Jaringan / Lupa Clock In-Out'
    },
    {
      type: 'KASBON' as const,
      icon: Wallet,
      bgClass: 'bg-[#7C3AED] hover:bg-[#6D28D9]',
      color: '#7C3AED',
      title: 'Ajukan Kasbon Pribadi',
      subtitle: 'Pinjaman & Potongan Payroll Finance'
    }
  ];

  const openNewRequestTab = (type: 'LEAVE' | 'PERMIT' | 'ATTENDANCE_CORRECTION' | 'KASBON') => {
    setActiveTab('new_request');
    setActiveReviewAction(null);
    setNewRequestType(type);
    setTargetCheckInTime('');
    setTargetCheckOutTime('');
    if (type === 'KASBON') {
      const count = kasbonRepaymentType === 'TOTAL_BULANAN' ? 1 : kasbonInstallments;
      setNewTitle(`Pengajuan Kasbon Pribadi: Rp ${kasbonAmount.toLocaleString('id-ID')} (${kasbonRepaymentType === 'TOTAL_BULANAN' ? 'Lunas 1 Bln' : `Cicilan ${count}x`})`);
      setNewDescription('Pengajuan Kasbon Pribadi Karyawan');
    } else if (type === 'ATTENDANCE_CORRECTION') {
      setNewTitle(getCorrectionTitle(correctionScope, correctionDate, targetAttendanceStatus));
      setNewDescription('');
    } else if (type === 'LEAVE') {
      const defaultLeaveType: LeaveType = (newLeaveType === 'CUTI_ROSTER_NON_LOKAL' || currentUser.workLocationType === 'NON_LOKAL') ? 'CUTI_ROSTER_NON_LOKAL' : 'CUTI_TAHUNAN';
      setNewLeaveType(defaultLeaveType);
      setNewTitle(defaultLeaveType === 'CUTI_ROSTER_NON_LOKAL' ? 'Permohonan Cuti Roster' : 'Permohonan Cuti Tahunan');
      setNewDescription('Keperluan cuti kerja tahunan / roster.');
    } else {
      setNewLeaveType('IZIN_KEPERLUAN_PRIBADI');
      setNewTitle('Permohonan Izin Resmi');
      setNewDescription('Izin resmi / keperluan penting.');
    }
  };

  // State Khusus Koreksi Absensi Mandiri
  const [correctionDate, setCorrectionDate] = useState(todayWib || '2026-10-12');
  const [correctionScope, setCorrectionScope] = useState<'CHECK_IN' | 'CHECK_OUT' | 'BOTH'>('CHECK_IN');
  const [targetCheckInTime, setTargetCheckInTime] = useState('');
  const [targetCheckOutTime, setTargetCheckOutTime] = useState('');
  const [targetAttendanceStatus, setTargetAttendanceStatus] = useState<'ON_TIME' | 'LATE' | 'DINAS_LUAR'>('ON_TIME');
  const [correctionReasonPreset, setCorrectionReasonPreset] = useState('Lupa Check-In Saat Tiba di Lokasi Proyek');

  // Deteksi rekam presensi aktual pada tanggal yang dipilih
  const existingRecordForDate = React.useMemo(() => {
    if (!attendances || !correctionDate || !currentUser?.id) return null;
    return attendances.find(a => a.employeeId === currentUser.id && a.date === correctionDate) || null;
  }, [attendances, correctionDate, currentUser?.id]);

  const correctionAvailability = getAttendanceCorrectionAvailability(existingRecordForDate);
  const effectiveCorrectionScope = resolveEffectiveCorrectionScope(correctionAvailability, correctionScope);

  const effectiveCorrectionPreset = effectiveCorrectionScope !== correctionScope
    ? getDefaultCorrectionPreset(effectiveCorrectionScope)
    : correctionReasonPreset;

  const getCorrectionTitle = (
    scope: 'CHECK_IN' | 'CHECK_OUT' | 'BOTH',
    date: string,
    status: 'ON_TIME' | 'LATE' | 'DINAS_LUAR'
  ) => {
    const dateFormatted = formatIndonesianDateDisplay(date);
    const statusLabel = status === 'ON_TIME' ? 'Tepat Waktu' : status === 'LATE' ? 'Terlambat' : 'Dinas Luar';
    if (scope === 'CHECK_IN') {
      return `Koreksi Absen Masuk: ${dateFormatted} (${statusLabel})`;
    } else if (scope === 'CHECK_OUT') {
      return `Koreksi Absen Pulang: ${dateFormatted}`;
    } else {
      return `Koreksi Absen Masuk & Pulang: ${dateFormatted} (${statusLabel})`;
    }
  };

  const currentUserProject = React.useMemo(() => {
    return (projects || []).find(p => 
      p.id === currentUser.assignedProjectId || 
      p.code === currentUser.assignedProjectId ||
      (p.assignedEmployeeIds && p.assignedEmployeeIds.includes(currentUser.id))
    );
  }, [projects, currentUser]);

  const currentUserProjectManager = React.useMemo(() => {
    if (!currentUserProject?.projectManagerId) return null;
    return employees.find(e => e.id === currentUserProject.projectManagerId);
  }, [currentUserProject, employees]);

  // Handler Pemilihan Tanggal via Kalender Mini Interaktif
  const handleLeaveDatesChange = (dates: string[]) => {
    const sorted = [...dates].sort();
    setSelectedLeaveDates(sorted);
    if (sorted.length > 0) {
      setNewStartDate(sorted[0]);
      setNewEndDate(sorted[sorted.length - 1]);
      setNewDaysCount(sorted.length);
    } else {
      setNewDaysCount(0);
    }
  };

  // Bi-directional Date & Days Sync Handlers (Manual Input Fallback)
  const handleStartDateChange = (val: string) => {
    setNewStartDate(val);
    if (!newEndDate || newEndDate < val) {
      setNewEndDate(val);
      setNewDaysCount(1);
      setSelectedLeaveDates([val]);
    } else {
      const days = calculateDaysDiff(val, newEndDate);
      setNewDaysCount(days);
      const generated: string[] = [];
      const s = new Date(val + 'T00:00:00');
      for (let i = 0; i < days; i++) {
        const cur = new Date(s);
        cur.setDate(s.getDate() + i);
        generated.push(cur.toISOString().split('T')[0]);
      }
      setSelectedLeaveDates(generated);
    }
  };

  const handleEndDateChange = (val: string) => {
    if (val < newStartDate) {
      setNewStartDate(val);
      setNewEndDate(val);
      setNewDaysCount(1);
      setSelectedLeaveDates([val]);
    } else {
      setNewEndDate(val);
      const days = calculateDaysDiff(newStartDate, val);
      setNewDaysCount(days);
      const generated: string[] = [];
      const s = new Date(newStartDate + 'T00:00:00');
      for (let i = 0; i < days; i++) {
        const cur = new Date(s);
        cur.setDate(s.getDate() + i);
        generated.push(cur.toISOString().split('T')[0]);
      }
      setSelectedLeaveDates(generated);
    }
  };

  const handleDaysCountChange = (days: number) => {
    const clamped = Math.max(1, Math.min(60, days));
    setNewDaysCount(clamped);
    if (newStartDate) {
      const calculatedEnd = addDaysToDate(newStartDate, clamped);
      setNewEndDate(calculatedEnd);
      const generated: string[] = [];
      const s = new Date(newStartDate + 'T00:00:00');
      for (let i = 0; i < clamped; i++) {
        const cur = new Date(s);
        cur.setDate(s.getDate() + i);
        generated.push(cur.toISOString().split('T')[0]);
      }
      setSelectedLeaveDates(generated);
    }
  };

  // Validation States
  const selectedCalendarYear = newStartDate ? new Date(newStartDate + 'T00:00:00').getFullYear() : 2026;
  const isAnnualLeave = newRequestType === 'LEAVE' && newLeaveType === 'CUTI_TAHUNAN';
  const isAnnualZero = currentRemainingLeave <= 0;

  // Cuti Roster Non-Lokal Validation & Calculation
  const isRosterLeave = newRequestType === 'LEAVE' && newLeaveType === 'CUTI_ROSTER_NON_LOKAL';
  const rosterBaseQuota = currentUser.nonLokalLeaveConfig?.leaveQuotaPerPeriod || 9;
  const rosterAccumulatedDays = currentUser.nonLokalLeaveConfig?.accumulatedLeaveDays || 0;
  const rosterEffectiveQuota = rosterBaseQuota + rosterAccumulatedDays;
  const rosterUsed = currentUser.nonLokalLeaveConfig?.usedPeriodLeave || 0;
  const pendingRosterLeaveDays = React.useMemo(() => {
    return approvals
      .filter(a => a.employeeId === currentUser.id && a.type === 'LEAVE' && a.status === 'PENDING' && a.leaveType === 'CUTI_ROSTER_NON_LOKAL')
      .reduce((sum, a) => sum + (a.coveredByQuotaDays !== undefined ? a.coveredByQuotaDays : (a.daysCount || 0)), 0);
  }, [approvals, currentUser.id]);
  const rosterRemaining = Math.max(0, rosterEffectiveQuota - rosterUsed - pendingRosterLeaveDays);

  // Relevant remaining quota for currently selected leave type
  const relevantRemainingQuota = isRosterLeave ? rosterRemaining : isAnnualLeave ? currentRemainingLeave : Infinity;
  const isOverQuota = (isAnnualLeave || isRosterLeave) && newDaysCount > relevantRemainingQuota;
  const coveredByQuotaDays = Math.min(newDaysCount, relevantRemainingQuota);
  const unpaidLeaveDays = Math.max(0, newDaysCount - relevantRemainingQuota);
  const annualDeficit = unpaidLeaveDays;
  const projectedRemainingLeave = isAnnualLeave ? currentRemainingLeave - newDaysCount : isRosterLeave ? rosterRemaining - newDaysCount : 0;

  // Off-Schedule Detection for Roster Leave
  const rosterScheduledDate = currentUser.nonLokalLeaveConfig?.nextEligibleLeaveDate;
  const isOffSchedule = isRosterLeave && Boolean(rosterScheduledDate && newStartDate !== rosterScheduledDate);

  // Submit Disabled Guard
  const isSubmitDisabled = 
    newRequestType === 'KASBON'
      ? (!kasbonAmount || kasbonAmount <= 0 || !kasbonBankName.trim() || !kasbonAccountNumber.trim() || !kasbonAccountHolder.trim())
      : newRequestType === 'ATTENDANCE_CORRECTION'
      ? (
          !correctionDate ||
          !correctionAvailability.canSubmitScope(effectiveCorrectionScope) ||
          !newDescription.trim() ||
          (effectiveCorrectionScope !== 'CHECK_OUT' && !targetCheckInTime) ||
          (effectiveCorrectionScope !== 'CHECK_IN' && !targetCheckOutTime)
        )
      : (
          selectedLeaveDates.length === 0 ||
          !newStartDate ||
          !newEndDate ||
          !newDescription.trim() ||
          (isOverQuota && !agreeUnpaidDeduction) ||
          (isOffSchedule && !offScheduleReason.trim()) ||
          (isEarlySubmission && !earlyReason.trim())
        );

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      setTargetCheckInTime('');
      setTargetCheckOutTime('');
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  const isFinance = currentRole === 'finance' || currentUser.role === 'Finance' || isFinanceEmployee(currentUser as any);
  const authorityContext: UserAuthorityContext = React.useMemo(() => {
    return {
      currentUser,
      currentRole,
      isHrManager,
      isFinance,
      isProjectManager,
      managedProjectIds,
      adminProjectIds,
      employees,
      projects
    };
  }, [currentUser, currentRole, isHrManager, isFinance, isProjectManager, managedProjectIds, adminProjectIds, employees, projects]);

  const relevantApprovals = React.useMemo(() => {
    return (approvals || []).filter(item => isItemWithinUserAuthority(item, authorityContext));
  }, [approvals, authorityContext]);

  const pendingApprovals = relevantApprovals.filter(a => a.status === 'PENDING');
  const historyApprovals = relevantApprovals.filter(a => a.status !== 'PENDING');
  const pendingCount = pendingApprovals.length;

  if (!isOpen || typeof document === 'undefined') return null;

  // Handle Review Execution
  const executeReviewAction = () => {
    if (!activeReviewAction) return;
    const { item, action } = activeReviewAction;

    if (action === 'APPROVE') {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 }
      });
      const isLateItem = item.type === 'LATE_JUSTIFICATION' || (item.lateMinutes && item.lateMinutes > 0);
      onApprove(item.id, reviewerNote || 'Disetujui.', isLateItem ? { waiveLateDeduction, deductionWaived: waiveLateDeduction } : undefined);
    } else if (action === 'REJECT') {
      onReject(item.id, reviewerNote || 'Ditolak.');
    } else {
      onRequestRevision(item.id, reviewerNote || 'Mohon revisi data pendukung.');
    }

    setActiveReviewAction(null);
    setReviewerNote('');
  };

  // Handle New Request Submit
  const handleCreateRequest = (e: React.FormEvent) => {
    e.preventDefault();

    if (newRequestType === 'KASBON') {
      const now = new Date();
      const nowIso = now.toISOString();
      const installmentCount = kasbonRepaymentType === 'TOTAL_BULANAN' ? 1 : Math.max(1, kasbonInstallments);
      const monthlyAmount = Math.round(kasbonAmount / installmentCount);

      const monthNamesIndo = [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
      ];
      const startMonthIdx = now.getMonth();
      const startYear = now.getFullYear();

      const installmentSchedule: KasbonInstallmentSchedule[] = [];
      for (let i = 1; i <= installmentCount; i++) {
        const curM = (startMonthIdx + i - 1) % 12;
        const curY = startYear + Math.floor((startMonthIdx + i - 1) / 12);
        const periodLabel = `Periode ${monthNamesIndo[curM]} ${curY}`;
        const itemAmount = i === installmentCount 
          ? kasbonAmount - (monthlyAmount * (installmentCount - 1))
          : monthlyAmount;

        installmentSchedule.push({
          installmentNumber: i,
          period: periodLabel,
          amount: itemAmount,
          isDeducted: false
        });
      }

      const kasbonId = `KSB-${Date.now().toString().slice(-6)}`;
      const kasbonData: KasbonRecord = {
        id: kasbonId,
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeNik: currentUser.nik,
        department: currentUser.department,
        position: currentUser.position,
        projectId: currentUserProject?.id,
        projectCode: currentUserProject?.code,
        projectName: currentUserProject?.name,
        amount: kasbonAmount,
        reason: newDescription.trim() || kasbonReason,
        repaymentType: kasbonRepaymentType,
        totalInstallments: installmentCount,
        monthlyDeduction: monthlyAmount,
        startPeriod: installmentSchedule[0]?.period || `Periode ${monthNamesIndo[startMonthIdx]} ${startYear}`,
        disbursementBankName: kasbonBankName,
        disbursementAccountNumber: kasbonAccountNumber,
        disbursementAccountHolder: kasbonAccountHolder || currentUser.name,
        status: 'PENDING',
        submittedAt: nowIso,
        totalPaid: 0,
        remainingBalance: kasbonAmount,
        installments: installmentSchedule,
        notes: `Tujuan transfer: ${kasbonBankName} ${kasbonAccountNumber} a/n ${kasbonAccountHolder || currentUser.name}`
      };

      const newItem: ApprovalItem = {
        id: `APP-KASBON-${Date.now()}`,
        type: 'KASBON',
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeNik: currentUser.nik,
        department: currentUser.department,
        title: `Pengajuan Kasbon Pribadi: Rp ${kasbonAmount.toLocaleString('id-ID')} (${kasbonRepaymentType === 'TOTAL_BULANAN' ? 'Lunas 1 Bln' : `Cicilan ${installmentCount}x`})`,
        description: `[Pencairan: ${kasbonBankName} - ${kasbonAccountNumber} a.n. ${kasbonAccountHolder}] Keperluan: ${kasbonReason}`,
        startDate: todayWib,
        endDate: todayWib,
        daysCount: 1,
        targetApproverRole: 'FINANCE',
        stage: 'FINANCE',
        requiresHrApproval: false,
        status: 'PENDING',
        submittedAt: nowIso,
        proofAttachment: newAttachment?.dataUrl,
        attachmentName: newAttachment?.name,
        attachmentType: newAttachment?.type,
        attachmentSize: newAttachment?.size,
        hasAttachment: Boolean(newAttachment),
        kasbonData
      };

      onSubmitNewLeaveRequest(newItem);
      setNewAttachment(null);
      confetti({
        particleCount: 60,
        spread: 60,
        origin: { y: 0.7 }
      });
      setActiveTab('reviews');
      return;
    }

    if (newRequestType === 'ATTENDANCE_CORRECTION') {
      if (!correctionAvailability.canSubmitScope(effectiveCorrectionScope)) {
        alert(correctionAvailability.getLockReason(effectiveCorrectionScope) || 'Data absensi pada tanggal ini sudah tercatat dan tidak dapat diajukan koreksi mandiri.');
        return;
      }
      const targetProj = currentUserProject;
      const pmEmp = currentUserProjectManager;
      const approverRole: 'PM' | 'HR' = (targetProj && pmEmp) ? 'PM' : 'HR';

      const scopeLabel = effectiveCorrectionScope === 'CHECK_IN'
        ? 'Absen Masuk Saja'
        : effectiveCorrectionScope === 'CHECK_OUT'
        ? 'Absen Pulang Saja'
        : 'Absen Masuk & Pulang';

      const normalizeTimeSec = (t: string) => (t && /^\d{2}:\d{2}$/.test(t) ? `${t}:00` : t);
      const newItem: ApprovalItem = {
        id: `APP-CORR-${Date.now()}`,
        type: 'ATTENDANCE_CORRECTION',
        correctionScope: effectiveCorrectionScope,
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeNik: currentUser.nik,
        department: currentUser.department,
        title: getCorrectionTitle(effectiveCorrectionScope, correctionDate, targetAttendanceStatus),
        description: `[Opsi: ${scopeLabel}] [Alasan: ${effectiveCorrectionPreset}] ${newDescription}`,
        startDate: correctionDate,
        endDate: correctionDate,
        daysCount: 1,
        targetCheckInTime: effectiveCorrectionScope !== 'CHECK_OUT' ? normalizeTimeSec(targetCheckInTime) : undefined,
        targetCheckOutTime: effectiveCorrectionScope !== 'CHECK_IN' ? (normalizeTimeSec(targetCheckOutTime) || undefined) : undefined,
        targetStatus: targetAttendanceStatus,
        projectId: targetProj?.id,
        projectCode: targetProj?.code,
        projectName: targetProj?.name,
        projectManagerId: pmEmp?.id,
        projectManagerName: pmEmp?.name,
        targetApproverRole: approverRole,
        requiresHrApproval: approverRole === 'HR',
        status: 'PENDING',
        submittedAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
        proofAttachment: newAttachment?.dataUrl,
        attachmentName: newAttachment?.name,
        attachmentType: newAttachment?.type,
        attachmentSize: newAttachment?.size,
        hasAttachment: Boolean(newAttachment)
      };

      onSubmitNewLeaveRequest(newItem);
      setNewAttachment(null);
      confetti({
        particleCount: 60,
        spread: 60,
        origin: { y: 0.7 }
      });

      setActiveTab('reviews');
      setNewDescription('');
      setTargetCheckInTime('');
      setTargetCheckOutTime('');
      return;
    }

    if (isOverQuota && !agreeUnpaidDeduction) {
      alert(`Permohonan melebihi jatah sah (${relevantRemainingQuota} hari). Harap centang persetujuan Pemotongan Gaji untuk kelebihan ${unpaidLeaveDays} hari.`);
      return;
    }

    if (isOffSchedule && !offScheduleReason.trim()) {
      alert(`Permohonan di luar jadwal roster (${rosterScheduledDate}). Harap lengkapi alasan pengajuan.`);
      return;
    }

    const isSick = newLeaveType === 'CUTI_SAKIT' || (newRequestType === 'PERMIT' && newTitle.toLowerCase().includes('sakit'));
    const hasDoctorNote = Boolean(newAttachment);

    let finalTitle = newTitle;
    let finalCoveredDays = (isAnnualLeave || isRosterLeave) ? coveredByQuotaDays : newDaysCount;
    let finalUnpaidDays = (isAnnualLeave || isRosterLeave) ? unpaidLeaveDays : 0;
    let finalIsOverQuota = unpaidLeaveDays > 0;
    let finalLeaveDeductionWaived = false;

    if (isSick) {
      if (hasDoctorNote) {
        finalCoveredDays = 0; // Bebas potong cuti tahunan
        finalUnpaidDays = 0;
        finalIsOverQuota = false;
        finalLeaveDeductionWaived = true;
        if (!finalTitle.includes('Surat Dokter')) {
          finalTitle = `${newTitle} (Surat Dokter Terlampir - Bebas Potong Cuti)`;
        }
      } else {
        // Tanpa surat dokter: memotong jatah cuti tahunan
        const quotaRem = currentRemainingLeave;
        if (newDaysCount > quotaRem) {
          finalCoveredDays = quotaRem;
          finalUnpaidDays = newDaysCount - quotaRem;
          finalIsOverQuota = true;
          if (!finalTitle.includes('Potong Gaji')) {
            finalTitle = `${newTitle} (Tanpa Surat Dokter - ${finalUnpaidDays} Hr Potong Gaji)`;
          }
        } else {
          finalCoveredDays = newDaysCount;
          finalUnpaidDays = 0;
          finalIsOverQuota = false;
          if (!finalTitle.includes('Potong Cuti')) {
            finalTitle = `${newTitle} (Tanpa Surat Dokter - Potong Cuti)`;
          }
        }
      }
    } else if (isOverQuota && unpaidLeaveDays > 0) {
      finalTitle = `${newTitle} (${unpaidLeaveDays} Hr Potong Gaji)`;
    }

    const newItem: ApprovalItem = {
      id: `APP-${Date.now()}`,
      type: newRequestType,
      employeeId: currentUser.id,
      employeeName: currentUser.name,
      employeeNik: currentUser.nik,
      department: currentUser.department,
      title: finalTitle,
      description: newDescription,
      startDate: newStartDate,
      endDate: (newStartDate && newDaysCount) ? addDaysToDate(newStartDate, newDaysCount) : newEndDate,
      daysCount: newDaysCount,
      selectedDates: (newRequestType === 'LEAVE' || newRequestType === 'PERMIT') ? selectedLeaveDates : undefined,
      leaveType: (newRequestType === 'LEAVE' || isSick) ? newLeaveType : undefined,
      hasDoctorNote: isSick ? hasDoctorNote : undefined,
      leaveDeductionWaived: finalLeaveDeductionWaived,
      coveredByQuotaDays: finalCoveredDays,
      unpaidLeaveDays: finalUnpaidDays,
      isOverQuota: finalIsOverQuota,
      isOffSchedule,
      offScheduleReason: isOffSchedule ? offScheduleReason : undefined,
      requiresHrApproval: true,
      isEarlySubmission: isRosterLeave ? isEarlySubmission : undefined,
      earlyReason: isRosterLeave && isEarlySubmission ? earlyReason : undefined,
      status: 'PENDING',
      submittedAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
      proofAttachment: newAttachment?.dataUrl,
      attachmentName: newAttachment?.name,
      attachmentType: newAttachment?.type,
      attachmentSize: newAttachment?.size,
      hasAttachment: Boolean(newAttachment)
    };

    onSubmitNewLeaveRequest(newItem);
    setNewAttachment(null);
    confetti({
      particleCount: 60,
      spread: 60,
      origin: { y: 0.7 }
    });

    setActiveTab('reviews');
    // Reset form
    setNewTitle('Permohonan Cuti Tahunan');
    setNewDescription('');
  };

  // Notification Feed Generator based on system events
  const generateNotifications = () => {
    const list: Array<{
      id: string;
      title: string;
      desc: string;
      time: string;
      type: 'success' | 'warning' | 'info' | 'error';
      icon: any;
      unread: boolean;
      actionLabel?: string;
      onAction?: () => void;
    }> = [];

    // High-priority unresolved missed check-in warnings for currentUser
    const resolvedCorrectionDates = new Set<string>();
    (approvals || []).forEach(app => {
      const isMe = app.employeeId === currentUser.id || (currentUser.nik && app.employeeNik === currentUser.nik);
      if (!isMe || app.type !== 'ATTENDANCE_CORRECTION' || app.status !== 'APPROVED') return;
      if (app.startDate) resolvedCorrectionDates.add(app.startDate);
      if (Array.isArray(app.selectedDates)) {
        app.selectedDates.forEach(dt => { if (dt) resolvedCorrectionDates.add(dt); });
      }
    });

    const missedDates = new Set<string>();
    (attendances || []).forEach(a => {
      const isMe = a.employeeId === currentUser.id || (currentUser.nik && a.employeeNik === currentUser.nik);
      if (!isMe || !a.date) return;
      const isMissed = !a.checkInTime || a.note?.toLowerCase().includes('tanpa absen masuk') || a.status === 'ALPA';
      if (isMissed && !resolvedCorrectionDates.has(a.date)) {
        missedDates.add(a.date);
      }
    });

    Array.from(missedDates)
      .sort((a, b) => b.localeCompare(a))
      .forEach(missedDate => {
        list.push({
          id: `notif-missed-checkin-${missedDate}`,
          title: `Tidak Absen Masuk (${missedDate}) — Perlu Koreksi`,
          desc: `Sistem mencatat Anda belum memiliki data Check-In pada ${missedDate}. Segera ajukan Pengajuan Absen Mandiri / Koreksi Absen (Check-In) agar kehadiran tervalidasi.`,
          time: missedDate,
          type: 'warning',
          icon: AlertTriangle,
          unread: true,
          actionLabel: 'Ajukan Koreksi Absen',
          onAction: () => {
            onClose();
            onNavigateToTab?.('approvals', `new-correction:${missedDate}:CHECK_IN`);
          }
        });
      });

    // Notifications from approvals
    relevantApprovals.forEach(app => {
      if (app.status === 'APPROVED') {
        list.push({
          id: `notif-app-${app.id}`,
          title: `Pengajuan Disetujui: ${app.title}`,
          desc: `${app.employeeName}  Ditinjau oleh ${app.reviewedBy || 'Manajemen'} pada ${app.reviewedAt || 'hari ini'}. ${app.reviewNote ? `Catatan: "${app.reviewNote}"` : ''}`,
          time: app.reviewedAt || app.submittedAt,
          type: 'success',
          icon: CheckCircle2,
          unread: false
        });
      } else if (app.status === 'REJECTED') {
        list.push({
          id: `notif-rej-${app.id}`,
          title: `Pengajuan Ditolak: ${app.title}`,
          desc: `${app.employeeName}  Alasan: "${app.reviewNote || 'Ditolak oleh manajemen.'}"`,
          time: app.reviewedAt || app.submittedAt,
          type: 'error',
          icon: XCircle,
          unread: true
        });
      } else if (app.status === 'REVISION_REQUESTED') {
        list.push({
          id: `notif-rev-${app.id}`,
          title: `Perlu Revisi: ${app.title}`,
          desc: `Catatan Reviewer: "${app.reviewNote || 'Mohon melengkapi lampiran berkas.'}"`,
          time: app.reviewedAt || app.submittedAt,
          type: 'warning',
          icon: AlertTriangle,
          unread: true
        });
      } else if (app.status === 'PENDING' && isApprover) {
        list.push({
          id: `notif-pend-${app.id}`,
          title: `Tiket Baru Butuh Review: ${app.title}`,
          desc: `${app.employeeName} (${app.department}) mengajukan permohonan baru dan menunggu persetujuan Anda.`,
          time: app.submittedAt,
          type: 'info',
          icon: Clock,
          unread: true
        });
      }
    });

    // General Corporate Notifications
    list.push({
      id: 'notif-sys-policy',
      title: 'Sistem Kebijakan Absensi & Shift On-Site DMJ HRIS Enterprise',
      desc: 'Batas masuk shift normal pukul 08:00 WIB dengan toleransi keterlambatan 15 menit.',
      time: 'Kemarin, 16:30 WIB',
      type: 'info',
      icon: Shield,
      unread: false
    });

    return list;
  };

  const notificationFeed = generateNotifications();

  return createPortal(
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      {/* Modal Dialog Card */}
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200/80 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 my-auto"
        onClick={e => e.stopPropagation()}
      >
        
        {/* Modal Top Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-orange-50/40 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#FF6B00]/10 border border-[#FF6B00]/20 flex items-center justify-center text-[#FF6B00] shadow-xs">
              <Bell className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight font-mono-code">
                  Pusat Notifikasi & Approval
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase font-mono-code bg-orange-100 text-[#FF6B00]">
                  DMJ HRIS Enterprise
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {isApprover
                  ? 'Review pengajuan cuti, izin sakit, justifikasi telat & linimasa aktivitas tim'
                  : 'Status pengajuan pribadi, persetujuan cuti & notifikasi aktivitas kerja Anda'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer"
            title="Tutup (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* PWA System Notification Bar Quick Enable Banner */}
        {notificationPerm !== 'granted' && notificationPerm !== 'unsupported' && (
          <div className="mx-5 sm:mx-6 mt-3 p-3 rounded-2xl bg-gradient-to-r from-orange-50 via-amber-50 to-indigo-50 border border-orange-200/80 flex items-center justify-between gap-3 text-xs shrink-0 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#FF6B00] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold text-slate-900 leading-tight flex items-center gap-1.5">
                  <span>Aktifkan Notifikasi di Bar HP (Status Bar & Layar Kunci)</span>
                  <span className="px-1.5 py-0.2 rounded text-[9.5px] font-mono-code font-bold bg-orange-100 text-[#FF6B00] border border-orange-200">PWA</span>
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Dapatkan pengingat otomatis absen masuk/pulang, approval atasan, dan info kasbon langsung di notif tray HP Anda.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await requestNotificationPermission();
                setNotificationPerm(res);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-[#FF6B00] hover:bg-[#e05e00] text-white font-bold text-xs shrink-0 cursor-pointer shadow-xs active:scale-95 transition-all whitespace-nowrap"
            >
              Aktifkan
            </button>
          </div>
        )}

        {/* Modal Sub-Tabs Switcher */}
        <div className="px-5 sm:px-6 pt-3 pb-2 bg-slate-50/70 border-b border-slate-200/70 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setActiveTab('reviews'); setActiveReviewAction(null); }}
              onMouseEnter={(e) => handlePointerEnter(e, {
                title: isApprover ? 'Tiket Butuh Review' : 'Pengajuan Saya',
                subtitle: `${pendingCount} pengajuan menunggu tindakan otorisasi`,
                color: '#FF6B00'
              })}
              onMouseMove={handlePointerMove}
              onMouseLeave={handlePointerLeave}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'reviews'
                  ? 'bg-[#FF6B00] text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{isApprover ? 'Butuh Review' : 'Pengajuan Saya'}</span>
              {pendingCount > 0 && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeTab === 'reviews' ? 'bg-white text-[#FF6B00]' : 'bg-[#FF6B00] text-white'
                }`}>
                  {pendingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('notifications'); setActiveReviewAction(null); }}
              onMouseEnter={(e) => handlePointerEnter(e, {
                title: 'Aktivitas & Notifikasi',
                subtitle: 'Linimasa riwayat notifikasi & status pengajuan',
                color: '#3B82F6'
              })}
              onMouseMove={handlePointerMove}
              onMouseLeave={handlePointerLeave}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'notifications'
                  ? 'bg-[#FF6B00] text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Aktivitas & Notifikasi</span>
            </button>

            {/* Separator */}
            <div className="h-5 w-[1px] bg-slate-200 mx-1 shrink-0" />

            {/* 4 Icon-Only Submission Action Buttons dengan Floating Tooltip Mengikuti Pointer */}
            <div className="flex items-center gap-1.5 shrink-0">
              {SUBMISSION_ACTIONS.map(action => {
                const IconComp = action.icon;
                const isSelected = activeTab === 'new_request' && newRequestType === action.type;
                return (
                  <button
                    key={action.type}
                    type="button"
                    onClick={() => {
                      setPointerTooltip(null);
                      openNewRequestTab(action.type);
                    }}
                    onMouseEnter={(e) => handlePointerEnter(e, {
                      title: action.title,
                      subtitle: action.subtitle,
                      color: action.color
                    })}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerLeave}
                    className={`w-8 h-8 rounded-xl ${action.bgClass} text-white flex items-center justify-center shadow-xs hover:shadow-md transition-all duration-150 hover:scale-105 active:scale-95 cursor-pointer relative group shrink-0 ${
                      isSelected ? 'ring-2 ring-offset-1 ring-slate-900 scale-105' : ''
                    }`}
                    aria-label={action.title}
                  >
                    <IconComp className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:scale-110" />
                  </button>
                );
              })}
            </div>

            {/* Separator */}
            <div className="h-5 w-[1px] bg-slate-200 mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => { setActiveTab('settings'); setActiveReviewAction(null); }}
              onMouseEnter={(e) => handlePointerEnter(e, {
                title: 'Pengaturan Notifikasi PWA',
                subtitle: 'Status bar, pengingat absen & suara notif HP',
                color: '#0F172A'
              })}
              onMouseMove={handlePointerMove}
              onMouseLeave={handlePointerLeave}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span>Pengaturan Notif PWA</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono-code text-slate-500">
            <span>Role:</span>
            <span className="font-bold text-slate-800 uppercase">{currentRole}</span>
          </div>
        </div>

        {/* Modal Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          
          {/* TAB 1: BUTUH REVIEW (APPROVAL & STATUS TIKET) */}
          {activeTab === 'reviews' && (
            <div className="space-y-4">
              
              {/* Filter Pills for Review items */}
              <div className="flex items-center justify-between gap-2 flex-wrap pb-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['ALL', 'LEAVE', 'ATTENDANCE_CORRECTION', 'LATE_JUSTIFICATION', 'EARLY_CHECKOUT', 'OUT_OF_GEOFENCE', 'DINAS_LUAR'].map(ft => (
                    <button
                      key={ft}
                      onClick={() => setFilterType(ft)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                        filterType === ft
                          ? 'bg-slate-900 text-white font-bold'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {ft === 'ALL'
                        ? 'Semua Tipe'
                        : ft === 'LEAVE'
                        ? 'Cuti & Izin'
                        : ft === 'ATTENDANCE_CORRECTION'
                        ? 'Koreksi Absensi'
                        : ft === 'LATE_JUSTIFICATION'
                        ? 'Keterlambatan'
                        : ft === 'EARLY_CHECKOUT'
                        ? 'Pulang Awal'
                        : ft === 'OUT_OF_GEOFENCE'
                        ? 'Luar Geofence'
                        : 'Dinas Luar'}
                    </button>
                  ))}
                </div>

                <span className="text-[11px] text-slate-500 font-mono-code">
                  {pendingCount} Tiket Menunggu Tindakan
                </span>
              </div>

              {/* Action Form Confirmation Popup (Inline within modal) */}
              {activeReviewAction && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700" />
                      <span className="text-xs font-bold text-amber-900 font-mono-code uppercase">
                        Konfirmasi: {activeReviewAction.action === 'APPROVE' ? 'Setujui Permohonan' : activeReviewAction.action === 'REJECT' ? 'Tolak Permohonan' : 'Minta Revisi Berkas'}
                      </span>
                    </div>
                    <button
                      onClick={() => setActiveReviewAction(null)}
                      className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-700">
                    Pemohon: <strong>{activeReviewAction.item.employeeName}</strong> - <em>"{activeReviewAction.item.title}"</em>
                  </p>

                  {/* Kebijakan Denda Keterlambatan Khusus Persetujuan Keterlambatan */}
                  {activeReviewAction.action === 'APPROVE' && (activeReviewAction.item.type === 'LATE_JUSTIFICATION' || (activeReviewAction.item.lateMinutes && activeReviewAction.item.lateMinutes > 0)) && (
                    <div className="bg-white/90 border border-amber-200 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Kebijakan Denda ({activeReviewAction.item.lateMinutes || 0} Menit Terlambat)</span>
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800">
                          Wewenang HR
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setWaiveLateDeduction(true)}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                            waiveLateDeduction
                              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/30'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-900">
                            <span className={`w-3 h-3 rounded-full border flex items-center justify-center shrink-0 ${
                              waiveLateDeduction ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white'
                            }`}>
                              {waiveLateDeduction && <Check className="w-2 h-2 text-white" />}
                            </span>
                            <span>Tanpa Potongan</span>
                          </div>
                          <p className="text-[9.5px] text-emerald-700 mt-0.5 leading-snug">
                            Bebas denda (Rp 0). <b>Tetap dihitung terlambat</b> di presensi & performa.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setWaiveLateDeduction(false)}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                            !waiveLateDeduction
                              ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/30'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-bold text-xs text-amber-950">
                            <span className={`w-3 h-3 rounded-full border flex items-center justify-center shrink-0 ${
                              !waiveLateDeduction ? 'border-amber-600 bg-amber-600' : 'border-slate-300 bg-white'
                            }`}>
                              {!waiveLateDeduction && <Check className="w-2 h-2 text-white" />}
                            </span>
                            <span>Dengan Potongan</span>
                          </div>
                          <p className="text-[9.5px] text-amber-800 mt-0.5 leading-snug">
                            Alasan diterima, denda keterlambatan <b>tetap dipotong</b> di payroll.
                          </p>
                        </button>
                      </div>
                    </div>
                  )}

                  {hasDocumentAttachment(activeReviewAction.item) && (
                    <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Paperclip className="w-4 h-4 text-indigo-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[11px] font-bold text-indigo-900 block truncate">
                            {activeReviewAction.item.attachmentName || 'Dokumen Bukti Lampiran'}
                          </span>
                          <span className="text-[10px] text-indigo-700">Lampiran tersedia untuk verifikasi keputusan</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewingDocument({
                          url: (activeReviewAction.item.proofAttachment || (activeReviewAction.item as any).attachmentUrl)!,
                          name: activeReviewAction.item.attachmentName || 'Dokumen Bukti',
                          type: activeReviewAction.item.attachmentType,
                          title: activeReviewAction.item.title,
                          submittedBy: activeReviewAction.item.employeeName
                        })}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 shadow-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Pratinjau</span>
                      </button>
                    </div>
                  )}

                  {/* Kebijakan Cuti Sakit: Surat Dokter vs Tanpa Surat Dokter */}
                  {activeReviewAction.action === 'APPROVE' && (activeReviewAction.item.leaveType === 'CUTI_SAKIT' || activeReviewAction.item.title.toLowerCase().includes('sakit')) && (
                    activeReviewAction.item.proofAttachment || activeReviewAction.item.hasAttachment || activeReviewAction.item.hasDoctorNote ? (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span className="font-bold text-[11px] text-emerald-900 truncate">Surat Dokter Sah: Bebas Potong Cuti Tahunan</span>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 shrink-0 font-mono-code">
                          0 Hari Potong
                        </span>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center justify-between gap-2 shadow-2xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span className="font-bold text-[11px] text-amber-900 truncate">Tanpa Surat Dokter: Memotong Kuota Cuti</span>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 shrink-0 font-mono-code">
                          Potong {activeReviewAction.item.daysCount || 1} Hari
                        </span>
                      </div>
                    )
                  )}

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Catatan Reviewer / Alasan (Opsional):
                    </label>
                    <input
                      type="text"
                      value={reviewerNote}
                      onChange={e => setReviewerNote(e.target.value)}
                      placeholder={
                        activeReviewAction.action === 'APPROVE'
                          ? 'Contoh: Disetujui, absensi disahkan.'
                          : activeReviewAction.action === 'REJECT'
                          ? 'Contoh: Kuota cuti tidak mencukupi / jadwal proyek mendesak.'
                          : 'Contoh: Mohon lampirkan surat dokter / bukti dinas.'
                      }
                      className="w-full text-xs px-3 py-2 rounded-xl bg-white border border-slate-300 focus:outline-none focus:border-[#FF6B00]"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveReviewAction(null)}
                      className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={executeReviewAction}
                      className={`px-4 py-1.5 rounded-xl text-xs font-bold text-white shadow-xs cursor-pointer ${
                        activeReviewAction.action === 'APPROVE'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : activeReviewAction.action === 'REJECT'
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-amber-600 hover:bg-amber-700'
                      }`}
                    >
                      Eksekusi Keputusan
                    </button>
                  </div>
                </div>
              )}

              {/* Pending Approvals List */}
              {pendingApprovals.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-2.5">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 font-mono-code">
                    Semua Pengajuan Telah Selesai!
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    {isApprover
                      ? 'Tidak ada tiket persetujuan yang menunggu tindakan Anda saat ini.'
                      : 'Semua pengajuan cuti dan permohonan Anda telah diproses oleh manajemen.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingApprovals
                    .filter(item => filterType === 'ALL' || item.type === filterType)
                    .map(item => (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl bg-white border border-slate-200 hover:border-orange-300 transition-all shadow-xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 font-bold text-xs shrink-0">
                              {(item.employeeName || 'K').charAt(0)}
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 font-mono-code">
                                  {item.employeeName || 'Karyawan'}
                                </span>
                                {item.employeeLoginId ? (
                                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-1.5 py-0.2 rounded font-mono-code">
                                    {item.employeeLoginId}
                                  </span>
                                ) : item.employeeNik && item.employeeNik.trim() && item.employeeNik !== '-' ? (
                                  <span className="text-[10px] text-slate-400 font-mono-code">
                                    {item.employeeNik}
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[11px] text-slate-500">{item.department || '-'}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono-code font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                              {item.type === 'ATTENDANCE_CORRECTION'
                                ? 'Koreksi Absensi'
                                : item.type === 'LEAVE'
                                ? 'Cuti / Izin'
                                : item.type === 'LATE_JUSTIFICATION'
                                ? 'Keterlambatan'
                                : item.type === 'EARLY_CHECKOUT'
                                ? 'Pulang Awal'
                                : item.type === 'OUT_OF_GEOFENCE'
                                ? 'Luar Geofence'
                                : 'Dinas Luar'}
                            </span>
                            {item.leaveType === 'CUTI_ROSTER_NON_LOKAL' && (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono-code font-bold uppercase bg-purple-100 text-purple-800 border border-purple-200">
                                ✈️ ROSTER NON-LOKAL
                              </span>
                            )}
                            {(item.isOverQuota || (item.unpaidLeaveDays && item.unpaidLeaveDays > 0)) && (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono-code font-bold uppercase bg-rose-100 text-rose-800 border border-rose-300">
                                ⚠️ POTONG GAJI ({item.unpaidLeaveDays} HARI)
                              </span>
                            )}
                            {item.isOffSchedule && (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono-code font-bold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                📅 DI LUAR JADWAL
                              </span>
                            )}
                            {item.isEarlyReturnClosed && (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono-code font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300">
                                ⚠️ SELESAI AWAL (SISA {item.forfeitedDays || 0}H HANGUS)
                              </span>
                            )}
                            {(item.type === 'ATTENDANCE_CORRECTION' || item.type === 'OUT_OF_GEOFENCE' || item.type === 'EARLY_CHECKOUT') && item.targetApproverRole === 'PM' && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono-code font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                PM APPROVAL
                              </span>
                            )}
                            {(item.requiresHrApproval || item.targetApproverRole === 'HR') && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono-code font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                HR APPROVAL
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <h4 className="text-xs font-bold text-slate-900">{item.title}</h4>
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed bg-slate-50 p-2 rounded-xl border border-slate-100">
                            {item.description}
                          </p>

                          {/* Sakit: Status Surat Dokter & Potongan Cuti */}
                          {(item.leaveType === 'CUTI_SAKIT' || (item.title && item.title.toLowerCase().includes('sakit'))) && (
                            <div className="mt-1.5">
                              {item.proofAttachment || item.hasAttachment || item.hasDoctorNote ? (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-300 font-mono-code">
                                  🩺 Surat Dokter Sah (Bebas Potong Cuti Tahunan)
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-300 font-mono-code">
                                  ⚠️ Tanpa Surat Dokter (Memotong Jatah Cuti)
                                </span>
                              )}
                            </div>
                          )}
                          {item.offScheduleReason && (
                            <div className="mt-1.5 p-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                              <b>Alasan di Luar Jadwal:</b> {item.offScheduleReason}
                            </div>
                          )}
                          {item.isEarlyReturnClosed && (
                            <div className="mt-1.5 p-2 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900 space-y-0.5">
                              <b>⚠️ Ditutup Otomatis Lebih Awal:</b> Karyawan kembali aktif presensi pada {item.earlyReturnDate}. Durasi cuti disesuaikan menjadi {item.actualUsedDays} hari. Sisa <b>{item.forfeitedDays || 0} hari cuti HANGUS</b> dan tidak diakumulasikan ke periode cuti berikutnya sesuai kebijakan Cuti Roster Non-Lokal.
                            </div>
                          )}

                          {/* Dokumen Bukti Lampiran (Bisa Dilihat oleh PM maupun HR) */}
                          {hasDocumentAttachment(item) && (
                            <div className="mt-1.5 flex items-center justify-between gap-2 p-2 rounded-xl bg-indigo-50/80 border border-indigo-200 text-xs">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Paperclip className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                <span className="text-[11px] font-bold text-indigo-900 truncate">
                                  {item.attachmentName || 'Dokumen Bukti Lampiran'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setViewingDocument({
                                  url: (item.proofAttachment || (item as any).attachmentUrl)!,
                                  name: item.attachmentName || 'Dokumen Bukti',
                                  type: item.attachmentType,
                                  title: item.title,
                                  submittedBy: item.employeeName
                                })}
                                className="px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0 shadow-xs active:scale-95 transition-all"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Lihat Dokumen</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Detail Khusus Koreksi Absensi */}
                        {item.type === 'ATTENDANCE_CORRECTION' && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-xl bg-orange-50/70 border border-orange-200 text-xs">
                            <div>
                              <span className="text-[10px] text-slate-500 block uppercase font-mono-code font-bold">
                                {item.correctionScope === 'CHECK_OUT' ? 'Jam Masuk (Aktual)' : 'Jam Masuk Target'}
                              </span>
                              <span className="font-mono-code font-bold text-slate-900">
                                {item.correctionScope === 'CHECK_OUT' ? '(Tetap Aktual)' : (item.targetCheckInTime || '-')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-500 block uppercase font-mono-code font-bold">
                                {item.correctionScope === 'CHECK_IN' ? 'Jam Pulang (Aktual)' : 'Jam Pulang Target'}
                              </span>
                              <span className="font-mono-code font-bold text-slate-900">
                                {item.correctionScope === 'CHECK_IN' ? '(Tetap Aktual)' : (item.targetCheckOutTime || '-')}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-500 block uppercase font-mono-code font-bold">Target Status</span>
                              <span className="font-mono-code font-bold text-orange-700">{item.targetStatus || 'ON_TIME'}</span>
                            </div>
                            <div className="col-span-2 sm:col-span-3 pt-1 border-t border-orange-200/60 flex items-center justify-between text-[11px] flex-wrap gap-1">
                              <span className="text-slate-600">
                                Rute Persetujuan: <b>{item.targetApproverRole === 'PM' ? `Project Manager (${item.projectManagerName || 'PM Proyek'})` : 'HR Manager Saja (Tanpa Proyek)'}</b>
                              </span>
                              {item.projectName && (
                                <span className="text-slate-500 font-mono-code">Proyek: {item.projectName}</span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono-code pt-1 border-t border-slate-100 flex-wrap gap-1">
                          <span>Periode: <strong>{item.startDate} {item.endDate ? `s/d ${item.endDate}` : ''}</strong></span>
                          {item.coveredByQuotaDays !== undefined && (
                            <span className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                              Kuota: <b>{item.coveredByQuotaDays} Hr</b>
                              {item.unpaidLeaveDays ? <b className="text-rose-600"> • Potong: {item.unpaidLeaveDays} Hr</b> : null}
                            </span>
                          )}
                          <span>Diajukan: {item.submittedAt}</span>
                        </div>

                        {/* Approver Action Buttons */}
                        {isApprover && canUserApproveItem(item) ? (
                          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveReviewAction({ item, action: 'REJECT' });
                                setReviewerNote('');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200 transition-all flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Tolak</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setActiveReviewAction({ item, action: 'APPROVE' });
                                setReviewerNote('');
                              }}
                              className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{item.targetApproverRole === 'PM' || (!item.pmApprovedBy && (item.projectManagerId || (item.projectAdminIds && item.projectAdminIds.length > 0))) ? 'Setujui (Rekomendasi PM / Admin Proyek)' : 'Setujui Akhir (HR)'}</span>
                            </button>
                          </div>
                        ) : isApprover && !canUserApproveItem(item) ? (
                          <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100">
                            <span className="text-amber-700 font-semibold flex items-center gap-1">
                              <Shield className="w-3.5 h-3.5" />
                              {item.pmApprovedBy
                                ? `Disetujui PM (${item.pmApprovedBy}) • Menunggu Otorisasi Akhir HR Manager`
                                : item.targetApproverRole === 'PM' || item.projectManagerId || (item.projectAdminIds && item.projectAdminIds.length > 0)
                                ? `Menunggu Rekomendasi PM Terkait: ${item.projectManagerName || 'Project Manager'} / Admin Proyek (Tahap 1)`
                                : 'Menunggu Persetujuan Eksklusif HR Manager'}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ))}
                </div>
              )}

              {/* History / Processed Approvals */}
              {historyApprovals.length > 0 && (
                <div className="pt-3 border-t border-slate-200/70">
                  <h4 className="text-xs font-bold text-slate-700 font-mono-code uppercase mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Riwayat Tiket yang Telah Diproses ({historyApprovals.length})</span>
                  </h4>
                  <div className="space-y-2">
                    {historyApprovals.slice(0, 5).map(h => (
                      <div key={h.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-slate-800">{h.title || 'Pengajuan'} - <span className="text-slate-500 font-normal">{h.employeeName || 'Karyawan'}</span></p>
                          <p className="text-[11px] text-slate-400 font-mono-code">{h.reviewedAt || h.submittedAt} {h.reviewedBy ? ` Oleh ${h.reviewedBy}` : ''}</p>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono-code uppercase shrink-0 ${
                          h.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : h.status === 'REJECTED' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {h.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          )}

          {/* TAB 2: AKTIVITAS & NOTIFIKASI REALTIME */}
          {activeTab === 'notifications' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-bold text-slate-700 font-mono-code uppercase">
                  Linimasa Aktivitas & Info Kerja
                </span>
                <span className="text-[11px] text-slate-500 font-mono-code">
                  {notificationFeed.length} Pembaruan
                </span>
              </div>

              <div className="space-y-2.5">
                {notificationFeed.map(nt => {
                  const Icon = nt.icon;
                  return (
                    <div
                      key={nt.id}
                      className={`p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                        nt.unread
                          ? 'bg-orange-50/40 border-orange-200 shadow-2xs'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className={`p-2 rounded-xl shrink-0 ${
                        nt.type === 'success'
                          ? 'bg-emerald-100 text-emerald-700'
                          : nt.type === 'error'
                          ? 'bg-rose-100 text-rose-700'
                          : nt.type === 'warning'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}>
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-900 leading-snug">
                            {nt.title}
                          </h4>
                          <span className="text-[10px] text-slate-400 font-mono-code whitespace-nowrap shrink-0">
                            {nt.time}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                          {nt.desc}
                        </p>
                        {nt.actionLabel && nt.onAction && (
                          <button
                            type="button"
                            onClick={nt.onAction}
                            className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6B00] hover:bg-orange-600 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                          >
                            {nt.actionLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: FORM AJUKAN CUTI / IZIN CEPAT */}
          {activeTab === 'new_request' && (
            <form onSubmit={handleCreateRequest} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Pengajuan yang dibuat akan langsung masuk ke antrean persetujuan HRD dan Direksi DMJ HRIS Enterprise.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {newRequestType === 'LEAVE' && (
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Kategori Cuti</label>
                    <select
                      value={newLeaveType}
                      onChange={e => {
                        const val = e.target.value as LeaveType;
                        setNewLeaveType(val);
                        if (val === 'CUTI_ROSTER_NON_LOKAL') {
                          setNewTitle('Permohonan Cuti Roster (Non-Lokal)');
                          const defDays = rosterRemaining > 0 ? rosterRemaining : (currentUser.nonLokalLeaveConfig?.leaveQuotaPerPeriod || 9);
                          setNewDaysCount(defDays);
                          if (newStartDate) {
                            setNewEndDate(addDaysToDate(newStartDate, defDays));
                          }
                        } else if (val === 'CUTI_TAHUNAN') {
                          setNewTitle('Permohonan Cuti Tahunan');
                        }
                      }}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-semibold text-xs"
                    >
                      <option value="CUTI_TAHUNAN">Cuti Tahunan (Potong Jatah)</option>
                      <option value="CUTI_ROSTER_NON_LOKAL">✈️ Cuti Roster Non-Lokal (Jatah Tiap 3 Bulan)</option>
                      <option value="CUTI_BESAR">Cuti Besar</option>
                      <option value="CUTI_MELAHIRKAN">Cuti Melahirkan</option>
                    </select>
                  </div>
                )}

                {newRequestType === 'PERMIT' && (
                  <div>
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Jenis Izin / Sakit</label>
                    <select
                      value={newLeaveType}
                      onChange={e => {
                        const val = e.target.value as LeaveType;
                        setNewLeaveType(val);
                        if (val === 'CUTI_SAKIT') {
                          setNewTitle('Surat Keterangan Sakit (SKS)');
                        } else if (val === 'IZIN_DUKA') {
                          setNewTitle('Izin Duka Cita');
                        } else {
                          setNewTitle('Permohonan Izin Tidak Masuk');
                        }
                      }}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-semibold text-xs"
                    >
                      <option value="CUTI_SAKIT">Sakit (Dengan Surat Dokter / SKS)</option>
                      <option value="IZIN_KEPERLUAN_PRIBADI">Izin Keperluan Pribadi</option>
                      <option value="IZIN_DUKA">Izin Duka Cita</option>
                    </select>
                  </div>
                )}

                {/* Rute Approver Sistem */}
                <div className={newRequestType === 'ATTENDANCE_CORRECTION' || newRequestType === 'KASBON' ? 'sm:col-span-2' : ''}>
                  <label className="text-[10px] font-bold text-slate-600 uppercase">Rute Approver Sistem</label>
                  <div className="w-full mt-1 rounded-xl px-3 py-2 text-xs font-mono-code bg-slate-50 border border-slate-200 text-slate-800 font-bold flex items-center gap-1.5 truncate">
                    {newRequestType === 'KASBON' ? (
                      <>
                        <CreditCard className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                        <span className="truncate">Divisi Finance (Otorisasi Kasbon)</span>
                      </>
                    ) : currentUserProject && currentUserProjectManager ? (
                      <>
                        <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">PM: {currentUserProjectManager.name} ({currentUserProject.code})</span>
                      </>
                    ) : (
                      <>
                        <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span className="truncate">HR Manager Saja (Tanpa Proyek)</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* BANNER KHUSUS KASBON PRIBADI */}
              {newRequestType === 'KASBON' && (
                <div className="p-4 rounded-2xl bg-purple-50/90 border border-purple-200 text-slate-800 space-y-3.5 animate-in fade-in">
                  <div className="flex items-center justify-between border-b border-purple-200/80 pb-2">
                    <span className="font-bold flex items-center gap-1.5 text-xs text-purple-950 font-mono-code">
                      <CreditCard className="w-4 h-4 text-purple-600" />
                      Pengajuan Kasbon Pribadi & Potongan Payroll
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase font-mono-code bg-purple-100 text-purple-800 border border-purple-300">
                      OTORISASI FINANCE
                    </span>
                  </div>

                  {/* Nominal Input & Quick Presets */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-slate-700 uppercase">
                        Nominal Kasbon yang Diajukan (Rp)
                      </label>
                      <span className="text-xs font-mono-code font-bold text-emerald-700">
                        Rp {kasbonAmount.toLocaleString('id-ID')}
                      </span>
                    </div>
                    <input
                      type="number"
                      step="50000"
                      min="100000"
                      max="50000000"
                      value={kasbonAmount}
                      onChange={e => {
                        const val = Math.max(0, Number(e.target.value));
                        setKasbonAmount(val);
                        setNewTitle(`Pengajuan Kasbon Pribadi: Rp ${val.toLocaleString('id-ID')}`);
                      }}
                      className="w-full glass-input rounded-xl px-3 py-2 text-sm text-slate-900 font-mono-code font-bold bg-white"
                      placeholder="Masukkan nominal, misal: 1500000"
                      required
                    />
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                      <span className="text-[10px] text-slate-500 font-medium">Preset Cepat:</span>
                      {[500000, 1000000, 2000000, 3000000, 5000000].map(amt => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            setKasbonAmount(amt);
                            setNewTitle(`Pengajuan Kasbon Pribadi: Rp ${amt.toLocaleString('id-ID')}`);
                          }}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-mono-code font-semibold border cursor-pointer transition-all ${
                            kasbonAmount === amt
                              ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Rp {(amt / 1000).toLocaleString('id-ID')}rb
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Skema Pemotongan Gaji */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-slate-700 uppercase block">
                      Metode Pemotongan Payroll
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setKasbonRepaymentType('TOTAL_BULANAN')}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                          kasbonRepaymentType === 'TOTAL_BULANAN'
                            ? 'bg-white border-emerald-500 shadow-xs ring-2 ring-emerald-400/20'
                            : 'bg-white/60 border-slate-200 hover:bg-white text-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-xs font-bold text-slate-900">Lunas Sekaligus</span>
                          {kasbonRepaymentType === 'TOTAL_BULANAN' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500">
                          100% dipotong dari gaji bulan berikutnya.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setKasbonRepaymentType('CICILAN')}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                          kasbonRepaymentType === 'CICILAN'
                            ? 'bg-white border-emerald-500 shadow-xs ring-2 ring-emerald-400/20'
                            : 'bg-white/60 border-slate-200 hover:bg-white text-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-xs font-bold text-slate-900">Cicilan Bertahap</span>
                          {kasbonRepaymentType === 'CICILAN' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                        </div>
                        <p className="text-[10px] text-slate-500">
                          Cicil 2 s/d 12 bulan pro-rata per payroll.
                        </p>
                      </button>
                    </div>

                    {kasbonRepaymentType === 'CICILAN' && (
                      <div className="pt-1">
                        <label className="text-[10px] font-bold text-slate-700 uppercase block mb-1">
                          Pilihan Tenor Cicilan
                        </label>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[2, 3, 4, 6, 10, 12].map(tenor => (
                            <button
                              key={tenor}
                              type="button"
                              onClick={() => setKasbonInstallments(tenor)}
                              className={`px-3 py-1 rounded-xl text-xs font-mono-code font-bold border cursor-pointer transition-all ${
                                kasbonInstallments === tenor
                                  ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {tenor}x Bulan
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Real-time Payroll Deduction Simulation Box */}
                  <div className="p-3 rounded-xl bg-white border border-purple-100 shadow-2xs text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Skema Pelunasan:</span>
                      <span className="font-bold text-slate-900">
                        {kasbonRepaymentType === 'TOTAL_BULANAN' ? '1x Potongan Penuh (1 Bulan)' : `Cicilan ${kasbonInstallments}x Bulan`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Estimasi Potongan per Bulan:</span>
                      <span className="font-mono-code font-bold text-emerald-700 text-sm">
                        Rp {Math.round(kasbonAmount / (kasbonRepaymentType === 'TOTAL_BULANAN' ? 1 : kasbonInstallments)).toLocaleString('id-ID')} / bulan
                      </span>
                    </div>
                    <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Otomatisasi Sistem:</span>
                      <span className="text-emerald-800 font-semibold">Tercatat di Slip Gaji & Payroll Calculator</span>
                    </div>
                  </div>

                  {/* Rekening Tujuan Pencairan */}
                  <div className="p-3 rounded-xl bg-white border border-purple-100 space-y-2">
                    <span className="font-bold text-[11px] text-slate-900 block">
                      Rekening Bank Tujuan Pencairan (Transfer Finance)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">Nama Bank</label>
                        <input
                          type="text"
                          value={kasbonBankName}
                          onChange={e => setKasbonBankName(e.target.value)}
                          placeholder="BCA / Mandiri / BRI"
                          className="w-full glass-input rounded-lg px-2.5 py-1.5 text-xs text-slate-800 bg-white"
                          required={newRequestType === 'KASBON'}
                        />
                      </div>
                      <div>
                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">Nomor Rekening</label>
                        <input
                          type="text"
                          value={kasbonAccountNumber}
                          onChange={e => setKasbonAccountNumber(e.target.value)}
                          placeholder="Contoh: 1234567890"
                          className="w-full glass-input rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-mono-code bg-white"
                          required={newRequestType === 'KASBON'}
                        />
                      </div>
                      <div>
                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">Atas Nama Pemilik</label>
                        <input
                          type="text"
                          value={kasbonAccountHolder}
                          onChange={e => setKasbonAccountHolder(e.target.value)}
                          placeholder="Nama pemilik rekening"
                          className="w-full glass-input rounded-lg px-2.5 py-1.5 text-xs text-slate-800 bg-white"
                          required={newRequestType === 'KASBON'}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* BANNER KHUSUS KOREKSI ABSENSI MANDIRI */}
              {newRequestType === 'ATTENDANCE_CORRECTION' && (
                <div className="p-4 rounded-2xl bg-orange-50/90 border border-orange-200 text-slate-800 space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between border-b border-orange-200/80 pb-2">
                    <span className="font-bold flex items-center gap-1.5 text-xs text-orange-950 font-mono-code">
                      <Clock className="w-4 h-4 text-[#FF6B00]" />
                      Pengajuan Koreksi Absensi Mandiri
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase font-mono-code bg-orange-100 text-[#FF6B00] border border-orange-300">
                      PRESENSI
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-white/90 border border-orange-100 text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-slate-700">
                      <span className="font-medium">Status Penugasan Karyawan:</span>
                      <span className="font-mono-code font-bold text-slate-900">
                        {currentUserProject ? `${currentUserProject.name} (${currentUserProject.code})` : 'Kantor Pusat / Staf Non-Proyek'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-slate-700">
                      <span className="font-medium">Otoritas Persetujuan Sah:</span>
                      <span className="font-mono-code font-bold text-orange-700">
                        {currentUserProjectManager 
                          ? `Project Manager: ${currentUserProjectManager.name}` 
                          : 'HR Manager Saja (Karyawan Tanpa Proyek)'}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-600">
                    Gunakan fitur ini jika lupa tapping/selfie, gangguan sinyal di site proyek, atau tugas mendadak di luar area geofence.
                  </p>
                </div>
              )}

              {/* INDIKATOR SALDO CUTI DINAMIS (MENGARAHKAN LANGSUNG KE TANGGAL & KUOTA) */}
              {newRequestType === 'LEAVE' && newLeaveType === 'CUTI_TAHUNAN' && (
                <div className={`p-4 rounded-2xl border transition-all ${
                  isAnnualZero
                    ? 'bg-rose-50/90 border-rose-300 text-rose-950'
                    : isOverQuota
                    ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                }`}>
                  <div className="flex items-center justify-between pb-2.5 border-b border-black/5">
                    <span className="font-bold flex items-center gap-1.5 text-xs font-mono-code">
                      <Calendar className={`w-4 h-4 ${isAnnualZero ? 'text-rose-600' : isOverQuota ? 'text-amber-600' : 'text-emerald-600'}`} />
                      Indikator Saldo Cuti Tahunan ({selectedCalendarYear})
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider font-mono-code ${
                      isAnnualZero
                        ? 'bg-rose-200/80 text-rose-800 border border-rose-300'
                        : isOverQuota
                        ? 'bg-amber-200/80 text-amber-800 border border-amber-300'
                        : 'bg-emerald-200/80 text-emerald-800 border border-emerald-300'
                    }`}>
                      {isAnnualZero ? '⚠️ Saldo Habis' : isOverQuota ? `⚠️ Defisit ${unpaidLeaveDays} Hari` : '✓ Kuota Tersedia'}
                    </span>
                  </div>

                  {/* 3-Kolom Metric Cards */}
                  <div className="grid grid-cols-3 gap-2 py-3 text-center text-xs">
                    <div className="p-2 bg-white/90 rounded-xl border border-black/5 shadow-2xs">
                      <span className="text-[10px] text-slate-500 block uppercase font-bold">Total Hak Cuti</span>
                      <span className="font-black text-slate-900 font-mono-code text-sm">
                        {annualLeaveQuota} Hari
                      </span>
                    </div>
                    <div className="p-2 bg-white/90 rounded-xl border border-black/5 shadow-2xs">
                      <span className="text-[10px] text-slate-500 block uppercase font-bold">Terpakai</span>
                      <span className="font-black text-slate-700 font-mono-code text-sm">
                        {annualLeaveUsed} Hari
                        {pendingAnnualLeaveDays > 0 && (
                          <span className="text-[9.5px] font-normal text-amber-600 block">(+{pendingAnnualLeaveDays} Pending)</span>
                        )}
                      </span>
                    </div>
                    <div className={`p-2 rounded-xl border shadow-2xs ${
                      isAnnualZero
                        ? 'bg-rose-100/60 border-rose-200 text-rose-900'
                        : isOverQuota
                        ? 'bg-amber-100/60 border-amber-200 text-amber-900'
                        : 'bg-emerald-100/60 border-emerald-200 text-emerald-900'
                    }`}>
                      <span className="text-[10px] uppercase font-bold block">Sisa Saldo Kuota</span>
                      <span className="font-black font-mono-code text-sm">
                        {currentRemainingLeave} Hari
                      </span>
                    </div>
                  </div>

                  {/* Real-Time Date Range & Sisa Simulation Bar */}
                  <div className="bg-white/80 p-2.5 rounded-xl border border-black/5 text-[11px] space-y-1">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Rentang Pengajuan:</span>
                      <span className="font-bold font-mono-code text-slate-900">
                        {formatIndonesianDateDisplay(newStartDate)} s/d {formatIndonesianDateDisplay(newEndDate)} ({newDaysCount} Hari)
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                      <span>Estimasi Saldo Setelah Cuti:</span>
                      <span className={`font-black font-mono-code ${
                        projectedRemainingLeave < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}>
                        {projectedRemainingLeave < 0 ? `Defisit ${Math.abs(projectedRemainingLeave)} Hari (Kondisi Potong Gaji)` : `${projectedRemainingLeave} Hari Tersisa`}
                      </span>
                    </div>
                  </div>

                  {/* Warning / Error / Success Alert Messages */}
                  {isOverQuota && (
                    <div className="mt-2.5 p-3 rounded-xl bg-rose-100/90 border border-rose-300 text-rose-950 text-[11px] space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-rose-900">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Pengajuan Melebihi Kuota Sah: {unpaidLeaveDays} Hari Potong Gaji</span>
                      </div>
                      <p className="text-[10.5px] text-rose-800">
                        Sisa kuota tahunan Anda adalah <b>{currentRemainingLeave} hari</b>. Pengajuan sebesar <b>{newDaysCount} hari</b> memiliki kelebihan <b>{unpaidLeaveDays} hari</b> yang akan diproses sebagai <b>Cuti di Luar Jatah (Kondisi Potong Gaji)</b> dan memerlukan persetujuan langsung HR Manager.
                      </p>
                      <label className="flex items-start gap-2 cursor-pointer pt-1 border-t border-rose-200">
                        <input
                          type="checkbox"
                          checked={agreeUnpaidDeduction}
                          onChange={e => setAgreeUnpaidDeduction(e.target.checked)}
                          className="w-4 h-4 text-rose-600 rounded cursor-pointer mt-0.5 shrink-0"
                          required
                        />
                        <span className="text-[10.5px] font-semibold text-rose-900 leading-tight">
                          Saya memahami dan menyetujui pemotongan gaji pro-rata sebesar {unpaidLeaveDays} hari kelebihan cuti di luar kuota sah ini.
                        </span>
                      </label>
                    </div>
                  )}

                  {!isOverQuota && (
                    <div className="mt-2.5 p-2 rounded-xl bg-emerald-100/70 border border-emerald-300 text-emerald-950 text-[11px] flex items-center gap-1.5 leading-snug">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Sisa kuota cuti Anda mencukupi untuk durasi {newDaysCount} hari ini.</span>
                    </div>
                  )}
                </div>
              )}

              {/* Roster Leave Status & Early/Off-Schedule Submission Section */}
              {newRequestType === 'LEAVE' && newLeaveType === 'CUTI_ROSTER_NON_LOKAL' && (
                <div className="p-4 rounded-2xl bg-purple-50/90 border border-purple-200 space-y-3">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-purple-200/80">
                    <span className="font-bold text-purple-950 flex items-center gap-1.5 font-mono-code text-[11px]">
                      <Plane className="w-3.5 h-3.5 text-purple-600" />
                      Status Jatah Cuti Roster Non-Lokal
                    </span>
                    <span className="text-[10px] font-bold text-purple-700 bg-white px-2 py-0.5 rounded-full border border-purple-200 font-mono-code">
                      ROSTER DMJ
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <div className="p-2 bg-white rounded-xl border border-purple-100 shadow-2xs">
                      <span className="text-[9.5px] text-slate-400 block font-bold uppercase">Jatah Pokok</span>
                      <span className="font-black text-purple-900 font-mono-code text-sm">
                        {rosterBaseQuota} Hari
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-purple-100 shadow-2xs">
                      <span className="text-[9.5px] text-slate-400 block font-bold uppercase">Terpakai</span>
                      <span className="font-black text-slate-700 font-mono-code text-sm">
                        {rosterUsed} Hari
                      </span>
                    </div>
                    <div className="p-2 bg-white rounded-xl border border-purple-100 shadow-2xs">
                      <span className="text-[9.5px] text-slate-400 block font-bold uppercase">Hangus</span>
                      <span className="font-black text-rose-600 font-mono-code text-sm">
                        {currentUser.nonLokalLeaveConfig?.forfeitedLeaveDays || 0} Hari
                      </span>
                    </div>
                    <div className="p-2 bg-purple-100/70 rounded-xl border border-purple-200 shadow-2xs">
                      <span className="text-[9.5px] text-purple-800 block font-bold uppercase">Sisa Kuota</span>
                      <span className="font-black text-purple-900 font-mono-code text-sm">
                        {rosterRemaining} Hari
                      </span>
                    </div>
                  </div>

                  {/* Kebijakan Cuti Roster Non-Lokal (9 Hari) */}
                  <div className="p-3 rounded-xl bg-purple-100/70 border border-purple-200 text-purple-950 text-xs flex items-start gap-2">
                    <Info className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <b className="text-purple-900 text-[11px] uppercase tracking-wide">Kebijakan Cuti Roster Non-Lokal (9 Hari):</b>
                      <p className="text-[10.5px] text-purple-900/90 leading-relaxed">
                        Hak cuti 9 hari wajib dihabiskan pada periode roster berjalan dan <b>TIDAK DIAKUMULASIKAN</b> ke periode berikutnya (hangus jika tidak diambil). Jika kembali aktif bekerja / absen sebelum 9 hari selesai, tiket cuti ditutup otomatis dan sisa hari <b>otomatis HANGUS</b>.
                      </p>
                    </div>
                  </div>

                  {/* Real-time simulation */}
                  <div className="bg-white/90 p-2.5 rounded-xl border border-purple-100 text-[11px] space-y-1">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Jadwal Resmi Roster:</span>
                      <span className="font-bold font-mono-code text-purple-900">
                        {rosterScheduledDate || 'Sesuai Jadwal'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Rentang Pengajuan:</span>
                      <span className="font-bold font-mono-code text-slate-900">
                        {formatIndonesianDateDisplay(newStartDate)} s/d {formatIndonesianDateDisplay(newEndDate)} ({newDaysCount} Hari)
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                      <span>Status Tertutup Kuota:</span>
                      <span className={`font-black font-mono-code ${unpaidLeaveDays > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {unpaidLeaveDays > 0 
                          ? `${coveredByQuotaDays} Hari Kuota + ${unpaidLeaveDays} Hari Potong Gaji` 
                          : `${newDaysCount} Hari Ditutup Kuota Sah Penuh`}
                      </span>
                    </div>
                  </div>

                  {/* Off-Schedule Warning & Mandatory Reason */}
                  {isOffSchedule && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-2 text-xs animate-in fade-in">
                      <div className="flex items-center gap-1.5 font-bold text-amber-900">
                        <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>Pengajuan di Luar Jadwal Roster Terjadwal ({rosterScheduledDate})</span>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        Anda mengajukan cuti roster pada tanggal <b>{newStartDate}</b>. Karena berada di luar periode jadwal resmi, permohonan memerlukan alasan justifikasi dan persetujuan khusus Manager / HR Manager.
                      </p>
                      <div>
                        <label className="text-[10px] font-bold text-amber-900 uppercase block mb-1">
                          Alasan Pengajuan di Luar Jadwal (Wajib Diisi):
                        </label>
                        <input
                          type="text"
                          value={offScheduleReason}
                          onChange={e => setOffScheduleReason(e.target.value)}
                          placeholder="Contoh: Tiket pesawat rotasi dimajukan / kebutuhan keluarga mendesak..."
                          className="w-full glass-input rounded-xl px-3 py-2 text-xs text-slate-800 border-amber-300"
                          required={isOffSchedule}
                        />
                      </div>
                    </div>
                  )}

                  {/* Over-Quota Potong Gaji Warning & Confirmation Checkbox */}
                  {isOverQuota && unpaidLeaveDays > 0 && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 space-y-2 text-xs animate-in fade-in">
                      <div className="flex items-center gap-1.5 font-bold text-rose-900">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>Kelebihan {unpaidLeaveDays} Hari di Luar Jatah Roster (Kondisi Potong Gaji)</span>
                      </div>
                      <p className="text-[11px] text-rose-800 leading-snug">
                        Sisa kuota roster sah Anda adalah <b>{rosterRemaining} hari</b>. Kelebihan <b>{unpaidLeaveDays} hari</b> akan diproses sebagai <b>Cuti di Luar Jatah (Kondisi Potong Gaji pro-rata)</b> dan memerlukan persetujuan langsung HR Manager.
                      </p>
                      <label className="flex items-start gap-2 cursor-pointer pt-1.5 border-t border-rose-200 select-none">
                        <input
                          type="checkbox"
                          checked={agreeUnpaidDeduction}
                          onChange={e => setAgreeUnpaidDeduction(e.target.checked)}
                          className="w-4 h-4 text-rose-600 rounded cursor-pointer mt-0.5 shrink-0"
                          required
                        />
                        <span className="text-[10.5px] font-semibold text-rose-900 leading-tight">
                          Saya memahami dan menyetujui pemotongan gaji pro-rata sebesar <b>{unpaidLeaveDays} hari</b> cuti di luar kuota sah roster ini.
                        </span>
                      </label>
                    </div>
                  )}

                  {/* Early Leave Checkbox & Reason */}
                  <div className="p-3 rounded-xl bg-white border border-purple-200 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isEarlySubmission}
                        onChange={e => setIsEarlySubmission(e.target.checked)}
                        className="w-4 h-4 text-purple-600 rounded cursor-pointer"
                      />
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        Ajukan Cuti Lebih Awal dari Jadwal Roster
                      </span>
                    </label>
                    <p className="text-[10.5px] text-slate-500">
                      Centang jika jadwal penerbangan/dandori dimajukan atau ada keperluan mendesak. Pengajuan ini memerlukan approval khusus HR Manager.
                    </p>

                    {isEarlySubmission && (
                      <div className="pt-2">
                        <label className="text-[10px] font-bold text-amber-800 uppercase block mb-1">
                          Alasan Pengajuan Cuti Lebih Awal (Wajib Diisi):
                        </label>
                        <input
                          type="text"
                          value={earlyReason}
                          onChange={e => setEarlyReason(e.target.value)}
                          placeholder="Contoh: Tiket pesawat telah direservasi / kebutuhan keluarga mendesak..."
                          className="w-full glass-input rounded-xl px-3 py-2 text-xs text-slate-800 border-amber-300"
                          required={isEarlySubmission}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Kebijakan Cuti Sakit: Surat Dokter vs Tanpa Surat Dokter */}
              {(newLeaveType === 'CUTI_SAKIT' || (newRequestType === 'PERMIT' && newTitle.toLowerCase().includes('sakit'))) ? (
                Boolean(newAttachment) ? (
                  <div className="p-3.5 rounded-2xl bg-emerald-50/95 border-2 border-emerald-400 text-emerald-950 text-xs flex items-start gap-2.5 shadow-xs">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <b className="text-emerald-900 text-sm">Surat Dokter Terlampir: Bebas Potong Cuti Tahunan</b>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono-code bg-emerald-200 text-emerald-900 border border-emerald-300">
                          0 HARI TERPOTONG
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        Surat keterangan dokter resmi berhasil dilampirkan. Kuota cuti tahunan Anda <b>TIDAK AKAN DIPOTONG</b>. Pengajuan ini wajib diverifikasi dan disetujui akhir oleh <b>HR Manager</b> sebelum status kehadiran disahkan.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-amber-50/95 border-2 border-amber-400 text-amber-950 text-xs flex items-start gap-2.5 shadow-xs">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <b className="text-amber-900 text-sm">Tanpa Surat Dokter: Memotong Jatah Cuti Tahunan</b>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono-code bg-amber-200 text-amber-900 border border-amber-300">
                          POTONG {newDaysCount} HARI
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800 leading-relaxed">
                        Anda belum melampirkan surat keterangan dokter. Pengajuan sakit ini akan <b>MEMOTONG {newDaysCount} HARI</b> dari jatah cuti tahunan Anda setelah disetujui oleh <b>HR Manager</b>. Harap lampirkan scan/foto surat dokter di bagian bawah agar cuti tidak terpotong.
                      </p>
                    </div>
                  </div>
                )
              ) : newRequestType === 'LEAVE' && newLeaveType !== 'CUTI_TAHUNAN' && newLeaveType !== 'CUTI_ROSTER_NON_LOKAL' ? (
                <div className="p-3 rounded-2xl bg-blue-50/80 border border-blue-200 text-blue-950 text-xs flex items-start gap-2">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <b className="text-blue-900">Kategori Cuti Khusus</b>
                    <p className="text-[11px] text-blue-800 mt-0.5">
                      Jenis permohonan ini tidak memotong kuota Cuti Tahunan reguler. Tetap memerlukan persetujuan dari HR Manager serta kelengkapan berkas pendukung.
                    </p>
                  </div>
                </div>
              ) : newRequestType === 'PERMIT' ? (
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-slate-800 text-xs flex items-start gap-2">
                  <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <b className="text-slate-900">Permohonan Izin Tidak Masuk / Dispensasi</b>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Permohonan izin dispensasi kehadiran atau urusan kedinasan. Memerlukan otorisasi akhir dari HR Manager.
                    </p>
                  </div>
                </div>
              ) : null}

              {newRequestType === 'ATTENDANCE_CORRECTION' ? (
                <>
                  {/* PILIHAN OPSI LINGKUP KOREKSI: MASUK / PULANG / KEDUANYA */}
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 uppercase block mb-1.5 tracking-wider">
                      Bagian Presensi yang Ingin Dikoreksi:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={!correctionAvailability.canCorrectCheckIn}
                        onClick={() => {
                          if (!correctionAvailability.canCorrectCheckIn) return;
                          setCorrectionScope('CHECK_IN');
                          setCorrectionReasonPreset('Lupa Check-In Saat Tiba di Lokasi Proyek');
                          setNewTitle(getCorrectionTitle('CHECK_IN', correctionDate, targetAttendanceStatus));
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-0.5 transition-all ${
                          !correctionAvailability.canCorrectCheckIn
                            ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed'
                            : effectiveCorrectionScope === 'CHECK_IN'
                            ? 'bg-[#FF6B00] text-white border-orange-700 shadow-sm ring-2 ring-orange-500/30 cursor-pointer'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-orange-50/70 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Absen Masuk</span>
                        </div>
                        <span className={`text-[9px] font-normal ${!correctionAvailability.canCorrectCheckIn ? 'text-rose-500 font-semibold' : effectiveCorrectionScope === 'CHECK_IN' ? 'text-orange-100' : 'text-slate-500'}`}>
                          {!correctionAvailability.canCorrectCheckIn ? '🔒 Sudah Tercatat' : '(Check-In Saja)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={!correctionAvailability.canCorrectCheckOut}
                        onClick={() => {
                          if (!correctionAvailability.canCorrectCheckOut) return;
                          setCorrectionScope('CHECK_OUT');
                          setCorrectionReasonPreset('Lupa Check-Out Saat Selesai Jam Kerja / Pulang');
                          setNewTitle(getCorrectionTitle('CHECK_OUT', correctionDate, targetAttendanceStatus));
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-0.5 transition-all ${
                          !correctionAvailability.canCorrectCheckOut
                            ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed'
                            : effectiveCorrectionScope === 'CHECK_OUT'
                            ? 'bg-[#FF6B00] text-white border-orange-700 shadow-sm ring-2 ring-orange-500/30 cursor-pointer'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-orange-50/70 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Absen Pulang</span>
                        </div>
                        <span className={`text-[9px] font-normal ${!correctionAvailability.canCorrectCheckOut ? 'text-rose-500 font-semibold' : effectiveCorrectionScope === 'CHECK_OUT' ? 'text-orange-100' : 'text-slate-500'}`}>
                          {!correctionAvailability.canCorrectCheckOut ? '🔒 Sudah Tercatat' : '(Check-Out Saja)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={!correctionAvailability.canCorrectBoth}
                        onClick={() => {
                          if (!correctionAvailability.canCorrectBoth) return;
                          setCorrectionScope('BOTH');
                          setCorrectionReasonPreset('Lupa Check-In & Check-Out Seharian');
                          setNewTitle(getCorrectionTitle('BOTH', correctionDate, targetAttendanceStatus));
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-0.5 transition-all ${
                          !correctionAvailability.canCorrectBoth
                            ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed'
                            : effectiveCorrectionScope === 'BOTH'
                            ? 'bg-[#FF6B00] text-white border-orange-700 shadow-sm ring-2 ring-orange-500/30 cursor-pointer'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-orange-50/70 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Keduanya</span>
                        </div>
                        <span className={`text-[9px] font-normal ${!correctionAvailability.canCorrectBoth ? 'text-rose-500 font-semibold' : effectiveCorrectionScope === 'BOTH' ? 'text-orange-100' : 'text-slate-500'}`}>
                          {!correctionAvailability.canCorrectBoth ? '🔒 Terkunci' : '(Masuk & Pulang)'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Deteksi Rekam Presensi Aktual pada Tanggal Ini */}
                  {existingRecordForDate && (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl bg-orange-100/70 border border-orange-300 text-orange-950 text-[11px] flex items-center justify-between shadow-2xs">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Info className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                          <span>Data Aktual: <b>{existingRecordForDate.status}</b> ({existingRecordForDate.mode})</span>
                        </div>
                        <div className="font-mono-code text-[10.5px] font-bold text-orange-950">
                          Masuk: <span className="underline">{existingRecordForDate.checkInTime || '(Kosong)'}</span> • Pulang: <span className="underline">{existingRecordForDate.checkOutTime || '(Kosong)'}</span>
                        </div>
                      </div>

                      {(correctionAvailability.hasCheckIn || correctionAvailability.hasCheckOut) && (
                        <div className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                          correctionAvailability.hasCheckIn && correctionAvailability.hasCheckOut
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}>
                          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="font-medium leading-relaxed">
                            {correctionAvailability.hasCheckIn && correctionAvailability.hasCheckOut
                              ? 'Absen Masuk & Pulang pada tanggal ini sudah tercatat lengkap dan tidak dapat diubah.'
                              : correctionAvailability.hasCheckIn
                              ? `Absen Masuk sudah tercatat (${existingRecordForDate.checkInTime}) dan terkunci permanen. Koreksi mandiri hanya dapat diajukan untuk Absen Pulang.`
                              : `Absen Pulang sudah tercatat (${existingRecordForDate.checkOutTime}) dan terkunci permanen. Koreksi mandiri hanya dapat diajukan untuk Absen Masuk.`}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 uppercase">Tanggal Absensi Dikoreksi</label>
                      <input
                        type="date"
                        value={correctionDate}
                        onChange={e => {
                          const nextDate = e.target.value;
                          setCorrectionDate(nextDate);
                          const nextRec = attendances?.find(a => a.employeeId === currentUser?.id && a.date === nextDate) || null;
                          const nextScope = resolveEffectiveCorrectionScope(getAttendanceCorrectionAvailability(nextRec), correctionScope);
                          if (nextScope !== correctionScope) {
                            setCorrectionScope(nextScope);
                            setCorrectionReasonPreset(getDefaultCorrectionPreset(nextScope));
                            if (nextScope === 'CHECK_OUT') setTargetCheckInTime('');
                            if (nextScope === 'CHECK_IN') setTargetCheckOutTime('');
                          }
                          setNewTitle(getCorrectionTitle(nextScope, nextDate, targetAttendanceStatus));
                        }}
                        className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-mono-code font-bold"
                        required
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 uppercase">Target Status Kehadiran</label>
                      <select
                        value={targetAttendanceStatus}
                        onChange={e => {
                          const newStat = e.target.value as any;
                          setTargetAttendanceStatus(newStat);
                          setNewTitle(getCorrectionTitle(effectiveCorrectionScope, correctionDate, newStat));
                        }}
                        className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-bold"
                      >
                        <option value="ON_TIME">Tepat Waktu (08:00 WIB)</option>
                        <option value="LATE">Terlambat Sah (Izin Resmi)</option>
                        <option value="DINAS_LUAR">Dinas Luar / Penugasan Site</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-slate-600 uppercase">Jam Masuk Target (WIB)</label>
                        {effectiveCorrectionScope === 'CHECK_OUT' ? (
                          <span className="text-[9px] text-slate-400 font-semibold">(Tetap Aktual)</span>
                        ) : (
                          <span className="text-[9px] text-orange-600 font-bold">* Wajib</span>
                        )}
                      </div>
                      {effectiveCorrectionScope === 'CHECK_OUT' ? (
                        <div className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-100/90 border border-slate-200 font-mono-code text-slate-500 flex items-center justify-between">
                          <span>{existingRecordForDate?.checkInTime || '(Kosong)'}</span>
                          <span className="text-[9.5px] text-slate-400 italic">Tidak dikoreksi</span>
                        </div>
                      ) : (
                        <input
                          type="time"
                          value={targetCheckInTime}
                          onChange={e => setTargetCheckInTime(e.target.value)}
                          className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-orange-300 font-mono-code font-bold"
                          required
                        />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold text-slate-600 uppercase">Jam Pulang Target</label>
                        {effectiveCorrectionScope === 'CHECK_IN' ? (
                          <span className="text-[9px] text-slate-400 font-semibold">(Tetap Aktual)</span>
                        ) : (
                          <span className="text-[9px] text-orange-600 font-bold">* Wajib</span>
                        )}
                      </div>
                      {effectiveCorrectionScope === 'CHECK_IN' ? (
                        <div className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-100/90 border border-slate-200 font-mono-code text-slate-500 flex items-center justify-between">
                          <span>{existingRecordForDate?.checkOutTime || '(Kosong)'}</span>
                          <span className="text-[9.5px] text-slate-400 italic">Tidak dikoreksi</span>
                        </div>
                      ) : (
                        <input
                          type="time"
                          value={targetCheckOutTime}
                          onChange={e => setTargetCheckOutTime(e.target.value)}
                          className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-orange-300 font-mono-code font-bold"
                          required
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">Kategori Alasan Koreksi</label>
                    <select
                      value={effectiveCorrectionPreset}
                      onChange={e => setCorrectionReasonPreset(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-semibold text-xs"
                    >
                      {effectiveCorrectionScope === 'CHECK_IN' ? (
                        <>
                          <option value="Lupa Check-In Saat Tiba di Lokasi Proyek">Lupa Check-In Saat Tiba di Lokasi Proyek</option>
                          <option value="Terkendala Sinyal / Jaringan di Site Proyek">Terkendala Sinyal / Jaringan di Site Proyek</option>
                          <option value="Kendala GPS Geofence Lokasi Lapangan">Kendala GPS Geofence Lokasi Lapangan</option>
                          <option value="Kamera Selfie Eror / Perangkat Hang">Kamera Selfie Eror / Perangkat Hang</option>
                          <option value="Perangkat HP Baterai Habis Saat Datang">Perangkat HP Baterai Habis Saat Datang</option>
                          <option value="Check-In Terlewat karena Tugas Lapangan Mendesak">Check-In Terlewat karena Tugas Lapangan Mendesak</option>
                          <option value="Lainnya">Lainnya (Tuliskan di Keterangan)</option>
                        </>
                      ) : effectiveCorrectionScope === 'CHECK_OUT' ? (
                        <>
                          <option value="Lupa Check-Out Saat Selesai Jam Kerja / Pulang">Lupa Check-Out Saat Selesai Jam Kerja / Pulang</option>
                          <option value="Perangkat HP Baterai Habis / Mati Saat Jam Pulang">Perangkat HP Baterai Habis / Mati Saat Jam Pulang</option>
                          <option value="Terkendala Sinyal / Jaringan Seluler Saat Hendak Pulang">Terkendala Sinyal / Jaringan Seluler Saat Hendak Pulang</option>
                          <option value="Kendala GPS Geofence Lokasi Saat Pulang Kerja">Kendala GPS Geofence Lokasi Saat Pulang Kerja</option>
                          <option value="Lembur / Tugas Operasional Lapangan Hingga Larut">Lembur / Tugas Operasional Lapangan Hingga Larut</option>
                          <option value="Lainnya">Lainnya (Tuliskan di Keterangan)</option>
                        </>
                      ) : (
                        <>
                          <option value="Lupa Check-In & Check-Out Seharian">Lupa Check-In & Check-Out Seharian</option>
                          <option value="Kendala Sinyal / Sistem Lapangan Off Seharian">Kendala Sinyal / Sistem Lapangan Off Seharian</option>
                          <option value="Kendala GPS Geofence Lokasi Lapangan">Kendala GPS Geofence Lokasi Lapangan</option>
                          <option value="Perangkat HP Baterai Habis / Rusak Seharian">Perangkat HP Baterai Habis / Rusak Seharian</option>
                          <option value="Tugas Lapangan / Dinas Luar Seharian Penuh">Tugas Lapangan / Dinas Luar Seharian Penuh</option>
                          <option value="Lainnya">Lainnya (Tuliskan di Keterangan)</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="text-xs">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Keterangan / Kronologi Lengkap (Wajib)</label>
                    <textarea
                      value={newDescription}
                      onChange={e => setNewDescription(e.target.value)}
                      rows={3}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300"
                      placeholder="Jelaskan detail aktivitas kerja dan alasan kendala presensi pada tanggal tersebut..."
                      required
                    />
                  </div>
                </>
              ) : newRequestType === 'KASBON' ? (
                <div className="text-xs">
                  <label className="text-[10px] font-bold text-slate-600 uppercase">Catatan / Keterangan Keperluan Kasbon</label>
                  <textarea
                    value={kasbonReason}
                    onChange={e => {
                      setKasbonReason(e.target.value);
                      setNewDescription(e.target.value);
                    }}
                    rows={2}
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs"
                    placeholder="Contoh: Kebutuhan operasional mendesak / biaya berobat..."
                    required
                  />
                </div>
              ) : (
                <>
                  <LeaveCalendarDatePicker
                    selectedDates={selectedLeaveDates}
                    onChange={handleLeaveDatesChange}
                    startDate={newStartDate}
                    endDate={newEndDate}
                    daysCount={newDaysCount}
                    onManualStartDateChange={handleStartDateChange}
                    onManualEndDateChange={handleEndDateChange}
                    onManualDaysCountChange={handleDaysCountChange}
                    accentColor="orange"
                    weeklyOffDays={workCalendar?.weeklyOffDays}
                  />

                  <div className="text-xs">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Judul Ringkas</label>
                    <input
                      type="text"
                      value={newTitle}
                      onChange={e => setNewTitle(e.target.value)}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 font-bold"
                      required
                    />
                  </div>

                  <div className="text-xs">
                    <label className="text-[10px] font-bold text-slate-600 uppercase">Alasan / Keterangan Lengkap</label>
                    <textarea
                      value={newDescription}
                      onChange={e => setNewDescription(e.target.value)}
                      rows={3}
                      className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300"
                      placeholder="Jelaskan kebutuhan pengajuan atau pendelegasian tugas selama berhalangan hadir..."
                      required
                    />
                  </div>
                </>
              )}

              {/* Upload Dokumen Bukti Lampiran (Surat Dokter, Izin, Tiket, Dispensasi, dll.) */}
              <DocumentAttachmentUpload
                value={newAttachment}
                onChange={setNewAttachment}
                onPreview={doc => setViewingDocument({
                  url: doc.dataUrl,
                  name: doc.name,
                  type: doc.type,
                  title: newTitle,
                  submittedBy: currentUser.name
                })}
                label={
                  (newLeaveType === 'CUTI_SAKIT' || (newRequestType === 'PERMIT' && newTitle.toLowerCase().includes('sakit')))
                    ? (Boolean(newAttachment) ? '✅ Surat Dokter Terlampir (Bebas Potong Cuti Tahunan)' : 'Upload Surat Keterangan Dokter (Bebas Potong Cuti)')
                    : newRequestType === 'ATTENDANCE_CORRECTION'
                    ? 'Upload Foto Bukti Presensi Site / Surat Tugas'
                    : 'Upload Dokumen Bukti / Surat Izin / Lampiran'
                }
                helperText={
                  (newLeaveType === 'CUTI_SAKIT' || (newRequestType === 'PERMIT' && newTitle.toLowerCase().includes('sakit')))
                    ? 'Lampirkan scan atau foto surat dokter resmi klinik / RS. Dengan surat dokter sah & disetujui HR, jatah cuti tahunan tidak dipotong (0 hari terpotong).'
                    : newRequestType === 'ATTENDANCE_CORRECTION'
                    ? 'Lampirkan foto kendala presensi site, log perangkat, atau surat tugas lapangan.'
                    : 'Format: PDF, JPG, PNG (Maksimal 10 MB). Dokumen dapat dilihat langsung oleh PM dan HR.'
                }
              />

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveTab('reviews')}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitDisabled}
                  className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                    isSubmitDisabled
                      ? 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                      : 'btn-orange text-white cursor-pointer active:scale-95 shadow-md'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {newRequestType === 'ATTENDANCE_CORRECTION'
                      ? (!correctionDate
                          ? 'Pilih Tanggal Presensi'
                          : !correctionAvailability.canSubmitScope(effectiveCorrectionScope)
                          ? 'Data Absen Sudah Tercatat (Terkunci)'
                          : (effectiveCorrectionScope !== 'CHECK_OUT' && !targetCheckInTime)
                          ? 'Tentukan Jam Masuk'
                          : (effectiveCorrectionScope !== 'CHECK_IN' && !targetCheckOutTime)
                          ? 'Tentukan Jam Pulang'
                          : !newDescription.trim()
                          ? 'Isi Alasan Koreksi'
                          : 'Kirim Pengajuan Koreksi Absensi')
                      : newRequestType !== 'KASBON' && selectedLeaveDates.length === 0
                      ? 'Pilih Hari Cuti di Kalender'
                      : isOverQuota && !agreeUnpaidDeduction
                      ? 'Centang Konfirmasi Potong Gaji'
                      : isOffSchedule && !offScheduleReason.trim()
                      ? 'Lengkapi Alasan Di Luar Jadwal'
                      : isEarlySubmission && !earlyReason.trim()
                      ? 'Lengkapi Alasan Lebih Awal'
                      : isOverQuota
                      ? `Kirimkan Permohonan (${unpaidLeaveDays} Hr Potong Gaji)`
                      : 'Kirimkan Permohonan'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 4: PENGATURAN NOTIFIKASI PWA (DEVICE NOTIFICATIONS) */}
          {activeTab === 'settings' && (
            <div className="py-1">
              <PwaNotificationSettingsPanel
                currentUser={currentUser}
                projects={projects}
              />
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-5 sm:px-6 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500 font-mono-code shrink-0">
          <span>DMJ HRIS Enterprise • Workflow Engine</span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
          >
            Tutup Jendela (Esc)
          </button>
        </div>

        {/* Floating Pointer-Following Tooltip untuk Action & Tab Buttons */}
        {pointerTooltip && (
          <div
            className="fixed z-[99999] pointer-events-none select-none transition-transform duration-75 ease-out"
            style={{
              left: `${pointerTooltip.x}px`,
              top: `${pointerTooltip.y}px`,
              transform: `translate(${
                pointerTooltip.x > (typeof window !== 'undefined' ? window.innerWidth - 240 : 800)
                  ? '-105%'
                  : '14px'
              }, ${
                pointerTooltip.y > (typeof window !== 'undefined' ? window.innerHeight - 80 : 600)
                  ? '-110%'
                  : '16px'
              })`
            }}
          >
            <div className="px-3 py-2 rounded-xl bg-slate-900/95 backdrop-blur-md text-white shadow-2xl border border-slate-700/70 flex items-center gap-2.5 whitespace-nowrap animate-in fade-in zoom-in-95 duration-100">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs ring-2 ring-white/20"
                style={{ backgroundColor: pointerTooltip.color }}
              />
              <div className="flex flex-col text-left">
                <span className="font-bold text-white text-[11.5px] leading-tight">
                  {pointerTooltip.title}
                </span>
                {pointerTooltip.subtitle && (
                  <span className="text-[10px] text-slate-300 font-medium leading-tight mt-0.5">
                    {pointerTooltip.subtitle}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Lightbox / In-App Document Viewer Modal */}
        <DocumentViewerModal
          isOpen={Boolean(viewingDocument)}
          onClose={() => setViewingDocument(null)}
          documentUrl={viewingDocument?.url}
          documentName={viewingDocument?.name}
          documentType={viewingDocument?.type}
          title={viewingDocument?.title}
          submittedBy={viewingDocument?.submittedBy}
        />

      </div>
    </div>,
    document.body
  );
};
