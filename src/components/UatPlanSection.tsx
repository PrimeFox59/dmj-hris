import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Printer,
  Save,
  ShieldCheck,
  Zap,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { Employee } from '../types';
import { api } from '../services/api';

interface UatScenario {
  id: string;
  title: string;
  steps: string;
  expected: string;
}

interface UatTaskGroup {
  id: string;
  title: string;
  roles: string;
  estimate: string;
  items: UatScenario[];
}

const UAT_TASKS: UatTaskGroup[] = [
  {
    id: 'task-1',
    title: 'Task 1: Autentikasi, RBAC & Navigasi Multi-Role',
    roles: 'superuser, hr, finance, staff',
    estimate: '20 menit',
    items: [
      { id: 'UAT-1.1', title: 'Login valid & invalid', steps: '1. Buka halaman login. 2. Masukkan kredensial salah -> Submit. 3. Masukkan kredensial valid -> Submit.', expected: 'Password salah ditolak dengan pesan error jelas; login valid masuk ke dashboard sesuai role' },
      { id: 'UAT-1.2', title: 'Navigasi role staff', steps: 'Login sebagai staff -> cek Sidebar, Top Nav, dan Mobile Bottom Nav.', expected: 'Hanya tampil menu personal (Kinerja, Presensi, Pengajuan, Slip Gaji, Profil); menu admin/database tidak muncul' },
      { id: 'UAT-1.3', title: 'Navigasi role hr', steps: 'Login sebagai hr -> cek Sidebar & Top Nav.', expected: 'Tampil: Dashboard SDM, HR Room, Presensi, Approval SDM, Proyek & Site, Data Karyawan, Payroll & Proyek, Kalender Kerja, Setting, Audit Log, Invoice & UAT' },
      { id: 'UAT-1.4', title: 'Navigasi role finance', steps: 'Login sebagai finance -> cek Sidebar & Top Nav.', expected: 'Tampil: Dashboard Keuangan, Payroll, Data Gaji, Biaya Proyek, Approval, Database, Invoice (tanpa tab UAT), Rekap Presensi, Audit Log' },
      { id: 'UAT-1.5', title: 'Navigasi role superuser', steps: 'Login sebagai superuser -> cek seluruh menu.', expected: 'Akses penuh ke seluruh modul & tab' },
      { id: 'UAT-1.6', title: 'Proteksi rute langsung', steps: 'Coba akses tab admin/database saat login sebagai staff.', expected: 'Akses ditolak / otomatis dialihkan ke portal aman sesuai role' },
      { id: 'UAT-1.7', title: 'Logout & sesi persisten', steps: 'Refresh browser saat login -> lalu klik Logout.', expected: 'Sesi tetap aktif saat refresh; setelah logout token terhapus dan kembali ke halaman login' }
    ]
  },
  {
    id: 'task-2',
    title: 'Task 2: Presensi Kamera, Biometrik, Kiosk, Geofencing & Guard Sesi',
    roles: 'staff, hr',
    estimate: '40 menit',
    items: [
      { id: 'UAT-2.1', title: 'Absen Masuk (IN) Normal', steps: 'Login staff -> klik ABSEN MASUK (IN) -> izinkan kamera & GPS -> verifikasi biometrik -> Submit.', expected: 'Kamera terbuka, foto & koordinat/IP tercatat, status hari ini berubah menjadi sudah Check-In' },
      { id: 'UAT-2.2', title: 'Absen Pulang (OUT) Normal', steps: 'Login staff yang sudah Check-In -> klik ABSEN PULANG (OUT) -> ambil foto -> Submit.', expected: 'Check-Out tercatat, total jam kerja (Work Hour) terhitung otomatis' },
      { id: 'UAT-2.3', title: 'Guard Pulang Tanpa Masuk', steps: 'Login staff yang belum Check-In hari ini -> klik ABSEN PULANG (OUT).', expected: 'Kamera diblokir; muncul pop-up Belum Ada Absen Masuk Hari Ini dengan tombol Ajukan Absen Mandiri (Masuk)' },
      { id: 'UAT-2.4', title: 'Guard Masuk Saat Kemarin Belum Pulang', steps: 'Login staff yang kemarin Check-In tapi belum Check-Out -> klik ABSEN MASUK (IN).', expected: 'Kamera diblokir; muncul pop-up Sesi Sebelumnya Belum Absen Pulang dengan tombol Absen Pulang Sekarang & Ajukan Absen Mandiri' },
      { id: 'UAT-2.5', title: 'Aksi "Absen Pulang Sekarang" dari Guard', steps: 'Pada pop-up UAT-2.4, klik Absen Pulang Sekarang.', expected: 'Pop-up tertutup dan langsung membuka kamera ABSEN PULANG (OUT) untuk menutup sesi kemarin' },
      { id: 'UAT-2.6', title: 'Pengecualian Hari Libur', steps: 'Pastikan kemarin hari libur (tanpa checkInTime) -> klik ABSEN MASUK (IN) hari ini.', expected: 'Tidak terblokir oleh guard sesi sebelumnya; kamera Check-In terbuka normal' },
      { id: 'UAT-2.7', title: 'Auto-Popup Record "Tidak Absen Masuk"', steps: 'Login staff dengan record !checkInTime && checkOutTime -> buka tab Presensi Kamera.', expected: 'Pop-up Belum Ada Absen Masuk Hari Ini langsung muncul otomatis saat halaman dimuat' },
      { id: 'UAT-2.8', title: 'Deep-Link Autofill Form Koreksi', steps: 'Klik Ajukan Absen Mandiri dari pop-up guard (UAT-2.3/2.4/2.7).', expected: 'Berpindah ke tab Approval & langsung membuka Formulir Koreksi Absensi Mandiri dengan Tanggal & Bagian ter-autofill' },
      { id: 'UAT-2.9', title: 'Validasi Radius / Luar Radius', steps: 'Lakukan presensi di luar radius kantor/site.', expected: 'Indikator Luar Radius tampil akurat sesuai jarak GPS' },
      { id: 'UAT-2.10', title: 'Public Kiosk Mode (Tanpa Login)', steps: 'Buka URL ?tab=kiosk atau ?mode=presensi -> pilih Masuk/Pulang -> arahkan wajah ke kamera (1:N Biometric) -> GPS aktif.', expected: 'Wajah terdeteksi otomatis (<5 detik), presensi tercatat, layar konfirmasi tampil lalu auto-reset ke mode siap Kiosk' }
    ]
  },
  {
    id: 'task-3',
    title: 'Task 3: Pusat Approval & Formulir Koreksi Absensi Mandiri',
    roles: 'staff, PM, hr',
    estimate: '25 menit',
    items: [
      { id: 'UAT-3.1', title: 'Rute Approver Otomatis', steps: 'Buka Formulir Koreksi Absensi Mandiri sebagai (a) Staf tanpa proyek, (b) Staf dengan proyek.', expected: '(a) Rute tampil HR Manager Saja; (b) Rute tampil PM & HR' },
      { id: 'UAT-3.2', title: 'Submit Koreksi Absensi', steps: 'Pilih tanggal, jam masuk/pulang, kategori alasan, kronologi, upload foto bukti -> Submit.', expected: 'Validasi field wajib berjalan; pengajuan tersimpan dengan status PENDING' },
      { id: 'UAT-3.3', title: 'Pengajuan Cuti / Izin', steps: 'Buat pengajuan Cuti Tahunan / Sakit / Izin -> pilih rentang tanggal -> Submit.', expected: 'Kuota cuti terhitung benar, pengajuan masuk ke daftar antrean' },
      { id: 'UAT-3.4', title: 'Approve oleh PM / HR', steps: 'Login sebagai PM / HR -> buka Pusat Approval -> klik Approve.', expected: 'Status berubah APPROVED; data presensi/cuti karyawan otomatis tersinkron' },
      { id: 'UAT-3.5', title: 'Reject / Minta Revisi', steps: 'Klik Reject atau Minta Revisi dengan mengisi alasan.', expected: 'Status berubah sesuai aksi dan catatan tampil di riwayat pemohon' },
      { id: 'UAT-3.6', title: 'Leave Gantt Chart', steps: 'Buka sub-tab Gantt / Jadwal Cuti.', expected: 'Jadwal cuti karyawan tampil rapi sesuai tanggal' }
    ]
  },
  {
    id: 'task-4',
    title: 'Task 4: Master Karyawan, Proyek & Kalender Kerja',
    roles: 'hr, superuser',
    estimate: '20 menit',
    items: [
      { id: 'UAT-4.1', title: 'CRUD Master Karyawan', steps: 'Buka Data Karyawan -> tambah/edit karyawan (NIK, departemen, role, penugasan proyek) -> Simpan.', expected: 'Data tersimpan ke SQLite dan langsung tampil di tabel tanpa error' },
      { id: 'UAT-4.2', title: 'Manajemen Proyek & Site', steps: 'Buka Proyek & Site -> edit jam kerja site, radius GPS, atau alokasi teknisi -> Simpan.', expected: 'Perubahan langsung memengaruhi validasi presensi teknisi di proyek tersebut' },
      { id: 'UAT-4.3', title: 'Kalender Kerja & Cut-off', steps: 'Buka Kalender Kerja -> atur tanggal libur nasional/mingguan & tanggal cut-off -> Simpan.', expected: 'Tanggal cut-off terbaca konsisten di header periode Payroll' }
    ]
  },
  {
    id: 'task-5',
    title: 'Task 5: Payroll, Cost Accounting & Pembatasan Privasi Gaji HR',
    roles: 'hr, finance, superuser',
    estimate: '30 menit',
    items: [
      { id: 'UAT-5.1', title: 'Akses Menu Payroll oleh HR', steps: 'Login sebagai hr -> klik menu Payroll & Proyek di Sidebar.', expected: 'Halaman Payroll terbuka; HR dapat melihat daftar karyawan, kehadiran, cuti, dan status audit' },
      { id: 'UAT-5.2', title: 'Sensor Nominal Gaji Terkunci (HR)', steps: 'Login sebagai hr -> periksa kartu ringkasan, tabel Rekap Gaji, Alokasi Proyek, EAC, dan Modal Slip.', expected: 'Seluruh nominal uang tersensor (Rp •••••••); tidak ada tombol ikon mata Buka Nilai' },
      { id: 'UAT-5.3', title: 'Blokir Editor Struktur Gaji (HR)', steps: 'Login sebagai hr -> periksa kolom AKSI pada setiap baris karyawan.', expected: 'Tombol pensil Atur Struktur Gaji tidak muncul; modal editor gaji tidak bisa dibuka oleh HR' },
      { id: 'UAT-5.4', title: 'Akses Penuh Finance / Superuser', steps: 'Login sebagai finance atau superuser -> buka Payroll.', expected: 'Tombol Buka Nilai berfungsi membuka/menutup sensor; tombol Atur Struktur Gaji dapat menyimpan perubahan gaji' },
      { id: 'UAT-5.5', title: 'Filter Proyek & Periode', steps: 'Ubah filter bulan/tahun dan dropdown proyek.', expected: 'Data rekap presensi, jumlah hari kerja, dan daftar karyawan terfilter akurat' }
    ]
  },
  {
    id: 'task-6',
    title: 'Task 6: Database (Export/Import), Audit Trail, SMTP, PWA & WA Gateway',
    roles: 'superuser, finance, hr',
    estimate: '30 menit',
    items: [
      { id: 'UAT-6.1', title: 'Export Excel / CSV', steps: 'Buka Database & Sync -> pilih rentang tanggal -> klik Export.', expected: 'File terunduh dengan format valid dan data sesuai rentang tanggal' },
      { id: 'UAT-6.2', title: 'Audit Trail & Log', steps: 'Lakukan login / ubah data / approval -> buka menu Audit Log.', expected: 'Seluruh aktivitas tercatat kronologis (waktu, user, tipe aksi, detail)' },
      { id: 'UAT-6.3', title: 'Status WA Bot Gateway', steps: 'Cek tombol/indikator WA BOT di header & Setting System.', expected: 'Status gateway prime-wa (Port 9008) tampil akurat (connected / disconnected)' },
      { id: 'UAT-6.4', title: 'Import Excel & Sinkronisasi', steps: 'Buka Database & Sync -> tab Import -> upload .xlsx/.csv presensi, pilih mode Add/Replace -> pratinjau -> Import.', expected: 'Validasi kolom berjalan, data masuk ke SQLite dan langsung tersinkron di rekap presensi' },
      { id: 'UAT-6.5', title: 'Notifikasi WA, Email SMTP & PWA Push', steps: 'Trigger event approval/reminder ke WA Gateway, uji test Email SMTP Gmail di Setting System, dan aktifkan izin PWA Push.', expected: 'Pesan WA terkirim (log SENT / OPT_IN_REQUIRED akurat), test email SMTP sukses, dan notifikasi PWA Push tampil' }
    ]
  }
];

const ALL_UAT_IDS = UAT_TASKS.flatMap(t => t.items.map(i => i.id));
const LOCAL_STORAGE_KEY = 'prime_hris_uat_signoff_v1';

interface UatPlanSectionProps {
  currentUser?: Employee | null;
  showToast?: (msg: string, type?: 'success' | 'warn' | 'info') => void;
}

export const UatPlanSection: React.FC<UatPlanSectionProps> = ({ currentUser, showToast }) => {
  const [bypassApproved, setBypassApproved] = useState<boolean>(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [finalDecision, setFinalDecision] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [signedBy, setSignedBy] = useState<string>(currentUser?.name || 'HR Manager');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({
    'task-1': true,
    'task-2': true,
    'task-3': true,
    'task-4': true,
    'task-5': true,
    'task-6': true
  });

  useEffect(() => {
    let mounted = true;
    const loadState = async () => {
      try {
        const res = await api.getUatSignoff();
        if (mounted && res?.success && res.signoff) {
          setBypassApproved(Boolean(res.signoff.bypassApproved));
          setCheckedIds(Array.isArray(res.signoff.checkedIds) ? res.signoff.checkedIds : []);
          setFinalDecision(res.signoff.finalDecision || '');
          setNotes(res.signoff.notes || '');
          setSignedBy(res.signoff.signedBy || currentUser?.name || 'HR Manager');
          setUpdatedAt(res.signoff.updatedAt || null);
          return;
        }
      } catch {
        // Fallback ke localStorage jika offline / belum sinkron
      }
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw && mounted) {
          const parsed = JSON.parse(raw);
          setBypassApproved(Boolean(parsed.bypassApproved));
          setCheckedIds(Array.isArray(parsed.checkedIds) ? parsed.checkedIds : []);
          setFinalDecision(parsed.finalDecision || '');
          setNotes(parsed.notes || '');
          setSignedBy(parsed.signedBy || currentUser?.name || 'HR Manager');
          setUpdatedAt(parsed.updatedAt || null);
        }
      } catch {}
    };
    loadState();
    return () => { mounted = false; };
  }, [currentUser?.name]);

  const effectivePassedCount = useMemo(() => {
    if (bypassApproved) return ALL_UAT_IDS.length;
    return checkedIds.length;
  }, [bypassApproved, checkedIds]);

  const toggleItem = (id: string) => {
    if (bypassApproved) return;
    setCheckedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleToggleBypass = (checked: boolean) => {
    setBypassApproved(checked);
    if (checked) {
      setFinalDecision('DISETUJUI LANGSUNG (BYPASS UAT)');
    } else if (finalDecision === 'DISETUJUI LANGSUNG (BYPASS UAT)') {
      setFinalDecision('');
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    const payload = {
      bypassApproved,
      checkedIds: bypassApproved ? ALL_UAT_IDS : checkedIds,
      finalDecision: finalDecision || (bypassApproved ? 'DISETUJUI LANGSUNG (BYPASS UAT)' : ''),
      signedBy: signedBy || currentUser?.name || 'HR Manager',
      notes
    };
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({ ...payload, updatedAt: new Date().toISOString() }));
      const res = await api.saveUatSignoff(payload);
      if (res?.signoff?.updatedAt) {
        setUpdatedAt(res.signoff.updatedAt);
      } else {
        setUpdatedAt(new Date().toISOString());
      }
      showToast?.('Status & Pengesahan UAT berhasil disimpan.', 'success');
    } catch (err: any) {
      showToast?.(err?.message || 'Tersimpan lokal (gagal sinkron ke server).', 'warn');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Resmi UAT */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#18345E] via-[#283C5A] to-[#FF6B00] no-print" />
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pt-1">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md">
                RELEASE FINAL v1.0
              </span>
              <span className="text-xs font-mono-code text-slate-500">PX/DMJ-HRIS/UAT/2026/001-FINAL</span>
            </div>
            <h2 className="text-xl font-black text-[#18345E] tracking-tight">
              USER ACCEPTANCE TESTING (UAT) PLAN — DMJ HRIS
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              PT Prime Infinity Systems (PrimeProjectX) • Klien: PT Dwi Martha Jaya (PT DMJ) • Khusus HR Manager
            </p>
          </div>

          <div className="flex items-center gap-2 no-print">
            <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-right">
              <div className="text-[10px] uppercase font-bold text-slate-500">Progress Checklist</div>
              <div className="text-sm font-black text-[#18345E]">
                {effectivePassedCount} / {ALL_UAT_IDS.length} PASS
              </div>
            </div>
            <button
              onClick={() => window.print()}
              className="px-3.5 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak PDF</span>
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-4 py-2.5 text-xs font-bold text-white bg-[#18345E] hover:bg-[#283C5A] disabled:opacity-60 rounded-xl shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Menyimpan...' : 'Simpan UAT'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Kotak Bypass / Langsung Setujui Semua di Halaman Awal */}
      <div className={`rounded-2xl border-2 p-5 transition-all ${
        bypassApproved
          ? 'bg-emerald-50/90 border-emerald-500 shadow-sm'
          : 'bg-amber-50/70 border-amber-300'
      }`}>
        <div className="flex items-start gap-3">
          <div className="pt-0.5">
            <input
              id="uat-bypass-checkbox"
              type="checkbox"
              checked={bypassApproved}
              onChange={e => handleToggleBypass(e.target.checked)}
              className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
            />
          </div>
          <label htmlFor="uat-bypass-checkbox" className="flex-1 cursor-pointer select-none">
            <div className="flex items-center gap-2 text-sm font-black text-[#18345E]">
              <Zap className="w-4 h-4 text-amber-600" />
              <span>OPSI PERSETUJUAN CEPAT / BYPASS SEMUA UAT (FAST-TRACK APPROVAL)</span>
            </div>
            <p className="text-xs font-semibold text-slate-800 mt-1.5">
              BYPASS &amp; LANGSUNG SETUJUI SEMUA: Manajemen PT Dwi Martha Jaya menyetujui langsung seluruh modul &amp; fitur DMJ HRIS untuk Go-Live / Rilis Produksi.
            </p>
            <p className="text-[11px] italic text-slate-600 mt-1">
              Keterangan: Jika kotak ini dicentang, Anda TIDAK PERLU mencentang checklist skenario UAT lainnya (seluruh item Task 1 s/d Task 6 otomatis dianggap PASS / Disetujui) dan dapat langsung menyimpan pengesahan di bagian bawah.
            </p>
          </label>
        </div>
      </div>

      {/* Daftar Task 1 - Task 6 */}
      <div className="space-y-4">
        {UAT_TASKS.map(task => {
          const isOpen = expandedTasks[task.id] ?? true;
          const taskPassed = bypassApproved
            ? task.items.length
            : task.items.filter(i => checkedIds.includes(i.id)).length;

          return (
            <div key={task.id} className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <button
                type="button"
                onClick={() => setExpandedTasks(prev => ({ ...prev, [task.id]: !isOpen }))}
                className="w-full px-5 py-3.5 bg-slate-50/80 hover:bg-slate-100/80 border-b border-slate-200/80 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  {isOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                  <div>
                    <div className="text-sm font-bold text-[#18345E]">{task.title}</div>
                    <div className="text-[11px] text-slate-500">Role Penguji: {task.roles} • Estimasi: {task.estimate}</div>
                  </div>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                  taskPassed === task.items.length
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}>
                  {taskPassed} / {task.items.length} PASS
                </span>
              </button>

              {isOpen && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#18345E] text-white text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 font-bold w-24">ID</th>
                        <th className="py-2.5 px-3 font-bold w-44">Skenario Uji</th>
                        <th className="py-2.5 px-3 font-bold">Langkah Pengujian</th>
                        <th className="py-2.5 px-3 font-bold">Hasil yang Diharapkan</th>
                        <th className="py-2.5 px-3 font-bold text-center w-28">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {task.items.map(item => {
                        const isChecked = bypassApproved || checkedIds.includes(item.id);
                        return (
                          <tr
                            key={item.id}
                            onClick={() => toggleItem(item.id)}
                            className={`transition-colors ${
                              bypassApproved ? 'bg-emerald-50/30' : 'hover:bg-slate-50/90 cursor-pointer'
                            }`}
                          >
                            <td className="py-3 px-3 font-mono-code font-bold text-[#18345E] align-top">{item.id}</td>
                            <td className="py-3 px-3 font-semibold text-slate-800 align-top">{item.title}</td>
                            <td className="py-3 px-3 text-slate-600 align-top">{item.steps}</td>
                            <td className="py-3 px-3 text-slate-700 align-top">{item.expected}</td>
                            <td className="py-3 px-3 text-center align-top">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                                isChecked
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-50 text-slate-500 border-slate-200'
                              }`}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={bypassApproved}
                                  onChange={() => {}}
                                  className="w-3.5 h-3.5 accent-emerald-600"
                                />
                                {bypassApproved ? 'BYPASS' : 'PASS'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pengesahan & Keputusan Akhir */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#18345E]">
          <ShieldCheck className="w-5 h-5" />
          <h3 className="text-base font-black">Pengesahan &amp; Keputusan Akhir UAT (HR Manager)</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Keputusan Akhir</label>
            <select
              value={finalDecision}
              onChange={e => setFinalDecision(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#18345E]/20"
            >
              <option value="">-- Pilih Keputusan Akhir --</option>
              <option value="DISETUJUI PENUH (UAT)">DISETUJUI PENUH (Seluruh UAT Selesai)</option>
              <option value="DISETUJUI LANGSUNG (BYPASS UAT)">DISETUJUI LANGSUNG (Bypass Semua UAT)</option>
              <option value="DISETUJUI DENGAN CATATAN">DISETUJUI DENGAN CATATAN</option>
              <option value="PERLU PERBAIKAN">PERLU PERBAIKAN (Re-Test)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Nama Pengesah (HR Manager)</label>
            <input
              type="text"
              value={signedBy}
              onChange={e => setSignedBy(e.target.value)}
              placeholder="Nama lengkap HR Manager"
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#18345E]/20"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Catatan / Temuan Tambahan (Opsional)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Catat temuan minor atau keterangan tambahan jika ada..."
            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#18345E]/20"
          />
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ClipboardCheck className="w-4 h-4 text-emerald-600" />
            {updatedAt ? (
              <span>Terakhir disimpan: {new Date(updatedAt).toLocaleString('id-ID')}</span>
            ) : (
              <span>Belum disimpan ke server</span>
            )}
          </div>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-5 py-2.5 text-xs font-bold text-white bg-[#18345E] hover:bg-[#283C5A] disabled:opacity-60 rounded-xl shadow-sm transition-all flex items-center gap-2 cursor-pointer no-print"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isSaving ? 'Menyimpan...' : 'Simpan & Sahkan UAT'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
