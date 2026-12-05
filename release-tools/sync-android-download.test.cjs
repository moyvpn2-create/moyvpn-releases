const assert = require('node:assert/strict');
const {selectRelease, verifyAsset, replaceAsset} = require('./sync-android-download.cjs');
const {createHash} = require('node:crypto');
function release(v, extra={}) {
 const body=Buffer.from('test'); const digest='sha256:'+createHash('sha256').update(body).digest('hex');
 return {tag_name:'android-v'+v,draft:false,assets:['.apk','-source.zip'].map(ext=>({name:'MoyVPN-Android-'+v+ext,digest,size:body.length,state:'uploaded'})),...extra};
}
assert.equal(selectRelease([release('0.1.9'),release('0.1.10'),release('0.1.11',{draft:true}),{tag_name:'v99.0.0'},{tag_name:'android-latest'}]).tag_name,'android-v0.1.10');
assert.equal(selectRelease([release('0.1.4'),release('0.2.0',{assets:[]})]).tag_name,'android-v0.1.4');
assert.throws(()=>selectRelease([release('0.1.4',{assets:[]})]));
const data=Buffer.from('test'),a=release('0.1.4').assets[0];verifyAsset(data,a);
assert.throws(()=>verifyAsset(Buffer.from('evil'),a));
assert.throws(()=>verifyAsset(data,{...a,size:1}));
assert.throws(()=>verifyAsset(data,{...a,digest:null}));
console.log('PASS numeric Android version selection, draft/Windows/incomplete exclusion and asset hash/size checks');
(async()=>{
 const old={id:1,name:'MoyVPN-Android.apk',digest:'old',size:4};let renamed=false,deleted=false;
 const file={name:old.name,data,digest:a.digest,type:'application/octet-stream'};
 const github={rest:{repos:{uploadReleaseAsset:async()=>{throw new Error('upload failed')},updateReleaseAsset:async()=>{renamed=true},deleteReleaseAsset:async()=>{deleted=true}}}};
 const scope={owner:'test',repo:'test',release_id:11};
 await assert.rejects(replaceAsset(github,scope,old,file),/upload failed/);
 assert.equal(renamed,false);assert.equal(deleted,false);
 let names=[];
 github.rest.repos.uploadReleaseAsset=async()=>({data:{id:2,digest:file.digest,size:4}});
 github.rest.repos.updateReleaseAsset=async args=>{assert.equal(args.release_id,undefined,'Asset update API refuses release_id');names.push(args.name);if(args.asset_id===2)throw new Error('rename failed')};
 await assert.rejects(replaceAsset(github,scope,old,file),/rename failed/);
 assert.equal(names.at(-1),old.name);assert.equal(deleted,false);
 console.log('PASS failed upload preserves canonical APK and failed swap restores previous name');
})().catch(error=>{console.error(error);process.exitCode=1});
