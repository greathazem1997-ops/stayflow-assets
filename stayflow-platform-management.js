(function () {
  'use strict';
  var root = document.getElementById('sf-platform-app');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  function icons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({attrs:{'stroke-width':2}});
    }
  }
  icons();

  // All platform-admin dialogs must use the branded Hostavation modal system.
  function hvAlert(message, title) {
    return window.HostavationModal.alert({title:title||'Hostavation',message:String(message==null?'':message)});
  }
  function hvConfirm(message, title) {
    return window.HostavationModal.confirm({title:title||'Confirm action',description:String(message||'')});
  }
  function hvPrompt(message, value, options) {
    options=options||{};
    return window.HostavationModal.show({
      title:options.title||'Update information',
      description:String(message||''),
      confirmLabel:options.confirmLabel||'Save changes',
      fields:[{name:'value',label:options.label||'Value',type:options.type||'text',value:value==null?'':value,required:!!options.required,placeholder:options.placeholder||''}]
    }).then(function(result){return result===null?null:result.value;});
  }

  var menu = document.getElementById('sfpm-menu-toggle');
  var close = document.getElementById('sfpm-mobile-close');
  var scrim = document.getElementById('sfpm-scrim');
  function closeMobile() { root.classList.remove('sfpm-mobile-open'); }
  if (menu) menu.addEventListener('click', function () {
    if (window.matchMedia('(max-width: 900px)').matches) root.classList.add('sfpm-mobile-open');
    else root.classList.toggle('sfpm-collapsed');
  });
  if (close) close.addEventListener('click', closeMobile);
  if (scrim) scrim.addEventListener('click', closeMobile);

  root.querySelectorAll('[data-group]').forEach(function (button) {
    button.addEventListener('click', function () {
      var group = button.getAttribute('data-group');
      var parent = button.closest('.sfpm-nav-group');
      parent.classList.toggle('open');
      if (group === 'companies') showPlatformView('companies');
      icons();
    });
  });
  root.querySelectorAll('.sfpm-nav-item[data-page]').forEach(function (button) {
    button.addEventListener('click', function () {
      root.querySelectorAll('.sfpm-nav-item').forEach(function (item) { item.classList.remove('active'); });
      button.classList.add('active');
      closeMobile();
    });
  });
  var platformRouteMap = {
    overview: 'overview',
    'platform-staff': 'platform-staff',
    'role-management': 'role-management',
    'access-control': 'access-control',
    'staff-activity': 'staff-activity',
    companies: 'companies',
    subscriptions: 'subscriptions',
    'bank-transfers': 'bank-transfers',
    'listing-moderation': 'listing-moderation',
    'all-listings': 'all-listings',
    'marketplace-hosts': 'marketplace-hosts',
    'reviews-moderation': 'reviews-moderation',
    'marketplace-guests': 'marketplace-guests',
    'host-payouts': 'host-payouts',
    'commission-rules': 'commission-rules',
    'support-inbox': 'support-inbox',
    'audit-logs': 'audit-logs'
  };
  var platformViewStorageKey = 'hostavation.platformManagement.currentView';
  function platformViewFromHash() {
    var key = (window.location.hash || '').replace(/^#/, '').trim();
    if (Object.prototype.hasOwnProperty.call(platformRouteMap, key)) return key;
    try {
      var saved = window.localStorage.getItem(platformViewStorageKey);
      if (Object.prototype.hasOwnProperty.call(platformRouteMap, saved)) return saved;
    } catch (e) {}
    return 'overview';
  }
  function syncPlatformHash(view, fromHash) {
    var route = platformRouteMap[view];
    if (!route) return;
    try { window.localStorage.setItem(platformViewStorageKey, view); } catch (e) {}
    if (fromHash) return;
    var nextHash = '#' + route;
    if (window.location.hash !== nextHash) {
      window.history.pushState({ platformView: view }, '', nextHash);
    }
  }
  function showPlatformView(view, options) {
    options = options || {};
    syncPlatformHash(view, options.fromHash === true);
    var overview = document.getElementById('sfpm-overview-view');
    var companiesView = document.getElementById('sfpm-companies-view');
    var profileView = document.getElementById('sfpm-company-profile');
    var bankTransferView = document.getElementById('sfpm-bt-view');
    var subscriptionsView = document.getElementById('sfpm-subscriptions-view');
    var moderationView = document.getElementById('sfpm-moderation-view');
    var allListingsView = document.getElementById('sfpm-all-listings-view');
    var hostsView = document.getElementById('sfpm-hosts-view');
    var reviewsView = document.getElementById('sfpm-reviews-view');
    var guestsView = document.getElementById('sfpm-guests-view');
    var staffView = document.getElementById('sfpm-platform-staff-view');
    var rolesView = document.getElementById('sfpm-role-management-view');
    var accessView = document.getElementById('sfpm-access-control-view');
    var staffActivityView = document.getElementById('sfpm-staff-activity-view');
    var hostPayoutsView = document.getElementById('sfpm-host-payouts-view');
    var commissionRulesView = document.getElementById('sfpm-commission-rules-view');
    var supportInboxView = document.getElementById('sfpm-support-inbox-view');
    var auditLogsView = document.getElementById('sfpm-audit-logs-view');
    if (overview) overview.hidden = view !== 'overview';
    if (companiesView) companiesView.hidden = view !== 'companies';
    if (profileView) profileView.hidden = true;
    if (bankTransferView) bankTransferView.hidden = view !== 'bank-transfers';
    if (subscriptionsView) subscriptionsView.hidden = view !== 'subscriptions';
    if (moderationView) moderationView.hidden = view !== 'listing-moderation';
    if (allListingsView) allListingsView.hidden = view !== 'all-listings';
    if (hostsView) hostsView.hidden = view !== 'marketplace-hosts';
    if (reviewsView) reviewsView.hidden = view !== 'reviews-moderation';
    if (guestsView) guestsView.hidden = view !== 'marketplace-guests';
    if (staffView) staffView.hidden = view !== 'platform-staff';
    if (rolesView) rolesView.hidden = view !== 'role-management';
    if (accessView) accessView.hidden = view !== 'access-control';
    if (staffActivityView) staffActivityView.hidden = view !== 'staff-activity';
    if (hostPayoutsView) hostPayoutsView.hidden = view !== 'host-payouts';
    if (commissionRulesView) commissionRulesView.hidden = view !== 'commission-rules';
    if (supportInboxView) supportInboxView.hidden = view !== 'support-inbox';
    if (auditLogsView) auditLogsView.hidden = view !== 'audit-logs';
    root.querySelectorAll('.sfpm-nav-item').forEach(function (item) { item.classList.remove('active'); });
    if (view === 'overview') {
      var dash = root.querySelector('.sfpm-nav-item[data-page="overview"]');
      if (dash) dash.classList.add('active');
    } else if (view === 'companies') {
      var parent = root.querySelector('[data-group="companies"]');
      if (parent) parent.classList.add('active');
    } else if (view === 'subscriptions') {
      var sg = root.querySelector('[data-group="companies"]');
      if (sg) sg.classList.add('active');
    } else if (view === 'listing-moderation' || view === 'all-listings' || view === 'marketplace-hosts' || view === 'reviews-moderation' || view === 'marketplace-guests') {
      var marketplaceGroup = root.querySelector('[data-group="marketplace"]');
      if (marketplaceGroup) marketplaceGroup.classList.add('active');
    } else if (view === 'support-inbox' || view === 'audit-logs') {
      var operationsGroup = root.querySelector('[data-group="operations"]');
      if (operationsGroup) operationsGroup.classList.add('active');
    } else if (view === 'bank-transfers' || view === 'host-payouts' || view === 'commission-rules') {
      var group = root.querySelector('[data-group="bookings"]');
      if (group) group.classList.add('active');
    } else if (view === 'platform-staff' || view === 'role-management' || view === 'access-control' || view === 'staff-activity') {
      var staffGroup = root.querySelector('[data-group="staff"]');
      if (staffGroup) staffGroup.classList.add('active');
    }
    closeMobile();
    if (view === 'companies') loadCompaniesView();
    if (view === 'bank-transfers') loadBankTransfers();
    if (view === 'subscriptions') loadSubscriptions();
    if (view === 'listing-moderation') loadListingModeration();
    if (view === 'all-listings') loadAllListings();
    if (view === 'marketplace-hosts') loadMarketplaceHosts();
    if (view === 'reviews-moderation') loadMarketplaceReviewsModeration();
    if (view === 'marketplace-guests') loadMarketplaceGuests();
    if (view === 'overview') loadPlatformDashboard();
    if (view === 'platform-staff') loadPlatformStaffViews('staff');
    if (view === 'role-management') loadPlatformStaffViews('roles');
    if (view === 'access-control') loadPlatformStaffViews('permissions');
    if (view === 'staff-activity') loadPlatformStaffViews('audit');
    if (view === 'host-payouts') loadPlatformHostPayouts();
    if (view === 'commission-rules') loadPlatformCommissionRules();
    if (view === 'support-inbox') loadPlatformSupportTickets(true);
    if (view === 'audit-logs') loadPlatformSupportAudit();
    icons();
  }
  root.querySelectorAll('.sfpm-nav-item[data-page="overview"]').forEach(function (button) {
    button.addEventListener('click', function () { showPlatformView('overview'); });
  });
  root.querySelectorAll('.sfpm-subnav button[data-page="companies-list"]').forEach(function (button) {
    button.addEventListener('click', function () { showPlatformView('companies'); });
  });
  root.querySelectorAll('.sfpm-subnav button[data-page="all-listings"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('all-listings');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="marketplace-hosts"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('marketplace-hosts');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="marketplace-guests"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('marketplace-guests');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="listing-moderation"]').forEach(function(button){
    button.addEventListener('click',function(){showPlatformView('listing-moderation');});
  });
  root.querySelectorAll('.sfpm-subnav button[data-page="reviews-moderation"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('reviews-moderation');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="host-payouts"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('host-payouts');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="commission-rules"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('commission-rules');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="audit-logs"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('audit-logs');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="support-inbox"]').forEach(function(button){button.addEventListener('click',function(){showPlatformView('support-inbox');});});
  root.querySelectorAll('.sfpm-subnav button[data-page="bank-transfer-reviews"]').forEach(function(button){
    button.addEventListener('click',function(){showPlatformView('bank-transfers');});
  });
  root.querySelectorAll('.sfpm-subnav button[data-page="subscription-management"]').forEach(function(button){
    button.addEventListener('click',function(){showPlatformView('subscriptions');});
  });

  ['platform-staff','role-management','access-control','staff-activity'].forEach(function(page){
    root.querySelectorAll('.sfpm-subnav button[data-page="'+page+'"]').forEach(function(button){
      button.addEventListener('click',function(){showPlatformView(page);});
    });
  });

  root.querySelectorAll('.sfpm-subnav button:not([data-page])').forEach(function (button) {
    button.addEventListener('click', function () {
      closeMobile();
      hvAlert('This section will be implemented in its own module.');
    });
  });
  root.querySelectorAll('.sfpm-quick-actions button').forEach(function (button) { button.addEventListener('click', function () { hvAlert('This action will be enabled when its module is connected.'); }); });

  var period = document.getElementById('sfpm-period');
  if (period) period.addEventListener('change', function () { loadPlatformDashboard(); });

  function dashboardDateRange(value) {
    var now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (value === 'today') return {start:start,end:new Date(start.getTime()+86400000),label:'Today'};
    if (value === 'yesterday') { start.setDate(start.getDate()-1); return {start:start,end:new Date(start.getTime()+86400000),label:'Yesterday'}; }
    if (value === '7' || value === '30') { start.setDate(start.getDate()-(Number(value)-1)); return {start:start,end:new Date(now.getTime()+86400000),label:'Last '+value+' Days'}; }
    if (value === 'month') return {start:new Date(now.getFullYear(),now.getMonth(),1),end:new Date(now.getTime()+86400000),label:'This Month'};
    if (value === 'lastmonth') return {start:new Date(now.getFullYear(),now.getMonth()-1,1),end:new Date(now.getFullYear(),now.getMonth(),1),label:'Last Month'};
    if (value === 'year') return {start:new Date(now.getFullYear(),0,1),end:new Date(now.getTime()+86400000),label:'This Year'};
    return {start:null,end:new Date(now.getTime()+86400000),label:'All Time'};
  }
  function dashboardInRange(value, range) { if (!value) return false; var d=new Date(value); return !isNaN(d.getTime()) && (!range.start || d>=range.start) && d<range.end; }
  function dashboardMoney(rows, amountField, currencyField, dateField, range, refundField) {
    var totals={}; (rows||[]).forEach(function(r){ if(!dashboardInRange(r[dateField],range))return; var c=String(r[currencyField]||'EGP').toUpperCase(),amount=Number(r[amountField])||0,kind=String(r[refundField]||'').toLowerCase(); if(/refund|reversal|chargeback/.test(kind))amount=-Math.abs(amount); totals[c]=(totals[c]||0)+amount; }); return totals;
  }
  function dashboardMoneyText(totals) {
    var keys=Object.keys(totals).sort(); if(!keys.length)return '<div class="sfpm-financial-value"><strong>0.00</strong><span>No recorded collections</span></div>';
    return keys.map(function(c){return '<div class="sfpm-financial-value"><strong>'+safeText(new Intl.NumberFormat(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}).format(totals[c]))+' '+safeText(c)+'</strong><span>Verified collections</span></div>';}).join('');
  }
  function renderDashboardTrend(bookings, range) {
    var buckets={},now=new Date(),monthly=!range.start || (range.end-range.start)>120*86400000;
    (bookings||[]).forEach(function(b){if(!dashboardInRange(b.created_at,range))return;var d=new Date(b.created_at),key=monthly?d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');buckets[key]=(buckets[key]||0)+1;});
    var keys=Object.keys(buckets).sort(); if(monthly){var cutoff=new Date(now.getFullYear(),now.getMonth()-11,1);keys=keys.filter(function(k){return new Date(k+'-01')>=cutoff;});}
    if(!keys.length){document.getElementById('sfpm-booking-trend').innerHTML='<div class="sfpm-dashboard-empty">No bookings in '+safeText(range.label.toLowerCase())+'.</div>';return;}
    var max=Math.max.apply(null,keys.map(function(k){return buckets[k];}).concat([1]));
    document.getElementById('sfpm-booking-trend').innerHTML='<div class="sfpm-bars">'+keys.map(function(k){var h=Math.max(5,Math.round(buckets[k]/max*100)),label=monthly?new Date(k+'-01').toLocaleDateString(undefined,{month:'short'}):new Date(k+'T00:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short'});return '<div class="sfpm-bar-col" title="'+safeText(label+': '+buckets[k]+' bookings')+'"><span>'+buckets[k]+'</span><i style="height:'+h+'%"></i><small>'+safeText(label)+'</small></div>';}).join('')+'</div>';
  }
  function renderDashboardSources(bookings) {
    var counts={}; (bookings||[]).forEach(function(b){var source=String(b.source||'Other').toLowerCase(),label=/airbnb/.test(source)?'Airbnb':/booking/.test(source)?'Booking.com':/marketplace|homes/.test(source)?'Marketplace':/direct|website/.test(source)?'Direct':source?source.charAt(0).toUpperCase()+source.slice(1):'Other';counts[label]=(counts[label]||0)+1;});
    var total=Object.keys(counts).reduce(function(n,k){return n+counts[k];},0);
    document.getElementById('sfpm-booking-sources').innerHTML=total?Object.keys(counts).sort(function(a,b){return counts[b]-counts[a];}).map(function(k){return '<div class="sfpm-source-row"><span>'+safeText(k)+'</span><strong>'+counts[k]+'</strong><div><i style="width:'+Math.round(counts[k]/total*100)+'%"></i></div><small>'+Math.round(counts[k]/total*100)+'%</small></div>';}).join(''):'<div class="sfpm-dashboard-empty">No booking source data for this period.</div>';
  }
  async function loadPlatformDashboard() {
    var status=document.getElementById('sfpm-dashboard-status'); if(!status)return;
    status.classList.remove('error'); status.querySelector('span').textContent='Refreshing live Production data…';
    var refresh=document.getElementById('sfpm-dashboard-refresh'); if(refresh)refresh.disabled=true;
    try {
      var db=await getClient(),range=dashboardDateRange(period?period.value:'30');
      var results=await Promise.all([
        db.from('companies').select('id,is_active,created_at').limit(5000),
        db.from('properties').select('id,created_at,status').limit(10000),
        db.from('marketplace_listings').select('id,title,publication_status,created_at').limit(5000),
        db.from('booking_core').select('id,source,booking_status,total_amount,booking_currency,created_at').order('created_at',{ascending:false}).limit(5000),
        db.from('account_signup_requests').select('user_id,status,requested_at').eq('account_type','guest').limit(5000),
        db.from('payments').select('amount,currency,status,processed_at,created_at').in('status',['succeeded','success','paid']).limit(5000),
        db.from('reservation_service_fee_transactions').select('amount,currency,transaction_type,transaction_date,created_at').limit(5000),
        db.from('platform_company_audit_logs').select('action,company_id,created_at').order('created_at',{ascending:false}).limit(10)
      ]);
      results.forEach(function(r){if(r.error)throw r.error;});
      var companies=results[0].data||[],properties=results[1].data||[],listings=results[2].data||[],marketBookings=results[3].data||[],guestRequests=results[4].data||[],payments=results[5].data||[],fees=results[6].data||[],audit=results[7].data||[];
      var bookedMarket=marketBookings.filter(function(r){return dashboardInRange(r.created_at,range);}),combined=bookedMarket.map(function(r){return {created_at:r.created_at,source:r.source||'Marketplace'};});
      var guests={};guestRequests.forEach(function(g){if(g.status==='registered')guests[g.user_id]=true;});
      document.getElementById('sfpm-kpi-companies').textContent=companies.length.toLocaleString();
      document.getElementById('sfpm-kpi-companies-sub').textContent=companies.filter(function(c){return c.is_active;}).length+' active';
      document.getElementById('sfpm-kpi-properties').textContent=properties.length.toLocaleString();
      document.getElementById('sfpm-kpi-listings').textContent=listings.length.toLocaleString();
      document.getElementById('sfpm-kpi-listings-sub').textContent=listings.filter(function(l){return l.publication_status==='published';}).length+' published';
      document.getElementById('sfpm-kpi-bookings').textContent=combined.length.toLocaleString();
      document.getElementById('sfpm-kpi-bookings-sub').textContent=range.label+' · Marketplace only';
      document.getElementById('sfpm-kpi-guests').textContent=Object.keys(guests).length.toLocaleString();
      document.getElementById('sfpm-kpi-guests-sub').textContent='Registered marketplace guest accounts';
      document.getElementById('sfpm-booking-trend-caption').textContent=range.label;
      renderDashboardTrend(combined,range);renderDashboardSources(combined);
      var saasTotals=dashboardMoney(payments,'amount','currency','processed_at',range);
      var feeTotals=dashboardMoney(fees,'amount','currency','transaction_date',range,'transaction_type');
      document.getElementById('sfpm-financial-metrics').innerHTML='<div class="sfpm-financial-block"><span>SaaS subscription payments</span>'+dashboardMoneyText(saasTotals)+'</div><div class="sfpm-financial-block"><span>Marketplace service fees</span>'+dashboardMoneyText(feeTotals)+'</div>';
      var companyMap={};companies.forEach(function(c){companyMap[c.id]=c.name;});
      var activity=[];
      companies.filter(function(c){return dashboardInRange(c.created_at,range);}).forEach(function(c){activity.push({date:c.created_at,icon:'building-2',text:'Company registered'});});
      listings.filter(function(l){return dashboardInRange(l.created_at,range);}).forEach(function(l){activity.push({date:l.created_at,icon:'house',text:'Marketplace listing created: '+(l.title||'Untitled listing')});});
      bookedMarket.forEach(function(r){activity.push({date:r.created_at,icon:'calendar-days',text:'Marketplace booking created · '+(r.source||'Marketplace')});});
      audit.forEach(function(a){if(dashboardInRange(a.created_at,range))activity.push({date:a.created_at,icon:'shield-check',text:'Company administration: '+String(a.action||'updated').replace(/_/g,' ')});});
      activity.sort(function(a,b){return new Date(b.date)-new Date(a.date);});
      document.getElementById('sfpm-dashboard-activity').innerHTML=activity.length?activity.slice(0,8).map(function(a){return '<div class="sfpm-activity-row"><i data-lucide="'+a.icon+'"></i><span>'+safeText(a.text)+'</span><time>'+safeText(new Date(a.date).toLocaleString())+'</time></div>';}).join(''):'<div class="sfpm-dashboard-empty">No platform activity in '+safeText(range.label.toLowerCase())+'.</div>';
      status.querySelector('span').textContent='Live data · Updated '+new Date().toLocaleTimeString();
      icons();
    } catch(e) {
      console.error('Platform dashboard load failed:',e);status.classList.add('error');status.querySelector('span').textContent='Could not load live dashboard data: '+(e.message||'Unknown error');
      ['sfpm-kpi-companies','sfpm-kpi-properties','sfpm-kpi-listings','sfpm-kpi-bookings','sfpm-kpi-guests'].forEach(function(id){document.getElementById(id).textContent='—';});
    } finally {if(refresh)refresh.disabled=false;}
  }
  var dashboardRefresh=document.getElementById('sfpm-dashboard-refresh');
  if(dashboardRefresh)dashboardRefresh.addEventListener('click',loadPlatformDashboard);
  var dashboardViewAll=document.getElementById('sfpm-view-all');
  if(dashboardViewAll)dashboardViewAll.addEventListener('click',loadPlatformDashboard);

  var companiesLoaded = false;
  var companyRowsCache = [];
  function safeText(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]; }); }
  function formatDate(value) {
    if (!value) return '—';
    var date = new Date(value);
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, {year:'numeric',month:'short',day:'numeric'});
  }

  var selectedCompany = null;
  var selectedCompanyTab = 'overview';
  function showCompanyProfile(companyId) {
    selectedCompany = companyRowsCache.find(function (company) { return company.id === companyId; });
    if (!selectedCompany) return;
    document.getElementById('sfpm-overview-view').hidden = true;
    document.getElementById('sfpm-companies-view').hidden = true;
    document.getElementById('sfpm-company-profile').hidden = false;
    selectedCompanyTab = 'overview';
    document.getElementById('sfpm-profile-name').textContent = selectedCompany.name || 'Unnamed company';
    document.getElementById('sfpm-profile-subtitle').textContent = selectedCompany.email || selectedCompany.phone || 'Company details and platform activity';
    var status = document.getElementById('sfpm-profile-status');
    status.textContent = selectedCompany.is_active ? 'Active' : 'Inactive';
    status.className = 'sfpm-company-status ' + (selectedCompany.is_active ? 'active' : 'inactive');
    root.querySelectorAll('[data-profile-tab]').forEach(function (button) {
      var tab = button.dataset.profileTab;
      var allowed = tab === 'users' ? platformCan('users_view') : tab === 'activity' ? platformCan('audit_logs_view') : tab === 'subscription' ? platformCan('saas_view') : true;
      button.hidden = !allowed;
      button.classList.toggle('active', tab === 'overview');
    });
    renderCompanyProfileTab();
    closeMobile();
    icons();
  }
  function profileTable(headers, rows) {
    return '<div class="sfpm-profile-table-wrap"><table class="sfpm-profile-table"><thead><tr>'+headers.map(function(x){return '<th>'+safeText(x)+'</th>';}).join('')+'</tr></thead><tbody>'+(rows.length?rows.join(''):'<tr><td colspan="'+headers.length+'" class="sfpm-company-empty">No records found.</td></tr>')+'</tbody></table></div>';
  }
  function renderCompanyEditForm(){var c=selectedCompany,content=document.getElementById('sfpm-profile-content');content.innerHTML='<article class="sfpm-profile-card sfpm-company-edit-card"><h2>Edit Company Details</h2><div class="sfpm-sub-form"><label>Company Name<input id="sfpm-edit-name" maxlength="160" value="'+safeText(c.name||'')+'"></label><label>Contact Email<input id="sfpm-edit-email" type="email" maxlength="254" value="'+safeText(c.email||'')+'"></label><label>Phone<input id="sfpm-edit-phone" maxlength="40" value="'+safeText(c.phone||'')+'"></label><label>Address<textarea id="sfpm-edit-address" rows="3" maxlength="500">'+safeText(c.address||'')+'</textarea></label><div class="sfpm-sub-form-actions"><button type="button" class="sfpm-sub-create-btn" id="sfpm-edit-save">Save Changes</button><button type="button" class="sfpm-sub-secondary-btn" id="sfpm-edit-cancel">Cancel</button></div><p class="sfpm-profile-note">Changes are recorded in the platform company audit log.</p></div></article>';document.getElementById('sfpm-edit-cancel').addEventListener('click',renderCompanyProfileTab);document.getElementById('sfpm-edit-save').addEventListener('click',async function(){var btn=this,name=document.getElementById('sfpm-edit-name').value.trim(),email=document.getElementById('sfpm-edit-email').value.trim(),phone=document.getElementById('sfpm-edit-phone').value.trim(),address=document.getElementById('sfpm-edit-address').value.trim();if(!name){hvAlert('Company name is required.');return;}if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){hvAlert('Enter a valid email address.');return;}btn.disabled=true;try{var db=await getClient(),r=await db.rpc('platform_admin_update_company',{p_company_id:c.id,p_name:name,p_email:email||null,p_phone:phone||null,p_address:address||null,p_is_active:c.is_active});if(r.error)throw r.error;Object.assign(c,{name:name,email:email||null,phone:phone||null,address:address||null});companyRowsCache=companyRowsCache.map(function(x){return x.id===c.id?Object.assign({},x,c):x;});document.getElementById('sfpm-profile-name').textContent=name;document.getElementById('sfpm-profile-subtitle').textContent=email||phone||'Company details and platform activity';await renderCompanyProfileTab();}catch(e){hvAlert(e.message||'Company details could not be saved.');btn.disabled=false;}});}

  function openCompanyConversionModal(users, activeProperties) {
    if(!platformCan('company_conversions_manage') || !platformCan('users_edit') || !platformCan('users_view')) return hvAlert('Company conversion requires company_conversions_manage, users_view and users_edit permissions.','Permission denied');
    var existing = document.getElementById('sfpm-company-conversion-modal');
    if (existing) existing.remove();
    var eligible = (users || []).filter(function (u) {
      return u.is_active === true && u.is_platform_admin !== true && u.is_super_admin !== true;
    });
    var options = eligible.map(function (u) {
      return '<option value="' + safeText(u.id) + '">' + safeText(u.full_name || 'Unnamed user') + ' · ' + safeText(u.role || 'member') + '</option>';
    }).join('');
    var overLimit = Number(activeProperties || 0) > 20;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="sfpm-conversion-overlay" id="sfpm-company-conversion-modal">' +
        '<section class="sfpm-conversion-dialog" role="dialog" aria-modal="true" aria-labelledby="sfpm-conversion-title">' +
          '<div class="sfpm-conversion-header"><div><span class="sfpm-conversion-eyebrow">ACCOUNT TRANSFER</span><h2 id="sfpm-conversion-title">Convert Company Account</h2><p>Choose the individual who will receive the account and its marketplace listings.</p></div>' +
          '<button type="button" class="sfpm-conversion-close" data-conversion-close aria-label="Close">×</button></div>' +
          '<div class="sfpm-conversion-body">' +
            '<label>New Individual Host<select id="sfpm-conversion-recipient"><option value="">Select an active company user</option>' + options + '</select></label>' +
            '<label>New Account Type<select id="sfpm-conversion-type"><option value="individual_saas" ' + (overLimit ? 'disabled' : '') + '>Individual Host SaaS</option><option value="marketplace_host">Marketplace Host only</option></select></label>' +
            '<div class="sfpm-conversion-capacity"><strong>' + Number(activeProperties || 0) + ' active properties</strong><span>Individual SaaS plans currently support up to 20 active properties.</span>' +
            (overLimit ? '<p>This company exceeds the current Individual SaaS limit. Deactivate at least ' + (Number(activeProperties) - 20) + ' properties before preparing an Individual SaaS conversion. Marketplace Host conversion remains available.</p>' : '') +
            '</div>' +
            '<p class="sfpm-conversion-warning" id="sfpm-conversion-scope"></p>' +
            '<p class="sfpm-conversion-warning">Before either conversion, complete or cancel all open tasks, maintenance requests and maintenance purchase requests. These records remain linked to the original company and are not transferred to the individual account.</p>' +
            '<p class="sfpm-conversion-warning">Company members will lose access after finalization. Historical records remain preserved. Unsettled marketplace bookings transfer to the selected host; settled earnings and payouts remain with the original account.</p>' +
          '</div>' +
          '<div class="sfpm-conversion-actions"><button type="button" class="sfpm-conversion-cancel" data-conversion-close>Cancel</button><button type="button" class="sfpm-conversion-confirm" id="sfpm-conversion-confirm">Prepare Conversion</button></div>' +
        '</section>' +
      '</div>'
    );
    var modal = document.getElementById('sfpm-company-conversion-modal');
    modal.querySelectorAll('[data-conversion-close]').forEach(function (button) {
      button.addEventListener('click', function () { modal.remove(); });
    });
    modal.addEventListener('click', function (event) {
      if (event.target === modal) modal.remove();
    });
    var typeSelect = document.getElementById('sfpm-conversion-type');
    var confirmButton = document.getElementById('sfpm-conversion-confirm');
    var scopeText = document.getElementById('sfpm-conversion-scope');
    function updateConversionScope() {
      if (!scopeText) return;
      scopeText.textContent = typeSelect.value === 'marketplace_host'
        ? 'Marketplace Host only: published marketplace listings and their bookings transfer to the selected host. Company SaaS properties, reservations, guest records, calendar connections and financial records remain preserved under the company and are not available in the Marketplace Host dashboard.'
        : 'Individual Host SaaS: company properties transfer to the recipient’s personal billing account. Reservations, guests, calendar and financial history remain linked to the original company for audit, while the selected individual retains operational access. All other company members lose access.';
    }
    typeSelect.addEventListener('change', updateConversionScope);
    updateConversionScope();
    confirmButton.textContent = 'Preview Conversion';
    confirmButton.addEventListener('click', function () {
      var recipientSelect = document.getElementById('sfpm-conversion-recipient');
      var recipientId = recipientSelect.value;
      var conversionType = typeSelect.value;
      if (!recipientId) { hvAlert('Select an active company user first.'); return; }
      var recipientLabel = recipientSelect.options[recipientSelect.selectedIndex].text;
      var typeLabel = conversionType === 'individual_saas' ? 'Individual Host SaaS' : 'Marketplace Host only';
      var preview = document.getElementById('sfpm-conversion-preview');
      if (!preview) {
        preview = document.createElement('div');
        preview.id = 'sfpm-conversion-preview';
        preview.className = 'sfpm-conversion-capacity';
        confirmButton.parentNode.parentNode.insertBefore(preview, confirmButton.parentNode);
      }
      preview.innerHTML = '<strong>Conversion preview only</strong>' +
        '<p>Selected recipient: ' + safeText(recipientLabel) + '</p>' +
        '<p>Target account type: ' + safeText(typeLabel) + '</p>' +
        '<p>No changes have been made. This preview does not create a conversion request, change company access, transfer properties or bookings, or start billing. Actual conversion will be enabled after the required payment setup is ready.</p>';
      confirmButton.textContent = 'Preview Displayed';
      confirmButton.disabled = true;
    });
  }

  async function renderCompanyProfileTab() {
    if (!selectedCompany) return;
    var content = document.getElementById('sfpm-profile-content');
    content.innerHTML = '<div class="sfpm-profile-loading">Loading '+safeText(selectedCompany.name)+'…</div>';
    try {
      var db = await getClient();
      if (selectedCompanyTab === 'overview') {
        var profileData=await db.functions.invoke('platform-company-profile-data',{body:{company_id:selectedCompany.id}});
        if(profileData.error) throw profileData.error;
        var canViewCompanyUsers=!!(profileData.data.permissions&&profileData.data.permissions.can_view_users); var users=canViewCompanyUsers?(profileData.data.users||[]):[], props=profileData.data.properties||[]; var totalUsersText=canViewCompanyUsers?String(users.length):'Restricted'; var activeUsersText=canViewCompanyUsers?String(users.filter(function(u){return u.is_active;}).length):'Restricted';
        var activeProps=props.filter(function(p){return p.status==='Active';}).length;
        var canViewCompanyHost=platformCan('hosts_view')||platformCan('manage_listings_review');
        var companyHost=null;
        if(canViewCompanyHost){
          var hostResult=await db.from('marketplace_company_host_accounts').select('status,approved_at,approved_by,suspended_at,suspension_reason').eq('company_id',selectedCompany.id).maybeSingle();
          if(hostResult.error) throw hostResult.error;
          companyHost=hostResult.data;
        }
        var hostStatus=canViewCompanyHost?(companyHost?companyHost.status:'not_approved'):'Restricted';
        var companyActionButtons=(platformCan('companies_edit')?'<button type="button" class="sfpm-sub-create-btn" id="sfpm-company-edit">Edit Company Details</button>':'')+
          (platformCan('companies_suspend')?'<button type="button" class="sfpm-sub-secondary-btn" id="sfpm-company-toggle">'+(selectedCompany.is_active?'Deactivate Company':'Reactivate Company')+'</button>':'');
        var hostActionButton=selectedCompany.is_active&&(platformCan('hosts_view')||platformCan('manage_listings_review'))?(hostStatus==='active'
          ?(platformCan('hosts_suspend')?'<button type="button" data-company-host-action="suspend">Suspend Marketplace Host</button>':'')
          :(platformCan('hosts_approve')?'<button type="button" data-company-host-action="approve">Approve as Marketplace Host</button>':'')):'';
        content.innerHTML='<div class="sfpm-profile-actions">'+companyActionButtons+'</div><div class="sfpm-profile-kpis"><div class="sfpm-profile-kpi"><span>Total Users</span><strong>'+totalUsersText+'</strong></div><div class="sfpm-profile-kpi"><span>Active Users</span><strong>'+activeUsersText+'</strong></div><div class="sfpm-profile-kpi"><span>Total Properties</span><strong>'+props.length+'</strong></div><div class="sfpm-profile-kpi"><span>Active Properties</span><strong>'+activeProps+'</strong></div></div><div class="sfpm-profile-grid"><article class="sfpm-profile-card"><h2>Company Information</h2><div class="sfpm-profile-details"><div><span>Company Name</span><strong>'+safeText(selectedCompany.name||'—')+'</strong></div><div><span>Email</span><strong>'+safeText(selectedCompany.email||'—')+'</strong></div><div><span>Phone</span><strong>'+safeText(selectedCompany.phone||'—')+'</strong></div><div><span>Address</span><strong>'+safeText(selectedCompany.address||'—')+'</strong></div><div><span>Registration Date</span><strong>'+formatDate(selectedCompany.created_at)+'</strong></div><div><span>Company ID</span><strong>'+safeText(selectedCompany.id)+'</strong></div></div></article><article class="sfpm-profile-card"><h2>Account Summary</h2><div class="sfpm-profile-details"><div><span>Account Status</span><strong>'+(selectedCompany.is_active?'Active':'Inactive')+'</strong></div><div><span>Active Users</span><strong>'+activeUsersText+' / '+totalUsersText+'</strong></div><div><span>Active Properties</span><strong>'+activeProps+' / '+props.length+'</strong></div><div><span>Marketplace Host Status</span><strong>'+safeText(hostStatus)+'</strong></div><div class="sfpm-host-actions">'+hostActionButton+'</div>'+(companyHost&&companyHost.approved_at?'<div><span>Approved At</span><strong>'+formatDate(companyHost.approved_at)+'</strong></div>':'')+'</div></article></div>';
        var conversion = null;
        if (platformCan('company_conversions_manage') && platformCan('users_view')) {
          var conversionResult = await db.from('company_account_conversions')
            .select('id,conversion_type,status,recipient_user_id,target_billing_account_id,snapshot,created_at,completed_at')
            .eq('company_id', selectedCompany.id).maybeSingle();
          if (conversionResult.error) throw conversionResult.error;
          conversion = conversionResult.data;
        }
        if (conversion && conversion.status !== 'cancelled') {
          var recipientName = (users.find(function (u) { return u.id === conversion.recipient_user_id; }) || {}).full_name || '';
          if (!recipientName) {
            var recipientResult = await db.from('profiles').select('full_name').eq('id', conversion.recipient_user_id).maybeSingle();
            if (!recipientResult.error && recipientResult.data) recipientName = recipientResult.data.full_name || '';
          }
          var conversionLabel = conversion.conversion_type === 'individual_saas' ? 'Individual Host SaaS' : 'Marketplace Host';
          var conversionStatusLabel = conversion.status === 'completed' ? 'Completed' : conversion.status === 'awaiting_subscription' ? 'Awaiting subscription' : 'Ready to finalize';
          var actionBar = content.querySelector('.sfpm-profile-actions');
          if (actionBar) {
            actionBar.insertAdjacentHTML('beforeend',
              '<span class="sfpm-conversion-status is-' + safeText(conversion.status) + '">' +
              safeText(conversionLabel) + ' · ' + safeText(conversionStatusLabel) +
              (recipientName ? ' · ' + safeText(recipientName) : '') + '</span>');
          }
          var companyToggle = document.getElementById('sfpm-company-toggle');
          if (companyToggle) {
            companyToggle.disabled = true;
            companyToggle.title = 'Company conversion is pending or completed.';
          }
          var hostActions = content.querySelector('.sfpm-host-actions');
          if (hostActions) {
            hostActions.innerHTML = '<span class="sfpm-profile-note">' +
              (conversion.status === 'completed' ? 'Company Host suspended after conversion.' : 'Company Host will be suspended when conversion is finalized.') +
              '</span>';
          }
          if (conversion.status === 'ready_to_finalize' && platformCan('company_conversions_manage') && platformCan('users_view') && platformCan('users_edit')) {
            var finalizeButton = document.createElement('button');
            finalizeButton.type = 'button';
            finalizeButton.className = 'sfpm-sub-create-btn';
            finalizeButton.id = 'sfpm-company-conversion-finalize';
            finalizeButton.textContent = 'Finalize Conversion';
            if (actionBar) actionBar.appendChild(finalizeButton);
            finalizeButton.addEventListener('click', async function () {
              if (!await hvConfirm('Finalize this conversion now? Company SaaS access for all former company members will be removed.')) return;
              finalizeButton.disabled = true;
              finalizeButton.textContent = 'Finalizing…';
              try {
                var finalized = await db.rpc('platform_admin_finalize_company_conversion', { p_company_id: selectedCompany.id });
                if (finalized.error) throw finalized.error;
                hvAlert('Company conversion completed successfully.');
                await renderCompanyProfileTab();
              } catch (error) {
                hvAlert(error.message || 'Conversion could not be finalized. Confirm the subscription payment and resolve any remaining eligibility checks.');
                finalizeButton.disabled = false;
                finalizeButton.textContent = 'Finalize Conversion';
              }
            });
          } else if (conversion.status === 'awaiting_subscription' && actionBar) {
            var subscriptionNote = document.createElement('span');
            subscriptionNote.className = 'sfpm-profile-note';
            subscriptionNote.textContent = 'Waiting for the selected user to complete XPay checkout. Finalization is locked until the payment is confirmed.';
            actionBar.appendChild(subscriptionNote);
          }
        } else {
          var actionBar = content.querySelector('.sfpm-profile-actions');
          if (actionBar && platformCan('company_conversions_manage') && platformCan('users_view') && platformCan('users_edit') && !content.querySelector('#sfpm-company-convert')) {
            var convertButton = document.createElement('button');
            convertButton.type = 'button';
            convertButton.className = 'sfpm-sub-secondary-btn';
            convertButton.id = 'sfpm-company-convert';
            convertButton.textContent = 'Convert to Individual Host';
            actionBar.appendChild(convertButton);
            convertButton.addEventListener('click', function () {
              openCompanyConversionModal(users, activeProps);
            });
          }
        }

        var companyEditButton=document.getElementById('sfpm-company-edit');
        if(companyEditButton)companyEditButton.addEventListener('click',function(){renderCompanyEditForm();});
        var companyToggleButton=document.getElementById('sfpm-company-toggle');
        if(companyToggleButton)companyToggleButton.addEventListener('click',async function(){var next=!selectedCompany.is_active;if(!await hvConfirm((next?'Reactivate':'Deactivate')+' this company? Deactivation may block company users from normal SaaS operations.'))return;this.disabled=true;try{var change=await db.rpc('platform_admin_update_company',{p_company_id:selectedCompany.id,p_name:selectedCompany.name,p_email:selectedCompany.email,p_phone:selectedCompany.phone,p_address:selectedCompany.address,p_is_active:next});if(change.error)throw change.error;selectedCompany.is_active=next;companyRowsCache=companyRowsCache.map(function(c){return c.id===selectedCompany.id?Object.assign({},c,{is_active:next}):c;});await renderCompanyProfileTab();}catch(e){hvAlert(e.message||'Company status update failed.');this.disabled=false;}});

        var hostAction=content.querySelector('[data-company-host-action]');
        if(hostAction) hostAction.addEventListener('click',async function(){
          var action=hostAction.getAttribute('data-company-host-action');
          var reason=null;
          if(action==='suspend'){
            reason=await hvPrompt('Enter the reason for suspending this company Host account (minimum 3 characters):','',{title:'Suspend Marketplace Host',label:'Suspension reason',required:true});
            if(reason===null)return;
            reason=reason.trim();
            if(reason.length<3){hvAlert('Please enter a reason of at least 3 characters.');return;}
            if(!await hvConfirm('Suspend this company Host account? Its company users will no longer be able to publish Properties to Homes.'))return;
          }else if(!await hvConfirm('Approve or reactivate this company Host account?'))return;
          hostAction.disabled=true;
          try{
            var result=action==='approve'
              ?await db.rpc('hv_approve_company_host',{p_company_id:selectedCompany.id})
              :await db.rpc('hv_suspend_company_host',{p_company_id:selectedCompany.id,p_reason:reason});
            if(result.error) throw result.error;
            await renderCompanyProfileTab();
          }catch(error){hvAlert('Could not update Marketplace Host status: '+(error.message||'Unknown error'));hostAction.disabled=false;}
        });
      } else if (selectedCompanyTab === 'users') {
        if (!platformCan('users_view')) { content.innerHTML='<div class="sfpm-profile-note">User visibility permission required.</div>'; return; }
        var userData=await db.functions.invoke('platform-company-profile-data',{body:{company_id:selectedCompany.id}});
        if(userData.error) throw userData.error;
        var userRows=userData.data.users||[];
        content.innerHTML='<h2>Company Users</h2>'+profileTable(['Name','Job Title / Department','Role','Phone','Status'],userRows.map(function(u){return '<tr><td><strong>'+safeText(u.full_name||'Unnamed user')+'</strong></td><td>'+safeText([u.job_title,u.department].filter(Boolean).join(' / ')||'—')+'</td><td>'+safeText(u.role||'—')+'</td><td>'+safeText(u.phone||'—')+'</td><td>'+(u.is_active?'Active':'Inactive')+'</td></tr>';}));
      } else if (selectedCompanyTab === 'properties') {
        var propertyData=await db.functions.invoke('platform-company-profile-data',{body:{company_id:selectedCompany.id}});
        if(propertyData.error) throw propertyData.error;
        var propertyRows=propertyData.data.properties||[];
        content.innerHTML='<h2>Company Properties</h2>'+profileTable(['Property','Type','Location','Status','Occupancy'],propertyRows.map(function(p){return '<tr><td><strong>'+safeText(p.property_name||'Unnamed property')+'</strong></td><td>'+safeText(p.property_type||'—')+'</td><td>'+safeText(p.location||'—')+'</td><td>'+safeText(p.status||'—')+'</td><td>'+safeText(p.occupancy_status||'—')+'</td></tr>';}));
      } else if (selectedCompanyTab === 'activity') {
        if (!platformCan('audit_logs_view')) { content.innerHTML='<div class="sfpm-profile-note">Audit log permission required.</div>'; return; }
        var activityResult=await db.functions.invoke('platform-company-activity',{body:{company_id:selectedCompany.id}});
        if(activityResult.error) throw activityResult.error;
        var events=activityResult.data&&activityResult.data.events||[];
        var companyAudit=await db.from('platform_company_audit_logs').select('action,old_values,new_values,performed_by,created_at').eq('company_id',selectedCompany.id).order('created_at',{ascending:false}).limit(50);
        if(companyAudit.error)throw companyAudit.error;
        content.innerHTML='<div class="sfpm-activity-toolbar"><div><h2>Company Activity</h2><p>'+events.length+' recent events · newest first</p></div><button type="button" class="sfpm-activity-refresh" id="sfpm-activity-refresh"><i data-lucide="refresh-cw"></i> Refresh</button></div>' +
          (events.length?'<div class="sfpm-activity-list">'+events.map(function(e){return '<article class="sfpm-activity-item"><div class="sfpm-activity-icon"><i data-lucide="'+(e.source==='Maintenance'?'wrench':e.source==='Housekeeping'?'sparkles':e.source==='Expenses'?'wallet':e.source==='Properties'?'house':e.source==='Departments'?'users':e.source==='Calendar sync'?'calendar-sync':'shield-check')+'"></i></div><div class="sfpm-activity-main"><div class="sfpm-activity-top"><strong>'+safeText(e.action)+'</strong><span>'+formatDate(e.occurred_at)+'</span></div><div class="sfpm-activity-meta">'+safeText(e.source)+' · '+safeText(e.actor_name||'System')+'</div><div class="sfpm-activity-details">'+safeText(e.details||'')+'</div></div></article>';}).join('')+'</div>':'<div class="sfpm-profile-note">No activity records were found for this company yet.</div>');
        var auditRows=(companyAudit.data||[]).map(function(a){var who=a.performed_by||'Platform Admin';var changes=Object.keys(a.new_values||{}).filter(function(k){return JSON.stringify((a.old_values||{})[k])!==JSON.stringify((a.new_values||{})[k]);}).map(function(k){return k+': '+String((a.old_values||{})[k]??'—')+' → '+String((a.new_values||{})[k]??'—');}).join(' · ');return '<article class="sfpm-activity-item"><div class="sfpm-activity-icon"><i data-lucide="shield-check"></i></div><div class="sfpm-activity-main"><div class="sfpm-activity-top"><strong>'+safeText(a.action.replace(/_/g,' '))+'</strong><span>'+formatDate(a.created_at)+'</span></div><div class="sfpm-activity-meta">Platform Administration · '+safeText(who)+'</div><div class="sfpm-activity-details">'+safeText(changes||'No field differences recorded')+'</div></div></article>';}).join('');
        content.insertAdjacentHTML('beforeend','<h2>Platform Administration Audit</h2>'+(auditRows||'<div class="sfpm-profile-note">No platform administration changes recorded.</div>'));
        var refresh=document.getElementById('sfpm-activity-refresh');
        if(refresh) refresh.addEventListener('click',renderCompanyProfileTab);
      } else if (selectedCompanyTab === 'subscription') {
        if (!platformCan('saas_view')) { content.innerHTML='<div class="sfpm-profile-note">Subscription visibility permission required.</div>'; return; }
        var accountResult=await db.from('billing_accounts').select('id,account_name,account_type,status,created_at').eq('company_id',selectedCompany.id).order('created_at',{ascending:false});
        if(accountResult.error)throw accountResult.error;
        var accounts=accountResult.data||[],accountIds=accounts.map(function(a){return a.id;}),subs=[];
        if(accountIds.length){var sr=await db.from('subscriptions').select('id,billing_account_id,status,billing_cycle,starts_at,current_period_start,current_period_end,total_snapshot,currency,plan_id,unit_count').in('billing_account_id',accountIds).order('created_at',{ascending:false});if(sr.error)throw sr.error;subs=sr.data||[];}
        content.innerHTML='<div class="sfpm-profile-actions"><button type="button" class="sfpm-sub-create-btn" id="sfpm-company-billing">Open Subscription Management</button></div><h2>Company Billing Accounts</h2>'+profileTable(['Account','Type','Status','Created'],accounts.map(function(a){return '<tr><td><strong>'+safeText(a.account_name||a.id)+'</strong><small>'+safeText(a.id)+'</small></td><td>'+safeText(a.account_type)+'</td><td>'+safeText(a.status)+'</td><td>'+formatDate(a.created_at)+'</td></tr>';}))+'<h2>Subscriptions</h2>'+profileTable(['Subscription','Status','Cycle','Units','Period','Total'],subs.map(function(s){return '<tr><td><strong>'+safeText(s.plan_id||s.id)+'</strong><small>'+safeText(s.id)+'</small></td><td>'+safeText(s.status)+'</td><td>'+safeText(s.billing_cycle||'custom')+'</td><td>'+safeText(s.unit_count)+'</td><td>'+formatDate(s.current_period_start||s.starts_at)+' – '+formatDate(s.current_period_end)+'</td><td>'+safeText(s.total_snapshot==null?'—':Number(s.total_snapshot).toLocaleString()+' '+(s.currency||''))+'</td></tr>';}));
        document.getElementById('sfpm-company-billing').addEventListener('click',function(){showPlatformView('subscriptions');});
      } else {
        var messages={
          subscription:'Subscription management will be connected after the company plans, billing cycles and payment records are implemented.',
          branches:'Branch management will be connected after the company branch structure and branch-level access rules are implemented.'
        };
        content.innerHTML='<div class="sfpm-profile-note"><strong>'+({subscription:'Subscription',branches:'Branches'}[selectedCompanyTab])+'</strong><br>'+messages[selectedCompanyTab]+'</div>';
      }
    } catch(error) {
      console.error('Company profile load error:',error);
      content.innerHTML='<div class="sfpm-profile-note">Could not load this section: '+safeText(error.message||'Unknown error')+'. Check the browser console for details.</div>';
    }
    icons();
  }
  root.querySelectorAll('[data-profile-tab]').forEach(function(button){
    button.addEventListener('click',function(){
      selectedCompanyTab=button.dataset.profileTab;
      root.querySelectorAll('[data-profile-tab]').forEach(function(tab){tab.classList.toggle('active',tab===button);});
      renderCompanyProfileTab();
    });
  });
  document.getElementById('sfpm-back-companies').addEventListener('click',function(){
    document.getElementById('sfpm-company-profile').hidden=true;
    document.getElementById('sfpm-companies-view').hidden=false;
    renderCompaniesView();
  });
  root.addEventListener('click',function(event){
    var target=event.target.closest('[data-company-id]');
    if(target) showCompanyProfile(target.getAttribute('data-company-id'));
  });
  var companyRowsElement = document.getElementById('sfpm-company-rows');
  var companyMobileElement = document.getElementById('sfpm-company-mobile-list');
  function openCompanyFromEvent(event) {
    var card = event.target.closest('[data-company-id]');
    if (!card) return;
    showCompanyProfile(card.getAttribute('data-company-id'));
  }
  if (companyRowsElement) {
    companyRowsElement.addEventListener('click', openCompanyFromEvent);
    companyRowsElement.addEventListener('keydown', function(event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCompanyFromEvent(event); }
    });
  }
  if (companyMobileElement) {
    companyMobileElement.addEventListener('click', openCompanyFromEvent);
    companyMobileElement.addEventListener('keydown', function(event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCompanyFromEvent(event); }
    });
  }
  function renderCompaniesView() {
    var query = (document.getElementById('sfpm-company-search').value || '').trim().toLowerCase();
    var status = document.getElementById('sfpm-company-status').value;
    var filtered = companyRowsCache.filter(function (company) {
      var matchText = [company.name,company.email,company.phone,company.address].join(' ').toLowerCase().indexOf(query) !== -1;
      var matchStatus = status === 'all' || (status === 'active' ? company.is_active === true : company.is_active !== true);
      return matchText && matchStatus;
    });
    document.getElementById('sfpm-company-result-count').textContent = filtered.length + ' of ' + companyRowsCache.length + ' companies';
    var rows = document.getElementById('sfpm-company-rows');
    var mobile = document.getElementById('sfpm-company-mobile-list');
    if (!filtered.length) {
      rows.innerHTML = '<tr><td colspan="6" class="sfpm-company-empty">No companies match your search.</td></tr>';
      mobile.innerHTML = '<div class="sfpm-company-empty">No companies match your search.</div>';
      return;
    }
    rows.innerHTML = filtered.map(function (company) {
      return '<tr data-company-id="'+safeText(company.id)+'" tabindex="0" role="button" aria-label="Open '+safeText(company.name||'company')+' profile"><td><span class="sfpm-company-name">' + safeText(company.name || 'Unnamed company') + '</span><span class="sfpm-company-meta">ID: ' + safeText(company.id.slice(0,8)) + '…</span></td><td><div class="sfpm-company-contact"><span>' + safeText(company.email || '—') + '</span><span>' + safeText(company.phone || '—') + '</span></div></td><td>' + company.total_users + ' <span class="sfpm-company-meta">(' + company.active_users + ' active)</span></td><td>' + company.active_properties + ' <span class="sfpm-company-meta">of ' + company.total_properties + ' total</span></td><td>' + formatDate(company.created_at) + '</td><td><span class="sfpm-company-status ' + (company.is_active ? 'active' : 'inactive') + '">' + (company.is_active ? 'Active' : 'Inactive') + '</span></td></tr>';
    }).join('');
    mobile.innerHTML = filtered.map(function (company) {
      return '<article class="sfpm-company-mobile-card" data-company-id="'+safeText(company.id)+'" role="button" tabindex="0"><div class="sfpm-company-mobile-head"><div><strong class="sfpm-company-name">' + safeText(company.name || 'Unnamed company') + '</strong><span class="sfpm-company-meta">' + safeText(company.email || company.phone || 'No contact details') + '</span></div><span class="sfpm-company-status ' + (company.is_active ? 'active' : 'inactive') + '">' + (company.is_active ? 'Active' : 'Inactive') + '</span></div><div class="sfpm-company-mobile-grid"><div><span>Total users</span><strong>' + company.total_users + ' (' + company.active_users + ' active)</strong></div><div><span>Active properties</span><strong>' + company.active_properties + ' / ' + company.total_properties + '</strong></div><div><span>Registered</span><strong>' + formatDate(company.created_at) + '</strong></div><div><span>Company ID</span><strong>' + safeText(company.id.slice(0,8)) + '…</strong></div></div></article>';
    }).join('');
  }
  async function loadCompaniesView() {
    var rows = document.getElementById('sfpm-company-rows');
    if (companiesLoaded) { renderCompaniesView(); return; }
    rows.innerHTML = '<tr><td colspan="6" class="sfpm-company-empty">Loading companies from Production…</td></tr>';
    try {
      var db = await getClient();
      var results = await Promise.all([
        db.from('companies').select('id,name,email,phone,address,is_active,created_at').order('created_at',{ascending:false}),
        db.from('profiles').select('company_id,is_active'),
        db.from('properties').select('company_id,status')
      ]);
      results.forEach(function (result) { if (result.error) throw result.error; });
      var profiles = results[1].data || [];
      var properties = results[2].data || [];
      companyRowsCache = (results[0].data || []).map(function (company) {
        var users = profiles.filter(function (profile) { return profile.company_id === company.id; });
        var units = properties.filter(function (property) { return property.company_id === company.id; });
        return Object.assign({}, company, {
          total_users: users.length,
          active_users: users.filter(function (profile) { return profile.is_active === true; }).length,
          total_properties: units.length,
          active_properties: units.filter(function (property) { return property.status === 'Active'; }).length
        });
      });
      var active = companyRowsCache.filter(function (company) { return company.is_active === true; }).length;
      document.getElementById('sfpm-comp-total').textContent = companyRowsCache.length;
      document.getElementById('sfpm-comp-active').textContent = active;
      document.getElementById('sfpm-comp-inactive').textContent = companyRowsCache.length - active;
      document.getElementById('sfpm-comp-properties').textContent = companyRowsCache.reduce(function (sum, company) { return sum + company.active_properties; }, 0);
      companiesLoaded = true;
      renderCompaniesView();
    } catch (error) {
      console.error('Platform companies load error:', error);
      rows.innerHTML = '<tr><td colspan="6" class="sfpm-company-empty">Could not load companies: ' + safeText(error.message || 'Unknown error') + '</td></tr>';
      document.getElementById('sfpm-company-mobile-list').textContent = 'Could not load companies. Please refresh and try again.';
    }
  }
  var companySearch = document.getElementById('sfpm-company-search');
  var companyStatus = document.getElementById('sfpm-company-status');
  if (companySearch) companySearch.addEventListener('input', renderCompaniesView);
  if (companyStatus) companyStatus.addEventListener('change', renderCompaniesView);

  async function getClient() {
    if (window.StayFlowClientPromise) {
      var sharedClient = await window.StayFlowClientPromise;
      if (sharedClient) return sharedClient;
    }
    if (window.StayFlowSupabase) return window.StayFlowSupabase;
    if (!window.supabase || !window.supabase.createClient) {
      await new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
        script.onload = resolve;
        script.onerror = function () { reject(new Error('Could not load Supabase client.')); };
        document.head.appendChild(script);
      });
    }
    var client = window.supabase.createClient(
      'https://lgqqdtbctaabhvokztmh.supabase.co',
      'sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh'
    );
    window.StayFlowSupabase = client;
    return client;
  }


  var btIsOwner = false;
  function btMoney(value,currency){return new Intl.NumberFormat('en-EG',{style:'currency',currency:(currency||'EGP').trim(),maximumFractionDigits:2}).format(Number(value||0));}
  async function loadBankTransfers(){
    var rows=document.getElementById('sfpm-bt-rows'),mobile=document.getElementById('sfpm-bt-mobile');
    if(!rows)return;
    rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Loading bank transfer submissions…</td></tr>';
    try{
      var db=await getClient();
      var ownerResult=await db.rpc('sf_billing_is_platform_owner');
      if(ownerResult.error)throw ownerResult.error;
      btIsOwner=ownerResult.data===true;
      var result=await db.from('bank_transfer_submissions')
        .select('id,billing_account_id,invoice_id,payment_id,sender_name,bank_name,transfer_reference,transfer_date,claimed_amount,currency,proof_storage_path,created_at')
        .eq('status','submitted').order('created_at',{ascending:true});
      if(result.error)throw result.error;
      var submissions=result.data||[];
      document.getElementById('sfpm-bt-count').textContent=submissions.length;
      var note=document.getElementById('sfpm-bt-access-note');
      note.hidden=btIsOwner;
      note.textContent=btIsOwner?'':'Read-only access. Only Platform Owner can open proofs and approve or reject transfers.';
      if(!submissions.length){rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">No bank transfers are awaiting review.</td></tr>';mobile.innerHTML='';return;}
      var accountIds=[...new Set(submissions.map(function(s){return s.billing_account_id;}))];
      var invoiceIds=[...new Set(submissions.map(function(s){return s.invoice_id;}).filter(Boolean))];
      var [accountsResult,invoicesResult]=await Promise.all([
        db.from('billing_accounts').select('id,account_name').in('id',accountIds),
        invoiceIds.length?db.from('invoices').select('id,invoice_number').in('id',invoiceIds):Promise.resolve({data:[],error:null})
      ]);
      if(accountsResult.error)throw accountsResult.error;if(invoicesResult.error)throw invoicesResult.error;
      var accountMap={},invoiceMap={};
      (accountsResult.data||[]).forEach(function(a){accountMap[a.id]=a.account_name;});
      (invoicesResult.data||[]).forEach(function(i){invoiceMap[i.id]=i.invoice_number;});
      var cards=[];
      for(var i=0;i<submissions.length;i++){
        var s=submissions[i],proofUrl='';
        if(btIsOwner){
          var signed=await db.storage.from('billing-payment-proofs').createSignedUrl(s.proof_storage_path,300);
          if(!signed.error&&signed.data)proofUrl=signed.data.signedUrl;
        }
        var proof=proofUrl?'<a class="sfpm-bt-proof" href="'+safeText(proofUrl)+'" target="_blank" rel="noopener">View proof</a>':'<span class="sfpm-bt-muted">Owner access required</span>';
        var actions=btIsOwner?'<button class="sfpm-bt-approve" data-bt-approve="'+safeText(s.id)+'">Approve</button><button class="sfpm-bt-reject" data-bt-reject="'+safeText(s.id)+'">Reject</button>':'<span class="sfpm-bt-muted">View only</span>';
        cards.push({s:s,account:accountMap[s.billing_account_id]||'Billing account',invoice:invoiceMap[s.invoice_id]||'—',proof:proof,actions:actions});
      }
      rows.innerHTML=cards.map(function(x){var s=x.s;return '<tr><td><strong>'+safeText(x.account)+'</strong></td><td>'+safeText(x.invoice)+'</td><td>'+safeText(s.sender_name)+'</td><td>'+safeText(s.transfer_reference)+'</td><td>'+formatDate(s.transfer_date)+'</td><td>'+btMoney(s.claimed_amount,s.currency)+'</td><td>'+x.proof+'</td><td><div class="sfpm-bt-actions">'+x.actions+'</div></td></tr>';}).join('');
      mobile.innerHTML=cards.map(function(x){var s=x.s;return '<article class="sfpm-bt-card"><div><strong>'+safeText(x.account)+'</strong><span>'+safeText(x.invoice)+'</span></div><p>Sender: '+safeText(s.sender_name)+'</p><p>Reference: '+safeText(s.transfer_reference)+'</p><p>Date: '+formatDate(s.transfer_date)+' · '+btMoney(s.claimed_amount,s.currency)+'</p><div class="sfpm-bt-card-actions">'+x.proof+x.actions+'</div></article>';}).join('');
      root.querySelectorAll('[data-bt-approve]').forEach(function(button){button.addEventListener('click',async function(){
        if(!await hvConfirm('Confirm that the bank transfer has been verified and the exact amount has reached the StayFlow bank account?'))return;
        button.disabled=true;try{var r=await db.rpc('sf_billing_approve_bank_transfer',{p_submission_id:button.dataset.btApprove,p_review_notes:'Verified by Platform Owner'});if(r.error)throw r.error;hvAlert('Transfer approved and subscription payment processed.');loadBankTransfers();}catch(e){hvAlert(e.message||'Approval failed.');button.disabled=false;}
      });});
      root.querySelectorAll('[data-bt-reject]').forEach(function(button){button.addEventListener('click',async function(){
        var reason=await hvPrompt('Enter the reason for rejecting this bank transfer:');if(!reason||reason.trim().length<3)return;
        button.disabled=true;try{var r=await db.rpc('sf_billing_reject_bank_transfer',{p_submission_id:button.dataset.btReject,p_review_notes:reason.trim()});if(r.error)throw r.error;hvAlert('Transfer rejected. The customer can submit a corrected proof.');loadBankTransfers();}catch(e){hvAlert(e.message||'Rejection failed.');button.disabled=false;}
      });});
      icons();
    }catch(error){console.error('Bank transfer review error:',error);rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Could not load transfers: '+safeText(error.message||'Unknown error')+'</td></tr>';mobile.textContent='Could not load bank transfers.';}
  }
  var btRefresh=document.getElementById('sfpm-bt-refresh');
  if(btRefresh)btRefresh.addEventListener('click',loadBankTransfers);


  var subscriptionData={accounts:[],plans:[],methods:[]};
  function subMoney(v){return new Intl.NumberFormat('en-EG',{style:'currency',currency:'EGP',maximumFractionDigits:2}).format(Number(v||0));}
  async function loadSubscriptions(){
    var rows=document.getElementById('sfpm-sub-rows');
    rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Loading subscriptions…</td></tr>';
    try{
      var db=await getClient();
      var owner=await db.rpc('sf_billing_is_platform_owner');
      if(owner.error)throw owner.error;
      if(owner.data!==true){['sfpm-ba-create','sfpm-free-grant','sfpm-member-add','sfpm-member-remove'].forEach(function(id){var x=document.getElementById(id);if(x)x.disabled=true;});
        document.getElementById('sfpm-sub-note').hidden=false;
        document.getElementById('sfpm-sub-note').textContent='Read-only access. Only Platform Owner can create subscription checkouts.';
        document.getElementById('sfpm-sub-create-btn').disabled=true;
      }else{
        document.getElementById('sfpm-sub-note').hidden=true;
        document.getElementById('sfpm-sub-create-btn').disabled=false;
      }
      var results=await Promise.all([
        db.from('billing_accounts').select('id,account_name,account_type').eq('status','active').order('account_name'),
        db.from('subscription_plans').select('id,plan_code,plan_name,account_type,min_units,max_units,is_unlimited').eq('is_active',true).order('display_order'),
        db.from('payment_methods').select('id,method_code,display_name,method_type').eq('is_active',true).eq('is_customer_visible',true).neq('method_type','wallet').order('display_order'),
        db.from('subscriptions').select('id,billing_account_id,plan_id,status,unit_count,billing_cycle,starts_at,current_period_start,current_period_end,total_snapshot,currency').order('created_at',{ascending:false}).limit(200)
      ]);
      results.forEach(function(x){if(x.error)throw x.error;});
      subscriptionData.accounts=results[0].data||[];subscriptionData.plans=results[1].data||[];subscriptionData.methods=results[2].data||[];if(owner.data===true)await loadBillingAdminOptions();fillBillingAdminAccounts();
      var accountSelect=document.getElementById('sfpm-sub-account');
      accountSelect.innerHTML='<option value="">Choose billing account</option>'+subscriptionData.accounts.map(function(a){return '<option value="'+safeText(a.id)+'">'+safeText(a.account_name)+' · '+safeText(a.account_type)+'</option>';}).join('');
      document.getElementById('sfpm-sub-method').innerHTML='<option value="">Choose payment method</option>'+subscriptionData.methods.map(function(m){return '<option value="'+safeText(m.id)+'">'+safeText(m.display_name)+'</option>';}).join('');
      var accountMap={},planMap={};
      subscriptionData.accounts.forEach(function(a){accountMap[a.id]=a.account_name;});
      subscriptionData.plans.forEach(function(p){planMap[p.id]=p.plan_name;});
      var subs=results[3].data||[];
      document.getElementById('sfpm-sub-count').textContent=subs.length+' records';
      rows.innerHTML=subs.length?subs.map(function(s){var action=['scheduled','pending'].includes(s.status)?'<button type="button" data-cancel-sub="'+safeText(s.id)+'">Cancel pending</button>':'—';return '<tr><td>'+safeText(accountMap[s.billing_account_id]||'—')+'</td><td>'+safeText(planMap[s.plan_id]||'—')+'</td><td>'+safeText(s.unit_count==null?'Unlimited':s.unit_count)+'</td><td>'+safeText(s.billing_cycle)+'</td><td><span class="sfpm-sub-status">'+safeText(s.status)+'</span></td><td>'+formatDate(s.current_period_start||s.starts_at)+'</td><td>'+formatDate(s.current_period_end)+'</td><td>'+subMoney(s.total_snapshot)+'</td><td>'+action+'</td></tr>';}).join(''):'<tr><td colspan="9" class="sfpm-company-empty">No subscriptions have been created.</td></tr>';
      rows.querySelectorAll('[data-cancel-sub]').forEach(function(b){b.addEventListener('click',async function(){var reason=await hvPrompt('Cancellation reason:');if(!reason||reason.trim().length<3)return;if(!await hvConfirm('Cancel this pending checkout?'))return;try{var db=await getClient();var r=await db.rpc('sf_billing_admin_cancel_pending_checkout',{p_subscription_id:b.getAttribute('data-cancel-sub'),p_reason:reason.trim()});if(r.error)throw r.error;hvAlert('Pending checkout cancelled.');await loadSubscriptions();}catch(e){hvAlert(e.message||'Cancellation failed.');}});});
      document.getElementById('sfpm-sub-mobile').innerHTML=subs.map(function(s){return '<article class="sfpm-sub-card"><strong>'+safeText(accountMap[s.billing_account_id]||'Billing account')+'</strong><span>'+safeText(planMap[s.plan_id]||'Plan')+' · '+safeText(s.billing_cycle)+'</span><span>Status: '+safeText(s.status)+' · '+subMoney(s.total_snapshot)+'</span><span>'+formatDate(s.current_period_start||s.starts_at)+' – '+formatDate(s.current_period_end)+'</span></article>';}).join('');
      refreshSubscriptionPlans();
    }catch(e){console.error('Subscription management load error:',e);rows.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Could not load subscriptions: '+safeText(e.message||'Unknown error')+'</td></tr>';}
  }
  function refreshSubscriptionPlans(){
    var account=subscriptionData.accounts.find(function(a){return a.id===document.getElementById('sfpm-sub-account').value;});
    var plans=subscriptionData.plans.filter(function(p){return account&&(account.account_type==='personal'?p.account_type==='personal':['company','enterprise'].includes(p.account_type));});
    document.getElementById('sfpm-sub-plan').innerHTML='<option value="">Choose plan</option>'+plans.map(function(p){return '<option value="'+safeText(p.id)+'">'+safeText(p.plan_name)+' ('+p.min_units+'–'+(p.max_units==null?'Unlimited':p.max_units)+' units)</option>';}).join('');
  }
  document.getElementById('sfpm-sub-account').addEventListener('change',refreshSubscriptionPlans);
  document.getElementById('sfpm-sub-create-btn').addEventListener('click',async function(){
    var btn=this,accountId=document.getElementById('sfpm-sub-account').value,planId=document.getElementById('sfpm-sub-plan').value,cycle=document.getElementById('sfpm-sub-cycle').value,methodId=document.getElementById('sfpm-sub-method').value;
    if(!accountId||!planId||!methodId){hvAlert('Choose a billing account, plan, billing cycle and payment method.');return;}
    if(!await hvConfirm('Create a subscription checkout, invoice and pending payment for this billing account? The subscription will not activate until payment is verified.'))return;
    btn.disabled=true;btn.textContent='Creating…';
    try{
      var db=await getClient();
      var result=await db.rpc('sf_billing_create_subscription_checkout',{p_billing_account_id:accountId,p_plan_id:planId,p_billing_cycle:cycle,p_payment_method_id:methodId,p_idempotency_key:'platform-'+crypto.randomUUID()});
      if(result.error)throw result.error;
      var data=result.data||{};
      document.getElementById('sfpm-sub-result').hidden=false;
      document.getElementById('sfpm-sub-result').textContent='Checkout created. Subscription: '+(data.subscription_id||'—')+' · Invoice: '+(data.invoice_number||data.invoice_id||'—')+' · Total: '+subMoney(data.total_amount||data.total);
      await loadSubscriptions();
    }catch(e){hvAlert(e.message||'Could not create subscription checkout.');}
    finally{btn.disabled=false;btn.textContent='Create Subscription Checkout';}
  });
  var subRefresh=document.getElementById('sfpm-sub-refresh');
  if(subRefresh)subRefresh.addEventListener('click',loadSubscriptions);


  async function loadBillingAdminOptions(){
    var db=await getClient();
    var rs=await Promise.all([db.from('companies').select('id,name,is_active').eq('is_active',true).order('name'),db.from('profiles').select('id,full_name,company_id,role,is_active').eq('is_active',true).order('full_name')]);
    rs.forEach(function(x){if(x.error)throw x.error;});
    var cs=rs[0].data||[],us=rs[1].data||[];
    document.getElementById('sfpm-ba-company').innerHTML='<option value="">Choose company</option>'+cs.map(function(x){return '<option value="'+safeText(x.id)+'">'+safeText(x.name)+'</option>';}).join('');
    var opts='<option value="">Choose active user</option>'+us.map(function(x){return '<option value="'+safeText(x.id)+'">'+safeText(x.full_name||x.id)+'</option>';}).join('');
    document.getElementById('sfpm-ba-owner').innerHTML=opts;document.getElementById('sfpm-member-user').innerHTML=opts;
  }
  function fillBillingAdminAccounts(){
    var opts='<option value="">Choose Billing Account</option>'+subscriptionData.accounts.map(function(x){return '<option value="'+safeText(x.id)+'">'+safeText(x.account_name)+'</option>';}).join('');
    ['sfpm-free-account','sfpm-member-account'].forEach(function(id){var e=document.getElementById(id);if(e)e.innerHTML=opts;});refreshAdminFreePlans();
  }
  function refreshAdminFreePlans(){
    var a=subscriptionData.accounts.find(function(x){return x.id===document.getElementById('sfpm-free-account').value;});
    var ps=subscriptionData.plans.filter(function(p){return a&&(a.account_type==='personal'?p.account_type==='personal':['company','enterprise'].includes(p.account_type));});
    document.getElementById('sfpm-free-plan').innerHTML='<option value="">Choose plan</option>'+ps.map(function(p){return '<option value="'+safeText(p.id)+'">'+safeText(p.plan_name)+'</option>';}).join('');
  }
  document.getElementById('sfpm-free-account').addEventListener('change',refreshAdminFreePlans);
  document.getElementById('sfpm-ba-type').addEventListener('change',function(){document.getElementById('sfpm-ba-company').disabled=this.value!=='company';});
  document.getElementById('sfpm-ba-create').addEventListener('click',async function(){
    var t=document.getElementById('sfpm-ba-type').value,c=document.getElementById('sfpm-ba-company').value,o=document.getElementById('sfpm-ba-owner').value;
    if(!o||(t==='company'&&!c)){hvAlert('Choose company and account owner.');return;}if(!await hvConfirm('Create this '+t+' Billing Account?'))return;
    try{var db=await getClient();var r=await db.rpc('sf_billing_admin_create_account',{p_account_type:t,p_owner_user_id:o,p_company_id:t==='company'?c:null});if(r.error)throw r.error;var x=document.getElementById('sfpm-ba-result');x.hidden=false;x.textContent='Created: '+r.data.account_name;await loadSubscriptions();}catch(e){hvAlert(e.message||'Creation failed.');}
  });
  document.getElementById('sfpm-free-grant').addEventListener('click',async function(){
    var a=document.getElementById('sfpm-free-account').value,p=document.getElementById('sfpm-free-plan').value,d=Number(document.getElementById('sfpm-free-days').value),reason=document.getElementById('sfpm-free-reason').value.trim(),dt=document.getElementById('sfpm-free-start').value;
    if(!a||!p||!Number.isInteger(d)||d<1||d>3650||reason.length<3){hvAlert('Complete all free subscription fields.');return;}if(!await hvConfirm('Grant free subscription for '+d+' days?'))return;
    try{var db=await getClient();var r=await db.rpc('sf_billing_admin_grant_free_subscription',{p_billing_account_id:a,p_plan_id:p,p_duration_days:d,p_starts_at:dt?new Date(dt+'T00:00:00').toISOString():null,p_reason:reason});if(r.error)throw r.error;var x=document.getElementById('sfpm-free-result');x.hidden=false;x.textContent='Granted. Subscription ID: '+r.data.subscription_id;await loadSubscriptions();}catch(e){hvAlert(e.message||'Grant failed.');}
  });
  document.getElementById('sfpm-member-add').addEventListener('click',async function(){
    var a=document.getElementById('sfpm-member-account').value,u=document.getElementById('sfpm-member-user').value,role=document.getElementById('sfpm-member-role').value;if(!a||!u){hvAlert('Choose account and user.');return;}
    try{var db=await getClient();var r=await db.rpc('sf_billing_admin_manage_member',{p_billing_account_id:a,p_user_id:u,p_member_role:role,p_operation:'add'});if(r.error)throw r.error;hvAlert('Member saved.');}catch(e){hvAlert(e.message||'Member update failed.');}
  });
  document.getElementById('sfpm-member-remove').addEventListener('click',async function(){
    var a=document.getElementById('sfpm-member-account').value,u=document.getElementById('sfpm-member-user').value;if(!a||!u){hvAlert('Choose account and user.');return;}if(!await hvConfirm('Remove this member?'))return;
    try{var db=await getClient();var r=await db.rpc('sf_billing_admin_manage_member',{p_billing_account_id:a,p_user_id:u,p_member_role:'member',p_operation:'remove'});if(r.error)throw r.error;hvAlert('Member removed.');}catch(e){hvAlert(e.message||'Member removal failed.');}
  });


  var allListingsCache=[];
  var allListingHosts={},allListingCompanies={};
  function listingStatusLabel(v){return String(v||'unknown').replace(/_/g,' ').replace(/\\b\\w/g,function(x){return x.toUpperCase();});}
  function listingStatusClass(v){return String(v||'unknown').toLowerCase().replace(/[^a-z0-9_-]/g,'-');}
  function allListingData(x){var d=x.listing_data||{};if(typeof d==='string'){try{d=JSON.parse(d);}catch(e){d={};}}return d;}
  function renderAllListings(){
    var q=(document.getElementById('sfpm-listings-search').value||'').trim().toLowerCase(),st=document.getElementById('sfpm-listings-status').value,ht=document.getElementById('sfpm-listings-host-type').value;
    var items=allListingsCache.filter(function(x){var d=allListingData(x),b=d.basic_information||{},l=d.location||{},h=allListingHosts[x.host_user_id]||{},co=allListingCompanies[x.company_id]||{},hay=[x.title,b.title,h.full_name,co.name,l.city,l.neighborhood,l.country,x.id].join(' ').toLowerCase();return(!q||hay.indexOf(q)>=0)&&(st==='all'||x.publication_status===st)&&(ht==='all'||(ht==='company'?!!x.company_id:!x.company_id));});
    document.getElementById('sfpm-listings-result-count').textContent=items.length+' of '+allListingsCache.length+' listings';
    var tbody=document.getElementById('sfpm-all-listings-rows');
    if(!items.length){tbody.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">No listings match these filters.</td></tr>';return;}
    tbody.innerHTML=items.map(function(x){var d=allListingData(x),b=d.basic_information||{},l=d.location||{},p=d.pricing||{},h=allListingHosts[x.host_user_id]||{},co=allListingCompanies[x.company_id]||{},price=p.nightly_price==null?'—':Number(p.nightly_price).toLocaleString()+' '+(p.currency||x.listing_currency||''),loc=[l.neighborhood,l.city,l.country].filter(Boolean).join(', ')||'—';return '<tr><td><strong>'+safeText(b.title||x.title||'Untitled listing')+'</strong><small>'+safeText(x.id.slice(0,8))+' · '+(x.source_property_id?'SaaS property':'Marketplace host')+'</small></td><td>'+safeText(co.name||h.full_name||'Individual host')+'<small>'+(x.company_id?'Company host':'Individual host')+'</small></td><td>'+safeText(loc)+'</td><td>'+safeText(price)+'</td><td>'+safeText(listingStatusLabel(x.booking_mode))+'</td><td><span class="sfpm-listing-status '+listingStatusClass(x.publication_status)+'">'+safeText(listingStatusLabel(x.publication_status))+'</span></td><td>'+formatDate(x.created_at)+'</td><td><button type="button" class="sfpm-listing-view-btn" data-open-listing="'+safeText(x.id)+'">View</button></td></tr>';}).join('');
    tbody.querySelectorAll('[data-open-listing]').forEach(function(b){b.addEventListener('click',function(){openAllListing(b.getAttribute('data-open-listing'));});});
  }
  async function openAllListing(id){
    var x=allListingsCache.find(function(v){return v.id===id;});if(!x)return;var d=allListingData(x),b=d.basic_information||{},l=d.location||{},p=d.pricing||{},pd=d.property_details||{},a=d.availability||{},r=d.house_rules||{},photos=Array.isArray(d.photos)?d.photos:[],h=allListingHosts[x.host_user_id]||{},co=allListingCompanies[x.company_id]||{},panel=document.getElementById('sfpm-listing-inspector');
    var field=function(k,v){return '<div><span>'+safeText(k)+'</span><strong>'+safeText(v==null||v===''?'—':String(v))+'</strong></div>';};
    panel.hidden=false;panel.innerHTML='<div class="sfpm-listing-inspector-head"><div><span>LISTING DETAILS</span><h2>'+safeText(b.title||x.title)+'</h2><p>'+safeText([l.neighborhood,l.city,l.country].filter(Boolean).join(', '))+'</p></div><button type="button" id="sfpm-listing-inspector-close">×</button></div><div class="sfpm-listing-inspector-meta"><span class="sfpm-listing-status '+listingStatusClass(x.publication_status)+'">'+safeText(listingStatusLabel(x.publication_status))+'</span><span>'+safeText(x.id)+'</span></div><div class="sfpm-listing-inspector-grid">'+field('Host',co.name||h.full_name||'Individual host')+field('Host type',x.company_id?'Company':'Individual')+field('Nightly price',p.nightly_price==null?'—':p.nightly_price+' '+(p.currency||x.listing_currency))+field('Booking mode',listingStatusLabel(x.booking_mode))+field('Source',x.source_property_id?'SaaS Property':'Marketplace listing')+field('Created',formatDate(x.created_at))+field('Bedrooms',b.bedrooms)+field('Bathrooms',b.bathrooms)+field('Beds',b.beds)+field('Maximum guests',b.maximum_guests)+field('Property type',b.property_type)+field('Area',pd.property_size_sqm==null?'—':pd.property_size_sqm+' m²')+field('Minimum nights',a.minimum_nights)+field('Maximum nights',a.maximum_nights)+field('Check-in',r.checkin_time)+field('Check-out',r.checkout_time)+'</div>'+(b.short_description?'<p class="sfpm-listing-inspector-description">'+safeText(b.short_description)+'</p>':'')+'<div class="sfpm-listing-inspector-photos"><h3>Photos ('+photos.length+')</h3><div id="sfpm-listing-inspector-gallery">'+(photos.length?photos.map(function(){return '<div class="sfpm-listing-photo-placeholder">Loading…</div>';}).join(''):'<span>No photos attached.</span>')+'</div></div><div class="sfpm-listing-inspector-actions">Use Listing Moderation for pending approval decisions.</div>';
    document.getElementById('sfpm-listing-inspector-close').addEventListener('click',function(){panel.hidden=true;});
    var gallery=document.getElementById('sfpm-listing-inspector-gallery'),db=await getClient();await Promise.all(photos.map(async function(photo,i){var path=typeof photo==='string'?photo:(photo.path||photo.storage_path||'');try{if(!path)throw new Error('No photo path');var bucket=x.source_property_id?'property-media':'marketplace-listing-media',res=await db.storage.from(bucket).createSignedUrl(path,1800);if(res.error||!res.data||!res.data.signedUrl)throw res.error||new Error('No signed URL');gallery.children[i].innerHTML='<img src="'+safeText(res.data.signedUrl)+'" alt="Listing photo '+(i+1)+'">';}catch(e){gallery.children[i].textContent='Photo unavailable';}}));
  }
  var marketplaceHostsCache=[];
  function renderMarketplaceHosts(){
    var search=(document.getElementById('sfpm-host-search').value||'').trim().toLowerCase(),kind=document.getElementById('sfpm-host-kind').value,status=document.getElementById('sfpm-host-status').value;
    var rows=marketplaceHostsCache.filter(function(h){var hay=[h.display_name,h.email,h.phone,h.host_type,h.host_kind].join(' ').toLowerCase();return (!search||hay.includes(search))&&(kind==='all'||h.host_kind===kind)&&(status==='all'||h.status===status);});
    document.getElementById('sfpm-host-count').textContent=rows.length+' hosts';
    var body=rows.map(function(h){var canSuspend=platformIsOwner()||platformCurrentPermissions.indexOf('hosts_suspend')!==-1,canApprove=platformIsOwner()||platformCurrentPermissions.indexOf('hosts_approve')!==-1,canEdit=platformIsOwner()||platformCurrentPermissions.indexOf('hosts_edit')!==-1||platformCurrentPermissions.indexOf('manage_listings_review')!==-1,canHistory=platformIsOwner()||platformCurrentPermissions.indexOf('marketplace_moderate')!==-1||platformCurrentPermissions.indexOf('audit_logs_view')!==-1||platformCurrentPermissions.indexOf('manage_listings_review')!==-1;var actions=(h.status==='profile_inactive'||h.status==='company_inactive')?'—':h.status==='active'?(canSuspend?'<button type="button" class="sfpm-host-action danger" data-host-action="suspend" data-host-id="'+safeText(h.id)+'" data-host-kind="'+h.host_kind+'">Suspend</button>':'—'):(canApprove?'<button type="button" class="sfpm-host-action" data-host-action="approve" data-host-id="'+safeText(h.id)+'" data-host-kind="'+h.host_kind+'">'+(h.status==='pending'?'Approve':'Reactivate')+'</button>':'—');var managementActions=(canEdit?'<button type="button" class="sfpm-host-action" data-host-edit="1" data-host-id="'+safeText(h.id)+'" data-host-kind="'+h.host_kind+'">Edit details</button> ':'')+(canHistory?'<button type="button" class="sfpm-host-action" data-audit-kind="'+(h.host_kind==='company'?'company_host':'individual_host')+'" data-audit-id="'+safeText(h.id)+'">History</button>':'');return '<tr><td><strong>'+safeText(h.display_name||'Unnamed host')+'</strong><small>'+safeText(h.host_kind==='company'?'Company Host':'Individual Host')+'</small></td><td>'+safeText(h.host_type||'—')+'</td><td><strong>'+safeText(h.email||'—')+'</strong><small>'+safeText(h.phone||'—')+'</small></td><td>'+Number(h.listing_count||0)+'</td><td>'+formatDate(h.created_at)+'</td><td><span class="sfpm-host-status '+safeText(h.status)+'">'+safeText(h.status)+'</span></td><td>'+managementActions+'</td><td>'+actions+'</td></tr>';}).join('');
    document.getElementById('sfpm-host-rows').innerHTML=body||'<tr><td colspan="8" class="sfpm-company-empty">No hosts match your filters.</td></tr>';
    document.getElementById('sfpm-host-mobile').innerHTML=rows.map(function(h){return '<article class="sfpm-host-mobile-card"><div><strong>'+safeText(h.display_name||'Unnamed host')+'</strong><span class="sfpm-host-status '+safeText(h.status)+'">'+safeText(h.status)+'</span></div><p>'+safeText(h.host_kind==='company'?'Company Host':'Individual Host')+' · '+safeText(h.host_type||'—')+'</p><p>'+safeText(h.email||'—')+' · '+safeText(h.phone||'—')+'</p><p>'+Number(h.listing_count||0)+' listings · '+formatDate(h.created_at)+'</p>'+actionsForHost(h)+'</article>';}).join('');
    root.querySelectorAll('[data-host-action]').forEach(function(btn){btn.addEventListener('click',function(){handleMarketplaceHostAction(btn);});});
    root.querySelectorAll('[data-host-edit]').forEach(function(btn){btn.addEventListener('click',function(){handleMarketplaceHostEdit(btn);});});
    root.querySelectorAll('[data-audit-kind]').forEach(function(btn){btn.addEventListener('click',function(){showMarketplaceAudit(btn.getAttribute('data-audit-kind'),btn.getAttribute('data-audit-id'));});});
    icons();
  }
  function actionsForHost(h){var a=h.status==='active'?'suspend':'approve',label=h.status==='active'?'Suspend':(h.status==='pending'?'Approve':'Reactivate'),canEdit=platformIsOwner()||platformCan('hosts_edit')||platformCan('manage_listings_review'),canHistory=platformIsOwner()||platformCan('marketplace_moderate')||platformCan('audit_logs_view')||platformCan('manage_listings_review'),canStatus=h.status==='active'?(platformIsOwner()||platformCan('hosts_suspend')):(platformIsOwner()||platformCan('hosts_approve'));return (canEdit?'<button type="button" class="sfpm-host-action" data-host-edit="1" data-host-id="'+safeText(h.id)+'" data-host-kind="'+h.host_kind+'">Edit details</button> ':'')+(canHistory?'<button type="button" class="sfpm-host-action" data-audit-kind="'+(h.host_kind==='company'?'company_host':'individual_host')+'" data-audit-id="'+safeText(h.id)+'">History</button> ':'')+(canStatus&&h.status!=='profile_inactive'&&h.status!=='company_inactive'?'<button type="button" class="sfpm-host-action '+(a==='suspend'?'danger':'')+'" data-host-action="'+a+'" data-host-id="'+safeText(h.id)+'" data-host-kind="'+h.host_kind+'">'+label+'</button>':'');}
  async function loadMarketplaceHosts(){
    var tbody=document.getElementById('sfpm-host-rows');if(!tbody)return;tbody.innerHTML='<tr><td colspan="7" class="sfpm-company-empty">Loading marketplace hosts…</td></tr>';
    try{var db=await getClient(),r=await db.rpc('platform_admin_list_marketplace_hosts');if(r.error)throw r.error;marketplaceHostsCache=Array.isArray(r.data)?r.data:(r.data&&r.data.hosts)||[];var count=function(s){return marketplaceHostsCache.filter(function(h){return h.status===s;}).length;};document.getElementById('sfpm-host-total').textContent=marketplaceHostsCache.length;document.getElementById('sfpm-host-active').textContent=count('active');document.getElementById('sfpm-host-pending').textContent=count('pending');document.getElementById('sfpm-host-suspended').textContent=count('suspended');renderMarketplaceHosts();}
    catch(e){console.error('Marketplace Hosts load failed:',e);tbody.innerHTML='<tr><td colspan="7" class="sfpm-company-empty">Could not load hosts: '+safeText(e.message||'Unknown error')+'</td></tr>';}
  }
  async function handleMarketplaceHostAction(btn){
    var id=btn.getAttribute('data-host-id'),kind=btn.getAttribute('data-host-kind'),action=btn.getAttribute('data-host-action'),host=marketplaceHostsCache.find(function(h){return h.id===id&&h.host_kind===kind;});if(!host)return;
    var reason=null;if(action==='suspend'){reason=await hvPrompt('Enter the reason for suspending this Host account (minimum 3 characters):');if(reason===null)return;reason=reason.trim();if(reason.length<3){hvAlert('Please enter a reason of at least 3 characters.');return;}if(!await hvConfirm('Suspend '+(host.display_name||'this Host')+'?'))return;}else if(!await hvConfirm((action==='approve'?'Approve / reactivate ':'')+(host.display_name||'this Host')+'?'))return;
    btn.disabled=true;try{var db=await getClient(),result=await db.rpc('sfpm_admin_set_host_status',{p_host_kind:kind,p_entity_id:id,p_status:action==='suspend'?'suspended':'active',p_reason:reason});if(result.error)throw result.error;await loadMarketplaceHosts();}
    catch(e){hvAlert('Host status update failed: '+(e.message||'Unknown error'));btn.disabled=false;}
  }
  async function handleMarketplaceHostEdit(btn){
    var id=btn.getAttribute('data-host-id'),kind=btn.getAttribute('data-host-kind'),host=marketplaceHostsCache.find(function(h){return h.id===id&&h.host_kind===kind;});if(!host)return;
    var fields=[
      {name:'name',label:'Host display name',type:'text',value:host.display_name||'',required:true},
      {name:'phone',label:'Contact phone',type:'tel',value:host.phone||''},
      {name:'reason',label:'Reason for editing (optional)',type:'textarea',value:'',rows:3}
    ];
    if(kind==='company')fields.splice(1,0,{name:'email',label:'Company email',type:'email',value:host.email||''});
    var values=await window.HostavationModal.show({title:'Edit Marketplace Host',description:'Update the Host profile details. Changes will be recorded in the administrative audit history.',confirmLabel:'Save changes',fields:fields});
    if(!values)return;
    var name=String(values.name||'').trim(),email=kind==='company'?String(values.email||'').trim():(host.email||''),phone=String(values.phone||'').trim(),reason=String(values.reason||'').trim();
    if(!name){await hvAlert('Host display name is required.','Missing information');return;}
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){await hvAlert('Enter a valid company email address.','Invalid email');return;}
    btn.disabled=true;try{var db=await getClient(),r=await db.rpc('sfpm_admin_update_host',{p_host_kind:kind,p_entity_id:id,p_display_name:name,p_email:email,p_phone:phone,p_reason:reason});if(r.error)throw r.error;await loadMarketplaceHosts();}
    catch(e){await hvAlert('Host update failed: '+(e.message||'Unknown error'),'Update failed');btn.disabled=false;}
  }
  async function showMarketplaceAudit(kind,id){
    try{var db=await getClient(),r=await db.rpc('sfpm_admin_list_marketplace_audit',{p_entity_type:kind,p_entity_id:id});if(r.error)throw r.error;var rows=Array.isArray(r.data)?r.data:[];hvAlert(rows.length?rows.map(function(x){return new Date(x.created_at).toLocaleString()+' — '+x.action+' — '+(x.reason||'No reason')+' — '+(x.performed_by_name||'Platform Admin')+'\\nBefore: '+JSON.stringify(x.old_values)+'\\nAfter: '+JSON.stringify(x.new_values);}).join('\\n\\n'):'No administrative history recorded yet.');}
    catch(e){hvAlert('Could not load audit history: '+(e.message||'Unknown error'));}
  }
  ['sfpm-host-search','sfpm-host-kind','sfpm-host-status'].forEach(function(id){var el=document.getElementById(id);if(el)el.addEventListener(id==='sfpm-host-search'?'input':'change',renderMarketplaceHosts);});
  var hostsRefresh=document.getElementById('sfpm-hosts-refresh');if(hostsRefresh)hostsRefresh.addEventListener('click',loadMarketplaceHosts);

  async function loadAllListings(){
    var tbody=document.getElementById('sfpm-all-listings-rows');if(!tbody)return;tbody.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Loading marketplace listings…</td></tr>';
    try{
      var db=await getClient(),page=0,batch=[];allListingsCache=[];do{var res=await db.from('marketplace_listings').select('id,host_user_id,company_id,source_property_id,title,listing_currency,booking_mode,publication_status,created_at,updated_at,submitted_at,listing_data').order('created_at',{ascending:false}).range(page*500,page*500+499);if(res.error)throw res.error;batch=res.data||[];allListingsCache=allListingsCache.concat(batch);page++;}while(batch.length===500);
      var hosts=Array.from(new Set(allListingsCache.map(function(x){return x.host_user_id;}).filter(Boolean))),companies=Array.from(new Set(allListingsCache.map(function(x){return x.company_id;}).filter(Boolean)));allListingHosts={};allListingCompanies={};
      if(hosts.length){var hr=await db.from('profiles').select('id,full_name').in('id',hosts);if(hr.error)throw hr.error;(hr.data||[]).forEach(function(x){allListingHosts[x.id]=x;});}
      if(companies.length){var cr=await db.from('companies').select('id,name').in('id',companies);if(cr.error)throw cr.error;(cr.data||[]).forEach(function(x){allListingCompanies[x.id]=x;});}
      var counts={};allListingsCache.forEach(function(x){counts[x.publication_status]=(counts[x.publication_status]||0)+1;});
      document.getElementById('sfpm-all-total').textContent=allListingsCache.length;document.getElementById('sfpm-all-published').textContent=counts.published||0;document.getElementById('sfpm-all-pending').textContent=counts.pending_review||0;document.getElementById('sfpm-all-other').textContent=allListingsCache.filter(function(x){return !['published','pending_review'].includes(x.publication_status);}).length;
      var select=document.getElementById('sfpm-listings-status'),old=select.value;select.innerHTML='<option value="all">All statuses</option>'+Object.keys(counts).sort().map(function(s){return '<option value="'+safeText(s)+'">'+safeText(listingStatusLabel(s))+' ('+counts[s]+')</option>';}).join('');select.value=counts[old]?old:'all';renderAllListings();document.getElementById('sfpm-listing-inspector').hidden=true;
    }catch(e){console.error('All Listings load failed:',e);tbody.innerHTML='<tr><td colspan="8" class="sfpm-company-empty">Could not load listings: '+safeText(e.message||'Unknown error')+'</td></tr>';}
  }
  ['sfpm-listings-search','sfpm-listings-status','sfpm-listings-host-type'].forEach(function(id){var el=document.getElementById(id);if(el)el.addEventListener(id==='sfpm-listings-search'?'input':'change',renderAllListings);});
  var allListingsRefresh=document.getElementById('sfpm-listings-refresh');if(allListingsRefresh)allListingsRefresh.addEventListener('click',loadAllListings);

  var modRefresh = document.getElementById('sfpm-mod-refresh');
  function modValue(value){return value===null||value===undefined||value===''?'—':String(value);}
  async function loadListingModeration(){
    var list=document.getElementById('sfpm-mod-list'), count=document.getElementById('sfpm-mod-count'), note=document.getElementById('sfpm-mod-note');
    if(!list)return;
    list.innerHTML='<div class="sfpm-company-empty">Loading listing submissions…</div>';
    if(note){note.hidden=true;note.textContent='';}
    try{
      var db=await getClient();
      var result=await db.from('marketplace_listings')
        .select('id,host_user_id,source_property_id,title,listing_currency,publication_status,created_at,submitted_at,listing_data')
        .eq('publication_status','pending_review').order('submitted_at',{ascending:true});
      if(result.error)throw result.error;
      var items=result.data||[];
      if(count)count.textContent=String(items.length);
      if(!items.length){list.innerHTML='<div class="sfpm-company-empty">There are no listings awaiting review.</div>';return;}
      list.innerHTML=items.map(function(x){
        var d=x.listing_data||{};
        if(typeof d==='string'){try{d=JSON.parse(d);}catch(e){d={};}}
        var basic=d.basic_information||{}, pricing=d.pricing||{}, location=d.location||{}, pd=d.property_details||{}, availability=d.availability||{}, rules=d.house_rules||{};
        var photos=Array.isArray(d.photos)?d.photos:[];
        var money=function(v){return v==null||v===''?'—':Number(v).toLocaleString()+' '+safeText(pricing.currency||x.listing_currency||'');};
        var field=function(label,value){return '<div class="sfpm-mod-field"><span>'+safeText(label)+'</span><strong>'+safeText(value==null||value===''?'—':String(value))+'</strong></div>';};
        var amenities=Array.isArray(d.amenities)?d.amenities:[];
        var photoHtml=photos.length?'<div class="sfpm-mod-gallery">'+photos.map(function(p,i){
          var path=typeof p==='string'?p:(p.path||p.storage_path||'');
          return '<div class="sfpm-mod-gallery-item" data-photo-path="'+safeText(path)+'"><div class="sfpm-mod-image-placeholder">Loading photo '+(i+1)+'…</div><span>Photo '+(i+1)+'</span></div>';
        }).join('')+'</div>':'<div class="sfpm-mod-empty">No photos were submitted.</div>';
        var html='<article class="sfpm-mod-card" data-listing-id="'+safeText(x.id)+'" data-source-property="'+(x.source_property_id?'true':'false')+'">'+
          '<div class="sfpm-mod-card-head"><div><div class="sfpm-mod-eyebrow">Marketplace listing submission</div><h2>'+safeText(basic.title||x.title||'Untitled listing')+'</h2><p>'+safeText([location.neighborhood,location.city,location.country].filter(Boolean).join(', ')||'Location not provided')+'</p><small>Submitted '+safeText(formatDate(x.submitted_at||x.created_at))+' · ID: '+safeText(x.id)+'</small></div><span class="sfpm-mod-status">Pending review</span></div>'+
          '<div class="sfpm-mod-hero-facts"><div><span>Nightly price</span><strong>'+money(pricing.nightly_price)+'</strong></div><div><span>Bedrooms</span><strong>'+safeText(basic.bedrooms==null?'—':basic.bedrooms)+'</strong></div><div><span>Bathrooms</span><strong>'+safeText(basic.bathrooms==null?'—':basic.bathrooms)+'</strong></div><div><span>Guests</span><strong>'+safeText(basic.maximum_guests==null?'—':basic.maximum_guests)+'</strong></div></div>'+
          '<section class="sfpm-mod-section"><h3>Property photos</h3>'+photoHtml+'</section>'+
          '<section class="sfpm-mod-section"><h3>Pricing</h3><div class="sfpm-mod-fields">'+field('Nightly price',money(pricing.nightly_price))+field('Weekend price',money(pricing.weekend_price))+field('Cleaning fee',money(pricing.cleaning_fee))+field('Extra guest fee',money(pricing.extra_guest_fee))+field('Security deposit',money(pricing.security_deposit))+field('Weekly discount',pricing.weekly_discount_percent==null?'—':pricing.weekly_discount_percent+'%')+field('Monthly discount',pricing.monthly_discount_percent==null?'—':pricing.monthly_discount_percent+'%')+'</div></section>'+
          '<section class="sfpm-mod-section"><h3>Property details</h3><div class="sfpm-mod-fields">'+field('Property type',basic.property_type)+field('Accommodation',basic.accommodation_type)+field('Area',pd.property_size_sqm==null?'—':pd.property_size_sqm+' m²')+field('Bedrooms',basic.bedrooms)+field('Bathrooms',basic.bathrooms)+field('Beds',basic.beds)+field('Kitchens',pd.kitchens)+field('Living rooms',pd.living_rooms)+field('Floor',pd.floor_number)+field('Building floors',pd.total_floors)+field('Private entrance',pd.private_entrance?'Yes':'No')+field('Elevator',pd.elevator_available?'Available':'Not available')+'</div>'+
          (basic.short_description?'<p class="sfpm-mod-description">'+safeText(basic.short_description)+'</p>':'')+'</section>'+
          '<section class="sfpm-mod-section"><h3>Location</h3><div class="sfpm-mod-fields">'+field('Country',location.country)+field('City',location.city)+field('Neighborhood',location.neighborhood)+field('Street address',location.street_address)+field('Postal code',location.postal_code)+field('Nearby landmark',location.nearby_landmark)+'</div></section>'+
          '<section class="sfpm-mod-section"><h3>Amenities <span>'+amenities.length+'</span></h3><div class="sfpm-mod-tags">'+(amenities.length?amenities.map(function(a){return '<span>'+safeText(a)+'</span>';}).join(''):'<em>None provided</em>')+'</div></section>'+
          '<section class="sfpm-mod-section"><h3>Availability & booking</h3><div class="sfpm-mod-fields">'+field('Minimum nights',availability.minimum_nights)+field('Maximum nights',availability.maximum_nights)+field('Advance booking',availability.advance_booking)+field('Booking mode',x.booking_mode||'—')+'</div></section>'+
          '<section class="sfpm-mod-section"><h3>House rules</h3><div class="sfpm-mod-fields">'+field('Check-in',rules.checkin_time)+field('Check-out',rules.checkout_time)+field('Pets',rules.pets_allowed?'Allowed':'Not allowed')+field('Parties',rules.parties_allowed?'Allowed':'Not allowed')+field('Smoking',rules.smoking_allowed?'Allowed':'Not allowed')+field('Children',rules.children_allowed?'Allowed':'Not allowed')+field('Visitors',rules.visitors_allowed?'Allowed':'Not allowed')+field('Quiet hours',rules.quiet_hours_enabled?(rules.quiet_hours_start+' – '+rules.quiet_hours_end):'Not enabled')+'</div>'+(rules.additional_rules?'<p class="sfpm-mod-description">'+safeText(rules.additional_rules)+'</p>':'')+'</section>'+
          '<div class="sfpm-mod-actions"><button type="button" class="sfpm-mod-approve" data-mod-approve="'+safeText(x.id)+'">Approve &amp; Publish</button><button type="button" class="sfpm-mod-reject" data-mod-reject="'+safeText(x.id)+'">Reject</button></div></article>';
        return html;
      }).join('');
      var cards=Array.prototype.slice.call(list.querySelectorAll('.sfpm-mod-card'));
      await Promise.all(cards.map(async function(card){
        var paths=Array.prototype.slice.call(card.querySelectorAll('[data-photo-path]'));
        await Promise.all(paths.map(async function(item){
          var path=item.getAttribute('data-photo-path');
          if(!path){item.innerHTML='<div class="sfpm-mod-image-placeholder">Photo unavailable</div><span>'+item.lastElementChild.textContent+'</span>';return;}
          try{
            var mediaBucket=card.getAttribute('data-source-property')==='true'?'property-media':'marketplace-listing-media';
            var signed=await db.storage.from(mediaBucket).createSignedUrl(path,3600);
            if(signed.error||!signed.data||!signed.data.signedUrl)throw signed.error||new Error('No signed URL');
            var label=item.lastElementChild.textContent;
            item.innerHTML='<img src="'+safeText(signed.data.signedUrl)+'" alt="'+safeText(label)+'" loading="lazy"><span>'+safeText(label)+'</span>';
          }catch(e){item.innerHTML='<div class="sfpm-mod-image-placeholder">Could not load image</div><span>Photo</span>';}
        }));
      }));
      list.querySelectorAll('[data-mod-approve]').forEach(function(b){b.addEventListener('click',async function(){
        var id=b.getAttribute('data-mod-approve');if(!await hvConfirm('Approve this listing and publish it on the marketplace?'))return;
        b.disabled=true;try{var db=await getClient();var r=await db.rpc('hv_approve_marketplace_listing',{p_listing_id:id});if(r.error)throw r.error;hvAlert('Listing approved and published.');await loadListingModeration();}catch(e){hvAlert(e.message||'Approval failed.');b.disabled=false;}
      });});
      list.querySelectorAll('[data-mod-reject]').forEach(function(b){b.addEventListener('click',async function(){
        var reason=await hvPrompt('Enter the reason for rejecting this listing:');if(reason===null)return;reason=reason.trim();if(reason.length<3){hvAlert('Please enter a reason of at least 3 characters.');return;}
        var id=b.getAttribute('data-mod-reject');if(!await hvConfirm('Reject this listing?'))return;
        b.disabled=true;try{var db=await getClient();var r=await db.rpc('hv_reject_marketplace_listing',{p_listing_id:id,p_reason:reason});if(r.error)throw r.error;hvAlert('Listing rejected.');await loadListingModeration();}catch(e){hvAlert(e.message||'Rejection failed.');b.disabled=false;}
      });});
    }catch(e){console.error('Listing moderation load failed:',e);list.innerHTML='<div class="sfpm-company-empty">Could not load listing submissions: '+safeText(e.message||'Unknown error')+'</div>';}
  }
  if(modRefresh)modRefresh.addEventListener('click',loadListingModeration);


  var reviewModerationCache=[], reviewReportsCache=[], reviewModerationAuditCache=[], reviewProfilesCache={}, reviewListingCache={};
  function reviewLabel(value){return ({spam:'Spam',abuse:'Abuse or harassment',false_information:'False information',privacy:'Privacy concern',other:'Other'})[value]||value||'—';}
  function reviewDate(value){return value?new Date(value).toLocaleString():'—';}
  function renderMarketplaceReviewsModeration(){
    var status=document.getElementById('sfpm-review-status-filter').value,reportStatus=document.getElementById('sfpm-report-status-filter').value,q=document.getElementById('sfpm-reviews-search').value.trim().toLowerCase();
    var filtered=reviewModerationCache.filter(function(r){var p=reviewProfilesCache[r.reviewer_user_id]||{},l=reviewListingCache[r.listing_id]||{};return (status==='all'||r.moderation_status===status)&&(!q||[p.full_name,l.title,r.comment].join(' ').toLowerCase().includes(q));});
    document.getElementById('sfpm-reviews-count').textContent=filtered.length+' shown';
    document.getElementById('sfpm-reviews-list').innerHTML=filtered.length?filtered.map(function(r){
      var reviewer=reviewProfilesCache[r.reviewer_user_id]||{},reviewee=reviewProfilesCache[r.reviewee_user_id]||{},listing=reviewListingCache[r.listing_id]||{};
      var actions=r.moderation_status==='visible'?'<button type="button" data-review-action="hidden" data-review-id="'+safeText(r.id)+'">Hide</button><button type="button" class="danger" data-review-action="removed" data-review-id="'+safeText(r.id)+'">Remove</button>':r.moderation_status==='hidden'?'<button type="button" data-review-action="visible" data-review-id="'+safeText(r.id)+'">Restore</button><button type="button" class="danger" data-review-action="removed" data-review-id="'+safeText(r.id)+'">Remove</button>':'<button type="button" data-review-action="visible" data-review-id="'+safeText(r.id)+'">Restore</button>';
      return '<article class="sfpm-review-card"><div class="sfpm-review-card-top"><strong>'+safeText(listing.title||'Marketplace listing')+'</strong><span class="sfpm-review-status '+safeText(r.moderation_status)+'">'+safeText(r.moderation_status)+'</span></div><div class="sfpm-review-stars">'+('★'.repeat(Number(r.rating)||0))+('☆'.repeat(5-(Number(r.rating)||0)))+'</div><p class="sfpm-review-comment">'+safeText(r.comment||'No written comment')+'</p><div class="sfpm-review-meta">By '+safeText(reviewer.full_name||'User')+' ('+safeText(r.reviewer_role)+') · About '+safeText(reviewee.full_name||'User')+' · '+safeText(reviewDate(r.created_at))+'</div><div class="sfpm-review-actions">'+actions+'</div></article>';
    }).join(''):'<div class="sfpm-company-empty">No reviews match these filters.</div>';
    var reports=reviewReportsCache.filter(function(r){return reportStatus==='all'||r.status===reportStatus;});
    document.getElementById('sfpm-reports-count').textContent=reports.length+' shown';
    document.getElementById('sfpm-reports-list').innerHTML=reports.length?reports.map(function(r){var rev=reviewModerationCache.find(function(x){return x.id===r.review_id;})||{},user=reviewProfilesCache[r.reporter_user_id]||{};return '<article class="sfpm-report-card"><div class="sfpm-review-card-top"><strong>'+safeText(reviewLabel(r.reason))+'</strong><span class="sfpm-review-status '+safeText(r.status)+'">'+safeText(r.status)+'</span></div><p>'+safeText(r.details||'No additional details provided.')+'</p><div class="sfpm-review-meta">Reported by '+safeText(user.full_name||'User')+' · '+safeText(reviewDate(r.created_at))+' · Review: '+safeText(rev.id||r.review_id)+'</div><div class="sfpm-review-actions">'+(r.status==='open'?'<button data-report-action="reviewing" data-report-id="'+safeText(r.id)+'">Mark reviewing</button>':'')+(r.status==='open'||r.status==='reviewing'?'<button data-report-action="resolved" data-report-id="'+safeText(r.id)+'">Resolve</button><button data-report-action="dismissed" data-report-id="'+safeText(r.id)+'">Dismiss</button>':'')+'</div></article>';}).join(''):'<div class="sfpm-company-empty">No reports match this status.</div>';
    var audit=document.getElementById('sfpm-review-audit-list');if(audit){audit.innerHTML=reviewModerationAuditCache.length?reviewModerationAuditCache.map(function(a){var actor=reviewProfilesCache[a.performed_by]||{};return '<div class="sfpm-audit-row"><strong>'+safeText(a.action)+'</strong><small>'+safeText(actor.full_name||'Platform staff')+' · '+safeText(reviewDate(a.created_at))+'</small><span>'+safeText((a.old_value||'—')+' → '+(a.new_value||'—'))+'</span></div>';}).join(''):'<div class="sfpm-company-empty">No moderation audit activity yet.</div>';}
    icons();
  }
  async function loadMarketplaceReviewsModeration(){
    var list=document.getElementById('sfpm-reviews-list');if(!list)return;list.innerHTML='<div class="sfpm-company-empty">Loading reviews and reports…</div>';
    try{
      var db=await getClient();
      var rr=await db.from('marketplace_reviews').select('id,booking_id,listing_id,reviewer_user_id,reviewee_user_id,reviewer_role,rating,comment,moderation_status,created_at,published_at,updated_at').order('created_at',{ascending:false}).limit(500);if(rr.error)throw rr.error;reviewModerationCache=rr.data||[];
      var pr=await db.from('marketplace_review_reports').select('id,review_id,reporter_user_id,reason,details,status,created_at,resolved_at,resolved_by').order('created_at',{ascending:false}).limit(500);if(pr.error)throw pr.error;reviewReportsCache=pr.data||[];
      var ar=await db.from('marketplace_review_moderation_audit').select('id,review_id,report_id,action,old_value,new_value,performed_by,created_at').order('created_at',{ascending:false}).limit(100);if(ar.error)throw ar.error;reviewModerationAuditCache=ar.data||[];
      var userIds=Array.from(new Set(reviewModerationCache.flatMap(function(x){return [x.reviewer_user_id,x.reviewee_user_id];}).concat(reviewReportsCache.map(function(x){return x.reporter_user_id;})).concat(reviewModerationAuditCache.map(function(x){return x.performed_by;})).filter(Boolean)));
      var listingIds=Array.from(new Set(reviewModerationCache.map(function(x){return x.listing_id;}).filter(Boolean)));
      reviewProfilesCache={};reviewListingCache={};
      if(userIds.length){var users=await db.from('profiles').select('id,full_name').in('id',userIds);if(users.error)throw users.error;(users.data||[]).forEach(function(x){reviewProfilesCache[x.id]=x;});}
      if(listingIds.length){var listings=await db.from('marketplace_listings').select('id,title').in('id',listingIds);if(listings.error)throw listings.error;(listings.data||[]).forEach(function(x){reviewListingCache[x.id]=x;});}
      document.getElementById('sfpm-reviews-total').textContent=reviewModerationCache.length;
      document.getElementById('sfpm-reviews-visible').textContent=reviewModerationCache.filter(function(x){return x.moderation_status==='visible';}).length;
      document.getElementById('sfpm-reviews-hidden').textContent=reviewModerationCache.filter(function(x){return x.moderation_status!=='visible';}).length;
      document.getElementById('sfpm-reports-open').textContent=reviewReportsCache.filter(function(x){return x.status==='open'||x.status==='reviewing';}).length;
      var ar=await db.from('marketplace_review_moderation_audit').select('id,review_id,report_id,action,old_value,new_value,performed_by,created_at').order('created_at',{ascending:false}).limit(50);
      var audit=document.getElementById('sfpm-review-audit-list');if(ar.error){audit.textContent='Audit history unavailable: '+safeText(ar.error.message||'Access denied');}else{audit.dataset.loaded='1';audit.innerHTML=(ar.data||[]).length?(ar.data||[]).map(function(a){var p=reviewProfilesCache[a.performed_by]||{};return '<div class="sfpm-audit-row"><strong>'+safeText(a.action.replace(/_/g,' '))+'</strong><span>'+safeText(a.old_value||'—')+' → '+safeText(a.new_value||'—')+'</span><small>'+safeText(p.full_name||'Platform admin')+' · '+safeText(reviewDate(a.created_at))+'</small></div>';}).join(''):'<div class="sfpm-company-empty">No moderation actions recorded yet.</div>';}
      renderMarketplaceReviewsModeration();
    }catch(e){console.error('Review moderation load failed:',e);list.innerHTML='<div class="sfpm-company-empty">Could not load review moderation: '+safeText(e.message||'Unknown error')+'</div>';}
  }
  document.getElementById('sfpm-reviews-refresh').addEventListener('click',loadMarketplaceReviewsModeration);
  ['sfpm-review-status-filter','sfpm-report-status-filter','sfpm-reviews-search'].forEach(function(id){var el=document.getElementById(id);el.addEventListener(id==='sfpm-reviews-search'?'input':'change',renderMarketplaceReviewsModeration);});
  document.getElementById('sfpm-reviews-view').addEventListener('click',async function(e){
    var rb=e.target.closest('[data-review-action]');if(rb){var id=rb.dataset.reviewId,next=rb.dataset.reviewAction,review=reviewModerationCache.find(function(x){return x.id===id;});if(!review)return;if(!await hvConfirm((next==='visible'?'Restore':next==='hidden'?'Hide':'Remove')+' this review from public display?'))return;rb.disabled=true;try{var db=await getClient(),res=await db.rpc('hv_platform_moderate_review',{p_review_id:id,p_moderation_status:next});if(res.error)throw res.error;await loadMarketplaceReviewsModeration();}catch(err){hvAlert('Review action failed: '+(err.message||'Unknown error'));rb.disabled=false;}return;}
    var pb=e.target.closest('[data-report-action]');if(pb){var rid=pb.dataset.reportId,status=pb.dataset.reportAction;if(!await hvConfirm('Change report status to '+status+'?'))return;pb.disabled=true;try{var db2=await getClient(),res2=await db2.rpc('hv_platform_resolve_review_report',{p_report_id:rid,p_status:status});if(res2.error)throw res2.error;await loadMarketplaceReviewsModeration();}catch(err2){hvAlert('Report update failed: '+(err2.message||'Unknown error'));pb.disabled=false;}}
  });


  var marketplaceGuestsCache=[];
  function renderMarketplaceGuests(){
    var status=document.getElementById('sfpm-guests-status').value,q=document.getElementById('sfpm-guests-search').value.trim().toLowerCase();
    var rows=marketplaceGuestsCache.filter(function(g){return (status==='all'||g.accountStatus===status)&&(!q||[g.full_name,g.phone].join(' ').toLowerCase().includes(q));});
    var canEditGuests=platformIsOwner()||platformCan('guests_edit')||platformCan('manage_listings_review');
    var canGuestHistory=platformIsOwner()||platformCan('marketplace_moderate')||platformCan('audit_logs_view')||platformCan('manage_listings_review');
    document.getElementById('sfpm-guests-rows').innerHTML=rows.length?rows.map(function(g){var actions=(canEditGuests?'<button type="button" class="sfpm-host-action" data-guest-edit="'+safeText(g.id)+'">Edit / Manage</button> ':'')+(canGuestHistory?'<button type="button" class="sfpm-host-action" data-audit-kind="guest" data-audit-id="'+safeText(g.id)+'">History</button>':'');return '<tr><td><strong>'+safeText(g.full_name||'Guest')+'</strong><small class="sfpm-guest-sub">'+safeText(g.id)+'</small></td><td>'+safeText(g.phone||'—')+'</td><td><span class="sfpm-review-status '+safeText(g.accountStatus)+'">'+safeText(g.accountStatus)+'</span><small>'+(g.is_active?'Account active':'Account disabled')+'</small></td><td>'+safeText(formatDate(g.created_at))+'</td><td>'+Number(g.bookingCount||0)+'</td><td>'+actions+'</td></tr>';}).join(''):'<tr><td colspan="6" class="sfpm-company-empty">No guests match these filters.</td></tr>';
    document.getElementById('sfpm-guests-mobile').innerHTML=rows.map(function(g){var actions=(canEditGuests?'<button type="button" class="sfpm-host-action" data-guest-edit="'+safeText(g.id)+'">Edit / Manage</button> ':'')+(canGuestHistory?'<button type="button" class="sfpm-host-action" data-audit-kind="guest" data-audit-id="'+safeText(g.id)+'">History</button>':'');return '<article class="sfpm-review-card"><strong>'+safeText(g.full_name||'Guest')+'</strong><div>'+safeText(g.phone||'—')+'</div><div>'+safeText(g.accountStatus)+' · '+(g.is_active?'Active':'Disabled')+' · '+Number(g.bookingCount||0)+' bookings</div><small>'+safeText(formatDate(g.created_at))+'</small><p>'+actions+'</p></article>';}).join('');
    root.querySelectorAll('[data-guest-edit]').forEach(function(btn){btn.addEventListener('click',function(){handleMarketplaceGuestEdit(btn);});});
    root.querySelectorAll('[data-audit-kind="guest"]').forEach(function(btn){btn.addEventListener('click',function(){showMarketplaceAudit('guest',btn.getAttribute('data-audit-id'));});});
  }
  async function handleMarketplaceGuestEdit(btn){
    var id=btn.getAttribute('data-guest-edit'),g=marketplaceGuestsCache.find(function(x){return x.id===id;});if(!g)return;
    var values=await window.HostavationModal.show({
      title:'Edit Marketplace Guest',
      description:'Update guest details, account access and registration status.',
      confirmLabel:'Save changes',
      fields:[
        {name:'name',label:'Guest full name',type:'text',value:g.full_name||'',required:true},
        {name:'phone',label:'Guest phone',type:'tel',value:g.phone||''},
        {name:'active',label:'Account access',type:'select',value:g.is_active===false?'disabled':'active',options:[{value:'active',label:'Active'},{value:'disabled',label:'Disabled'}]},
        {name:'status',label:'Registration status',type:'select',value:g.accountStatus||'registered',options:[{value:'registered',label:'Registered'},{value:'pending',label:'Pending'},{value:'rejected',label:'Rejected'}]},
        {name:'reason',label:'Reason / admin note (optional)',type:'textarea',value:'',rows:3}
      ]
    });
    if(!values)return;
    var name=String(values.name||'').trim(),phone=String(values.phone||'').trim(),active=values.active==='active',status=String(values.status||'').trim().toLowerCase(),reason=String(values.reason||'').trim();
    if(!name){await hvAlert('Guest full name is required.','Missing information');return;}
    if(!['registered','pending','rejected'].includes(status)){await hvAlert('Invalid registration status.','Invalid status');return;}
    btn.disabled=true;try{var db=await getClient(),r=await db.rpc('sfpm_admin_update_guest',{p_user_id:id,p_full_name:name,p_phone:phone,p_is_active:active,p_registration_status:status,p_reason:reason});if(r.error)throw r.error;await loadMarketplaceGuests();}
    catch(e){await hvAlert('Guest update failed: '+(e.message||'Unknown error'),'Update failed');btn.disabled=false;}
  }
  async function loadMarketplaceGuests(){
    var tbody=document.getElementById('sfpm-guests-rows');if(!tbody)return;tbody.innerHTML='<tr><td colspan="6" class="sfpm-company-empty">Loading guest accounts…</td></tr>';
    try{
      var db=await getClient(),requests=await db.from('account_signup_requests').select('user_id,account_type,status,requested_at').eq('account_type','guest').order('requested_at',{ascending:false}).limit(1000);
      if(requests.error)throw requests.error;
      var ids=Array.from(new Set((requests.data||[]).map(function(x){return x.user_id;}).filter(Boolean))),profiles=[],bookings=[];
      if(ids.length){var p=await db.from('profiles').select('id,full_name,phone,is_active,created_at').in('id',ids);if(p.error)throw p.error;profiles=p.data||[];var b=await db.from('booking_core').select('guest_user_id').in('guest_user_id',ids);if(b.error)throw b.error;bookings=b.data||[];}
      var profileMap={};profiles.forEach(function(p){profileMap[p.id]=p;});
      var bookingCounts={};bookings.forEach(function(b){bookingCounts[b.guest_user_id]=(bookingCounts[b.guest_user_id]||0)+1;});
      var latest={};(requests.data||[]).forEach(function(x){if(!latest[x.user_id])latest[x.user_id]=x;});
      marketplaceGuestsCache=ids.map(function(id){var p=profileMap[id]||{},r=latest[id]||{};return {id:id,full_name:p.full_name,phone:p.phone,is_active:p.is_active,created_at:p.created_at||r.requested_at,accountStatus:r.status==='registered'?'registered':r.status==='rejected'?'rejected':'pending',bookingCount:bookingCounts[id]||0};});
      document.getElementById('sfpm-guests-total').textContent=marketplaceGuestsCache.length;
      document.getElementById('sfpm-guests-active').textContent=marketplaceGuestsCache.filter(function(x){return x.accountStatus==='registered'&&x.is_active===true;}).length;
      document.getElementById('sfpm-guests-pending').textContent=marketplaceGuestsCache.filter(function(x){return x.accountStatus==='pending';}).length;
      document.getElementById('sfpm-guests-booked').textContent=marketplaceGuestsCache.filter(function(x){return x.bookingCount>0;}).length;
      renderMarketplaceGuests();
    }catch(e){console.error('Marketplace Guests load failed:',e);tbody.innerHTML='<tr><td colspan="6" class="sfpm-company-empty">Could not load guests: '+safeText(e.message||'Unknown error')+'</td></tr>';}
  }
  document.getElementById('sfpm-guests-refresh').addEventListener('click',loadMarketplaceGuests);
  ['sfpm-guests-status','sfpm-guests-search'].forEach(function(id){var el=document.getElementById(id);el.addEventListener(id==='sfpm-guests-search'?'input':'change',renderMarketplaceGuests);});


  var platformCurrentRoles = [];
  var platformCurrentPermissions = [];
  var platformCurrentUserId = null;
  var platformRoleCache = [];
  var platformPermissionCache = [];
  var platformStaffCache = [];
  var platformUserSearchCache = [];

  function platformIsOwner() { return platformCurrentRoles.indexOf('platform_owner') !== -1; }
  function platformOption(value,label){return '<option value="'+safeText(value)+'">'+safeText(label)+'</option>';}
  function platformFillSelect(id,items,placeholder,valueKey,labelFn){
    var node=document.getElementById(id);if(!node)return;
    node.innerHTML=platformOption('',placeholder)+items.map(function(item){return platformOption(item[valueKey],labelFn(item));}).join('');
  }
  function platformRenderStaff(){
    var body=document.getElementById('sfpm-staff-rows');if(!body)return;
    if(!platformStaffCache.length){body.innerHTML='<tr><td colspan="6">No platform staff role assignments found.</td></tr>';return;}
    body.innerHTML=platformStaffCache.map(function(person){
      var roles=(person.role_keys||[]).filter(Boolean);
      return '<tr><td><strong>'+safeText(person.full_name||'Unnamed user')+'</strong><small class="sfpm-staff-muted">'+safeText(person.user_id)+'</small></td><td>'+safeText(person.email||'—')+'</td><td>'+safeText(roles.join(', ')||'—')+'</td><td>'+ (person.is_active?'<span class="sfpm-status-active">Active</span>':'<span class="sfpm-status-inactive">Inactive</span>') +'</td><td>'+safeText(formatDate(person.granted_at))+'</td><td>'+(platformIsOwner()?roles.filter(function(k){return k!=='platform_owner';}).map(function(k){return '<button type="button" data-staff-revoke="'+safeText(person.user_id)+'" data-role-key="'+safeText(k)+'">Revoke '+safeText(k)+'</button>';}).join(' '):'Read only')+'</td></tr>';
    }).join('');
  }
  function platformRenderRoles(){
    var box=document.getElementById('sfpm-role-cards');if(!box)return;
    box.innerHTML=platformRoleCache.length?platformRoleCache.map(function(role){
      var count=(role.permission_codes||[]).length;
      return '<article class="sfpm-role-card"><h3>'+safeText(role.role_name)+'</h3><p>'+safeText(role.description||'No description provided.')+'</p><small>'+safeText(role.role_key)+' · '+count+' permissions · '+Number(role.active_staff_count||0)+' staff · '+(role.is_active?'Active':'Inactive')+'</small>'+(platformIsOwner()&&!role.is_system?'<div class="sfpm-role-card-actions"><button type="button" data-role-toggle="'+safeText(role.role_key)+'" data-next-active="'+(!role.is_active)+'">'+(role.is_active?'Deactivate':'Activate')+'</button></div>':'')+'</article>';
    }).join(''):'<p>No roles available.</p>';
    platformFillSelect('sfpm-role-permission-role',platformRoleCache.filter(function(r){return r.role_key!=='legacy_permission_bridge'&&r.is_active;}),'Select role','role_key',function(r){return r.role_name;});
    platformFillSelect('sfpm-role-permission-code',platformPermissionCache,'Select permission','permission_code',function(p){return p.permission_code+(p.is_protected?' (Protected)':'');});
    platformFillSelect('sfpm-staff-role-select',platformRoleCache.filter(function(r){return r.role_key!=='platform_owner'&&r.role_key!=='legacy_permission_bridge'&&r.is_active;}),'Select role','role_key',function(r){return r.role_name;});
  }
  function platformRenderPermissions(){
    var body=document.getElementById('sfpm-permission-rows');if(!body)return;
    body.innerHTML=platformPermissionCache.length?platformPermissionCache.map(function(p){
      return '<tr><td>'+safeText(p.module_key)+'</td><td>'+safeText(p.action_key)+'</td><td><code>'+safeText(p.permission_code)+'</code></td><td>'+safeText(p.description)+'</td><td>'+(p.is_protected?'<span class="sfpm-protected-pill">Owner only</span>':'Standard')+'</td></tr>';
    }).join(''):'<tr><td colspan="5">No permissions found.</td></tr>';
  }
  async function loadPlatformStaffViews(kind){
    try{
      var db=await getClient();
      if(kind==='staff'){
        var results=await Promise.all([db.rpc('hv_platform_staff_directory'),db.rpc('hv_platform_roles_catalog')]);
        results.forEach(function(x){if(x.error)throw x.error;});
        platformStaffCache=Array.isArray(results[0].data)?results[0].data:[];
        platformRoleCache=Array.isArray(results[1].data)?results[1].data:[];
        platformRenderStaff();platformRenderRoles();
        var form=document.querySelector('#sfpm-platform-staff-view .sfpm-staff-form');
        if(form)form.hidden=!platformIsOwner();
      }else if(kind==='roles'){
        var results=await Promise.all([db.rpc('hv_platform_roles_catalog'),db.rpc('hv_platform_permissions_catalog')]);
        results.forEach(function(x){if(x.error)throw x.error;});
        platformRoleCache=Array.isArray(results[0].data)?results[0].data:[];
        platformPermissionCache=Array.isArray(results[1].data)?results[1].data:[];
        platformRenderRoles();
        var create=document.querySelector('#sfpm-role-management-view .sfpm-role-create');
        var editor=document.querySelector('#sfpm-role-management-view .sfpm-staff-form:not(.sfpm-role-create)');
        if(create)create.hidden=!platformIsOwner();if(editor)editor.hidden=!platformIsOwner();
      }else if(kind==='permissions'){
        var result=await db.rpc('hv_platform_permissions_catalog');if(result.error)throw result.error;
        platformPermissionCache=Array.isArray(result.data)?result.data:[];
        platformRenderPermissions();
      }else if(kind==='audit'){
        var result=await db.rpc('hv_platform_staff_audit_feed',{p_limit:200});if(result.error)throw result.error;
        var body=document.getElementById('sfpm-staff-audit-rows');
        var rows=Array.isArray(result.data)?result.data:[];
        if(body)body.innerHTML=rows.length?rows.map(function(x){return '<tr><td>'+safeText(formatDate(x.created_at))+'</td><td>'+safeText(x.actor_user_id||'—')+'</td><td>'+safeText(x.target_user_id||'—')+'</td><td>'+safeText(x.event_type)+'</td><td>'+safeText(x.role_key||'—')+'</td><td>'+safeText(x.permission_code||'—')+'</td><td>'+safeText(JSON.stringify(x.details||{}))+'</td></tr>';}).join(''):'<tr><td colspan="7">No staff audit events yet.</td></tr>';
      }
    }catch(error){
      console.error('Platform RBAC view error:',error);
      hvAlert(error.message||'Could not load platform access data.','Access unavailable');
    }
  }


  var staffSearchButton=document.getElementById('sfpm-staff-user-search-btn');
  if(staffSearchButton)staffSearchButton.addEventListener('click',async function(){
    if(!platformIsOwner())return hvAlert('Only Platform Owner can search and onboard platform staff.','Permission denied');
    var query=(document.getElementById('sfpm-staff-user-search').value||'').trim();
    if(query.length<2)return hvAlert('Enter at least two characters to search by name or email.','Search user');
    staffSearchButton.disabled=true;
    try{
      var db=await getClient();var result=await db.rpc('hv_platform_find_users',{p_query:query,p_limit:25});
      if(result.error)throw result.error;
      platformUserSearchCache=Array.isArray(result.data)?result.data:[];
      var select=document.getElementById('sfpm-staff-user-select');
      if(select)select.innerHTML=platformOption('','Select an active user')+platformUserSearchCache.map(function(user){
        return platformOption(user.user_id,(user.full_name||'Unnamed user')+' · '+(user.email||user.user_id));
      }).join('');
      if(!platformUserSearchCache.length)hvAlert('No active user matched this search.','No results');
    }catch(error){hvAlert(error.message||'User search failed.','Search failed');}
    finally{staffSearchButton.disabled=false;}
  });
  var staffAssignButton=document.getElementById('sfpm-staff-assign');
  if(staffAssignButton)staffAssignButton.addEventListener('click',async function(){
    if(!platformIsOwner())return hvAlert('Only Platform Owner can assign platform roles.','Permission denied');
    var userId=(document.getElementById('sfpm-staff-user-select').value||'').trim();
    var roleKey=document.getElementById('sfpm-staff-role-select').value;
    var reason=(document.getElementById('sfpm-staff-reason').value||'').trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)||!roleKey)
      return hvAlert('Search for an active user, select the result, and choose a role.','Check assignment');
    staffAssignButton.disabled=true;
    try{var db=await getClient();var result=await db.rpc('hv_platform_assign_role',{p_user_id:userId,p_role_key:roleKey,p_reason:reason||null});if(result.error)throw result.error;
      await hvAlert('The role assignment is saved.','Role assigned');document.getElementById('sfpm-staff-reason').value='';document.getElementById('sfpm-staff-user-select').value='';await loadPlatformStaffViews('staff');
    }catch(error){hvAlert(error.message||'Could not assign the role.','Assignment failed');}
    finally{staffAssignButton.disabled=false;}
  });
  var staffRows=document.getElementById('sfpm-staff-rows');
  if(staffRows)staffRows.addEventListener('click',async function(event){
    var button=event.target.closest('[data-staff-revoke]');if(!button)return;
    if(!platformIsOwner())return;
    var ok=await hvConfirm('Revoke '+button.dataset.roleKey+' from this staff member? Other roles will remain active.','Revoke role');
    if(!ok)return;
    try{var db=await getClient();var result=await db.rpc('hv_platform_revoke_role',{p_user_id:button.dataset.staffRevoke,p_role_key:button.dataset.roleKey,p_reason:'Revoked by Platform Owner'});if(result.error)throw result.error;await loadPlatformStaffViews('staff');}
    catch(error){hvAlert(error.message||'Could not revoke role.','Revocation failed');}
  });
  var roleCreateButton=document.getElementById('sfpm-role-create');
  if(roleCreateButton)roleCreateButton.addEventListener('click',async function(){
    if(!platformIsOwner())return hvAlert('Only Platform Owner can create custom roles.','Permission denied');
    var key=(document.getElementById('sfpm-role-key').value||'').trim().toLowerCase();
    var name=(document.getElementById('sfpm-role-name').value||'').trim();
    var description=(document.getElementById('sfpm-role-description').value||'').trim();
    try{var db=await getClient();var result=await db.rpc('hv_platform_create_custom_role',{p_role_key:key,p_role_name:name,p_description:description||null});if(result.error)throw result.error;
      await hvAlert('Custom role created. Add its permissions using the permission editor.','Role created');
      document.getElementById('sfpm-role-key').value='';document.getElementById('sfpm-role-name').value='';document.getElementById('sfpm-role-description').value='';
      await loadPlatformStaffViews('roles');
    }catch(error){hvAlert(error.message||'Could not create custom role.','Role creation failed');}
  });

  var roleCards=document.getElementById('sfpm-role-cards');
  if(roleCards)roleCards.addEventListener('click',async function(event){
    var button=event.target.closest('[data-role-toggle]');if(!button||!platformIsOwner())return;
    var nextActive=button.dataset.nextActive==='true';
    var ok=await hvConfirm((nextActive?'Activate':'Deactivate')+' custom role "'+button.dataset.roleToggle+'"? '+(nextActive?'Its active assignments will become effective again.':'All active assignments will lose this role’s permissions immediately.'),'Confirm role status');
    if(!ok)return;
    try{var db=await getClient();var result=await db.rpc('hv_platform_set_custom_role_active',{p_role_key:button.dataset.roleToggle,p_is_active:nextActive});if(result.error)throw result.error;await loadPlatformStaffViews('roles');}
    catch(error){hvAlert(error.message||'Could not update custom role status.','Role update failed');}
  });
  var rolePermissionButton=document.getElementById('sfpm-role-permission-apply');
  if(rolePermissionButton)rolePermissionButton.addEventListener('click',async function(){
    if(!platformIsOwner())return hvAlert('Only Platform Owner can change role permissions.','Permission denied');
    var roleKey=document.getElementById('sfpm-role-permission-role').value;
    var permissionCode=document.getElementById('sfpm-role-permission-code').value;
    var granted=document.getElementById('sfpm-role-permission-mode').value==='grant';
    if(!roleKey||!permissionCode)return hvAlert('Select a role and a permission.','Check permission');
    try{var db=await getClient();var result=await db.rpc('hv_platform_set_role_permission',{p_role_key:roleKey,p_permission_code:permissionCode,p_granted:granted});if(result.error)throw result.error;await loadPlatformStaffViews('roles');}
    catch(error){hvAlert(error.message||'Could not update role permissions.','Permission update failed');}
  });
  ['sfpm-staff-refresh','sfpm-roles-refresh','sfpm-permissions-refresh','sfpm-staff-audit-refresh'].forEach(function(id){
    var node=document.getElementById(id);if(node)node.addEventListener('click',function(){
      var kind=id==='sfpm-staff-refresh'?'staff':id==='sfpm-roles-refresh'?'roles':id==='sfpm-permissions-refresh'?'permissions':'audit';
      loadPlatformStaffViews(kind);
    });
  });


  function money(amount,currency){
    var value=Number(amount||0),code=currency||'EGP';
    try{return new Intl.NumberFormat(undefined,{style:'currency',currency:code,maximumFractionDigits:2}).format(value);}
    catch(_){return value.toFixed(2)+' '+code;}
  }
  var platformPayoutCache=[];
  var platformCommissionCache=[];
  function platformCan(permission){return platformIsOwner()||platformCurrentPermissions.indexOf(permission)!==-1;}
  function renderPlatformPayouts(){
    var filter=document.getElementById('sfpm-payout-status-filter');
    var status=filter?filter.value:'';
    var rows=platformPayoutCache.filter(function(p){return !status||p.status===status;});
    var count=function(s){return platformPayoutCache.filter(function(p){return p.status===s;}).length;};
    var pending=document.getElementById('sfpm-payout-pending-count');if(pending)pending.textContent=count('pending_approval');
    var approved=document.getElementById('sfpm-payout-approved-count');if(approved)approved.textContent=count('approved');
    var paid=document.getElementById('sfpm-payout-paid-count');if(paid)paid.textContent=count('paid');
    var body=document.getElementById('sfpm-payout-rows');if(!body)return;
    if(!rows.length){body.innerHTML='<tr><td colspan="7" class="sfpm-company-empty">No payout requests match this filter.</td></tr>';return;}
    body.innerHTML=rows.map(function(p){
      var dest=p.payout_destination||{};
      var bank='<strong>'+safeText(dest.bank_name||'Bank transfer')+'</strong><small>'+safeText(dest.account_holder||'')+'</small><small>'+safeText(dest.account_number_or_iban||'')+'</small><small>'+safeText(dest.country||'')+(dest.swift_code?' · '+safeText(dest.swift_code):'')+'</small>';
      var actions='';
      if(p.status==='pending_approval'&&(platformCan('approve_payouts')||platformCan('payouts_approve'))&&p.host_user_id!==platformCurrentUserId){
        actions='<input class="sfpm-payout-note" data-payout-note="'+safeText(p.payout_id)+'" type="text" maxlength="500" placeholder="Review note"><div class="sfpm-payout-actions"><button type="button" data-payout-approve="'+safeText(p.payout_id)+'">Approve</button><button type="button" data-payout-reject="'+safeText(p.payout_id)+'">Reject</button></div>';
      }else if(p.status==='approved'&&(platformCan('execute_payouts')||platformCan('payouts_execute'))&&p.host_user_id!==platformCurrentUserId&&p.approved_by!==platformCurrentUserId){
        actions='<input class="sfpm-payout-note" data-payout-note="'+safeText(p.payout_id)+'" type="text" maxlength="500" placeholder="Execution note"><input class="sfpm-payout-reference" data-payout-reference="'+safeText(p.payout_id)+'" type="text" maxlength="120" placeholder="Bank transfer reference"><input class="sfpm-payout-proof" data-payout-proof="'+safeText(p.payout_id)+'" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"><div class="sfpm-payout-actions"><button type="button" data-payout-paid="'+safeText(p.payout_id)+'">Mark paid</button><button type="button" data-payout-failed="'+safeText(p.payout_id)+'">Mark failed</button></div>';
      }else if(p.status==='approved'&&p.approved_by===platformCurrentUserId){
        actions='<small>Second staff member required to execute this payout.</small>';
      }else if(p.status==='paid'&&p.proof_file_path){
        actions='<small>Proof: '+safeText(p.bank_reference||'Recorded')+'</small>';
      }
      return '<tr><td><strong>'+safeText(p.host_name||'Host')+'</strong><small>'+safeText(p.host_email||'')+'</small></td>'+
        '<td><strong>'+safeText(money(p.amount,p.currency_code))+'</strong><small>'+safeText(p.payout_method)+'</small></td>'+
        '<td>'+bank+'</td><td><span class="sfpm-payout-status-badge">'+safeText(p.status)+'</span></td>'+
        '<td>'+safeText(formatDate(p.requested_at))+'</td><td>'+safeText(p.bank_reference||'—')+'</td><td>'+actions+'</td></tr>';
    }).join('');
  }
  async function loadPlatformHostPayouts(){
    var status=document.getElementById('sfpm-payouts-status');
    if(status)status.textContent='Loading host payout requests…';
    try{
      var db=await getClient();
      var result=await db.rpc('hv_platform_list_host_payouts',{p_status:null,p_limit:500});
      if(result.error)throw result.error;
      platformPayoutCache=Array.isArray(result.data)?result.data:[];
      renderPlatformPayouts();
      if(status)status.textContent=platformPayoutCache.length+' payout request(s) loaded.';
    }catch(error){
      if(status)status.textContent=error.message||'Could not load host payouts.';
      var body=document.getElementById('sfpm-payout-rows');if(body)body.innerHTML='<tr><td colspan="7">Payout data is unavailable.</td></tr>';
    }
  }
  async function loadPlatformCommissionRules(){
    var editor=document.getElementById('sfpm-commission-editor');
    if(editor)editor.hidden=!platformCan('commissions_manage');
    try{
      var db=await getClient();
      var results=await Promise.all([
        db.from('hv_commission_rules').select('id,channel,plan_code,rate,effective_from,effective_to,is_active').eq('channel','homes').eq('plan_code','default').order('effective_from',{ascending:false}).limit(30),
        db.from('hv_commission_rule_audit_logs').select('id,channel,plan_code,old_rate,new_rate,created_at').eq('channel','homes').eq('plan_code','default').order('created_at',{ascending:false}).limit(50)
      ]);
      results.forEach(function(x){if(x.error)throw x.error;});
      platformCommissionCache=results[0].data||[];
      var current=platformCommissionCache.find(function(x){return x.is_active&&(!x.effective_to||new Date(x.effective_to)>new Date());});
      var rate=document.getElementById('sfpm-commission-current-rate');
      var meta=document.getElementById('sfpm-commission-current-meta');
      if(rate)rate.textContent=current?(Number(current.rate)*100).toFixed(2)+'%':'No active rule';
      if(meta)meta.textContent=current?'Homes · default · effective '+formatDate(current.effective_from):'Create an active Homes commission rule before accepting paid bookings.';
      var input=document.getElementById('sfpm-commission-rate');if(input&&current)input.value=(Number(current.rate)*100).toFixed(2);
      var history=document.getElementById('sfpm-commission-history');
      if(history)history.innerHTML=results[1].data&&results[1].data.length?results[1].data.map(function(x){return '<div class="sfpm-commission-history-row"><strong>'+(Number(x.new_rate)*100).toFixed(2)+'%</strong><span>'+(x.old_rate==null?'Initial rate':(Number(x.old_rate)*100).toFixed(2)+'% → '+(Number(x.new_rate)*100).toFixed(2)+'%')+'</span><small>'+safeText(formatDate(x.created_at))+'</small></div>';}).join(''):'<div class="sfpm-company-empty">No commission changes recorded.</div>';
    }catch(error){
      hvAlert(error.message||'Could not load commission rules.','Commission rules');
    }
  }
  var payoutRefresh=document.getElementById('sfpm-payouts-refresh');
  if(payoutRefresh)payoutRefresh.addEventListener('click',loadPlatformHostPayouts);
  var payoutFilter=document.getElementById('sfpm-payout-status-filter');
  if(payoutFilter)payoutFilter.addEventListener('change',renderPlatformPayouts);
  var commissionRefresh=document.getElementById('sfpm-commission-refresh');
  if(commissionRefresh)commissionRefresh.addEventListener('click',loadPlatformCommissionRules);
  var commissionSave=document.getElementById('sfpm-commission-save');
  if(commissionSave)commissionSave.addEventListener('click',async function(){
    if(!platformCan('commissions_manage'))return hvAlert('Commission management permission required.','Permission denied');
    var value=Number(document.getElementById('sfpm-commission-rate').value);
    if(!Number.isFinite(value)||value<0||value>50)return hvAlert('Enter a commission rate from 0 to 50%.','Invalid rate');
    var ok=await hvConfirm('Apply a new Homes commission rate of '+value.toFixed(2)+'% to future paid bookings?','Confirm commission change');
    if(!ok)return;
    commissionSave.disabled=true;
    try{var db=await getClient();var result=await db.rpc('hv_platform_set_commission_rule',{p_channel:'homes',p_plan_code:'default',p_rate:value/100});if(result.error)throw result.error;await loadPlatformCommissionRules();hvAlert('Commission rate updated. Existing earnings were not changed.','Commission updated');}
    catch(error){hvAlert(error.message||'Commission rate could not be updated.','Commission update failed');}
    finally{commissionSave.disabled=false;}
  });
  root.addEventListener('click',async function(event){
    var approve=event.target.closest('[data-payout-approve]');
    var reject=event.target.closest('[data-payout-reject]');
    var paid=event.target.closest('[data-payout-paid]');
    var failed=event.target.closest('[data-payout-failed]');
    var button=approve||reject||paid||failed;if(!button)return;
    var id=button.dataset.payoutApprove||button.dataset.payoutReject||button.dataset.payoutPaid||button.dataset.payoutFailed;
    var note=root.querySelector('[data-payout-note="'+id+'"]');
    var notes=note?(note.value||'').trim():'';
    if(approve||reject){
      if(reject&&notes.length<4)return hvAlert('Enter a rejection reason of at least four characters.','Reason required');
      var ok=await hvConfirm((approve?'Approve':'Reject')+' this host payout request?','Confirm payout review');if(!ok)return;
      try{var db=await getClient();var result=await db.rpc('hv_platform_approve_host_payout',{p_payout_id:id,p_approve:!!approve,p_notes:notes});if(result.error)throw result.error;await loadPlatformHostPayouts();}
      catch(error){hvAlert(error.message||'Payout review failed.','Payout review');}
      return;
    }
    if(failed){
      if(notes.length<4)return hvAlert('Enter a reason for the failed transfer.','Reason required');
      var okFail=await hvConfirm('Mark this bank transfer as failed and return its earnings to the host balance?','Confirm failed transfer');if(!okFail)return;
      try{var dbFail=await getClient();var failResult=await dbFail.rpc('hv_platform_fail_host_payout',{p_payout_id:id,p_reason:notes});if(failResult.error)throw failResult.error;await loadPlatformHostPayouts();}
      catch(error){hvAlert(error.message||'Could not mark payout failed.','Payout failure');}
      return;
    }
    var refInput=root.querySelector('[data-payout-reference="'+id+'"]');
    var fileInput=root.querySelector('[data-payout-proof="'+id+'"]');
    var reference=refInput?(refInput.value||'').trim():'';
    var file=fileInput&&fileInput.files?fileInput.files[0]:null;
    if(reference.length<4||!file)return hvAlert('Enter the bank transfer reference and upload a PDF/JPG/PNG proof.','Payout proof required');
    var proofMime=file.type||(/\.pdf$/i.test(file.name)?'application/pdf':(/\.png$/i.test(file.name)?'image/png':(/\.(jpe?g)$/i.test(file.name)?'image/jpeg':'')));
    if(!proofMime||['application/pdf','image/png','image/jpeg'].indexOf(proofMime)===-1||file.size>10*1024*1024)return hvAlert('Payout proof must be a PDF, JPG or PNG file no larger than 10 MB.','Invalid proof file');
    var okPaid=await hvConfirm('Record this host payout as paid? The approved amount and proof will be permanently audited.','Confirm payout execution');if(!okPaid)return;
    button.disabled=true;
    var storagePath=id+'/'+Date.now()+'-'+String(file.name||'proof').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100);
    try{
      var dbPaid=await getClient();
      var upload=await dbPaid.storage.from('host-payout-proofs').upload(storagePath,file,{upsert:false,contentType:proofMime});
      if(upload.error)throw upload.error;
      var paidResult=await dbPaid.rpc('hv_platform_execute_host_payout',{p_payout_id:id,p_bank_reference:reference,p_proof_file_path:storagePath,p_notes:notes});
      if(paidResult.error)throw paidResult.error;
      await loadPlatformHostPayouts();
    }catch(error){
      try{var cleanup=await getClient();await cleanup.storage.from('host-payout-proofs').remove([storagePath]);}catch(_){}
      hvAlert(error.message||'Payout execution failed.','Payout execution');
    }finally{button.disabled=false;}
  });


  var platformSupportTickets=[];
  var platformSupportTicket=null;
  function renderPlatformSupportTickets(){
    var search=(document.getElementById('sfpm-ticket-search')?.value||'').trim().toLowerCase();
    var rows=platformSupportTickets.filter(function(t){
      var hay=[t.ticket_number,t.subject,t.requester_name,t.company_name,t.description].join(' ').toLowerCase();
      return !search||hay.indexOf(search)!==-1;
    });
    var body=document.getElementById('sfpm-ticket-rows');
    var count=document.getElementById('sfpm-ticket-count');
    if(count)count.textContent=rows.length+' of '+platformSupportTickets.length+' tickets';
    if(!body)return;
    if(!rows.length){body.innerHTML='<tr><td colspan="9">No support tickets match these filters.</td></tr>';return;}
    body.innerHTML=rows.map(function(t){
      return '<tr class="sfpm-ticket-row" data-ticket-open="'+safeText(t.id)+'">'+
        '<td><strong>'+safeText(t.ticket_number||String(t.id).slice(0,8))+'</strong></td>'+
        '<td>'+safeText(t.service_area||'general')+'</td>'+
        '<td><strong>'+safeText(t.subject||'No subject')+'</strong><small>'+safeText(t.category||'')+'</small></td>'+
        '<td>'+safeText(t.requester_name||'Requester')+'</td>'+
        '<td>'+safeText(t.company_name||t.billing_account_name||'—')+'</td>'+
        '<td><span class="sfpm-ticket-priority '+safeText(t.priority||'normal')+'">'+safeText(t.priority||'normal')+'</span></td>'+
        '<td><span class="sfpm-ticket-status '+safeText(t.status||'open')+'">'+safeText((t.status||'open').replace(/_/g,' '))+'</span></td>'+
        '<td>'+safeText(formatDate(t.updated_at))+'</td>'+
        '<td><button type="button" class="sfpm-ticket-open" data-ticket-open="'+safeText(t.id)+'">Open</button></td></tr>';
    }).join('');
  }
  async function loadPlatformSupportTickets(){
    var status=document.getElementById('sfpm-ticket-count');
    if(status)status.textContent='Loading support tickets…';
    try{
      var db=await getClient();
      var statusFilter=document.getElementById('sfpm-ticket-status')?.value||null;
      var areaFilter=document.getElementById('sfpm-ticket-area')?.value||null;
      var result=await db.rpc('hv_support_admin_list_tickets',{p_status:statusFilter||null,p_service_area:areaFilter||null,p_limit:250});
      if(result.error)throw result.error;
      platformSupportTickets=Array.isArray(result.data)?result.data:[];
      renderPlatformSupportTickets();
    }catch(error){
      if(status)status.textContent='Could not load support tickets.';
      var body=document.getElementById('sfpm-ticket-rows');
      if(body)body.innerHTML='<tr><td colspan="9">Support ticket data is unavailable.</td></tr>';
      hvAlert(error.message||'Could not load support tickets.','Support Inbox');
    }
  }
  async function openPlatformSupportTicket(ticketId){
    var detail=document.getElementById('sfpm-ticket-detail');
    if(!detail)return;
    detail.hidden=false;
    detail.innerHTML='<div class="sfpm-ticket-loading">Loading ticket details…</div>';
    try{
      var db=await getClient();
      var result=await db.rpc('hv_support_admin_get_ticket',{p_ticket_id:ticketId});
      if(result.error)throw result.error;
      var payload=result.data||{};
      var ticket=payload.ticket||{};
      var messages=Array.isArray(payload.messages)?payload.messages:[];
      platformSupportTicket=ticket;
      detail.innerHTML=
        '<div class="sfpm-ticket-detail-head"><div><span class="sfpm-ticket-kicker">'+safeText(ticket.ticket_number||'Support ticket')+'</span><h2>'+safeText(ticket.subject||'No subject')+'</h2><p>'+safeText(ticket.requester_name||'Requester')+' · '+safeText(ticket.company_name||ticket.billing_account_name||'General')+'</p></div><button type="button" id="sfpm-ticket-close-detail">Close</button></div>'+
        '<div class="sfpm-ticket-detail-meta"><span>Service: '+safeText(ticket.service_area||'general')+'</span><span>Priority: '+safeText(ticket.priority||'normal')+'</span><span>Status: '+safeText((ticket.status||'open').replace(/_/g,' '))+'</span><span>Assigned: '+safeText(ticket.assignee_name||'Unassigned')+'</span><span>Requester phone: '+safeText(ticket.requester_phone||'—')+'</span><span>Created: '+safeText(formatDate(ticket.created_at))+'</span></div>'+
        '<div class="sfpm-ticket-description"><h3>Request</h3><p>'+safeText(ticket.description||'No description provided.')+'</p></div>'+
        (ticket.booking_id?'<div class="sfpm-ticket-booking-access"><h3>Linked booking · audited access</h3><p>Access is logged with the reason entered below.</p><textarea id="sfpm-ticket-booking-reason" rows="2" maxlength="500" placeholder="Reason for accessing booking details (minimum 4 characters)"></textarea><button type="button" id="sfpm-ticket-view-booking">View booking details</button><pre id="sfpm-ticket-booking-result" hidden></pre></div>':'')+
        '<div class="sfpm-ticket-messages"><h3>Conversation</h3>'+
        (messages.length?messages.map(function(m){return '<article class="sfpm-ticket-message '+(m.is_internal_note?'internal':'')+'"><header><strong>'+safeText(m.sender_name||m.sender_role||'User')+'</strong><span>'+safeText(formatDate(m.created_at))+'</span>'+(m.is_internal_note?'<em>Internal note</em>':'')+'</header><p>'+safeText(m.message||'')+'</p></article>';}).join(''):'<p class="sfpm-ticket-empty">No messages yet.</p>')+
        '</div>'+
        '<div class="sfpm-ticket-controls"><label>Status<select id="sfpm-ticket-detail-status"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting_for_customer">Waiting for customer</option><option value="waiting_internal">Waiting internally</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>'+
        '<label>Priority<select id="sfpm-ticket-detail-priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>'+
        '<button type="button" id="sfpm-ticket-assign-me">Assign to me</button><button type="button" id="sfpm-ticket-save">Save changes</button></div>'+
        '<div class="sfpm-ticket-reply"><label for="sfpm-ticket-reply-text">Reply or internal note</label><textarea id="sfpm-ticket-reply-text" rows="4" maxlength="10000" placeholder="Write a response…"></textarea><label class="sfpm-ticket-internal"><input id="sfpm-ticket-internal-note" type="checkbox"> Internal note (not visible to requester)</label><button type="button" id="sfpm-ticket-send-reply">Send reply</button></div>';
      var statusSelect=document.getElementById('sfpm-ticket-detail-status');if(statusSelect)statusSelect.value=ticket.status||'open';
      var prioritySelect=document.getElementById('sfpm-ticket-detail-priority');if(prioritySelect)prioritySelect.value=ticket.priority||'normal';
    }catch(error){
      detail.innerHTML='<p class="sfpm-ticket-error">'+safeText(error.message||'Could not load ticket.')+'</p>';
    }
  }
  var ticketRefresh=document.getElementById('sfpm-tickets-refresh');
  if(ticketRefresh)ticketRefresh.addEventListener('click',loadPlatformSupportTickets);
  var ticketSearch=document.getElementById('sfpm-ticket-search');
  if(ticketSearch)ticketSearch.addEventListener('input',renderPlatformSupportTickets);
  ['sfpm-ticket-area','sfpm-ticket-status'].forEach(function(id){var el=document.getElementById(id);if(el)el.addEventListener('change',loadPlatformSupportTickets);});
  root.addEventListener('click',async function(event){
    var open=event.target.closest('[data-ticket-open]');
    if(open){openPlatformSupportTicket(open.dataset.ticketOpen);return;}
    if(event.target.closest('#sfpm-ticket-close-detail')){var d=document.getElementById('sfpm-ticket-detail');if(d)d.hidden=true;platformSupportTicket=null;return;}
    if(event.target.closest('#sfpm-ticket-assign-me')||event.target.closest('#sfpm-ticket-save')){
      if(!platformSupportTicket)return;
      try{
        var db=await getClient();
        var assign=!!event.target.closest('#sfpm-ticket-assign-me');
        var actorId=null;
        if(assign){var actor=await db.auth.getUser();actorId=actor.data&&actor.data.user?actor.data.user.id:null;if(!actorId)throw new Error('Your active user session could not be verified.');}
        var saveResult=await db.rpc('hv_support_admin_update_ticket',{
          p_ticket_id:platformSupportTicket.id,
          p_status:document.getElementById('sfpm-ticket-detail-status').value,
          p_priority:document.getElementById('sfpm-ticket-detail-priority').value,
          p_assigned_to:actorId,
          p_update_assignment:assign
        });
        if(saveResult.error)throw saveResult.error;
        var id=platformSupportTicket.id;
        await loadPlatformSupportTickets();
        await openPlatformSupportTicket(id);
      }catch(error){hvAlert(error.message||'Ticket update failed.','Support Inbox');}
      return;
    }
    if(event.target.closest('#sfpm-ticket-view-booking')){
      if(!platformSupportTicket||!platformSupportTicket.booking_id)return;
      var reason=(document.getElementById('sfpm-ticket-booking-reason').value||'').trim();
      if(reason.length<4)return hvAlert('Enter a clear reason of at least four characters.','Reason required');
      try{
        var dbBooking=await getClient();
        var bookingResult=await dbBooking.rpc('hv_support_get_booking_details',{p_booking_id:platformSupportTicket.booking_id,p_access_reason:reason});
        if(bookingResult.error)throw bookingResult.error;
        var output=document.getElementById('sfpm-ticket-booking-result');
        if(output){output.hidden=false;output.textContent=JSON.stringify(bookingResult.data,null,2);}
      }catch(error){hvAlert(error.message||'Booking details could not be loaded.','Booking access');}
      return;
    }
    if(event.target.closest('#sfpm-ticket-send-reply')){
      if(!platformSupportTicket)return;
      var message=(document.getElementById('sfpm-ticket-reply-text').value||'').trim();
      if(!message)return hvAlert('Enter a message before sending.','Support Inbox');
      var internal=!!document.getElementById('sfpm-ticket-internal-note').checked;
      try{
        var dbReply=await getClient();
        var reply=await dbReply.rpc('hv_support_admin_reply',{p_ticket_id:platformSupportTicket.id,p_message:message,p_is_internal_note:internal});
        if(reply.error)throw reply.error;
        var id=platformSupportTicket.id;
        await openPlatformSupportTicket(id);
        await loadPlatformSupportTickets();
      }catch(error){hvAlert(error.message||'Could not send support reply.','Support Inbox');}
    }
  });


  async function loadPlatformSupportAudit(){
    var body=document.getElementById('sfpm-audit-rows');
    if(body)body.innerHTML='<tr><td colspan="4">Loading audit records…</td></tr>';
    try{
      var db=await getClient();
      var result=await db.rpc('hv_support_list_access_audit',{p_limit:250});
      if(result.error)throw result.error;
      var rows=Array.isArray(result.data)?result.data:[];
      if(!body)return;
      body.innerHTML=rows.length?rows.map(function(a){
        return '<tr><td>'+safeText(formatDate(a.accessed_at))+'</td>'+
          '<td>'+safeText(a.actor_name||'Platform staff')+'</td>'+
          '<td><code>'+safeText(a.booking_id||'—')+'</code></td>'+
          '<td>'+safeText(a.access_reason||'—')+'</td></tr>';
      }).join(''):'<tr><td colspan="4">No booking-detail access events recorded.</td></tr>';
    }catch(error){
      if(body)body.innerHTML='<tr><td colspan="4">Audit records are unavailable.</td></tr>';
      hvAlert(error.message||'Could not load support access audit.','Audit Logs');
    }
  }
  var supportAuditRefresh=document.getElementById('sfpm-audit-refresh');
  if(supportAuditRefresh)supportAuditRefresh.addEventListener('click',loadPlatformSupportAudit);

  async function authorize() {
    try {
      var db = await getClient();
      var result = await db.auth.getSession();
      var session = result.data && result.data.session;
      platformCurrentUserId = session && session.user ? session.user.id : null;
      if (result.error || !session) {
        window.location.replace('/login');
        return;
      }
      var profileResult = await db.from('profiles')
        .select('is_active')
        .eq('id', session.user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      if (!profileResult.data || profileResult.data.is_active !== true) {
        window.location.replace('/dashboard');
        return;
      }
      var [rolesResult, permissionsResult] = await Promise.all([
        db.rpc('hv_current_platform_roles'),
        db.rpc('hv_current_platform_permissions')
      ]);
      if (rolesResult.error) throw rolesResult.error;
      if (permissionsResult.error) throw permissionsResult.error;
      platformCurrentRoles = Array.isArray(rolesResult.data) ? rolesResult.data : [];
      platformCurrentPermissions = Array.isArray(permissionsResult.data) ? permissionsResult.data : [];
      if (!platformCurrentRoles.length || !platformCurrentPermissions.length) {
        window.location.replace('/dashboard');
        return;
      }
      var roleLabel = document.getElementById('sfpm-role-label');
      if (roleLabel) {
        roleLabel.textContent = platformIsOwner() ? 'Platform Owner' :
          platformCurrentRoles.indexOf('platform_super_admin') !== -1 ? 'Platform Super Admin' :
          platformCurrentRoles.indexOf('platform_admin') !== -1 ? 'Platform Admin' :
          platformCurrentRoles.filter(function(x){return x!=='legacy_permission_bridge';}).map(function(x){return x.replace(/_/g,' ');}).join(' · ');
      }
      function can(permission){return platformIsOwner() || platformCurrentPermissions.indexOf(permission)!==-1;}
      var groupRules = [
        ['overview','dashboard_view'],['companies','companies_view'],['marketplace','manage_listings_review'],
        ['bookings','bookings_view'],['operations','support_manage_tickets'],['staff','staff_view']
      ];
      groupRules.forEach(function(rule){
        var node=root.querySelector('[data-group="'+rule[0]+'"]');
        if(node)node.hidden=!can(rule[1]) && !(rule[0]==='marketplace'&&(can('marketplace_moderate')||can('hosts_view')||can('guests_view'))) &&
          !(rule[0]==='operations'&&(can('support_view_booking_details')||can('audit_logs_view'))) &&
          !(rule[0]==='bookings'&&(can('manage_bookings')||can('payouts_view')||can('commissions_view')||can('support_view_booking_details'))) && !(rule[0]==='staff'&&can('staff_view_audit'));
      });
      var overviewButton=root.querySelector('.sfpm-nav-item[data-page="overview"]');
      if(overviewButton)overviewButton.hidden=!can('dashboard_view');
      var pageRules={
        'companies-list':function(){return can('companies_view');},
        'subscription-management':function(){return can('saas_view');},
        'all-listings':function(){return can('manage_listings_review');},
        'marketplace-hosts':function(){return can('hosts_view')||can('manage_listings_review');},
        'marketplace-guests':function(){return can('guests_view');},
        'listing-moderation':function(){return can('manage_listings_review');},
        'reviews-moderation':function(){return can('marketplace_moderate');},
        'bank-transfer-reviews':function(){return platformIsOwner();},
        'host-payouts':function(){return can('payouts_view');},
        'commission-rules':function(){return can('commissions_view');},
        'support-inbox':function(){return can('support_manage_tickets');},
        'all-bookings':function(){return can('bookings_view')||can('manage_bookings')||can('support_view_booking_details');},
        'audit-logs':function(){return can('support_view_booking_details')||can('audit_logs_view');},
        'platform-staff':function(){return can('staff_view');},
        'role-management':function(){return can('staff_view');},
        'access-control':function(){return can('staff_view');},
        'staff-activity':function(){return can('staff_view_audit');}
      };
      root.querySelectorAll('.sfpm-subnav button[data-page]').forEach(function(button){
        var rule=pageRules[button.dataset.page];if(rule)button.hidden=!rule();
      });
      root.classList.add('sfpm-authorized');
      function canOpen(view){
        if(view==='overview')return can('dashboard_view');
        if(view==='companies')return can('companies_view');
        if(view==='subscriptions')return can('saas_view');
        if(view==='bank-transfers')return platformIsOwner();
        if(view==='host-payouts')return can('payouts_view');
        if(view==='commission-rules')return can('commissions_view');
        if(view==='support-inbox')return can('support_manage_tickets');
        if(view==='audit-logs')return can('support_view_booking_details')||can('audit_logs_view');
        if(view==='listing-moderation'||view==='all-listings')return can('manage_listings_review');
        if(view==='marketplace-hosts')return can('hosts_view')||can('manage_listings_review');
        if(view==='reviews-moderation')return can('marketplace_moderate');
        if(view==='marketplace-guests')return can('guests_view');
        if(view==='platform-staff'||view==='role-management'||view==='access-control')return can('staff_view');
        if(view==='staff-activity')return can('staff_view_audit');
        return false;
      }
      var initial=platformViewFromHash();
      if(!canOpen(initial)){
        initial=can('dashboard_view')?'overview':
          can('support_manage_tickets')?'support-inbox':
          can('support_view_booking_details')?'all-bookings':
          can('audit_logs_view')?'audit-logs':
          can('manage_listings_review')?'listing-moderation':
          can('hosts_view')?'marketplace-hosts':
          can('staff_view')?'platform-staff':
          can('staff_view_audit')?'staff-activity':
          can('companies_view')?'companies':
          can('guests_view')?'marketplace-guests':
          can('payouts_view')?'host-payouts':
          can('commissions_view')?'commission-rules':
          (can('bookings_view')||can('manage_bookings'))?'all-bookings':'';
      }
      if(!initial){window.location.replace('/dashboard');return;}
      if(initial==='support-inbox'||initial==='all-bookings'||initial==='audit-logs'){
        var supportButton=root.querySelector('[data-page="'+initial+'"]');
        if(supportButton)supportButton.click();else window.location.replace('/dashboard');
      }else{
        showPlatformView(initial,{fromHash:true});
      }
    } catch (error) {
      console.error('Platform Management authorization error:', error);
      window.location.replace('/login');
    }
  }
  window.addEventListener('hashchange', function () {
    if (root.classList.contains('sfpm-authorized')) {
      showPlatformView(platformViewFromHash(), { fromHash: true });
    }
  });
  window.addEventListener('popstate', function () {
    if (root.classList.contains('sfpm-authorized')) {
      showPlatformView(platformViewFromHash(), { fromHash: true });
    }
  });
  authorize();
})();