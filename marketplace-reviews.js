(function(){
'use strict';
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function waitClient(){return new Promise(function(resolve,reject){var n=0;function tick(){var p=window.StayFlowReady||window.StayFlowClientPromise;if(p&&typeof p.then==='function'){p.then(resolve,reject);return}if(window.supabaseClient){resolve(window.supabaseClient);return}if(++n>60){reject(new Error('Authentication service is not ready.'));return}setTimeout(tick,250)}tick()})}
async function init(){
 var guest=document.getElementById('hv-guest-dashboard'),host=document.getElementById('sf-host-dashboard');
 if(!guest&&!host)return;
 var panel=guest?guest.querySelector('[data-view-panel="reviews"]'):host.querySelector('#sfh-panel-reviews');
 if(!panel)return;
 var mount=panel.querySelector('.hvg-card,.sfh-module-placeholder');
 if(!mount)return;
 try{
  var client=await waitClient(),sessionResult=await client.auth.getSession(),user=sessionResult.data&&sessionResult.data.session&&sessionResult.data.session.user;
  if(!user)return;
  var isGuest=!!guest,bookings=[];
  if(isGuest){
   var br=await client.from('booking_core').select('id,listing_id,host_user_id,guest_user_id,check_in,check_out,booking_status,marketplace_listings(title)').eq('guest_user_id',user.id).in('booking_status',['completed','confirmed','checked_in']).lte('check_out',new Date().toISOString().slice(0,10)).order('check_out',{ascending:false}).limit(100);
   if(br.error)throw br.error;bookings=br.data||[];
  }else{
   var br=await client.from('booking_core').select('id,listing_id,host_user_id,guest_user_id,check_in,check_out,booking_status,marketplace_listings(title)').eq('host_user_id',user.id).in('booking_status',['completed','confirmed','checked_in']).lte('check_out',new Date().toISOString().slice(0,10)).order('check_out',{ascending:false}).limit(100);
   if(br.error)throw br.error;bookings=br.data||[];
  }
  var own=await client.from('marketplace_reviews').select('id,booking_id,reviewer_role,rating,comment,published_at,created_at,reviewee_user_id').eq('reviewer_user_id',user.id).limit(200);
  if(own.error)throw own.error;
  var ownByBooking={};(own.data||[]).forEach(function(r){ownByBooking[r.booking_id]=r});
  var received=await client.from('marketplace_reviews').select('id,booking_id,reviewer_role,rating,comment,published_at,created_at,reviewer_user_id,listing_id').eq('reviewee_user_id',user.id).order('published_at',{ascending:false}).limit(100);
  if(received.error)throw received.error;
  var eligible=bookings.filter(function(b){return !ownByBooking[b.id]&&b.guest_user_id&&b.host_user_id});
  function stars(n){return '★'.repeat(Number(n)||0)+'☆'.repeat(5-(Number(n)||0))}
  function render(){
   mount.classList.remove('hvg-card','hvg-empty','sfh-module-placeholder');
   mount.innerHTML='<div class="hv-review-shell"><div class="hv-review-heading"><div><h2>'+(isGuest?'Your stay reviews':'Guest reviews')+'</h2><p>Rate the other party after checkout. Your review stays hidden until both sides submit or 14 days after checkout.</p></div><span class="hv-review-count">'+(received.data||[]).length+' received</span></div>'+
    (eligible.length?'<div class="hv-review-eligible"><h3>Waiting for your review</h3>'+eligible.map(function(b){var id=b.id,title=isGuest?(b.marketplace_listings&&b.marketplace_listings.title||'Your stay'):(b.listing_title||'Your listing');return '<form class="hv-review-form" data-booking="'+esc(id)+'" data-reviewee="'+esc(isGuest?b.host_user_id:b.guest_user_id)+'" data-role="'+(isGuest?'guest':'host')+'"><div><b>'+esc(title)+'</b><small>Checkout: '+esc(b.check_out)+'</small></div><label>Rating<select name="rating" required><option value="">Choose stars</option><option value="5">★★★★★ — Excellent</option><option value="4">★★★★☆ — Very good</option><option value="3">★★★☆☆ — Good</option><option value="2">★★☆☆☆ — Fair</option><option value="1">★☆☆☆☆ — Poor</option></select></label><label>Comment (optional)<textarea name="comment" maxlength="2000" rows="3" placeholder="Share details about your experience"></textarea></label><button type="submit">Submit review</button><small class="hv-review-feedback" aria-live="polite"></small></form>'}).join('')+'</div>':'<div class="hv-review-empty">No completed stays are currently waiting for your review.</div>')+
    '<div class="hv-review-received"><h3>Published reviews</h3>'+((received.data||[]).length?(received.data||[]).filter(function(r){return r.published_at&&new Date(r.published_at)<=new Date()}).map(function(r){return '<article class="hv-review-item"><span class="hv-review-stars">'+stars(r.rating)+'</span><p>'+esc(r.comment||'No written comment.')+'</p><small>'+esc(new Date(r.published_at).toLocaleDateString())+'</small><button type="button" data-report="'+esc(r.id)+'">Report review</button></article>'}).join(''):'<div class="hv-review-empty">No published reviews yet.</div>')+'</div></div>';
  }
  render();
  mount.addEventListener('submit',async function(e){var form=e.target.closest('.hv-review-form');if(!form)return;e.preventDefault();var btn=form.querySelector('button[type=submit]'),feedback=form.querySelector('.hv-review-feedback');btn.disabled=true;feedback.textContent='Submitting…';try{var data=new FormData(form),rating=Number(data.get('rating'));if(!(rating>=1&&rating<=5))throw new Error('Choose a rating from 1 to 5.');var ins=await client.from('marketplace_reviews').insert({booking_id:form.dataset.booking,listing_id:(bookings.find(function(b){return b.id===form.dataset.booking})||{}).listing_id,reviewer_user_id:user.id,reviewee_user_id:form.dataset.reviewee,reviewer_role:form.dataset.role,rating:rating,comment:String(data.get('comment')||'').trim()||null});if(ins.error)throw ins.error;feedback.textContent='Review submitted. It will appear under the agreed visibility rules.';form.querySelectorAll('input,select,textarea,button').forEach(function(x){x.disabled=true});}catch(err){feedback.textContent=err.message||'Unable to submit review.';btn.disabled=false}});
  mount.addEventListener('click',async function(e){var btn=e.target.closest('[data-report]');if(!btn)return;var reason=window.prompt('Reason: spam, abuse, false_information, privacy, or other','other');if(!reason)return;reason=reason.trim().toLowerCase();if(['spam','abuse','false_information','privacy','other'].indexOf(reason)<0){window.alert('Invalid report reason.');return}btn.disabled=true;try{var r=await client.from('marketplace_review_reports').insert({review_id:btn.dataset.report,reporter_user_id:user.id,reason:reason});if(r.error)throw r.error;btn.textContent='Reported';}catch(err){btn.disabled=false;window.alert(err.message||'Unable to report review.')}});
 }catch(err){console.error('Marketplace Reviews:',err);mount.innerHTML='<div class="hv-review-empty">Reviews are temporarily unavailable: '+esc(err.message)+'</div>'}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();