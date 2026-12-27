(function () {
  'use strict';
  var root = document.getElementById('sf-host-dashboard');
  if (!root || root.dataset.overviewInitialized === '1') return;
  root.dataset.overviewInitialized = '1';

  function waitForClient(attempt) {
    var promise = window.StayFlowClientPromise ||
      (window.StayFlowSupabase ? Promise.resolve(window.StayFlowSupabase) : window.StayFlowReady);
    if (promise && typeof promise.then === 'function') {
      Promise.resolve(promise).then(init).catch(showError);
      return;
    }
    if (attempt < 40) { setTimeout(function(){ waitForClient(attempt + 1); }, 250); return; }
    showError(new Error('Host authentication service did not initialize.'));
  }
  waitForClient(0);

  var currentData = null;
  var selectedPeriod = 'last30';
  var selectedListing = '';
  var periodNode = root.querySelector('#sfh-period');
  var listingNode = root.querySelector('#sfh-listing-filter');

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);
    });
  }
  function localDate(date) {
    var y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, '0'), d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }
  function rangeFor(period) {
    var now = new Date(), start = new Date(now), end = new Date(now);
    start.setHours(0,0,0,0); end.setHours(0,0,0,0);
    if (period === 'today') return {start:localDate(start),end:localDate(end)};
    if (period === 'yesterday') { start.setDate(start.getDate()-1); end = new Date(start); return {start:localDate(start),end:localDate(end)}; }
    if (period === 'last7') start.setDate(start.getDate()-6);
    else if (period === 'thisMonth') start = new Date(now.getFullYear(),now.getMonth(),1);
    else if (period === 'lastMonth') { start = new Date(now.getFullYear(),now.getMonth()-1,1); end = new Date(now.getFullYear(),now.getMonth(),0); }
    else start.setDate(start.getDate()-29);
    return {start:localDate(start),end:localDate(end)};
  }
  function formatMoney(value, currency) {
    var n = Number(value || 0);
    try { return new Intl.NumberFormat(undefined,{style:'currency',currency:currency,maximumFractionDigits:0}).format(n); }
    catch (_) { return n.toLocaleString() + ' ' + (currency || ''); }
  }
  function showError(error) {
    console.error('Host Overview error:', error);
    var target = root.querySelector('.sfh-kpi-grid');
    if (target) target.innerHTML = '<div class="sfh-overview-error">Overview data could not be loaded. Refresh the page or contact support if the issue continues.</div>';
  }
  async function init(client) {
    if (!client || !client.auth) throw new Error('Host authentication service is not ready.');
    var sessionResult = await client.auth.getSession();
    if (sessionResult.error) throw sessionResult.error;
    if (!sessionResult.data || !sessionResult.data.session) return;
    if (periodNode) {
      periodNode.disabled = false;
      periodNode.innerHTML = '<option value="today">Today</option><option value="yesterday">Yesterday</option><option value="last7">Last 7 Days</option><option value="last30" selected>Last 30 Days</option><option value="thisMonth">This Month</option><option value="lastMonth">Last Month</option>';
      periodNode.value = selectedPeriod;
      periodNode.addEventListener('change', function(){ selectedPeriod=this.value; refresh(client).catch(showError); });
    }
    if (listingNode) {
      listingNode.disabled = false;
      listingNode.addEventListener('change', function(){ selectedListing=this.value; refresh(client).catch(showError); });
    }
    var headingActions = root.querySelector('#sfh-panel-overview .sfh-heading-actions');
    if (headingActions && !root.querySelector('#sfh-overview-refresh')) {
      var refreshButton=document.createElement('button');
      refreshButton.type='button'; refreshButton.id='sfh-overview-refresh'; refreshButton.className='sfh-btn sfh-btn-secondary'; refreshButton.textContent='↻ Refresh';
      refreshButton.addEventListener('click',function(){refresh(client).catch(showError);});
      headingActions.appendChild(refreshButton);
    }
    await refresh(client);
  }
  async function refresh(client) {
    var range=rangeFor(selectedPeriod);
    var result=await client.rpc('hv_host_dashboard_overview',{
      p_period_start:range.start,p_period_end:range.end,p_listing_id:selectedListing||null
    });
    if (result.error) throw result.error;
    currentData=result.data||{};
    if (!currentData.authorized) throw new Error('Active Marketplace Host access required.');
    render(currentData,range);
  }
  function render(data,range) {
    var s=data.summary||{}, currencies=data.currency_totals||[], listings=data.listings||[];
    var stats=data.listing_performance||[], recent=data.recent_bookings||[], upcoming=data.upcoming_bookings||[];
    var currencyText=currencies.length ? currencies.map(function(x){return formatMoney(x.amount,x.currency);}).join(' · ') : '—';
    var kpis=[
      ['Active Listings',s.active_listings||0,'Published Marketplace listings','⌂'],
      ['Total Bookings',s.total_bookings||0,'Created during selected period','▣'],
      ['Pending Requests',s.pending_requests||0,'Awaiting host action','◷'],
      ['Upcoming Stays',s.upcoming_stays_14d||0,'Confirmed arrivals in the next 14 days','↗'],
      ['Accommodation Value',currencyText,'Confirmed stays · by booking currency','¤'],
      ['Average Rating','Not connected','Reviews data source is not available yet','☆']
    ];
    var grid=root.querySelector('.sfh-kpi-grid');
    if(grid) grid.innerHTML=kpis.map(function(k,i){return '<article class="sfh-kpi-card '+(i===0?'sfh-kpi-featured':'')+'"><div class="sfh-kpi-top"><span>'+escapeHtml(k[0])+'</span><b>'+k[3]+'</b></div><strong>'+escapeHtml(k[1])+'</strong><small>'+escapeHtml(k[2])+'</small></article>';}).join('');
    if(listingNode){
      var old=selectedListing;
      listingNode.innerHTML='<option value="">All Listings</option>'+listings.map(function(l){return '<option value="'+escapeHtml(l.id)+'">'+escapeHtml(l.title||'Untitled listing')+'</option>';}).join('');
      listingNode.value=old;
      if(listingNode.value!==old){selectedListing='';listingNode.value='';}
    }
    var bookingCard=root.querySelector('#sfh-panel-overview .sfh-wide-card');
    if(bookingCard){
      var heading=bookingCard.querySelector('.sfh-card-heading');
      var markup=upcoming.length?'<div class="sfh-overview-bookings">'+upcoming.map(function(b){
        return '<article class="sfh-overview-booking"><div><strong>'+escapeHtml(b.listing_title||'Marketplace listing')+'</strong><small>'+escapeHtml(String(b.source||'Direct').toUpperCase())+' · '+escapeHtml(b.booking_status||'')+'</small></div><div><b>'+escapeHtml(new Date(b.check_in+'T00:00:00').toLocaleDateString())+'</b><small>Check-in</small></div><div><b>'+escapeHtml(new Date(b.check_out+'T00:00:00').toLocaleDateString())+'</b><small>Check-out</small></div></article>';
      }).join('')+'</div>':'<div class="sfh-empty-state"><span class="sfh-empty-icon">▣</span><strong>No upcoming arrivals</strong><p>Confirmed arrivals in the next 14 days will appear here.</p></div>';
      bookingCard.innerHTML=(heading?heading.outerHTML:'')+markup;
    }
    var cards=root.querySelectorAll('#sfh-panel-overview .sfh-card');
    var performance=cards[1];
    if(performance){
      var h=performance.querySelector('.sfh-card-heading');
      var max=Math.max(1,...stats.map(function(x){return Number(x.bookings||0);}));
      var rows=stats.filter(function(x){return !selectedListing||x.id===selectedListing;}).slice(0,6);
      var content=rows.length?'<div class="sfh-overview-performance">'+rows.map(function(x){var count=Number(x.bookings||0);return '<div class="sfh-performance-row"><div><strong>'+escapeHtml(x.title||'Untitled listing')+'</strong><small>'+count+' booking'+(count===1?'':'s')+'</small></div><span class="sfh-performance-track"><i style="width:'+Math.max(3,Math.round(count/max*100))+'%"></i></span></div>';}).join('')+'</div>':'<div class="sfh-empty-state sfh-empty-compact"><span class="sfh-empty-icon">⌂</span><strong>No listing activity</strong><p>Listing booking performance will appear here.</p></div>';
      performance.innerHTML=(h?h.outerHTML:'')+content;
    }
    var activity=cards[2];
    if(activity){
      var ah=activity.querySelector('.sfh-card-heading');
      var act=recent.length?'<div class="sfh-overview-activity">'+recent.map(function(b){return '<div class="sfh-activity-row"><span class="sfh-activity-dot"></span><div><strong>'+escapeHtml(b.listing_title||'Marketplace booking')+'</strong><small>'+escapeHtml(String(b.booking_status||'').replace(/_/g,' '))+' · '+escapeHtml(new Date(b.created_at).toLocaleDateString())+'</small></div><b>'+escapeHtml(b.booking_currency||'')+' '+Number(b.total_amount||0).toLocaleString()+'</b></div>';}).join('')+'</div>':'<div class="sfh-empty-state sfh-empty-compact"><span class="sfh-empty-icon">↻</span><strong>No recent booking activity</strong><p>New booking activity will appear here.</p></div>';
      activity.innerHTML=(ah?ah.outerHTML:'')+act;
    }
    var note=root.querySelector('#sfh-panel-overview .sfh-filter-note');
    if(note)note.textContent='Showing '+range.start+' to '+range.end+' · '+(data.account_type||'host').replace(/_/g,' ')+' workspace';
    var typeNode=root.querySelector('#sfh-account-type');
    if(typeNode)typeNode.textContent=(data.account_type||'Marketplace host').replace(/_/g,' ')+' account';
  }
})();
