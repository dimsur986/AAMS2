# AAMS RSUA 3.0 — Nursing Operations Edition (staging candidate)
Instalasi Anestesi & Terapi Intensif — RS Universitas Airlangga

## Penting
Ini adalah kandidat pengujian (staging), bukan deployment produksi yang tervalidasi. File sumber lama tidak diubah. Tidak ada koneksi ke spreadsheet asli atau endpoint produksi saat pengembangan. Jangan gunakan untuk menentukan kelayakan teknis alat medis tanpa verifikasi petugas berwenang. Tidak ada password bawaan. Seluruh akun lama memerlukan reset password oleh admin sebelum bisa masuk V3.

## Cara pemasangan
1. Backup spreadsheet lama secara utuh dan buat salinan yang khusus untuk pengujian. Jangan memasang kode pada spreadsheet produksi dahulu.
2. Pada salinan, buka Extensions > Apps Script. Simpan cadangan script existing. Ganti Code.gs dengan file dalam folder apps-script; sesuaikan manifest appsscript.json (salinan root identik). Jangan duplikasi kedua Code.gs dalam satu project.
3. Project Settings > Script Properties: masukkan AAMS_ADMIN_EMAIL (email admin tunggal yang dipilih institusi), AAMS_ADMIN_PASSWORD (password baru unik 14–128 karakter), AAMS_DOCUMENT_FOLDER_ID (folder Drive privat sesuai kebijakan RS), AAMS_BACKUP_FOLDER_ID (folder Drive privat terpisah). Folder dan hak akses disiapkan administrator Workspace; file tidak dibuat publik oleh aplikasi.
4. Jalankan fungsi initializeAamsV3 dari editor Apps Script dan berikan otorisasi sesuai kebijakan institusi. Fungsi akan memeriksa header, menambah sheet/kolom yang diperlukan tanpa menghapus data, membuat/memperbarui satu Super Administrator berdasarkan email, lalu menghapus property password. Jika email sama dengan akun lama, akun itu dijadikan admin; gunakan email khusus jika ingin mempertahankan role lama. Jangan lanjutkan jika ada error header. Jalankan ulang hanya setelah memahami error; inisialisasi tidak mengulang pembuatan admin bila sudah ada.
5. Buka daftar Users melalui admin. Setiap akun lama perlu role PJR/NIC/PERAWAT serta reset password unik; akun teknisi lama tidak berhak masuk. Ubah status akun yang tidak digunakan menjadi Nonaktif. Akun admin lama dengan role lama dibaca sebagai PJR dan hanya dapat login setelah reset. Satu akun SUPER_ADMIN dibuat dari editor; perubahan role atau nonaktif atas admin ditolak. Tidak ada pembuatan admin kedua melalui UI.
6. Deploy salinan Apps Script sebagai web app mengikuti pengaturan institusi. Manifest mempertahankan akses publik untuk QR; API privat memerlukan token dan izin. Uji akses publik terpisah dari sesi login. Jika instansi tidak mengizinkan akses anonim, gunakan deployment internal dan uji ulang QR.
7. Isi config.js dengan URL /exec dari deployment **V3 staging**. Upload index.html, styles.css, app.js, v3.js, config.js dan folder assets ke hosting HTTPS. Jangan tampilkan Code.gs/manifest/test di hosting frontend publik. Pertahankan origin/path hosting lama hanya saat cutover agar ?asset=AST... QR lama tetap berlaku.
8. Uji semua role, delegasi, transaksi, dokumen dan QR pada salinan. Setelah penerimaan dan review keamanan, buat backup produksi terbaru; lakukan migrasi pada jadwal resmi dengan rencana rollback. Pulihkan spreadsheet dan script lama dari backup jika cutover gagal.

## Implementasi
- Empat role: SUPER_ADMIN, PJR, NIC, PERAWAT; delegasi NIC untuk lokasi tertentu dengan expiry maksimal tujuh hari, dapat dicabut. Hak akses dinamis di Administration Center.
- Permintaan pinjam/mutasi dari pengguna tanpa izin langsung; persetujuan oleh role berwenang. Peminjaman aktif ganda dan aset tidak siap ditolak; pengembalian tidak mengasumsikan kelayakan.
- Pelaporan internal menunggu verifikasi; penutupan tidak mengubah status kesiapan. Kalibrasi tidak otomatis satu tahun; isi bukti dan tanggal sesuai hasil teknis. Sistem konservatif jika tanggal kalibrasi tidak tersedia (alat tetap perlu verifikasi).
- Stock opname, dokumen Drive (PDF/JPG/PNG maksimal 5 MB), notifikasi dalam aplikasi, approval log, backup Drive. Restore manual oleh administrator dari backup; tidak ada restore destructive via web.
- RolePermissions, Roles, RoleDelegations, StockOpnames, StockOpnameDetails, Documents, Notifications, ApprovalLogs ditambahkan (17 sheet total). Daily Checklists/ChecklistTemplates/ShiftHandovers ditunda.

## Keterbatasan kandidat
- Auth custom salted iterated SHA-256 + rate limit sederhana, belum merupakan autentikasi institusi terkelola atau audit keamanan profesional; rekomendasikan SSO Google Workspace sebelum produksi. Reset akun lama wajib, bukan kompatibilitas hash lama. Cache sesi tidak dijamin bertahan sampai TTL.
- Delegasi dibatasi ruangan, tetapi akun PJR/NIC dasar belum diberi daftar keanggotaan ruangan permanen yang menyaring semua data; akses baca inventory masih tingkat instalasi.
- UI memakai desain existing dengan modul baru responsif; belum redesign total atau dashboard role khusus sepenuhnya. Filter stock berdasarkan kode/ID (scan kamera internal existing tetap membuka detail aset; belum scan langsung ke checklist stock). Bukti pekerjaan dicatat sebagai catatan, validasi sertifikat administratif bukan validasi teknis.
- Notifikasi in-app dari data saat refresh; tidak ada email/WhatsApp/push/trigger terjadwal. Backup hanya manual. Pagination server-side belum menyeluruh; log persetujuan tampilan maksimal 500 entri. Beberapa transaksi multi-sheet tidak memiliki rollback atomik; backup dan uji konkurensi sebelum production.
- Audit log aplikasi tidak punya aksi edit/hapus melalui API, tetapi pemilik Sheets tetap bisa mengubah file di luar aplikasi. Tidak diklaim immutable.
- Hasil uji lokal tidak menjalankan Apps Script/Drive asli atau browser deployment. Uji autentikasi, CSP/CDN, kuota, akses Drive, role, migrasi header, error jaringan, dan tata letak perangkat sebelum produksi.
- Aplikasi bukan sistem penetapan kelayakan medis; status kesiapan adalah indikator administratif konservatif.

## Tes lokal
Node.js: `node tests/backend.test.js`. Tes memanggil router backend dengan Sheets/Lock tiruan. Uji sintaks: `node --check app.js`, `node --check v3.js`, `node --check < Code.gs`.
