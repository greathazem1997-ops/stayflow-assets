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
  function showPlatformView(view) {
    var overview = document.getElementById('sfpm-overview-view');
    var companiesView = document.getElementById('sfpm-companies-view');
    if (overview) overview.hidden = view !== 'overview';
    if (companiesView) companiesView.hidden = view !== 'companies';
    root.querySelectorAll('.sfpm-nav-item').forEach(function (item) { item.classList.remove('active'); });
    if (view === 'overview') {
      var dash = root.querySelector('.sfpm-nav-item[data-page="overview"]');
      if (dash) dash.classList.add('active');
    } else {
      var parent = root.querySelector('[data-group="companies"]');
      if (parent) parent.classList.add('active');
    }
    closeMobile();
    if (view === 'companies') loadCompaniesView();
    icons();
  }
  root.querySelectorAll('.sfpm-nav-item[data-page="overview"]').forEach(function (button) {
    button.addEventListener('click', function () { showPlatformView('overview'); });
  });
  root.querySelectorAll('.sfpm-subnav button[data-page="companies-list"]').forEach(function (button) {
    button.addEventListener('click', function () { showPlatformView('companies'); });
  });
  root.querySelectorAll('.sfpm-subnav button:not([data-page])').forEach(function (button) {
    button.addEventListener('click', function () {
      closeMobile();
      window.alert('This section will be implemented in its own module.');
    });
  });
  root.querySelectorAll('.sfpm-quick-actions button').forEach(function (button) { button.addEventListener('click', function () { window.alert('This action will be enabled when its module is connected.'); }); });
  var viewAll = document.getElementById('sfpm-view-all');
  if (viewAll) viewAll.addEventListener('click', function () { window.alert('The full activity log will open when the Operations module is connected.'); });

  var period = document.getElementById('sfpm-period');
  if (period) period.addEventListener('change', function () {
    if (period.value === 'custom') window.alert('Custom date range will be enabled when live dashboard data is connected.');
  });

  var companiesLoaded = false;
  var companyRowsCache = [];
  function safeText(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]; }); }
  function formatDate(value) {
    if (!value) return '—';
    var date = new Date(value);
    return isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, {year:'numeric',month:'short',day:'numeric'});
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
      return '<tr><td><span class="sfpm-company-name">' + safeText(company.name || 'Unnamed company') + '</span><span class="sfpm-company-meta">ID: ' + safeText(company.id.slice(0,8)) + '…</span></td><td><div class="sfpm-company-contact"><span>' + safeText(company.email || '—') + '</span><span>' + safeText(company.phone || '—') + '</span></div></td><td>' + company.total_users + ' <span class="sfpm-company-meta">(' + company.active_users + ' active)</span></td><td>' + company.active_properties + ' <span class="sfpm-company-meta">of ' + company.total_properties + ' total</span></td><td>' + formatDate(company.created_at) + '</td><td><span class="sfpm-company-status ' + (company.is_active ? 'active' : 'inactive') + '">' + (company.is_active ? 'Active' : 'Inactive') + '</span></td></tr>';
    }).join('');
    mobile.innerHTML = filtered.map(function (company) {
      return '<article class="sfpm-company-mobile-card"><div class="sfpm-company-mobile-head"><div><strong class="sfpm-company-name">' + safeText(company.name || 'Unnamed company') + '</strong><span class="sfpm-company-meta">' + safeText(company.email || company.phone || 'No contact details') + '</span></div><span class="sfpm-company-status ' + (company.is_active ? 'active' : 'inactive') + '">' + (company.is_active ? 'Active' : 'Inactive') + '</span></div><div class="sfpm-company-mobile-grid"><div><span>Total users</span><strong>' + company.total_users + ' (' + company.active_users + ' active)</strong></div><div><span>Active properties</span><strong>' + company.active_properties + ' / ' + company.total_properties + '</strong></div><div><span>Registered</span><strong>' + formatDate(company.created_at) + '</strong></div><div><span>Company ID</span><strong>' + safeText(company.id.slice(0,8)) + '…</strong></div></div></article>';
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

  async function authorize() {
    try {
      var db = await getClient();
      var result = await db.auth.getSession();
      var session = result.data && result.data.session;
      if (result.error || !session) {
        window.location.replace('/login');
        return;
      }
      var profileResult = await db.from('profiles')
        .select('is_active,is_platform_admin,is_super_admin,role')
        .eq('id', session.user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      var p = profileResult.data;
      if (!p || p.is_active !== true || p.is_platform_admin !== true) {
        window.location.replace('/dashboard');
        return;
      }
      var roleLabel = document.getElementById('sfpm-role-label');
      if (roleLabel) roleLabel.textContent = 'Platform Admin';
      root.classList.add('sfpm-authorized');
    } catch (error) {
      console.error('Platform Management authorization error:', error);
      window.location.replace('/login');
    }
  }
  authorize();
})();