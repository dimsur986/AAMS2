/* AAMS V3 operational extensions. All decisions also enforced server-side. */
'use strict';
function can(action){return !!(State.user&&(State.user.role==='SUPER_ADMIN'||(State.data.permissions||[]).includes(action)));}
function isReady(a){return a.status==='Berfungsi'&&!['Rusak','Rusak Berat'].includes(a.condition)&&!!a.nextCalibration&&daysFromToday(a.nextCalibration)>=0&&!(State.data.reports||[]).some(r=>r.assetId===a.id&&['Baru','Diproses'].includes(r.status))&&!(State.data.maintenance||[]).some(m=>m.assetCode===a.assetCode&&['In Progress','Pending'].includes(m.status));}
const V3_PAGES={stock:'Stock Opname',documents:'Dokumen & Sertifikat',approvals:'Pengajuan & Delegasi',permissions:'Administration Center',notifications:'Notifikasi',account:'Keamanan Akun'};
const V3_ACTION_LABELS={saveAsset:'Tambah/edit aset',deleteAsset:'Arsip aset',saveMaintenance:'Catat tindak lanjut',updateMaintenanceStatus:'Pembaruan tindak lanjut',submitAssetReport:'Pelaporan kendala',verifyAssetReport:'Verifikasi laporan',rejectAssetReport:'Tolak laporan',resolveAssetReport:'Tutup laporan',saveMutation:'Mutasi',saveLoan:'Peminjaman',returnLoan:'Pengembalian',startStock:'Buka stock opname',checkStock:'Pemeriksaan inventaris',closeStock:'Finalisasi stock opname',uploadDocument:'Unggah dokumen',verifyDocument:'Verifikasi dokumen',markNotification:'Tandai notifikasi',requestTransaction:'Pengajuan',approveTransaction:'Persetujuan'};
const oldSetRoute=setRoute, oldRenderCurrent=renderCurrent, oldRbac=applyRbacUI;
let stockFilter='';
function v3Options(list,val,label){return list.map(x=>'<option value="'+esc(val(x))+'">'+esc(label(x))+'</option>').join('');}
function v3Table(headers,rows){return miniTable(headers,rows);}
function v3Btn(label,act,id,extra=''){return '<button type="button" class="btn btn-outline btn-xs" data-v3="'+esc(act)+'" data-id="'+esc(id)+'" '+extra+'>'+esc(label)+'</button>';}
function v3Field(label,id,type='text',extra=''){return '<label class="form-group">'+esc(label)+'<input class="form-control" id="'+id+'" type="'+type+'" '+extra+'></label>';}
function v3Select(label,id,options){return '<label class="form-group">'+esc(label)+'<select class="form-control" id="'+id+'">'+options+'</select></label>';}
function v3Form(id,body,button){return '<form class="v3-form" id="'+id+'">'+body+'<button class="btn btn-primary" type="submit">'+esc(button)+'</button></form>';}
function v3Card(title,body){return '<div class="card v3-card"><h3 class="card-title">'+esc(title)+'</h3>'+body+'</div>';}
function v3Init(){
 const nav=$('sidebarNav'),group=document.createElement('div');group.className='nav-group';group.innerHTML='<div class="nav-group-label">OPERASIONAL V3</div>'+Object.keys(V3_PAGES).map(k=>'<button type="button" class="nav-item" data-route="'+k+'" data-tooltip="'+esc(V3_PAGES[k])+'"><span class="nav-icon">•</span><span class="nav-label">'+esc(V3_PAGES[k])+'</span></button>').join('');nav.appendChild(group);
 const page=document.createElement('section');page.id='view-v3';page.className='page-view';$('mainContent').appendChild(page);
 page.addEventListener('submit',v3Submit);page.addEventListener('click',v3Click);
 page.addEventListener('input',ev=>{if(ev.target.id==='stockSearch'){stockFilter=ev.target.value;for(const tr of page.querySelectorAll('[data-stock-code]'))tr.hidden=!tr.dataset.stockCode.toLowerCase().includes(stockFilter.toLowerCase());}});
}
setRoute=function(route){
 if(!V3_PAGES[route])return oldSetRoute(route);
 if(route==='permissions'&&!isAdmin()){toast('Khusus Super Administrator.','warning');return oldSetRoute('dashboard');}
 State.route=route;$$('.page-view').forEach(v=>v.classList.toggle('active',v.id==='view-v3'));$$('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.route===route));$('topbarTitle').textContent=V3_PAGES[route];$('topbarBreadcrumb').textContent='AAMS RSUA > '+V3_PAGES[route];closeMobileMenu();closeDropdowns();renderV3();window.scrollTo(0,0);
};
renderCurrent=function(){if(V3_PAGES[State.route])renderV3();else oldRenderCurrent();};
applyRbacUI=function(){oldRbac();$$('[data-route="permissions"]').forEach(el=>el.classList.toggle('hidden',!isAdmin()));$$('[data-route="audit"]').forEach(el=>el.classList.toggle('hidden',State.user.role==='PERAWAT'));};
function renderV3(){
 const page=$('view-v3');if(!page)return;
 const d=State.data, loc=v3Options(getLocations(),x=>x,x=>x), assets=v3Options(d.assets.filter(x=>x.status!=='Diarsipkan'),x=>x.id,x=>x.assetCode+' — '+x.assetName);
 let html='<div class="page-header"><h1 class="page-title">'+esc(V3_PAGES[State.route])+'</h1></div>';
 if(State.route==='stock'){
  if(can('startStock'))html+=v3Card('Buka sesi stock opname',v3Form('startStock',v3Select('Ruangan','stockLocation',loc),'Buka sesi'));
  const sessions=d.stockOpnames||[],details=d.stockDetails||[];
  html+=v3Card('Sesi pemeriksaan',v3Table(['Ruangan','Status','Progres','Aksi'],sessions.slice().reverse().map(s=>{const rows=details.filter(x=>x.sessionId===s.id);return [esc(s.location),badgeFor(s.status),rows.filter(x=>x.result!=='Belum diperiksa').length+'/'+rows.length,s.status==='Aktif'&&can('closeStock')?v3Btn('Finalisasi','closeStock',s.id):'-'];})));
  html+=v3Card('Aset dalam sesi aktif',v3Field('Cari kode aset (QR)','stockSearch','search','placeholder="Tempel kode / ID aset"')+'<div class="table-responsive"><table class="data-table"><thead><tr><th>Aset</th><th>Lokasi</th><th>Hasil</th><th>Aksi</th></tr></thead><tbody>'+details.filter(x=>sessions.some(s=>s.id===x.sessionId&&s.status==='Aktif')).map(x=>'<tr data-stock-code="'+esc(x.assetCode+' '+x.assetId)+'"><td>'+esc(x.assetCode)+'</td><td>'+esc(x.expectedLocation)+'</td><td>'+esc(x.result)+'</td><td>'+v3Btn('Periksa','checkStock',x.id)+'</td></tr>').join('')+'</tbody></table></div>');
 }else if(State.route==='documents'){
  if(can('uploadDocument'))html+=v3Card('Unggah dokumen aset',v3Form('uploadDocument',v3Select('Aset','docAsset',assets)+v3Select('Jenis','docType',['Sertifikat kalibrasi','Berita acara','Manual','Dokumen lainnya'].map(x=>'<option>'+esc(x)+'</option>').join(''))+v3Field('PDF / JPG / PNG maksimal 5 MB','docFile','file','accept="application/pdf,image/jpeg,image/png" required'),'Unggah ke Drive'));
  html+=v3Card('Dokumen tercatat',v3Table(['Aset','Dokumen','Status','Aksi'],(d.documents||[]).map(x=>[esc((findAsset(x.assetId)||{}).assetCode||x.assetId),esc(x.type)+' — <a target="_blank" rel="noopener noreferrer" href="https://drive.google.com/open?id='+encodeURIComponent(x.fileId)+'">'+esc(x.name)+'</a>',esc(x.status),can('verifyDocument')&&x.status!=='Terverifikasi'?v3Btn('Verifikasi','verifyDocument',x.id):'-'])));
 }else if(State.route==='approvals'){
  if(can('delegateRole'))html+=v3Card('Penugasan NIC pengganti PJR',v3Form('delegateRole',v3Select('NIC','delUser',v3Options((d.users||[]).filter(u=>u.role==='NIC'),u=>u.id,u=>u.name))+v3Select('Ruangan','delLocation',loc)+v3Field('Berakhir','delEnd','datetime-local','required')+v3Field('Alasan penugasan','delReason','text','required'),'Aktifkan delegasi'));
  html+=v3Card('Delegasi ruangan',v3Table(['NIC','Lokasi','Berakhir','Status','Aksi'],(d.delegations||[]).map(x=>[esc((d.users||[]).find(u=>u.id===x.delegateId)?.name||x.delegateId),esc(x.location),esc(x.endAt),esc(x.status==='Aktif'&&Date.parse(x.endAt)<=Date.now()?'Berakhir':x.status),can('endDelegation')&&x.status==='Aktif'?v3Btn('Cabut','endDelegation',x.id):'-'])));
  const logs=d.approvalLogs||[],reqs=logs.filter(x=>String(x.action).startsWith('REQUEST_'));
  html+=v3Card('Pengajuan peminjaman / mutasi',v3Table(['Pengaju','Aset','Jenis','Status','Aksi'],reqs.map(x=>{const out=logs.find(l=>l.target===x.id&&['APPROVED','REJECTED'].includes(l.action));return [esc(x.actor),esc(x.target),esc(x.action==='REQUEST_saveLoan'?'Peminjaman':'Mutasi'),esc(out?out.action:'Menunggu'),!out&&can('approveTransaction')?v3Btn('Setujui','approveTransaction',x.id)+v3Btn('Tolak','rejectTransaction',x.id):'-'];})));
 }else if(State.route==='permissions'){
  if(!isAdmin())return;
  html+=v3Card('Hak akses dinamis',v3Form('savePermission',v3Select('Role','permRole',['PJR','NIC','PERAWAT'].map(x=>'<option>'+x+'</option>').join(''))+v3Select('Hak akses','permAction',Object.keys(V3_ACTION_LABELS).map(k=>'<option value="'+k+'">'+esc(V3_ACTION_LABELS[k])+'</option>').join(''))+v3Select('Keputusan','permValue','<option value="true">Izinkan</option><option value="false">Tolak</option>'),'Simpan izin'));
  html+=v3Card('Override izin tersimpan',v3Table(['Role','Aksi','Izin'],(d.rolePermissions||[]).map(x=>[esc(x.role),esc(V3_ACTION_LABELS[x.action]||x.action),esc(x.allowed)])));
  html+=v3Card('Administrasi sistem',v3Btn('Manajemen pengguna','navigate','users')+' '+v3Btn('Pengaturan','navigate','settings')+' '+v3Btn('Backup Drive','backupDatabase',''));
 }else if(State.route==='notifications'){
  const read=new Set((d.notifications||[]).map(x=>x.key));html+=v3Card('Perhatian operasional',getAttention().map(x=>{const key=x.kind+':'+x.code;return '<div class="v3-item"><div><strong>'+esc(x.title)+'</strong><p>'+esc(x.sub)+'</p></div>'+(read.has(key)?'<span class="badge">Dibaca</span>':v3Btn('Tandai dibaca','markNotification',key))+'</div>';}).join('')||'<p>Tidak ada peringatan.</p>');
 }else if(State.route==='account'){
  html+=v3Card('Ganti password',v3Form('changePassword',v3Field('Password lama','oldPassword','password','required autocomplete="current-password"')+v3Field('Password baru','newPassword','password','required minlength="14" autocomplete="new-password"'),'Ganti password'));
 }
 page.innerHTML=html;
}
async function v3Do(action,data){const r=await api(action,data);toast('Perubahan tersimpan.','success');if(action==='changePassword'){forceLogout('Silakan masuk dengan password baru.');return;}if(r.fileId&&action==='backupDatabase')toast('Backup dibuat di folder Drive terkonfigurasi.','success');await refreshData(true);}
async function v3Submit(e){e.preventDefault();const form=e.target, btn=form.querySelector('button[type=submit]');if(!btn)return;btn.disabled=true;const val=id=>$(id).value;
 try{let a=form.id,d={};
 if(a==='startStock')d={location:val('stockLocation')};
 if(a==='delegateRole')d={delegateId:val('delUser'),location:val('delLocation'),endAt:new Date(val('delEnd')).toISOString(),reason:val('delReason')};
 if(a==='savePermission')d={role:val('permRole'),action:val('permAction'),allowed:val('permValue')==='true'};
 if(a==='changePassword')d={oldPassword:val('oldPassword'),password:val('newPassword')};
 if(a==='uploadDocument'){const f=$('docFile').files[0];if(!f||f.size>5*1024*1024)throw new Error('Maksimal 5 MB.');const base64=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(f);});d={assetId:val('docAsset'),type:val('docType'),name:f.name,mime:f.type,base64};}
 await v3Do(a,d);
 }catch(err){toast(err.message,'error');}finally{btn.disabled=false;}
}
async function v3Click(e){const b=e.target.closest('[data-v3]');if(!b)return;let a=b.dataset.v3,id=b.dataset.id,d={id};if(a==='navigate')return setRoute(id);
 if(a==='checkStock'){const choice=prompt('Hasil pemeriksaan: 1 Sesuai, 2 Tidak ditemukan, 3 Lokasi berbeda, 4 Rusak');if(!choice)return;d.result=({'1':'Sesuai','2':'Tidak ditemukan','3':'Lokasi berbeda','4':'Rusak'})[choice];if(!d.result)return toast('Pilihan tidak valid.','error');d.actualLocation=prompt('Lokasi aktual (jika relevan)')||'';d.notes=prompt('Catatan')||'';}
 if(a==='markNotification')d={key:id};
 if(a==='rejectTransaction'){a='approveTransaction';d.reject=true;d.reason=prompt('Alasan penolakan')||'';}
 if(['closeStock','approveTransaction','endDelegation','verifyDocument','backupDatabase'].includes(a)&&!confirm('Lanjutkan tindakan ini?'))return;
 b.disabled=true;try{await v3Do(a,d);}catch(err){toast(err.message,'error');}finally{b.disabled=false;}
}
function bootV3(){v3Init();boot();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootV3);else bootV3();
