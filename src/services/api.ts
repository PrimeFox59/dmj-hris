import {
  Employee,
  Project,
  AttendanceRecord,
  ApprovalItem,
  SalaryRuleConfig,
  AuthUser,
  AuditLogItem,
  PaginatedAuditLogs,
  BiometricProfile,
  WaNotificationLog,
  WaOptInRecord,
  SmtpConfig,
  EmailNotificationLog,
  AnnualWorkCalendarConfig,
  CasualWorker,
  CasualWorkerAttendance
} from '../types';

export interface BootstrapResponse {
  employees: Employee[];
  projects: Project[];
  attendances: AttendanceRecord[];
  approvals: ApprovalItem[];
  salaryRules: SalaryRuleConfig;
  workCalendar?: AnnualWorkCalendarConfig;
  dbInfo: {
    engine: string;
    journalMode: string;
    dbPath: string;
    sizeBytes: number;
    sizeKb: number;
  };
}

let currentAuthToken: string | null = typeof window !== 'undefined' ? localStorage.getItem('prime_hris_token') : null;

async function fetchWithRetry(url: string, options: RequestInit, retries = 2, delayMs = 300, timeoutMs = 15000): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const useInternalAbort = !options.signal && typeof AbortController !== 'undefined';
    const controller = useInternalAbort ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(url, controller ? { ...options, signal: controller.signal } : options);
    } catch (err: any) {
      const isOnline = typeof navigator === 'undefined' || navigator.onLine;
      const isRetryable = err?.name === 'TypeError' || err?.name === 'AbortError' || err?.message?.toLowerCase().includes('fetch');
      if (attempt < retries && isOnline && isRetryable) {
        await new Promise(r => setTimeout(r, delayMs * (attempt + 1)));
        continue;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw new Error('Permintaan gagal setelah beberapa kali mencoba');
}

export const api = {
  setAuthToken(token: string | null) {
    currentAuthToken = token;
    if (typeof window !== 'undefined') {
      if (token) localStorage.setItem('prime_hris_token', token);
      else localStorage.removeItem('prime_hris_token');
      window.dispatchEvent(new Event('prime_hris_auth_changed'));
    }
  },

  withAuthToken(url?: string | null): string | undefined {
    if (!url || typeof url !== 'string') return url || undefined;
    const token = api.getAuthToken();
    if (!token) return url;
    if (url.startsWith('/api/attendance/') || url.startsWith('/api/approval/')) {
      const clean = url.split('?')[0];
      return `${clean}?token=${encodeURIComponent(token)}`;
    }
    return url;
  },

  normalizeAttendanceUrls(att: AttendanceRecord): AttendanceRecord {
    if (!att) return att;
    return {
      ...att,
      photoUrl: api.withAuthToken(att.photoUrl),
      photoOutUrl: api.withAuthToken(att.photoOutUrl),
      checkInPhotoUrl: api.withAuthToken(att.checkInPhotoUrl),
      checkOutPhotoUrl: api.withAuthToken(att.checkOutPhotoUrl)
    };
  },

  normalizeApprovalUrls(item: ApprovalItem): ApprovalItem {
    if (!item) return item;
    return {
      ...item,
      proofAttachment: api.withAuthToken(item.proofAttachment),
      attachmentUrl: api.withAuthToken((item as any).attachmentUrl),
      attendancePhotoUrl: api.withAuthToken(item.attendancePhotoUrl)
    } as ApprovalItem;
  },

  getAuthToken(): string | null {
    if (!currentAuthToken && typeof window !== 'undefined') {
      currentAuthToken = localStorage.getItem('prime_hris_token');
    }
    return currentAuthToken;
  },

  getAuthHeaders(): HeadersInit {
    const token = api.getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  },

  // 0. Auth Endpoints
  async login(identifier: string, password: string): Promise<{ success: boolean; token: string; user: AuthUser }> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal login. Periksa kembali email/username dan password.');
    }
    api.setAuthToken(data.token);
    return data;
  },

  async requestForgotPassword(identifier: string): Promise<{
    success: boolean;
    message: string;
    username?: string;
    displayName?: string;
    targetPhone?: string | null;
    targetEmail?: string | null;
    channels?: { whatsapp: boolean; email: boolean };
    tempPassword?: string;
    error?: string;
  }> {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal memproses pemulihan kata sandi. Pastikan data yang dimasukkan benar.');
    }
    return data;
  },

  async loginWithBiometric(employeeId: string, biometricVerification: any): Promise<{ success: boolean; token: string; user: AuthUser }> {
    const res = await fetch('/api/auth/biometric-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employeeId, biometricVerification })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Autentikasi biometrik wajah gagal');
    }
    if (data.token) {
      api.setAuthToken(data.token);
    }
    return data;
  },

  async getMe(): Promise<{ success: boolean; user: AuthUser; token?: string; offline?: boolean }> {
    if (!currentAuthToken) {
      throw new Error('No auth token');
    }
    const res = await fetch('/api/auth/me', {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      // Hanya hapus token jika server eksplisit mengembalikan 401 Unauthorized
      if (res.status === 401) {
        api.setAuthToken(null);
        throw new Error('Sesi telah berakhir atau tidak valid (401)');
      }
      throw new Error(`HTTP error ${res.status}`);
    }
    const data = await res.json();
    if (data.offline) {
      return { success: true, user: null as any, offline: true };
    }
    if (data.token) {
      api.setAuthToken(data.token);
    }
    return data;
  },

  async logout(): Promise<void> {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: api.getAuthHeaders()
      });
    } catch (e) {}
    api.setAuthToken(null);
  },

  async changePassword(oldPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ oldPassword, newPassword })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal mengubah password');
    return data;
  },

  async resetEmployeePassword(employeeId: string, newPassword: string = 'zzz'): Promise<{ success: boolean; message: string; loginId: string; defaultPassword?: string }> {
    const res = await fetch(`/api/employees/${encodeURIComponent(employeeId)}/reset-password`, {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ employeeId, newPassword })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal mereset password karyawan');
    }
    return data;
  },

  async saveBiometricProfile(employeeId: string, biometric: BiometricProfile, updateAvatarAsWell: boolean = false): Promise<{ success: boolean; message: string; employee: Employee }> {
    const res = await fetch(`/api/employees/${encodeURIComponent(employeeId)}/biometric`, {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ biometric, updateAvatarAsWell })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal menyimpan profil biometrik');
    }
    return data;
  },

  async deleteBiometricProfile(employeeId: string): Promise<{ success: boolean; message: string }> {
    const res = await fetch(`/api/employees/${encodeURIComponent(employeeId)}/biometric`, {
      method: 'DELETE',
      headers: api.getAuthHeaders()
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal mereset biometrik karyawan');
    }
    return data;
  },

  async getAccounts(): Promise<{ success: boolean; accounts: any[] }> {
    const res = await fetch('/api/auth/accounts', {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) throw new Error('Gagal memuat akun pengguna');
    return res.json();
  },

  // 1. Load all data from SQLite
  async getBootstrapData(): Promise<BootstrapResponse> {
    const res = await fetch('/api/bootstrap', {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      throw new Error(`Gagal memuat data dari SQLite: ${res.statusText}`);
    }
    const data: BootstrapResponse = await res.json();
    if (Array.isArray(data.attendances)) {
      data.attendances = data.attendances.map(a => api.normalizeAttendanceUrls(a));
    }
    if (Array.isArray(data.approvals)) {
      data.approvals = data.approvals.map(a => api.normalizeApprovalUrls(a));
    }
    return data;
  },

  // 2. Health & DB Info
  async getDatabaseInfo(): Promise<any> {
    const res = await fetch('/api/health');
    if (!res.ok) {
      throw new Error(`Gagal membaca status SQLite: ${res.statusText}`);
    }
    return res.json();
  },

  // 3. Save Attendance Record to SQLite
  async saveAttendance(record: AttendanceRecord): Promise<{
    success: boolean;
    record: AttendanceRecord;
    approvalItem?: ApprovalItem | null;
    removedApprovalIds?: string[];
    updatedLeaveApproval?: ApprovalItem;
    updatedEmployee?: Employee;
    earlyReturnInfo?: {
      detected: boolean;
      approvalId: string;
      forfeitedDays: number;
      actualUsedDays: number;
      returnDate: string;
      leaveStartDate: string;
      newEndDate: string;
    };
  }> {
    const maxRetries = (typeof navigator !== 'undefined' && !navigator.onLine) ? 0 : 1;
    const res = await fetchWithRetry('/api/attendance', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(record)
    }, maxRetries, 400);
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      const err: any = new Error(errData?.error || `Gagal menyimpan presensi ke server: ${res.statusText}`);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    if (!data || data.success !== true || !data.record?.id) {
      throw new Error(data?.error || 'Respons server tidak valid: presensi belum tersimpan di database.');
    }
    if (data?.record) {
      data.record = api.normalizeAttendanceUrls(data.record);
    }
    if (data?.approvalItem) {
      data.approvalItem = api.normalizeApprovalUrls(data.approvalItem);
    }
    return data;
  },

  // 3b. Delete Attendance Record from SQLite (Superuser Testing / Trial)
  async deleteAttendance(id: string): Promise<{ success: boolean; id?: string; error?: string }> {
    let res = await fetch(`/api/attendance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      // Fallback via POST in case DELETE method is blocked by reverse proxy
      res = await fetch('/api/attendance/delete', {
        method: 'POST',
        headers: api.getAuthHeaders(),
        body: JSON.stringify({ id })
      });
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errorMsg = data?.error ? `HTTP ${res.status}: ${data.error}` : `HTTP ${res.status}: Gagal menghapus data presensi`;
      throw new Error(errorMsg);
    }
    return data || { success: true, id };
  },

  // 4. Update Approval in SQLite
  async updateApproval(
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED',
    reviewNote?: string,
    reviewedBy: string = 'Direksi / HR Lead',
    options?: { waiveLateDeduction?: boolean; deductionWaived?: boolean }
  ): Promise<{ success: boolean; item: ApprovalItem }> {
    const res = await fetch('/api/approval', {
      method: 'PUT',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({
        id,
        status,
        reviewNote,
        reviewedBy,
        waiveLateDeduction: options?.waiveLateDeduction,
        deductionWaived: options?.deductionWaived !== undefined ? options.deductionWaived : options?.waiveLateDeduction
      })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal memperbarui status approval di server: ${res.statusText}`);
    }
    const data = await res.json();
    if (data?.item) {
      data.item = api.normalizeApprovalUrls(data.item);
    }
    if (data?.updatedAttendance) {
      data.updatedAttendance = api.normalizeAttendanceUrls(data.updatedAttendance);
    }
    return data;
  },

  // 4b. Submit New Approval Request (Leave, Permit, etc.) to SQLite
  async submitApproval(item: ApprovalItem): Promise<{ success: boolean; item: ApprovalItem }> {
    const res = await fetch('/api/approval/submit', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(item)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal mengirim pengajuan ke server: ${res.statusText}`);
    }
    const data = await res.json();
    if (data?.item) {
      data.item = api.normalizeApprovalUrls(data.item);
    }
    return data;
  },

  // 5-profile. Update User Profile (Dedicated, Lightweight & Resilient for Profile Settings)
  async updateProfile(profileData: {
    id: string;
    name?: string;
    phone?: string;
    email?: string;
    bankAccount?: { bankName: string; accountNumber: string; accountHolder: string };
    avatar?: string;
    maritalStatus?: string;
    dependents?: number;
    ptkpStatus?: string;
    npwpNumber?: string;
  }): Promise<{ success: boolean; message?: string; employee: Employee }> {
    const token = api.getAuthToken();
    const payload = token ? { ...profileData, _authToken: token } : profileData;
    let res = await fetchWithRetry('/api/user/profile', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    if (!res.ok && res.status === 404) {
      res = await fetchWithRetry('/api/profile', {
        method: 'POST',
        headers: api.getAuthHeaders(),
        body: JSON.stringify(payload)
      });
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal menyimpan profil: ${res.statusText}`);
    }
    return res.json();
  },

  // 5. Save/Update Employee in SQLite
  async saveEmployee(emp: Employee): Promise<{ success: boolean; employee: Employee }> {
    const token = api.getAuthToken();
    const payload = token ? { ...emp, _authToken: token } : emp;
    const res = await fetchWithRetry('/api/employee', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal menyimpan data karyawan ke server: ${res.statusText}`);
    }
    return res.json();
  },

  // 5a. Delete Employee from SQLite
  async deleteEmployee(id: string): Promise<{ success: boolean; id?: string }> {
    let res = await fetch(`/api/employee/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      // Fallback via POST /api/employee/delete
      res = await fetch('/api/employee/delete', {
        method: 'POST',
        headers: api.getAuthHeaders(),
        body: JSON.stringify({ id })
      });
    }
    if (!res.ok) {
      let errMsg = res.statusText;
      try {
        const errJson = await res.json();
        if (errJson && (errJson.error || errJson.message)) {
          errMsg = errJson.error || errJson.message;
        }
      } catch (e) {}
      throw new Error(`Gagal menghapus data karyawan dari SQLite: ${errMsg}`);
    }
    return res.json();
  },

  // 5b. Save/Update Project in SQLite
  async saveProject(project: Project): Promise<{ success: boolean; project: Project }> {
    const res = await fetch('/api/project', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(project)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal menyimpan data proyek ke server: ${res.statusText}`);
    }
    return res.json();
  },


  // 7. Save Salary Rules in SQLite
  async saveSalaryRules(rules: SalaryRuleConfig): Promise<{ success: boolean; rules: SalaryRuleConfig }> {
    const res = await fetch('/api/salary-rules', {
      method: 'PUT',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(rules)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Gagal memperbarui aturan gaji di server: ${res.statusText}`);
    }
    return res.json();
  },

  // 8. Reset SQLite database to default initial state
  async resetDatabase(): Promise<BootstrapResponse> {
    const res = await fetch('/api/reset', { method: 'POST', headers: api.getAuthHeaders() });
    if (!res.ok) {
      throw new Error(`Gagal me-reset database SQLite: ${res.statusText}`);
    }
    return res.json();
  },

  // 9. Download link for SQLite file
  getDownloadDbUrl(): string {
    const token = api.getAuthToken();
    return token ? `/api/download-db?token=${encodeURIComponent(token)}` : '/api/download-db';
  },

  // 9b. Database Management & Synchronization
  async getDatabaseStats(): Promise<{
    success: boolean;
    engine: string;
    journalMode: string;
    dbPath: string;
    sizeBytes: number;
    sizeKb: number;
    attendancesCount: number;
    employeesCount: number;
    projectsCount: number;
    approvalsCount: number;
    casualCount: number;
    casualAttCount: number;
  }> {
    const res = await fetch('/api/database/stats', { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`Gagal memuat statistik database: ${res.statusText}`);
    return res.json();
  },

  async vacuumDatabase(): Promise<{
    success: boolean;
    beforeSizeBytes: number;
    beforeSizeKb: number;
    afterSizeBytes: number;
    afterSizeKb: number;
    savedBytes: number;
    savedKb: number;
  }> {
    const res = await fetch('/api/database/vacuum', {
      method: 'POST',
      headers: api.getAuthHeaders()
    });
    if (!res.ok) throw new Error(`Gagal mengoptimalkan database: ${res.statusText}`);
    return res.json();
  },

  async getExportData(filters: {
    table?: string;
    startDate?: string;
    endDate?: string;
    projectId?: string;
    department?: string;
    employeeIds?: string[];
  }): Promise<{ success: boolean; table: string; count: number; rows: any[] }> {
    const res = await fetch('/api/database/export-data', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(filters)
    });
    if (!res.ok) throw new Error(`Gagal mengambil data untuk export: ${res.statusText}`);
    return res.json();
  },

  async importDatabaseBatch(payload: {
    table: string;
    mode: 'replace' | 'add';
    rows: any[];
  }): Promise<{
    success: boolean;
    summary: {
      total: number;
      inserted: number;
      updated: number;
      skipped: number;
      errorsCount: number;
      errors: string[];
    };
  }> {
    const res = await fetch('/api/database/import-excel', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Gagal mengimpor data ke database: ${res.statusText}`);
    }
    return data;
  },

  // 10. Audit Logs with 10-Item Infinite Scroll Pagination
  async getAuditLogs(params: {
    page?: number;
    limit?: number;
    search?: string;
    module?: string;
    role?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  } = {}): Promise<PaginatedAuditLogs> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', String(params.page));
    query.set('limit', String(params.limit || 10)); // Default 10 per request
    if (params.search) query.set('search', params.search);
    if (params.module && params.module !== 'ALL') query.set('module', params.module);
    if (params.role && params.role !== 'ALL') query.set('role', params.role);
    if (params.status && params.status !== 'ALL') query.set('status', params.status);
    if (params.startDate) query.set('startDate', params.startDate);
    if (params.endDate) query.set('endDate', params.endDate);

    const res = await fetch(`/api/audit-logs?${query.toString()}`, {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      throw new Error(`Gagal memuat audit log: ${res.statusText}`);
    }
    return res.json();
  },

  // 11. Client Activity Logger
  async logActivity(entry: {
    action: string;
    entity?: string;
    entityId?: string;
    details: string;
    userName?: string;
    userNik?: string;
    userRole?: string;
    module?: string;
    ipAddress?: string;
    status?: 'SUCCESS' | 'WARNING' | 'FAILED';
    metadata?: any;
  }): Promise<{ success: boolean }> {
    try {
      const res = await fetch('/api/audit-logs', {
        method: 'POST',
        headers: api.getAuthHeaders(),
        body: JSON.stringify(entry)
      });
      return res.json();
    } catch (e) {
      console.warn('[Audit Logger Warning]', e);
      return { success: false };
    }
  },

  // 12. Public Kiosk Directory (Tanpa Login)
  async getPublicKioskEmployees(): Promise<{
    success: boolean;
    employees: any[];
    projects?: any[];
    officeGeofence?: { name: string; lat: number; lng: number; radiusMeters: number; address?: string };
    todayAttendances?: Record<string, any>;
  }> {
    const res = await fetch('/api/public-kiosk/employees');
    if (!res.ok) {
      throw new Error(`Gagal memuat direktori karyawan kiosk: ${res.statusText}`);
    }
    return res.json();
  },

  // 12b. Fast Enrolled Biometric Gallery (< 80 KB payload)
  async getEnrolledBiometricGallery(): Promise<{
    success: boolean;
    employees: any[];
    count: number;
  }> {
    try {
      const res = await fetch('/api/biometric/gallery');
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && Array.isArray(data.employees)) {
          return data;
        }
      }
    } catch (e) {
      console.warn('Fast biometric gallery endpoint failed, using fallback:', e);
    }
    // Fallback if needed
    const fallback = await api.getPublicKioskEmployees();
    const enrolledOnly = (fallback.employees || []).filter((e: any) => e.hasBiometric || e.biometric?.isEnrolled);
    return {
      success: true,
      employees: enrolledOnly,
      count: enrolledOnly.length
    };
  },

  // 13. Public Kiosk Attendance Submission (Tanpa Login)
  async submitPublicAttendance(record: AttendanceRecord & { proofToken?: string }): Promise<{ success: boolean; record: AttendanceRecord }> {
    const res = await fetch('/api/public-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record)
    });
    if (!res.ok) {
      let errMsg = res.statusText;
      try {
        const errJson = await res.json();
        if (errJson && (errJson.error || errJson.message)) {
          errMsg = errJson.error || errJson.message;
        }
      } catch (e) {}
      throw new Error(`Gagal mengirim presensi kiosk: ${errMsg || `Status ${res.status}`}`);
    }
    const data = await res.json();
    if (!data || data.success !== true || !data.record?.id) {
      throw new Error(data?.error || 'Respons server tidak valid: presensi kiosk belum tersimpan di database.');
    }
    return data;
  },

  // 14. WhatsApp Baileys Gateway & Logs
  async getWaStatus(): Promise<{
    success: boolean;
    online: boolean;
    gatewayUrl?: string;
    clientInfo?: { pushname?: string; phone?: string } | null;
    clientState?: string;
    hasQr?: boolean;
    qrDataUrl?: string | null;
    error?: string;
  }> {
    const res = await fetch('/api/wa/status', { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat status WhatsApp`);
    return res.json();
  },

  async restartWaGateway(): Promise<{ success: boolean; message?: string; error?: string }> {
    const res = await fetch('/api/wa/restart', {
      method: 'POST',
      headers: api.getAuthHeaders()
    });
    return res.json();
  },

  async logoutWaGateway(): Promise<{ success: boolean; message?: string; error?: string }> {
    const res = await fetch('/api/wa/logout', {
      method: 'POST',
      headers: api.getAuthHeaders()
    });
    return res.json();
  },

  async getWaLogs(limit: number = 30): Promise<{ success: boolean; logs: WaNotificationLog[] }> {
    const res = await fetch(`/api/wa/logs?limit=${limit}`, { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat riwayat notifikasi`);
    return res.json();
  },

  async getWaOptIns(): Promise<{ success: boolean; optIns: WaOptInRecord[]; count: number }> {
    const res = await fetch('/api/wa/opt-ins', {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat daftar nomor WA terverifikasi`);
    return res.json();
  },

  async toggleWaOptIn(phone: string, isActive: boolean, manualOverride?: boolean): Promise<{ success: boolean; result: any }> {
    const res = await fetch('/api/wa/opt-ins/toggle', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ phone, isActive, manualOverride })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal mengubah preferensi WA`);
    return res.json();
  },

  async bulkToggleWaOptIns(phones: string[] | 'ALL', isActive: boolean, manualOverride?: boolean): Promise<{ success: boolean; result: any }> {
    const res = await fetch('/api/wa/opt-ins/bulk-toggle', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ phones, isActive, manualOverride })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal mengubah preferensi masal WA`);
    return res.json();
  },

  async sendTestWa(phone: string, message?: string, force?: boolean): Promise<{ success: boolean; message?: string; error?: string }> {
    const res = await fetch('/api/wa/test', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ phone, message, force })
    });
    return res.json();
  },

  async blastUnrecordedWa(date?: string): Promise<{
    success: boolean;
    targetDate: string;
    totalTargeted: number;
    sentCount: number;
    failedCount: number;
    details: Array<{ id: string; name: string; phone: string; status: string; error?: string }>;
  }> {
    const res = await fetch('/api/wa/blast-unrecorded', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ date })
    });
    return res.json();
  },

  // 15. Email SMTP (Gmail) Configuration, Test & Logs
  async getEmailStatus(): Promise<{
    success: boolean;
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    user: string;
    fromName: string;
    fromEmail: string;
    verified: boolean;
    statusMessage?: string;
  }> {
    const res = await fetch('/api/email/status', { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal membaca status SMTP`);
    return res.json();
  },

  async verifySmtp(config: Partial<SmtpConfig>): Promise<{ success: boolean; message?: string; error?: string }> {
    const res = await fetch('/api/email/verify', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(config)
    });
    return res.json();
  },

  async sendTestEmail(to: string, customConfig?: Partial<SmtpConfig>): Promise<{ success: boolean; message?: string; error?: string; messageId?: string }> {
    const res = await fetch('/api/email/test', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ to, customConfig })
    });
    return res.json();
  },

  async getEmailLogs(limit: number = 30): Promise<{ success: boolean; logs: EmailNotificationLog[] }> {
    const res = await fetch(`/api/email/logs?limit=${limit}`, { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat riwayat email`);
    return res.json();
  },

  async blastUnrecordedEmail(date?: string): Promise<{
    success: boolean;
    targetDate: string;
    totalTargeted: number;
    sentCount: number;
    failedCount: number;
    details: Array<{ id: string; name: string; email: string; status: string; error?: string }>;
  }> {
    const res = await fetch('/api/email/blast-unrecorded', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ date })
    });
    return res.json();
  },

  async getWorkCalendar(year: number = 2026): Promise<{ success: boolean; calendar?: AnnualWorkCalendarConfig; config?: AnnualWorkCalendarConfig }> {
    const res = await fetch(`/api/work-calendar?year=${year}`, {
      headers: api.getAuthHeaders()
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat kalender kerja`);
    return res.json();
  },

  async saveWorkCalendar(config: AnnualWorkCalendarConfig): Promise<{ success: boolean; calendar?: AnnualWorkCalendarConfig; config?: AnnualWorkCalendarConfig }> {
    const res = await fetch('/api/work-calendar', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(config)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal menyimpan kalender kerja`);
    return res.json();
  },

  async toggleWorkPeriodAttendance(periodId: string, open: boolean): Promise<{ success: boolean; calendar?: AnnualWorkCalendarConfig; config?: AnnualWorkCalendarConfig }> {
    const res = await fetch(`/api/work-calendar/period/${encodeURIComponent(periodId)}/toggle`, {
      method: 'PUT',
      headers: api.getAuthHeaders(),
      body: JSON.stringify({ open })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal mengubah status periode presensi`);
    return res.json();
  },

  // =========================================================================
  // CASUAL WORKER ATTENDANCE (PRESENSI TUKANG LAPANGAN)
  // =========================================================================
  async getCasualWorkers(projectId?: string): Promise<{ success: boolean; workers: CasualWorker[]; count: number }> {
    const url = projectId ? `/api/casual-workers?projectId=${encodeURIComponent(projectId)}` : '/api/casual-workers';
    const res = await fetch(url, { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat daftar tukang proyek`);
    return res.json();
  },

  async saveCasualWorker(worker: Partial<CasualWorker>): Promise<{ success: boolean; worker?: CasualWorker; error?: string }> {
    const res = await fetch('/api/casual-workers', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(worker)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal menyimpan data tukang`);
    return res.json();
  },

  async getCasualAttendances(params?: { projectId?: string; date?: string; startDate?: string; endDate?: string }): Promise<{ success: boolean; attendances: CasualWorkerAttendance[]; count: number }> {
    const searchParams = new URLSearchParams();
    if (params?.projectId) searchParams.set('projectId', params.projectId);
    if (params?.date) searchParams.set('date', params.date);
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);

    const queryStr = searchParams.toString() ? `?${searchParams.toString()}` : '';
    const res = await fetch(`/api/casual-attendances${queryStr}`, { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat riwayat presensi tukang`);
    return res.json();
  },

  async saveCasualAttendance(record: Partial<CasualWorkerAttendance>): Promise<{ success: boolean; attendance?: CasualWorkerAttendance; error?: string }> {
    const res = await fetch('/api/casual-attendances', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(record)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal menyimpan presensi tukang`);
    return res.json();
  },

  async deleteCasualAttendance(id: string): Promise<{ success: boolean }> {
    let res = await fetch(`/api/casual-attendances/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: api.getAuthHeaders()
    });
    if (!res.ok) {
      res = await fetch('/api/casual-attendances/delete', {
        method: 'POST',
        headers: api.getAuthHeaders(),
        body: JSON.stringify({ id })
      });
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errorMsg = data?.error ? `HTTP ${res.status}: ${data.error}` : `HTTP ${res.status}: Gagal menghapus presensi tukang`;
      throw new Error(errorMsg);
    }
    return data || { success: true };
  },

  // 16. UAT Checklist & Sign-Off (HR Manager Only)
  async getUatSignoff(): Promise<{
    success: boolean;
    signoff: {
      id: string;
      bypassApproved: boolean;
      checkedIds: string[];
      finalDecision: string;
      signedBy: string;
      notes: string;
      updatedAt: string | null;
      autoPassDeadline?: string;
      isAutoPassed?: boolean;
    };
  }> {
    const res = await fetch('/api/uat-signoff', { headers: api.getAuthHeaders() });
    if (!res.ok) throw new Error(`Gagal memuat status UAT: ${res.statusText}`);
    return res.json();
  },

  async saveUatSignoff(payload: {
    bypassApproved: boolean;
    checkedIds: string[];
    finalDecision: string;
    signedBy?: string;
    notes?: string;
  }): Promise<{ success: boolean; signoff: any }> {
    const res = await fetch('/api/uat-signoff', {
      method: 'POST',
      headers: api.getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Gagal menyimpan pengesahan UAT: ${res.statusText}`);
    return data;
  }
};
