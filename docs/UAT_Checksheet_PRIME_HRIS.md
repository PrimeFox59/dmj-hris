# LEMBAR PENGUJIAN PENERIMAAN PENGGUNA (USER ACCEPTANCE TESTING - UAT)
## PRIME HRIS ENTERPRISE SYSTEM

---

### I. INFORMASI UMUM PENGUJIAN

| Parameter | Keterangan |
|:---|:---|
| **Nama Sistem** | PRIME HRIS Enterprise System |
| **Rilis / Status** | Production Release (November 2026) |
| **Production URL** | [https://hris.primeprojectx.net](https://hris.primeprojectx.net) |
| **Infrastruktur Server** | Production Edge Server (SQLite WAL + Real-Time WebSocket/SSE) & Enterprise Cloud Hub |
| **Tanggal Pengujian** | 26 November 2026 |
| **Lead Architect / TPM** | Galih Primananda |
| **Metode Pengujian** | Functional Black-Box & End-to-End (E2E) Lintas Role (`superuser`, `hr`, `finance`, `staff`/PM) |

---

### II. TUJUAN & RUANG LINGKUP PENGUJIAN

Pengujian ini memverifikasi seluruh modul aktif pada aplikasi **PRIME HRIS Enterprise** sesuai kondisi produksi terkini:
1. **Autentikasi, RBAC & Dashboard Terpadu:** Keamanan akses lintas role (`superuser`, `hr`, `admin`, `finance`, `staff`/PM) dan analitik ECharts.
2. **Terminal Kiosk 1:N Biometrik & Presensi Kamera Geofence:** Validasi GPS wajib aktif, geofence kantor/proyek, anti-duplikasi submit, mode WFO/WFH/Dinas Luar, dan riwayat presensi real-time.
3. **HR Room & Analitik Kepatuhan:** Pemantauan tren presensi dan inspeksi kartu detail bukti foto presensi.
4. **Pusat Approval & Gantt Chart Cuti:** Alur persetujuan berjenjang (PM $\rightarrow$ HR/Finance) dan visualisasi jadwal cuti serta ekspor Excel.
5. **Presensi Tukang Lapangan, Manajemen Proyek & Master Karyawan:** Pengelolaan personel, koordinat proyek, dan pendaftaran biometrik 4 pose.
6. **Payroll, Kalender Kerja & Setting System:** Kalkulasi penggajian per proyek, proteksi akses slip gaji staff (10 menit), kalender kerja, serta konfigurasi WhatsApp Bot & SMTP Email.
7. **Database & Sync, Audit Trail & Invoice:** Ekspor Excel dengan filter multi-select search user dan urutan Abjad A–Z lalu Tanggal, impor batch Excel, log audit kronologis, serta invoice digital.

---

### III. MATRIKS SKENARIO PENGUJIAN UAT

#### BAGIAN A: AUTENTIKASI, RBAC & DASHBOARD TERPADU

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **A.1** | **Login & Pemisahan Menu Berdasarkan Role (RBAC)** | 1. Login sebagai `staff`, `hr`, `finance`, dan `superuser`.<br>2. Periksa daftar menu pada Sidebar. | Menu yang tampil sesuai hak akses masing-masing role (misal: `staff` hanya melihat portal mandiri/proyek binaan, `hr` melihat HR Room & Data Karyawan, `finance` melihat Payroll & Invoice, `superuser` melihat seluruh modul). | | `[ ] PASS`<br>`[ ] FAIL` |
| **A.2** | **Dashboard Terpadu & Portal Kinerja Saya** | 1. Buka tab Dashboard (`dashboard`).<br>2. Periksa grafik ECharts, kalender kehadiran (`AttendanceCalendarModal`), dan ringkasan performa. | Grafik dan statistik kehadiran tampil akurat tanpa error; pemuatan awal (`/api/bootstrap`) selesai cepat (< 3 detik). | | `[ ] PASS`<br>`[ ] FAIL` |
| **A.3** | **Proteksi Akses Slip Gaji Staff (Jendela 10 Menit)** | 1. Login sebagai `staff` dan buka menu Slip Gaji.<br>2. Ajukan akses buka slip dan setujui dari akun `finance`. | Nominal gaji tersembunyi sebelum disetujui Finance, dan terbuka selama 10 menit setelah di-ACC oleh Finance. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN B: TERMINAL KIOSK 1:N BIOMETRIK (`?tab=kiosk`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **B.1** | **Geofence-First Barrier (Blokir di Luar Radius)** | 1. Buka Kiosk pada perangkat di luar radius geofence resmi.<br>2. Posisikan wajah di depan kamera. | Sistem memblokir presensi, memunculkan peringatan *Di Luar Geofence*, dan mencatat log penolakan ke SQLite. | | `[ ] PASS`<br>`[ ] FAIL` |
| **B.2** | **Presensi Wajah 1:N & Deteksi Masuk/Pulang** | 1. Berada di dalam radius geofence resmi.<br>2. Hadapkan wajah ke kamera Kiosk saat pagi dan sore hari. | Wajah dikenali otomatis, presensi pertama tercatat sebagai **Masuk**, presensi kedua tercatat sebagai **Pulang**, disertai watermark digital dan auto-reset standby. | | `[ ] PASS`<br>`[ ] FAIL` |
| **B.3** | **Pencarian Karyawan Manual (Fallback)** | 1. Klik pencarian karyawan manual di Kiosk.<br>2. Pilih nama karyawan dan ambil foto di dalam area geofence. | Foto terambil dengan watermark dan data kehadiran tersimpan ke SQLite. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN C: PRESENSI KAMERA & GEOFENCE (`attendance`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **C.1** | **Validasi Wajib GPS Aktif & Mode WFO/WFH/Dinas Luar** | 1. Uji tombol presensi saat GPS belum terkunci.<br>2. Uji mode **WFO** (dalam & luar radius) dan **DINAS_LUAR** (isi tujuan, klien, keperluan). | Presensi ditolak jika GPS belum terkunci; WFO di luar radius mewajibkan alasan & berstatus `PENDING`; Dinas Luar tercatat dengan status `DINAS_LUAR_PENDING`. | | `[ ] PASS`<br>`[ ] FAIL` |
| **C.2** | **Proteksi Anti-Duplikasi Submit (Submit Lock & Deduplikasi)** | 1. Ambil foto presensi dan tekan tombol *"Kirim Absen"* berulang kali secara cepat. | Tombol langsung terkunci dengan indikator *"Mengirim Presensi..."*; backend hanya mencatat 1 transaksi dan 1 log audit (tidak terjadi pengulangan `CHECKOUT_PULANG`). | | `[ ] PASS`<br>`[ ] FAIL` |
| **C.3** | **Riwayat Log Presensi Terkini & Modal Foto Watermark** | 1. Periksa tabel *Riwayat Log Presensi Terkini* dan gunakan kolom pencarian (ID login/nama/tanggal).<br>2. Klik ikon foto masuk/pulang. | Data hari berjalan langsung muncul di urutan teratas; modal bukti foto tampil dengan watermark dan rincian lengkap. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN D: HR ROOM & PUSAT APPROVAL / GANTT CHART CUTI (`hr_room`, `approvals`, `leave_gantt`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **D.1** | **HR Room & Kartu Detail Bukti Foto Presensi** | 1. Buka tab **HR Room**.<br>2. Periksa grafik analitik ECharts dan klik salah satu rekaman foto presensi karyawan. | Grafik tren tampil normal; modal bukti foto menampilkan kartu rincian yang rapi dan sejajar (Tipe Presensi, Karyawan, Jarak Geofence, Work Hour, Lokasi, Proyek, Status Biometrik, Catatan). | | `[ ] PASS`<br>`[ ] FAIL` |
| **D.2** | **Alur Pengajuan & Otorisasi Berjenjang** | 1. Ajukan tiket Cuti/Izin/Sakit/Koreksi Absensi dari akun karyawan.<br>2. Lakukan approval berjenjang oleh PM dan HR/Finance. | Status tiket berubah sesuai tahapan otorisasi, notifikasi real-time terkirim, dan data absensi/kuota cuti otomatis tersinkronisasi. | | `[ ] PASS`<br>`[ ] FAIL` |
| **D.3** | **Gantt Chart Jadwal Cuti & Export Excel** | 1. Buka sub-tab **Gantt Chart Cuti**.<br>2. Filter karyawan/proyek dan klik **Export ke Excel (.xlsx)**. | Timeline Plan vs Aktual tampil sesuai rentang bulan/tahun, deteksi overlap berfungsi, dan file `.xlsx` terunduh rapi. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN E: PRESENSI TUKANG LAPANGAN, PROYEK & MASTER KARYAWAN (`casual_attendance`, `projects`, `users`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **E.1** | **Presensi Harian Tukang Lapangan & Export CSV** | 1. Buka menu **Presensi Tukang Lapangan**.<br>2. Catat kehadiran pekerja harian dengan foto lokasi proyek dan klik Export CSV. | Data kehadiran tukang tersimpan per proyek/tanggal dan file CSV harian berhasil diunduh. | | `[ ] PASS`<br>`[ ] FAIL` |
| **E.2** | **Manajemen Proyek & Geofence Multi-Site** | 1. Buka **Manajemen Proyek & Site**.<br>2. Tambah/ubah koordinat geofence proyek, radius, serta jadwal jam kerja site. | Perubahan koordinat & jadwal kerja langsung berlaku pada validasi presensi karyawan yang ditugaskan di proyek tersebut. | | `[ ] PASS`<br>`[ ] FAIL` |
| **E.3** | **Master Data Karyawan, Filter Excel & Biometrik 4 Pose** | 1. Buka **Master Data Karyawan**.<br>2. Uji filter kolom Excel (`ExcelColumnFilter`) dan modal pendaftaran biometrik 4 pose (`front`, `right`, `left`, `smile`). | Filter kolom berfungsi akurat; enrollment 4 pose tersimpan dan status biometrik karyawan berubah menjadi terdaftar. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN F: PAYROLL, KALENDER KERJA, SETTING SYSTEM & INVOICE (`payroll`, `work_calendar`, `system_settings`, `invoice`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **F.1** | **Kalkulasi Payroll, Filter Proyek & Export CSV** | 1. Buka tab **Payroll & Proyek**.<br>2. Filter periode & proyek, periksa kalkulasi potongan/tunjangan, lalu klik Export CSV & Cetak Slip. | Nilai gaji bersih, potongan, dan komponen tunjangan terhitung akurat; CSV dan tampilan cetak slip gaji berfungsi baik. | | `[ ] PASS`<br>`[ ] FAIL` |
| **F.2** | **Kalender Kerja & Cut-Off Presensi** | 1. Buka **Kalender Kerja & Cut-Off**.<br>2. Atur hari libur mingguan/nasional dan tanggal cut-off. | Konfigurasi tersimpan dan langsung menjadi acuan perhitungan hari kerja serta periode payroll/absensi. | | `[ ] PASS`<br>`[ ] FAIL` |
| **F.3** | **Setting System (WhatsApp Bot & SMTP Email) & Invoice** | 1. Buka **Setting System** dan uji konfigurasi WA Gateway / SMTP Email.<br>2. Buka tab **Invoice & Tagihan Resmi** (Finance/Superuser). | Pengaturan gateway tersimpan tanpa error; halaman Invoice tampil lengkap dengan verifikasi QR. | | `[ ] PASS`<br>`[ ] FAIL` |

---

#### BAGIAN G: DATABASE & SYNC, AUDIT TRAIL & PERFORMA (`database_mgmt`, `audit`)

| ID | Skenario Pengujian | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status |
|:---:|:---|:---|:---|:---|:---:|
| **G.1** | **Filter Multi-Select Search User & Export Excel Terurut** | 1. Buka **Database & Sync** $\rightarrow$ pilih **Log Presensi**.<br>2. Tentukan rentang tanggal, lalu cari & pilih beberapa user melalui **Filter User Tertentu (Multi-Select Search)**.<br>3. Klik **Unduh Data Terpilih (.xlsx)**. | Hanya data user terpilih yang terunduh; baris di dalam Excel terurut berdasarkan **Abjad Nama Karyawan (A–Z)** terlebih dahulu, lalu urut **Tanggal (Ascending)**. | | `[ ] PASS`<br>`[ ] FAIL` |
| **G.2** | **Impor Batch Excel, Vacuum & Backup SQLite** | 1. Unduh template kosong Excel, isi data uji, lalu unggah di panel Impor Batch.<br>2. Uji tombol optimasi database (Vacuum) dan backup `.sqlite`. | Pratinjau menampilkan jumlah baris valid/update/insert sebelum disimpan; impor dan backup `.sqlite` berhasil tanpa error. | | `[ ] PASS`<br>`[ ] FAIL` |
| **G.3** | **Audit Trail & Log Aktivitas + Export CSV** | 1. Buka tab **Audit Trail & Log**.<br>2. Uji filter pencarian, modul, role, status, dan rentang tanggal, lalu klik Export CSV. | Seluruh event sistem tercatat kronologis dengan IP address dan detail akurat; file CSV audit trail berhasil diunduh. | | `[ ] PASS`<br>`[ ] FAIL` |

---

### IV. REKAPITULASI HASIL PENGUJIAN

| Kategori Pengujian | Total Skenario | Lulus (PASS) | Gagal (FAIL) | Catatan |
|:---|:---:|:---:|:---:|:---|
| **Bagian A: Autentikasi, RBAC & Dashboard** | 3 | | | |
| **Bagian B: Terminal Kiosk 1:N Biometrik** | 3 | | | |
| **Bagian C: Presensi Kamera & Geofence** | 3 | | | |
| **Bagian D: HR Room, Approval & Gantt Cuti** | 3 | | | |
| **Bagian E: Tukang Lapangan, Proyek & Karyawan** | 3 | | | |
| **Bagian F: Payroll, Kalender, Setting & Invoice** | 3 | | | |
| **Bagian G: Database & Sync, Audit Trail** | 3 | | | |
| **TOTAL KESELURUHAN** | **21** | | | |

**Tingkat Kelulusan (Pass Rate):** `....... %`

---

### V. RINGKASAN EVALUASI & STATUS PENERIMAAN SISTEM

Berdasarkan hasil pengujian penerimaan pengguna (*User Acceptance Testing*) terhadap kondisi aktual sistem **PRIME HRIS Enterprise**:

- [ ] **DITERIMA PENUH (ACCEPTED)** — Seluruh modul dan skenario pengujian berfungsi sesuai spesifikasi operasional produksi.
- [ ] **DITERIMA DENGAN CATATAN (ACCEPTED WITH NOTES)** — Sistem siap digunakan dengan catatan penyempurnaan minor terlampir.
- [ ] **PERLU PERBAIKAN (NEEDS REVISION)** — Terdapat temuan fungsional kritikal yang perlu ditindaklanjuti sebelum rilis penuh.

#### Catatan Evaluasi Teknis & Operasional:
```text
____________________________________________________________________________________________________
____________________________________________________________________________________________________
____________________________________________________________________________________________________
```
