/**
 * AAMS RSUA 2.0 — Backend Google Apps Script (Backward-Compatible + Additive Enhancements)
 * Database: Google Sheets (terikat pada spreadsheet aktif)
 * Mendukung: Public QR Lookup (tanpa login), Login & Sesi Token, RBAC, CRUD Aset,
 * Kalibrasi & Maintenance, Mutasi, Peminjaman, Migrasi Batch, Audit Trail,
 * Manajemen Pengguna (Edit/Aktivasi/Reset Password), dan Pengaturan.
 */
'use strict';

const SHEETS = {
  ASSETS: 'Assets',
  MAINTENANCE: 'Maintenance',
  MUTATIONS: 'Mutations',
  LOANS: 'Loans',
  MIGRATIONS: 'Migrations',
  AUDIT: 'AuditLogs',
  USERS: 'Users',
  SETTINGS: 'Settings',
  REPORTS: 'AssetReports'
};

const HEADERS = {
  Assets: [
    'id', 'assetCode', 'assetName', 'brandModel', 'serialNumber', 'category',
    'location', 'purchaseDate', 'purchasePrice', 'vendor', 'condition', 'status',
    'lastCalibration', 'nextCalibration', 'calibrationStatus', 'notes',
    'photoUrl', 'docName', 'createdAt', 'updatedAt'
  ],
  Maintenance: [
    'id', 'assetCode', 'assetName', 'location', 'activityType',
    'scheduleDate', 'completedDate', 'status', 'pic', 'notes', 'createdAt'
  ],
  Mutations: [
    'id', 'date', 'assetCode', 'assetName', 'fromLocation',
    'toLocation', 'officer', 'status', 'notes', 'createdAt'
  ],
  Loans: [
    'id', 'date', 'assetCode', 'assetName', 'fromLocation',
    'toLocation', 'borrower', 'returnDate', 'status', 'notes', 'createdAt'
  ],
  Migrations: [
    'id', 'date', 'fileName', 'recordCount', 'operator', 'status', 'summary'
  ],
  AuditLogs: [
    'id', 'timestamp', 'actor', 'module', 'action', 'detail', 'status'
  ],
  Users: [
    'id', 'name', 'username', 'passwordHash', 'role', 'unit', 'active', 'createdAt'
  ],
  Settings: [
    'key', 'value'
  ],
  AssetReports: [
    'id', 'reportDate', 'assetId', 'assetCode', 'assetName', 'location',
    'categoryIssue', 'urgency', 'description', 'reporterName', 'reporterRole',
    'appliedAssetStatus', 'maintenanceId', 'status', 'resolvedBy', 'resolvedAt', 'createdAt',
    'reportType', 'reporterContact', 'source', 'appliedLocation'
  ]
};

/* ============ HTTP Entry Points ============ */
function doGet(e) {
  return jsonOut({
    ok: true,
    service: 'AAMS RSUA 2.0 API',
    status: 'Online',
    timestamp: nowIso()
  });
}

function doPost(e) {
  try {
    ensureDatabase();
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();
    const data = body.data || {};
    const token = String(body.token || '').trim();
    const result = handleApiAction(action, data, token);
    return jsonOut(result);
  } catch (err) {
    return jsonOut({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============ Database Bootstrap & Seeding ============ */
function getDb() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureDatabase() {
  const ss = getDb();
  let createdAny = false;

  Object.keys(HEADERS).forEach((sheetName) => {
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
      sh.getRange(1, 1, 1, HEADERS[sheetName].length).setValues([HEADERS[sheetName]]);
      sh.setFrozenRows(1);
      createdAny = true;
    } else if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, HEADERS[sheetName].length).setValues([HEADERS[sheetName]]);
      sh.setFrozenRows(1);
      createdAny = true;
    } else if (sh.getLastColumn() < HEADERS[sheetName].length) {
      // Migrasi aditif: sheet lama (mis. AssetReports pada deployment yang sudah berjalan)
      // hanya ditambah kolom header baru di ujung kanan. Kolom & data lama TIDAK diubah/digeser.
      sh.getRange(1, 1, 1, HEADERS[sheetName].length).setValues([HEADERS[sheetName]]);
    }
  });

  const setSheet = ss.getSheetByName(SHEETS.SETTINGS);
  if (setSheet.getLastRow() <= 1) {
    const defaultSettings = [
      ['hospitalName', 'Rumah Sakit Universitas Airlangga'],
      ['departmentName', 'Instalasi Anestesi & Terapi Intensif'],
      ['calibrationAlertDays', '30'],
      ['defaultLocations', 'OK 1, OK 2, OK 3, OK 4, OK 5, OK 6, ICU, Ruang Pulih Sadar (PACU), Poli Anestesi, Gudang Alkes Anestesi']
    ];
    setSheet.getRange(2, 1, defaultSettings.length, 2).setValues(defaultSettings);
  }

  const userSheet = ss.getSheetByName(SHEETS.USERS);
  if (userSheet.getLastRow() <= 1) {
    const ts = nowIso();
    const defaultUsers = [
      ['USR-001', 'Admin Instalasi Anestesi', 'admin.anestesi@rsua.ac.id', hashPassword('RSUA@2026'), 'Admin Instalasi Anestesi', 'Instalasi Anestesi RSUA', 'Aktif', ts],
      ['USR-002', 'Teknisi Elektromedis RSUA', 'teknisi.anestesi@rsua.ac.id', hashPassword('RSUA@2026'), 'Teknisi Medis / Kalibrasi', 'IPS / Elektromedis RSUA', 'Aktif', ts],
      ['USR-003', 'Ns. Perawat Anestesi, S.Kep.', 'perawat.anestesi@rsua.ac.id', hashPassword('RSUA@2026'), 'Perawat Anestesi', 'Instalasi Anestesi RSUA', 'Aktif', ts]
    ];
    userSheet.getRange(2, 1, defaultUsers.length, HEADERS.Users.length).setValues(defaultUsers);
  }

  const assetSheet = ss.getSheetByName(SHEETS.ASSETS);
  if (createdAny && assetSheet.getLastRow() <= 1) {
    const ts = nowIso();
    const sampleAssets = [
      ['AST-001', 'RSUA-ANE-OK1-001', 'Mesin Anestesi Workstation', 'Mindray / Wato EX-65', 'SN-MR-202401', 'Medis Anestesi', 'OK 1', '2024-02-15', 485000000, 'PT Mindray Medical Indonesia', 'Baik', 'Berfungsi', '2026-01-10', '2027-01-10', 'Terkalibrasi', 'Dilengkapi vaporizer Sevoflurane & Isoflurane', '', '', ts, ts],
      ['AST-002', 'RSUA-ANE-OK1-002', 'Patient Monitor Multiparameter', 'Mindray / BeneVision N12', 'SN-MR-202409', 'Monitoring Pasien', 'OK 1', '2024-03-10', 115000000, 'PT Mindray Medical Indonesia', 'Baik', 'Berfungsi', '2026-01-12', '2027-01-12', 'Terkalibrasi', 'Modul ECG, SpO2, NIBP, EtCO2, IBP', '', '', ts, ts],
      ['AST-003', 'RSUA-ANE-OK2-001', 'Video Laryngoscope', 'Karl Storz / C-MAC', 'SN-KS-88120', 'Airway & Ventilasi', 'OK 2', '2023-11-20', 92000000, 'PT Endoskopi Medika', 'Baik', 'Berfungsi', '2025-12-15', '2026-12-15', 'Mendekati Jatuh Tempo', 'Blade Macintosh #3 dan #4', '', '', ts, ts],
      ['AST-004', 'RSUA-ANE-PACU-001', 'Syringe Pump Dual Channel', 'Terumo / TE-SS700', 'SN-TR-55192', 'Infus & Syringe Pump', 'Ruang Pulih Sadar (PACU)', '2023-08-05', 24500000, 'PT Terumo Indonesia', 'Baik', 'Berfungsi', '2026-02-01', '2027-02-01', 'Terkalibrasi', 'Siap pakai untuk TIVA / analgesia pascaoperasi', '', '', ts, ts]
    ];
    assetSheet.getRange(2, 1, sampleAssets.length, HEADERS.Assets.length).setValues(sampleAssets);
  }
}

/* ============ Main Router ============ */
function handleApiAction(action, data, token) {
  // 1. LOGIN
  if (action === 'login') {
    const username = String(data.username || '').trim().toLowerCase();
    const password = String(data.password || '');
    if (!username || !password) {
      return { ok: false, error: 'Username/email dan password wajib diisi.' };
    }
    const users = sheetToObjects(SHEETS.USERS);
    const user = users.find((u) =>
      String(u.username || '').trim().toLowerCase() === username &&
      String(u.active || '').toLowerCase() === 'aktif'
    );
    if (!user || user.passwordHash !== hashPassword(password)) {
      appendAudit(username || 'Anonim', 'Auth', 'LOGIN_FAILED', 'Percobaan login gagal untuk ' + username, 'Gagal');
      return { ok: false, error: 'Username/email atau password salah, atau akun tidak aktif.' };
    }
    const sessionToken = createSession(user);
    appendAudit(user.name, 'Auth', 'LOGIN', 'Login berhasil ke AAMS RSUA 2.0', 'Sukses');
    return {
      ok: true,
      token: sessionToken,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        unit: user.unit
      }
    };
  }

  // 2. LOGOUT
  if (action === 'logout') {
    if (token) {
      CacheService.getScriptCache().remove('sess_' + token);
    }
    return { ok: true };
  }

  // 3. ENDPOINT PUBLIK (Tanpa Login — hanya informasi dasar terbatas)
  if (action === 'getPublicAsset') {
    const queryId = String(data.assetId || '').trim().toLowerCase();
    if (!queryId) {
      return { ok: false, error: 'Parameter ID atau kode aset tidak valid.' };
    }
    const assets = sheetToObjects(SHEETS.ASSETS);
    const found = assets.find((a) =>
      String(a.id || '').trim().toLowerCase() === queryId ||
      String(a.assetCode || '').trim().toLowerCase() === queryId
    );
    if (!found) {
      return { ok: false, error: 'Aset dengan identitas tersebut tidak ditemukan di database.' };
    }

    const settings = getSettingsMap();
    const alertDays = parseInt(settings.calibrationAlertDays, 10) || 30;
    let calStatus = found.calibrationStatus || 'Terjadwal';
    if (found.nextCalibration) {
      const nextDate = new Date(found.nextCalibration);
      if (!isNaN(nextDate.getTime())) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diffDays = Math.round((nextDate - today) / 86400000);
        if (diffDays < 0) calStatus = 'Terlambat';
        else if (diffDays <= alertDays) calStatus = 'Mendekati Jatuh Tempo';
      }
    }

    return {
      ok: true,
      asset: {
        id: found.id,
        assetCode: found.assetCode,
        assetName: found.assetName,
        brandModel: found.brandModel,
        category: found.category,
        condition: found.condition,
        status: found.status,
        calibrationStatus: calStatus,
        photoUrl: found.photoUrl,
        unitOwner: settings.departmentName || 'Instalasi Anestesi',
        hospitalName: settings.hospitalName || 'Rumah Sakit Universitas Airlangga'
      },
      locationOptions: String(settings.defaultLocations || '').split(',').map((s) => s.trim()).filter(Boolean)
    };
  }

  // 3B. ENDPOINT PUBLIK — LAPORKAN KERUSAKAN / PERPINDAHAN LOKASI (TANPA LOGIN, VIA SCAN QR)
  // Catatan keamanan: laporan publik TIDAK PERNAH langsung mengubah status/lokasi aset.
  // Laporan hanya tersimpan berstatus "Baru" dan menunggu verifikasi petugas (Admin/Teknisi)
  // melalui menu Pelaporan Kerusakan sebelum berdampak ke data master Assets.
  if (action === 'submitPublicAssetReport') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const assetKey = String(data.assetId || data.assetCode || '').trim().toLowerCase();
      const reportType = String(data.reportType || '').trim();
      const reporterName = String(data.reporterName || '').trim();
      const reporterContact = String(data.reporterContact || '').trim();
      const description = String(data.description || '').trim();
      const urgency = reportType === 'Perpindahan Lokasi' ? 'Informasi' : String(data.urgency || 'Segera (Hari Ini)').trim();
      const foundLocation = String(data.location || '').trim();
      const categoryIssue = reportType === 'Perpindahan Lokasi'
        ? 'Perpindahan Lokasi'
        : String(data.categoryIssue || '').trim();

      if (!assetKey) throw new Error('Kode/ID aset tidak valid.');
      if (['Kerusakan', 'Perpindahan Lokasi'].indexOf(reportType) < 0) {
        throw new Error('Jenis laporan tidak valid.');
      }
      if (!reporterName || !reporterContact) {
        throw new Error('Nama dan kontak/unit pelapor wajib diisi.');
      }
      if (!description) throw new Error('Deskripsi laporan wajib diisi.');
      if (reportType === 'Kerusakan' && !categoryIssue) {
        throw new Error('Kategori kendala wajib dipilih.');
      }
      if (reportType === 'Perpindahan Lokasi' && !foundLocation) {
        throw new Error('Lokasi saat ini ditemukan wajib diisi.');
      }

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) =>
        String(a.id || '').trim().toLowerCase() === assetKey ||
        String(a.assetCode || '').trim().toLowerCase() === assetKey
      );
      if (!asset) throw new Error('Aset tidak ditemukan di database.');

      const ts = nowIso();
      const reportId = generateId('RPT');
      const reportRec = {
        id: reportId,
        reportDate: todayIso(),
        assetId: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.assetName,
        location: foundLocation || asset.location,
        categoryIssue: categoryIssue || 'Lainnya',
        urgency: urgency,
        description: description,
        reporterName: reporterName,
        reporterRole: 'Publik (Non-Petugas)',
        appliedAssetStatus: '',
        maintenanceId: '',
        status: 'Baru',
        resolvedBy: '',
        resolvedAt: '',
        createdAt: ts,
        reportType: reportType,
        reporterContact: reporterContact,
        source: 'Publik-QR',
        appliedLocation: ''
      };
      appendObject(SHEETS.REPORTS, reportRec);

      appendAudit(
        reporterName + ' (Publik)',
        'Pelaporan Kerusakan',
        'CREATE_PUBLIC_REPORT',
        'Laporan publik ' + reportId + ' untuk ' + asset.assetCode + ' (' + reportType + ' • ' + (reporterContact || '-') + ')',
        'Sukses'
      );

      return {
        ok: true,
        report: { id: reportId, assetCode: asset.assetCode, assetName: asset.assetName, reportType: reportType }
      };
    } finally {
      lock.releaseLock();
    }
  }

  // 4. VALIDASI SESI & RBAC UNTUK SEMUA AKSI PRIVAT
  const session = verifySession(token);
  if (!session) {
    return { ok: false, unauthorized: true, error: 'Sesi berakhir atau belum login. Silakan masuk kembali.' };
  }
  const actorName = session.name || 'Pengguna';
  const role = String(session.role || '');
  const isAdmin = role === 'Admin Instalasi Anestesi';
  const canEditAsset = isAdmin || role === 'Teknisi Medis / Kalibrasi';

  if (['deleteAsset', 'saveUser', 'updateUser', 'saveSettings', 'importAssetsBatch'].indexOf(action) >= 0 && !isAdmin) {
    appendAudit(actorName, 'Security', 'RBAC_DENIED', 'Akses ditolak untuk aksi ' + action + ' (Role: ' + role + ')', 'Gagal');
    return { ok: false, error: 'Akses ditolak: Hanya Admin Instalasi Anestesi yang diizinkan melakukan tindakan ini.' };
  }
  if (action === 'saveAsset' && !canEditAsset) {
    appendAudit(actorName, 'Security', 'RBAC_DENIED', 'Akses ditolak untuk mengubah master aset (Role: ' + role + ')', 'Gagal');
    return { ok: false, error: 'Akses ditolak: Peran Anda tidak memiliki izin menambah atau mengubah data master aset.' };
  }
  if ((action === 'verifyAssetReport' || action === 'rejectAssetReport') && !canEditAsset) {
    appendAudit(actorName, 'Security', 'RBAC_DENIED', 'Akses ditolak untuk aksi ' + action + ' (Role: ' + role + ')', 'Gagal');
    return { ok: false, error: 'Akses ditolak: Hanya Admin atau Teknisi Medis / Kalibrasi yang dapat memverifikasi/menolak laporan.' };
  }

  // 5. GET ALL DATA
  if (action === 'getAllData') {
    const usersSafe = sheetToObjects(SHEETS.USERS).map((u) => ({
      id: u.id,
      name: u.name,
      username: u.username,
      role: u.role,
      unit: u.unit,
      active: u.active,
      createdAt: u.createdAt
    }));
    const auditLogs = sheetToObjects(SHEETS.AUDIT).reverse().slice(0, 200);
    return {
      ok: true,
      user: session,
      data: {
        assets: sheetToObjects(SHEETS.ASSETS),
        maintenance: sheetToObjects(SHEETS.MAINTENANCE),
        mutations: sheetToObjects(SHEETS.MUTATIONS),
        loans: sheetToObjects(SHEETS.LOANS),
        migrations: sheetToObjects(SHEETS.MIGRATIONS),
        auditLogs: auditLogs,
        users: usersSafe,
        settings: getSettingsMap(),
        reports: sheetToObjects(SHEETS.REPORTS)
      }
    };
  }

  // 6. SAVE ASSET (CREATE / UPDATE)
  if (action === 'saveAsset') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const code = String(data.assetCode || '').trim();
      const name = String(data.assetName || '').trim();
      if (!code || !name) throw new Error('Kode aset dan nama aset wajib diisi.');

      const assets = sheetToObjects(SHEETS.ASSETS);
      const id = String(data.id || '').trim();
      const dup = assets.find((a) =>
        String(a.assetCode || '').trim().toLowerCase() === code.toLowerCase() &&
        String(a.id || '') !== id
      );
      if (dup) throw new Error('Kode aset "' + code + '" sudah digunakan oleh aset lain.');

      const ts = nowIso();
      if (id) {
        const existing = assets.find((a) => String(a.id) === id);
        if (!existing) throw new Error('Data aset yang akan diubah tidak ditemukan.');
        const updated = Object.assign({}, existing, {
          assetCode: code,
          assetName: name,
          brandModel: String(data.brandModel || ''),
          serialNumber: String(data.serialNumber || ''),
          category: String(data.category || existing.category),
          location: String(data.location || existing.location),
          purchaseDate: formatCellDate(data.purchaseDate),
          purchasePrice: data.purchasePrice === '' ? '' : Number(data.purchasePrice || 0),
          vendor: String(data.vendor || ''),
          condition: String(data.condition || 'Baik'),
          status: String(data.status || 'Berfungsi'),
          lastCalibration: formatCellDate(data.lastCalibration),
          nextCalibration: formatCellDate(data.nextCalibration),
          calibrationStatus: String(data.calibrationStatus || 'Terjadwal'),
          notes: String(data.notes || ''),
          photoUrl: data.photoUrl !== undefined ? String(data.photoUrl) : existing.photoUrl,
          docName: data.docName !== undefined ? String(data.docName) : existing.docName,
          updatedAt: ts
        });
        updateRowById(SHEETS.ASSETS, id, updated);
        appendAudit(actorName, 'Data Aset', 'UPDATE_ASSET', 'Memperbarui aset ' + code + ' (' + name + ')', 'Sukses');
        return { ok: true, asset: updated };
      } else {
        const newAsset = {
          id: generateId('AST'),
          assetCode: code,
          assetName: name,
          brandModel: String(data.brandModel || ''),
          serialNumber: String(data.serialNumber || ''),
          category: String(data.category || 'Medis Anestesi'),
          location: String(data.location || 'OK 1'),
          purchaseDate: formatCellDate(data.purchaseDate),
          purchasePrice: data.purchasePrice === '' ? '' : Number(data.purchasePrice || 0),
          vendor: String(data.vendor || ''),
          condition: String(data.condition || 'Baik'),
          status: String(data.status || 'Berfungsi'),
          lastCalibration: formatCellDate(data.lastCalibration),
          nextCalibration: formatCellDate(data.nextCalibration),
          calibrationStatus: String(data.calibrationStatus || 'Terjadwal'),
          notes: String(data.notes || ''),
          photoUrl: String(data.photoUrl || ''),
          docName: String(data.docName || ''),
          createdAt: ts,
          updatedAt: ts
        };
        appendObject(SHEETS.ASSETS, newAsset);
        appendAudit(actorName, 'Data Aset', 'CREATE_ASSET', 'Menambahkan aset baru ' + code + ' (' + name + ')', 'Sukses');
        return { ok: true, asset: newAsset };
      }
    } finally {
      lock.releaseLock();
    }
  }

  // 7. DELETE ASSET
  if (action === 'deleteAsset') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const deleted = deleteRowById(SHEETS.ASSETS, id);
      if (!deleted) throw new Error('Aset tidak ditemukan atau sudah dihapus.');
      appendAudit(actorName, 'Data Aset', 'DELETE_ASSET', 'Menghapus aset ' + (deleted.assetCode || id), 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 8. SAVE MAINTENANCE / KALIBRASI
  if (action === 'saveMaintenance') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const code = String(data.assetCode || '').trim();
      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode || '').trim().toLowerCase() === code.toLowerCase());
      if (!asset) throw new Error('Kode aset tidak ditemukan.');

      const ts = nowIso();
      const status = String(data.status || 'Terjadwal');
      const activityType = String(data.activityType || 'Kalibrasi');
      const scheduleDate = formatCellDate(data.scheduleDate);
      const completedDate = status === 'Selesai' ? (formatCellDate(data.completedDate) || scheduleDate) : '';

      const rec = {
        id: generateId('MNT'),
        assetCode: asset.assetCode,
        assetName: asset.assetName,
        location: asset.location,
        activityType: activityType,
        scheduleDate: scheduleDate,
        completedDate: completedDate,
        status: status,
        pic: String(data.pic || actorName),
        notes: String(data.notes || ''),
        createdAt: ts
      };
      appendObject(SHEETS.MAINTENANCE, rec);

      const assetPatch = { updatedAt: ts };
      if (status === 'In Progress' && activityType === 'Maintenance') {
        assetPatch.status = 'Dalam Perbaikan';
      } else if (status === 'Selesai') {
        if (asset.status === 'Dalam Perbaikan' || asset.status === 'Butuh Kalibrasi') {
          assetPatch.status = 'Berfungsi';
        }
        if (activityType === 'Kalibrasi') {
          assetPatch.lastCalibration = completedDate;
          assetPatch.calibrationStatus = 'Terkalibrasi';
          const nextCal = addOneYear(completedDate);
          if (nextCal) assetPatch.nextCalibration = nextCal;
        }
      }
      updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, assetPatch));
      appendAudit(actorName, activityType, 'CREATE_MAINT', activityType + ' untuk ' + asset.assetCode + ' (' + status + ')', 'Sukses');
      return { ok: true, maintenance: rec };
    } finally {
      lock.releaseLock();
    }
  }

  // 9. UPDATE MAINTENANCE STATUS
  if (action === 'updateMaintenanceStatus') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const status = String(data.status || '').trim();
      const list = sheetToObjects(SHEETS.MAINTENANCE);
      const item = list.find((m) => String(m.id) === id);
      if (!item) throw new Error('Data kegiatan tidak ditemukan.');

      const ts = nowIso();
      const completedDate = status === 'Selesai' ? (item.completedDate || todayIso()) : item.completedDate;
      const updated = Object.assign({}, item, { status: status, completedDate: completedDate });
      updateRowById(SHEETS.MAINTENANCE, id, updated);

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === String(item.assetCode).toLowerCase());
      if (asset) {
        const assetPatch = { updatedAt: ts };
        if (status === 'In Progress' && item.activityType === 'Maintenance') {
          assetPatch.status = 'Dalam Perbaikan';
        } else if (status === 'Selesai') {
          if (asset.status === 'Dalam Perbaikan' || asset.status === 'Butuh Kalibrasi') {
            assetPatch.status = 'Berfungsi';
          }
          if (item.activityType === 'Kalibrasi') {
            assetPatch.lastCalibration = completedDate;
            assetPatch.calibrationStatus = 'Terkalibrasi';
            const nextCal = addOneYear(completedDate);
            if (nextCal) assetPatch.nextCalibration = nextCal;
          }
        }
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, assetPatch));
      }

      if (status === 'Selesai') {
        const reports = sheetToObjects(SHEETS.REPORTS);
        reports.forEach((rep) => {
          if (String(rep.maintenanceId || '') === id && String(rep.status || '') !== 'Selesai') {
            updateRowById(SHEETS.REPORTS, rep.id, Object.assign({}, rep, {
              status: 'Selesai',
              resolvedBy: actorName,
              resolvedAt: ts
            }));
          }
        });
      }

      appendAudit(actorName, item.activityType || 'Maintenance', 'UPDATE_MAINT_STATUS', item.assetCode + ' -> ' + status, 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 9B. SUBMIT LAPORAN KENDALA ASET (QR / DETAIL ASET — KHUSUS PETUGAS LOGIN)
  if (action === 'submitAssetReport') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const assetKey = String(data.assetId || data.assetCode || '').trim().toLowerCase();
      const categoryIssue = String(data.categoryIssue || '').trim();
      const urgency = String(data.urgency || 'Segera (Hari Ini)').trim();
      const description = String(data.description || '').trim();
      const currentLocation = String(data.location || '').trim();
      const autoCreateMaint = data.autoCreateMaint !== false;

      if (!assetKey || !categoryIssue || !description) {
        throw new Error('Kode aset, kategori kendala, dan deskripsi laporan wajib diisi.');
      }

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) =>
        String(a.id || '').trim().toLowerCase() === assetKey ||
        String(a.assetCode || '').trim().toLowerCase() === assetKey
      );
      if (!asset) throw new Error('Aset tidak ditemukan di database.');

      const ts = nowIso();
      const today = todayIso();
      const reportId = generateId('RPT');

      // Tentukan pembaruan status operasional aset
      let nextAssetStatus = asset.status;
      if (categoryIssue === 'Butuh Kalibrasi') {
        nextAssetStatus = 'Butuh Kalibrasi';
      } else if (urgency === 'Darurat (Hentikan Pakai)') {
        nextAssetStatus = categoryIssue === 'Rusak Berat' ? 'Rusak Berat' : 'Dalam Perbaikan';
      } else if (data.setAssetStatus) {
        nextAssetStatus = String(data.setAssetStatus);
      }

      // Buat jadwal tindak lanjut otomatis di Maintenance jika dicentang atau Darurat
      let maintenanceId = '';
      if (autoCreateMaint || urgency === 'Darurat (Hentikan Pakai)') {
        const isCal = categoryIssue === 'Butuh Kalibrasi';
        const mntRec = {
          id: generateId('MNT'),
          assetCode: asset.assetCode,
          assetName: asset.assetName,
          location: currentLocation || asset.location,
          activityType: isCal ? 'Kalibrasi' : 'Maintenance',
          scheduleDate: today,
          completedDate: '',
          status: urgency === 'Darurat (Hentikan Pakai)' ? 'In Progress' : 'Terjadwal',
          pic: 'Teknisi Medis / Kalibrasi',
          notes: '[' + reportId + ' • ' + urgency + '] ' + categoryIssue + ': ' + description + ' (Pelapor: ' + actorName + ')',
          createdAt: ts
        };
        appendObject(SHEETS.MAINTENANCE, mntRec);
        maintenanceId = mntRec.id;
      }

      // Perbarui master Assets bila status atau lokasi temuan berubah
      const assetPatch = { updatedAt: ts };
      let shouldUpdateAsset = false;
      if (nextAssetStatus && nextAssetStatus !== asset.status) {
        assetPatch.status = nextAssetStatus;
        shouldUpdateAsset = true;
      }
      if (currentLocation && currentLocation !== asset.location) {
        assetPatch.location = currentLocation;
        shouldUpdateAsset = true;
      }
      if (shouldUpdateAsset) {
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, assetPatch));
      }

      const reportRec = {
        id: reportId,
        reportDate: today,
        assetId: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.assetName,
        location: currentLocation || asset.location,
        categoryIssue: categoryIssue,
        urgency: urgency,
        description: description,
        reporterName: actorName,
        reporterRole: role,
        appliedAssetStatus: nextAssetStatus,
        maintenanceId: maintenanceId,
        status: maintenanceId ? 'Diproses' : 'Baru',
        resolvedBy: '',
        resolvedAt: '',
        createdAt: ts,
        reportType: categoryIssue === 'Perpindahan Lokasi' ? 'Perpindahan Lokasi' : 'Kerusakan',
        reporterContact: '',
        source: 'Internal-Petugas',
        appliedLocation: currentLocation && currentLocation !== asset.location ? currentLocation : ''
      };
      appendObject(SHEETS.REPORTS, reportRec);

      appendAudit(
        actorName,
        'Pelaporan QR',
        'CREATE_REPORT',
        'Laporan ' + reportId + ' untuk ' + asset.assetCode + ' (' + categoryIssue + ' • ' + urgency + ')',
        'Sukses'
      );

      return { ok: true, report: reportRec };
    } finally {
      lock.releaseLock();
    }
  }

  // 9C. TANDAI LAPORAN KENDALA SELESAI
  if (action === 'resolveAssetReport') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const reports = sheetToObjects(SHEETS.REPORTS);
      const rep = reports.find((r) => String(r.id) === id);
      if (!rep) throw new Error('Data laporan tidak ditemukan.');

      const ts = nowIso();
      const updatedRep = Object.assign({}, rep, {
        status: 'Selesai',
        resolvedBy: actorName,
        resolvedAt: ts
      });
      updateRowById(SHEETS.REPORTS, id, updatedRep);

      if (rep.maintenanceId) {
        const mnts = sheetToObjects(SHEETS.MAINTENANCE);
        const mnt = mnts.find((m) => String(m.id) === String(rep.maintenanceId));
        if (mnt && mnt.status !== 'Selesai') {
          updateRowById(SHEETS.MAINTENANCE, mnt.id, Object.assign({}, mnt, {
            status: 'Selesai',
            completedDate: mnt.completedDate || todayIso()
          }));
        }
      }

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.id) === String(rep.assetId) || String(a.assetCode).toLowerCase() === String(rep.assetCode).toLowerCase());
      if (asset && (asset.status === 'Dalam Perbaikan' || asset.status === 'Butuh Kalibrasi')) {
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, {
          status: 'Berfungsi',
          updatedAt: ts
        }));
      }

      appendAudit(actorName, 'Pelaporan QR', 'RESOLVE_REPORT', 'Menyelesaikan laporan ' + id + ' (' + rep.assetCode + ')', 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 9D. VERIFIKASI & TERAPKAN LAPORAN (KHUSUS LAPORAN BERSTATUS "Baru", UMUMNYA DARI PUBLIK)
  // Begitu diverifikasi, status/lokasi aset diterapkan OTOMATIS dan tiket tindak lanjut
  // Pemeliharaan/Kalibrasi dibuat (untuk laporan Kerusakan). Khusus Perpindahan Lokasi,
  // perubahan lokasi juga dicatat sebagai riwayat Mutasi resmi.
  if (action === 'verifyAssetReport') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const reports = sheetToObjects(SHEETS.REPORTS);
      const rep = reports.find((r) => String(r.id) === id);
      if (!rep) throw new Error('Data laporan tidak ditemukan.');
      if (rep.status !== 'Baru') throw new Error('Laporan ini sudah pernah diverifikasi/diproses sebelumnya.');

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) =>
        String(a.id) === String(rep.assetId) ||
        String(a.assetCode).toLowerCase() === String(rep.assetCode).toLowerCase()
      );
      if (!asset) throw new Error('Aset terkait laporan ini tidak ditemukan.');

      const ts = nowIso();
      const today = todayIso();
      const isMove = rep.reportType === 'Perpindahan Lokasi';
      let nextAssetStatus = asset.status;
      let appliedLocation = '';
      const assetPatch = { updatedAt: ts };
      let shouldUpdateAsset = false;

      if (isMove) {
        if (rep.location && rep.location !== asset.location) {
          assetPatch.location = rep.location;
          appliedLocation = rep.location;
          shouldUpdateAsset = true;
          appendObject(SHEETS.MUTATIONS, {
            id: generateId('MUT'),
            date: today,
            assetCode: asset.assetCode,
            assetName: asset.assetName,
            fromLocation: asset.location,
            toLocation: rep.location,
            officer: actorName + ' (Verifikasi Laporan ' + rep.id + ')',
            status: 'Selesai',
            notes: 'Berdasarkan laporan perpindahan lokasi dari ' + rep.reporterName + ' (' + rep.source + ')',
            createdAt: ts
          });
        }
      } else {
        if (rep.categoryIssue === 'Butuh Kalibrasi') {
          nextAssetStatus = 'Butuh Kalibrasi';
        } else if (rep.urgency === 'Darurat (Hentikan Pakai)') {
          nextAssetStatus = rep.categoryIssue === 'Rusak Berat' ? 'Rusak Berat' : 'Dalam Perbaikan';
        } else {
          nextAssetStatus = 'Dalam Perbaikan';
        }
        if (nextAssetStatus !== asset.status) {
          assetPatch.status = nextAssetStatus;
          shouldUpdateAsset = true;
        }
      }
      if (shouldUpdateAsset) {
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, assetPatch));
      }

      // Buat tiket tindak lanjut Pemeliharaan/Kalibrasi untuk laporan Kerusakan
      let maintenanceId = '';
      if (!isMove) {
        const isCal = rep.categoryIssue === 'Butuh Kalibrasi';
        const mntRec = {
          id: generateId('MNT'),
          assetCode: asset.assetCode,
          assetName: asset.assetName,
          location: assetPatch.location || asset.location,
          activityType: isCal ? 'Kalibrasi' : 'Maintenance',
          scheduleDate: today,
          completedDate: '',
          status: rep.urgency === 'Darurat (Hentikan Pakai)' ? 'In Progress' : 'Terjadwal',
          pic: 'Teknisi Medis / Kalibrasi',
          notes: '[' + rep.id + ' • ' + (rep.source || '-') + '] ' + rep.categoryIssue + ': ' + rep.description + ' (Pelapor: ' + rep.reporterName + ')',
          createdAt: ts
        };
        appendObject(SHEETS.MAINTENANCE, mntRec);
        maintenanceId = mntRec.id;
      }

      const isDone = isMove; // Perpindahan lokasi selesai begitu diverifikasi & diterapkan
      updateRowById(SHEETS.REPORTS, id, Object.assign({}, rep, {
        appliedAssetStatus: isMove ? rep.appliedAssetStatus : nextAssetStatus,
        appliedLocation: appliedLocation,
        maintenanceId: maintenanceId,
        status: isDone ? 'Selesai' : 'Diproses',
        resolvedBy: isDone ? actorName : rep.resolvedBy,
        resolvedAt: isDone ? ts : rep.resolvedAt
      }));

      appendAudit(actorName, 'Pelaporan Kerusakan', 'VERIFY_REPORT', 'Memverifikasi & menerapkan laporan ' + id + ' (' + asset.assetCode + ' • ' + rep.reportType + ')', 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 9E. TOLAK / ARSIPKAN LAPORAN (laporan keliru, duplikat, atau tidak relevan)
  if (action === 'rejectAssetReport') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const reason = String(data.reason || '').trim();
      const reports = sheetToObjects(SHEETS.REPORTS);
      const rep = reports.find((r) => String(r.id) === id);
      if (!rep) throw new Error('Data laporan tidak ditemukan.');
      if (rep.status !== 'Baru') throw new Error('Hanya laporan berstatus Baru yang dapat ditolak/diarsipkan.');

      const ts = nowIso();
      updateRowById(SHEETS.REPORTS, id, Object.assign({}, rep, {
        status: 'Ditolak',
        resolvedBy: actorName,
        resolvedAt: ts,
        description: rep.description + (reason ? ' [Ditolak: ' + reason + ']' : '')
      }));

      appendAudit(actorName, 'Pelaporan Kerusakan', 'REJECT_REPORT', 'Menolak/mengarsipkan laporan ' + id + ' (' + rep.assetCode + ')' + (reason ? ' — ' + reason : ''), 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 10. SAVE MUTATION
  if (action === 'saveMutation') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const code = String(data.assetCode || '').trim();
      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === code.toLowerCase());
      if (!asset) throw new Error('Kode aset tidak ditemukan.');

      const toLocation = String(data.toLocation || '').trim();
      if (!toLocation) throw new Error('Lokasi tujuan wajib diisi.');
      const ts = nowIso();

      const rec = {
        id: generateId('MUT'),
        date: formatCellDate(data.date) || todayIso(),
        assetCode: asset.assetCode,
        assetName: asset.assetName,
        fromLocation: asset.location,
        toLocation: toLocation,
        officer: String(data.officer || actorName),
        status: 'Selesai',
        notes: String(data.notes || ''),
        createdAt: ts
      };
      appendObject(SHEETS.MUTATIONS, rec);
      updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, { location: toLocation, updatedAt: ts }));
      appendAudit(actorName, 'Mutasi', 'CREATE_MUTATION', 'Mutasi ' + asset.assetCode + ' dari ' + asset.location + ' ke ' + toLocation, 'Sukses');
      return { ok: true, mutation: rec };
    } finally {
      lock.releaseLock();
    }
  }

  // 11. SAVE LOAN
  if (action === 'saveLoan') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const code = String(data.assetCode || '').trim();
      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === code.toLowerCase());
      if (!asset) throw new Error('Kode aset tidak ditemukan.');

      const toLocation = String(data.toLocation || '').trim();
      const borrower = String(data.borrower || '').trim();
      if (!toLocation || !borrower) throw new Error('Lokasi tujuan dan nama peminjam wajib diisi.');
      const ts = nowIso();

      const rec = {
        id: generateId('LON'),
        date: formatCellDate(data.date) || todayIso(),
        assetCode: asset.assetCode,
        assetName: asset.assetName,
        fromLocation: asset.location,
        toLocation: toLocation,
        borrower: borrower,
        returnDate: '',
        status: 'Dipinjam',
        notes: String(data.notes || ''),
        createdAt: ts
      };
      appendObject(SHEETS.LOANS, rec);
      updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, { status: 'Dipinjam', updatedAt: ts }));
      appendAudit(actorName, 'Peminjaman', 'CREATE_LOAN', 'Peminjaman ' + asset.assetCode + ' oleh ' + borrower + ' ke ' + toLocation, 'Sukses');
      return { ok: true, loan: rec };
    } finally {
      lock.releaseLock();
    }
  }

  // 12. RETURN LOAN
  if (action === 'returnLoan') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      const loans = sheetToObjects(SHEETS.LOANS);
      const loan = loans.find((l) => String(l.id) === id);
      if (!loan) throw new Error('Data peminjaman tidak ditemukan.');

      const ts = nowIso();
      const retDate = todayIso();
      updateRowById(SHEETS.LOANS, id, Object.assign({}, loan, { status: 'Dikembalikan', returnDate: retDate }));

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === String(loan.assetCode).toLowerCase());
      if (asset) {
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, {
          location: loan.fromLocation || asset.location,
          status: 'Berfungsi',
          updatedAt: ts
        }));
      }
      appendAudit(actorName, 'Peminjaman', 'RETURN_LOAN', 'Pengembalian aset ' + loan.assetCode + ' dari ' + loan.borrower, 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 13. IMPORT ASSETS BATCH
  if (action === 'importAssetsBatch') {
    const lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      const records = Array.isArray(data.records) ? data.records : [];
      const fileName = String(data.fileName || 'Import_File');
      if (!records.length) throw new Error('Tidak ada record yang dikirim.');

      const sh = getDb().getSheetByName(SHEETS.ASSETS);
      const existingList = sheetToObjects(SHEETS.ASSETS);
      const byCode = {};
      existingList.forEach((a, idx) => {
        byCode[String(a.assetCode || '').trim().toLowerCase()] = { rowIdx: idx + 2, item: a };
      });

      const ts = nowIso();
      let inserted = 0;
      let updated = 0;
      const toAppend = [];

      records.forEach((rec) => {
        const code = String(rec.assetCode || '').trim();
        const name = String(rec.assetName || '').trim();
        if (!code || !name) return;
        const key = code.toLowerCase();

        if (byCode[key]) {
          const entry = byCode[key];
          const merged = Object.assign({}, entry.item, {
            assetCode: code,
            assetName: name,
            brandModel: rec.brandModel !== undefined && rec.brandModel !== '' ? String(rec.brandModel) : entry.item.brandModel,
            serialNumber: rec.serialNumber !== undefined && rec.serialNumber !== '' ? String(rec.serialNumber) : entry.item.serialNumber,
            category: rec.category !== undefined && rec.category !== '' ? String(rec.category) : entry.item.category,
            location: rec.location !== undefined && rec.location !== '' ? String(rec.location) : entry.item.location,
            purchaseDate: rec.purchaseDate ? formatCellDate(rec.purchaseDate) : entry.item.purchaseDate,
            purchasePrice: rec.purchasePrice !== undefined && rec.purchasePrice !== '' ? Number(rec.purchasePrice) : entry.item.purchasePrice,
            vendor: rec.vendor !== undefined && rec.vendor !== '' ? String(rec.vendor) : entry.item.vendor,
            condition: rec.condition !== undefined && rec.condition !== '' ? String(rec.condition) : entry.item.condition,
            status: rec.status !== undefined && rec.status !== '' ? String(rec.status) : entry.item.status,
            lastCalibration: rec.lastCalibration ? formatCellDate(rec.lastCalibration) : entry.item.lastCalibration,
            nextCalibration: rec.nextCalibration ? formatCellDate(rec.nextCalibration) : entry.item.nextCalibration,
            calibrationStatus: rec.calibrationStatus !== undefined && rec.calibrationStatus !== '' ? String(rec.calibrationStatus) : entry.item.calibrationStatus,
            notes: rec.notes !== undefined && rec.notes !== '' ? String(rec.notes) : entry.item.notes,
            updatedAt: ts
          });
          const rowValues = HEADERS.Assets.map((h) => merged[h] === undefined ? '' : merged[h]);
          sh.getRange(entry.rowIdx, 1, 1, HEADERS.Assets.length).setValues([rowValues]);
          updated++;
        } else {
          const newObj = {
            id: generateId('AST'),
            assetCode: code,
            assetName: name,
            brandModel: String(rec.brandModel || ''),
            serialNumber: String(rec.serialNumber || ''),
            category: String(rec.category || 'Medis Anestesi'),
            location: String(rec.location || 'OK 1'),
            purchaseDate: formatCellDate(rec.purchaseDate),
            purchasePrice: rec.purchasePrice === '' || rec.purchasePrice === undefined ? '' : Number(rec.purchasePrice),
            vendor: String(rec.vendor || ''),
            condition: String(rec.condition || 'Baik'),
            status: String(rec.status || 'Berfungsi'),
            lastCalibration: formatCellDate(rec.lastCalibration),
            nextCalibration: formatCellDate(rec.nextCalibration),
            calibrationStatus: String(rec.calibrationStatus || 'Terjadwal'),
            notes: String(rec.notes || ''),
            photoUrl: '',
            docName: String(rec.docName || ''),
            createdAt: ts,
            updatedAt: ts
          };
          toAppend.push(HEADERS.Assets.map((h) => newObj[h]));
          inserted++;
        }
      });

      if (toAppend.length) {
        sh.getRange(sh.getLastRow() + 1, 1, toAppend.length, HEADERS.Assets.length).setValues(toAppend);
      }

      const summary = inserted + ' aset baru, ' + updated + ' diperbarui';
      appendObject(SHEETS.MIGRATIONS, {
        id: generateId('MIG'),
        date: todayIso(),
        fileName: fileName,
        recordCount: inserted + updated,
        operator: actorName,
        status: 'Berhasil',
        summary: summary
      });
      appendAudit(actorName, 'Migrasi Data', 'IMPORT_BATCH', 'Migrasi dari ' + fileName + ': ' + summary, 'Sukses');
      return { ok: true, inserted: inserted, updated: updated };
    } finally {
      lock.releaseLock();
    }
  }

  // 14. SAVE USER (CREATE)
  if (action === 'saveUser') {
    const name = String(data.name || '').trim();
    const username = String(data.username || '').trim().toLowerCase();
    const roleVal = String(data.role || 'Perawat Anestesi').trim();
    const password = String(data.password || 'RSUA@2026');
    if (!name || !username) throw new Error('Nama lengkap dan username/email wajib diisi.');

    const users = sheetToObjects(SHEETS.USERS);
    if (users.some((u) => String(u.username || '').trim().toLowerCase() === username)) {
      throw new Error('Username/email "' + username + '" sudah terdaftar.');
    }
    const newUser = {
      id: generateId('USR'),
      name: name,
      username: username,
      passwordHash: hashPassword(password),
      role: roleVal,
      unit: 'Instalasi Anestesi RSUA',
      active: 'Aktif',
      createdAt: nowIso()
    };
    appendObject(SHEETS.USERS, newUser);
    appendAudit(actorName, 'Pengguna', 'CREATE_USER', 'Menambahkan pengguna ' + name + ' (' + roleVal + ')', 'Sukses');
    return { ok: true };
  }

  // 14B. UPDATE USER (EDIT / ROLE / AKTIVASI / RESET PASSWORD)
  if (action === 'updateUser') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const id = String(data.id || '').trim();
      if (!id) throw new Error('ID pengguna tidak valid.');
      const users = sheetToObjects(SHEETS.USERS);
      const existing = users.find((u) => String(u.id) === id);
      if (!existing) throw new Error('Pengguna tidak ditemukan.');

      const newName = data.name !== undefined ? String(data.name).trim() : existing.name;
      const newRole = data.role !== undefined ? String(data.role).trim() : existing.role;
      const newActive = data.active !== undefined ? String(data.active).trim() : existing.active;
      const newPwd = data.password !== undefined && String(data.password).trim() !== '' ? hashPassword(String(data.password)) : existing.passwordHash;

      if (!newName) throw new Error('Nama pengguna tidak boleh kosong.');
      if (String(existing.id) === String(session.id) && newActive === 'Nonaktif') {
        throw new Error('Anda tidak dapat menonaktifkan akun yang sedang digunakan.');
      }

      const updated = Object.assign({}, existing, {
        name: newName,
        role: newRole,
        active: newActive,
        passwordHash: newPwd
      });
      updateRowById(SHEETS.USERS, id, updated);
      appendAudit(actorName, 'Pengguna', 'UPDATE_USER', 'Memperbarui pengguna ' + existing.username + ' (' + newRole + ', ' + newActive + ')', 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 15. SAVE SETTINGS
  if (action === 'saveSettings') {
    const sh = getDb().getSheetByName(SHEETS.SETTINGS);
    const map = getSettingsMap();
    if (data.hospitalName !== undefined) map.hospitalName = String(data.hospitalName).trim();
    if (data.departmentName !== undefined) map.departmentName = String(data.departmentName).trim();
    if (data.calibrationAlertDays !== undefined) map.calibrationAlertDays = String(data.calibrationAlertDays).trim();
    if (data.defaultLocations !== undefined) map.defaultLocations = String(data.defaultLocations).trim();

    const rows = Object.keys(map).map((k) => [k, map[k]]);
    if (sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
    }
    if (rows.length) {
      sh.getRange(2, 1, rows.length, 2).setValues(rows);
    }
    appendAudit(actorName, 'Pengaturan', 'UPDATE_SETTINGS', 'Memperbarui konfigurasi sistem AAMS RSUA', 'Sukses');
    return { ok: true };
  }

  return { ok: false, error: 'Aksi API tidak dikenali: ' + action };
}

/* ============ Helper Functions ============ */
function sheetToObjects(sheetName) {
  const sh = getDb().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return [];
  const headers = HEADERS[sheetName];
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
  return values.map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      let val = row[i];
      if (val instanceof Date) {
        if (['purchaseDate', 'lastCalibration', 'nextCalibration', 'scheduleDate', 'completedDate', 'date', 'returnDate'].indexOf(h) >= 0) {
          val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        } else {
          val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
        }
      }
      obj[h] = val === undefined || val === null ? '' : val;
    });
    return obj;
  });
}

function appendObject(sheetName, obj) {
  const sh = getDb().getSheetByName(sheetName);
  const headers = HEADERS[sheetName];
  const row = headers.map((h) => obj[h] === undefined || obj[h] === null ? '' : obj[h]);
  sh.appendRow(row);
}

function updateRowById(sheetName, id, updatedObj) {
  const sh = getDb().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return false;
  const headers = HEADERS[sheetName];
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      const row = headers.map((h) => updatedObj[h] === undefined || updatedObj[h] === null ? '' : updatedObj[h]);
      sh.getRange(i + 2, 1, 1, headers.length).setValues([row]);
      return true;
    }
  }
  return false;
}

function deleteRowById(sheetName, id) {
  const sh = getDb().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return null;
  const headers = HEADERS[sheetName];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(id)) {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = rows[i][idx]; });
      sh.deleteRow(i + 2);
      return obj;
    }
  }
  return null;
}

function getSettingsMap() {
  const rows = sheetToObjects(SHEETS.SETTINGS);
  const map = {};
  rows.forEach((r) => {
    if (r.key) map[String(r.key)] = String(r.value === undefined ? '' : r.value);
  });
  return map;
}

function appendAudit(actor, moduleName, actionName, detail, status) {
  try {
    appendObject(SHEETS.AUDIT, {
      id: generateId('AUD'),
      timestamp: nowIso(),
      actor: actor || 'Sistem',
      module: moduleName || '-',
      action: actionName || '-',
      detail: detail || '-',
      status: status || 'Sukses'
    });
  } catch (e) { /* abaikan error log */ }
}

function createSession(user) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const payload = JSON.stringify({
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    unit: user.unit
  });
  CacheService.getScriptCache().put('sess_' + token, payload, 21600);
  return token;
}

function verifySession(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('sess_' + token);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function hashPassword(pwd) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'AAMS_RSUA_SALT_' + String(pwd), Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + ((b < 0 ? b + 256 : b).toString(16))).slice(-2)).join('');
}

function generateId(prefix) {
  const rnd = Math.floor(1000 + Math.random() * 9000);
  const ts = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMddHHmmss');
  return prefix + '-' + ts + '-' + rnd;
}

function nowIso() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function todayIso() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function formatCellDate(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
}

function addOneYear(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return '';
  return (parseInt(m[1], 10) + 1) + '-' + m[2] + '-' + m[3];
}
