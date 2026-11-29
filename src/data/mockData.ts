import type { Employee, Project, AttendanceRecord, ApprovalItem, SalaryRuleConfig } from '../types/index.ts';
import { seedEmployees, seedProjects } from './seedData.ts';

export const INITIAL_SALARY_RULES: SalaryRuleConfig = {
  standardWorkDaysPerMonth: 22,
  standardHoursPerDay: 8,
  cutoffTime: "08:15",
  lateGracePeriodMinutes: 15,
  latePenaltyPerBlock: 25000, // Rp 25.000 / 15 menit jika tidak diapprove
  officeLatePenaltyPerHour: 50000,
  officeDailyDivisorMode: 'OFFICE_WORKING_DAYS', // Mengikuti hari kerja yang di-set oleh HRD untuk bagian office
  officeDailyDivisorDays: 22,
  projectDailyDivisorMode: 'CALENDAR_30', // Standar 30 hari kalender proyek/smelter (atau 25 hari kerja)
  projectDailyDivisorDays: 30,
  projectStandardWorkDaysPerMonth: 25,
  overtimeFormula: {
    firstHourRateMultiplier: 1.5,
    subsequentHourRateMultiplier: 2.0,
    holidayRateMultiplier: 2.5,
    hourlyRateDivisor: 173 // Depnaker RI standard
  },
  bpjsKetenagakerjaanRate: 0.03, // 3%
  bpjsKesehatanRate: 0.01, // 1%
  pph21Enabled: true,
  defaultDailyAllowance: 50000,
  remoteProjectAllowance: 1500000,
  slipVisibility: {
    showFixedAllowance: true,
    showDailyAllowance: true,
    showProjectAllowance: true,
    showOvertimePay: true,
    showBpjsKetenagakerjaan: true,
    showBpjsKesehatan: true,
    showPph21: true,
    showLateDeduction: true,
    showUnpaidLeaveDeduction: true,
    showAlphaDeduction: true,
    showKasbonDeduction: true,
    hideZeroValues: true // Default: Otomatis sembunyikan baris Rp 0 agar slip bersih
  },
  authorizedIpNetworks: [
    {
      ipOrSubnet: "103.31.205.218",
      label: "Gateway Utama PRIME (Biznet Fiber Dedicated)",
      isp: "PT Biznet Gio Nusantara",
      isRegisteredOffice: true
    },
    {
      ipOrSubnet: "103.31.205.0/24",
      label: "Subnet Enterprise Kantor Pusat & Workshop",
      isp: "PT Biznet Gio Nusantara",
      isRegisteredOffice: true
    },
    {
      ipOrSubnet: "180.252.0.0/16",
      label: "Telkom Astinet Dedicated Kantor Pusat Sidoarjo",
      isp: "PT Telkom Indonesia",
      isRegisteredOffice: true
    },
    {
      ipOrSubnet: "192.168.10.0/24",
      label: "Local Intranet Subnet Workshop & Engineering",
      isp: "LAN DHCP Subnet",
      isRegisteredOffice: true
    }
  ],
  officeGeofence: {
    name: "DMJ HRIS - Kantor Pusat",
    lat: -7.293144,
    lng: 112.775337,
    radiusMeters: 350,
    address: "Jl. Klampis Anom No. 35 D-11, Wisma Mukti, Klampis Ngasem, Sukolilo, Surabaya"
  },
  smtpConfig: {
    enabled: true,
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    user: "dmjhris@gmail.com",
    pass: "rtca npjc atrh axog",
    fromName: "DMJ HRIS",
    fromEmail: "dmjhris@gmail.com",
    notifyAttendanceSuccess: true,
    notifyAttendanceLate: true,
    notifyApprovalSubmitted: true,
    notifyApprovalUpdates: true,
    notifyMorningReminder: true,
    morningReminderTime: "06:00"
  }
};

export const INITIAL_EMPLOYEES: Employee[] = seedEmployees as unknown as Employee[];

export const INITIAL_PROJECTS: Project[] = seedProjects as unknown as Project[];

export const INITIAL_ATTENDANCE: AttendanceRecord[] = [];

export const INITIAL_APPROVALS: ApprovalItem[] = [];

export const INITIAL_ATTENDANCES = INITIAL_ATTENDANCE;

