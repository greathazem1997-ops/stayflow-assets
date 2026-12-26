(function(){
'use strict';
var root=document.getElementById('hgr-app'); if(!root||root.dataset.init==='1')return; root.dataset.init='1';
var PROJECT='https://lgqqdtbctaabhvokztmh.supabase.co';
var FN=PROJECT+'/functions/v1/guest-registration';
var token=new URLSearchParams(location.search).get('token')||'';
var context=null,companions=[],reviewing=false;
var $=function(id){return document.getElementById(id)};
function show(id){['hgr-loading','hgr-invalid','hgr-complete','hgr-content'].forEach(function(x){$(x).hidden=x!==id})}
function req(action,payload){return fetch(FN,{method:'POST',headers:{'Content-Type':'application/json','apikey':'sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh'},body:JSON.stringify(Object.assign({action:action,token:token},payload||{}))}).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Request failed');return d})})}
function esc(v){return String(v||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function addCompanion(){var id='c'+Date.now()+Math.random().toString(16).slice(2);companions.push(id);renderCompanions()}
function renderCompanions(){
 var saved={};
 companions.forEach(function(id){
  var existing=root.querySelector('[data-companion="'+id+'"]');
  if(!existing)return;
  var values={};
  existing.querySelectorAll('[data-k]').forEach(function(input){
   var key=input.getAttribute('data-k');
   values[key]=key==='file'?(input.files&&input.files[0]||null):input.value;
  });
  saved[id]=values;
 });
 $('hgr-companions').innerHTML=companions.map(function(id,i){return '<div class="hgr-companion" data-companion="'+id+'"><div class="hgr-companion-head"><b>Guest '+(i+2)+'</b><button type="button" class="hgr-remove" data-remove="'+id+'">Remove</button></div><div class="hgr-grid"><label>Guest Type <em>*</em><select data-k="type"><option value="adult">Adult</option><option value="child">Child</option></select></label><label>Full Name <em>*</em><input data-k="name" maxlength="150" placeholder="Full name"></label><label>Nationality<input data-k="nationality" maxlength="80" placeholder="Nationality"></label><label>Date of Birth<input data-k="dob" type="date"></label><label class="hgr-adult-only">Document Type<select data-k="docType"><option value="">Select document type</option><option>Passport</option><option>National ID</option><option>Residence Permit</option><option>Other</option></select></label><label class="hgr-adult-only">Document Number<input data-k="docNumber" maxlength="80" placeholder="Document number"></label><label class="hgr-upload hgr-adult-only">Upload Identity Document<input data-k="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"><small>Required for adults · Maximum 10 MB</small></label></div></div>'}).join('');
 companions.forEach(function(id){
  var values=saved[id],card=root.querySelector('[data-companion="'+id+'"]');
  if(!values||!card)return;
  var type=card.querySelector('[data-k="type"]');
  if(type&&values.type){type.value=values.type;type.dispatchEvent(new Event('change',{bubbles:true}));}
  Object.keys(values).forEach(function(key){
   if(key==='type')return;
   var input=card.querySelector('[data-k="'+key+'"]');
   if(!input)return;
   if(key==='file'){
    if(values.file){try{var transfer=new DataTransfer();transfer.items.add(values.file);input.files=transfer.files;}catch(e){}}
   }else{input.value=values[key]||'';}
  });
 });
}
function fileOk(f){return f&&['image/jpeg','image/png','image/webp','application/pdf'].indexOf(f.type)>=0&&f.size>0&&f.size<=10485760}
function collect(){var main={full_name:$('hgr-name').value.trim(),nationality:$('hgr-nationality').value.trim(),date_of_birth:$('hgr-dob').value,phone:$('hgr-phone').value.trim(),email:$('hgr-email').value.trim(),document_type:$('hgr-doc-type').value,document_number:$('hgr-doc-number').value.trim(),document_file:$('hgr-doc-file').files[0]||null};var list=companions.map(function(id){var el=root.querySelector('[data-companion="'+id+'"]');function v(k){var n=el.querySelector('[data-k="'+k+'"]');return n?(k==='file'?n.files[0]||null:n.value.trim()):''}return {member_type:v('type'),full_name:v('name'),nationality:v('nationality'),date_of_birth:v('dob'),document_type:v('docType'),document_number:v('docNumber'),document_file:v('file')}});return {main:main,companions:list}}
function validate(d){var m=d.main;if(!m.full_name||!m.nationality||!m.date_of_birth||!m.phone||!m.email||!m.document_type||!m.document_number||!m.document_file)return 'Complete all required primary guest fields and upload an identity document.';if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email))return 'Enter a valid email address.';if(!fileOk(m.document_file))return 'Primary guest document must be JPG, PNG, WEBP or PDF up to 10 MB.';for(var i=0;i<d.companions.length;i++){var c=d.companions[i];if(!c.full_name)return 'Enter the full name for every companion.';if(c.member_type==='adult'&&(!c.document_type||!c.document_number||!c.document_file))return 'Each adult companion must provide identity document details and upload a document.';if(c.document_file&&!fileOk(c.document_file))return 'A companion document is invalid or exceeds 10 MB.'}return ''}
function upload(file){return req('create_upload',{fileName:file.name,mimeType:file.type,fileSize:file.size}).then(function(d){return fetch(d.signedUrl,{method:'PUT',headers:{'Content-Type':file.type,'x-upsert':'false'},body:file}).then(function(r){if(!r.ok)throw new Error('Could not upload an identity document.');return {path:d.path,fileName:file.name,mimeType:file.type,fileSize:file.size}})})}
function setError(msg){$('hgr-error').textContent=msg||''}
$('hgr-add-guest').addEventListener('click',addCompanion);
$('hgr-companions').addEventListener('click',function(e){var id=e.target.getAttribute('data-remove');if(id){companions=companions.filter(function(x){return x!==id});renderCompanions()}});
$('hgr-companions').addEventListener('change',function(e){if(e.target.getAttribute('data-k')==='type'){var card=e.target.closest('.hgr-companion');var adult=e.target.value==='adult';card.querySelectorAll('.hgr-adult-only').forEach(function(n){n.hidden=!adult})}});
$('hgr-submit').addEventListener('click',function(){setError('');var data=collect(),err=validate(data);if(err){setError(err);return}if(!reviewing){var summary='<h3>Review your registration</h3><p><b>Primary guest:</b> '+esc(data.main.full_name)+' · '+esc(data.main.nationality)+'</p><p><b>Companions:</b> '+data.companions.length+'</p><p>Please confirm that all names and identity details are correct.</p>'; $('hgr-review').innerHTML=summary;$('hgr-review').hidden=false;$('hgr-submit').innerHTML='Confirm &amp; Submit <span>→</span>';$('hgr-review').scrollIntoView({behavior:'smooth',block:'center'});reviewing=true;return}
var btn=$('hgr-submit');btn.disabled=true;btn.textContent='Submitting…';
var uploads=[upload(data.main.document_file)].concat(data.companions.map(function(c){return c.member_type==='adult'?upload(c.document_file):Promise.resolve(null)}));
Promise.all(uploads).then(function(files){function docShape(d){return d?{path:d.path,file_name:d.fileName,mime_type:d.mimeType,file_size:d.fileSize}:null}var main=Object.assign({},data.main,{document_file:undefined,document:docShape(files[0])});var members=data.companions.map(function(c,i){return Object.assign({},c,{document_file:undefined,document:docShape(files[i+1])})});return req('submit',{payload:{main:main,companions:members}})}).then(function(){show('hgr-complete')}).catch(function(e){setError(e.message||'Submission failed. Please try again.');btn.disabled=false;btn.innerHTML='Confirm &amp; Submit <span>→</span>'})});
if(!token){$('hgr-invalid-message').textContent='The registration link is missing its secure token.';show('hgr-invalid');return}
req('lookup').then(function(d){if(!d.valid)throw new Error(d.message||'This registration link is unavailable.');context=d;$('hgr-property').textContent=d.property_name||'Your accommodation';$('hgr-source').textContent=d.booking_source||'';$('hgr-checkin').textContent=d.check_in||'—';$('hgr-checkout').textContent=d.check_out||'—';$('hgr-guest-count').textContent=(d.adults||0)+' adults · '+(d.children||0)+' children';if(d.primary_guest){$('hgr-name').value=d.primary_guest.full_name||'';$('hgr-phone').value=d.primary_guest.phone||'';$('hgr-email').value=d.primary_guest.email||'';$('hgr-nationality').value=d.primary_guest.nationality||''}show('hgr-content')}).catch(function(e){$('hgr-invalid-message').textContent=e.message||'Please contact your host.';show('hgr-invalid')});
})();