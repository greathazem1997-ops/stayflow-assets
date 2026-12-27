const { test, expect } = require('@playwright/test');

test.describe('Hostavation public marketplace', () => {
  test('Homes page loads and exposes the marketplace root', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.stack || error.message));

    const response = await page.goto('/index/0-21', { waitUntil: 'domcontentloaded' });
    expect(response, 'Homes should return a document response').not.toBeNull();
    expect(response.status()).toBeLessThan(400);
    await expect(page.locator('#stayflow-homes')).toBeVisible();
    await expect(page.getByText('Homes to explore')).toBeVisible();

    // Ucoz injects a platform bundle that currently throws independently of Hostavation assets.\n    // Keep it visible in CI logs, but fail only on application-owned script exceptions.\n    const platformErrors = pageErrors.filter(stack => stack.includes('/.s/t/2301/main.js'));\n    if (platformErrors.length) console.warn('Known Ucoz platform exceptions:', platformErrors);\n    const applicationErrors = pageErrors.filter(stack => !stack.includes('/.s/t/2301/main.js'));\n    expect(applicationErrors, 'Uncaught JavaScript errors in Hostavation assets').toEqual([]);
  });

  test('mobile marketplace navigation contains exactly three destinations', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'This navigation is intentionally mobile-only.');

    const response = await page.goto('/index/0-21', { waitUntil: 'domcontentloaded' });
    expect(response).not.toBeNull();
    expect(response.status()).toBeLessThan(400);

    const nav = page.locator('#hv-market-mobile-bottom-nav');
    await expect(nav).toBeVisible();
    await expect(nav.locator('a')).toHaveCount(3);
    await expect(nav.getByRole('link', { name: 'Explore' })).toHaveAttribute('href', '/index/0-21');
    await expect(nav.getByRole('link', { name: 'Wishlist' })).toHaveAttribute('href', '/guest-dashboard?view=saved');
    await expect(nav.getByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login');
  });

  test('Host dashboard serves the mobile navigation structure', async ({ request }) => {
    const response = await request.get('/host-dashboard');
    expect(response.status()).toBeLessThan(400);
    const html = await response.text();

    for (const selector of [
      'id="sfh-bottom-nav"',
      'id="sfh-bottom-more"',
      'id="sfh-bottom-more-menu"',
      'id="sfh-bottom-logout"',
      'data-panel="overview"',
      'data-panel="bookings"',
      'data-panel="calendar"',
      'data-panel="listings"'
    ]) {
      expect(html, `Host dashboard is missing ${selector}`).toContain(selector);
    }

    for (const label of ['Pricing &amp; Availability', 'Earnings &amp; Payouts', 'Help &amp; Support', 'Sign out']) {
      expect(html).toContain(label);
    }
  });

  test('Unauthenticated visitors cannot open the Host Dashboard', async ({ page }) => {
    await page.goto('/host-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login(?:$|\?)/, { timeout: 20000 });
    await expect(page.locator('#sf-login-button')).toBeVisible();
  });

  test('Login page exposes the expected sign-in controls', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    const response = await page.goto('/login', { waitUntil: 'domcontentloaded' });
    expect(response).not.toBeNull();
    expect(response.status()).toBeLessThan(400);
    await expect(page.locator('#sf-email')).toBeVisible();
    await expect(page.locator('#sf-password')).toBeVisible();
    await expect(page.locator('#sf-login-button')).toBeVisible();

    expect(pageErrors, 'Uncaught JavaScript errors on Login').toEqual([]);
  });
});

const email = process.env.HOSTAVATION_TEST_EMAIL;
const password = process.env.HOSTAVATION_TEST_PASSWORD;
const expectedProfilePath = process.env.HOSTAVATION_EXPECTED_PROFILE_PATH || '/guest-dashboard';

test('authenticated account changes the mobile Login tab to Profile', async ({ page, isMobile }) => {
  test.skip(!email || !password, 'Set HOSTAVATION_TEST_EMAIL and HOSTAVATION_TEST_PASSWORD GitHub secrets to enable this test.');
  test.skip(!isMobile, 'Authentication navigation test runs in the mobile project.');

  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.locator('#sf-email').fill(email);
  await page.locator('#sf-password').fill(password);
  await page.locator('#sf-login-button').click();

  await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
  await page.goto('/index/0-21', { waitUntil: 'domcontentloaded' });

  const profileLink = page.locator('#hv-market-mobile-bottom-nav [data-auth-nav-link]');
  await expect(profileLink).toHaveText('Profile', { timeout: 20000 });
  await expect(profileLink).toHaveAttribute('href', expectedProfilePath);
});


const hostEmail = process.env.HOSTAVATION_HOST_TEST_EMAIL;
const hostPassword = process.env.HOSTAVATION_HOST_TEST_PASSWORD;

test.describe('Host account journeys', () => {
  test.beforeEach(async ({ isMobile }) => {
    test.skip(!hostEmail || !hostPassword, 'Set HOSTAVATION_HOST_TEST_EMAIL and HOSTAVATION_HOST_TEST_PASSWORD GitHub secrets to enable Host tests.');
    test.skip(!isMobile, 'Host account journey tests run in the mobile project.');
  });

  async function signInAsHost(page) {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#sf-email').fill(hostEmail);
    await page.locator('#sf-password').fill(hostPassword);
    await page.locator('#sf-login-button').click();
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
  }

  test('Host mobile navigation, More menu and sign out work', async ({ page }) => {
    await signInAsHost(page);
    await page.goto('/host-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#sf-host-dashboard')).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await page.locator('#sfh-user-email').textContent())?.toLowerCase(), { timeout: 20000 }).toBe(hostEmail.toLowerCase());

    const nav = page.locator('#sfh-bottom-nav');
    const more = page.locator('#sfh-bottom-more');
    const menu = page.locator('#sfh-bottom-more-menu');
    await expect(nav).toBeVisible();
    for (const panel of ['overview', 'bookings', 'calendar', 'listings']) {
      await expect(nav.locator('[data-panel="' + panel + '"]')).toBeVisible();
    }

    await more.click();
    await expect(menu).toBeVisible();
    await menu.locator('[data-panel="pricing"]').click();
    await expect(page.locator('[data-panel-view="pricing"]')).toHaveClass(/is-visible/);
    await expect(menu).toBeHidden();
    await expect(more).toHaveClass(/is-active/);

    await more.click();
    await menu.locator('[data-panel="earnings"]').click();
    await expect(page.locator('[data-panel-view="earnings"]')).toHaveClass(/is-visible/);
    await expect(menu).toBeHidden();

    await more.click();
    const logout = page.locator('#sfh-bottom-logout');
    await expect(logout).toBeVisible();
    await logout.click();
    await expect(page).toHaveURL(/\/login(?:$|\?)/, { timeout: 20000 });
    await expect(page.locator('#sf-login-button')).toBeVisible();
  });
});

test.describe('Guest account journeys', () => {
  test.beforeEach(async ({ isMobile }) => {
    test.skip(!email || !password, 'Guest test account secrets are required.');
    test.skip(!isMobile, 'Guest account journey tests run in the mobile project.');
  });

  async function signInAsGuest(page) {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#sf-email').fill(email);
    await page.locator('#sf-password').fill(password);
    await page.locator('#sf-login-button').click();
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
  }

  test('Guest Wishlist opens and loads saved homes without modifying them', async ({ page }) => {
    await signInAsGuest(page);
    await page.goto('/guest-dashboard?view=saved', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#hv-guest-dashboard')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-view-panel="saved"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#hvg-saved-homes')).toBeVisible();
    await expect(page.locator('#hvg-saved-count')).not.toHaveText('—', { timeout: 20000 });
    await expect(page.getByRole('heading', { name: 'Saved Homes' })).toBeVisible();
  });

  test('Guest mobile More menu opens a secondary view and closes', async ({ page }) => {
    await signInAsGuest(page);
    await page.goto('/guest-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hv-guest-dashboard')).toBeVisible({ timeout: 20000 });

    const moreButton = page.locator('#hvg-bottom-more');
    const moreMenu = page.locator('#hvg-bottom-more-menu');
    await expect(moreButton).toBeVisible();
    await moreButton.click();
    await expect(moreMenu).toBeVisible();
    await moreMenu.getByRole('button', { name: 'Payments' }).click();
    await expect(page.locator('[data-view-panel="payments"]')).toBeVisible();
    await expect(moreMenu).toBeHidden();
    await expect(moreButton).toHaveClass(/is-active/);
  });

  test('Guest can sign out from mobile More and protected dashboard redirects to Login', async ({ page }) => {
    await signInAsGuest(page);
    const scriptFailures = [];
    const pageErrors = [];
    page.on('requestfailed', request => {
      if (/stayflow-auth\\.js|guest-dashboard\\.js|supabase-js/i.test(request.url())) {
        scriptFailures.push({ url: request.url(), error: request.failure()?.errorText || 'request failed' });
      }
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto('/guest-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hv-guest-dashboard')).toBeVisible({ timeout: 20000 });
    // guest-dashboard.js keeps its client private inside an IIFE.
    // Wait for the authenticated account identity rendered by its startup flow.
    await expect(page.locator('#hvg-email')).not.toHaveText('Loading account…', { timeout: 20000 });
    await expect(page.locator('#hvg-notice')).toBeHidden();

    const authState = await page.evaluate(() => ({
      readyType: typeof window.StayFlowReady,
      clientPromiseType: typeof window.StayFlowClientPromise,
      sharedClientType: typeof window.StayFlowSupabase,
      authScripts: Array.from(document.scripts).map(script => script.src).filter(src => /stayflow-auth\\.js|guest-dashboard\\.js|supabase-js/i.test(src))
    }));
    console.log('Guest auth initialization diagnostics:', JSON.stringify({ authState, scriptFailures, pageErrors }));

    await page.locator('#hvg-bottom-more').click();
    const logout = page.locator('#hvg-bottom-logout');
    await expect(logout).toBeVisible();
    const runtimeErrors = [];
    page.on('console', message => {
      if (message.type() === 'error') runtimeErrors.push(message.text());
    });
    await logout.click();
    await page.waitForTimeout(1500);
    const postLogoutState = await page.evaluate(async () => {
      let sessionState = 'unavailable';
      try {
        const client = window.StayFlowSupabase || (window.StayFlowClientPromise && await window.StayFlowClientPromise);
        if (client?.auth) {
          const result = await client.auth.getSession();
          sessionState = result.error ? 'error: ' + result.error.message : (result.data?.session ? 'session-present' : 'no-session');
        }
      } catch (error) {
        sessionState = 'exception: ' + (error?.message || String(error));
      }
      return {
        pathname: location.pathname,
        notice: document.querySelector('#hvg-notice')?.textContent || document.querySelector('[role="status"]')?.textContent || '',
        logoutDisabled: document.querySelector('#hvg-bottom-logout')?.disabled ?? null,
        sessionState
      };
    });
    console.log('Guest post-logout diagnostics:', JSON.stringify({ postLogoutState, runtimeErrors }));

    await expect.poll(async () => new URL(page.url()).pathname, { timeout: 20000 }).toMatch(/\/login$/);
    await expect(page.locator('#sf-login-button')).toBeVisible();

    await page.goto('/guest-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login(?:$|\?)/, { timeout: 20000 });
  });
});


test.describe('Guest dashboard functional coverage audit (read-only)', () => {
  test.beforeEach(async ({ isMobile }) => {
    test.skip(!email || !password, 'Guest test account secrets are required.');
    test.skip(!isMobile, 'Authenticated dashboard audit runs in the mobile project.');
  });

  test('Guest overview, bookings, saved homes and profile render after data loading', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#sf-email').fill(email);
    await page.locator('#sf-password').fill(password);
    await page.locator('#sf-login-button').click();
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
    await page.goto('/guest-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hv-guest-dashboard')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#hvg-email')).not.toHaveText('Loading account…', { timeout: 20000 });
    await expect(page.locator('#hvg-notice')).toBeHidden();

    await expect(page.locator('#hvg-upcoming-count')).not.toHaveText('—');
    await expect(page.locator('#hvg-total-count')).not.toHaveText('—');
    await expect(page.locator('#hvg-all-bookings')).not.toContainText('Loading bookings…');
    await expect(page.locator('#hvg-profile-details')).not.toContainText('Loading profile…');
    await expect(page.locator('#hvg-saved-homes')).not.toContainText('Loading saved homes…');

    for (const view of ['bookings', 'saved']) {
      await page.locator('#hvg-bottom-nav [data-view="' + view + '"]').click();
      await expect(page.locator('[data-view-panel="' + view + '"]')).toHaveClass(/is-visible/);
    }
    await page.locator('#hvg-bottom-more').click();
    await page.locator('#hvg-bottom-more-menu [data-view="profile"]').click();
    await expect(page.locator('[data-view-panel="profile"]')).toHaveClass(/is-visible/);
  });

  test('Guest secondary views are reachable and unfinished modules are explicitly identified', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#sf-email').fill(email);
    await page.locator('#sf-password').fill(password);
    await page.locator('#sf-login-button').click();
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
    await page.goto('/guest-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hv-guest-dashboard')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#hvg-email')).not.toHaveText('Loading account…', { timeout: 20000 });

    await page.locator('#hvg-bottom-nav [data-view="messages"]').click();
    await expect(page.locator('[data-view-panel="messages"]')).toHaveClass(/is-visible/);
    await expect(page.locator('[data-view-panel="messages"]')).toContainText('Marketplace messaging is connected');
    const expectedPlaceholders = {
      payments: 'Payment details will appear here',
      reviews: 'Reviews will appear here',
      settings: 'Account settings will be available here',
      support: 'Support options will appear here'
    };
    for (const [view, text] of Object.entries(expectedPlaceholders)) {
      await page.locator('#hvg-bottom-more').click();
      const menu = page.locator('#hvg-bottom-more-menu');
      await expect(menu).toBeVisible();
      await menu.locator('[data-view="' + view + '"]').click();
      const panel = page.locator('[data-view-panel="' + view + '"]');
      await expect(panel).toHaveClass(/is-visible/);
      await expect(panel).toContainText(text);
    }
  });
});

test.describe('Host dashboard functional coverage audit (read-only)', () => {
  test.beforeEach(async ({ isMobile }) => {
    test.skip(!hostEmail || !hostPassword, 'Host test account secrets are required.');
    test.skip(!isMobile, 'Authenticated dashboard audit runs in the mobile project.');
  });

  async function signInAuditHost(page) {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#sf-email').fill(hostEmail);
    await page.locator('#sf-password').fill(hostPassword);
    await page.locator('#sf-login-button').click();
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 30000 });
    await page.goto('/host-dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#sf-host-dashboard')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#sfh-user-email')).not.toBeEmpty({ timeout: 20000 });
    await expect(page.locator('#sfh-notice')).toContainText('Host account verified', { timeout: 20000 });
  }

  test('Host bookings, calendar, listings and pricing load and support read-only navigation', async ({ page }) => {
    await signInAuditHost(page);

    await page.locator('#sfh-bottom-nav [data-panel="bookings"]').click();
    await expect(page.locator('[data-panel-view="bookings"]')).toHaveClass(/is-visible/);
    await expect(page.locator('#sfh-bookings-content')).not.toContainText('Loading');

    await page.locator('#sfh-bottom-nav [data-panel="calendar"]').click();
    await expect(page.locator('[data-panel-view="calendar"]')).toHaveClass(/is-visible/);
    await expect(page.locator('#sfh-host-calendar')).toBeVisible();
    await expect(page.locator('#sfh-cal-selected-label')).not.toBeEmpty();
    await page.locator('#sfh-host-calendar [data-sfh-cal-view="week"]').click();
    await expect(page.locator('#sfh-host-calendar [data-sfh-cal-view="week"]')).toHaveClass(/is-active/);
    await page.locator('#sfh-host-calendar [data-sfh-cal-view="month"]').click();
    await expect(page.locator('#sfh-host-calendar [data-sfh-cal-view="month"]')).toHaveClass(/is-active/);

    await page.locator('#sfh-bottom-nav [data-panel="listings"]').click();
    await expect(page.locator('[data-panel-view="listings"]')).toHaveClass(/is-visible/);
    await expect(page.locator('#sfh-listings-content')).not.toContainText('Loading your listings');

    await page.locator('#sfh-bottom-more').click();
    const menu = page.locator('#sfh-bottom-more-menu');
    await menu.locator('[data-panel="pricing"]').click();
    await expect(page.locator('[data-panel-view="pricing"]')).toHaveClass(/is-visible/);
    await expect(page.locator('#sfh-pricing-status')).toBeVisible();
    await expect(page.locator('#sfh-pricing-listing')).toBeVisible();
    // Deliberately do not invoke Save Pricing or any listing/booking mutation.
  });

  test('Host secondary modules expose their current implementation status', async ({ page }) => {
    await signInAuditHost(page);
    const placeholders = {
      earnings: 'Financial figures will be sourced',
      reviews: 'Only eligible reviews linked to completed bookings',
      messages: 'Marketplace conversations will remain isolated',
      notifications: 'In-app, push and email preferences',
      settings: 'Profile, verification, co-host permissions',
      support: 'Support tickets and conversations'
    };
    for (const [panelName, description] of Object.entries(placeholders)) {
      await page.locator('#sfh-bottom-more').click();
      const menu = page.locator('#sfh-bottom-more-menu');
      await expect(menu).toBeVisible();
      await menu.locator('[data-panel="' + panelName + '"]').click();
      const panel = page.locator('[data-panel-view="' + panelName + '"]');
      await expect(panel).toHaveClass(/is-visible/);
      await expect(panel).toContainText(description);
    }
  });
});
