
/* ========================================
   STAYFLOW - SHARED SIDEBAR
   Shared navigation controller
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
                { name: 'Guests', url: '#', icon: '♙', soon: true },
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

            <div class="sf-shared-sidebar-bottom">
                <strong>STAYFLOW CRM</strong>
                <span>Property Management</span>
                <span>Version 1.0</span>
            </div>
        `;

        return sidebar;
    }

    function initializeSidebar() {
        const layout = document.querySelector(
            '#sf-dashboard .sf-dashboard-layout, #sf-properties .sf-layout'
        );

        if (!layout || layout.querySelector('.sf-shared-sidebar')) return;

        const oldSidebar = layout.querySelector('.sf-sidebar');

        const sidebar = createSidebar();

        if (oldSidebar) {
            oldSidebar.replaceWith(sidebar);
        } else {
            layout.insertBefore(sidebar, layout.firstChild);
        }

        // Remove old mobile header if present.
        const oldMobileHeader = layout.querySelector('.sf-mobile-header');
        if (oldMobileHeader) oldMobileHeader.remove();

        // Add shared mobile header.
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

        // Add mobile overlay.
        const overlay = document.createElement('div');
        overlay.className = 'sf-shared-mobile-overlay';
        overlay.id = 'sf-shared-mobile-overlay';

        layout.appendChild(overlay);

        const button = mobileHeader.querySelector(
            '#sf-shared-mobile-button'
        );

        function closeSidebar() {
            sidebar.classList.remove('sf-sidebar-open');
            overlay.classList.remove('sf-overlay-open');
            button.setAttribute('aria-expanded', 'false');
            button.textContent = '☰';
        }

        function toggleSidebar() {
            const isOpen = sidebar.classList.toggle('sf-sidebar-open');

            overlay.classList.toggle('sf-overlay-open', isOpen);
            button.setAttribute('aria-expanded', String(isOpen));
            button.textContent = isOpen ? '×' : '☰';
        }

        button.addEventListener('click', toggleSidebar);
        overlay.addEventListener('click', closeSidebar);

        sidebar.querySelectorAll('.sf-shared-nav-link.disabled').forEach(link => {
            link.addEventListener('click', event => event.preventDefault());
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeSidebar();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeSidebar);
    } else {
        initializeSidebar();
    }
})();
