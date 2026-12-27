(function(){
'use strict';
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function waitClient(){return new Promise(function(resolve,reject){var n=0;function tick(){var p=window.StayFlowReady||window.StayFlowClientPromise;if(p&&typeof p.then==='function'){p.then(resolve,reject);return}if(window.supabaseClient){resolve(window.supabaseClient);return}if(++n>60){reject(new Error('Authentication service is not ready.'));return}setTimeout(tick,250)}tick()})}
function dateLabel(v){if(!v)return '—';var d=new Date(v+'T00:00:00');return isNaN(d.getTime())?esc(v):d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}
function stars(n){n=Number(n)||0;return '★'.repeat(n)+'☆'.repeat(5-n)}
async function init(){
 var guest=document.getElementById('hv-guest-dashboard'),host=document.getElementById('sf-host-dashboard');
 if(!guest&&!host)return;
 var isGuest=!!guest,panel=isGuest?guest.querySelector('[data-view-panel="reviews"]'):host.querySelector('#sfh-panel-reviews');
 if(!panel)return;
 var mount=panel.querySelector('.hvg-card,.sfh-module-placeholder');if(!mount)return;
 try{
  var client=await waitClient(),sessionResult=await client.auth.getSession(),user=sessionResult.data&&sessionResult.data.session&&sessionResult.data.session.user;
  if(!user)return;
  var today=new Date(),todayIso=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
  var bookingQuery=client.from('booking_core').select('id,listing_id,host_user_id,guest_user_id,check_in,check_out,booking_status,marketplace_listings(title)').eq(isGuest?'guest_user_id':'host_user_id',user.id).in('booking_status',['completed','confirmed','checked_in']).lte('check_out',todayIso).order('check_out',{ascending:false}).limit(200);
  var br=await bookingQuery;if(br.error)throw br.error;
  var bookings=br.data||[];
  if(!isGuest&&bookings.length){
   var guestIds=Array.from(new Set(bookings.map(function(b){return b.guest_user_id}).filter(Boolean)));
   var registered=await client.from('account_signup_requests').select('user_id').in('user_id',guestIds).eq('account_type','guest').eq('status','registered');
   if(registered.error)throw registered.error;
   var registeredIds=new Set((registered.data||[]).map(function(x){return x.user_id}));
   bookings=bookings.filter(function(b){return registeredIds.has(b.guest_user_id)});
  }
  var own=await client.from('marketplace_reviews').select('id,booking_id,listing_id,reviewer_role,rating,comment,published_at,created_at,reviewee_user_id').eq('reviewer_user_id',user.id).order('created_at',{ascending:false}).limit(200);
  if(own.error)throw own.error;
  var ownRows=own.data||[],ownByBooking={};ownRows.forEach(function(r){ownByBooking[r.booking_id]=r});
  var received=await client.from('marketplace_reviews').select('id,booking_id,listing_id,reviewer_role,rating,comment,published_at,created_at,reviewer_user_id').eq('reviewee_user_id',user.id).order('published_at',{ascending:false}).limit(100);
  if(received.error)throw received.error;
  var receivedRows=received.data||[];
  var eligible=bookings.filter(function(b){return !ownByBooking[b.id]&&b.guest_user_id&&b.host_user_id&&b.guest_user_id!==b.host_user_id});
  function reviewCard(r,receivedReview){
   var published=!!r.published_at&&new Date(r.published_at)<=new Date();
   var title=receivedReview?'Received review':'Your submitted review';
   return '<article class="hv-review-item"><div class="hv-review-item-top"><span class="hv-review-stars" aria-label="'+esc(r.rating)+' out of 5">'+stars(r.rating)+'</span><small>'+title+'</small></div><p>'+esc(r.comment)+'</p><small>'+ (published?'Published · ':'Submitted · ')+esc(dateLabel((r.published_at||r.created_at||'').slice(0,10)))+'</small>'+(receivedReview&&published?'<button type="button" data-report="'+esc(r.id)+'">Report review</button>':'')+'</article>';
  }
  function render(){
   mount.classList.remove('hvg-card','hvg-empty','sfh-module-placeholder');
   var receivedPublished=receivedRows.filter(function(r){return r.published_at&&new Date(r.published_at)<=new Date()});
   var pendingReceived=receivedRows.filter(function(r){return !r.published_at||new Date(r.published_at)>new Date()});
   var average=receivedPublished.length?receivedPublished.reduce(function(s,r){return s+Number(r.rating||0)},0)/receivedPublished.length:0;
   var title=isGuest?'Guest Reviews':'Host Reputation';
   var html='<div class="hv-review-shell"><div class="hv-review-heading"><div><h2>'+title+'</h2><p>Reviews are available only for eligible stays after checkout. Both a star rating and written comment are required.</p></div><span class="hv-review-count">'+receivedPublished.length+' published</span></div>'+
    '<div class="hv-review-stats"><div><strong>'+(receivedPublished.length?average.toFixed(1)+'/5':'—')+'</strong><small>Average received rating</small></div><div><strong>'+receivedPublished.length+'</strong><small>Published received</small></div><div><strong>'+ownRows.length+'</strong><small>Reviews submitted</small></div></div>'+
    '<section class="hv-review-eligible"><h3>Reviews to write</h3>'+(eligible.length?eligible.map(function(b){var listing=b.marketplace_listings&&b.marketplace_listings.title||'Marketplace stay';var who=isGuest?'Host':'Guest';return '<form class="hv-review-form" data-booking="'+esc(b.id)+'" data-reviewee="'+esc(isGuest?b.host_user_id:b.guest_user_id)+'" data-role="'+(isGuest?'guest':'host')+'"><div class="hv-review-booking"><b>'+esc(listing)+'</b><small>Checkout: '+esc(dateLabel(b.check_out))+'</small></div><label>Star rating<select name="rating" required><option value="">Select rating</option><option value="5">★★★★★ — Excellent</option><option value="4">★★★★☆ — Very good</option><option value="3">★★★☆☆ — Good</option><option value="2">★★☆☆☆ — Fair</option><option value="1">★☆☆☆☆ — Poor</option></select></label><label>Your written review <span class="hv-review-required">Required</span><textarea name="comment" required minlength="1" maxlength="2000" rows="4" placeholder="Describe your experience with the '+who.toLowerCase()+'…"></textarea></label><button type="submit">Submit review</button><small class="hv-review-feedback" aria-live="polite"></small></form>'}).join(''):'<div class="hv-review-empty">There are no eligible stays waiting for your review.</div>')+'</section>'+
    '<section class="hv-review-received"><h3>Reviews received</h3>'+(receivedPublished.length?receivedPublished.map(function(r){return reviewCard(r,true)}).join(''):'<div class="hv-review-empty">No published reviews received yet.</div>')+(pendingReceived.length?'<p class="hv-review-pending-note">'+pendingReceived.length+' review(s) are waiting for the mutual-review release period.</p>':'')+'</section>'+
    '<section class="hv-review-written"><h3>Reviews you submitted</h3>'+(ownRows.length?ownRows.map(function(r){return reviewCard(r,false)}).join(''):'<div class="hv-review-empty">You have not submitted any reviews yet.</div>')+'</section></div>';
   mount.innerHTML=html;
  }
  render();
  mount.addEventListener('submit',async function(e){
   var form=e.target.closest('.hv-review-form');if(!form)return;e.preventDefault();
   var btn=form.querySelector('button[type=submit]'),feedback=form.querySelector('.hv-review-feedback'),data=new FormData(form),rating=Number(data.get('rating')),comment=String(data.get('comment')||'').trim();
   if(!(rating>=1&&rating<=5)){feedback.textContent='Choose a star rating from 1 to 5.';return}
   if(!comment||comment.length>2000){feedback.textContent='A written review is required (maximum 2,000 characters).';return}
   btn.disabled=true;feedback.textContent='Submitting review…';
   try{
    var booking=bookings.find(function(b){return b.id===form.dataset.booking});if(!booking)throw new Error('This booking is no longer available for review.');
    var ins=await client.from('marketplace_reviews').insert({booking_id:booking.id,listing_id:booking.listing_id,reviewer_user_id:user.id,reviewee_user_id:form.dataset.reviewee,reviewer_role:form.dataset.role,rating:rating,comment:comment,moderation_status:'visible'});
    if(ins.error){if(ins.error.code==='23505')throw new Error('You have already submitted a review for this stay.');throw ins.error}
    feedback.textContent='Review submitted successfully.';
    await initRefresh();
   }catch(err){feedback.textContent=err.message||'Unable to submit review.';btn.disabled=false}
  });
  async function initRefresh(){
   var fresh=await client.from('marketplace_reviews').select('id,booking_id,listing_id,reviewer_role,rating,comment,published_at,created_at,reviewee_user_id').eq('reviewer_user_id',user.id).order('created_at',{ascending:false}).limit(200);
   if(fresh.error)throw fresh.error;
   ownRows=fresh.data||[];ownByBooking={};ownRows.forEach(function(r){ownByBooking[r.booking_id]=r});
   eligible=bookings.filter(function(b){return !ownByBooking[b.id]&&b.guest_user_id&&b.host_user_id&&b.guest_user_id!==b.host_user_id});
   var rec=await client.from('marketplace_reviews').select('id,booking_id,listing_id,reviewer_role,rating,comment,published_at,created_at,reviewer_user_id').eq('reviewee_user_id',user.id).order('published_at',{ascending:false}).limit(100);
   if(rec.error)throw rec.error;receivedRows=rec.data||[];render();
  }
  mount.addEventListener('click',async function(e){
   var btn=e.target.closest('[data-report]');if(!btn)return;
   var reason=window.prompt('Reason: spam, abuse, false_information, privacy, or other','other');if(!reason)return;
   reason=reason.trim().toLowerCase();if(['spam','abuse','false_information','privacy','other'].indexOf(reason)<0){window.alert('Invalid report reason.');return}
   btn.disabled=true;
   try{var r=await client.from('marketplace_review_reports').insert({review_id:btn.dataset.report,reporter_user_id:user.id,reason:reason});if(r.error)throw r.error;btn.textContent='Reported'}
   catch(err){btn.disabled=false;window.alert(err.message||'Unable to report review.')}
  });
 }catch(err){console.error('Marketplace Reviews:',err);mount.innerHTML='<div class="hv-review-empty">Reviews are temporarily unavailable. '+esc(err.message)+'</div>'}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();