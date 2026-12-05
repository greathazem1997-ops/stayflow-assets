
/* ========================================
   STAYFLOW - SHARED SIDEBAR
   Shared navigation controller
   Reliable Supabase Logout
======================================== */

(function () {
    'use strict';

    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/dashboard';

    const navigation = [
        {
            label: 'WORKSPACE',
            items: [
                { name: 'Dashboard', url: '/dashboard', icon: '⌂' },
                { name: 'Properties & Units', url: '/properties', icon: '▦' },
                { name: 'Reservations', url: '/reservations', icon: '▣' },
                { name: 'Guests', url: '/guests', icon: '♙' },
                { name: 'Long-Term Rentals', url: '/longtermrentals', icon: '⌂' },
                { name: 'Leads & Follow-up', url: '#', icon: '◎', soon: true }
            ]
        },
        {
            label: 'OPERATIONS',
            items: [
                { name: 'Housekeeping', url: '/housekeeping', icon: '⌂' },                
                { name: 'Maintenance', url: '#', icon: '⚙', soon: true },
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
       EMPLOYEES SIDEBAR PERMISSION
       Owner / Admin / Super Admin only
    ======================================== */

    async function canViewEmployees() {
    try {
        if (
            window.StayFlowReady &&
            typeof window.StayFlowReady.then === 'function'
        ) {
            await window.StayFlowReady;
        }

        const supabase = window.StayFlowSupabase;

        if (!supabase) return false;

        const { data: userResult, error: userError } =
            await supabase.auth.getUser();

        if (userError) throw userError;

        const user = userResult.user;

        if (!user) return false;

        const { data: profile, error: profileError } =
            await supabase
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
       LOGOUT
    ======================================== */

    async function handleLogout(button, messageElement) {
        if (button.disabled) return;

        button.disabled = true;
        button.textContent = 'Signing out...';
        button.setAttribute('aria-busy', 'true');
        messageElement.textContent = '';

        try {
            if (
                window.StayFlowReady &&
                typeof window.StayFlowReady.then === 'function'
            ) {
                await window.StayFlowReady;
            }

            const supabase = window.StayFlowSupabase;

            if (
                !supabase ||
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

            messageElement.textContent =
                error.message || 'Logout failed. Please try again.';

            button.disabled = false;
            button.textContent = '↪  Logout';
            button.removeAttribute('aria-busy');
        }
    }

    /* ========================================
       NOTIFICATION CENTER
    ======================================== */

    async function initializeNotifications(sidebar) {
        const trigger = sidebar.querySelector('#sf-notification-trigger');
        const countElement = sidebar.querySelector('#sf-notification-count');
        const list = sidebar.querySelector('#sf-notification-list');

        if (!trigger || !countElement || !list) return;

        try {
            if (window.StayFlowReady) {
                await window.StayFlowReady;
            }

            const supabase = window.StayFlowSupabase;

            if (!supabase) {
                throw new Error('Supabase is not ready.');
            }

            const { data: userResult, error: userError } =
                await supabase.auth.getUser();

            if (userError) throw userError;

            const user = userResult.user;

            if (!user) {
                throw new Error('User session not found.');
            }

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
                const unread = rows.filter(row => !row.is_read).length;

                countElement.textContent = unread > 99 ? '99+' : (
                    unread > 0 ? String(unread) : ''
                );

                countElement.dataset.count = String(unread);
            }

            function showMessage(message, className) {
                list.replaceChildren();

                const element = document.createElement('div');
                element.className = className;
                element.textContent = message;

                list.appendChild(element);
            }

            async function loadNotifications() {
                const { data: recipients, error: recipientsError } =
                    await supabase
                        .from('notification_recipients')
                        .select('id, notification_id, is_read, created_at')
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

                const { data: notifications, error: notificationsError } =
                    await supabase
                        .from('notifications')
                        .select(
                            'id, title, message, severity, source_module, action_url, created_at'
                        )
                        .in('id', notificationIds);

                if (notificationsError) throw notificationsError;

                const notificationMap = new Map(
                    (notifications || []).map(item => [item.id, item])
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
                    title.textContent = notification.title || 'Notification';

                    const message = document.createElement('div');
                    message.className = 'sf-notification-item-message';
                    message.textContent = notification.message || '';

                    const meta = document.createElement('div');
                    meta.className = 'sf-notification-item-meta';
                    meta.textContent =
                        (notification.source_module || 'StayFlow') +
                        ' · ' +
                        formatNotificationDate(notification.created_at);

                    const dismiss = document.createElement('button');
                    dismiss.type = 'button';
                    dismiss.className = 'sf-notification-dismiss';
                    dismiss.textContent = '×';
                    dismiss.setAttribute('aria-label', 'Dismiss notification');

                    dismiss.addEventListener('click', async event => {
                        event.stopPropagation();
                        dismiss.disabled = true;

                        const { error } = await supabase
                            .from('notification_recipients')
                            .update({
                                is_dismissed: true,
                                dismissed_at: new Date().toISOString()
                            })
                            .eq('id', row.id)
                            .eq('user_id', user.id);

                        if (error) {
                            console.error(
                                'StayFlow notification dismiss error:',
                                error
                            );
                            dismiss.disabled = false;
                            return;
                        }

                        await loadNotifications();
                    });

                    async function openNotification() {
                        if (!row.is_read) {
                            const { error } = await supabase
                                .from('notification_recipients')
                                .update({
                                    is_read: true,
                                    read_at: new Date().toISOString()
                                })
                                .eq('id', row.id)
                                .eq('user_id', user.id);

                            if (error) {
                                console.error(
                                    'StayFlow notification read error:',
                                    error
                                );
                                return;
                            }
                        }

                        const actionUrl = notification.action_url;

                        if (actionUrl) {
                            let destination = actionUrl;

                            if (destination === '/long-term-rentals') {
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
                    }

                    item.addEventListener('click', openNotification);

                    item.addEventListener('keydown', event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openNotification();
                        }
                    });

                    item.appendChild(title);
                    item.appendChild(message);
                    item.appendChild(meta);
                    item.appendChild(dismiss);

                    list.appendChild(item);
                });
            }

            await loadNotifications();

            window.setInterval(loadNotifications, 60000);

        } catch (error) {
            console.error('StayFlow notification error:', error);

            showMessage(
                'Unable to load notifications. Please refresh the page.',
                'sf-notification-error'
            );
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
                <div class="sf-shared-brand-name">STAYFLOW</div>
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
                        <span class="sf-notification-panel-title">Notifications</span>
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
                <div class="sf-shared-nav-label ${section.label !== 'WORKSPACE' ? 'sf-shared-nav-spaced' : ''}">
                    ${section.label}
                </div>

                <nav class="sf-shared-nav">
                    ${section.items.map(item => {
                        const active = item.url !== '#' && currentPath === item.url;

                        return `
                            <a
                                href="${item.url}"
                                class="sf-shared-nav-link
                                    ${active ? 'active' : ''}
                                    ${item.soon ? 'disabled' : ''}"
                                ${item.soon ? 'aria-disabled="true"' : ''}
                                ${active ? 'aria-current="page"' : ''}
                            >
                                <span class="sf-shared-nav-icon">${item.icon}</span>
                                <span>${item.name}</span>
                                ${item.soon ? '<small class="sf-shared-soon">SOON</small>' : ''}
                            </a>
                        `;
                    }).join('')}
                </nav>
            `).join('')}

            <div class="sf-shared-logout-area"
                 style="padding:14px 16px 10px; margin-top:auto;">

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
                <strong>STAYFLOW CRM</strong>
                <span>Property Management</span>
                <span>Version 1.0</span>
            </div>
        `;

        return sidebar;
    }

    /* ========================================
       INITIALIZE SIDEBAR
    ======================================== */

    async function initializeSidebar() {
    const layout = document.querySelector(
    '#sf-dashboard .sf-dashboard-layout, ' +
    '#sf-properties .sf-layout, ' +
    '#sf-guests .sf-layout, ' +
    '#sf-reservations .sf-layout, ' +
    '#sf-reservations .sf-dashboard-layout, ' +
    '#sf-employees.sf-shared-layout, ' +
    '#sf-tasks.sf-shared-layout, ' +
    '#layout.sitePage11-layout, ' +
    '#layout.sitePage13-layout'
    );

        if (!layout) return;

        const showEmployees = await canViewEmployees();
       
        // Apply shared flex layout to Long-Term Rentals and Housekeeping.
        if (
            layout.id === 'layout' &&
            (
                layout.classList.contains('sitePage11-layout') ||
                layout.classList.contains('sitePage13-layout')
            )
        ) {
            layout.classList.add('sf-shared-layout');
        }


        // Replace the existing sidebar without changing the page layout.
        const existingSharedSidebar = layout.querySelector(
            '.sf-shared-sidebar'
        );

        const oldSidebar = layout.querySelector('.sf-sidebar');
        const sidebar = createSidebar(showEmployees);

        if (existingSharedSidebar) {
            existingSharedSidebar.replaceWith(sidebar);
        } else if (oldSidebar) {
            oldSidebar.replaceWith(sidebar);
        } else {
            layout.insertBefore(sidebar, layout.firstChild);
        }

        // Remove old mobile header.
        const oldMobileHeader = layout.querySelector(
            '.sf-mobile-header, .sf-shared-mobile-header'
        );

        if (oldMobileHeader) oldMobileHeader.remove();

        // Remove old mobile overlay.
        const oldOverlay = layout.querySelector(
            '#sf-shared-mobile-overlay'
        );

        if (oldOverlay) oldOverlay.remove();

        // Create mobile header.
        const mobileHeader = document.createElement('div');
        mobileHeader.className = 'sf-shared-mobile-header';

        mobileHeader.innerHTML = `
            <div class="sf-shared-mobile-brand">STAYFLOW</div>
            <button
                type="button"
                class="sf-shared-mobile-button"
                id="sf-shared-mobile-button"
                aria-label="Open navigation"
                aria-expanded="false"
            >☰</button>
        `;

        layout.insertBefore(mobileHeader, sidebar);

        // Create mobile overlay.
        const overlay = document.createElement('div');
        overlay.className = 'sf-shared-mobile-overlay';
        overlay.id = 'sf-shared-mobile-overlay';

        layout.appendChild(overlay);

        // Mobile navigation controls.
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
            const isOpen = sidebar.classList.toggle('sf-sidebar-open');

            overlay.classList.toggle('sf-overlay-open', isOpen);
            mobileButton.setAttribute('aria-expanded', String(isOpen));
            mobileButton.textContent = isOpen ? '×' : '☰';
        }

        mobileButton.addEventListener('click', toggleSidebar);
        overlay.addEventListener('click', closeSidebar);

        // Disable Coming Soon links.
        sidebar.querySelectorAll('.sf-shared-nav-link.disabled').forEach(link => {
            link.addEventListener('click', event => {
                event.preventDefault();
            });
        });

        // Notification center.
        const notificationTrigger = sidebar.querySelector(
            '#sf-notification-trigger'
        );

        const notificationPanel = sidebar.querySelector(
            '#sf-notification-panel'
        );

        initializeNotifications(sidebar);

        notificationTrigger.addEventListener('click', function () {
            const isOpen = notificationPanel.classList.toggle(
                'sf-notification-open'
            );

            notificationTrigger.setAttribute(
                'aria-expanded',
                String(isOpen)
            );
        });

        // Close notifications when clicking outside.
        document.addEventListener('click', function (event) {
            if (!event.target.closest('#sf-notification-center')) {
                notificationPanel.classList.remove(
                    'sf-notification-open'
                );

                notificationTrigger.setAttribute(
                    'aria-expanded',
                    'false'
                );
            }
        });

        // Logout button.
        const logoutButton = sidebar.querySelector(
            '#sf-shared-logout-button'
        );

        const logoutMessage = sidebar.querySelector(
            '#sf-shared-logout-message'
        );

        logoutButton.addEventListener('click', function () {
            handleLogout(logoutButton, logoutMessage);
        });

        // Escape key closes mobile navigation.
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeSidebar();
        });
    }

    /* ========================================
       START
    ======================================== */

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeSidebar);
    } else {
        initializeSidebar();
    }

})();
