/* Hostavation Global Toast System */
(function () {
  'use strict';
  if (window.HostavationToast && window.HostavationToast.__ready) return;

  var region;
  var maxVisible = 4;
  var defaults = { duration: 5200 };
  var icons = { success: '✓', error: '×', warning: '!', info: 'i' };
  var titles = { success: 'Success', error: 'Something went wrong', warning: 'Attention', info: 'Information' };

  function ensureRegion() {
    if (region && document.body.contains(region)) return region;
    region = document.getElementById('hostavation-toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'hostavation-toast-region';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-relevant', 'additions');
      region.setAttribute('aria-atomic', 'false');
      document.body.appendChild(region);
    }
    return region;
  }

  function inferType(message, hint) {
    if (hint && /success|error|warning|info/.test(hint)) {
      if (/error|danger/.test(hint)) return 'error';
      if (/success/.test(hint)) return 'success';
      if (/warning|warn/.test(hint)) return 'warning';
      if (/info/.test(hint)) return 'info';
    }
    var text = String(message || '').toLowerCase();
    if (/success|successfully|saved|created|updated|deleted|completed|checked in|copied/.test(text)) return 'success';
    if (/warning|attention|expires|conflict|not required/.test(text)) return 'warning';
    if (/error|failed|failure|unable|could not|cannot|invalid|denied|missing|please try again/.test(text)) return 'error';
    return 'info';
  }

  function dismiss(card) {
    if (!card || card.dataset.closing === '1') return;
    card.dataset.closing = '1';
    card.classList.add('is-leaving');
    window.setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 240);
  }

  function show(message, options) {
    var text = String(message == null ? '' : message).trim();
    if (!text) return null;
    options = options || {};
    var type = inferType(text, options.type || options.className || '');
    var host = ensureRegion();
    var duration = Number(options.duration);
    if (!Number.isFinite(duration)) duration = defaults.duration;
    if (duration <= 0) duration = 0;

    while (host.children.length >= maxVisible) dismiss(host.firstElementChild);

    var card = document.createElement('section');
    card.className = 'host-toast';
    card.dataset.type = type;
    card.setAttribute('role', type === 'error' ? 'alert' : 'status');
    if (duration) card.style.setProperty('--toast-duration', duration + 'ms');

    var icon = document.createElement('span');
    icon.className = 'host-toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = icons[type];

    var copy = document.createElement('div');
    copy.className = 'host-toast-copy';
    var title = document.createElement('p');
    title.className = 'host-toast-title';
    title.textContent = options.title || titles[type];
    var body = document.createElement('p');
    body.className = 'host-toast-message';
    body.textContent = text;
    copy.appendChild(title);
    copy.appendChild(body);

    var close = document.createElement('button');
    close.className = 'host-toast-close';
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss notification');
    close.innerHTML = '&times;';
    close.addEventListener('click', function () { dismiss(card); });

    var progress = document.createElement('span');
    progress.className = 'host-toast-progress';
    if (!duration) progress.style.display = 'none';

    card.appendChild(icon);
    card.appendChild(copy);
    card.appendChild(close);
    card.appendChild(progress);
    host.appendChild(card);

    var timer = duration ? window.setTimeout(function () { dismiss(card); }, duration) : null;
    card.addEventListener('mouseenter', function () {
      if (timer) window.clearTimeout(timer);
      progress.style.animationPlayState = 'paused';
    });
    card.addEventListener('mouseleave', function () {
      if (!duration || card.dataset.closing === '1') return;
      progress.style.animationPlayState = 'running';
      timer = window.setTimeout(function () { dismiss(card); }, Math.min(1800, duration));
    });
    return card;
  }

  window.HostavationToast = {
    __ready: true,
    show: show,
    success: function (message, options) { return show(message, Object.assign({}, options, { type: 'success' })); },
    error: function (message, options) { return show(message, Object.assign({}, options, { type: 'error' })); },
    warning: function (message, options) { return show(message, Object.assign({}, options, { type: 'warning' })); },
    info: function (message, options) { return show(message, Object.assign({}, options, { type: 'info' })); },
    dismissAll: function () { var host = ensureRegion(); Array.prototype.slice.call(host.children).forEach(dismiss); }
  };

  var nativeAlert = window.alert ? window.alert.bind(window) : null;
  window.alert = function (message) { show(message, { type: inferType(message) }); };

  var selectors = [
    '#sf-res-notice',
    '#sf-dashboard-notice',
    '#sf-page-notice',
    '.sf-notice',
    '.sf-guest-modal-notice',
    '#sf-checkin-message',
    '#sf-res-form-message'
  ].join(',');

  function processNotice(node) {
    if (!node || node.nodeType !== 1 || node.id === 'hostavation-toast-region' || node.closest('#hostavation-toast-region')) return;
    if (!node.matches(selectors)) return;
    var message = (node.textContent || '').trim();
    if (node.hidden || window.getComputedStyle(node).display === 'none') {
      delete node.dataset.hostToastLastMessage;
      return;
    }
    if (!message || node.dataset.hostToastLastMessage === message) return;
    node.dataset.hostToastLastMessage = message;
    show(message, { type: inferType(message, node.className) });
    node.style.display = 'none';
    node.setAttribute('aria-hidden', 'true');
  }

  function scan(root) {
    if (!root) return;
    if (root.nodeType === 1) processNotice(root);
    if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll(selectors), processNotice);
  }

  function startObserver() {
    scan(document);
    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mutation) {
        if (mutation.type === 'attributes') {
          processNotice(mutation.target);
          return;
        }
        if (mutation.type === 'characterData') {
          if (mutation.target.parentElement) processNotice(mutation.target.parentElement);
          return;
        }
        mutation.addedNodes.forEach(function (node) {
          if (node.nodeType === 1) scan(node);
        });
        if (mutation.target && mutation.target.nodeType === 1) processNotice(mutation.target);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  else startObserver();

  window.addEventListener('hostavation:toast', function (event) {
    var detail = event.detail || {};
    show(detail.message, detail);
  });
})();