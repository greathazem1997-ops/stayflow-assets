/* ========================================
   STAYFLOW - SHARED SIDEBAR
   Unified navigation controller
   Supports all standardized dashboard pages
======================================== */

(function () {
    'use strict';

    /* ========================================
       GLOBAL INITIALIZATION GUARD
    ======================================== */

    if (window.StayFlowSidebarInitialized) return;

    /* Run shared SaaS navigation only on authenticated workspace routes.
       Public Marketplace and guest-facing pages must never receive SaaS UI. */
    const currentPath =
        window.location.pathname.replace(/\/+$/, '') || '/';

    const allowedSaaSRoutes = new Set([
        '/dashboard', '/calendar', '/reservations', '/chat', '/properties',
        '/guests', '/longtermrentals', '/financial', '/housekeeping',
        '/maintenance', '/tasks', '/employees', '/plugins'
    ]);

    if (!allowedSaaSRoutes.has(currentPath)) return;

    window.StayFlowSidebarInitialized = true;

    const navigation = [
        {
            label: 'WORKSPACE',
            items: [
                { name: 'Dashboard', url: '/dashboard', icon: '⌂' },
                { name: 'Internal Chat', url: '/chat', icon: '✉' },
                { name: 'Properties & Units', url: '/properties', icon: '▦' },
                { name: 'Calendar', url: '/calendar', icon: '▦' },
                { name: 'Reservations', url: '/reservations', icon: '▣' },
                { name: 'Guests', url: '/guests', icon: '♙' },
                { name: 'Long-Term Rentals', url: '/longtermrentals', icon: '⌂' },
                { name: 'Leads & Follow-up', url: '#', icon: '◎', soon: true }
            ]
        },
        {
            label: 'FINANCIALS',
            items: [
                { name: 'Financial Management', url: '/financial', icon: '＄' }
            ]
        },
        {
            label: 'OPERATIONS',
            items: [
                { name: 'Housekeeping', url: '/housekeeping', icon: '⌂' },
                { name: 'Maintenance', url: '/maintenance', icon: '⚙' },
                { name: 'Tasks', url: '/tasks', icon: '☑' },
                { name: 'Reports', url: '#', icon: '▤', soon: true }
            ]
        },
        {
            label: 'SETTINGS',
            items: [
                { name: 'Employees', url: '/employees', icon: '♙' },
                { name: 'Plugins', url: '/plugins', icon: '🔌' }
            ]
        }
    ];

    /* ========================================
       WAIT FOR SUPABASE
    ======================================== */


async function waitForSupabase(timeoutMs = 15000) {
    const startTime = Date.now();

    while (!window.StayFlowReady) {
        if (Date.now() - startTime >= timeoutMs) {
            throw new Error(
                'Supabase initialization timed out: StayFlowReady was not found.'
            );
        }

        await new Promise(resolve => setTimeout(resolve, 100));
    }

    const supabase = await window.StayFlowReady;

    if (
        !supabase ||
        typeof supabase.from !== 'function' ||
        !supabase.auth ||
        typeof supabase.auth.getUser !== 'function'
    ) {
        throw new Error(
            'Supabase initialization completed, but the client is invalid.'
        );
    }

    if (window.StayFlowSupabase !== supabase) {
        throw new Error(
            'Supabase client mismatch between StayFlowReady and StayFlowSupabase.'
        );
    }

    return supabase;
}

    /* ========================================
       EMPLOYEES SIDEBAR PERMISSION
       Owner / Admin / Super Admin / Platform Admin
    ======================================== */

    async function canViewEmployees() {
        try {
            const supabase = await waitForSupabase();

            const {
                data: userResult,
                error: userError
            } = await supabase.auth.getUser();

            if (userError) throw userError;

            const user = userResult?.user;

            if (!user) return false;

            const {
                data: profile,
                error: profileError
            } = await supabase
                .from('profiles')
                .select('role, is_super_admin, is_platform_admin')
                .eq('id', user.id)
                .maybeSingle();

            if (profileError) throw profileError;

            return !!profile && (
                profile.role === 'owner' ||
                profile.role === 'admin' ||
                profile.is_super_admin === true ||
                profile.is_platform_admin === true
            );

        } catch (error) {
            console.error(
                'StayFlow Employees permission error:',
                error
            );

            return false;
        }
    }


/* ========================================
   LOAD LOGGED-IN USER NAME
======================================== */

async function initializeWorkspaceUserName(layout) {
    try {
        const supabase = await waitForSupabase();

        const {
            data: userResult,
            error: userError
        } = await supabase.auth.getUser();

        if (userError) throw userError;

        const user = userResult?.user;

        if (!user) return;

        const {
            data: profile,
            error: profileError
        } = await supabase
            .from('profiles')
            .select('full_name')
            .eq('id', user.id)
            .maybeSingle();

        if (profileError) throw profileError;

        const fullName =
            profile?.full_name?.trim() || 'Employee Workspace';

        /* Existing topbar username */

        let userElement = layout.querySelector('.sf-topbar-user');

        /* Fallback for pages without a topbar username */

        if (!userElement) {
            const pageHeader = layout.querySelector('.sf-top');

            if (pageHeader) {
                userElement = document.createElement('div');
                userElement.className = 'sf-topbar-user';

                userElement.style.cssText = `
                    margin-left:auto;
                    color:#59663A;
                    font-size:13px;
                    font-weight:600;
                    white-space:nowrap;
                    align-self:center;
                `;

                pageHeader.appendChild(userElement);
            }
        }

        if (userElement) {
            userElement.textContent = fullName;
        }

    } catch (error) {
        console.error(
            'StayFlow workspace username error:',
            error
        );
    }
}

    /* ========================================
       LOGOUT
    ======================================== */

    async function handleLogout(button, messageElement) {
        if (!button || button.disabled) return;

        button.disabled = true;
        button.textContent = 'Signing out...';
        button.setAttribute('aria-busy', 'true');

        if (messageElement) {
            messageElement.textContent = '';
        }

        try {
            const supabase = await waitForSupabase();

            if (
                !supabase.auth ||
                typeof supabase.auth.signOut !== 'function'
            ) {
                throw new Error(
                    'Authentication service is not ready. Please refresh the page.'
                );
            }

            const { error } = await supabase.auth.signOut({
                scope: 'local'
            });

            if (error) throw error;

            window.location.replace('/login');

        } catch (error) {
            console.error('StayFlow logout error:', error);

            if (messageElement) {
                messageElement.textContent =
                    error.message || 'Logout failed. Please try again.';
            }

            button.disabled = false;
            button.textContent = '↪  Logout';
            button.removeAttribute('aria-busy');
        }
    }

    /* ========================================
       NOTIFICATION CENTER
    ======================================== */

    async function initializeNotifications(sidebar) {
        const trigger = sidebar.querySelector(
            '#sf-notification-trigger'
        );

        const countElement = sidebar.querySelector(
            '#sf-notification-count'
        );

        const list = sidebar.querySelector(
            '#sf-notification-list'
        );

        if (!trigger || !countElement || !list) return;

        function formatNotificationDate(value) {
            if (!value) return '';

            return new Date(value).toLocaleString('en-GB', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
            });
        }

        function updateCount(rows) {
            const unread = rows.filter(
                row => !row.is_read
            ).length;

            countElement.textContent =
                unread > 99 ? '99+' :
                unread > 0 ? String(unread) : '';

            countElement.dataset.count = String(unread);
        }

        function showMessage(message, className) {
            list.replaceChildren();

            const element = document.createElement('div');
            element.className = className;
            element.textContent = message;

            list.appendChild(element);
        }

        let supabase;
        let user;

        try {
            supabase = await waitForSupabase();

            const {
                data: userResult,
                error: userError
            } = await supabase.auth.getUser();

            if (userError) throw userError;

            user = userResult?.user;

            if (!user) {
                throw new Error('User session not found.');
            }

        } catch (error) {
            console.error(
                'StayFlow notification initialization error:',
                error
            );

            showMessage(
                'Unable to load notifications. Please refresh the page.',
                'sf-notification-error'
            );

            return;
        }

        async function loadNotifications() {
            try {
                const {
                    data: recipients,
                    error: recipientsError
                } = await supabase
                    .from('notification_recipients')
                    .select(
                        'id, notification_id, is_read, created_at'
                    )
                    .eq('user_id', user.id)
                    .eq('is_dismissed', false)
                    .order('created_at', { ascending: false });

                if (recipientsError) throw recipientsError;

                if (!recipients || recipients.length === 0) {
                    updateCount([]);

                    showMessage(
                        'No notifications yet.',
                        'sf-notification-empty'
                    );

                    return;
                }

                const notificationIds = recipients.map(
                    row => row.notification_id
                );

                const {
                    data: notifications,
                    error: notificationsError
                } = await supabase
                    .from('notifications')
                    .select(
                        'id, title, message, severity, source_module, action_url, created_at'
                    )
                    .in('id', notificationIds);

                if (notificationsError) throw notificationsError;

                const notificationMap = new Map(
                    (notifications || []).map(
                        item => [item.id, item]
                    )
                );

                const rows = recipients
                    .map(recipient => ({
                        ...recipient,
                        notification: notificationMap.get(
                            recipient.notification_id
                        )
                    }))
                    .filter(row => row.notification);

                updateCount(rows);

                if (rows.length === 0) {
                    showMessage(
                        'No notifications yet.',
                        'sf-notification-empty'
                    );

                    return;
                }

                list.replaceChildren();

                rows.forEach(row => {
                    const notification = row.notification;

                    const item = document.createElement('div');

                    item.className =
                        'sf-notification-item' +
                        (row.is_read ? '' : ' is-unread');

                    item.setAttribute('role', 'button');
                    item.setAttribute('tabindex', '0');

                    const title = document.createElement('div');
                    title.className = 'sf-notification-item-title';
                    title.textContent =
                        notification.title || 'Notification';

                    const message = document.createElement('div');
                    message.className = 'sf-notification-item-message';
                    message.textContent =
                        notification.message || '';

                    const meta = document.createElement('div');
                    meta.className = 'sf-notification-item-meta';

                    meta.textContent =
                        (notification.source_module || 'StayFlow') +
                        ' · ' +
                        formatNotificationDate(
                            notification.created_at
                        );

                    /* Dismiss button */

                    const dismiss = document.createElement('button');

                    dismiss.type = 'button';
                    dismiss.className = 'sf-notification-dismiss';
                    dismiss.textContent = '×';

                    dismiss.setAttribute(
                        'aria-label',
                        'Dismiss notification'
                    );

                    dismiss.addEventListener(
                        'click',
                        async function (event) {
                            event.stopPropagation();

                            dismiss.disabled = true;

                            try {
                                const { error } = await supabase
                                    .from('notification_recipients')
                                    .update({
                                        is_dismissed: true,
                                        dismissed_at: new Date().toISOString()
                                    })
                                    .eq('id', row.id)
                                    .eq('user_id', user.id);

                                if (error) throw error;

                                await loadNotifications();

                            } catch (error) {
                                console.error(
                                    'StayFlow notification dismiss error:',
                                    error
                                );

                                dismiss.disabled = false;
                            }
                        }
                    );

                    /* Open notification */

                    async function openNotification() {
                        try {
                            if (!row.is_read) {
                                const { error } = await supabase
                                    .from('notification_recipients')
                                    .update({
                                        is_read: true,
                                        read_at: new Date().toISOString()
                                    })
                                    .eq('id', row.id)
                                    .eq('user_id', user.id);

                                if (error) throw error;
                            }

                            const actionUrl = notification.action_url;

                            if (actionUrl) {
                                let destination = actionUrl;

                                if (
                                    destination === '/long-term-rentals'
                                ) {
                                    destination = '/longtermrentals';
                                }

                                if (
                                    destination.startsWith('/') &&
                                    !destination.startsWith('//')
                                ) {
                                    window.location.href = destination;
                                    return;
                                }
                            }

                            await loadNotifications();

                        } catch (error) {
                            console.error(
                                'StayFlow notification read error:',
                                error
                            );
                        }
                    }

                    item.addEventListener(
                        'click',
                        openNotification
                    );

                    item.addEventListener(
                        'keydown',
                        event => {
                            if (
                                event.key === 'Enter' ||
                                event.key === ' '
                            ) {
                                event.preventDefault();
                                openNotification();
                            }
                        }
                    );

                    item.appendChild(title);
                    item.appendChild(message);
                    item.appendChild(meta);
                    item.appendChild(dismiss);

                    list.appendChild(item);
                });

            } catch (error) {
                console.error(
                    'StayFlow notification loading error:',
                    error
                );

                showMessage(
                    'Unable to load notifications. Please try again.',
                    'sf-notification-error'
                );
            }
        }

        await loadNotifications();

        /* Prevent duplicate polling */

        if (!window.StayFlowNotificationInterval) {
            window.StayFlowNotificationInterval =
                window.setInterval(loadNotifications, 60000);
        }
    }

    /* ========================================
       CREATE SIDEBAR
    ======================================== */

    function createSidebar(showEmployees) {
        const visibleNavigation = navigation
            .map(section => ({
                ...section,
                items: section.items.filter(item =>
                    item.name !== 'Employees' || showEmployees
                )
            }))
            .filter(section => section.items.length > 0);

        const sidebar = document.createElement('aside');

        sidebar.className = 'sf-shared-sidebar';
        sidebar.id = 'sf-sidebar';

        sidebar.innerHTML = `
            <div class="sf-shared-brand">
                <div class="sf-shared-brand-name">HOSTAVATION</div>
                <div class="sf-shared-brand-subtitle">
                    PROPERTY MANAGEMENT SYSTEM
                </div>
            </div>

            <div class="sf-notification-center" id="sf-notification-center">
                <button
                    type="button"
                    class="sf-notification-trigger"
                    id="sf-notification-trigger"
                    aria-expanded="false"
                    aria-controls="sf-notification-panel"
                >
                    <span class="sf-notification-bell">♧</span>
                    <span>Notifications</span>
                    <span
                        class="sf-notification-count"
                        id="sf-notification-count"
                        data-count="0"
                    ></span>
                </button>

                <div
                    class="sf-notification-panel"
                    id="sf-notification-panel"
                    aria-label="Notifications"
                >
                    <div class="sf-notification-panel-header">
                        <span class="sf-notification-panel-title">
                            Notifications
                        </span>
                    </div>

                    <div
                        class="sf-notification-list"
                        id="sf-notification-list"
                    >
                        <div class="sf-notification-loading">
                            Loading notifications...
                        </div>
                    </div>
                </div>
            </div>

            ${visibleNavigation.map(section => `
                <div class="sf-shared-nav-label ${
                    section.label !== 'WORKSPACE'
                        ? 'sf-shared-nav-spaced'
                        : ''
                }">
                    ${section.label}
                </div>

                <nav class="sf-shared-nav">
                    ${section.items.map(item => {
                        const active =
                            item.url !== '#' &&
                            currentPath === item.url;

                        return `
                            <a
                                href="${item.url}"
                                class="sf-shared-nav-link
                                    ${active ? 'active' : ''}
                                    ${item.soon ? 'disabled' : ''}"
                                ${item.soon ? 'aria-disabled="true"' : ''}
                                ${active ? 'aria-current="page"' : ''}
                            >
                                <span class="sf-shared-nav-icon">
                                    ${item.icon}
                                </span>

                                <span>${item.name}</span>

                                ${
                                    item.soon
                                        ? '<small class="sf-shared-soon">SOON</small>'
                                        : ''
                                }
                            </a>
                        `;
                    }).join('')}
                </nav>
            `).join('')}

            <div
                class="sf-shared-logout-area"
                style="padding:14px 16px 10px; margin-top:auto;"
            >
                <button
                    type="button"
                    class="sf-shared-logout-button"
                    id="sf-shared-logout-button"
                    style="
                        width:100%;
                        display:flex;
                        align-items:center;
                        justify-content:center;
                        gap:9px;
                        padding:11px 14px;
                        border:1px solid #D8D8CC;
                        border-radius:8px;
                        background:#F7F4EC;
                        color:#59663A;
                        font-size:13px;
                        font-weight:600;
                        cursor:pointer;
                        transition:all 0.2s ease;
                    "
                >
                    ↪  Logout
                </button>

                <div
                    id="sf-shared-logout-message"
                    role="status"
                    aria-live="polite"
                    style="
                        color:#B54747;
                        font-size:11px;
                        line-height:1.5;
                        margin-top:7px;
                        text-align:center;
                    "
                ></div>
            </div>

            <div class="sf-shared-sidebar-bottom">
                <strong>HOSTAVATION CRM</strong>
                <span>Property Management</span>
                <span>Version 1.0</span>
            </div>
        `;

        return sidebar;
    }

    /* ========================================
       INITIALIZE ONE PAGE LAYOUT
    ======================================== */


/* ========================================
   INITIALIZE ONE PAGE LAYOUT
   Sidebar appears immediately
======================================== */

async function initializeLayout(layout) {
    if (!layout || layout.dataset.sidebarInitialized === '1') {
        return;
    }

    /* Never use the uCoz Main Template as the layout */
    if (layout.id === 'layout') return;

    layout.dataset.sidebarInitialized = '1';

    try {
        /* Remove previous sidebar instances */
        layout.querySelectorAll(
            '.sf-shared-sidebar, .sf-sidebar'
        ).forEach(element => element.remove());

        /* Remove previous shared mobile elements */
        layout.querySelectorAll(
            '.sf-mobile-header, .sf-shared-mobile-header, #sf-shared-mobile-overlay'
        ).forEach(element => element.remove());

        /* ========================================
           CREATE SIDEBAR IMMEDIATELY
        ======================================== */

        const sidebar = createSidebar(false);

        layout.insertBefore(sidebar, layout.firstChild);

        // Add only the other workspaces explicitly granted to this account.
        Promise.resolve(window.StayFlowReady).then(function () {
            const roleProfile = window.StayFlowAuthProfile || {};
            const destinations = [];
            if (roleProfile.has_saas_access === true || roleProfile.is_individual_saas === true) {
                if (roleProfile.active_workspace === 'guest') {
                    destinations.push({ href: '/dashboard', label: 'Switch to Host', icon: '⇄' });
                } else {
                    destinations.push({ href: '/guest-dashboard', label: 'Switch to Traveling', icon: '⇄' });
                }
            } else {
                if (roleProfile.is_guest === true) destinations.push({ href: '/guest-dashboard', label: 'Switch to Guest Mode', icon: '⇄' });
                if (roleProfile.is_host === true) destinations.push({ href: '/host-dashboard', label: 'Switch to Host Mode', icon: '⇄' });
            }
            if (!destinations.length || sidebar.querySelector('[data-role-switch-nav]')) return;

            const logoutArea = sidebar.querySelector('.sf-shared-logout-area');
            if (!logoutArea) return;

            const label = document.createElement('div');
            label.className = 'sf-shared-nav-label';
            label.textContent = 'OTHER WORKSPACES';
            label.setAttribute('data-role-switch-nav', 'label');

            const nav = document.createElement('nav');
            nav.className = 'sf-shared-nav';
            nav.setAttribute('aria-label', 'Other Hostavation workspaces');
            destinations.forEach(function (destination) {
                const link = document.createElement('a');
                link.href = destination.href;
                link.className = 'sf-shared-nav-link';
                link.innerHTML = '<span class="sf-shared-nav-icon">' + destination.icon + '</span><span>' + destination.label + '</span>';
                nav.appendChild(link);
            });

            sidebar.insertBefore(label, logoutArea);
            sidebar.insertBefore(nav, logoutArea);
        }).catch(function (error) {
            console.error('Hostavation role switch navigation could not be initialized:', error);
        });

        /* ========================================
           LOAD EMPLOYEE PERMISSION IN BACKGROUND
        ======================================== */

        canViewEmployees().then(showEmployees => {
            if (!showEmployees) return;

            const settingsLabel = Array.from(
                sidebar.querySelectorAll('.sf-shared-nav-label')
            ).find(label =>
                label.textContent.trim() === 'SETTINGS'
            );

            if (!settingsLabel) return;

            const settingsNav = settingsLabel.nextElementSibling;

            if (
                !settingsNav ||
                !settingsNav.classList.contains('sf-shared-nav') ||
                settingsNav.querySelector('a[href="/employees"]')
            ) {
                return;
            }

            const employeeLink = document.createElement('a');

            employeeLink.href = '/employees';
            employeeLink.className = 'sf-shared-nav-link';

            employeeLink.innerHTML = `
                <span class="sf-shared-nav-icon">♙</span>
                <span>Employees</span>
            `;

            if (currentPath === '/employees') {
                employeeLink.classList.add('active');
                employeeLink.setAttribute('aria-current', 'page');
            }

            settingsNav.insertBefore(
                employeeLink,
                settingsNav.firstChild
            );

        }).catch(error => {
            console.error(
                'StayFlow Employees permission error:',
                error
            );
        });

        /* ========================================
           LOAD USER NAME IN BACKGROUND
        ======================================== */

        initializeWorkspaceUserName(layout);
        initializeLanguageSwitch(layout, sidebar);

        /* ========================================
           INTERNAL CHAT WIDGET — SHARED SaaS PAGES
        ======================================== */
        if (!document.querySelector('link[data-sf-chat-css]')) {
            const chatCss = document.createElement('link');
            chatCss.rel = 'stylesheet';
            chatCss.href = 'https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-chat.css?v=4';
            chatCss.setAttribute('data-sf-chat-css', '1');
            document.head.appendChild(chatCss);
        }

        if (!window.StayFlowChatScriptLoading && !window.StayFlowChatLoaded) {
            window.StayFlowChatScriptLoading = true;
            const chatScript = document.createElement('script');
            chatScript.src = 'https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-chat.js?v=2';
            chatScript.onload = function () { window.StayFlowChatScriptLoading = false; };
            chatScript.onerror = function () {
                window.StayFlowChatScriptLoading = false;
                console.error('Hostavation Chat widget could not be loaded.');
            };
            document.body.appendChild(chatScript);
        }

        /* ========================================
           CREATE MOBILE HEADER
        ======================================== */

        const mobileHeader = document.createElement('div');

        mobileHeader.className = 'sf-shared-mobile-header';

        mobileHeader.innerHTML = `
            <div class="sf-shared-mobile-brand">HOSTAVATION</div>

            <button
                type="button"
                class="sf-shared-mobile-button"
                id="sf-shared-mobile-button"
                aria-label="Open navigation"
                aria-expanded="false"
            >☰</button>
        `;

        layout.insertBefore(mobileHeader, sidebar);

        /* ========================================
           CREATE MOBILE OVERLAY
        ======================================== */

        const overlay = document.createElement('div');

        overlay.className = 'sf-shared-mobile-overlay';
        overlay.id = 'sf-shared-mobile-overlay';

        layout.appendChild(overlay);

        /* ========================================
           MOBILE BOTTOM NAVIGATION + MORE MENU
        ======================================== */

        const mobileNav = document.createElement('nav');
        mobileNav.className = 'sf-mobile-bottom-nav';
        mobileNav.setAttribute('aria-label', 'Main mobile navigation');

        /* Keep the approved mobile destinations and order. Reuse the real
           sidebar anchors so permissions, URLs and labels remain authoritative. */
        const sidebarNavigationLinks = Array.from(
            sidebar.querySelectorAll('.sf-shared-nav-link')
        );
        const primaryRoutes = ['/dashboard', '/calendar', '/reservations', '/properties'];
        const bottomNavigationLinks = primaryRoutes.map(route =>
            sidebarNavigationLinks.find(link => {
                const href = link.getAttribute('href') || '';
                try { return new URL(href, window.location.origin).pathname.replace(/\/+$/, '') === route; }
                catch (error) { return false; }
            })
        ).filter(Boolean);

        mobileNav.innerHTML = bottomNavigationLinks.map(link => {
            const icon = link.querySelector('.sf-shared-nav-icon');
            const textNode = Array.from(link.querySelectorAll('span'))
                .find(node => !node.classList.contains('sf-shared-nav-icon'));
            const href = link.getAttribute('href') || '#';
            const mobileRoute = (() => { try { return new URL(href, window.location.origin).pathname; } catch (error) { return href; } })();
            const disabled = link.classList.contains('disabled');
            const active = link.classList.contains('active');
            const label = mobileRoute === '/properties' ? 'Properties' : (textNode ? textNode.textContent.trim() : link.textContent.trim());

            return `
                <a class="sf-mobile-nav-item ${active ? 'active' : ''} ${disabled ? 'disabled' : ''}"
                   href="${href}"
                   ${active ? 'aria-current="page"' : ''}
                   ${disabled ? 'aria-disabled="true"' : ''}>
                    <span class="sf-mobile-nav-icon" aria-hidden="true">${icon ? icon.textContent.trim() : '•'}</span>
                    <span>${label}</span>
                </a>
            `;
        }).join('') + `
            <button class="sf-mobile-nav-item sf-mobile-more-trigger" type="button"
                aria-expanded="false" aria-controls="sf-mobile-more-menu">
                <span class="sf-mobile-nav-icon" aria-hidden="true">•••</span>
                <span>More</span>
            </button>
        `;

        mobileNav.querySelectorAll('a.disabled').forEach(link => {
            link.addEventListener('click', event => event.preventDefault());
        });

        const moreMenu = document.createElement('div');
        moreMenu.className = 'sf-mobile-more-menu';
        moreMenu.id = 'sf-mobile-more-menu';
        moreMenu.setAttribute('aria-label', 'More workspace pages');
        moreMenu.hidden = true;

        function renderMobileMoreMenu() {
            const sections = Array.from(sidebar.querySelectorAll('.sf-shared-nav-label'));
            moreMenu.innerHTML = sections.map(label => {
                const nav = label.nextElementSibling;
                if (!nav || !nav.classList.contains('sf-shared-nav')) return '';
                const links = Array.from(nav.querySelectorAll('.sf-shared-nav-link'))
                    .filter(link => !bottomNavigationLinks.includes(link));
                if (!links.length) return '';
                return `
                    <section class="sf-mobile-more-section">
                        <div class="sf-mobile-more-heading">${label.textContent.trim()}</div>
                        <div class="sf-mobile-more-links">
                            ${links.map(link => {
                                const icon = link.querySelector('.sf-shared-nav-icon');
                                const textNode = Array.from(link.querySelectorAll('span'))
                                    .find(node => !node.classList.contains('sf-shared-nav-icon'));
                                const soon = link.classList.contains('disabled');
                                return `
                                    <a href="${link.getAttribute('href') || '#'}"
                                       class="sf-mobile-more-link ${soon ? 'disabled' : ''}"
                                       ${soon ? 'aria-disabled="true"' : ''}>
                                        <span class="sf-mobile-more-link-icon">${icon ? icon.textContent.trim() : '•'}</span>
                                        <span>${textNode ? textNode.textContent.trim() : link.textContent.trim()}</span>
                                        ${soon ? '<small>SOON</small>' : ''}
                                    </a>
                                `;
                            }).join('')}
                        </div>
                    </section>
                `;
            }).join('');

            const logout = document.createElement('button');
            logout.type = 'button';
            logout.className = 'sf-mobile-more-link sf-mobile-logout-link';
            logout.setAttribute('aria-label', 'Sign out of Hostavation');
            logout.innerHTML = '<span class="sf-mobile-more-link-icon" aria-hidden="true">↪</span><span>Sign Out</span>';
            logout.addEventListener('click', function () {
                closeMoreMenu();
                handleLogout(
                    sidebar.querySelector('#sf-shared-logout-button'),
                    sidebar.querySelector('#sf-shared-logout-message')
                );
            });
            const logoutFooter = document.createElement('div');
            logoutFooter.className = 'sf-mobile-more-footer';
            logoutFooter.appendChild(logout);
            moreMenu.appendChild(logoutFooter);

            moreMenu.querySelectorAll('a.disabled').forEach(link => {
                link.addEventListener('click', event => event.preventDefault());
            });
        }

        function closeMoreMenu() {
            moreMenu.hidden = true;
            mobileNav.querySelector('.sf-mobile-more-trigger').setAttribute('aria-expanded', 'false');
            mobileNav.querySelector('.sf-mobile-more-trigger').classList.remove('active');
        }

        const moreTrigger = mobileNav.querySelector('.sf-mobile-more-trigger');
        moreTrigger.addEventListener('click', function () {
            const open = moreMenu.hidden;
            if (open) {
                renderMobileMoreMenu();

                // Defensive finalization: ensure Sign Out is present after
                // every menu render, even if another renderer changes markup.
                if (!moreMenu.querySelector('.sf-mobile-logout-link')) {
                    const logout = document.createElement('button');
                    logout.type = 'button';
                    logout.className = 'sf-mobile-more-link sf-mobile-logout-link';
                    logout.setAttribute('aria-label', 'Sign out of Hostavation');
                    logout.innerHTML = '<span class="sf-mobile-more-link-icon" aria-hidden="true">↪</span><span>Sign Out</span>';
                    logout.addEventListener('click', function () {
                        closeMoreMenu();
                        handleLogout(
                            sidebar.querySelector('#sf-shared-logout-button'),
                            sidebar.querySelector('#sf-shared-logout-message')
                        );
                    });
                    const footer = document.createElement('div');
                    footer.className = 'sf-mobile-more-footer';
                    footer.appendChild(logout);
                    moreMenu.appendChild(footer);
                }
            }
            moreMenu.hidden = !open;
            moreTrigger.setAttribute('aria-expanded', String(open));
            moreTrigger.classList.toggle('active', open);
        });

        mobileNav.querySelectorAll('a.sf-mobile-nav-item[href]').forEach(link => {
            const route = new URL(link.getAttribute('href'), window.location.origin).pathname.replace(/\/+$/, '') || '/dashboard';
            if (currentPath === route) {
                link.classList.add('active');
                link.setAttribute('aria-current', 'page');
            }
        });

        /* Keep fixed mobile controls outside page wrappers. Some uCoz
           content wrappers create clipping/stacking contexts on iOS Safari. */
        document.querySelectorAll('.sf-mobile-bottom-nav, .sf-mobile-more-menu').forEach(element => element.remove());
        document.body.appendChild(moreMenu);
        document.body.appendChild(mobileNav);

        document.addEventListener('click', function (event) {
            if (!moreMenu.hidden && !moreMenu.contains(event.target) &&
                !mobileNav.contains(event.target)) closeMoreMenu();
        });

        /* ========================================
           MOBILE CONTROLS
        ======================================== */

        const mobileButton = mobileHeader.querySelector(
            '#sf-shared-mobile-button'
        );

        function closeSidebar() {
            sidebar.classList.remove('sf-sidebar-open');

            overlay.classList.remove('sf-overlay-open');

            mobileButton.setAttribute('aria-expanded', 'false');

            mobileButton.textContent = '☰';
        }

        function toggleSidebar() {
            const isOpen = sidebar.classList.toggle(
                'sf-sidebar-open'
            );

            overlay.classList.toggle(
                'sf-overlay-open',
                isOpen
            );

            mobileButton.setAttribute(
                'aria-expanded',
                String(isOpen)
            );

            mobileButton.textContent = isOpen ? '×' : '☰';
        }

        mobileButton.addEventListener(
            'click',
            toggleSidebar
        );

        overlay.addEventListener(
            'click',
            closeSidebar
        );

        /* ========================================
           DISABLE COMING SOON LINKS
        ======================================== */

        sidebar.querySelectorAll(
            '.sf-shared-nav-link.disabled'
        ).forEach(link => {
            link.addEventListener('click', event => {
                event.preventDefault();
            });
        });

        /* ========================================
           NOTIFICATION CENTER
        ======================================== */

        const notificationTrigger = sidebar.querySelector(
            '#sf-notification-trigger'
        );

        const notificationPanel = sidebar.querySelector(
            '#sf-notification-panel'
        );

        notificationTrigger.addEventListener(
            'click',
            function () {
                const isOpen = notificationPanel.classList.toggle(
                    'sf-notification-open'
                );

                notificationTrigger.setAttribute(
                    'aria-expanded',
                    String(isOpen)
                );
            }
        );

        document.addEventListener('click', function (event) {
            if (
                !event.target.closest('#sf-notification-center')
            ) {
                notificationPanel.classList.remove(
                    'sf-notification-open'
                );

                notificationTrigger.setAttribute(
                    'aria-expanded',
                    'false'
                );
            }
        });

        /* ========================================
           LOGOUT
        ======================================== */

        const logoutButton = sidebar.querySelector(
            '#sf-shared-logout-button'
        );

        const logoutMessage = sidebar.querySelector(
            '#sf-shared-logout-message'
        );

        logoutButton.addEventListener('click', function () {
            handleLogout(
                logoutButton,
                logoutMessage
            );
        });

        /* ========================================
           ESCAPE KEY
        ======================================== */

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                closeSidebar();
                closeMoreMenu();

                notificationPanel.classList.remove(
                    'sf-notification-open'
                );

                notificationTrigger.setAttribute(
                    'aria-expanded',
                    'false'
                );
            }
        });

        /* ========================================
           LOAD NOTIFICATIONS IN BACKGROUND
        ======================================== */

        initializeNotifications(sidebar);

    } catch (error) {
        console.error(
            'StayFlow sidebar initialization error:',
            error
        );

        delete layout.dataset.sidebarInitialized;
    }
}
    /* ========================================
       INITIALIZE ALL STANDARDIZED PAGE LAYOUTS
    ======================================== */

    async function initializeSidebar() {
        const layouts = Array.from(
            document.querySelectorAll('.sf-shared-layout')
        ).filter(layout => layout.id !== 'layout');

        if (layouts.length === 0) {
            console.warn(
                'StayFlow Sidebar: No .sf-shared-layout found on this page.'
            );

            return;
        }

        for (const layout of layouts) {
            await initializeLayout(layout);
        }
    }


    function initializeLanguageSwitch(layout, sidebar) {
        const i18n = window.StayFlowI18n;
        if (!i18n) return;

        /* Keep the switch in the page's upper-left header area on every page.
           Standard topbars are preferred; legacy logo bars are supported too. */
        const host =
            layout.querySelector('.sf-dashboard-topbar') ||
            layout.querySelector('.sf-logo-bar') ||
            layout.querySelector('.sf-ltr-logo-bar');

        if (!host || host.querySelector('.sf-language-switch')) return;

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'sf-language-switch sf-language-switch-fixed';
        button.setAttribute('aria-label', 'Switch language');
        button.innerHTML = '<span data-language-en>EN</span><span class="sf-language-divider">|</span><span data-language-ar>عربي</span>';

        function refresh() {
            const language = i18n.getLanguage();
            button.querySelector('[data-language-en]').classList.toggle('is-current', language === 'en');
            button.querySelector('[data-language-ar]').classList.toggle('is-current', language === 'ar');
            button.setAttribute('aria-label', language === 'en' ? 'Switch to Arabic' : 'التبديل إلى الإنجليزية');
        }

        button.addEventListener('click', function () {
            i18n.setLanguage(i18n.getLanguage() === 'en' ? 'ar' : 'en');
            refresh();
        });

        host.appendChild(button);
        refresh();

        const labels = {
            'WORKSPACE':'nav.workspace','FINANCIALS':'nav.financials','OPERATIONS':'nav.operations',
            'SETTINGS':'nav.settings','Dashboard':'nav.dashboard','Internal Chat':'nav.internalChat','Properties & Units':'nav.properties',
            'Calendar':'nav.calendar','Reservations':'nav.reservations','Guests':'nav.guests',
            'Long-Term Rentals':'nav.longTermRentals','Leads & Follow-up':'nav.leads',
            'Financial Management':'nav.financialManagement','Housekeeping':'nav.housekeeping',
            'Maintenance':'nav.maintenance','Tasks':'nav.tasks','Reports':'nav.reports',
            'Employees':'nav.employees','Plugins':'nav.plugins'
        };

        function translateSidebar() {
            sidebar.querySelectorAll('.sf-shared-nav-label').forEach(function (node) {
                if (!node.dataset.i18nKey) node.dataset.i18nKey = labels[node.textContent.trim()] || '';
                if (node.dataset.i18nKey) node.textContent = i18n.t(node.dataset.i18nKey);
            });
            sidebar.querySelectorAll('.sf-shared-nav-link').forEach(function (node) {
                const textNode = node.querySelector('span:not(.sf-shared-nav-icon):not(.sf-shared-soon)');
                if (!textNode) return;
                if (!textNode.dataset.i18nKey) textNode.dataset.i18nKey = labels[textNode.textContent.trim()] || '';
                if (textNode.dataset.i18nKey) textNode.textContent = i18n.t(textNode.dataset.i18nKey);
            });
        }

        translateSidebar();
        window.addEventListener('stayflow:languagechange', translateSidebar);
    }

    function loadInternationalization() {
        if (window.StayFlowI18n) return Promise.resolve();
        if (!document.querySelector('link[data-stayflow-i18n-css]')) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = 'https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-i18n.css?v=1';
            link.setAttribute('data-stayflow-i18n-css', '1');
            document.head.appendChild(link);
        }
        return new Promise(function (resolve, reject) {
            const script = document.createElement('script');
            script.src = 'https://raw.githack.com/greathazem1997-ops/stayflow-assets/main/stayflow-i18n.js?v=5';
            script.onload = resolve;
            script.onerror = function () { reject(new Error('Unable to load StayFlow language engine.')); };
            document.head.appendChild(script);
        });
    }

    /* ========================================
       START
    ======================================== */

    function startStayFlowSidebar() {
        loadInternationalization()
            .catch(error => console.error('StayFlow language engine error:', error))
            .then(function () {
                return initializeSidebar();
            })
            .catch(function (error) {
                console.error('Hostavation shared navigation initialization failed:', error);
            })
            .finally(function () {
                /* Start the independent fallback only after the primary
                   sidebar/navigation initializer has finished. This avoids
                   the fallback being created and then removed mid-build. */
                if (!hasValidHostavationMobileNavigation()) {
                    scheduleHostavationMobileNavigationFallback();
                }
            });
    }


/* HOSTAVATION MOBILE NAV FALLBACK — independent of sidebar initialization */
function ensureHostavationMobileNavigation() {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (!allowedSaaSRoutes.has(path) || !document.body) return;

    const existingNav = document.querySelector('.sf-mobile-bottom-nav');
    if (existingNav) {
        const labels = Array.from(existingNav.querySelectorAll('.sf-mobile-nav-item > span:last-child'))
            .map(node => node.textContent.trim());
        const approved = ['Home', 'Calendar', 'Bookings', 'Properties', 'More'];
        if (labels.length === 5 && labels.every((label, index) => label === approved[index])) return;
        existingNav.remove();
        document.querySelectorAll('.sf-mobile-more-menu').forEach(node => node.remove());
    }

    const primary = [
        { name: 'Home', url: '/dashboard', icon: '⌂' },
        { name: 'Calendar', url: '/calendar', icon: '▦' },
        { name: 'Bookings', url: '/reservations', icon: '▣' },
        { name: 'Properties', url: '/properties', icon: '▦' }
    ];
    const moreItems = [
        { name: 'Internal Chat', url: '/chat', icon: '✉' },
        { name: 'Guests', url: '/guests', icon: '♙' },
        { name: 'Long-Term Rentals', url: '/longtermrentals', icon: '⌂' },
        { name: 'Financial Management', url: '/financial', icon: '$' },
        { name: 'Housekeeping', url: '/housekeeping', icon: '⌂' },
        { name: 'Maintenance', url: '/maintenance', icon: '⚙' },
        { name: 'Tasks', url: '/tasks', icon: '☑' },
        { name: 'Employees', url: '/employees', icon: '♙' },
        { name: 'Plugins', url: '/plugins', icon: '⌘' }
    ];

    const nav = document.createElement('nav');
    nav.className = 'sf-mobile-bottom-nav';
    nav.setAttribute('aria-label', 'Main mobile navigation');
    nav.innerHTML = primary.map(item => {
        const active = path === item.url;
        return '<a class="sf-mobile-nav-item' + (active ? ' active' : '') + '" href="' + item.url + '"' +
            (active ? ' aria-current="page"' : '') + '><span class="sf-mobile-nav-icon" aria-hidden="true">' +
            item.icon + '</span><span>' + item.name + '</span></a>';
    }).join('') + '<button class="sf-mobile-nav-item sf-mobile-more-trigger" type="button" aria-expanded="false">' +
        '<span class="sf-mobile-nav-icon" aria-hidden="true">•••</span><span>More</span></button>';

    const menu = document.createElement('div');
    menu.className = 'sf-mobile-more-menu';
    menu.hidden = true;
    menu.setAttribute('aria-label', 'More workspace pages');
    const sidebar = document.querySelector('.sf-shared-sidebar');
    if (sidebar) {
        const primaryHrefs = primary.map(item => item.url);
        menu.innerHTML = Array.from(sidebar.querySelectorAll('.sf-shared-nav-label')).map(label => {
            const group = label.nextElementSibling;
            if (!group || !group.classList.contains('sf-shared-nav')) return '';
            const links = Array.from(group.querySelectorAll('.sf-shared-nav-link')).filter(link => {
                const href = link.getAttribute('href') || '';
                try { return !primaryHrefs.includes(new URL(href, window.location.origin).pathname.replace(/\/+$/, '')); }
                catch (error) { return true; }
            });
            if (!links.length) return '';
            return '<section class="sf-mobile-more-section"><div class="sf-mobile-more-heading">' +
                label.textContent.trim() + '</div><div class="sf-mobile-more-links">' +
                links.map(link => '<a class="sf-mobile-more-link' + (link.classList.contains('disabled') ? ' disabled' : '') +
                    '" href="' + (link.getAttribute('href') || '#') + '"><span class="sf-mobile-more-link-icon">' +
                    ((link.querySelector('.sf-shared-nav-icon') || {}).textContent || '•').trim() +
                    '</span><span>' + link.textContent.trim() + '</span></a>').join('') +
                '</div></section>';
        }).join('');
    } else {
        menu.innerHTML = '<section class="sf-mobile-more-section"><div class="sf-mobile-more-heading">WORKSPACE</div><div class="sf-mobile-more-links">' +
            moreItems.map(item => '<a class="sf-mobile-more-link" href="' + item.url + '"><span class="sf-mobile-more-link-icon">' +
                item.icon + '</span><span>' + item.name + '</span></a>').join('') + '</div></section>';
    }

    // The fallback navigation is used when the primary shared-layout
    // initializer cannot build its menu. It must provide the same Sign Out action.
    const fallbackLogout = document.createElement('button');
    fallbackLogout.type = 'button';
    fallbackLogout.className = 'sf-mobile-more-link sf-mobile-logout-link';
    fallbackLogout.setAttribute('aria-label', 'Sign out of Hostavation');
    fallbackLogout.innerHTML = '<span class="sf-mobile-more-link-icon" aria-hidden="true">↪</span><span>Sign Out</span>';
    const fallbackLogoutFooter = document.createElement('div');
    fallbackLogoutFooter.className = 'sf-mobile-more-footer';
    fallbackLogoutFooter.appendChild(fallbackLogout);
    menu.appendChild(fallbackLogoutFooter);
    fallbackLogout.addEventListener('click', function () {
        menu.hidden = true;
        trigger?.setAttribute('aria-expanded', 'false');
        trigger?.classList.remove('active');
        handleLogout(fallbackLogout, null);
    });

    const trigger = nav.querySelector('.sf-mobile-more-trigger');
    trigger.addEventListener('click', function () {
        const open = menu.hidden;
        menu.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
        trigger.classList.toggle('active', open);
    });
    document.addEventListener('click', function (event) {
        if (!menu.hidden && !menu.contains(event.target) && !nav.contains(event.target)) {
            menu.hidden = true;
            trigger.setAttribute('aria-expanded', 'false');
            trigger.classList.remove('active');
        }
    });
    document.body.appendChild(menu);
    document.body.appendChild(nav);
}
function hasValidHostavationMobileNavigation() {
    const nav = document.querySelector('.sf-mobile-bottom-nav');
    if (!nav) return false;
    const labels = Array.from(nav.querySelectorAll('.sf-mobile-nav-item > span:last-child'))
        .map(node => node.textContent.trim());
    const approved = ['Home', 'Calendar', 'Bookings', 'Properties', 'More'];
    return labels.length === approved.length &&
        labels.every((label, index) => label === approved[index]);
}

function scheduleHostavationMobileNavigationFallback() {
    let attempts = 0;
    const timer = window.setInterval(function () {
        attempts += 1;
        ensureHostavationMobileNavigation();
        if (hasValidHostavationMobileNavigation() || attempts >= 20) {
            window.clearInterval(timer);
        }
    }, 250);
}

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startStayFlowSidebar, { once: true });
    } else {
        startStayFlowSidebar();
    }

})();
