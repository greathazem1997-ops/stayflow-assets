(function () {
  'use strict';

  var root = document.getElementById('sf-host-dashboard');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var PROJECT_URL = 'https://lgqqdtbctaabhvokztmh.supabase.co';
  var PUBLISHABLE_KEY = 'sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh';
  var client = null;

  function showNotice(message) {
    var notice = root.querySelector('#sfh-notice');
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = false;
  }

  function hideNotice() {
    var notice = root.querySelector('#sfh-notice');
    if (notice) notice.hidden = true;
  }

  function loadClient() {
    if (window.StayFlowSupabase && window.StayFlowSupabase.auth) {
      return Promise.resolve(window.StayFlowSupabase);
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      return Promise.reject(new Error('The StayFlow authentication service could not be loaded.'));
    }
    client = window.supabase.createClient(PROJECT_URL, PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    window.StayFlowSupabase = client;
    return Promise.resolve(client);
  }

  function setAccount(session) {
    var email = session && session.user ? (session.user.email || '') : '';
    var emailNode = root.querySelector('#sfh-user-email');
    var nameNode = root.querySelector('#sfh-account-name');
    var avatarNode = root.querySelector('#sfh-avatar');
    if (emailNode) emailNode.textContent = email || 'Signed-in account';
    if (nameNode) nameNode.textContent = email ? email.split('@')[0] : 'Host Account';
    if (avatarNode) avatarNode.textContent = (email || 'H').trim().charAt(0).toUpperCase();
  }

  function activatePanel(name) {
    var valid = ['overview','bookings','calendar','listings','pricing','earnings','reviews','messages','notifications','settings','support'];
    if (valid.indexOf(name) === -1) return;
    root.querySelectorAll('[data-panel-view]').forEach(function (panel) {
      panel.classList.toggle('is-visible', panel.getAttribute('data-panel-view') === name);
    });
    root.querySelectorAll('[data-panel]').forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-panel') === name);
    });
    root.querySelectorAll('[data-open-panel]').forEach(function (button) {
      button.setAttribute('aria-current', button.getAttribute('data-open-panel') === name ? 'page' : 'false');
    });
    var sidebar = root.querySelector('#sfh-sidebar');
    var overlay = root.querySelector('#sfh-overlay');
    var toggle = root.querySelector('#sfh-menu-toggle');
    if (sidebar) sidebar.classList.remove('is-open');
    if (overlay) overlay.classList.remove('is-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    hideNotice();
  }

  root.querySelectorAll('[data-panel]').forEach(function (button) {
    button.addEventListener('click', function () {
      activatePanel(button.getAttribute('data-panel'));
    });
  });
  root.querySelectorAll('[data-open-panel]').forEach(function (button) {
    button.addEventListener('click', function () {
      activatePanel(button.getAttribute('data-open-panel'));
    });
  });

  var sidebar = root.querySelector('#sfh-sidebar');
  var overlay = root.querySelector('#sfh-overlay');
  var toggle = root.querySelector('#sfh-menu-toggle');
  function closeMenu() {
    if (sidebar) sidebar.classList.remove('is-open');
    if (overlay) overlay.classList.remove('is-open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }
  if (toggle) toggle.addEventListener('click', function () {
    var open = sidebar && !sidebar.classList.contains('is-open');
    if (sidebar) sidebar.classList.toggle('is-open', open);
    if (overlay) overlay.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  if (overlay) overlay.addEventListener('click', closeMenu);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeMenu();
  });

  var logout = root.querySelector('#sfh-logout');
  if (logout) logout.addEventListener('click', async function () {
    logout.disabled = true;
    try {
      var authClient = await loadClient();
      var result = await authClient.auth.signOut({ scope: 'local' });
      if (result.error) throw result.error;
      window.location.replace('/login');
    } catch (error) {
      console.error('StayFlow Host sign-out error:', error);
      showNotice(error.message || 'Unable to sign out. Please try again.');
      logout.disabled = false;
    }
  });

  var createListing = root.querySelector('#sfh-create-listing');
  if (createListing) createListing.addEventListener('click', function () {
    showNotice('The approved nine-step Create Listing flow will be connected after the Marketplace listing data model and permissions are implemented.');
  });

  async function initialize() {
    try {
      var authClient = await loadClient();
      var result = await authClient.auth.getSession();
      if (result.error) throw result.error;
      var session = result.data && result.data.session;
      if (!session) {
        window.location.replace('/login');
        return;
      }

      var hostAccess = await authClient
        .from('account_signup_requests')
        .select('account_type, status')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (hostAccess.error) throw hostAccess.error;
      if (!hostAccess.data ||
          hostAccess.data.account_type !== 'individual_host' ||
          hostAccess.data.status !== 'registered') {
        await authClient.auth.signOut({ scope: 'local' });
        window.location.replace('/login');
        return;
      }

      setAccount(session);
      authClient.auth.onAuthStateChange(function (_event, nextSession) {
        if (!nextSession) window.location.replace('/login');
        else setAccount(nextSession);
      });
      showNotice('Host workspace shell is ready. Marketplace identity, host authorization and live data are not connected yet; no listing or financial data is being exposed in this phase.');
    } catch (error) {
      console.error('StayFlow Host Dashboard initialization error:', error);
      showNotice(error.message || 'Unable to initialize the Host workspace.');
    }
  }

  initialize();
})();
