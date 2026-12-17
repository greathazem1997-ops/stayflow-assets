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
  root.querySelectorAll('.sfpm-subnav button').forEach(function (button) {
    button.addEventListener('click', function () {
      root.querySelectorAll('.sfpm-nav-item').forEach(function (item) { item.classList.remove('active'); });
      var parent = button.closest('.sfpm-nav-group').querySelector('.sfpm-nav-item');
      if (parent) parent.classList.add('active');
      closeMobile();
      window.alert('This section will open when its module is implemented.');
    });
  });
  root.querySelectorAll('.sfpm-quick-actions button').forEach(function (button) { button.addEventListener('click', function () { window.alert('This action will be enabled when its module is connected.'); }); });
  var viewAll = document.getElementById('sfpm-view-all');
  if (viewAll) viewAll.addEventListener('click', function () { window.alert('The full activity log will open when the Operations module is connected.'); });

  var period = document.getElementById('sfpm-period');
  if (period) period.addEventListener('change', function () {
    if (period.value === 'custom') window.alert('Custom date range will be enabled when live dashboard data is connected.');
  });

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