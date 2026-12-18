/* =========================================================================
   AAMS RSUA 3.0 — Frontend Application Logic (GitHub Pages)
   Backend: fetch() POST ke Web App Google Apps Script -> Code.gs doPost
   ========================================================================= */
'use strict';

/* ============ Util ============ */
const $ = (id) => document.getElementById(id);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (v) => String(v === undefined || v === null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const store = {
  get(k, s) { try { return (s ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; } },
  set(k, v, s) { try { (s ? sessionStorage : localStorage).setItem(k, v); } catch (e) { /* abaikan */ } },
  del(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* abaikan */ } }
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DEFAULT_CATEGORIES = ['Medis Anestesi', 'Monitoring Pasien', 'Airway & Ventilasi', 'Infus & Syringe Pump', 'Penunjang Ruangan'];
const STATUS_LIST = ['Berfungsi', 'Dalam Perbaikan', 'Butuh Kalibrasi', 'Dipinjam', 'Rusak Berat', 'Perlu Verifikasi', 'Diarsipkan'];

function parseDate(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
function fmtDate(s) {
  const d = parseDate(s);
  return d ? d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() : (s ? String(s) : '-');
}
function fmtDateTime(s) {
  if (!s) return '-';
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d.getTime())) return String(s);
  const p = (n) => ('0' + n).slice(-2);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function todayStr() {
  const d = new Date(), p = (n) => ('0' + n).slice(-2);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function daysFromToday(s) {
  const d = parseDate(s);
  if (!d) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 86400000);
}
function fmtRupiah(v) {
  const n = Number(v);
  return v === '' || v === null || v === undefined || isNaN(n) ? '-' : 'Rp ' + n.toLocaleString('id-ID');
}
function initials(name) {
  const parts = String(name || '').replace(/^(ns\.|dr\.|dr)\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0] || 'U')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}
function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast ' + (type || 'info');
  el.textContent = msg;
  $('toastContainer').appendChild(el);
  setTimeout(() => { el.remove(); }, type === 'error' ? 6000 : 3500);
}
function badgeFor(text) {
  const t = String(text || '');
  const map = {
    'Berfungsi': 'success', 'Siap Digunakan': 'success', 'Baik': 'success', 'Cukup Baik': 'info',
    'Selesai': 'success', 'Terkalibrasi': 'success', 'Valid': 'success', 'Dikembalikan': 'success',
    'Sukses': 'success', 'Berhasil': 'success', 'Aktif': 'success',
    'Dalam Perbaikan': 'warning', 'In Progress': 'info', 'Pending': 'warning',
    'Mendekati Jatuh Tempo': 'warning', 'Perlu Perhatian': 'warning', 'Dipinjam': 'info', 'Terjadwal': 'info',
    'Butuh Kalibrasi': 'danger', 'Rusak Berat': 'danger', 'Rusak': 'danger',
    'Terlambat': 'danger', 'Gagal': 'danger', 'Nonaktif': 'muted', 'Darurat (Hentikan Pakai)': 'danger', 'Segera (Hari Ini)': 'warning', 'Rutin': 'info', 'Diproses': 'warning', 'Baru': 'info'
  };
  return '<span class="badge badge-' + (map[t] || 'muted') + '">' + esc(t || '-') + '</span>';
}
function uniq(arr) { return Array.from(new Set(arr.filter((x) => x !== '' && x !== null && x !== undefined))); }
function fillSelect(sel, values, firstLabel, keep) {
  if (!sel) return;
  const cur = keep ? sel.value : '';
  sel.innerHTML = (firstLabel !== null ? '<option value="">' + esc(firstLabel) + '</option>' : '') +
    values.map((v) => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
  if (cur && values.indexOf(cur) >= 0) sel.value = cur;
}
function setBusy(btn, spinnerEl, textEl, busy, label) {
  btn.disabled = busy;
  if (spinnerEl) spinnerEl.classList.toggle('hidden', !busy);
  if (textEl && label) textEl.textContent = label;
}

/* ============ State ============ */
const State = {
  token: null, user: null,
  data: { assets: [], maintenance: [], mutations: [], loans: [], migrations: [], auditLogs: [], users: [], settings: {}, reports: [] },
  route: 'dashboard', prevRoute: 'assets',
  filters: { code: '', name: '', category: '', condition: '', location: '', status: '', calibration: '' },
  sort: { key: 'assetCode', dir: 'asc' }, page: 1, pageSize: 10,
  dash: { category: '', location: '', status: '' },
  opsTab: 'mutations', maintTab: 'all', maintPreset: '', repTab: 'all', detailId: null, detailTab: 'info',
  migFile: null, charts: {},
  publicAssetId: null,
  publicAsset: null,
  publicLocationOptions: [],
  pendingAssetRedirect: null
};

/* ============ QR URL Helpers (Kompatibel ?asset=AST-001) ============ */
function getPublicAssetUrl(asset) {
  const baseUrl = window.location.origin + window.location.pathname;
  const paramId = encodeURIComponent(asset.id || asset.assetCode);
  return baseUrl + '?asset=' + paramId;
}
function extractAssetParamFromUrlOrText(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  try {
    if (/^https?:\/\//i.test(text)) {
      const u = new URL(text);
      const q = u.searchParams.get('asset') || u.searchParams.get('id') || u.searchParams.get('code');
      if (q) return q.trim();
      const pathMatch = /\/asset\/([^/?#]+)/i.exec(u.pathname);
      if (pathMatch) return decodeURIComponent(pathMatch[1]).trim();
    }
  } catch (e) { /* bukan URL standar */ }
  const m = /[?&#](?:asset|id|code)=([^&#]+)/i.exec(text);
  if (m) return decodeURIComponent(m[1]).trim();
  return text;
}
function getInitialScannedAssetParam() {
  const params = new URLSearchParams(window.location.search);
  const direct = params.get('asset') || params.get('id') || params.get('code');
  if (direct) return direct.trim();
  if (window.location.hash) {
    const hm = /asset=([^&]+)/i.exec(window.location.hash);
    if (hm) return decodeURIComponent(hm[1]).trim();
  }
  return '';
}
function clearAssetQueryParam() {
  try {
    if (window.history && window.history.replaceState && window.location.search) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch (e) { /* abaikan */ }
}

/* ============ API ============ */
function rawCall(action, data) {
  const url = window.AAMS_CONFIG && window.AAMS_CONFIG.APPS_SCRIPT_URL;
  if (!url || /GANTI_DENGAN/.test(url)) {
    return Promise.reject(new Error('URL Web App Apps Script belum diisi. Periksa config.js.'));
  }
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: action, data: data || {}, token: State.token || '' })
  })
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' dari server Apps Script.');
      return res.json();
    })
    .catch((e) => {
      throw new Error(e && e.message ? e.message : String(e));
    });
}
async function api(action, data) {
  if (['saveLoan','saveMutation'].includes(action) && !can(action)) { data=Object.assign({},data,{kind:action}); action='requestTransaction'; }
  const r = await rawCall(action, data);
  if (r && r.unauthorized) {
    forceLogout(r.error);
    throw new Error(r.error);
  }
  if (!r || r.ok === false) throw new Error((r && r.error) || 'Permintaan ke server gagal.');
  return r;
}
async function refreshData(silent) {
  const r = await api('getAllData');
  State.data = Object.assign({ assets: [], maintenance: [], mutations: [], loans: [], migrations: [], auditLogs: [], users: [], settings: {}, reports: [] }, r.data);
  if (r.user) State.user = r.user;
  renderUser();
  applyRbacUI();
  populateStaticSelects();
  renderCurrent();
  updateNotifications();
  if (!silent) renderDatalist();
}

/* ============ MODUL 1: Public View (Tanpa Login) ============ */
function showPublicAssetView(assetId) {
  State.publicAssetId = assetId;
  $('appShell').classList.add('hidden');
  $('loginView').classList.add('hidden');
  $('publicAssetView').classList.remove('hidden');
  $('publicLoadingBox').classList.remove('hidden');
  $('publicErrorBox').classList.add('hidden');
  $('publicAssetContent').classList.add('hidden');

  rawCall('getPublicAsset', { assetId: assetId })
    .then((r) => {
      $('publicLoadingBox').classList.add('hidden');
      if (!r || !r.ok || !r.asset) {
        throw new Error((r && r.error) || 'Data aset tidak ditemukan pada sistem RS Universitas Airlangga.');
      }
      const a = r.asset;
      State.publicAsset = a;
      State.publicLocationOptions = r.locationOptions || [];
      $('publicPhotoWrap').innerHTML = a.photoUrl
        ? '<img alt="' + esc(a.assetName) + '" src="' + esc(a.photoUrl) + '">'
        : '<span aria-hidden="true">🩺</span>';
      $('publicAssetName').textContent = a.assetName || '-';
      $('publicAssetCode').textContent = a.assetCode || '-';
      $('publicBrandModel').textContent = a.brandModel || 'Tipe / Model tidak tercatat';
      $('publicUnitOwner').textContent = a.unitOwner || 'Instalasi Anestesi & Terapi Intensif';
      $('publicCategoryBadge').textContent = a.category || 'Peralatan Medis';
      $('publicCategory').textContent = a.category || '-';
      $('publicCondition').innerHTML = badgeFor(a.condition || 'Baik');
      $('publicStatus').innerHTML = badgeFor(a.status === 'Berfungsi' ? 'Siap Digunakan' : a.status);
      $('publicCalStatus').innerHTML = badgeFor(a.calibrationStatus === 'Terkalibrasi' ? 'Valid' : a.calibrationStatus);
      $('publicAssetContent').classList.remove('hidden');
    })
    .catch((err) => {
      $('publicLoadingBox').classList.add('hidden');
      $('publicErrorText').textContent = err.message;
      $('publicErrorBox').classList.remove('hidden');
    });
}

function openPublicReportModal(reportType) {
  const a = State.publicAsset;
  if (!a) return;
  $('publicReportForm').reset();
  $('pubReportType').value = reportType;
  $('pubReportAssetId').value = a.id;
  $('pubReportAssetCode').value = a.assetCode + ' — ' + a.assetName;
  $('publicReportModalTitle').textContent = reportType === 'Perpindahan Lokasi' ? 'Laporkan Perpindahan Lokasi' : 'Laporkan Kerusakan';
  $('pubReportDamageFields').classList.toggle('hidden', reportType === 'Perpindahan Lokasi');
  $('pubReportLocationField').classList.toggle('hidden', reportType !== 'Perpindahan Lokasi');
  if (reportType === 'Perpindahan Lokasi') {
    fillSelect($('pubReportLocation'), State.publicLocationOptions, 'Pilih lokasi...', false);
  }
  openModal('publicReportModal');
}
async function submitPublicReport(ev) {
  ev.preventDefault();
  const reportType = $('pubReportType').value;
  const payload = {
    assetId: $('pubReportAssetId').value.trim(),
    reportType: reportType,
    reporterName: $('pubReporterName').value.trim(),
    reporterContact: $('pubReporterContact').value.trim(),
    description: $('pubReportDescription').value.trim()
  };
  if (reportType === 'Perpindahan Lokasi') {
    payload.location = $('pubReportLocation').value;
  } else {
    payload.categoryIssue = $('pubReportCategory').value;
    payload.urgency = $('pubReportUrgency').value;
  }
  if (!payload.reporterName || !payload.reporterContact) {
    toast('Nama dan kontak/unit Anda wajib diisi.', 'error');
    return;
  }
  if (!payload.description) {
    toast('Deskripsi laporan wajib diisi.', 'error');
    return;
  }
  if (reportType === 'Perpindahan Lokasi' && !payload.location) {
    toast('Lokasi saat ini ditemukan wajib dipilih.', 'error');
    return;
  }
  const btn = $('submitPublicReportBtn');
  btn.disabled = true;
  try {
    const r = await rawCall('submitPublicAssetReport', payload);
    if (!r || r.ok === false) throw new Error((r && r.error) || 'Laporan gagal dikirim.');
    toast('Laporan ' + r.report.id + ' terkirim. Terima kasih, tim kami akan menindaklanjuti.', 'success');
    closeModal('publicReportModal');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

/* ============ Domain helpers ============ */
function alertDays() { return parseInt(State.data.settings.calibrationAlertDays, 10) || 30; }
function getLocations() {
  const fromSettings = String(State.data.settings.defaultLocations || '').split(',').map((s) => s.trim());
  return uniq(fromSettings.concat(State.data.assets.map((a) => String(a.location || '').trim())));
}
function getCategories() {
  return uniq(DEFAULT_CATEGORIES.concat(State.data.assets.map((a) => String(a.category || '').trim())));
}
function calEff(a) {
  const next = daysFromToday(a.nextCalibration);
  const stored = a.calibrationStatus || 'Terjadwal';
  if (next === null) return stored;
  if (next < 0) return 'Terlambat';
  if (next <= alertDays()) return 'Mendekati Jatuh Tempo';
  return stored === 'Terlambat' || stored === 'Mendekati Jatuh Tempo' ? 'Terjadwal' : stored;
}
function needsCal(a) {
  const e = calEff(a);
  return a.status === 'Butuh Kalibrasi' || e === 'Terlambat' || e === 'Mendekati Jatuh Tempo';
}
function maintEff(m) {
  const d = daysFromToday(m.scheduleDate);
  if (['Terjadwal', 'Pending', 'In Progress'].indexOf(m.status) >= 0 && d !== null && d < 0) return 'Terlambat';
  return m.status || 'Terjadwal';
}
function findAsset(codeOrId) {
  const k = String(codeOrId || '').trim().toLowerCase();
  return State.data.assets.find((a) => String(a.assetCode).toLowerCase() === k || String(a.id).toLowerCase() === k);
}
function getAttention() {
  const items = [];
  State.data.assets.forEach((a) => {
    const e = calEff(a);
    if (e === 'Terlambat') items.push({ kind: 'cal', title: 'Kalibrasi terlambat', sub: a.assetCode + ' — ' + a.assetName, code: a.assetCode, route: 'calibration' });
    else if (e === 'Mendekati Jatuh Tempo') items.push({ kind: 'cal', title: 'Kalibrasi mendekati jatuh tempo', sub: a.assetCode + ' — ' + fmtDate(a.nextCalibration), code: a.assetCode, route: 'calibration' });
    if (a.status === 'Dalam Perbaikan') items.push({ kind: 'repair', title: 'Aset dalam perawatan/perbaikan', sub: a.assetCode + ' — ' + a.assetName, code: a.assetCode, route: 'assets' });
    if (a.status === 'Rusak Berat') items.push({ kind: 'bad', title: 'Aset rusak berat', sub: a.assetCode + ' — ' + a.assetName, code: a.assetCode, route: 'assets' });
  });
  State.data.maintenance.forEach((m) => {
    const e = maintEff(m);
    if (e === 'Terlambat' || e === 'Pending') items.push({ kind: 'maint', title: (m.activityType || 'Kegiatan') + (e === 'Terlambat' ? ' terlambat' : ' tertunda'), sub: m.assetCode + ' — jadwal ' + fmtDate(m.scheduleDate), code: m.assetCode, route: 'calibration' });
  });
  return items;
}

/* ============ Auth & RBAC ============ */
function isAdmin() {
  return State.user && State.user.role === 'SUPER_ADMIN';
}
function canEditMasterAsset() {
  return can('saveAsset');
}
function applyRbacUI() {
  const admin = isAdmin();
  const editor = canEditMasterAsset();
  $$('[data-route="users"], [data-route="settings"], [data-route="migration"]').forEach((el) => {
    el.classList.toggle('hidden', !admin);
  });
  if ($('addAssetBtn')) $('addAssetBtn').classList.toggle('hidden', !editor);
  if ($('emptyAddAssetBtn')) $('emptyAddAssetBtn').classList.toggle('hidden', !editor);
  if ($('detailEditBtn')) $('detailEditBtn').classList.toggle('hidden', !editor);
  $$('[data-quick="new-asset"]').forEach((el) => el.classList.toggle('hidden', !editor));
}
function showLogin(msg) {
  $('publicAssetView').classList.add('hidden');
  $('appShell').classList.add('hidden');
  $('loginView').classList.remove('hidden');
  $('backToPublicAssetBtn').classList.toggle('hidden', !State.publicAssetId);
  const box = $('loginErrorBox');
  box.textContent = msg || '';
  box.classList.toggle('hidden', !msg);
}
function showApp() {
  $('publicAssetView').classList.add('hidden');
  $('loginView').classList.add('hidden');
  $('appShell').classList.remove('hidden');
}
function forceLogout(msg) {
  State.data={assets:[],maintenance:[],mutations:[],loans:[],migrations:[],auditLogs:[],users:[],settings:{},reports:[]};
  State.token = null; State.user = null;
  store.del('aams_token');
  showLogin(msg || '');
}
async function doLogin(ev) {
  ev.preventDefault();
  const username = $('loginUsername').value.trim();
  const password = $('loginPassword').value;
  const box = $('loginErrorBox');
  box.classList.add('hidden');
  if (!username || !password) {
    box.textContent = 'Username/email dan password wajib diisi.';
    box.classList.remove('hidden');
    return;
  }
  setBusy($('loginSubmitBtn'), $('loginBtnSpinner'), $('loginBtnText'), true, 'Memproses...');
  try {
    const r = await rawCall('login', { username, password });
    if (!r || !r.ok) throw new Error((r && r.error) || 'Login gagal.');
    State.token = r.token; State.user = r.user;
    store.set('aams_token', r.token, true);
    $('loginPassword').value = '';
    await refreshData();
    showApp();
    const targetAsset = State.pendingAssetRedirect || State.publicAssetId;
    if (targetAsset) {
      State.pendingAssetRedirect = null;
      State.publicAssetId = null;
      clearAssetQueryParam();
      const found = findAsset(targetAsset);
      if (found) {
        openDetail(found.id);
        openAssetReportModal(found);
        toast('Login berhasil. Menampilkan detail lengkap aset.', 'success');
        return;
      }
    }
    setRoute('dashboard');
  } catch (err) {
    box.textContent = err.message;
    box.classList.remove('hidden');
  } finally {
    setBusy($('loginSubmitBtn'), $('loginBtnSpinner'), $('loginBtnText'), false, 'Masuk');
  }
}
async function doLogout() {
  try { await rawCall('logout', {}); } catch (e) { /* sesi mungkin sudah habis */ }
  forceLogout('');
  toast('Anda telah keluar dari sistem.', 'info');
}
function renderUser() {
  const u = State.user || {};
  $('userNameDisplay').textContent = u.name || 'Pengguna';
  $('userRoleDisplay').textContent = u.role || '';
  $('userAvatar').textContent = initials(u.name);
  $('profileUnitCaption').textContent = u.unit || State.data.settings.departmentName || 'RS Universitas Airlangga';
}

/* ============ Routing ============ */
const ROUTES = {
  dashboard: { view: 'view-dashboard', title: 'Dashboard', nav: 'dashboard' },
  assets: { view: 'view-assets', title: 'Daftar Aset', nav: 'assets' },
  inventory: { view: 'view-assets', title: 'Inventaris', nav: 'assets' },
  categories: { view: 'view-categories', title: 'Kategori', nav: 'categories' },
  locations: { view: 'view-locations', title: 'Lokasi / Ruangan', nav: 'locations' },
  mutations: { view: 'view-mutations', title: 'Mutasi', nav: 'mutations' },
  loans: { view: 'view-mutations', title: 'Peminjaman', nav: 'loans' },
  calibration: { view: 'view-maintenance', title: 'Kalibrasi', nav: 'calibration' },
  maintenance: { view: 'view-asset-reports', title: 'Pelaporan Kerusakan', nav: 'maintenance' },
  migration: { view: 'view-migration', title: 'Migrasi Data', nav: 'migration' },
  reports: { view: 'view-migration', title: 'Laporan', nav: 'reports' },
  audit: { view: 'view-audit', title: 'Audit Trail', nav: 'audit' },
  users: { view: 'view-users', title: 'Manajemen Pengguna', nav: 'users' },
  settings: { view: 'view-settings', title: 'Pengaturan', nav: 'settings' },
  'asset-form': { view: 'view-asset-form', title: 'Form Aset', nav: 'assets' },
  'asset-detail': { view: 'view-asset-detail', title: 'Detail Aset', nav: 'assets' }
};
function setRoute(route) {
  if ((route === 'users' || route === 'settings' || route === 'migration') && !isAdmin()) {
    toast('Akses terbatas hanya untuk Admin Instalasi Anestesi.', 'warning');
    route = 'dashboard';
  }
  const cfg = ROUTES[route] || ROUTES.dashboard;
  if (route === 'assets' || route === 'inventory') State.prevRoute = route;
  State.route = ROUTES[route] ? route : 'dashboard';
  if (route === 'loans') State.opsTab = 'loans';
  if (route === 'mutations') State.opsTab = 'mutations';
  if (route === 'calibration') { State.maintTab = 'Kalibrasi'; State.maintPreset = 'Kalibrasi'; State.maintPresetPending = true; }
  if (route === 'maintenance') { State.repTab = 'all'; }
  $$('.page-view').forEach((v) => v.classList.toggle('active', v.id === cfg.view));
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.getAttribute('data-route') === cfg.nav));
  $('topbarTitle').textContent = cfg.title;
  $('topbarBreadcrumb').textContent = 'AAMS RSUA > ' + cfg.title;
  closeMobileMenu();
  closeDropdowns();
  renderCurrent();
  if ($('mainContent')) window.scrollTo(0, 0);
  if (route === 'reports') {
    const t = $('reportPrintableSection');
    if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
function renderCurrent() {
  switch (State.route) {
    case 'dashboard': renderDashboard(); break;
    case 'assets': case 'inventory': renderAssetsPage(); break;
    case 'categories': renderCategories(); break;
    case 'locations': renderLocations(); break;
    case 'mutations': case 'loans': renderOps(); break;
    case 'calibration': renderMaintenance(); break;
    case 'maintenance': renderAssetReportsPage(); break;
    case 'migration': case 'reports': renderMigrationPage(); break;
    case 'audit': renderAudit(); break;
    case 'users': renderUsers(); break;
    case 'settings': renderSettings(); break;
    case 'asset-detail': renderDetail(); break;
    default: break;
  }
}

/* ============ Shell: sidebar, dropdowns, search, notif ============ */
function openMobileMenu() { $('sidebar').classList.add('open'); $('mobileBackdrop').classList.remove('hidden'); }
function closeMobileMenu() { $('sidebar').classList.remove('open'); $('mobileBackdrop').classList.add('hidden'); }
function closeDropdowns() {
  ['quickActionsMenu', 'notifDropdown', 'profileDropdown', 'globalSearchResults'].forEach((id) => $(id).classList.add('hidden'));
  $('quickActionsBtn').setAttribute('aria-expanded', 'false');
}
function toggleDropdown(id) {
  const el = $(id);
  const wasHidden = el.classList.contains('hidden');
  closeDropdowns();
  if (wasHidden) el.classList.remove('hidden');
  if (id === 'quickActionsMenu') $('quickActionsBtn').setAttribute('aria-expanded', String(wasHidden));
}
function runQuick(action) {
  closeDropdowns();
  if (action === 'new-asset') openAssetForm();
  else if (action === 'scan-qr') openQrScanner();
  else if (action === 'new-mutation') openOpsModal('mutation');
  else if (action === 'new-maint') openMaintModal();
}
function globalSearch() {
  const q = $('globalSearchInput').value.trim().toLowerCase();
  const box = $('globalSearchResults');
  if (!q) { box.classList.add('hidden'); return; }
  const hits = State.data.assets.filter((a) =>
    String(a.assetCode).toLowerCase().includes(q) ||
    String(a.assetName).toLowerCase().includes(q) ||
    String(a.serialNumber || '').toLowerCase().includes(q)
  ).slice(0, 8);
  box.innerHTML = hits.length
    ? hits.map((a) => '<button type="button" class="gs-item" data-gs="' + esc(a.id) + '"><span><span class="gs-code">' + esc(a.assetCode) + '</span> ' + esc(a.assetName) + '</span><span class="gs-meta">' + esc(a.location) + '</span></button>').join('')
    : '<div class="gs-empty">Tidak ada aset yang cocok.</div>';
  box.classList.remove('hidden');
}
function updateNotifications() {
  const items = getAttention();
  const badge = $('notifBadge');
  badge.textContent = items.length > 99 ? '99+' : items.length;
  badge.classList.toggle('hidden', items.length === 0);
  $('notifList').innerHTML = items.length
    ? items.slice(0, 20).map((it, i) => '<button type="button" class="notif-item" data-notif="' + i + '"><strong>' + esc(it.title) + '</strong><small>' + esc(it.sub) + '</small></button>').join('')
    : '<div class="gs-empty">Tidak ada peringatan. Semua aset terpantau baik.</div>';
  State._notifItems = items;
}
function goAttention(it) {
  if (!it) return;
  const a = it.code ? findAsset(it.code) : null;
  if (a) openDetail(a.id); else setRoute(it.route || 'dashboard');
}

/* ============ Modal & Select Helpers ============ */
function openModal(id) { $(id).classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeModal(id) {
  $(id).classList.add('hidden');
  if (!$$('.modal-backdrop').some((m) => !m.classList.contains('hidden'))) document.body.style.overflow = '';
  if (id === 'qrScannerModal') stopQrScanner();
}
function renderDatalist() {
  $('assetCodeDatalist').innerHTML = State.data.assets.map((a) => '<option value="' + esc(a.assetCode) + '">' + esc(a.assetName) + '</option>').join('');
}
function populateStaticSelects() {
  const cats = getCategories(), locs = getLocations();
  fillSelect($('dashFilterCategory'), cats, 'Semua Kategori', true);
  fillSelect($('dashFilterLocation'), locs, 'Semua Lokasi', true);
  fillSelect($('filterCategory'), cats, 'Semua Kategori', true);
  fillSelect($('filterLocation'), locs, 'Semua Lokasi', true);
  fillSelect($('maintFilterLocation'), locs, 'Semua Lokasi', true);
  fillSelect($('formCategory'), cats, null, true);
  fillSelect($('formLocation'), locs, null, true);
  fillSelect($('opsToLocation'), locs, null, true);
  fillSelect($('reportLocation'), locs, null, true);
  renderDatalist();
}

/* ============ Confirm dialog ============ */
function askConfirm(title, msg, okLabel) {
  return new Promise((resolve) => {
    $('confirmModalTitle').textContent = title;
    $('confirmModalMsg').textContent = msg;
    $('confirmOkBtn').textContent = okLabel || 'Ya, lanjutkan';
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      $('confirmOkBtn').removeEventListener('click', onOk);
      $('confirmCancelBtn').removeEventListener('click', onNo);
      $('confirmCloseBtn').removeEventListener('click', onNo);
      closeModal('confirmModal');
      resolve(v);
    };
    const onOk = () => done(true);
    const onNo = () => done(false);
    $('confirmOkBtn').addEventListener('click', onOk);
    $('confirmCancelBtn').addEventListener('click', onNo);
    $('confirmCloseBtn').addEventListener('click', onNo);
    State._confirmCancel = onNo;
    openModal('confirmModal');
  });
}

/* ============ MODUL 3: Dashboard ============ */
const PALETTE = ['#174A91', '#21A67A', '#F59E0B', '#E45D62', '#1595C5', '#64748B', '#123B70', '#8B5CF6'];
function dashAssets() {
  const f = State.dash;
  return State.data.assets.filter((a) =>
    (!f.category || a.category === f.category) && (!f.location || a.location === f.location) && (!f.status || a.status === f.status));
}
function countBy(list, fn) {
  const m = {};
  list.forEach((x) => { const k = fn(x) || '(Tanpa data)'; m[k] = (m[k] || 0) + 1; });
  return m;
}
function drawChart(canvasId, type, counts, horizontal) {
  const canvas = $(canvasId);
  if (!canvas) return;
  const box = canvas.parentElement;
  if (State.charts[canvasId]) { State.charts[canvasId].destroy(); State.charts[canvasId] = null; }
  let empty = box.querySelector('.empty-chart');
  if (!empty) { empty = document.createElement('div'); empty.className = 'empty-chart hidden'; empty.textContent = 'Belum ada data untuk ditampilkan.'; box.appendChild(empty); }
  const labels = Object.keys(counts);
  const noData = !labels.length;
  canvas.classList.toggle('hidden', noData);
  empty.classList.toggle('hidden', !noData);
  if (noData) return;
  if (typeof Chart === 'undefined') { canvas.classList.add('hidden'); empty.textContent = 'Library grafik (Chart.js) gagal dimuat.'; empty.classList.remove('hidden'); return; }
  const values = labels.map((l) => counts[l]);
  const isDonut = type === 'doughnut';
  State.charts[canvasId] = new Chart(canvas.getContext('2d'), {
    type: type,
    data: { labels: labels, datasets: [{ data: values, backgroundColor: labels.map((_, i) => PALETTE[i % PALETTE.length]), borderWidth: isDonut ? 2 : 0, borderRadius: isDonut ? 0 : 6 }] },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
      plugins: { legend: { display: isDonut, position: 'right', labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: isDonut ? {} : { x: { grid: { display: false }, ticks: { font: { size: 11 }, precision: 0 } }, y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } } } }
    }
  });
}
function renderDashboard() {
  const list = dashAssets().filter(a=>a.status!=='Diarsipkan');
  const codes = new Set(list.map((a) => a.assetCode));
  const readyCount = list.filter(isReady).length;
  const repairCount = list.filter((a) => a.status === 'Dalam Perbaikan').length;
  const brokenCount = list.filter((a) => a.status === 'Rusak Berat' || a.condition === 'Rusak').length;
  const calDueCount = list.filter(needsCal).length;

  $('kpiTotalAssets').textContent = list.length;
  $('kpiActiveAssets').textContent = readyCount;
  $('kpiRepairAssets').textContent = repairCount;
  $('kpiBrokenAssets').textContent = brokenCount;
  $('kpiNeedCalAssets').textContent = calDueCount;

  const pct = list.length ? Math.round((readyCount / list.length) * 100) : 0;
  if ($('readinessRateBadge')) $('readinessRateBadge').textContent = pct + '% Siap Pakai';

  const att = getAttention().filter((it) => !it.code || codes.has(it.code));
  State._dashAtt = att;
  $('attentionCountBadge').textContent = att.length + ' Item';
  $('attentionCountBadge').className = 'badge ' + (att.length ? 'badge-warning' : 'badge-success');
  $('attentionItemsList').innerHTML = att.length
    ? att.slice(0, 12).map((it, i) => '<button type="button" class="attention-item" data-att="' + i + '"><strong>' + esc(it.title) + '</strong><small>' + esc(it.sub) + '</small></button>').join('')
    : '<div class="caption-text">Tidak ada aset yang memerlukan tindak lanjut mendesak saat ini.</div>';

  drawChart('chartCondition', 'doughnut', countBy(list, (a) => a.status));
  drawChart('chartCategory', 'bar', countBy(list, (a) => a.category));
  drawChart('chartPhysicalCondition', 'doughnut', countBy(list, (a) => a.condition || 'Baik'));
  drawChart('chartMaint', 'bar', countBy(State.data.maintenance.filter((m) => codes.has(m.assetCode)), maintEff));

  const logs = State.data.auditLogs.slice(0, 8);
  $('dashboardActivityBody').innerHTML = logs.length
    ? logs.map((l) => '<tr>' +
      '<td data-label="Waktu">' + esc(fmtDateTime(l.timestamp)) + '</td>' +
      '<td data-label="Pengguna">' + esc(l.actor) + '</td>' +
      '<td data-label="Modul">' + esc(l.module) + '</td>' +
      '<td data-label="Keterangan">' + esc(l.detail) + '</td>' +
      '<td data-label="Status">' + badgeFor(l.status) + '</td>' +
    '</tr>').join('')
    : '<tr><td colspan="5" class="cell-muted">Belum ada aktivitas tercatat.</td></tr>';
}

/* ============ MODUL 4A: Daftar & Inventaris Aset ============ */
function filteredAssets() {
  const f = State.filters;
  const code = f.code.trim().toLowerCase(), name = f.name.trim().toLowerCase();
  let list = State.data.assets.filter((a) =>
    (!code || String(a.assetCode).toLowerCase().includes(code) || String(a.serialNumber || '').toLowerCase().includes(code)) &&
    (!name || String(a.assetName).toLowerCase().includes(name) || String(a.brandModel || '').toLowerCase().includes(name)) &&
    (!f.category || a.category === f.category) &&
    (!f.condition || a.condition === f.condition) &&
    (!f.location || a.location === f.location) &&
    (!f.status || a.status === f.status) &&
    (!f.calibration || calEff(a) === f.calibration));
  const k = State.sort.key, dir = State.sort.dir === 'asc' ? 1 : -1;
  list = list.slice().sort((a, b) => {
    const av = String(a[k] === undefined ? '' : a[k]), bv = String(b[k] === undefined ? '' : b[k]);
    if (!av && bv) return 1;
    if (av && !bv) return -1;
    return av.localeCompare(bv, 'id', { numeric: true, sensitivity: 'base' }) * dir;
  });
  return list;
}
function renderQuickPills() {
  const total = State.data.assets.length;
  const counts = countBy(State.data.assets, (a) => a.location);
  const cur = State.filters.location;
  const pills = ['<button type="button" class="pill' + (!cur ? ' active' : '') + '" data-loc="">Semua<span class="cnt">' + total + '</span></button>']
    .concat(getLocations().map((l) => '<button type="button" class="pill' + (cur === l ? ' active' : '') + '" data-loc="' + esc(l) + '">' + esc(l) + '<span class="cnt">' + (counts[l] || 0) + '</span></button>'));
  $('quickLocationPills').innerHTML = pills.join('');
}
function renderSavedFilters() {
  let list = [];
  try { list = JSON.parse(store.get('aams_saved_filters') || '[]'); } catch (e) { list = []; }
  State._saved = list;
  $('savedFilterChips').innerHTML = list.length
    ? list.map((s, i) => '<span class="chip"><button type="button" class="chip-use" data-sf-use="' + i + '">' + esc(s.name) + '</button><button type="button" data-sf-del="' + i + '" aria-label="Hapus filter tersimpan">&times;</button></span>').join('')
    : '<span class="caption-text">Belum ada.</span>';
}
function syncFilterInputs() {
  const f = State.filters;
  $('filterAssetCode').value = f.code;
  $('filterAssetName').value = f.name;
  $('filterCategory').value = f.category;
  if ($('filterCondition')) $('filterCondition').value = f.condition;
  $('filterLocation').value = f.location;
  $('filterStatus').value = f.status;
  $('filterCalibration').value = f.calibration;
}
function renderAssetsPage() {
  $('assetsPageTitle').textContent = State.route === 'inventory' ? 'Inventaris Peralatan Medis' : 'Daftar Aset Medis';
  renderQuickPills();
  renderSavedFilters();
  const list = filteredAssets();
  const pages = Math.max(1, Math.ceil(list.length / State.pageSize));
  if (State.page > pages) State.page = pages;
  const start = (State.page - 1) * State.pageSize;
  const rows = list.slice(start, start + State.pageSize);
  const editor = canEditMasterAsset();
  const admin = can('deleteAsset');

  $$('#assetsTable th.sortable').forEach((th) => {
    const base = th.textContent.replace(/[↕↑↓]/g, '').trim();
    th.textContent = base + ' ' + (th.getAttribute('data-sort') === State.sort.key ? (State.sort.dir === 'asc' ? '↑' : '↓') : '↕');
  });
  $('assetsTableBody').innerHTML = rows.map((a, idx) => {
    const e = calEff(a);
    return '<tr>' +
      '<td data-label="No">' + (start + idx + 1) + '</td>' +
      '<td data-label="Kode Aset" class="cell-code">' + esc(a.assetCode) + '</td>' +
      '<td data-label="Nama Aset"><strong>' + esc(a.assetName) + '</strong><div class="caption-text">Kalibrasi: ' + esc(fmtDate(a.nextCalibration)) + '</div></td>' +
      '<td data-label="Kategori">' + esc(a.category) + '</td>' +
      '<td data-label="Merek / Tipe">' + esc(a.brandModel || '-') + '</td>' +
      '<td data-label="Kondisi">' + badgeFor(a.condition || 'Baik') + '</td>' +
      '<td data-label="Status Operasional">' + badgeFor(a.status) + '<div class="mt-1">' + badgeFor(e) + '</div></td>' +
      '<td data-label="Lokasi">' + esc(a.location) + '</td>' +
      '<td data-label="Aksi"><div class="row-actions">' +
      '<button type="button" class="icon-act" title="Lihat Detail" aria-label="Detail ' + esc(a.assetCode) + '" data-act="detail" data-id="' + esc(a.id) + '">👁️</button>' +
      (editor ? '<button type="button" class="icon-act" title="Edit Aset" aria-label="Edit ' + esc(a.assetCode) + '" data-act="edit" data-id="' + esc(a.id) + '">✏️</button>' : '') +
      '<button type="button" class="icon-act" title="Label QR 8×6 cm" aria-label="QR ' + esc(a.assetCode) + '" data-act="qr" data-id="' + esc(a.id) + '">🔳</button>' +
      (admin ? '<button type="button" class="icon-act del" title="Hapus Aset" aria-label="Hapus ' + esc(a.assetCode) + '" data-act="delete" data-id="' + esc(a.id) + '">🗑️</button>' : '') +
      '</div></td></tr>';
  }).join('');
  $('inventoryEmptyState').classList.toggle('hidden', list.length > 0);
  $('assetsTable').classList.toggle('hidden', list.length === 0);
  $('inventorySummaryText').textContent = 'Menampilkan ' + (list.length ? start + 1 : 0) + '–' + Math.min(start + State.pageSize, list.length) + ' dari ' + list.length + ' aset' +
    (list.length !== State.data.assets.length ? ' (terfilter dari ' + State.data.assets.length + ')' : '');
  $('paginationInfo').textContent = 'Halaman ' + State.page + ' dari ' + pages;
  $('prevPageBtn').disabled = State.page <= 1;
  $('nextPageBtn').disabled = State.page >= pages;
  const nums = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - State.page) <= 1) nums.push(p);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  $('pageNumbersContainer').innerHTML = nums.map((p) => p === '…' ? '<span class="caption-text">…</span>' : '<button type="button" class="page-num' + (p === State.page ? ' active' : '') + '" data-page="' + p + '">' + p + '</button>').join('');
}
function resetAssetFilters() {
  State.filters = { code: '', name: '', category: '', condition: '', location: '', status: '', calibration: '' };
  State.page = 1; syncFilterInputs(); renderAssetsPage();
}
function saveCurrentFilter() {
  const f = State.filters;
  const parts = [f.location, f.category, f.condition, f.status, f.calibration, f.code, f.name].filter(Boolean);
  if (!parts.length) { toast('Atur minimal satu filter sebelum menyimpan.', 'warning'); return; }
  const list = State._saved || [];
  const name = parts.join(' • ');
  if (list.some((s) => s.name === name)) { toast('Filter tersebut sudah tersimpan.', 'info'); return; }
  list.push({ name: name, filters: Object.assign({}, f) });
  store.set('aams_saved_filters', JSON.stringify(list.slice(-12)));
  renderSavedFilters();
  toast('Filter tersimpan.', 'success');
}
async function reload(opts) {
  const loading = $('inventoryLoadingState'), err = $('inventoryErrorState');
  loading.classList.remove('hidden'); err.classList.add('hidden');
  try {
    await refreshData(opts && opts.silent);
  } catch (e) {
    err.textContent = 'Gagal memuat data: ' + e.message;
    err.classList.remove('hidden');
    toast(e.message, 'error');
    throw e;
  } finally {
    loading.classList.add('hidden');
  }
}
async function deleteAsset(id) {
  if (!can('deleteAsset')) { toast('Akses arsip ditolak.', 'error'); return; }
  const a = findAsset(id);
  if (!a) return;
  const ok = await askConfirm('Arsipkan aset', 'Arsipkan aset ' + a.assetCode + ' (' + a.assetName + ')? Riwayat tetap disimpan.', 'Ya, arsipkan');
  if (!ok) return;
  try {
    await api('deleteAsset', { id: a.id, assetCode: a.assetCode });
    toast('Aset ' + a.assetCode + ' diarsipkan.', 'success');
    await reload({ silent: true });
    if (State.route === 'asset-detail') setRoute(State.prevRoute);
  } catch (e) { toast(e.message, 'error'); }
}

/* ============ MODUL 5: Form Tambah / Edit Aset ============ */
const FORM_FIELDS = {
  formAssetCode: 'assetCode', formAssetName: 'assetName', formBrandModel: 'brandModel', formSerialNumber: 'serialNumber',
  formCategory: 'category', formLocation: 'location', formPurchaseDate: 'purchaseDate', formPurchasePrice: 'purchasePrice',
  formVendor: 'vendor', formCondition: 'condition', formStatus: 'status', formNotes: 'notes',
  formLastCalibration: 'lastCalibration', formNextCalibration: 'nextCalibration', formCalibrationStatus: 'calibrationStatus'
};
function showPhotoPreview(url) {
  $('formPhotoUrl').value = url || '';
  $('formPhotoPreviewWrap').classList.toggle('hidden', !url);
  if (url) $('formPhotoPreview').src = url; else $('formPhotoPreview').removeAttribute('src');
}
function openAssetForm(asset) {
  if (!canEditMasterAsset()) { toast('Peran Anda tidak memiliki izin menambah atau mengubah aset.', 'warning'); return; }
  const editing = !!asset;
  $('assetForm').reset();
  populateStaticSelects();
  $('assetFormErrorBox').classList.add('hidden');
  $$('.form-control.invalid').forEach((el) => el.classList.remove('invalid'));
  $$('.field-error').forEach((el) => el.classList.add('hidden'));
  $('formAssetId').value = editing ? asset.id : '';
  $('assetFormTitle').textContent = editing ? 'Edit Aset Medis' : 'Tambah Aset Medis';
  $('saveAssetBtnText').textContent = editing ? 'Simpan Perubahan' : 'Simpan Aset';
  if ($('formUnitOwnerDisplay')) {
    $('formUnitOwnerDisplay').value = (State.data.settings.departmentName || 'Instalasi Anestesi & Terapi Intensif') + ' — ' + (State.data.settings.hospitalName || 'RS Universitas Airlangga');
  }
  Object.keys(FORM_FIELDS).forEach((id) => {
    const key = FORM_FIELDS[id];
    let v = editing && asset[key] !== undefined ? asset[key] : '';
    const el = $(id);
    if (el.tagName === 'SELECT' && v && !Array.from(el.options).some((o) => o.value === String(v))) {
      el.appendChild(new Option(String(v), String(v)));
    }
    if (el.tagName === 'SELECT' && !v) el.selectedIndex = 0; else el.value = v;
  });
  if (!editing) {
    $('formStatus').value = 'Perlu Verifikasi'; $('formCondition').value = 'Baik'; $('formCalibrationStatus').value = 'Terjadwal';
    if (State.filters.location) $('formLocation').value = State.filters.location;
  }
  showPhotoPreview(editing ? asset.photoUrl : '');
  $('formDocName').value = editing ? (asset.docName || '') : '';
  $('formDocNameDisplay').textContent = editing && asset.docName ? 'Dokumen tercatat: ' + asset.docName : '';
  $('formPhotoFile').value = ''; $('formDocFile').value = '';
  State.editingId = editing ? asset.id : null;
  setRoute('asset-form');
}
function compressImage(file, maxSide, maxChars) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        let side = maxSide, q = 0.7, out = '';
        for (let i = 0; i < 8; i++) {
          const scale = Math.min(1, side / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', q);
          if (out.length <= maxChars) return resolve(out);
          side = Math.round(side * 0.8); q = Math.max(0.4, q - 0.08);
        }
        reject(new Error('Foto terlalu besar untuk disimpan di Google Sheets. Gunakan foto lain yang lebih kecil.'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
async function onPhotoChosen() {
  const f = $('formPhotoFile').files[0];
  if (!f) return;
  try {
    showPhotoPreview(await compressImage(f, 360, 45000));
  } catch (e) { toast(e.message, 'error'); $('formPhotoFile').value = ''; }
}
function validateAssetForm() {
  const req = [['formAssetCode', 'Kode aset wajib diisi'], ['formAssetName', 'Nama aset wajib diisi'], ['formCategory', 'Kategori wajib dipilih'], ['formLocation', 'Lokasi ruangan wajib dipilih'], ['formStatus', 'Status operasional wajib dipilih']];
  const missing = [];
  req.forEach(([id, msg]) => {
    const bad = !String($(id).value || '').trim();
    $(id).classList.toggle('invalid', bad);
    const errEl = $('err-' + id);
    if (errEl) {
      errEl.textContent = bad ? msg : '';
      errEl.classList.toggle('hidden', !bad);
    }
    if (bad) missing.push(msg);
  });
  const price = $('formPurchasePrice').value;
  if (price !== '' && Number(price) < 0) missing.push('Nilai perolehan tidak boleh negatif');
  return missing;
}
async function submitAssetForm(ev) {
  ev.preventDefault();
  const box = $('assetFormErrorBox');
  const missing = validateAssetForm();
  if (missing.length) {
    box.textContent = 'Periksa kembali form: ' + missing.join(', ') + '.';
    box.classList.remove('hidden');
    return;
  }
  box.classList.add('hidden');
  const ok = await askConfirm(
    $('formAssetId').value ? 'Simpan Perubahan Aset' : 'Simpan Aset Baru',
    'Pastikan kode aset, lokasi ruangan, dan status kalibrasi sudah sesuai sebelum menyimpan ke database RSUA.',
    'Simpan Data'
  );
  if (!ok) return;

  const payload = {};
  Object.keys(FORM_FIELDS).forEach((id) => { payload[FORM_FIELDS[id]] = String($(id).value).trim(); });
  payload.photoUrl = $('formPhotoUrl').value;
  payload.docName = $('formDocName').value;
  if ($('formAssetId').value) payload.id = $('formAssetId').value;
  setBusy($('saveAssetBtn'), $('saveAssetSpinner'), $('saveAssetBtnText'), true, 'Menyimpan...');
  try {
    const r = await api('saveAsset', payload);
    toast('Aset ' + payload.assetCode + ' berhasil disimpan.', 'success');
    await reload({ silent: true });
    openDetail(r.asset.id);
  } catch (e) {
    box.textContent = e.message; box.classList.remove('hidden');
  } finally {
    setBusy($('saveAssetBtn'), $('saveAssetSpinner'), $('saveAssetBtnText'), false, $('formAssetId').value ? 'Simpan Perubahan' : 'Simpan Aset');
  }
}

/* ============ MODUL 4B: Detail Aset Lengkap (8 Kelompok Informasi) ============ */
function openDetail(id, opts) {
  State.detailId = id; State.detailTab = 'overview'; State.focusQr = !!(opts && opts.focusQr);
  setRoute('asset-detail');
}
function kv(k, v) { return '<div class="kv"><div class="k">' + esc(k) + '</div><div class="v">' + (v === '' || v === undefined || v === null ? '-' : v) + '</div></div>'; }
function miniTable(head, rows) {
  if (!rows.length) return '<div class="caption-text">Belum ada riwayat tercatat pada database.</div>';
  return '<div class="table-responsive"><table class="data-table"><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function detailTabHtml(a, tab) {
  const code = String(a.assetCode).toLowerCase();
  const same = (x) => String(x.assetCode).toLowerCase() === code;
  const deptName = State.data.settings.departmentName || 'Instalasi Anestesi & Terapi Intensif';
  const hospName = State.data.settings.hospitalName || 'Rumah Sakit Universitas Airlangga';

  if (tab === 'overview') {
    return '<div class="detail-sections-stack">' +
      '<div class="detail-group-box"><div class="detail-group-title">1. Identitas Aset</div><div class="kv-grid">' +
        kv('Kode Aset', esc(a.assetCode)) + kv('ID Sistem', esc(a.id)) +
        kv('Nama Aset', esc(a.assetName)) + kv('Kategori', esc(a.category)) +
      '</div></div>' +
      '<div class="detail-group-box"><div class="detail-group-title">2. Spesifikasi Teknis &amp; Perolehan</div><div class="kv-grid">' +
        kv('Merek / Tipe Model', esc(a.brandModel)) + kv('Nomor Seri', esc(a.serialNumber)) +
        kv('Tanggal Pembelian', esc(fmtDate(a.purchaseDate))) + kv('Nilai Perolehan', esc(fmtRupiah(a.purchasePrice))) +
        kv('Penyedia / Vendor', esc(a.vendor)) + kv('Catatan Teknis', esc(a.notes)) +
      '</div></div>' +
      '<div class="detail-group-box"><div class="detail-group-title">3. Lokasi &amp; Kepemilikan</div><div class="kv-grid">' +
        kv('Institusi', esc(hospName)) + kv('Unit Pemilik', esc(deptName)) +
        kv('Lokasi Ruangan', esc(a.location)) + kv('Dokumen Terlampir', esc(a.docName)) +
      '</div></div>' +
      '<div class="detail-group-box"><div class="detail-group-title">4. Kondisi &amp; Status Operasional</div><div class="kv-grid">' +
        kv('Kondisi Fisik', badgeFor(a.condition || 'Baik')) + kv('Status Operasional', badgeFor(a.status)) +
      '</div></div>' +
      '<div class="detail-group-box"><div class="detail-group-title">5. Informasi Kalibrasi</div><div class="kv-grid">' +
        kv('Kalibrasi Terakhir', esc(fmtDate(a.lastCalibration))) + kv('Kalibrasi Berikutnya', esc(fmtDate(a.nextCalibration))) +
        kv('Status Kalibrasi', badgeFor(calEff(a))) +
      '</div></div>' +
      '<div class="detail-group-box"><div class="detail-group-title">6. Waktu Pencatatan Sistem</div><div class="kv-grid">' +
        kv('Dibuat Pada', esc(fmtDateTime(a.createdAt))) + kv('Terakhir Diperbarui', esc(fmtDateTime(a.updatedAt))) +
      '</div></div>' +
    '</div>';
  }
  if (tab === 'cal') {
    const rows = State.data.maintenance.filter((m) => same(m) && m.activityType === 'Kalibrasi').map((m) => [esc(fmtDate(m.scheduleDate)), esc(fmtDate(m.completedDate)), badgeFor(maintEff(m)), esc(m.pic), esc(m.notes)]);
    return '<div class="kv-grid">' + kv('Kalibrasi Terakhir', esc(fmtDate(a.lastCalibration))) + kv('Kalibrasi Berikutnya', esc(fmtDate(a.nextCalibration))) + kv('Status Kalibrasi', badgeFor(calEff(a))) + '</div><div class="mt-3"></div>' +
      miniTable(['Jadwal', 'Selesai', 'Status', 'Petugas / Lembaga', 'Keterangan'], rows);
  }
  if (tab === 'maint') {
    const rows = State.data.maintenance.filter((m) => same(m) && m.activityType !== 'Kalibrasi').map((m) => [esc(fmtDate(m.scheduleDate)), esc(fmtDate(m.completedDate)), badgeFor(maintEff(m)), esc(m.pic), esc(m.notes)]);
    return miniTable(['Jadwal', 'Selesai', 'Status', 'Petugas', 'Deskripsi Tindakan'], rows);
  }
  if (tab === 'reports') {
    const reps = (State.data.reports || []).filter(same);
    const editor = can('verifyAssetReport');
    return miniTable(
      ['Tanggal', 'Jenis', 'Urgensi', 'Deskripsi', 'Pelapor', 'Sumber', 'Status', 'Aksi'],
      reps.map((r) => {
        let actionHtml = '<span class="cell-muted">-</span>';
        if (r.status === 'Baru') {
          actionHtml = editor
            ? '<div class="button-group-inline">' +
                '<button type="button" class="btn btn-primary btn-xs" data-verify-report="' + esc(r.id) + '">Verifikasi</button>' +
                '<button type="button" class="btn btn-outline btn-xs" data-reject-report="' + esc(r.id) + '">Tolak</button>' +
              '</div>'
            : '<span class="cell-muted">Menunggu staf</span>';
        } else if (r.status === 'Diproses') {
          actionHtml = '<button type="button" class="btn btn-outline btn-xs" data-resolve-report="' + esc(r.id) + '">Selesaikan</button>';
        }
        return [
          esc(fmtDate(r.reportDate)),
          esc(r.reportType || r.categoryIssue),
          badgeFor(r.urgency),
          esc(r.description),
          esc(r.reporterName) + (r.reporterContact ? '<div class="caption-text">' + esc(r.reporterContact) + '</div>' : ''),
          r.source === 'Publik-QR' ? '📱 Publik' : '👤 Petugas',
          badgeFor(r.status),
          actionHtml
        ];
      })
    );
  }
  if (tab === 'mut') {
    return miniTable(['Tanggal', 'Asal', 'Tujuan', 'Petugas', 'Status'], State.data.mutations.filter(same).map((m) => [esc(fmtDate(m.date)), esc(m.fromLocation), esc(m.toLocation), esc(m.officer), badgeFor(m.status)]));
  }
  if (tab === 'loan') {
    return miniTable(['Tanggal', 'Tujuan', 'Peminjam', 'Kembali', 'Status'], State.data.loans.filter(same).map((m) => [esc(fmtDate(m.date)), esc(m.toLocation), esc(m.borrower), esc(fmtDate(m.returnDate)), badgeFor(m.status)]));
  }
  const auditHits = State.data.auditLogs.filter((l) => String(l.detail || '').toLowerCase().includes(code)).map((l) => [esc(fmtDateTime(l.timestamp)), esc(l.actor), esc(l.action), esc(l.detail), badgeFor(l.status)]);
  return miniTable(['Waktu', 'Pengguna', 'Aksi', 'Detail Perubahan', 'Status'], auditHits);
}
function renderQrLabelHtml(a, qrContainerId) {
  return '<div class="qr-label-8x6" id="qrLabelPreviewCard">' +
    '<div class="qr-label-head">' +
      '<div class="qr-label-logo"><span>💓</span><span>AAMS</span></div>' +
      '<div class="qr-label-unit">Instalasi Anestesi<br>RS Universitas Airlangga</div>' +
    '</div>' +
    '<div class="qr-label-body">' +
      '<div class="qr-label-qr" id="' + esc(qrContainerId) + '"></div>' +
      '<div class="qr-label-meta">' +
        '<div class="qr-label-code">' + esc(a.assetCode) + '</div>' +
        '<div class="qr-label-name">' + esc(a.assetName) + '</div>' +
        '<div class="qr-label-model">' + esc(a.brandModel || a.category || '-') + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="qr-label-foot">📱 SCAN FOR ASSET INFORMATION</div>' +
  '</div>';
}
function renderDetail() {
  const a = findAsset(State.detailId);
  const c = $('assetDetailContainer');
  if (!a) { c.innerHTML = '<div class="card"><div class="empty-title">Aset tidak ditemukan</div><p class="empty-desc">Data mungkin sudah dihapus.</p></div>'; return; }
  const tabs = [['overview', 'Ringkasan Lengkap'], ['reports', 'Laporan QR'], ['cal', 'Riwayat Kalibrasi'], ['maint', 'Riwayat Pemeliharaan'], ['mut', 'Mutasi'], ['loan', 'Peminjaman'], ['history', 'Riwayat Perubahan']];
  c.innerHTML =
    '<div class="detail-side">' +
    '<div class="card">' + (a.photoUrl ? '<img class="detail-photo" alt="Foto ' + esc(a.assetName) + '" src="' + esc(a.photoUrl) + '">' : '<div class="detail-photo-ph" aria-hidden="true">🩺</div>') + '</div>' +
    '<div class="card qr-box" id="detailQrCard">' +
      '<div class="card-title">8. QR Code Aset (Label 8×6 cm)</div>' +
      renderQrLabelHtml(a, 'detailQr') +
      '<div class="caption-text" style="text-align:center">Parameter QR: <strong>?asset=' + esc(a.id) + '</strong></div>' +
      '<div class="action-buttons-row">' +
        '<button type="button" class="btn btn-outline btn-sm" id="qrDownloadBtn">Unduh QR</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="qrPrintBtn">🖨️ Cetak Label 8×6 cm</button>' +
      '</div></div></div>' +
    '<div class="card"><div class="detail-head"><div><div class="detail-name">' + esc(a.assetName) + '</div><div class="detail-code">' + esc(a.assetCode) + ' • ' + esc(a.category) + ' • ' + esc(a.location) + '</div></div><div>' + badgeFor(a.status) + '</div></div>' +
    '<div class="action-buttons-row mb-3"><button type="button" class="btn btn-outline btn-sm" data-dact="maint">+ Kalibrasi / Pemeliharaan</button><button type="button" class="btn btn-outline btn-sm" data-dact="mutation">Mutasi</button><button type="button" class="btn btn-outline btn-sm" data-dact="loan">Pinjamkan</button><button type="button" class="btn btn-danger btn-sm" data-dact="report">⚠️ Laporkan Kendala</button></div>' +
    '<div class="tabs-bar" role="tablist">' + tabs.map((t) => '<button type="button" role="tab" class="tab-btn' + (State.detailTab === t[0] ? ' active' : '') + '" data-dtab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
    '<div id="detailTabBody">' + detailTabHtml(a, State.detailTab) + '</div></div>';
  buildQr($('detailQr'), getPublicAssetUrl(a));
  if (State.focusQr) { State.focusQr = false; const q = $('detailQrCard'); if (q && q.scrollIntoView) q.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
function buildQr(el, text) {
  el.innerHTML = '';
  if (typeof QRCode === 'undefined') { el.innerHTML = '<span class="caption-text">Library QR gagal dimuat.</span>'; return; }
  try { new QRCode(el, { text: String(text), width: 140, height: 140, correctLevel: QRCode.CorrectLevel.M }); } catch (e) { el.textContent = 'QR gagal dibuat.'; }
}
function qrDataUrl() {
  const wrap = $('detailQr');
  const canvas = wrap && wrap.querySelector('canvas');
  if (canvas) return canvas.toDataURL('image/png');
  const img = wrap && wrap.querySelector('img');
  return img ? img.src : '';
}
function downloadQr() {
  const a = findAsset(State.detailId), url = qrDataUrl();
  if (!a || !url) { toast('QR belum tersedia.', 'error'); return; }
  const link = document.createElement('a');
  link.href = url; link.download = 'QR_' + String(a.assetCode).replace(/[^\w-]+/g, '_') + '.png';
  document.body.appendChild(link); link.click(); link.remove();
}
function printQr() {
  const a = findAsset(State.detailId), url = qrDataUrl();
  if (!a || !url) { toast('QR belum tersedia.', 'error'); return; }
  const sheet = document.createElement('div');
  sheet.className = 'print-qr-sheet';
  sheet.innerHTML = renderQrLabelHtml(a, 'printQrSlot');
  const slot = sheet.querySelector('#printQrSlot');
  if (slot) slot.innerHTML = '<img alt="QR ' + esc(a.assetCode) + '" src="' + url + '">';
  document.body.appendChild(sheet);
  document.body.classList.add('printing-qr');
  const cleanup = () => { document.body.classList.remove('printing-qr'); sheet.remove(); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); setTimeout(cleanup, 1500); }, 150);
}

/* ============ MODUL 6: Pemeliharaan & Kalibrasi ============ */
function renderMaintenance() {
  const isCal = State.route === 'calibration';
  $('maintPageTitle').textContent = isCal ? 'Monitoring Kalibrasi' : (State.route === 'maintenance' ? 'Monitoring Pemeliharaan' : 'Pemeliharaan & Kalibrasi');
  if (State.maintPresetPending) {
    $('maintFilterType').value = State.maintPreset || '';
    State.maintPresetPending = false;
  }
  $$('[data-maint-tab]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-maint-tab') === (State.maintTab || 'all'));
  });

  const all = State.data.maintenance;
  $('maintKpiWaitingCal').textContent = all.filter((m) => m.activityType === 'Kalibrasi' && ['Terjadwal', 'Pending'].indexOf(maintEff(m)) >= 0).length;
  $('maintKpiDueSoon').textContent = State.data.assets.filter((a) => ['Mendekati Jatuh Tempo', 'Terlambat'].indexOf(calEff(a)) >= 0).length;
  $('maintKpiActive').textContent = all.filter((m) => m.status === 'In Progress').length;
  $('maintKpiCompleted').textContent = all.filter((m) => m.status === 'Selesai').length;

  const qSearch = ($('maintFilterSearch') ? $('maintFilterSearch').value : '').trim().toLowerCase();
  const period = $('maintFilterPeriod').value, loc = $('maintFilterLocation').value,
    type = $('maintFilterType').value, st = $('maintFilterStatus').value;
  const rows = all.filter((m) =>
    (!qSearch || String(m.assetCode).toLowerCase().includes(qSearch) || String(m.assetName).toLowerCase().includes(qSearch)) &&
    (!period || String(m.scheduleDate).slice(0, 7) === period) &&
    (!loc || m.location === loc) &&
    (!type || m.activityType === type) &&
    (!st || maintEff(m) === st))
    .sort((a, b) => String(b.scheduleDate).localeCompare(String(a.scheduleDate)));

  $('maintCountLabel').textContent = rows.length + ' kegiatan' + (rows.length !== all.length ? ' (dari ' + all.length + ')' : '');
  $('maintTableBody').innerHTML = rows.length ? rows.map((m) => {
    const assetObj = findAsset(m.assetCode);
    const nextCalInfo = (m.activityType === 'Kalibrasi' && assetObj && assetObj.nextCalibration)
      ? '<div class="caption-text">Jadwal berikutnya: ' + esc(fmtDate(assetObj.nextCalibration)) + '</div>' : '';
    return '<tr>' +
      '<td data-label="Tanggal">' + esc(fmtDate(m.scheduleDate)) + (m.completedDate ? '<div class="caption-text">Selesai: ' + esc(fmtDate(m.completedDate)) + '</div>' : '') + '</td>' +
      '<td data-label="Kode Aset" class="cell-code">' + esc(m.assetCode) + '</td>' +
      '<td data-label="Nama Aset"><strong>' + esc(m.assetName) + '</strong><div class="caption-text">' + esc(m.location) + '</div></td>' +
      '<td data-label="Jenis Kegiatan">' + esc(m.activityType) + nextCalInfo + '</td>' +
      '<td data-label="Petugas / PJ">' + esc(m.pic || '-') + '</td>' +
      '<td data-label="Status / Hasil">' + badgeFor(maintEff(m)) + '</td>' +
      '<td data-label="Keterangan">' + esc(m.notes || '-') + '</td>' +
      '<td data-label="Ubah Status"><select class="form-control form-control-xs" data-mstatus="' + esc(m.id) + '" aria-label="Ubah status ' + esc(m.assetCode) + '">' +
      ['Terjadwal', 'Pending', 'In Progress', 'Selesai', 'Terlambat'].map((s) => '<option value="' + s + '"' + (m.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></td></tr>';
  }).join('')
    : '<tr><td colspan="8" class="cell-muted">Belum ada catatan kegiatan yang sesuai filter.</td></tr>';
}
/* ============ Pelaporan Kerusakan (Rekap Lintas-Aset) ============ */
function renderAssetReportsPage() {
  $$('[data-rep-tab]').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-rep-tab') === (State.repTab || 'all'));
  });

  const all = (State.data.reports || []).filter(r=>State.user.role!=='PERAWAT'||r.reporterId===State.user.id);
  $('repKpiNew').textContent = all.filter((r) => r.status === 'Baru').length;
  $('repKpiProcessing').textContent = all.filter((r) => r.status === 'Diproses').length;
  $('repKpiDone').textContent = all.filter((r) => r.status === 'Selesai').length;
  $('repKpiPublic').textContent = all.filter((r) => r.source === 'Publik-QR').length;

  const qSearch = ($('repFilterSearch') ? $('repFilterSearch').value : '').trim().toLowerCase();
  const type = $('repFilterType').value, source = $('repFilterSource').value, urgency = $('repFilterUrgency').value;
  const statusTab = State.repTab || 'all';
  const rows = all.filter((r) =>
    (!qSearch || String(r.assetCode).toLowerCase().includes(qSearch) || String(r.assetName).toLowerCase().includes(qSearch)) &&
    (statusTab === 'all' || r.status === statusTab) &&
    (!type || r.reportType === type) &&
    (!source || r.source === source) &&
    (!urgency || r.urgency === urgency))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  $('repCountLabel').textContent = rows.length + ' laporan' + (rows.length !== all.length ? ' (dari ' + all.length + ')' : '');
  const editor = can('verifyAssetReport');
  $('repTableBody').innerHTML = rows.length ? rows.map((r) => {
    let actionsHtml = '<span class="cell-muted">-</span>';
    if (r.status === 'Baru') {
      actionsHtml = editor
        ? '<div class="button-group-inline">' +
            '<button type="button" class="btn btn-primary btn-xs" data-verify-report="' + esc(r.id) + '">Verifikasi</button>' +
            '<button type="button" class="btn btn-outline btn-xs" data-reject-report="' + esc(r.id) + '">Tolak</button>' +
          '</div>'
        : '<span class="cell-muted">Menunggu staf</span>';
    } else if (r.status === 'Diproses') {
      actionsHtml = '<button type="button" class="btn btn-outline btn-xs" data-resolve-report="' + esc(r.id) + '">Selesaikan</button>';
    }
    return '<tr data-report-id="' + esc(r.id) + '">' +
      '<td data-label="Tanggal">' + esc(fmtDate(r.reportDate)) + '</td>' +
      '<td data-label="Aset"><strong>' + esc(r.assetCode) + '</strong><div class="caption-text">' + esc(r.assetName) + '</div></td>' +
      '<td data-label="Jenis">' + esc(r.reportType || r.categoryIssue) + '</td>' +
      '<td data-label="Urgensi">' + badgeFor(r.priority||r.urgency) + '</td>' +
      '<td data-label="Deskripsi">' + esc(r.description) + '</td>' +
      '<td data-label="Pelapor">' + esc(r.reporterName) + (r.reporterContact ? '<div class="caption-text">' + esc(r.reporterContact) + '</div>' : '') + '</td>' +
      '<td data-label="Sumber">' + (r.source === 'Publik-QR' ? '📱 Publik' : '👤 Petugas') + '</td>' +
      '<td data-label="Status">' + badgeFor(r.status) + '</td>' +
      '<td data-label="Aksi">' + actionsHtml + '</td></tr>';
  }).join('')
    : '<tr><td colspan="9" class="cell-muted">Belum ada laporan yang sesuai filter.</td></tr>';
}
async function verifyAssetReport(id) {
  const ok = await askConfirm(
    'Verifikasi Laporan',
    'Status/lokasi aset akan diperbarui otomatis sesuai isi laporan ini, dan tiket tindak lanjut akan dibuat bila diperlukan. Lanjutkan?',
    'Ya, Verifikasi'
  );
  if (!ok) return;
  try {
    await api('verifyAssetReport', { id: id });
    toast('Laporan diverifikasi dan diterapkan ke data aset.', 'success');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); await refreshData(true).catch(() => {}); }
}
async function rejectAssetReport(id) {
  const reason = (window.prompt('Alasan menolak/mengarsipkan laporan ini (opsional):') || '').trim();
  try {
    await api('rejectAssetReport', { id: id, reason: reason });
    toast('Laporan ditolak/diarsipkan.', 'success');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); await refreshData(true).catch(() => {}); }
}

function openMaintModal(code) {
  $('maintForm').reset();
  populateStaticSelects();
  $('maintScheduleDate').value = todayStr();
  $('maintActivityType').value = (State.route === 'maintenance' || State.maintTab === 'Maintenance') ? 'Maintenance' : 'Kalibrasi';
  if (code) $('maintAssetCode').value = code;
  openModal('maintModal');
}
async function submitMaint(ev) {
  ev.preventDefault();
  const code = $('maintAssetCode').value.trim();
  const asset = findAsset(code);
  if (!asset) { toast('Kode aset "' + code + '" tidak ditemukan. Pilih dari daftar.', 'error'); return; }
  const status = $('maintStatus').value, sched = $('maintScheduleDate').value;
  if (!sched) { toast('Tanggal kegiatan wajib diisi.', 'error'); return; }
  const payload = {
    assetCode: asset.assetCode, activityType: $('maintActivityType').value, scheduleDate: sched, status: status,
    pic: $('maintPic').value.trim(), notes: $('maintNotes').value.trim()
  };
  if (status === 'Selesai') {payload.completedDate = sched;if (!payload.notes) {toast('Dokumentasikan hasil teknis pada catatan.','error');return;}if(payload.activityType==='Kalibrasi')payload.nextCalibration=prompt('Tanggal kalibrasi berikutnya sesuai sertifikat (YYYY-MM-DD)')||'';}
  const btn = $('maintForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    await api('saveMaintenance', payload);
    toast('Catatan ' + payload.activityType + ' tersimpan.', 'success');
    closeModal('maintModal');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}
async function changeMaintStatus(id, status) {
  try {
    const payload={id:id,status:status};
    if(status==='Selesai'){payload.evidence=prompt('Catat hasil teknis / nomor bukti pekerjaan');if(!payload.evidence)return;const m=State.data.maintenance.find(x=>x.id===id);if(m&&m.activityType==='Kalibrasi'){payload.nextCalibration=prompt('Tanggal kalibrasi berikutnya sesuai sertifikat (YYYY-MM-DD), jika tersedia')||'';}}
    await api('updateMaintenanceStatus', payload);
    toast('Status diperbarui menjadi ' + status + '.', 'success');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); await refreshData(true).catch(() => {}); }
}

/* ============ Pelaporan Kendala Aset (QR / Detail) ============ */
function openAssetReportModal(asset) {
  if (!asset) return;
  $('assetReportForm').reset();
  populateStaticSelects();
  $('reportAssetId').value = asset.id;
  $('reportAssetCode').value = asset.assetCode + ' — ' + asset.assetName;
  $('reportLocation').value = asset.location || '';
  $('reportAutoMaint').checked = true;
  openModal('assetReportModal');
}

async function submitAssetReport(ev) {
  ev.preventDefault();
  const payload = {
    assetId: $('reportAssetId').value.trim(),
    location: $('reportLocation').value,
    categoryIssue: $('reportCategory').value,
    urgency: $('reportUrgency').value,
    description: $('reportDescription').value.trim(),
    autoCreateMaint: $('reportAutoMaint').checked
  };
  if (!payload.description) {
    toast('Deskripsi kendala wajib diisi.', 'error');
    return;
  }
  const btn = $('submitReportBtn');
  btn.disabled = true;
  try {
    const res = await api('submitAssetReport', payload);
    toast('Laporan ' + res.report.id + ' tersimpan dan terintegrasi ke sistem.', 'success');
    closeModal('assetReportModal');
    State.detailTab = 'reports';
    await reload({ silent: true });
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function resolveAssetReport(id) {
  const ok = await askConfirm(
    'Selesaikan Laporan Kendala',
    'Tutup laporan setelah tindak lanjut selesai? Status kesiapan alat tidak otomatis berubah.',
    'Ya, selesaikan'
  );
  if (!ok) return;
  try {
    await api('resolveAssetReport', { id: id });
    toast('Laporan kendala diselesaikan.', 'success');
    await reload({ silent: true });
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ============ Mutasi & Peminjaman ============ */
function renderOps() {
  const tab = State.opsTab;
  $$('[data-ops-tab]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-ops-tab') === tab));
  $('tabMutationsPanel').classList.toggle('active', tab === 'mutations');
  $('tabLoansPanel').classList.toggle('active', tab === 'loans');
  const byDate = (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt));
  const mu = State.data.mutations.slice().sort(byDate), lo = State.data.loans.slice().sort(byDate);
  $('mutationsTableBody').innerHTML = mu.length ? mu.map((m) =>
    '<tr><td data-label="Tanggal">' + esc(fmtDate(m.date)) + '</td><td data-label="Kode Aset" class="cell-code">' + esc(m.assetCode) + '</td><td data-label="Nama Aset">' + esc(m.assetName) + '</td><td data-label="Lokasi Asal">' + esc(m.fromLocation) + '</td><td data-label="Lokasi Tujuan">' + esc(m.toLocation) + '</td><td data-label="Petugas">' + esc(m.officer) + '</td><td data-label="Status">' + badgeFor(m.status) + '</td></tr>').join('')
    : '<tr><td colspan="7" class="cell-muted">Belum ada riwayat mutasi.</td></tr>';
  $('loansTableBody').innerHTML = lo.length ? lo.map((m) =>
    '<tr><td data-label="Tanggal">' + esc(fmtDate(m.date)) + '</td><td data-label="Kode Aset" class="cell-code">' + esc(m.assetCode) + '</td><td data-label="Nama Aset">' + esc(m.assetName) + '</td><td data-label="Lokasi Asal">' + esc(m.fromLocation) + '</td><td data-label="Lokasi Tujuan">' + esc(m.toLocation) + '</td><td data-label="Peminjam">' + esc(m.borrower) + '</td><td data-label="Status">' + badgeFor(m.status) + '</td>' +
    '<td data-label="Aksi">' + (m.status === 'Dipinjam' ? '<button type="button" class="btn btn-outline btn-xs" data-return-loan="' + esc(m.id) + '">Kembalikan</button>' : '<span class="cell-muted">-</span>') + '</td></tr>').join('')
    : '<tr><td colspan="8" class="cell-muted">Belum ada riwayat peminjaman.</td></tr>';
}
function openOpsModal(mode, code) {
  $('opsTransForm').reset();
  populateStaticSelects();
  $('opsTransMode').value = mode;
  const loan = mode === 'loan';
  $('opsTransModalTitle').textContent = loan ? 'Buat Peminjaman Aset' : 'Buat Mutasi Aset';
  $('opsActorLabel').innerHTML = (loan ? 'Peminjam' : 'Petugas') + ' <span class="req">*</span>';
  $('opsActorName').placeholder = loan ? 'Nama peminjam' : 'Nama petugas';
  $('opsActorName').value = loan ? '' : ((State.user && State.user.name) || '');
  $('opsDate').value = todayStr();
  $('opsAssetCode').value = code || '';
  syncOpsFrom();
  openModal('opsTransModal');
}
function syncOpsFrom() {
  const a = findAsset($('opsAssetCode').value);
  $('opsFromLocation').value = a ? a.location : '';
}
async function submitOps(ev) {
  ev.preventDefault();
  const mode = $('opsTransMode').value;
  const asset = findAsset($('opsAssetCode').value);
  if (!asset) { toast('Kode aset tidak ditemukan. Pilih dari daftar.', 'error'); return; }
  const to = $('opsToLocation').value, actor = $('opsActorName').value.trim();
  if (!to || !actor) { toast('Lokasi tujuan dan nama ' + (mode === 'loan' ? 'peminjam' : 'petugas') + ' wajib diisi.', 'error'); return; }
  if (mode === 'mutation' && to === asset.location) { toast('Lokasi tujuan sama dengan lokasi asal.', 'error'); return; }
  const payload = { assetCode: asset.assetCode, date: $('opsDate').value, toLocation: to, notes: $('opsNotes').value.trim() };
  if (mode === 'loan') payload.borrower = actor; else payload.officer = actor;
  const btn = $('opsTransForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    const action=mode==='loan'?'saveLoan':'saveMutation';
    const direct=can(action);await api(action,payload);
    toast(direct?'Transaksi tercatat.':'Pengajuan menunggu persetujuan.', 'success');
    closeModal('opsTransModal');
    await reload({ silent: true });
    if (State.route !== 'mutations' && State.route !== 'loans' && State.route !== 'asset-detail') setRoute(mode === 'loan' ? 'loans' : 'mutations');
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}
async function returnLoan(id) {
  const ok = await askConfirm('Pengembalian aset', 'Tandai peminjaman ini sebagai dikembalikan? Aset akan kembali ke lokasi asal dengan status Berfungsi.', 'Ya, kembalikan');
  if (!ok) return;
  try {
    await api('returnLoan', { id: id });
    toast('Aset dikembalikan.', 'success');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); }
}

/* ============ Migrasi Data & Laporan ============ */
const MIG_ALIASES = {
  assetCode: ['kodeaset', 'assetcode', 'kode', 'code'], assetName: ['namaaset', 'assetname', 'nama', 'name'],
  brandModel: ['merkmodel', 'brandmodel', 'merk', 'model'], serialNumber: ['nomorseri', 'serialnumber', 'noseri', 'sn'],
  category: ['kategori', 'category'], location: ['lokasi', 'ruangan', 'location'],
  purchaseDate: ['tanggalpembelian', 'purchasedate'], purchasePrice: ['nilaiperolehan', 'harga', 'purchaseprice'],
  vendor: ['vendor', 'penyedia'], condition: ['kondisi', 'kondisifisik', 'condition'], status: ['status', 'statusoperasional'],
  lastCalibration: ['kalibrasiterakhir', 'lastcalibration', 'tanggalkalibrasi'],
  nextCalibration: ['kalibrasiberikutnya', 'nextcalibration', 'kalibrasi'],
  calibrationStatus: ['statuskalibrasi', 'calibrationstatus'], notes: ['catatan', 'notes', 'keterangan'], docName: ['docname', 'dokumen']
};
const TEMPLATE_HEADERS = ['Kode Aset', 'Nama Aset', 'Merk / Model', 'Nomor Seri', 'Kategori', 'Lokasi', 'Tanggal Pembelian', 'Nilai Perolehan', 'Vendor', 'Kondisi', 'Status', 'Kalibrasi Terakhir', 'Kalibrasi Berikutnya', 'Status Kalibrasi', 'Catatan'];
const TEMPLATE_KEYS = ['assetCode', 'assetName', 'brandModel', 'serialNumber', 'category', 'location', 'purchaseDate', 'purchasePrice', 'vendor', 'condition', 'status', 'lastCalibration', 'nextCalibration', 'calibrationStatus', 'notes'];
const CAL_STATUS_LIST = ['Terjadwal', 'Terkalibrasi', 'Mendekati Jatuh Tempo', 'Terlambat'];

function normHeader(h) { return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function normDate(v) {
  if (v === '' || v === null || v === undefined) return '';
  const p = (n) => ('0' + n).slice(-2);
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate());
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
  if (m) return m[3] + '-' + p(+m[2]) + '-' + p(+m[1]);
  return '';
}
function pickCI(val, list, fallback) {
  const f = list.find((x) => x.toLowerCase() === String(val || '').trim().toLowerCase());
  return f || fallback;
}
function setStep(step, state, text) {
  const li = document.querySelector('.pipeline-step[data-step="' + step + '"]');
  if (!li) return;
  li.classList.remove('running', 'done', 'fail');
  if (state) li.classList.add(state);
  li.querySelector('.step-state').textContent = text || ({ running: 'Berjalan...', done: 'Selesai', fail: 'Gagal' }[state] || 'Menunggu');
}
function resetSteps() {
  ['upload', 'format', 'columns', 'records', 'import'].forEach((s) => setStep(s, '', 'Menunggu'));
  $('migrationResultSummary').classList.add('hidden');
}
function chooseMigrationFile(file) {
  resetSteps();
  if (!file) return;
  State.migFile = file;
  $('selectedFileName').textContent = file.name;
  $('selectedFileSize').textContent = (file.size / 1024).toFixed(1) + ' KB';
  $('selectedFileInfo').classList.remove('hidden');
  setStep('upload', 'done', 'Siap');
}
function readFileBuffer(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('Gagal membaca berkas.'));
    r.onload = () => resolve(r.result);
    r.readAsArrayBuffer(file);
  });
}
async function processMigration() {
  const file = State.migFile;
  if (!file) { toast('Pilih berkas terlebih dahulu.', 'warning'); return; }
  const btn = $('processMigrationBtn'), sum = $('migrationResultSummary');
  btn.disabled = true; sum.classList.add('hidden');
  let stage = 'upload';
  try {
    if (typeof XLSX === 'undefined') throw new Error('Library Excel (SheetJS) gagal dimuat. Periksa koneksi internet.');
    setStep('upload', 'done', 'Terbaca');
    stage = 'format'; setStep('format', 'running');
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Format tidak didukung. Gunakan .xlsx, .xls, atau .csv.');
    if (file.size > 8 * 1024 * 1024) throw new Error('Ukuran berkas melebihi 8 MB.');
    const wb = XLSX.read(await readFileBuffer(file), { type: 'array', cellDates: true });
    if (!wb.SheetNames.length) throw new Error('Berkas tidak memiliki sheet.');
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    if (!raw.length) throw new Error('Sheet pertama kosong.');
    setStep('format', 'done', wb.SheetNames[0]);

    stage = 'columns'; setStep('columns', 'running');
    const headerMap = {};
    Object.keys(raw[0]).forEach((h) => {
      const n = normHeader(h);
      Object.keys(MIG_ALIASES).forEach((field) => { if (MIG_ALIASES[field].indexOf(n) >= 0 && !headerMap[field]) headerMap[field] = h; });
    });
    if (!headerMap.assetCode || !headerMap.assetName) throw new Error('Kolom wajib tidak ditemukan: ' + (!headerMap.assetCode ? '"Kode Aset" ' : '') + (!headerMap.assetName ? '"Nama Aset"' : '') + '. Unduh template untuk format yang benar.');
    setStep('columns', 'done', Object.keys(headerMap).length + ' kolom dikenali');

    stage = 'records'; setStep('records', 'running');
    const seen = {}, records = [], issues = [];
    raw.forEach((row, i) => {
      const rec = {};
      Object.keys(headerMap).forEach((f) => { rec[f] = row[headerMap[f]]; });
      const line = i + 2;
      const code = String(rec.assetCode === undefined ? '' : rec.assetCode).trim(), name = String(rec.assetName === undefined ? '' : rec.assetName).trim();
      if (!code && !name) return;
      if (!code || !name) { issues.push('Baris ' + line + ': kode/nama kosong (dilewati)'); return; }
      if (seen[code.toLowerCase()]) { issues.push('Baris ' + line + ': kode ' + code + ' duplikat di berkas (dilewati)'); return; }
      seen[code.toLowerCase()] = true;
      ['purchaseDate', 'lastCalibration', 'nextCalibration'].forEach((f) => { if (rec[f] !== undefined) { const d = normDate(rec[f]); if (rec[f] !== '' && !d) issues.push('Baris ' + line + ': tanggal ' + f + ' tidak valid (dikosongkan)'); rec[f] = d; } });
      if (rec.status !== undefined && rec.status !== '') { const s = pickCI(rec.status, STATUS_LIST, ''); if (!s) issues.push('Baris ' + line + ': status "' + rec.status + '" tidak dikenal (diganti Berfungsi)'); rec.status = s || 'Berfungsi'; }
      if (rec.calibrationStatus !== undefined && rec.calibrationStatus !== '') { rec.calibrationStatus = pickCI(rec.calibrationStatus, CAL_STATUS_LIST, 'Terjadwal'); }
      if (rec.purchasePrice !== undefined && rec.purchasePrice !== '') { const n = Number(String(rec.purchasePrice).replace(/[^\d.-]/g, '')); rec.purchasePrice = isNaN(n) ? '' : n; }
      rec.assetCode = code; rec.assetName = name;
      Object.keys(rec).forEach((k) => { if (typeof rec[k] === 'string') rec[k] = rec[k].trim(); });
      records.push(rec);
    });
    if (!records.length) throw new Error('Tidak ada record valid untuk diimpor.');
    setStep('records', 'done', records.length + ' valid' + (issues.length ? ', ' + issues.length + ' catatan' : ''));

    stage = 'import'; setStep('import', 'running');
    const r = await api('importAssetsBatch', { records: records, fileName: file.name });
    setStep('import', 'done', r.inserted + ' baru, ' + r.updated + ' diperbarui');
    sum.className = 'alert-box alert-info mt-3';
    sum.innerHTML = '<strong>Migrasi berhasil.</strong> ' + esc(r.inserted) + ' aset baru dan ' + esc(r.updated) + ' diperbarui dari ' + esc(file.name) + '.' +
      (issues.length ? '<div class="caption-text mt-2">Catatan validasi:<br>' + issues.slice(0, 8).map(esc).join('<br>') + (issues.length > 8 ? '<br>…dan ' + (issues.length - 8) + ' lainnya' : '') + '</div>' : '');
    sum.classList.remove('hidden');
    toast('Migrasi selesai: ' + (r.inserted + r.updated) + ' record.', 'success');
    State.migFile = null; $('selectedFileInfo').classList.add('hidden'); $('migrationFileInput').value = '';
    await reload({ silent: true });
  } catch (e) {
    setStep(stage, 'fail', 'Gagal');
    sum.className = 'alert-box alert-danger mt-3';
    sum.textContent = e.message;
    sum.classList.remove('hidden');
    toast(e.message, 'error');
  } finally { btn.disabled = false; }
}
function assetsForReport() {
  return State.data.assets.slice().sort((a, b) => String(a.assetCode).localeCompare(String(b.assetCode), 'id', { numeric: true }));
}
function renderMigrationPage() {
  const hist = State.data.migrations.slice().reverse();
  $('migrationHistoryBody').innerHTML = hist.length ? hist.map((m) =>
    '<tr><td data-label="Tanggal">' + esc(m.date) + '</td><td data-label="Nama File">' + esc(m.fileName) + '</td><td data-label="Jumlah Record">' + esc(m.recordCount) + '</td><td data-label="Operator">' + esc(m.operator) + '</td><td data-label="Status">' + badgeFor(m.status) + '</td><td data-label="Ringkasan">' + esc(m.summary) + '</td></tr>').join('')
    : '<tr><td colspan="6" class="cell-muted">Belum ada riwayat migrasi.</td></tr>';
  const list = assetsForReport();
  $('reportMetaInfo').textContent = (State.data.settings.hospitalName || 'RS Universitas Airlangga') + ' — ' + (State.data.settings.departmentName || 'Instalasi Anestesi') + ' • ' + list.length + ' aset • dicetak ' + fmtDate(todayStr());
  $('reportTableBody').innerHTML = list.length ? list.map((a) =>
    '<tr><td data-label="Kode Aset" class="cell-code">' + esc(a.assetCode) + '</td><td data-label="Nama Aset">' + esc(a.assetName) + '</td><td data-label="Kategori">' + esc(a.category) + '</td><td data-label="Lokasi">' + esc(a.location) + '</td><td data-label="Kondisi">' + esc(a.condition) + '</td><td data-label="Status">' + esc(a.status) + '</td><td data-label="Kalibrasi Berikutnya">' + esc(fmtDate(a.nextCalibration)) + '</td></tr>').join('')
    : '<tr><td colspan="7" class="cell-muted">Belum ada data aset.</td></tr>';
}
function downloadTemplate() {
  if (typeof XLSX === 'undefined') { toast('Library Excel gagal dimuat.', 'error'); return; }
  const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS]);
  ws['!cols'] = TEMPLATE_HEADERS.map(() => ({ wch: 22 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Aset');
  XLSX.writeFile(wb, 'Template_Migrasi_AAMS_RSUA.xlsx');
}
function exportExcel() {
  if (typeof XLSX === 'undefined') { toast('Library Excel gagal dimuat.', 'error'); return; }
  const list = assetsForReport();
  if (!list.length) { toast('Belum ada data aset untuk diekspor.', 'warning'); return; }
  const rows = [TEMPLATE_HEADERS].concat(list.map((a) => TEMPLATE_KEYS.map((k) => a[k] === undefined ? '' : a[k])));
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = TEMPLATE_HEADERS.map(() => ({ wch: 22 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Aset');
  XLSX.writeFile(wb, 'Inventaris_Aset_AAMS_RSUA_' + todayStr() + '.xlsx');
  toast('Export Excel selesai.', 'success');
}
function printReport(forPdf) {
  if (State.route !== 'migration' && State.route !== 'reports') setRoute('reports');
  renderMigrationPage();
  if (forPdf) toast('Pada dialog cetak, pilih tujuan "Simpan sebagai PDF".', 'info');
  document.body.classList.add('printing-report');
  const cleanup = () => { document.body.classList.remove('printing-report'); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); setTimeout(cleanup, 1500); }, 250);
}

/* ============ MODUL 7: Kategori, Lokasi, Audit, Pengguna, Pengaturan ============ */
function summaryCards(containerId, names, field, jumpField) {
  const list = State.data.assets;
  $(containerId).innerHTML = names.length ? names.map((n) => {
    const subset = list.filter((a) => a[field] === n);
    const ok = subset.filter((a) => a.status === 'Berfungsi').length;
    return '<button type="button" class="summary-card" data-jump-field="' + jumpField + '" data-jump-value="' + esc(n) + '"><div class="sc-name">' + esc(n) + '</div><div class="sc-num">' + subset.length + '</div><div class="sc-sub">' + ok + ' berfungsi • ' + subset.filter(needsCal).length + ' perlu kalibrasi</div></button>';
  }).join('') : '<div class="caption-text">Belum ada data.</div>';
}
function renderCategories() { summaryCards('categoriesCardsGrid', getCategories(), 'category', 'category'); }
function renderLocations() { summaryCards('locationsCardsGrid', getLocations(), 'location', 'location'); }
function renderAudit() {
  const logs = State.data.auditLogs;
  $('auditTableBody').innerHTML = logs.length ? logs.map((l) =>
    '<tr><td data-label="Waktu">' + esc(fmtDateTime(l.timestamp)) + '</td><td data-label="Pengguna">' + esc(l.actor) + '</td><td data-label="Modul">' + esc(l.module) + '</td><td data-label="Aksi">' + esc(l.action) + '</td><td data-label="Detail">' + esc(l.detail) + '</td><td data-label="Status">' + badgeFor(l.status) + '</td></tr>').join('')
    : '<tr><td colspan="6" class="cell-muted">Belum ada log aktivitas.</td></tr>';
}
function renderUsers() {
  const us = State.data.users;
  if ($('usersCountBadge')) $('usersCountBadge').textContent = us.length + ' Pengguna';
  $('usersTableBody').innerHTML = us.length ? us.map((u, idx) =>
    '<tr>' +
      '<td data-label="No">' + (idx + 1) + '</td>' +
      '<td data-label="Nama"><strong>' + esc(u.name) + '</strong><div class="caption-text">' + esc(u.unit || 'Instalasi Anestesi RSUA') + '</div></td>' +
      '<td data-label="Username">' + esc(u.username) + '</td>' +
      '<td data-label="Peran">' + esc(u.role) + '</td>' +
      '<td data-label="Status">' + badgeFor(u.active) + '</td>' +
      '<td data-label="Aksi"><button type="button" class="btn btn-outline btn-xs" data-edit-user="' + esc(u.id) + '">✏️ Edit / Role</button></td>' +
    '</tr>').join('')
    : '<tr><td colspan="6" class="cell-muted">Belum ada pengguna terdaftar.</td></tr>';
}
function openEditUserModal(userId) {
  const u = State.data.users.find((x) => String(x.id) === String(userId));
  if (!u) return;
  $('editUserId').value = u.id;
  $('editUserUsername').value = u.username;
  $('editUserName').value = u.name;
  $('editUserRole').value = ({'Admin Instalasi Anestesi':'PJR','Perawat Anestesi':'PERAWAT','Teknisi Medis / Kalibrasi':'PERAWAT'})[u.role]||u.role;
  $('editUserRole').disabled=u.role==='SUPER_ADMIN';
  $('editUserActive').value = u.active || 'Aktif';
  $('editUserPassword').value = '';
  openModal('editUserModal');
}
async function submitEditUser(ev) {
  ev.preventDefault();
  const payload = {
    id: $('editUserId').value,
    name: $('editUserName').value.trim(),
    role: $('editUserRole').value,
    active: $('editUserActive').value
  };
  if ($('editUserPassword').value.trim()) payload.password = $('editUserPassword').value;
  const btn = $('editUserForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    await api('updateUser', payload);
    toast('Data pengguna diperbarui.', 'success');
    closeModal('editUserModal');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}
async function submitUser(ev) {
  ev.preventDefault();
  const payload = { name: $('newUserName').value.trim(), username: $('newUserEmail').value.trim(), role: $('newUserRole').value };
  if ($('newUserPassword').value) payload.password = $('newUserPassword').value;
  const btn = $('addUserForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    await api('saveUser', payload);
    toast('Pengguna ' + payload.name + ' ditambahkan.', 'success');
    $('addUserForm').reset();
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}
function renderSettings() {
  const s = State.data.settings;
  if (document.activeElement && $('settingsForm').contains(document.activeElement)) return;
  if (s.hospitalName) $('setHospitalName').value = s.hospitalName;
  if (s.departmentName) $('setDepartmentName').value = s.departmentName;
  if (s.calibrationAlertDays) $('setCalAlertDays').value = s.calibrationAlertDays;
  $('setLocationsList').value = s.defaultLocations || getLocations().join(', ');
}
async function submitSettings(ev) {
  ev.preventDefault();
  const days = parseInt($('setCalAlertDays').value, 10);
  if (!days || days < 1 || days > 180) { toast('Ambang hari harus antara 1 dan 180.', 'error'); return; }
  const locs = uniq($('setLocationsList').value.split(',').map((x) => x.trim())).join(', ');
  if (!locs) { toast('Daftar lokasi tidak boleh kosong.', 'error'); return; }
  const btn = $('settingsForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    await api('saveSettings', { hospitalName: $('setHospitalName').value.trim(), departmentName: $('setDepartmentName').value.trim(), calibrationAlertDays: String(days), defaultLocations: locs });
    toast('Pengaturan sistem tersimpan.', 'success');
    await reload({ silent: true });
  } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
}

/* ============ QR Scanner ============ */
const Scanner = { stream: null, raf: 0 };
function stopQrScanner() {
  if (Scanner.raf) cancelAnimationFrame(Scanner.raf);
  Scanner.raf = 0;
  if (Scanner.stream) { Scanner.stream.getTracks().forEach((t) => t.stop()); Scanner.stream = null; }
  const v = $('qrVideo'); if (v) v.srcObject = null;
}
function handleScanned(text, opts) {
  const raw = String(text || '').trim();
  const extracted = extractAssetParamFromUrlOrText(raw);
  const a = findAsset(extracted) || findAsset(raw) || State.data.assets.find((x) => raw.toLowerCase().indexOf(String(x.assetCode).toLowerCase()) >= 0);
  if (!a) { $('qrScannerStatus').textContent = 'Aset dengan kode/ID "' + extracted + '" tidak ditemukan.'; return false; }
  closeModal('qrScannerModal');
  toast('Aset ' + a.assetCode + ' ditemukan.', 'success');
  openDetail(a.id);
  if (opts && opts.openReport) {
    setTimeout(() => openAssetReportModal(a), 80);
  }
  return true;
}
async function openQrScanner() {
  openModal('qrScannerModal');
  $('manualQrCodeInput').value = '';
  const status = $('qrScannerStatus');
  status.textContent = 'Arahkan kamera ke QR Code aset atau masukkan kode aset secara manual di bawah.';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status.textContent = 'Kamera tidak tersedia di peramban ini. Gunakan input manual.'; return; }
  if (typeof jsQR === 'undefined') { status.textContent = 'Library pemindai (jsQR) gagal dimuat. Gunakan input manual.'; return; }
  try {
    Scanner.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('qrVideo'), canvas = $('qrCanvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    video.srcObject = Scanner.stream;
    await video.play();
    const tick = () => {
      if (!Scanner.stream) return;
      if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (code && code.data && handleScanned(code.data)) return;
      }
      Scanner.raf = requestAnimationFrame(tick);
    };
    Scanner.raf = requestAnimationFrame(tick);
  } catch (e) {
    status.textContent = 'Kamera tidak dapat diakses (' + (e && e.name ? e.name : 'error') + '). Izinkan akses kamera atau gunakan input manual.';
  }
}

/* ============ Event binding & boot ============ */
function debounce(fn, ms) { let t; return function () { const a = arguments; clearTimeout(t); t = setTimeout(() => fn.apply(null, a), ms); }; }
function jumpToAssets(filters) {
  State.filters = Object.assign({ code: '', name: '', category: '', condition: '', location: '', status: '', calibration: '' }, filters);
  State.page = 1;
  setRoute('assets');
  syncFilterInputs();
}
function bindEvents() {
  $('publicToLoginBtn').addEventListener('click', () => {
    State.pendingAssetRedirect = State.publicAssetId;
    showLogin('');
  });
  if ($('publicErrorLoginBtn')) {
    $('publicErrorLoginBtn').addEventListener('click', () => showLogin(''));
  }
  $('backToPublicAssetBtn').addEventListener('click', () => {
    if (State.publicAssetId) showPublicAssetView(State.publicAssetId);
  });

  $('loginForm').addEventListener('submit', doLogin);
  $('togglePasswordBtn').addEventListener('click', () => { const i = $('loginPassword'); i.type = i.type === 'password' ? 'text' : 'password'; });
  if ($('forgotPasswordHintBtn')) {
    $('forgotPasswordHintBtn').addEventListener('click', () => $('forgotPasswordBox').classList.toggle('hidden'));
  }
  $('logoutBtn').addEventListener('click', doLogout);
  if ($('sidebarLogoutBtn')) $('sidebarLogoutBtn').addEventListener('click', doLogout);
  $('collapseSidebarBtn').addEventListener('click', () => { const c = $('appShell').classList.toggle('collapsed'); store.set('aams_sb_collapsed', c ? '1' : '0'); });
  $('mobileMenuBtn').addEventListener('click', openMobileMenu);
  $('mobileBackdrop').addEventListener('click', closeMobileMenu);
  $('quickActionsBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown('quickActionsMenu'); });
  $('notifBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown('notifDropdown'); });
  $('profileMenuBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleDropdown('profileDropdown'); });
  $('globalSearchInput').addEventListener('input', debounce(globalSearch, 150));
  $('globalSearchInput').addEventListener('focus', globalSearch);

  [['dashFilterCategory', 'category'], ['dashFilterLocation', 'location'], ['dashFilterStatus', 'status']].forEach(([id, k]) =>
    $(id).addEventListener('change', () => { State.dash[k] = $(id).value; renderDashboard(); }));
  $('dashResetFilterBtn').addEventListener('click', () => { State.dash = { category: '', location: '', status: '' }; ['dashFilterCategory', 'dashFilterLocation', 'dashFilterStatus'].forEach((id) => { $(id).value = ''; }); renderDashboard(); });

  const rerender = () => { State.page = 1; renderAssetsPage(); };
  const debounced = debounce(rerender, 180);
  $('filterAssetCode').addEventListener('input', () => { State.filters.code = $('filterAssetCode').value; debounced(); });
  $('filterAssetName').addEventListener('input', () => { State.filters.name = $('filterAssetName').value; debounced(); });
  [['filterCategory', 'category'], ['filterCondition', 'condition'], ['filterLocation', 'location'], ['filterStatus', 'status'], ['filterCalibration', 'calibration']].forEach(([id, k]) => {
    if ($(id)) $(id).addEventListener('change', () => { State.filters[k] = $(id).value; rerender(); });
  });
  $('resetAssetFiltersBtn').addEventListener('click', resetAssetFilters);
  $('saveCurrentFilterBtn').addEventListener('click', saveCurrentFilter);
  $('pageSizeSelect').addEventListener('change', () => { State.pageSize = parseInt($('pageSizeSelect').value, 10) || 10; rerender(); });
  $('prevPageBtn').addEventListener('click', () => { if (State.page > 1) { State.page--; renderAssetsPage(); } });
  $('nextPageBtn').addEventListener('click', () => { State.page++; renderAssetsPage(); });
  $('addAssetBtn').addEventListener('click', () => openAssetForm());
  $('emptyAddAssetBtn').addEventListener('click', () => openAssetForm());
  $('openQrScannerBtn').addEventListener('click', openQrScanner);

  $('assetForm').addEventListener('submit', submitAssetForm);
  const backToList = () => setRoute(State.prevRoute || 'assets');
  $('cancelAssetFormBtn').addEventListener('click', backToList);
  $('cancelAssetFormTopBtn').addEventListener('click', backToList);
  $('formPhotoFile').addEventListener('change', onPhotoChosen);
  $('clearPhotoBtn').addEventListener('click', () => { showPhotoPreview(''); $('formPhotoFile').value = ''; });
  $('formDocFile').addEventListener('change', () => {
    const f = $('formDocFile').files[0];
    $('formDocName').value = f ? f.name : $('formDocName').value;
    $('formDocNameDisplay').textContent = f ? 'Dokumen dipilih: ' + f.name + ' (hanya nama berkas yang disimpan)' : '';
  });

  $('backFromDetailBtn').addEventListener('click', () => setRoute(State.prevRoute || 'assets'));
  $('detailEditBtn').addEventListener('click', () => { const a = findAsset(State.detailId); if (a) openAssetForm(a); });

  $('openMaintModalBtn').addEventListener('click', () => openMaintModal());
  $('maintForm').addEventListener('submit', submitMaint);
  if ($('assetReportForm')) $('assetReportForm').addEventListener('submit', submitAssetReport);
  if ($('findAndReportQrBtn')) $('findAndReportQrBtn').addEventListener('click', () => handleScanned($('manualQrCodeInput').value, { openReport: true }));
  if ($('maintFilterSearch')) $('maintFilterSearch').addEventListener('input', debounce(renderMaintenance, 180));
  ['maintFilterPeriod', 'maintFilterLocation', 'maintFilterType', 'maintFilterStatus'].forEach((id) => $(id).addEventListener('change', renderMaintenance));
  $('resetMaintFiltersBtn').addEventListener('click', () => {
    if ($('maintFilterSearch')) $('maintFilterSearch').value = '';
    ['maintFilterPeriod', 'maintFilterLocation', 'maintFilterType', 'maintFilterStatus'].forEach((id) => { $(id).value = ''; });
    State.maintTab = 'all';
    renderMaintenance();
  });
  if ($('repFilterSearch')) $('repFilterSearch').addEventListener('input', debounce(renderAssetReportsPage, 180));
  ['repFilterType', 'repFilterSource', 'repFilterUrgency'].forEach((id) => $(id).addEventListener('change', renderAssetReportsPage));
  $('resetRepFiltersBtn').addEventListener('click', () => {
    if ($('repFilterSearch')) $('repFilterSearch').value = '';
    ['repFilterType', 'repFilterSource', 'repFilterUrgency'].forEach((id) => { $(id).value = ''; });
    State.repTab = 'all';
    renderAssetReportsPage();
  });
  if ($('publicReportForm')) $('publicReportForm').addEventListener('submit', submitPublicReport);
  $('openMutationModalBtn').addEventListener('click', () => openOpsModal('mutation'));
  $('openLoanModalBtn').addEventListener('click', () => openOpsModal('loan'));
  $('opsTransForm').addEventListener('submit', submitOps);
  $('opsAssetCode').addEventListener('input', syncOpsFrom);
  $('opsAssetCode').addEventListener('change', syncOpsFrom);

  const dz = $('dropzoneArea'), fi = $('migrationFileInput');
  dz.addEventListener('click', () => fi.click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
  fi.addEventListener('change', () => chooseMigrationFile(fi.files[0]));
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('dragover'); }));
  dz.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) chooseMigrationFile(f); });
  $('processMigrationBtn').addEventListener('click', processMigration);
  $('downloadTemplateBtn').addEventListener('click', downloadTemplate);
  $('exportExcelBtn').addEventListener('click', exportExcel);
  $('exportPdfBtn').addEventListener('click', () => printReport(true));
  $('printReportBtn').addEventListener('click', () => printReport(false));

  $('addUserForm').addEventListener('submit', submitUser);
  if ($('editUserForm')) $('editUserForm').addEventListener('submit', submitEditUser);
  $('settingsForm').addEventListener('submit', submitSettings);
  $('addLocationQuickBtn').addEventListener('click', () => { setRoute('settings'); setTimeout(() => { $('setLocationsList').focus(); }, 50); toast('Tambahkan nama ruangan baru pada daftar lokasi, lalu simpan.', 'info'); });
  $('findByQrCodeBtn').addEventListener('click', () => { const v = $('manualQrCodeInput').value.trim(); if (v) handleScanned(v); });
  $('manualQrCodeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('findByQrCodeBtn').click(); } });
  $('closeQrScannerBtn').addEventListener('click', () => closeModal('qrScannerModal'));

  $$('#assetsTable th.sortable').forEach((th) => th.addEventListener('click', () => {
    const k = th.getAttribute('data-sort');
    State.sort = { key: k, dir: State.sort.key === k && State.sort.dir === 'asc' ? 'desc' : 'asc' };
    renderAssetsPage();
  }));

  document.addEventListener('click', (e) => {
    const t = e.target;
    const q = (sel) => t.closest ? t.closest(sel) : null;
    if (!q('.quick-actions-wrap,.notif-wrap,.profile-wrap,.global-search-box')) closeDropdowns();
    let el;
    if ((el = q('[data-route]'))) { setRoute(el.getAttribute('data-route')); return; }
    if ((el = q('[data-nav-target]'))) { setRoute(el.getAttribute('data-nav-target')); return; }
    if ((el = q('[data-dash-jump]'))) {
      const dest = el.getAttribute('data-dash-jump'), st = el.getAttribute('data-status-jump');
      if (dest === 'calibration') { setRoute('calibration'); return; }
      jumpToAssets({ status: st, category: State.dash.category, location: State.dash.location });
      return;
    }
    if ((el = q('[data-quick]'))) { runQuick(el.getAttribute('data-quick')); return; }
    if ((el = q('[data-close-modal]'))) { closeModal(el.getAttribute('data-close-modal')); return; }
    if (t.classList && t.classList.contains('modal-backdrop') && t.id !== 'confirmModal') { closeModal(t.id); return; }
    if ((el = q('[data-gs]'))) { $('globalSearchInput').value = ''; closeDropdowns(); openDetail(el.getAttribute('data-gs')); return; }
    if ((el = q('[data-notif]'))) { closeDropdowns(); goAttention((State._notifItems || [])[+el.getAttribute('data-notif')]); return; }
    if ((el = q('[data-att]'))) { goAttention((State._dashAtt || [])[+el.getAttribute('data-att')]); return; }
    if ((el = q('[data-loc]'))) { State.filters.location = el.getAttribute('data-loc'); State.page = 1; syncFilterInputs(); renderAssetsPage(); return; }
    if ((el = q('[data-sf-use]'))) { const s = (State._saved || [])[+el.getAttribute('data-sf-use')]; if (s) { State.filters = Object.assign({ code: '', name: '', category: '', condition: '', location: '', status: '', calibration: '' }, s.filters); State.page = 1; syncFilterInputs(); renderAssetsPage(); } return; }
    if ((el = q('[data-sf-del]'))) { const l = State._saved || []; l.splice(+el.getAttribute('data-sf-del'), 1); store.set('aams_saved_filters', JSON.stringify(l)); renderSavedFilters(); return; }
    if ((el = q('[data-page]'))) { State.page = +el.getAttribute('data-page'); renderAssetsPage(); return; }
    if ((el = q('[data-act]'))) {
      const id = el.getAttribute('data-id'), act = el.getAttribute('data-act'), a = findAsset(id);
      if (act === 'detail') openDetail(id);
      else if (act === 'qr') openDetail(id, { focusQr: true });
      else if (act === 'edit' && a) openAssetForm(a);
      else if (act === 'delete') deleteAsset(id);
      return;
    }
    if ((el = q('[data-dtab]'))) { State.detailTab = el.getAttribute('data-dtab'); renderDetail(); return; }
    if ((el = q('[data-dact]'))) {
      const a = findAsset(State.detailId); if (!a) return;
      const d = el.getAttribute('data-dact');
      if (d === 'report') openAssetReportModal(a); else if (d === 'maint') openMaintModal(a.assetCode); else openOpsModal(d, a.assetCode);
      return;
    }
    if ((el = q('[data-maint-tab]'))) {
      const mt = el.getAttribute('data-maint-tab');
      State.maintTab = mt;
      $('maintFilterType').value = mt === 'all' ? '' : mt;
      renderMaintenance();
      return;
    }
    if ((el = q('[data-ops-tab]'))) { State.opsTab = el.getAttribute('data-ops-tab'); renderOps(); return; }
    if ((el = q('[data-return-loan]'))) { returnLoan(el.getAttribute('data-return-loan')); return; }
    if ((el = q('[data-rep-tab]'))) { State.repTab = el.getAttribute('data-rep-tab'); renderAssetReportsPage(); return; }
    if ((el = q('[data-verify-report]'))) { verifyAssetReport(el.getAttribute('data-verify-report')); return; }
    if ((el = q('[data-reject-report]'))) { rejectAssetReport(el.getAttribute('data-reject-report')); return; }
    if ((el = q('[data-resolve-report]'))) { resolveAssetReport(el.getAttribute('data-resolve-report')); return; }
    if ((el = q('[data-public-report]'))) { openPublicReportModal(el.getAttribute('data-public-report')); return; }
    if ((el = q('[data-edit-user]'))) { openEditUserModal(el.getAttribute('data-edit-user')); return; }
    if ((el = q('[data-jump-field]'))) { const f = {}; f[el.getAttribute('data-jump-field')] = el.getAttribute('data-jump-value'); jumpToAssets(f); return; }
    if (t.id === 'qrDownloadBtn') { downloadQr(); return; }
    if (t.id === 'qrPrintBtn') { printQr(); return; }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-mstatus')) changeMaintStatus(t.getAttribute('data-mstatus'), t.value);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeDropdowns(); closeMobileMenu();
    const open = $$('.modal-backdrop').filter((m) => !m.classList.contains('hidden'));
    if (!open.length) return;
    const top = open[open.length - 1];
    if (top.id === 'confirmModal' && State._confirmCancel) State._confirmCancel(); else closeModal(top.id);
  });
}

async function boot() {
  bindEvents();
  if (store.get('aams_sb_collapsed') === '1') $('appShell').classList.add('collapsed');
  const scannedAsset = getInitialScannedAssetParam();
  const token = store.get('aams_token', true);

  if (token) {
    State.token = token;
    $('loginView').classList.add('hidden');
    try {
      await refreshData();
      showApp();
      if (scannedAsset) {
        clearAssetQueryParam();
        const found = findAsset(scannedAsset);
        if (found) { openDetail(found.id); openAssetReportModal(found); return; }
      }
      setRoute('dashboard');
      return;
    } catch (e) {
      State.token = null;
      store.del('aams_token');
    }
  }

  if (scannedAsset) {
    showPublicAssetView(scannedAsset);
  } else {
    showLogin('');
  }
}

