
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
                { name: 'Housekeeping', url: '#', icon: '⌂', soon: true },
                { name: 'Maintenance', url: '#', icon: '⚙', soon: true },
                { name: 'Tasks', url: '#', icon: '☑', soon: true },
                { name: 'Reports', url: '#', icon: '▤', soon: true }
            ]
        },
        {
            label: 'SETTINGS',
            items: [
                { name: 'Plugins', url: '/plugins', icon: '🔌' }
            ]
        }
    ];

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
            // Wait for the shared authentication setup if available.
            if (window.StayFlowReady &&
                typeof window.StayFlowReady.then === 'function') {
                await window.StayFlowReady;
            }

            const supabase = window.StayFlowSupabase;

            if (!supabase || !supabase.auth ||
                typeof supabase.auth.signOut !== 'function') {
                throw new Error(
                    'Authentication service is not ready. Please refresh the page.'
                );
            }

            // Sign out this device's session.
            const { error } = await supabase.auth.signOut({
                scope: 'local'
            });

            if (error) throw error;

            // Redirect only after successful sign out.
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
       CREATE SIDEBAR
    ======================================== */

    function createSidebar() {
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

            ${navigation.map(section => `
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

    function initializeSidebar() {
       const layout = document.querySelector(
    '#sf-dashboard .sf-dashboard-layout, ' +
    '#sf-properties .sf-layout, ' +
    '#sf-guests .sf-layout, ' +
    '#sf-reservations .sf-layout, ' +
    '#sf-reservations .sf-dashboard-layout, ' +
    '#layout.sitePage11-layout'
);

if (!layout) return;
// Apply shared flex layout to Long-Term Rentals.
if (
    layout.id === 'layout' &&
    layout.classList.contains('sitePage11-layout')
) {
    layout.classList.add('sf-shared-layout');
}
        // Replace the existing sidebar without changing the page layout.
        const existingSharedSidebar = layout.querySelector(
            '.sf-shared-sidebar'
        );

        const oldSidebar = layout.querySelector('.sf-sidebar');
        const sidebar = createSidebar();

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

        // Notification center
        const notificationTrigger = sidebar.querySelector(
            '#sf-notification-trigger'
        );

        const notificationPanel = sidebar.querySelector(
            '#sf-notification-panel'
        );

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
