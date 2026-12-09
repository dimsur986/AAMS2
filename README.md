# AAMS RSUA 2.0 — Deploy ke GitHub Pages

Aplikasi ini sekarang dipecah jadi dua bagian, seperti pola yang sudah Anda pakai untuk
aplikasi inventaris anestesi sebelumnya:

1. **Frontend (statis)** — `index.html`, `styles.css`, `app.js`, `config.js` → di-hosting gratis
   lewat **GitHub Pages**.
2. **Backend/API** — `apps-script/Code.gs` + `apps-script/appsscript.json` → tetap jalan di
   **Google Apps Script** sebagai Web App, dengan database Google Sheets (tidak berubah sama
   sekali dari logikanya — skema sheet, CRUD, kalkulasi kalibrasi dsb. persis seperti kode asli).

Browser tidak bisa menjalankan Apps Script langsung, jadi backend **wajib** tetap di Apps Script;
yang pindah ke GitHub hanya tampilan (HTML/CSS/JS)-nya, yang lalu memanggil Apps Script lewat
`fetch()` (dulu pakai `google.script.run`).

## A. Deploy backend (Apps Script) — lakukan ini dulu

1. Buka https://script.google.com → **New project**.
2. Hapus isi `Code.gs` bawaan, ganti dengan isi `apps-script/Code.gs` dari paket ini.
3. Klik ikon gerigi **Project Settings** → centang **"Show appsscript.json manifest file"**,
   lalu buka file `appsscript.json` di editor dan ganti isinya dengan `apps-script/appsscript.json`
   dari paket ini.
4. **Deploy → New deployment**:
   - Select type: **Web app**
   - Execute as: **Me (akun Anda)**
   - Who has access: **Anyone**
   - Klik **Deploy**, lalu **Authorize access** (izinkan akses ke Google Sheets/Drive Anda).
5. Salin **Web app URL** yang muncul (bentuknya
   `https://script.google.com/macros/s/XXXXXXXX/exec`). URL ini yang jadi "alamat API" backend Anda.
   - Spreadsheet database (`AAMS_RSUA_2_0_Database`) akan otomatis dibuat sendiri di Google Drive
     akun Anda saat pertama kali endpoint dipanggil (sama seperti versi lama).
   - Setiap kali Anda **mengubah isi `Code.gs`** di kemudian hari, lakukan
     **Deploy → Manage deployments → ✏️ Edit → New version → Deploy** supaya perubahan terpakai.

## B. Deploy frontend (GitHub Pages)

1. Buat repository baru di GitHub (public atau private+Pages Pro), misalnya `aams-rsua`.
2. Upload 5 file berikut ke root repo: `index.html`, `styles.css`, `app.js`, `config.js`,
   `.nojekyll`.
3. Buka file `config.js` di repo, ganti nilai `APPS_SCRIPT_URL` dengan URL Web App dari langkah A.5:
   ```js
   window.AAMS_CONFIG = {
     APPS_SCRIPT_URL: 'https://script.google.com/macros/s/XXXXXXXX/exec'
   };
   ```
4. Masuk ke **Settings → Pages** di repo tersebut → Source: **Deploy from a branch** → Branch:
   `main` / folder `/ (root)` → **Save**.
5. Setelah ±1 menit, situs akan aktif di `https://<username>.github.io/<nama-repo>/`.
6. Login pertama kali pakai akun default: `admin.anestesi@rsua.ac.id` / `RSUA@2026`, lalu
   **segera ganti password** (sama seperti catatan di `CATATAN_IMPLEMENTASI.md`).

## C. Yang berubah vs. yang TIDAK berubah

**Tidak berubah** (logika/skema database dan API persis sama):
- Semua nama sheet & kolom, seluruh fungsi di `handleApiAction` (`login`, `saveAsset`,
  `saveMaintenance`, `saveMutation/saveLoan/returnLoan`, `importAssetsBatch`, `saveUser`,
  `saveSettings`, dll).
- Seluruh markup `index.html` (ID, struktur 9 halaman, modal) dan seluruh logic `app.js`.

**Berubah** (hanya cara frontend bicara ke backend):
- `doGet` di `Code.gs` tidak lagi merender HTML (karena HTML sekarang statis di GitHub Pages);
  sekarang hanya mengembalikan info singkat kalau endpoint diakses lewat browser langsung.
- `include()` untuk `styles.html`/`app.html` dihapus — tidak dipakai lagi, karena
  `index.html` memuat `styles.css` dan `app.js` langsung lewat tag `<link>`/`<script>` biasa.
- `rawCall()` di `app.js` diganti dari `google.script.run.apiCall(...)` menjadi
  `fetch(APPS_SCRIPT_URL, { method:'POST', ... })`. Isi `Content-Type` sengaja `text/plain`
  (bukan `application/json`) supaya browser tidak mengirim *preflight* `OPTIONS` (Apps Script
  Web App tidak menanganinya) — isi body tetap teks JSON dan tetap dibaca/`JSON.parse` seperti
  semula di `doPost`.
- Ditambah `config.js` sebagai satu tempat untuk menyimpan URL Web App, supaya tidak perlu
  mengubah `app.js` setiap kali URL deployment berganti.

## D. Catatan dari audit lama yang masih berlaku

Lihat `CATATAN_IMPLEMENTASI.md` yang Anda unggah — bagian "Daftar bug" dan "Keputusan yang
butuh persetujuan Anda" masih berlaku apa adanya (mis. ganti password default, peran
`saveUser`/`deleteAsset`/`saveSettings` belum dibatasi, foto disimpan sebagai data URL di sel
Sheet, dsb.), karena bagian backend tersebut tidak saya ubah.
