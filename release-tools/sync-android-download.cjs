const {createHash,randomUUID} = require('node:crypto');
const ALIAS='android-latest';
const REPO='moyvpn2-create/moyvpn-releases';
function version(release) {
 const match=/^android-v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(release.tag_name||'');
 return match ? match.slice(1).map(Number) : null;
}
function selectRelease(releases) {
 const candidates=releases.filter(r=>!r.draft&&version(r)&&['.apk','-source.zip'].every(ext=>
  r.assets?.some(a=>a.name===`MoyVPN-Android-${version(r).join('.')}${ext}`&&a.state==='uploaded'&&/^sha256:[a-f0-9]{64}$/.test(a.digest)&&a.size>0&&a.size<=350*1024*1024)));
 candidates.sort((a,b)=>{const x=version(a),y=version(b);return y[0]-x[0]||y[1]-x[1]||y[2]-x[2];});
 if(!candidates.length)throw new Error('No complete Android release');
 return candidates[0];
}
function verifyAsset(data,asset) {
 const digest='sha256:'+createHash('sha256').update(data).digest('hex');
 if(data.length!==asset.size||digest!==asset.digest)throw new Error('Asset size or SHA256 mismatch');
 return digest;
}
async function replaceAsset(github,scope,old,file) {
 if(old?.digest===file.digest&&old?.size===file.data.length)return;
 const api=github.rest.repos;
 const assetScope={owner:scope.owner,repo:scope.repo};
 const staged=(await api.uploadReleaseAsset({...scope,name:file.name+'.pending-'+randomUUID(),headers:{'content-type':file.type,'content-length':file.data.length},data:file.data})).data;
 if(staged.digest!==file.digest||staged.size!==file.data.length)throw new Error('Uploaded alias verification failed');
 if(old)await api.updateReleaseAsset({...assetScope,asset_id:old.id,name:file.name+'.previous-'+old.id});
 try{await api.updateReleaseAsset({...assetScope,asset_id:staged.id,name:file.name});}
 catch(error){if(old)await api.updateReleaseAsset({...assetScope,asset_id:old.id,name:file.name});throw error;}
 if(old){try{await api.deleteReleaseAsset({...assetScope,asset_id:old.id});}catch{/* Retain recoverable previous binary if cleanup fails. */}}
}
async function sync({github,context,core}) {
 const {owner,repo}=context.repo;
 if(`${owner}/${repo}`!==REPO)throw new Error('Unexpected release repository');
 const releases=await github.paginate(github.rest.repos.listReleases,{owner,repo,per_page:100});
 const source=selectRelease(releases),v=version(source).join('.');
 // Validate all replacement files before changing the public alias.
 const files=[];
 for(const ext of ['.apk','-source.zip']) {
  const asset=source.assets.find(a=>a.name===`MoyVPN-Android-${v}${ext}`);
  const expected=`https://github.com/${REPO}/releases/download/${source.tag_name}/${asset.name}`;
  if(asset.browser_download_url!==expected)throw new Error('Unexpected public asset URL');
  const response=await fetch(expected,{signal:AbortSignal.timeout(180000)});
  if(!response.ok)throw new Error('Public asset download failed');
  const data=Buffer.from(await response.arrayBuffer());verifyAsset(data,asset);
  files.push({name:`MoyVPN-Android${ext}`,data,digest:asset.digest,type:ext==='.apk'?'application/vnd.android.package-archive':'application/zip'});
 }
 const checksum=Buffer.from(files[0].digest.slice(7)+'  MoyVPN-Android.apk\n');
 files.push({name:'MoyVPN-Android.sha256',data:checksum,digest:'sha256:'+createHash('sha256').update(checksum).digest('hex'),type:'text/plain'});
 let alias=releases.find(r=>r.tag_name===ALIAS);
 const body=`Постоянная ссылка на последний MoyVPN для Android:\n\nhttps://github.com/${REPO}/releases/download/${ALIAS}/MoyVPN-Android.apk\n\nТекущая версия: ${v}. Оригинальный выпуск: ${source.html_url}\n\nУстанавливайте поверх приложения: подписка и настройки сохраняются. Автоматически обновляется после публикации android-vX.Y.Z.\n\nИсходники и SHA256 приложены. Личных подписок в установщике нет.`;
 if(!alias)alias=(await github.rest.repos.createRelease({owner,repo,tag_name:ALIAS,target_commitish:'main',name:'MoyVPN Android — скачать последнюю версию',body,draft:true,prerelease:true,make_latest:'false'})).data;
 const existing=await github.paginate(github.rest.repos.listReleaseAssets,{owner,repo,release_id:alias.id,per_page:100});
 for(const file of files) {
  const old=existing.find(a=>a.name===file.name);
  await replaceAsset(github,{owner,repo,release_id:alias.id},old,file);
 }
 await github.rest.repos.updateRelease({owner,repo,release_id:alias.id,name:'MoyVPN Android — скачать последнюю версию',body,draft:false,prerelease:true,make_latest:'false'});
 const finalAssets=await github.paginate(github.rest.repos.listReleaseAssets,{owner,repo,release_id:alias.id,per_page:100});
 for(const leftover of finalAssets.filter(a=>files.some(f=>a.name.startsWith(f.name+'.pending-')||a.name.startsWith(f.name+'.previous-')))) {
  try{await github.rest.repos.deleteReleaseAsset({owner,repo,asset_id:leftover.id});}catch{core.warning('A temporary release asset could not be removed');}
 }
 core.info(`Android permanent download now serves ${v}; Windows latest unchanged.`);
 await core.summary.addHeading('Android download').addLink('Скачать MoyVPN для Android',`https://github.com/${REPO}/releases/download/${ALIAS}/MoyVPN-Android.apk`).addRaw(`\n\nVersion ${v}\n`).write();
}
module.exports={sync,selectRelease,verifyAsset,replaceAsset};
