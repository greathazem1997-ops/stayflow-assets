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
    isHostDashboardPage;

  if (!isLoginPage && !isProtectedPage && !isForgotPasswordPage && !isResetPasswordPage) return;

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
    if (isPlatformAdmin) {
      if (profile.is_active !== true) throw new Error('Your account is pending approval or inactive. Contact your administrator.');
      return Object.assign({}, profile, {
        is_platform_admin: true, has_saas_access: true,
        is_guest: false, is_host: false, account_type: 'platform_admin'
      });
    }

    var companyActive = false;
    if (profile.company_id && profile.is_active === true) {
      var companyResult = await client.from('companies')
        .select('is_active').eq('id', profile.company_id).maybeSingle();
      if (companyResult.error) throw companyResult.error;
      companyActive = !!(companyResult.data && companyResult.data.is_active === true);
    }

    var companyRole = ['owner', 'admin', 'employee'].includes(profile.role) || profile.is_super_admin === true;
    var hasSaasAccess = profile.is_active === true &&
      !!profile.company_id && companyActive &&
      profile.company_saas_access === true && companyRole;

    var isGuest = false;
    if (allowMarketplaceRoles) {
      var signup = await client.from('account_signup_requests')
        .select('account_type, status').eq('user_id', userId).maybeSingle();
      if (signup.error) throw signup.error;
      isGuest = !!(signup.data &&
        signup.data.account_type === 'guest' &&
        signup.data.status === 'registered');
    }

    var isHost = false;
    if (allowMarketplaceRoles && profile.is_active === true) {
      var individualHost = await client.from('marketplace_host_accounts')
        .select('status').eq('user_id', userId).eq('status', 'active').maybeSingle();
      if (individualHost.error) throw individualHost.error;
      isHost = !!individualHost.data;

      if (!isHost && hasSaasAccess && ['owner', 'admin'].includes(profile.role)) {
        var companyHost = await client.from('marketplace_company_host_accounts')
          .select('status').eq('company_id', profile.company_id)
          .eq('status', 'active').maybeSingle();
        if (companyHost.error) throw companyHost.error;
        isHost = !!companyHost.data;
      }

      if (!isHost) {
        var cohost = await client.from('marketplace_listing_cohosts')
          .select('id').eq('cohost_user_id', userId).eq('status', 'active').limit(1);
        if (cohost.error) throw cohost.error;
        isHost = !!(cohost.data && cohost.data.length);
      }
    }

    if (!hasSaasAccess && !isGuest && !isHost) {
      throw new Error('Your account is pending approval or inactive. Contact your administrator.');
    }

    return Object.assign({}, profile, {
      is_platform_admin: false,
      has_saas_access: hasSaasAccess,
      is_guest: isGuest,
      is_host: isHost,
      account_type: hasSaasAccess ? 'saas' : (isGuest ? 'guest' : 'individual_host')
    });
  }

  function defaultLanding(profile) {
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

      var existingSession = await client.auth.getSession();

      if (existingSession.data.session) {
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

      var submitLogin = async function (event) {
        if (event) event.preventDefault();

        if (button.disabled) return;

        var email = emailInput.value.trim();
        var password = passwordInput.value;

        if (!email || !password) {
          showMessage('Please enter your email and password.', false);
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

        if (isGuestDashboardPage && profile.is_guest !== true && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_host ? '/host-dashboard' : defaultLanding(profile));
          return;
        }

        if (isHostDashboardPage && profile.is_host !== true && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_guest ? '/guest-dashboard' : defaultLanding(profile));
          return;
        }

        var isCompanySaaSRoute = [
          '/dashboard','/properties','/calendar','/companies','/employees',
          '/reservations','/guests','/longtermrentals','/tasks','/housekeeping',
          '/maintenance','/financial','/chat'
        ].includes(path);
        if (isCompanySaaSRoute && !profile.has_saas_access && profile.is_platform_admin !== true) {
          window.location.replace(profile.is_guest ? '/guest-dashboard' : (profile.is_host ? '/host-dashboard' : '/login'));
          return;
        }

        if (isPlatformManagementPage && profile.is_platform_admin !== true) {
          window.location.replace('/dashboard');
          return;
        }

        if (isCompaniesPage && profile.is_super_admin !== true && profile.is_platform_admin !== true) {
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