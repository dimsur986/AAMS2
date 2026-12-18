const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path');
const ctx=vm.createContext({console,crypto});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../Code.gs'),'utf8'),ctx);
vm.runInContext(`
let db, actor;
function reset(){db={Assets:[{id:'a',assetCode:'A',assetName:'Test',location:'OK 1',condition:'Baik',status:'Berfungsi',nextCalibration:'2099-01-01'}],Users:[{id:'n',role:'NIC',active:'Aktif'}],RolePermissions:[],RoleDelegations:[],AssetReports:[],Maintenance:[],Loans:[],Mutations:[],ApprovalLogs:[],StockOpnames:[],StockOpnameDetails:[],Documents:[],Notifications:[]};actor={id:'n',role:'NIC',name:'NIC'};}
sheetToObjects=s=>JSON.parse(JSON.stringify(db[s]||[]));
appendObject=(s,o)=>(db[s]??=[]).push(o);
updateRowById=(s,id,o)=>{const i=(db[s]||[]).findIndex(x=>x.id===id);if(i<0)return false;db[s][i]=o;return true;};
verifySession=()=>actor;appendAudit=()=>{};nowIso=()=>new Date().toISOString();todayIso=()=>new Date().toISOString().slice(0,10);generateId=p=>p+crypto.randomUUID();
globalThis.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){}})};
function test(name,fn){reset();let ok=fn();if(!ok)throw new Error('FAIL '+name);console.log('PASS '+name);}
function call(a,d){try{return handleApiAction(a,d,'token');}catch(e){return {ok:false,error:e.message};}}
test('Perawat tidak dapat edit master aset',()=>{actor.role='PERAWAT';return !call('saveAsset',{id:'a'}).ok;});
test('Admin-only permission tidak dapat digunakan NIC',()=>!call('savePermission',{role:'NIC',action:'saveUser',allowed:true}).ok);
test('Delegasi terbatas lokasi dan kedaluwarsa',()=>{db.RoleDelegations.push({delegateId:'n',status:'Aktif',location:'OK 1',startAt:'2000-01-01',endAt:'2099-01-01'});let yes=permitted(actor,'saveAsset',{id:'a',location:'OK 1'});let no=!permitted(actor,'saveAsset',{id:'a',location:'OK 2'});db.RoleDelegations[0].endAt='2001-01-01';return yes&&no&&!permitted(actor,'saveAsset',{id:'a',location:'OK 1'});});
test('Peminjaman ganda ditolak dan pengembalian perlu verifikasi',()=>{const a=call('saveLoan',{assetCode:'A',toLocation:'OK 2',borrower:'Test'});const b=call('saveLoan',{assetCode:'A',toLocation:'OK 3',borrower:'Test'});const c=call('returnLoan',{id:a.loan.id});return a.ok&&!b.ok&&c.ok&&db.Assets[0].status==='Perlu Verifikasi';});
test('Aset rusak tidak boleh dipinjam',()=>{db.Assets[0].status='Rusak Berat';return !call('saveLoan',{assetCode:'A',toLocation:'OK 2',borrower:'Test'}).ok;});
test('Laporan baru tidak bisa langsung ditutup',()=>{db.AssetReports.push({id:'r',status:'Baru',assetId:'a'});return !call('resolveAssetReport',{id:'r'}).ok;});
test('Stock opname tidak bisa difinalisasi sebelum lengkap',()=>{actor.role='PJR';const a=call('startStock',{location:'OK 1'});const id=db.StockOpnames[0].id;const b=call('closeStock',{id});const c=call('checkStock',{id:db.StockOpnameDetails[0].id,result:'Sesuai'});const d=call('closeStock',{id});return a.ok&&!b.ok&&c.ok&&d.ok;});
test('Pengajuan perawat dan persetujuan NIC',()=>{actor.role='PERAWAT';const a=call('requestTransaction',{kind:'saveLoan',assetCode:'A',toLocation:'OK 2'});const id=db.ApprovalLogs[0].id;actor.role='NIC';const b=call('approveTransaction',{id});const c=call('approveTransaction',{id});return a.ok&&b.ok&&!c.ok&&db.Loans.length===1;});
test('Aset dengan laporan terbuka tidak siap',()=>{db.AssetReports.push({assetId:'a',status:'Baru'});return !readiness(db.Assets[0]);});
globalThis.CacheService={getScriptCache:()=>({get:()=>null,put(){}})};
digest=x=>x;
function payload(){return {assetId:'a',reporterName:'Guest',reporterUnit:'OK',reporterRole:'Perawat',categoryIssue:'Gangguan Fungsi',observedCondition:'Tidak berfungsi',description:'Test'};}
test('Guest tanpa kontak atau prioritas',()=>{const r=handleApiAction('submitIncidentV31',payload(),'');const row=db.AssetReports[0];return r.ok&&row.source==='Publik-QR'&&!row.priority&&!row.urgency&&!row.reporterContact;});
test('Login memakai identitas server',()=>{actor.unit='OK';const r=call('submitIncidentV31',payload());return r.ok&&db.AssetReports[0].reporterName==='NIC'&&db.AssetReports[0].reporterId==='n';});
test('Sesi kedaluwarsa tidak menyimpan sebelum konfirmasi guest',()=>{actor=null;const r=call('submitIncidentV31',payload());return r.code==='INCIDENT_SESSION_EXPIRED'&&db.AssetReports.length===0&&handleApiAction('submitIncidentV31',payload(),'').ok;});
test('Guest tidak dapat mengambil media privat',()=>{actor=null;return !handleApiAction('incidentMediaV31',{reportId:'r'},'').ok;});
test('Guest wajib identitas',()=>{const d=payload();d.reporterRole='';try{handleApiAction('submitIncidentV31',d,'');return false;}catch(e){return db.AssetReports.length===0;}});
test('Media format tidak valid ditolak',()=>{const d=payload();d.media=[{mime:'text/html',base64:'AAAA'}];try{handleApiAction('submitIncidentV31',d,'');return false;}catch(e){return db.AssetReports.length===0;}});
`,ctx);
