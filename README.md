# AAMS RSUA 2.0 — Anesthesia Asset Management System
**Instalasi Anestesi & Terapi Intensif — Rumah Sakit Universitas Airlangga (RSUA)**

## Struktur Repository (Siap GitHub Pages)
- `index.html` — Antarmuka Single Page Application (SPA) Modern Clinical Enterprise (Landing Page QR Publik, Login, Dashboard, Daftar & Detail Aset, Form Aset, Pemeliharaan & Kalibrasi, Mutasi & Peminjaman, Migrasi & Laporan, Audit Trail, Manajemen Pengguna, Pengaturan).
- `styles.css` — Design System berbasis CSS Variables (`#123B70`, `#174A91`, `#EAF2FC`, `#F4F7FB`) dan layout responsif (Desktop >=1200px, Tablet 768–1199px, Smartphone <768px dengan transformasi tabel menjadi mobile card-list).
- `app.js` — Logika frontend ES6+ yang mempertahankan 100% kontrak API Google Apps Script (`Code.gs`), parameter QR `?asset=AST-001`, RBAC, dan validasi form.
- `config.js` — Konfigurasi URL Web App Google Apps Script (`APPS_SCRIPT_URL`).
- `.nojekyll` — Penanda statis GitHub Pages agar seluruh aset dimuat tanpa pemrosesan Jekyll.
- `assets/` — Logo RSUA (`logo-rsua.png`), logo WE C.A.R.E (`logo-we-care.png`), serta video latar login (`bg-login.mp4`, `bg-login-poster.jpg`).
- `apps-script/Code.gs` — Backend Google Apps Script (kompatibel penuh dengan struktur Google Sheets existing + dukungan `updateUser` untuk edit role/aktivasi/reset password).
- `apps-script/appsscript.json` — Manifest Google Apps Script (V8 Runtime, Asia/Jakarta).

## Pembaruan Fitur Pelaporan QR (Petugas Login)
- Penambahan modal dan form **Laporkan Kendala / Kondisi Aset** pada halaman detail aset (hasil scan QR `?asset=...` maupun pemindai QR internal).
- Backend `Code.gs` menyimpan tiket ke sheet `AssetReports`, memperbarui status operasional pada sheet `Assets` (`Dalam Perbaikan` / `Butuh Kalibrasi` / `Rusak Berat`), serta otomatis membuat tiket tindak lanjut di sheet `Maintenance` lengkap dengan pencatatan `AuditLogs`.
