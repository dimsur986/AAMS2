/**
 * AAMS RSUA 3.0 — Backend Google Apps Script (Backward-Compatible + Additive Enhancements)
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
  Roles: ['id','name'],
  RolePermissions: ['id','role','action','allowed'],
  RoleDelegations: ['id','delegateId','delegatorId','location','startAt','endAt','status','reason','createdAt'],
  StockOpnames: ['id','location','status','startedBy','startedAt','closedBy','closedAt'],
  StockOpnameDetails: ['id','sessionId','assetId','assetCode','expectedLocation','result','actualLocation','notes','checkedBy','checkedAt'],
  Documents: ['id','assetId','type','name','fileId','uploadedBy','uploadedAt','status','verifiedBy','verifiedAt'],
  Notifications: ['id','userId','key','readAt'],
  ApprovalLogs: ['id','timestamp','actorId','actor','action','target','detail'],
  ReportAttachments: ['id','reportId','fileId','name','mime','size','createdAt'],
  ReportActivities: ['id','reportId','actor','action','detail','createdAt'],
  AssetReports: [
    'id', 'reportDate', 'assetId', 'assetCode', 'assetName', 'location',
    'categoryIssue', 'urgency', 'description', 'reporterName', 'reporterRole',
    'appliedAssetStatus', 'maintenanceId', 'status', 'resolvedBy', 'resolvedAt', 'createdAt',
    'reportType', 'reporterContact', 'source', 'appliedLocation', 'reporterId','reporterUnit','priority','observedCondition','initialActions' 
  ]
};

/* ============ HTTP Entry Points ============ */
function doGet(e) {
  return jsonOut({
    ok: true,
    service: 'AAMS RSUA 3.1 API',
    status: 'Online',
    timestamp: nowIso()
  });
}

function doPost(e) {
  try {
    if (!getDb().getSheetByName("RoleDelegations")) throw new Error("Database V3 belum diinisialisasi. Hubungi administrator.");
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
  const id=PropertiesService.getScriptProperties().getProperty("AAMS_SPREADSHEET_ID");
  return id?SpreadsheetApp.openById(id):SpreadsheetApp.getActiveSpreadsheet();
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
      const width=sh.getLastColumn();const existing=sh.getRange(1,1,1,width).getValues()[0];
      if(existing.some((h,i)=>h!==HEADERS[sheetName][i]))throw new Error('Header tidak cocok pada '+sheetName+'; migrasi dihentikan.');
      sh.getRange(1,width+1,1,HEADERS[sheetName].length-width).setValues([HEADERS[sheetName].slice(width)]);
    } else {const expected=HEADERS[sheetName];const existing=sh.getRange(1,1,1,expected.length).getValues()[0];if(existing.some((h,i)=>h!==expected[i]))throw new Error('Header tidak cocok pada '+sheetName);}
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
    throttleLogin(username);
    const users = sheetToObjects(SHEETS.USERS);
    const user = users.find((u) =>
      String(u.username || '').trim().toLowerCase() === username &&
      String(u.active || '').toLowerCase() === 'aktif'
    );
    if (!user || !["SUPER_ADMIN","PJR","NIC","PERAWAT"].includes(canonicalRole(user.role)) || !checkLoginPassword(user,password)) {
      appendAudit(username || 'Anonim', 'Auth', 'LOGIN_FAILED', 'Percobaan login gagal untuk ' + username, 'Gagal');
      return { ok: false, error: 'Username/email atau password salah, atau akun tidak aktif.' };
    }
    CacheService.getScriptCache().remove(loginKey(username));
    const sessionToken = createSession(user);
    appendAudit(user.name, 'Auth', 'LOGIN', 'Login berhasil ke AAMS RSUA 3.0', 'Sukses');
    return {
      ok: true,
      token: sessionToken,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: canonicalRole(user.role),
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
    if (!found || found.status==='Diarsipkan') {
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
        location: found.location,
        category: found.category,
        condition: found.condition,
        status: readiness(found) ? found.status : (found.status==="Berfungsi"?"Perlu Verifikasi":found.status),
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
  if (action === 'submitPublicAssetReport' || action === 'submitIncidentV31') {
    if(action==='submitIncidentV31') return submitIncidentV31(data,token);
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

      const cache=CacheService.getScriptCache(), rk='public_'+digest(String(asset.id)), rn=Number(cache.get(rk)||0);if(rn>=10)throw new Error('Batas laporan sementara tercapai. Hubungi petugas ruangan.');cache.put(rk,String(rn+1),600);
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
  if(action==='incidentMediaV31') return incidentMediaV31(data,session);
  const actorName = session.name || 'Pengguna';
  const role = String(session.role || '');
  const isAdmin = role === 'SUPER_ADMIN';
  if (!permitted(session,action,data)) return {ok:false,error:'Akses ditolak untuk tindakan ini.'};

  const extended = extendedAction(action,data,session);
  if (extended !== null) return extended;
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
        auditLogs: role === "PERAWAT" ? [] : auditLogs,
        users: isAdmin ? usersSafe : role==="PJR" ? usersSafe.filter(u=>canonicalRole(u.role)==="NIC").map(u=>({id:u.id,name:u.name,role:"NIC",active:u.active})) : [],
        permissions: effectivePermissions(session),
        delegations: sheetToObjects("RoleDelegations").filter(x=>isAdmin||role==="PJR"||x.delegateId===session.id),
        stockOpnames: sheetToObjects("StockOpnames"), stockDetails: sheetToObjects("StockOpnameDetails"),
        documents: sheetToObjects("Documents"), notifications: sheetToObjects("Notifications").filter(x=>x.userId===session.id),
        approvalLogs: sheetToObjects("ApprovalLogs").filter(x=>isAdmin||role==="PJR"||role==="NIC"||x.actorId===session.id||["APPROVED","REJECTED"].includes(x.action)).slice(-500).reverse(),
        rolePermissions: isAdmin ? sheetToObjects("RolePermissions") : [],
        settings: getSettingsMap(),
        reports: sheetToObjects(SHEETS.REPORTS).map(r=>role==="PERAWAT"&&r.reporterId!==session.id?{id:r.id,assetId:r.assetId,assetCode:r.assetCode,status:r.status}:r)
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
      if(!['Berfungsi','Dalam Perbaikan','Butuh Kalibrasi','Dipinjam','Rusak Berat','Perlu Verifikasi','Diarsipkan'].includes(data.status))throw new Error('Status aset tidak valid.');
      if(data.purchasePrice!=='' && (!Number.isFinite(Number(data.purchasePrice))||Number(data.purchasePrice)<0))throw new Error('Nilai perolehan tidak valid.');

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
        if(existing.assetCode!==code&&[SHEETS.MAINTENANCE,SHEETS.MUTATIONS,SHEETS.LOANS,SHEETS.REPORTS].some(n=>sheetToObjects(n).some(x=>x.assetCode===existing.assetCode)))throw new Error('Kode aset dengan histori tidak dapat diubah.');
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
      const deleted = sheetToObjects(SHEETS.ASSETS).find(a=>String(a.id)===id);
      if(deleted && sheetToObjects('Loans').some(l=>l.assetCode===deleted.assetCode&&l.status==='Dipinjam'))throw new Error('Aset dipinjam; tidak dapat diarsipkan.');
      if (deleted) updateRowById(SHEETS.ASSETS,id,Object.assign({},deleted,{status:"Diarsipkan",updatedAt:nowIso()}));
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
      if(!['Terjadwal','Pending','In Progress','Selesai','Terlambat'].includes(status))throw new Error('Status kegiatan tidak valid.');
      if(status==='Selesai'&&!String(data.notes||'').trim())throw new Error('Dokumentasikan hasil teknis terlebih dahulu.');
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
        // Status operasional tidak otomatis dipulihkan.
        if (activityType === 'Kalibrasi') {
          assetPatch.lastCalibration = completedDate;
          assetPatch.calibrationStatus = 'Terjadwal';
          const nextCal = validNextDate(data.nextCalibration,completedDate);
          if (nextCal) {assetPatch.nextCalibration = nextCal; assetPatch.calibrationStatus='Terkalibrasi';}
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
      if(!['Terjadwal','Pending','In Progress','Selesai','Terlambat'].includes(status))throw new Error('Status kegiatan tidak valid.');
      if(status==='Selesai'&&!String(data.evidence||'').trim())throw new Error('Bukti hasil teknis wajib dicatat.');
      const list = sheetToObjects(SHEETS.MAINTENANCE);
      const item = list.find((m) => String(m.id) === id);
      if (!item) throw new Error('Data kegiatan tidak ditemukan.');

      const ts = nowIso();
      const completedDate = status === 'Selesai' ? (item.completedDate || todayIso()) : item.completedDate;
      const updated = Object.assign({}, item, { status: status, completedDate: completedDate, notes:String(item.notes||'')+(data.evidence?' | Bukti hasil: '+data.evidence:'') });
      updateRowById(SHEETS.MAINTENANCE, id, updated);

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === String(item.assetCode).toLowerCase());
      if (asset) {
        const assetPatch = { updatedAt: ts };
        if (status === 'In Progress' && item.activityType === 'Maintenance') {
          assetPatch.status = 'Dalam Perbaikan';
        } else if (status === 'Selesai') {
          // Status operasional tidak otomatis dipulihkan.
          if (item.activityType === 'Kalibrasi') {
            assetPatch.lastCalibration = completedDate;
            assetPatch.calibrationStatus = 'Terjadwal';
            const nextCal = validNextDate(data.nextCalibration,completedDate);
            if (nextCal) {assetPatch.nextCalibration = nextCal; assetPatch.calibrationStatus='Terkalibrasi';}
          }
        }
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, assetPatch));
      }


      appendAudit(actorName, item.activityType || 'Maintenance', 'UPDATE_MAINT_STATUS', item.assetCode + ' -> ' + status, 'Sukses');
      return { ok: true };
    } finally {
      lock.releaseLock();
    }
  }

  // 9B. SUBMIT LAPORAN KENDALA ASET (QR / DETAIL ASET — KHUSUS PETUGAS LOGIN)
  if (action === 'submitAssetReport') {
    if(data.priority) return submitIncidentV31(data,token);
    const asset = sheetToObjects('Assets').find(a=>String(a.id)===String(data.assetId)||a.assetCode===data.assetCode);
    if (!asset || !String(data.description||'').trim() || !String(data.categoryIssue||'').trim()) throw new Error('Data laporan tidak lengkap.');
    const rec={id:generateId('RPT'),reportDate:todayIso(),assetId:asset.id,assetCode:asset.assetCode,assetName:asset.assetName,location:data.location||asset.location,categoryIssue:data.categoryIssue,urgency:data.urgency||'Rutin',description:data.description,reporterName:actorName,reporterRole:role,status:'Baru',source:'Internal-Petugas',reportType:data.categoryIssue==='Perpindahan Lokasi'?'Perpindahan Lokasi':'Kerusakan',createdAt:nowIso()};
    appendObject('AssetReports',rec); appendAudit(actorName,'Pelaporan','CREATE_REPORT',rec.id,'Sukses'); return {ok:true,report:rec};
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

      if(role!=='SUPER_ADMIN'&&role!=='PJR'&&!(role==='NIC'&&activeDelegations(session).some(d=>d.location===rep.location)))throw new Error('Penutupan khusus PJR atau delegasi aktif.');
      if (rep.status !== 'Diproses') throw new Error('Laporan harus diverifikasi dan diproses sebelum ditutup.');
      if (rep.maintenanceId && !sheetToObjects(SHEETS.MAINTENANCE).some(m=>m.id===rep.maintenanceId && m.status==='Selesai')) throw new Error('Tindak lanjut terkait belum selesai.');
      const ts = nowIso();
      updateRowById(SHEETS.REPORTS,id,Object.assign({},rep,{status:'Selesai',resolvedBy:actorName,resolvedAt:ts}));
      incidentActivity(id,actorName,'CLOSED','Laporan ditutup');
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
      if (!asset || asset.status==='Diarsipkan') throw new Error('Aset terkait tidak ditemukan atau telah diarsipkan.');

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

      incidentActivity(id,actorName,'VERIFIED','Laporan diverifikasi');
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

      incidentActivity(id,actorName,'REJECTED',reason);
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

      if(['Dipinjam','Diarsipkan'].includes(asset.status))throw new Error('Aset dipinjam atau diarsipkan.');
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
      if (!readiness(asset) || sheetToObjects('Loans').some(l=>l.assetCode===asset.assetCode&&l.status==='Dipinjam')) throw new Error('Aset tidak tersedia atau belum memenuhi kriteria kesiapan.');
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
      updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, { status: 'Dipinjam', location:toLocation, updatedAt: ts }));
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
      if (!loan || loan.status!=='Dipinjam') throw new Error('Peminjaman aktif tidak ditemukan.');

      const ts = nowIso();
      const retDate = todayIso();
      updateRowById(SHEETS.LOANS, id, Object.assign({}, loan, { status: 'Dikembalikan', returnDate: retDate }));

      const assets = sheetToObjects(SHEETS.ASSETS);
      const asset = assets.find((a) => String(a.assetCode).toLowerCase() === String(loan.assetCode).toLowerCase());
      if (asset) {
        updateRowById(SHEETS.ASSETS, asset.id, Object.assign({}, asset, {
          location: loan.fromLocation || asset.location,
          status: asset.status==='Dipinjam' ? 'Perlu Verifikasi' : asset.status,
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
          const rowValues = HEADERS.Assets.map((h) => safeCell(merged[h]));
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
          if (toAppend.some(r=>String(r[1]).toLowerCase()===key)) throw new Error("Kode duplikat dalam impor: "+code);
          toAppend.push(HEADERS.Assets.map((h) => safeCell(newObj[h])));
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
    const password = String(data.password || '');
    validatePassword(password);
    if (!['PJR','NIC','PERAWAT'].includes(roleVal)) throw new Error('Role tidak valid; akun admin tunggal hanya dibuat via setup.');
    if (!name || !username) throw new Error('Nama lengkap dan username/email wajib diisi.');

    const users = sheetToObjects(SHEETS.USERS);
    if (users.some((u) => String(u.username || '').trim().toLowerCase() === username)) {
      throw new Error('Username/email "' + username + '" sudah terdaftar.');
    }
    const newUser = {
      id: generateId('USR'),
      name: name,
      username: username,
      passwordHash: newPasswordHash(password),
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
      const newRole = data.role !== undefined ? String(data.role).trim() : canonicalRole(existing.role);
      const newActive = data.active !== undefined ? String(data.active).trim() : existing.active;
      if (data.password) validatePassword(String(data.password));
      if (canonicalRole(existing.role)==='SUPER_ADMIN' && (newRole!=='SUPER_ADMIN'||newActive!=='Aktif')) throw new Error('Admin tunggal tidak boleh dinonaktifkan atau diubah role.');
      if (canonicalRole(existing.role)!=='SUPER_ADMIN' && !['PJR','NIC','PERAWAT'].includes(newRole)) throw new Error('Role tidak valid.');
      const newPwd = data.password ? newPasswordHash(String(data.password)) : existing.passwordHash;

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

    const rows = Object.keys(map).map((k) => [safeCell(k), safeCell(map[k])]);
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
  const row = headers.map((h) => safeCell(obj[h]));
  sh.appendRow(row);
}

function updateRowById(sheetName, id, updatedObj) {
  const sh = getDb().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return false;
  const headers = HEADERS[sheetName];
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      const row = headers.map((h) => safeCell(updatedObj[h]));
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
    unit: user.unit, fingerprint:user.passwordHash
  });
  CacheService.getScriptCache().put('sess_' + token, payload, 21600);
  return token;
}

function verifySession(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('sess_' + token);
  if (!raw) return null;
  try {
    const cached=JSON.parse(raw);
    const current=sheetToObjects("Users").find(u=>u.id===cached.id);
    if(!current||current.active!=="Aktif"||cached.fingerprint!==current.passwordHash) return null;
    if(!['SUPER_ADMIN','PJR','NIC','PERAWAT'].includes(canonicalRole(current.role)))return null;
    return {id:current.id,name:current.name,username:current.username,role:canonicalRole(current.role),unit:current.unit};
  } catch (e) {
    return null;
  }
}

function hashPassword(pwd) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'AAMS_RSUA_SALT_' + String(pwd), Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + ((b < 0 ? b + 256 : b).toString(16))).slice(-2)).join('');
}

function generateId(prefix) {
  return prefix+'-'+Utilities.getUuid();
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

/* ============ V3 policy and operations ============ */
const V3_ACTIONS=['getAllData','saveAsset','deleteAsset','saveMaintenance','updateMaintenanceStatus','submitAssetReport','verifyAssetReport','rejectAssetReport','resolveAssetReport','saveMutation','saveLoan','returnLoan','importAssetsBatch','saveUser','updateUser','saveSettings','savePermission','delegateRole','endDelegation','startStock','checkStock','closeStock','uploadDocument','verifyDocument','markNotification','requestTransaction','approveTransaction','changePassword','backupDatabase'];
const V3_BASE={
 PERAWAT:['getAllData','submitAssetReport','checkStock','markNotification','requestTransaction','changePassword'],
 NIC:['getAllData','submitAssetReport','verifyAssetReport','rejectAssetReport','resolveAssetReport','saveMaintenance','updateMaintenanceStatus','saveLoan','returnLoan','uploadDocument','checkStock','startStock','markNotification','requestTransaction','approveTransaction','changePassword'],
 PJR:['getAllData','saveAsset','deleteAsset','saveMaintenance','updateMaintenanceStatus','submitAssetReport','verifyAssetReport','rejectAssetReport','resolveAssetReport','saveMutation','saveLoan','returnLoan','delegateRole','endDelegation','startStock','checkStock','closeStock','uploadDocument','verifyDocument','markNotification','requestTransaction','approveTransaction','changePassword']
};
const V3_ADMIN_ONLY=['importAssetsBatch','saveUser','updateUser','saveSettings','savePermission','backupDatabase'];
const V3_DELEGABLE=['saveAsset','saveMutation','closeStock','verifyDocument'];
function canonicalRole(r){return ({'Perawat Anestesi':'PERAWAT','Admin Instalasi Anestesi':'PJR','Teknisi Medis / Kalibrasi':'LEGACY_DISABLED'})[r]||String(r||'');}
function safeCell(x){if(x===null||x===undefined)return '';return typeof x==='string'&&/^[=+@-]/.test(x)?"'"+x:x;}
function validatePassword(p){if(p.length<8||p.length>128)throw new Error('Password 8–128 karakter wajib diisi.');}
function digest(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');}
function newPasswordHash(p){const salt=Utilities.getUuid();return 'v3$'+salt+'$'+slowDigest(p,salt);}
function slowDigest(p,salt){let h=salt+p;for(let i=0;i<4000;i++)h=digest(h+salt+p);return h;}
function checkLoginPassword(u,p){const h=String(u.passwordHash||'').split('$');return h.length===3&&h[0]==='v3'&&p.length<=128&&slowDigest(p,h[1])===h[2];}
function loginKey(u){return 'login_'+digest(u);}
function throttleLogin(u){const c=CacheService.getScriptCache(),k=loginKey(u),n=Number(c.get(k)||0);if(n>=5)throw new Error('Terlalu banyak percobaan. Coba kembali dalam 15 menit.');c.put(k,String(n+1),900);}
function activeDelegations(s){return sheetToObjects('RoleDelegations').filter(d=>d.delegateId===s.id&&d.status==='Aktif'&&Date.parse(d.startAt)<=Date.now()&&Date.parse(d.endAt)>Date.now());}
function targetLocation(data){const assets=sheetToObjects('Assets');const a=assets.find(x=>x.id===data.assetId||x.id===data.id||x.assetCode===data.assetCode);if(a)return a.location;const st=sheetToObjects('StockOpnames').find(x=>x.id===data.id||x.id===data.sessionId);if(st)return st.location;const d=sheetToObjects('Documents').find(x=>x.id===data.id);return d?(assets.find(x=>x.id===d.assetId)||{}).location:String(data.location||'');}
function permitted(s,action,data,overrides){
 if(!V3_ACTIONS.includes(action))return false;
 if(s.role==='SUPER_ADMIN')return true;
 if(V3_ADMIN_ONLY.includes(action)||!V3_BASE[s.role])return false;
 const override=(overrides||sheetToObjects('RolePermissions')).find(x=>x.role===s.role&&x.action===action);
 let base=override?String(override.allowed)==='true':V3_BASE[s.role].includes(action);
 if(base)return true;
 if(s.role==='NIC'&&V3_DELEGABLE.includes(action)){
   const loc=targetLocation(data||{});
   return activeDelegations(s).some(d=>loc===d.location && (action!=="saveAsset"||!data.location||data.location===d.location));
 }
 return false;
}
function effectivePermissions(s){const o=sheetToObjects('RolePermissions'),delegated=s.role==='NIC'&&activeDelegations(s).length>0;return V3_ACTIONS.filter(a=>permitted(s,a,{},o)||(delegated&&V3_DELEGABLE.includes(a)));}
function readiness(a){if(a.status!=='Berfungsi'||a.condition==='Rusak'||a.condition==='Rusak Berat')return false;const d=String(a.nextCalibration||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<todayIso())return false;return !sheetToObjects('AssetReports').some(r=>r.assetId===a.id&&['Baru','Diproses'].includes(r.status))&&!sheetToObjects('Maintenance').some(m=>m.assetCode===a.assetCode&&['In Progress','Pending'].includes(m.status));}
function approval(s,action,target,detail){appendObject('ApprovalLogs',{id:generateId('APR'),timestamp:nowIso(),actorId:s.id,actor:s.name,action:action,target:target,detail:detail||''});appendAudit(s.name,'Persetujuan',action,String(target)+' '+String(detail||''),'Sukses');}
function extendedAction(action,data,s){
 const actions=['savePermission','delegateRole','endDelegation','startStock','checkStock','closeStock','uploadDocument','verifyDocument','markNotification','requestTransaction','approveTransaction','changePassword','backupDatabase'];
 if(!actions.includes(action))return null;
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const id=String(data.id||'');
  if(action==='savePermission'){
   if(!['PJR','NIC','PERAWAT'].includes(data.role)||!V3_ACTIONS.includes(data.action)||V3_ADMIN_ONLY.includes(data.action)||['getAllData','changePassword','delegateRole','endDelegation'].includes(data.action))throw new Error('Izin ini tidak dapat diubah.');
   const rid=data.role+'_'+data.action,rec={id:rid,role:data.role,action:data.action,allowed:String(data.allowed===true)};
   if(!updateRowById('RolePermissions',rid,rec))appendObject('RolePermissions',rec);
   approval(s,action,rid,rec.allowed);
  }else if(action==='delegateRole'){
   const u=sheetToObjects('Users').find(x=>x.id===data.delegateId&&canonicalRole(x.role)==='NIC'&&x.active==='Aktif');
   const location=String(data.location||'').trim(),end=new Date(data.endAt);
   if(!u||!location||!String(data.reason||'').trim()||isNaN(+end)||+end<=Date.now()||+end>Date.now()+86400000*7)throw new Error('NIC, lokasi, alasan dan masa berlaku maksimal 7 hari diperlukan.');
   const rec={id:generateId('DEL'),delegateId:u.id,delegatorId:s.id,location,startAt:new Date().toISOString(),endAt:end.toISOString(),status:'Aktif',reason:String(data.reason),createdAt:nowIso()};
   appendObject('RoleDelegations',rec);approval(s,action,rec.id,location);
  }else if(action==='endDelegation'){
   const d=sheetToObjects('RoleDelegations').find(x=>x.id===id);if(!d)throw new Error('Delegasi tidak ditemukan.');
   updateRowById('RoleDelegations',id,Object.assign({},d,{status:'Dicabut'}));approval(s,action,id,'Dicabut');
  }else if(action==='startStock'){
   const loc=String(data.location||'').trim();if(!loc)throw new Error('Lokasi wajib.');
   if(sheetToObjects('StockOpnames').some(x=>x.location===loc&&x.status==='Aktif'))throw new Error('Sesi lokasi sudah aktif.');
   const rec={id:generateId('STK'),location:loc,status:'Aktif',startedBy:s.name,startedAt:nowIso()};appendObject('StockOpnames',rec);
   sheetToObjects('Assets').filter(a=>a.location===loc&&a.status!=='Diarsipkan').forEach(a=>appendObject('StockOpnameDetails',{id:generateId('STD'),sessionId:rec.id,assetId:a.id,assetCode:a.assetCode,expectedLocation:loc,result:'Belum diperiksa'}));approval(s,action,rec.id,loc);
  }else if(action==='checkStock'){
   const d=sheetToObjects('StockOpnameDetails').find(x=>x.id===id),st=d&&sheetToObjects('StockOpnames').find(x=>x.id===d.sessionId);
   if(!d||!st||st.status!=='Aktif'||!['Sesuai','Tidak ditemukan','Lokasi berbeda','Rusak'].includes(data.result))throw new Error('Pemeriksaan tidak valid.');
   updateRowById('StockOpnameDetails',id,Object.assign({},d,{result:data.result,actualLocation:data.actualLocation||'',notes:data.notes||'',checkedBy:s.name,checkedAt:nowIso()}));approval(s,action,id,data.result);
  }else if(action==='closeStock'){
   const st=sheetToObjects('StockOpnames').find(x=>x.id===id&&x.status==='Aktif');if(!st||sheetToObjects('StockOpnameDetails').some(d=>d.sessionId===id&&d.result==='Belum diperiksa'))throw new Error('Sesi belum lengkap.');
   updateRowById('StockOpnames',id,Object.assign({},st,{status:'Selesai',closedBy:s.name,closedAt:nowIso()}));approval(s,action,id,'Finalisasi');
  }else if(action==='uploadDocument'){
   const a=sheetToObjects('Assets').find(x=>x.id===data.assetId),folder=PropertiesService.getScriptProperties().getProperty('AAMS_DOCUMENT_FOLDER_ID');
   if(!a||!folder||!['application/pdf','image/jpeg','image/png'].includes(data.mime)||!data.base64||data.base64.length>7000000)throw new Error('Aset, folder Drive privat dan PDF/JPG/PNG maksimal 5 MB diperlukan.');
   const bytes=Utilities.base64Decode(data.base64);const file=DriveApp.getFolderById(folder).createFile(Utilities.newBlob(bytes,data.mime,String(data.name||'dokumen').slice(0,150)));
   const rec={id:generateId('DOC'),assetId:a.id,type:data.type||'Lainnya',name:file.getName(),fileId:file.getId(),uploadedBy:s.name,uploadedAt:nowIso(),status:'Menunggu verifikasi'};appendObject('Documents',rec);approval(s,action,rec.id,'Dokumen diunggah');
  }else if(action==='verifyDocument'){
   const d=sheetToObjects('Documents').find(x=>x.id===id);if(!d)throw new Error('Dokumen tidak ditemukan.');
   updateRowById('Documents',id,Object.assign({},d,{status:'Terverifikasi',verifiedBy:s.name,verifiedAt:nowIso()}));approval(s,action,id,'Verifikasi administratif');
  }else if(action==='markNotification'){
   const key=String(data.key||'').slice(0,150),rid=s.id+'_'+key,rec={id:rid,userId:s.id,key,readAt:nowIso()};if(!updateRowById('Notifications',rid,rec))appendObject('Notifications',rec);
  }else if(action==='requestTransaction'){
   if(!['saveLoan','saveMutation'].includes(data.kind)||!data.assetCode||!data.toLocation)throw new Error('Pengajuan tidak lengkap.');
   const rec={id:generateId('REQ'),timestamp:nowIso(),actorId:s.id,actor:s.name,action:'REQUEST_'+data.kind,target:data.assetCode,detail:JSON.stringify({toLocation:String(data.toLocation),borrower:String(data.borrower||s.name),notes:String(data.notes||'')})};appendObject('ApprovalLogs',rec);appendAudit(s.name,'Pengajuan',rec.action,rec.id,'Sukses');
  }else if(action==='approveTransaction'){
   const r=sheetToObjects('ApprovalLogs').find(x=>x.id===id&&String(x.action).startsWith('REQUEST_'));
   if(!r||sheetToObjects('ApprovalLogs').some(x=>x.target===id&&['APPROVED','REJECTED'].includes(x.action)))throw new Error('Pengajuan sudah diproses atau tidak ditemukan.');
   const kind=r.action.slice(8),a=sheetToObjects('Assets').find(x=>x.assetCode===r.target),d=JSON.parse(r.detail);
   if(!a||!permitted(s,kind,{assetCode:a.assetCode}))throw new Error('Tidak berwenang untuk transaksi ini.');
   if(data.reject===true){approval(s,'REJECTED',id,String(data.reason||''));return {ok:true};}
   if(kind==='saveLoan'){
    if(!readiness(a)||sheetToObjects('Loans').some(l=>l.assetCode===a.assetCode&&l.status==='Dipinjam'))throw new Error('Aset tidak tersedia.');
    appendObject('Loans',{id:generateId('LON'),date:todayIso(),assetCode:a.assetCode,assetName:a.assetName,fromLocation:a.location,toLocation:d.toLocation,borrower:d.borrower,status:'Dipinjam',notes:d.notes,createdAt:nowIso()});
    updateRowById('Assets',a.id,Object.assign({},a,{status:'Dipinjam',location:d.toLocation,updatedAt:nowIso()}));
   }else{
    if(['Dipinjam','Diarsipkan'].includes(a.status))throw new Error('Aset dipinjam atau diarsipkan.');
    appendObject('Mutations',{id:generateId('MUT'),date:todayIso(),assetCode:a.assetCode,assetName:a.assetName,fromLocation:a.location,toLocation:d.toLocation,officer:s.name,status:'Selesai',notes:d.notes,createdAt:nowIso()});
    updateRowById('Assets',a.id,Object.assign({},a,{location:d.toLocation,updatedAt:nowIso()}));
   }approval(s,'APPROVED',id,kind);
  }else if(action==='changePassword'){
   const u=sheetToObjects('Users').find(x=>x.id===s.id);if(!checkLoginPassword(u,String(data.oldPassword||'')))throw new Error('Password lama salah.');validatePassword(String(data.password||''));updateRowById('Users',u.id,Object.assign({},u,{passwordHash:newPasswordHash(data.password)}));approval(s,action,u.id,'Password diperbarui');
  }else if(action==='backupDatabase'){
   const folder=PropertiesService.getScriptProperties().getProperty('AAMS_BACKUP_FOLDER_ID');if(!folder)throw new Error('Folder backup privat belum dikonfigurasi.');
   const f=DriveApp.getFileById(getDb().getId()).makeCopy('AAMS_backup_'+nowIso(),DriveApp.getFolderById(folder));approval(s,action,f.getId(),'Backup dibuat');return {ok:true,fileId:f.getId()};
  }
  return {ok:true};
 }finally{lock.releaseLock();}
}
// Run only from Apps Script editor; set properties beforehand, removed after use.
function initializeAamsV3(){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const db=getDb();if(!db)throw new Error("Jalankan dari script yang terikat ke spreadsheet.");PropertiesService.getScriptProperties().setProperty("AAMS_SPREADSHEET_ID",db.getId());
  ensureDatabase();
  const p=PropertiesService.getScriptProperties(),email=String(p.getProperty('AAMS_ADMIN_EMAIL')||'').trim().toLowerCase(),password=String(p.getProperty('AAMS_ADMIN_PASSWORD')||'');
  const users=sheetToObjects('Users');
  if(users.filter(u=>u.role==='SUPER_ADMIN').length>1)throw new Error('Lebih dari satu admin terdeteksi.');
  if(!users.some(u=>u.role==='SUPER_ADMIN')){
   validatePassword(password);if(!email.includes('@'))throw new Error('Isi AAMS_ADMIN_EMAIL dan AAMS_ADMIN_PASSWORD pada Script Properties.');
   const old=users.find(u=>String(u.username).toLowerCase()===email),rec={id:old?old.id:generateId('USR'),name:'Super Administrator',username:email,passwordHash:newPasswordHash(password),role:'SUPER_ADMIN',unit:'Instalasi Anestesi',active:'Aktif',createdAt:old?old.createdAt:nowIso()};
   if(old)updateRowById('Users',old.id,rec);else appendObject('Users',rec);
  }
  ['SUPER_ADMIN','PJR','NIC','PERAWAT'].forEach(r=>{if(!sheetToObjects('Roles').some(x=>x.id===r))appendObject('Roles',{id:r,name:r});});
  p.deleteProperty('AAMS_ADMIN_PASSWORD');
 }finally{lock.releaseLock();}
}

function validNextDate(value,after){const x=formatCellDate(value);if(!/^\d{4}-\d{2}-\d{2}$/.test(x)||isNaN(Date.parse(x))||x<=String(after||''))return '';return x;}

/* V3.1: private media, additive migration, hybrid reporting. */
function migrateAamsV31(){const l=LockService.getScriptLock();l.waitLock(30000);try{ensureDatabase();}finally{l.releaseLock();}}
function incidentActivity(id,actor,action,detail){appendObject('ReportActivities',{id:generateId('ACT'),reportId:id,actor:actor,action:action,detail:detail||'',createdAt:nowIso()});}
function incidentText(v,max){return String(v||'').trim().slice(0,max);}
function submitIncidentV31(d,token){
 const s=token?verifySession(token):null;if(token&&!s)throw new Error('Sesi berakhir. Login kembali.');if(s&&!permitted(s,'submitAssetReport',d))throw new Error('Akses ditolak.');
 const l=LockService.getScriptLock();l.waitLock(30000);const files=[];let saved=false;
 try{
 const a=sheetToObjects('Assets').find(x=>String(x.id)===String(d.assetId)&&x.status!=='Diarsipkan');if(!a)throw new Error('Aset tidak ditemukan.');
 const name=s?s.name:incidentText(d.reporterName,120),unit=s?s.unit:incidentText(d.reporterUnit,120),contact=s?'':incidentText(d.reporterContact,100),desc=incidentText(d.description,2000),category=incidentText(d.categoryIssue,100),priority=String(d.priority||'');
 if(!name||!unit||(!s&&!contact)||!desc||!category||!['P1','P2','P3','P4'].includes(priority))throw new Error('Lengkapi identitas dan laporan.');
 const condition=String(d.observedCondition||'');if(!['Gangguan fungsi','Tidak berfungsi','Diduga tidak aman','Belum dipastikan'].includes(condition))throw new Error('Pilih kondisi alat.');
 const cache=CacheService.getScriptCache(),key='incident_'+digest(String(s?s.id:a.id)),n=Number(cache.get(key)||0);if(n>=5)throw new Error('Batas laporan sementara tercapai. Hubungi NIC.');cache.put(key,String(n+1),600);
 const media=Array.isArray(d.media)?d.media:[];if(media.length>6)throw new Error('Maksimal 6 lampiran.');let photos=0,videos=0,total=0;
 const id=generateId('RPT'),ts=nowIso();
 for(const m of media){const mime=String(m.mime),video=mime==='video/mp4'||mime==='video/webm';if(!video&&!['image/jpeg','image/png','image/webp'].includes(mime))throw new Error('Format media tidak didukung.');if(video?++videos>1:++photos>5)throw new Error('Maksimal 5 foto dan 1 video.');const b64=String(m.base64||'');if(!b64||b64.length>(video?28000000:7000000))throw new Error('Ukuran media melebihi batas.');const bytes=Utilities.base64Decode(b64);total+=bytes.length;if(bytes.length>(video?20:5)*1024*1024||total>25*1024*1024)throw new Error('Total media maksimal 25 MB.');if(video&&(!Number.isFinite(Number(m.duration))||Number(m.duration)<=0||Number(m.duration)>30))throw new Error('Video maksimal 30 detik.');const folder=PropertiesService.getScriptProperties().getProperty('AAMS_REPORT_FOLDER_ID');if(!folder)throw new Error('Folder media belum dikonfigurasi. Hubungi admin.');const filename=id+'_'+(files.length+1)+'_'+incidentText(m.name,100).replace(/[^a-zA-Z0-9._-]/g,'_');const f=DriveApp.getFolderById(folder).createFile(Utilities.newBlob(bytes,mime,filename));files.push({file:f,rec:{id:generateId('ATT'),reportId:id,fileId:f.getId(),name:filename,mime:mime,size:bytes.length,createdAt:ts}});}
 const urgency=priority==='P1'?'Darurat (Hentikan Pakai)':priority==='P4'?'Rutin':'Segera (Hari Ini)';
 const rec={id:id,reportDate:todayIso(),assetId:a.id,assetCode:a.assetCode,assetName:a.assetName,location:a.location,categoryIssue:category,urgency:urgency,priority:priority,description:desc,reporterName:name,reporterRole:s?s.role:'Publik (Non-Petugas)',reporterId:s?s.id:'',reporterUnit:unit,reporterContact:contact,observedCondition:condition,initialActions:incidentText(d.initialActions,500),status:'Baru',source:s?'Internal-Petugas':'Publik-QR',reportType:'Kerusakan',createdAt:ts};
 files.forEach(x=>appendObject('ReportAttachments',x.rec));appendObject('AssetReports',rec);saved=true;incidentActivity(id,name,'SUBMITTED','Laporan baru');appendAudit(name,'Pelaporan','CREATE_REPORT',id,'Sukses');return {ok:true,report:{id:id}};
 }catch(e){if(!saved)files.forEach(x=>{try{x.file.setTrashed(true);deleteRowById('ReportAttachments',x.rec.id);}catch(_) {}});throw e;}finally{l.releaseLock();}
}
function incidentMediaV31(d,s){const r=sheetToObjects('AssetReports').find(x=>x.id===d.reportId);if(!r||(!['SUPER_ADMIN','NIC','PJR'].includes(s.role)&&r.reporterId!==s.id))throw new Error('Akses laporan ditolak.');const list=sheetToObjects('ReportAttachments').filter(x=>x.reportId===r.id);if(!d.attachmentId)return {ok:true,attachments:list.map(x=>({id:x.id,name:x.name,mime:x.mime,size:x.size})),activities:sheetToObjects('ReportActivities').filter(x=>x.reportId===r.id)};const m=list.find(x=>x.id===d.attachmentId);if(!m)throw new Error('Media tidak ditemukan.');const b=DriveApp.getFileById(m.fileId).getBlob();return {ok:true,name:m.name,mime:m.mime,base64:Utilities.base64Encode(b.getBytes())};}
