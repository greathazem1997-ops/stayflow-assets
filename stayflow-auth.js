(function () {
  'use strict';

  var PROJECT_URL = 'https://lgqqdtbctaabhvokztmh.supabase.co';
  var PUBLISHABLE_KEY = 'sb_publishable_nPws8wXK9aHSvI9b2oHl6Q_6yGLpFkh';

  var path = window.location.pathname.replace(/\/+$/, '') || '/';

  var isLoginPage = path === '/login';
  var isForgotPasswordPage = path === '/forgot-password';
  var isResetPasswordPage = path === '/reset-password';
  var isCompaniesPage = path === '/companies';
  var isPlatformManagementPage = path === '/management' || path === '/platform-management' || path === '/platform-support';
  var isHostDashboardPage = path === '/host-dashboard';
  var isGuestDashboardPage = path === '/guest-dashboard';
  var isAccountSettingsPage = path === '/account-settings';
  var isChatPage = path === '/chat';

  var isProtectedPage =
    isAccountSettingsPage ||
    isChatPage ||
    isGuestDashboardPage ||
    isPlatformManagementPage ||
    path === '/dashboard' ||
    path === '/properties' ||
    path === '/calendar' ||
    path === '/companies' ||
    path === '/employees' ||
    path === '/reservations' ||
    path === '/guests' ||
    path === '/longtermrentals' ||
    path === '/tasks' ||
    path === '/housekeeping' ||
    path === '/maintenance' ||
    path === '/financial' ||
    path === '/plugins' ||
    isHostDashboardPage;

  // Initialize on public pages too, so the active Host workspace guard can run.

  function loadSupabase() {
    return new Promise(function (resolve, reject) {
      if (window.supabase && window.supabase.createClient) {
        resolve();
        return;
      }

      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      script.onload = resolve;
      script.onerror = function () {
        reject(new Error('Could not load Supabase service.'));
      };
      document.head.appendChild(script);
    });
  }

  function showMessage(message, success) {
    var box = document.getElementById('sf-login-message');

    if (!box) {
      var fallback = document.createElement('div');
      fallback.setAttribute('role', 'status');
      fallback.textContent = message;
      fallback.style.cssText = 'padding:12px;margin-top:15px;border-radius:8px;background:#F7F4EC;color:#59663A;border:1px solid #D8D8CC;font-size:13px;';
      var loginButton = document.getElementById('sf-login-button');
      if (loginButton && loginButton.parentNode) loginButton.parentNode.insertBefore(fallback, loginButton.nextSibling);
      return;
    }

    box.textContent = message;
    box.style.display = 'block';
    box.style.padding = '12px';
    box.style.marginTop = '15px';
    box.style.borderRadius = '7px';
    box.style.background = success ? '#edf6ed' : '#fff0f0';
    box.style.color = success ? '#315b35' : '#9b2929';
  }

  function setButtonLoading(button, loading) {
    if (!button) return;
    button.disabled = loading;
    button.textContent = loading ? 'Signing in...' : 'Sign In';
  }

  async function getValidProfile(client, userId, allowMarketplaceRoles) {
    var result = await client
      .from('profiles')
      .select('company_id, role, is_active, is_super_admin, is_platform_admin, company_saas_access')
      .eq('id', userId)
      .maybeSingle();
    if (result.error) throw result.error;

    var profile = result.data || {};
    var isPlatformAdmin = profile.is_platform_admin === true;
    var platformRoles = [];
    var platformPermissions = [];
    try {
      var platformAccessResults = await Promise.all([
        client.rpc('hv_current_platform_roles'),
        client.rpc('hv_current_platform_permissions')
      ]);
      if (!platformAccessResults[0].error && Array.isArray(platformAccessResults[0].data)) {
        platformRoles = platformAccessResults[0].data;
      }
      if (!platformAccessResults[1].error && Array.isArray(platformAccessResults[1].data)) {
        platformPermissions = platformAccessResults[1].data;
      }
    } catch (platformAccessError) {
      console.warn('Platform role context is unavailable; continuing with standard account access.', platformAccessError);
    }

    if ((isPlatformAdmin || platformRoles.length > 0) && profile.is_active !== true) {
      throw new Error('Your account is pending approval or inactive. Contact your administrator.');
    }

    if (isPlatformAdmin) {
      return Object.assign({}, profile, {
        is_platform_admin: true, is_platform_staff: true,
        platform_roles: platformRoles, platform_permissions: platformPermissions,
        has_saas_access: true, is_individual_saas: false,
        is_guest: false, is_host: false, account_type: 'platform_admin'
      });
    }

    var roleAccessResult = await client.rpc('hv_current_user_role_access');
    if (roleAccessResult.error) throw roleAccessResult.error;
    var roleAccess = roleAccessResult.data || {};
    var workspaceContext = {};
    try {
      var workspaceResult = await client.rpc('hv_get_workspace_context');
      if (!workspaceResult.error && workspaceResult.data) workspaceContext = workspaceResult.data;
    } catch (workspaceError) {
      console.warn('Workspace preference could not be loaded; using the account default.', workspaceError);
    }
    var hasSaasAccess = roleAccess.has_saas_access === true;
    var isIndividualSaas = roleAccess.is_individual_saas === true;
    var isGuest = allowMarketplaceRoles && roleAccess.is_guest === true;
    var isHost = allowMarketplaceRoles && roleAccess.is_host === true;

    var isPlatformStaff = platformRoles.length > 0 && platformPermissions.length > 0;
    if (!hasSaasAccess && !isGuest && !isHost && !isPlatformStaff) {
      throw new Error('Your account is pending approval or inactive. Contact your administrator.');
    }

    return Object.assign({}, profile, {
      is_platform_admin: false,
      is_platform_staff: isPlatformStaff,
      platform_roles: platformRoles,
      platform_permissions: platformPermissions,
      has_saas_access: hasSaasAccess,
      is_individual_saas: isIndividualSaas,
      is_guest: isGuest,
      is_host: isHost,
      active_workspace: workspaceContext.active_workspace || null,
      active_route: workspaceContext.active_route || null,
      available_workspaces: workspaceContext.available_workspaces || [],
      account_type: isIndividualSaas ? 'individual_saas' : (hasSaasAccess ? 'saas' : (isGuest ? 'guest' : (isHost ? 'individual_host' : 'platform_staff')))
    });
  }

  function defaultLanding(profile) {
    if (profile && profile.active_route) return profile.active_route;
    if (profile && profile.is_platform_staff && !profile.has_saas_access && !profile.is_guest && !profile.is_host) return '/platform-management';
    if (profile && profile.is_individual_saas) return '/dashboard';
    if (profile && profile.has_saas_access) return '/dashboard';
    if (profile && profile.is_guest) return '/guest-dashboard';
    if (profile && profile.is_host) return '/host-dashboard';
    return '/login';
  }

  function getSharedSupabaseClient() {
    if (window.StayFlowClientPromise) {
      return window.StayFlowClientPromise;
    }

    window.StayFlowClientPromise = loadSupabase().then(function () {
      if (window.StayFlowSupabase && window.StayFlowSupabase.auth) {
        return window.StayFlowSupabase;
      }

      var client = window.supabase.createClient(
        PROJECT_URL,
        PUBLISHABLE_KEY,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        }
      );

      window.StayFlowSupabase = client;
      return client;
    }).catch(function (error) {
      window.StayFlowClientPromise = null;
      throw error;
    });

    return window.StayFlowClientPromise;
  }

  async function start() {
    var client = await getSharedSupabaseClient();

    // Password recovery pages use the shared client but must remain accessible
    // without a normal signed-in profile.
    if (isForgotPasswordPage || isResetPasswordPage) return client;

    if (isLoginPage) {
      var form = document.getElementById('sf-login-form');
      var emailInput = document.getElementById('sf-email');
      var passwordInput = document.getElementById('sf-password');
      var button = document.getElementById('sf-login-button');

      if (!emailInput || !passwordInput || !button) {
        throw new Error('Login form elements could not be found.');
      }

      var submitLogin = async function (event) {
        if (event) event.preventDefault();

        if (button.disabled) return;

        var email = emailInput.value.trim();
        var password = passwordInput.value;

        if (!email || !password) {
          showMessage('Please enter your email and password.', false);
          return;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          showMessage('Please enter a valid email address.', false);
          emailInput.focus();
          return;
        }

        setButtonLoading(button, true);

        try {
          var login = await client.auth.signInWithPassword({
            email: email,
            password: password
          });

          if (login.error) throw login.error;

          var loginProfile = await getValidProfile(client, login.data.user.id, true);
          window.StayFlowAuthProfile = loginProfile;

          showMessage('Login successful. Redirecting...', true);
          window.location.replace(defaultLanding(loginProfile));

        } catch (error) {
          await client.auth.signOut();

          showMessage(
            error.message || 'Login failed. Please try again.',
            false
          );

          setButtonLoading(button, false);
        }
      };

      if (form && form.tagName === 'FORM') {
        if (form.dataset.connected !== '1') {
          form.dataset.connected = '1';
          form.addEventListener('submit', submitLogin);
        }
      } else if (button.dataset.connected !== '1') {
        button.dataset.connected = '1';
        button.addEventListener('click', submitLogin);
      }

      // Attach the Sign In handler before checking for an existing session.
      // The previous order left the button inert while getSession() was pending.
      var existingSession = await client.auth.getSession();

      if (existingSession.data && existingSession.data.session) {
        try {
          var existingProfile = await getValidProfile(
            client,
            existingSession.data.session.user.id,
            true
          );
          window.location.replace(defaultLanding(existingProfile));
          return;
        } catch (error) {
          await client.auth.signOut();
        }
      }

      [emailInput, passwordInput].forEach(function (input) {
        if (input.dataset.enterConnected === '1') return;
        input.dataset.enterConnected = '1';
        input.addEventListener('keydown', function (event) {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitLogin(event);
          }
        });
      });
    }

    // Keep authenticated users inside the dedicated workspace selected in Hostavation.
    // Company SaaS and Individual SaaS both return to /dashboard.
    // Marketplace Hosts return to /host-dashboard. Other workspaces remain unaffected.
    if (!isProtectedPage) {
      if (!isLoginPage && !isForgotPasswordPage && !isResetPasswordPage) {
        var publicSessionResult = await client.auth.getSession();
        var publicSession = publicSessionResult.data && publicSessionResult.data.session;
        if (publicSession) {
          try {
            var publicProfile = await getValidProfile(client, publicSession.user.id, true);

            if (publicProfile.active_workspace === 'saas' &&
                (publicProfile.has_saas_access === true || publicProfile.is_individual_saas === true)) {
              var saasLandingRoute = '/dashboard';
              window.location.replace(saasLandingRoute + (window.location.hash || ''));
              return client;
            }

            if (publicProfile.is_host === true && publicProfile.active_workspace === 'host') {
              window.location.replace('/host-dashboard' + (window.location.hash || ''));
              return client;
            }
          } catch (publicWorkspaceError) {
            console.warn('Active workspace route guard could not verify the selected mode.', publicWorkspaceError);
          }
        }
      }
      return client;
    }

    if (isProtectedPage) {
      var sessionResult = await client.auth.getSession();
      var session = sessionResult.data.session;

      if (!session) {
        window.location.replace('/login');
        return;
      }

      try {
        var profile = await getValidProfile(client, session.user.id, true);
        window.StayFlowAuthProfile = profile;

        if (isHostDashboardPage && (profile.is_guest === true || profile.is_host === true || profile.has_saas_access === true)) {
          var addOtherWorkspaces = function (attempt) {
            var hostSidebar = document.getElementById('sfh-sidebar');
            if (!hostSidebar) {
              if (attempt < 12) window.setTimeout(function () { addOtherWorkspaces(attempt + 1); }, 250);
              return;
            }
            function addSwitch(key, href, label) {
              if (hostSidebar.querySelector('[data-hostavation-role-switch="' + key + '"]')) return;
              var link = document.createElement('a');
              link.href = href;
              link.setAttribute('data-hostavation-role-switch', key);
              link.textContent = '⇄  ' + label;
              link.style.cssText = 'display:flex;align-items:center;justify-content:center;margin:8px 14px;padding:11px 14px;border:1px solid #D8D8CC;border-radius:10px;background:#F7F4EC;color:#59663A;font-size:13px;font-weight:700;text-decoration:none;';
              hostSidebar.appendChild(link);
            }
            if (profile.is_guest === true || profile.is_host === true) addSwitch('guest', '/guest-dashboard', 'Switch to Guest Mode');
            if (profile.has_saas_access === true) {
              addSwitch('saas', '/dashboard', 'SaaS Workspace');
            }
          };
          addOtherWorkspaces(0);
        }

        if (isGuestDashboardPage && profile.is_guest !== true && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_host ? '/host-dashboard' : defaultLanding(profile));
          return;
        }

        if (isHostDashboardPage && profile.is_host !== true && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_guest ? '/guest-dashboard' : defaultLanding(profile));
          return;
        }

        var isCompanySaaSRoute = [
          '/dashboard','/properties','/calendar','/employees',
          '/reservations','/guests','/longtermrentals','/tasks','/housekeeping',
          '/maintenance','/financial','/plugins','/chat'
        ].includes(path);
        if (isCompanySaaSRoute && !profile.has_saas_access && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_guest ? '/guest-dashboard' : (profile.is_host ? '/host-dashboard' : '/login'));
          return;
        }

        // The opened protected workspace becomes the user's saved active mode.
        var requestedWorkspace = isGuestDashboardPage && profile.is_guest === true ? 'guest' :
          (isHostDashboardPage && profile.is_host === true ? 'host' :
          (isCompanySaaSRoute && profile.has_saas_access === true ? 'saas' : null));
        if (requestedWorkspace && profile.active_workspace !== requestedWorkspace) {
          try {
            var savedWorkspace = await client.rpc('hv_set_active_workspace', { p_workspace: requestedWorkspace });
            if (savedWorkspace.error) throw savedWorkspace.error;
            if (savedWorkspace.data) {
              profile.active_workspace = savedWorkspace.data.active_workspace;
              profile.active_route = savedWorkspace.data.active_route;
              window.StayFlowAuthProfile = profile;
            }
          } catch (workspaceSaveError) {
            console.warn('Could not save the current workspace preference.', workspaceSaveError);
          }
        }

        if (isPlatformManagementPage && profile.is_platform_admin !== true && profile.is_platform_staff !== true) {
          window.location.replace('/dashboard');
          return;
        }

        if (isCompaniesPage && profile.is_super_admin !== true && profile.is_platform_admin !== true &&
            !(Array.isArray(profile.platform_permissions) && profile.platform_permissions.indexOf('companies_view') !== -1)) {
          window.location.replace('/dashboard');
          return;
        }

      } catch (error) {
        await client.auth.signOut();
        window.location.replace('/login');
        throw error;
      }
    }

    return client;
  }

  window.StayFlowReady = start();

  window.StayFlowReady.catch(function (error) {
    console.error('StayFlow Auth initialization error:', error);

    if (isLoginPage) {
      showMessage(
        error.message || 'Unable to connect to the login service.',
        false
      );
    } else if (isProtectedPage) {
      window.location.replace('/login');
    }
  });

})();