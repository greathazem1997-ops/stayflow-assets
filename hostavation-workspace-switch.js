(function () {
  'use strict';
  if (window.__hostavationWorkspaceSwitchInit) return;
  window.__hostavationWorkspaceSwitchInit = true;

  var client = null;
  var context = null;
  var switcher = null;

  function loadSupabase() {
    if (window.StayFlowReady && typeof window.StayFlowReady.then === 'function') return window.StayFlowReady;
    if (window.StayFlowClientPromise) return window.StayFlowClientPromise;
    if (window.StayFlowSupabase && window.StayFlowSupabase.auth) return Promise.resolve(window.StayFlowSupabase);
    return Promise.reject(new Error('Authentication client is not initialized.'));
  }

  function workspaceLabel(workspace) {
    if (workspace === 'guest') return 'Traveling';
    if (workspace === 'host') return 'Hosting';
    if (workspace === 'saas') return 'SaaS Workspace';
    return 'Workspace';
  }

  function targetWorkspace() {
    var available = context && context.available_workspaces || [];
    if (context.active_workspace === 'guest') {
      /* SaaS accounts return to SaaS even if the context list is stale. */
      if (context.has_saas_access === true || available.indexOf('saas') !== -1) return 'saas';
      if (available.indexOf('host') !== -1) return 'host';
    }
    /* SaaS users can provision their linked Guest identity on click.
       Do not require 'guest' to exist in available_workspaces before showing it. */
    if (context.has_saas_access === true && context.active_workspace === 'saas') return 'guest';
    if (available.indexOf('guest') !== -1) return 'guest';
    return null;
  }

  function showStatus(message) {
    if (!switcher) return;
    var status = switcher.querySelector('[data-hv-workspace-status]');
    if (status) {
      status.textContent = message;
      status.hidden = false;
    }
  }

  function render() {
    if (!context) return;
    var target = targetWorkspace();
    if (!target) return;

    switcher = document.createElement('div');
    switcher.setAttribute('data-hv-workspace-switch', '');
    switcher.style.cssText = [
      'position:fixed','right:104px','bottom:22px','z-index:10050',
      'display:flex','align-items:center','gap:10px','padding:9px 11px',
      'border:1px solid rgba(255,255,255,.72)','border-radius:17px',
      'background:rgba(255,255,255,.58)','backdrop-filter:blur(26px) saturate(165%)',
      '-webkit-backdrop-filter:blur(26px) saturate(165%)','box-shadow:0 10px 32px rgba(24,32,18,.12),inset 0 1px 0 rgba(255,255,255,.82)',
      'font:600 12px/1.3 Inter,Arial,sans-serif','color:#59663A'
    ].join(';');
    var label = document.createElement('span');
    label.textContent = 'MODE · ' + workspaceLabel(context.active_workspace);
    label.style.cssText = 'white-space:nowrap;letter-spacing:.04em;';
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = target === 'guest' ? 'Switch to Traveling' : 'Switch to ' + workspaceLabel(target);
    button.style.cssText = 'border:0;border-radius:10px;padding:10px 12px;background:#59663A;color:#F7F4EC;font:700 12px Inter,Arial,sans-serif;cursor:pointer;white-space:nowrap;';
    button.addEventListener('click', async function () {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Switching…';
      try {
        /* Provision the linked Guest identity first, matching the global
           marketplace-header flow. This is idempotent and keeps the same auth user. */
        if (target === 'guest') {
          var provision = await client.rpc('hv_ensure_guest_identity');
          if (provision.error) throw provision.error;
        }
        var result = await client.rpc('hv_set_active_workspace', { p_workspace: target });
        if (result.error) throw result.error;
        var route = result.data && result.data.active_route;
        if (!route) throw new Error('The selected workspace route was not returned.');
        window.location.assign(route);
      } catch (error) {
        console.error('Hostavation workspace switch failed:', error);
        button.disabled = false;
        button.textContent = target === 'guest' ? 'Switch to Traveling' : 'Switch to ' + workspaceLabel(target);
        showStatus(error.message || 'Unable to switch workspace.');
      }
    });
    var status = document.createElement('span');
    status.setAttribute('data-hv-workspace-status', '');
    status.hidden = true;
    status.style.cssText = 'position:absolute;right:0;bottom:calc(100% + 8px);max-width:280px;padding:8px 10px;border-radius:9px;background:#fff;color:#8b2d2d;border:1px solid #e5caca;box-shadow:0 4px 16px rgba(0,0,0,.1);';
    switcher.appendChild(status);
    switcher.appendChild(label);
    switcher.appendChild(button);
    document.body.appendChild(switcher);

    var style = document.createElement('style');
    style.textContent = '@media(max-width:640px){[data-hv-workspace-switch]{right:88px!important;bottom:88px!important;max-width:calc(100vw - 98px);gap:7px!important;padding:7px!important}[data-hv-workspace-switch] span{font-size:10px}[data-hv-workspace-switch] button{font-size:11px!important;padding:9px 10px!important}}';
    document.head.appendChild(style);
  }

  document.addEventListener('click', async function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a[data-hostavation-role-switch]') : null;
    if (!link || !client) return;
    var key = link.getAttribute('data-hostavation-role-switch');
    var target = key === 'guest' ? 'guest' : key === 'host' ? 'host' : key === 'saas' ? 'saas' : null;
    if (!target) return;
    event.preventDefault();
    if (link.getAttribute('aria-busy') === 'true') return;
    link.setAttribute('aria-busy', 'true');
    try {
      var result = await client.rpc('hv_set_active_workspace', { p_workspace: target });
      if (result.error) throw result.error;
      var route = result.data && result.data.active_route;
      if (!route) throw new Error('The selected workspace route was not returned.');
      window.location.assign(route);
    } catch (error) {
      console.error('Hostavation workspace switch failed:', error);
      link.removeAttribute('aria-busy');
      showStatus(error.message || 'Unable to switch workspace.');
    }
  });

  loadSupabase().then(async function (loadedClient) {
    client = loadedClient;
    var sessionResult = await client.auth.getSession();
    if (!sessionResult.data || !sessionResult.data.session) return;
    var result = await client.rpc('hv_get_workspace_context');
    if (result.error) throw result.error;
    context = result.data || null;
    render();
  }).catch(function (error) {
    console.warn('Hostavation workspace switcher was not initialized:', error);
  });
})();