import os
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn


def set_cell_shading(cell, color_hex):
    """Apply background color shading to a table cell."""
    shading_xml = f'<w:shd {nsdecls("w")} w:fill="{color_hex}"/>'
    cell._tc.get_or_add_tcPr().append(parse_xml(shading_xml))


def set_cell_margins(cell, top=90, bottom=90, left=130, right=130):
    """Set padding for a cell in dxa (1 pt = 20 dxa)."""
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('top', top), ('bottom', bottom), ('left', left), ('right', right)]:
        node = OxmlElement(f'w:{m}')
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)


def set_table_borders(table, color="CBD5E1", sz="4", val="single"):
    """Apply subtle horizontal borders to table."""
    tblPr = table._tbl.tblPr
    borders_xml = f'''
    <w:tblBorders {nsdecls("w")}>
        <w:top w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/>
        <w:left w:val="none"/>
        <w:bottom w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/>
        <w:right w:val="none"/>
        <w:insideH w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/>
        <w:insideV w:val="none"/>
    </w:tblBorders>
    '''
    tblPr.append(parse_xml(borders_xml))


def add_page_number_fields(run):
    """Insert dynamic PAGE / NUMPAGES fields in Word footer."""
    fld_char1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instr_text = parse_xml(r'<w:instrText %s xml:space="preserve"> PAGE </w:instrText>' % nsdecls('w'))
    fld_char2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fld_char3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fld_char1)
    run._r.append(instr_text)
    run._r.append(fld_char2)
    run._r.append(fld_char3)


def add_numpages_fields(run):
    fld_char1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instr_text = parse_xml(r'<w:instrText %s xml:space="preserve"> NUMPAGES </w:instrText>' % nsdecls('w'))
    fld_char2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fld_char3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fld_char1)
    run._r.append(instr_text)
    run._r.append(fld_char2)
    run._r.append(fld_char3)


def configure_footer(doc, color_muted):
    """Configure canonical Prime Projectx footer with top border and dynamic pagination."""
    for section in doc.sections:
        footer = section.footer
        p_foot = footer.paragraphs[0]
        p_foot.paragraph_format.space_before = Pt(4)
        p_foot.paragraph_format.space_after = Pt(0)

        pPr = p_foot._p.get_or_add_pPr()
        pBdr = parse_xml(f'<w:pBdr {nsdecls("w")}><w:top w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr>')
        pPr.append(pBdr)

        # Tab stop at right margin (6.97 in for A4 with 0.65 in margins)
        tabs = parse_xml(f'<w:tabs {nsdecls("w")}><w:tab w:val="right" w:pos="10036"/></w:tabs>')
        pPr.append(tabs)

        r_left = p_foot.add_run("Prime Projectx (https://primeprojectx.net)  |  PRIME HRIS Enterprise UAT Verification\tPage ")
        r_left.font.name = 'Segoe UI'
        r_left.font.size = Pt(7.5)
        r_left.font.color.rgb = color_muted

        r_pg = p_foot.add_run()
        r_pg.font.name = 'Segoe UI'
        r_pg.font.size = Pt(7.5)
        r_pg.font.color.rgb = color_muted
        add_page_number_fields(r_pg)

        r_of = p_foot.add_run(" of ")
        r_of.font.name = 'Segoe UI'
        r_of.font.size = Pt(7.5)
        r_of.font.color.rgb = color_muted

        r_num = p_foot.add_run()
        r_num.font.name = 'Segoe UI'
        r_num.font.size = Pt(7.5)
        r_num.font.color.rgb = color_muted
        add_numpages_fields(r_num)


def create_uat_document():
    doc = Document()

    for section in doc.sections:
        section.page_width = Inches(8.27)
        section.page_height = Inches(11.69)
        section.top_margin = Inches(0.6)
        section.bottom_margin = Inches(0.6)
        section.left_margin = Inches(0.65)
        section.right_margin = Inches(0.65)

    COLOR_PRIMARY = RGBColor(24, 52, 94)    # #18345E Deep Navy
    COLOR_SECONDARY = RGBColor(40, 60, 90)  # #283C5A Slate Navy
    COLOR_ACCENT = RGBColor(255, 107, 0)    # #FF6B00 Prime Orange
    COLOR_TEXT = RGBColor(34, 38, 42)       # #22262A Charcoal
    COLOR_MUTED = RGBColor(75, 85, 99)      # #4B5563 Slate Muted

    normal_style = doc.styles['Normal']
    normal_style.font.name = 'Segoe UI'
    normal_style.font.size = Pt(9)
    normal_style.font.color.rgb = COLOR_TEXT

    configure_footer(doc, COLOR_MUTED)

    # Header & Title
    p_header = doc.add_paragraph()
    p_header.paragraph_format.space_before = Pt(0)
    p_header.paragraph_format.space_after = Pt(2)
    run_badge = p_header.add_run("PRIME HRIS ENTERPRISE  •  USER ACCEPTANCE TESTING (UAT) CHECKSHEET")
    run_badge.font.size = Pt(8.5)
    run_badge.font.bold = True
    run_badge.font.color.rgb = COLOR_ACCENT

    p_title = doc.add_paragraph()
    p_title.paragraph_format.space_before = Pt(0)
    p_title.paragraph_format.space_after = Pt(2)
    run_title = p_title.add_run("LEMBAR PENGUJIAN PENERIMAAN PENGGUNA (UAT)")
    run_title.font.size = Pt(16)
    run_title.font.bold = True
    run_title.font.color.rgb = COLOR_PRIMARY

    p_sub = doc.add_paragraph()
    p_sub.paragraph_format.space_before = Pt(0)
    p_sub.paragraph_format.space_after = Pt(10)
    run_sub = p_sub.add_run("Verifikasi Fungsional Seluruh Modul Aktif — Production Release (November 2026)")
    run_sub.font.size = Pt(9.5)
    run_sub.font.color.rgb = COLOR_MUTED

    # Section I: General Info
    p_sec1 = doc.add_paragraph()
    p_sec1.paragraph_format.space_before = Pt(4)
    p_sec1.paragraph_format.space_after = Pt(4)
    r_sec1 = p_sec1.add_run("I. INFORMASI UMUM PENGUJIAN")
    r_sec1.font.size = Pt(10.5)
    r_sec1.font.bold = True
    r_sec1.font.color.rgb = COLOR_SECONDARY

    t_info = doc.add_table(rows=3, cols=4)
    t_info.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(t_info, "CBD5E1", "4")

    info_data = [
        [("Nama Sistem:", True), ("PRIME HRIS Enterprise System", False), ("Tanggal Pengujian:", True), ("26 November 2026", False)],
        [("Production URL:", True), ("https://hris.primeprojectx.net", False), ("Lead Architect / TPM:", True), ("Galih Primananda", False)],
        [("Infrastruktur:", True), ("Production Edge Server & Cloud Hub", False), ("Metode Pengujian:", True), ("Black-Box & E2E Lintas Role", False)],
    ]
    info_widths = [Inches(1.3), Inches(2.25), Inches(1.45), Inches(1.97)]
    for r_idx, row in enumerate(info_data):
        for c_idx, (text, is_bold) in enumerate(row):
            cell = t_info.cell(r_idx, c_idx)
            cell.width = info_widths[c_idx]
            set_cell_margins(cell, top=60, bottom=60, left=90, right=90)
            if is_bold:
                set_cell_shading(cell, "F1F5F9")
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(text)
            r.font.size = Pt(8.5)
            r.font.bold = is_bold
            r.font.color.rgb = COLOR_PRIMARY if is_bold else COLOR_TEXT

    # Section II: Scope
    p_sec2 = doc.add_paragraph()
    p_sec2.paragraph_format.space_before = Pt(10)
    p_sec2.paragraph_format.space_after = Pt(4)
    r_sec2 = p_sec2.add_run("II. RUANG LINGKUP MODUL AKTUAL")
    r_sec2.font.size = Pt(10.5)
    r_sec2.font.bold = True
    r_sec2.font.color.rgb = COLOR_SECONDARY

    p_scope = doc.add_paragraph()
    p_scope.paragraph_format.space_before = Pt(0)
    p_scope.paragraph_format.space_after = Pt(8)
    r_scope = p_scope.add_run(
        "Dokumen ini hanya mencakup modul dan fitur yang aktif pada sistem produksi saat ini: "
        "Autentikasi & RBAC (superuser, hr, admin, finance, staff/PM), Dashboard & Portal Kinerja Saya, "
        "Terminal Kiosk 1:N Biometrik, Presensi Kamera & Geofence, HR Room, Pusat Approval & Gantt Chart Cuti, "
        "Presensi Tukang Lapangan, Manajemen Proyek & Site, Master Data Karyawan & Biometrik 4 Pose, "
        "Payroll & Slip Gaji, Kalender Kerja & Cut-Off, Database & Sync (Multi-Select Search Export & Impor Excel), "
        "Setting System (WhatsApp & SMTP), Audit Trail, serta Invoice."
    )
    r_scope.font.size = Pt(8.5)
    r_scope.font.color.rgb = COLOR_TEXT

    # Section III: Test Matrix
    p_sec3 = doc.add_paragraph()
    p_sec3.paragraph_format.space_before = Pt(6)
    p_sec3.paragraph_format.space_after = Pt(4)
    r_sec3 = p_sec3.add_run("III. MATRIKS SKENARIO PENGUJIAN UAT")
    r_sec3.font.size = Pt(10.5)
    r_sec3.font.bold = True
    r_sec3.font.color.rgb = COLOR_SECONDARY

    sections = [
        ("BAGIAN A: AUTENTIKASI, RBAC & DASHBOARD TERPADU", [
            ("A.1", "Login & Pemisahan Menu (RBAC)", "Login sebagai staff, hr, finance, dan superuser; periksa menu Sidebar.", "Menu tampil sesuai hak akses masing-masing role tanpa kebocoran modul."),
            ("A.2", "Dashboard & Portal Kinerja Saya", "Buka tab Dashboard; cek grafik ECharts, kalender kehadiran & performa.", "Grafik dan statistik tampil akurat; pemuatan awal (/api/bootstrap) cepat (< 3 detik)."),
            ("A.3", "Proteksi Slip Gaji Staff (10 Menit)", "Ajukan akses buka slip dari akun staff lalu setujui dari akun finance.", "Nominal gaji tersembunyi sebelum ACC dan terbuka selama 10 menit setelah disetujui Finance."),
        ]),
        ("BAGIAN B: TERMINAL KIOSK 1:N BIOMETRIK (?tab=kiosk)", [
            ("B.1", "Geofence-First Barrier (Luar Radius)", "Buka Kiosk di luar radius geofence resmi dan arahkan wajah ke kamera.", "Sistem memblokir presensi, memunculkan modal penolakan geofence, dan mencatat log."),
            ("B.2", "Presensi Wajah 1:N & Masuk/Pulang", "Arahkan wajah ke kamera Kiosk di dalam area geofence pagi & sore hari.", "Wajah dikenali otomatis; presensi 1 = Masuk, presensi 2 = Pulang dengan watermark & auto-reset."),
            ("B.3", "Pencarian Karyawan Manual (Fallback)", "Gunakan pencarian manual karyawan di Kiosk dan ambil foto dalam geofence.", "Foto ber-watermark terambil dan data kehadiran tersimpan ke database SQLite."),
        ]),
        ("BAGIAN C: PRESENSI KAMERA & GEOFENCE (attendance)", [
            ("C.1", "Wajib GPS & Mode WFO/WFH/Dinas Luar", "Uji presensi saat GPS belum terkunci, mode WFO (dalam/luar radius), dan DINAS_LUAR.", "Presensi ditolak jika GPS mati; WFO luar radius wajib alasan (PENDING); Dinas Luar berstatus DINAS_LUAR_PENDING."),
            ("C.2", "Anti-Duplikasi Submit & Deduplikasi", "Klik tombol 'Kirim Absen' berulang kali secara cepat saat mengirim presensi.", "Tombol terkunci ('Mengirim Presensi...'); backend hanya mencatat 1 transaksi & 1 audit log."),
            ("C.3", "Riwayat Log Presensi & Foto Watermark", "Cek tabel Riwayat Log Presensi Terkini, uji kolom pencarian & buka modal foto.", "Data hari berjalan langsung tampil teratas; modal foto menampilkan watermark & rincian valid."),
        ]),
        ("BAGIAN D: HR ROOM, APPROVAL & GANTT CHART CUTI (hr_room, approvals, leave_gantt)", [
            ("D.1", "HR Room & Kartu Detail Foto Presensi", "Buka HR Room, cek analitik ECharts & klik salah satu foto bukti presensi.", "Grafik tampil normal; kartu detail (Tipe, Karyawan, Geofence, Work Hour, Lokasi, Proyek, Biometrik, Catatan) rapi."),
            ("D.2", "Alur Pengajuan & Otorisasi Berjenjang", "Ajukan cuti/izin/sakit/koreksi absensi lalu lakukan approval berjenjang PM -> HR/Finance.", "Status tiket berubah sesuai tahapan, notifikasi terkirim, dan kuota cuti/absensi tersinkronisasi."),
            ("D.3", "Gantt Chart Cuti & Export Excel", "Buka sub-tab Gantt Chart Cuti, filter karyawan/proyek, klik Export ke Excel (.xlsx).", "Timeline Plan vs Aktual tampil akurat, deteksi overlap aktif, dan file .xlsx terunduh rapi."),
        ]),
        ("BAGIAN E: TUKANG LAPANGAN, PROYEK & MASTER KARYAWAN (casual_attendance, projects, users)", [
            ("E.1", "Presensi Tukang Lapangan & Export CSV", "Catat kehadiran harian pekerja lepas dengan foto lokasi proyek dan klik Export CSV.", "Data presensi tukang tersimpan per proyek/tanggal dan file CSV harian terunduh."),
            ("E.2", "Manajemen Proyek & Geofence Multi-Site", "Tambah/ubah koordinat geofence proyek, radius, serta jadwal kerja site.", "Perubahan langsung berlaku pada validasi geofence dan jadwal karyawan proyek terkait."),
            ("E.3", "Master Karyawan, Filter & Biometrik 4 Pose", "Uji filter kolom Excel pada Master Karyawan dan daftarkan biometrik 4 pose wajah.", "Filter kolom berfungsi akurat; enrollment 4 pose (front/right/left/smile) tersimpan."),
        ]),
        ("BAGIAN F: PAYROLL, KALENDER KERJA, SETTING SYSTEM & INVOICE", [
            ("F.1", "Kalkulasi Payroll & Export CSV / Slip", "Filter periode & proyek di Payroll, cek potongan/tunjangan, lalu Export CSV & Cetak Slip.", "Perhitungan gaji bersih & komponen tunjangan akurat; CSV dan cetak slip berfungsi baik."),
            ("F.2", "Kalender Kerja & Cut-Off Presensi", "Atur hari libur mingguan/nasional dan tanggal cut-off pada Kalender Kerja.", "Konfigurasi tersimpan dan langsung menjadi acuan perhitungan hari kerja & payroll."),
            ("F.3", "Setting System (WA/SMTP) & Invoice", "Cek konfigurasi WhatsApp Gateway / SMTP di Setting System dan buka tab Invoice.", "Konfigurasi gateway tersimpan; halaman Invoice digital tampil lengkap dengan QR verifikasi."),
        ]),
        ("BAGIAN G: DATABASE & SYNC, AUDIT TRAIL & PERFORMA (database_mgmt, audit)", [
            ("G.1", "Multi-Select User & Export Excel Terurut", "Di Database & Sync (Log Presensi), pilih rentang tanggal + beberapa user via Multi-Select Search, lalu unduh Excel.", "Hanya user terpilih yang terunduh; baris terurut Abjad Nama Karyawan (A-Z) lalu Tanggal (Ascending)."),
            ("G.2", "Impor Batch Excel, Vacuum & Backup DB", "Unduh template kosong, unggah Excel di Impor Batch, uji tombol Vacuum & Backup .sqlite.", "Pratinjau menampilkan jumlah update/insert valid; impor dan unduh backup .sqlite berhasil."),
            ("G.3", "Audit Trail & Log Aktivitas + Export CSV", "Buka Audit Trail, uji filter pencarian/modul/role/status/tanggal, dan klik Export CSV.", "Seluruh event sistem tercatat kronologis beserta IP address; file CSV audit trail terunduh."),
        ]),
    ]

    col_widths = [Inches(0.5), Inches(1.5), Inches(1.85), Inches(1.85), Inches(0.65), Inches(0.62)]
    headers = ["ID", "Skenario Pengujian", "Langkah Pengujian", "Hasil yang Diharapkan", "Aktual", "Status"]

    for sec_title, rows in sections:
        p_subsec = doc.add_paragraph()
        p_subsec.paragraph_format.space_before = Pt(8)
        p_subsec.paragraph_format.space_after = Pt(3)
        p_subsec.paragraph_format.keep_with_next = True
        r_ss = p_subsec.add_run(sec_title)
        r_ss.font.size = Pt(9)
        r_ss.font.bold = True
        r_ss.font.color.rgb = COLOR_PRIMARY

        table = doc.add_table(rows=1 + len(rows), cols=6)
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        set_table_borders(table, "CBD5E1", "4")

        # Repeat header row across pages
        trPr = table.rows[0]._tr.get_or_add_trPr()
        trPr.append(parse_xml(f'<w:tblHeader {nsdecls("w")}/>'))

        for c_idx, h_text in enumerate(headers):
            cell = table.cell(0, c_idx)
            cell.width = col_widths[c_idx]
            set_cell_shading(cell, "18345E")
            set_cell_margins(cell, top=60, bottom=60, left=70, right=70)
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c_idx in (0, 4, 5) else WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(h_text)
            r.font.size = Pt(7.5)
            r.font.bold = True
            r.font.color.rgb = RGBColor(255, 255, 255)

        for r_idx, row_vals in enumerate(rows, start=1):
            trPr_row = table.rows[r_idx]._tr.get_or_add_trPr()
            trPr_row.append(parse_xml(f'<w:cantSplit {nsdecls("w")}/>'))
            row_full = list(row_vals) + ["", "[ ] PASS\n[ ] FAIL"]
            for c_idx, val in enumerate(row_full):
                cell = table.cell(r_idx, c_idx)
                cell.width = col_widths[c_idx]
                if r_idx % 2 == 0:
                    set_cell_shading(cell, "F8FAFC")
                set_cell_margins(cell, top=55, bottom=55, left=70, right=70)
                p = cell.paragraphs[0]
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c_idx in (0, 5) else WD_ALIGN_PARAGRAPH.LEFT
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(0)
                r = p.add_run(val)
                r.font.size = Pt(7.5)
                if c_idx in (0, 1):
                    r.font.bold = True
                    r.font.color.rgb = COLOR_PRIMARY if c_idx == 0 else COLOR_TEXT
                elif c_idx == 5:
                    r.font.bold = True
                    r.font.size = Pt(7)

    # Section IV: Recapitulation
    p_sec4 = doc.add_paragraph()
    p_sec4.paragraph_format.space_before = Pt(12)
    p_sec4.paragraph_format.space_after = Pt(4)
    p_sec4.paragraph_format.keep_with_next = True
    r_sec4 = p_sec4.add_run("IV. REKAPITULASI HASIL PENGUJIAN")
    r_sec4.font.size = Pt(10.5)
    r_sec4.font.bold = True
    r_sec4.font.color.rgb = COLOR_SECONDARY

    recap_rows = [
        ("Bagian A: Autentikasi, RBAC & Dashboard", "3", "", "", ""),
        ("Bagian B: Terminal Kiosk 1:N Biometrik", "3", "", "", ""),
        ("Bagian C: Presensi Kamera & Geofence", "3", "", "", ""),
        ("Bagian D: HR Room, Approval & Gantt Cuti", "3", "", "", ""),
        ("Bagian E: Tukang Lapangan, Proyek & Karyawan", "3", "", "", ""),
        ("Bagian F: Payroll, Kalender, Setting & Invoice", "3", "", "", ""),
        ("Bagian G: Database & Sync, Audit Trail", "3", "", "", ""),
        ("TOTAL KESELURUHAN", "21", "", "", ""),
    ]
    recap_widths = [Inches(3.27), Inches(0.9), Inches(0.8), Inches(0.8), Inches(1.2)]
    recap_headers = ["Kategori Pengujian", "Total Skenario", "PASS", "FAIL", "Catatan"]

    t_recap = doc.add_table(rows=1 + len(recap_rows), cols=5)
    t_recap.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(t_recap, "CBD5E1", "4")

    for c_idx, h_text in enumerate(recap_headers):
        cell = t_recap.cell(0, c_idx)
        cell.width = recap_widths[c_idx]
        set_cell_shading(cell, "18345E")
        set_cell_margins(cell, top=60, bottom=60, left=80, right=80)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c_idx in (1, 2, 3) else WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(h_text)
        r.font.size = Pt(8)
        r.font.bold = True
        r.font.color.rgb = RGBColor(255, 255, 255)

    for r_idx, row_vals in enumerate(recap_rows, start=1):
        is_total = r_idx == len(recap_rows)
        for c_idx, val in enumerate(row_vals):
            cell = t_recap.cell(r_idx, c_idx)
            cell.width = recap_widths[c_idx]
            if is_total:
                set_cell_shading(cell, "F1F5F9")
            set_cell_margins(cell, top=55, bottom=55, left=80, right=80)
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if c_idx in (1, 2, 3) else WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(val)
            r.font.size = Pt(8)
            r.font.bold = is_total or c_idx == 1
            if is_total:
                r.font.color.rgb = COLOR_PRIMARY

    # Section V: Evaluation Summary (Zero Signature Columns & Zero User Approval Names)
    p_sec5 = doc.add_paragraph()
    p_sec5.paragraph_format.space_before = Pt(10)
    p_sec5.paragraph_format.space_after = Pt(4)
    r_sec5 = p_sec5.add_run("V. RINGKASAN EVALUASI & STATUS PENERIMAAN SISTEM")
    r_sec5.font.size = Pt(10.5)
    r_sec5.font.bold = True
    r_sec5.font.color.rgb = COLOR_SECONDARY

    eval_items = [
        "[  ] DITERIMA PENUH (ACCEPTED) — Seluruh modul dan skenario pengujian berfungsi sesuai spesifikasi operasional produksi.",
        "[  ] DITERIMA DENGAN CATATAN (ACCEPTED WITH NOTES) — Sistem siap digunakan dengan catatan penyempurnaan minor terlampir.",
        "[  ] PERLU PERBAIKAN (NEEDS REVISION) — Terdapat temuan fungsional kritikal yang perlu ditindaklanjuti sebelum rilis penuh.",
    ]
    for item in eval_items:
        p_ev = doc.add_paragraph()
        p_ev.paragraph_format.space_before = Pt(1)
        p_ev.paragraph_format.space_after = Pt(2)
        r_ev = p_ev.add_run(item)
        r_ev.font.size = Pt(8.5)

    p_notes_lbl = doc.add_paragraph()
    p_notes_lbl.paragraph_format.space_before = Pt(6)
    p_notes_lbl.paragraph_format.space_after = Pt(3)
    r_nl = p_notes_lbl.add_run("Catatan Evaluasi Teknis & Operasional:")
    r_nl.font.size = Pt(8.5)
    r_nl.font.bold = True
    r_nl.font.color.rgb = COLOR_SECONDARY

    t_notes = doc.add_table(rows=1, cols=1)
    t_notes.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(t_notes, "CBD5E1", "4")
    cell_n = t_notes.cell(0, 0)
    cell_n.width = Inches(6.97)
    set_cell_margins(cell_n, top=80, bottom=240, left=100, right=100)
    p_n = cell_n.paragraphs[0]
    p_n.paragraph_format.space_before = Pt(0)
    p_n.paragraph_format.space_after = Pt(0)
    r_blank = p_n.add_run(" ")
    r_blank.font.size = Pt(8.5)

    docs_dir = os.path.dirname(os.path.abspath(__file__))
    docx_path = os.path.join(docs_dir, "UAT_Checksheet_PRIME_HRIS.docx")
    doc.save(docx_path)
    print(f"[OK] Generated DOCX at: {docx_path}")
    return docx_path


def convert_docx_to_pdf(docx_path):
    pdf_path = docx_path.replace(".docx", ".pdf")
    try:
        import win32com.client
        import pythoncom
        pythoncom.CoInitialize()
        word = win32com.client.DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = False
        doc = word.Documents.Open(docx_path)
        doc.SaveAs(pdf_path, FileFormat=17)
        doc.Close()
        word.Quit()
        pythoncom.CoUninitialize()
        print(f"[OK] Generated PDF at: {pdf_path}")
        return pdf_path
    except Exception as e:
        print(f"[WARN] Failed to convert DOCX to PDF via Word COM: {e}")
        return None


if __name__ == "__main__":
    d_path = create_uat_document()
    convert_docx_to_pdf(d_path)
