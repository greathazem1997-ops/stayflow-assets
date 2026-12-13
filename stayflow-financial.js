/* STAYFLOW Financial Management — secured KPI summary only. */
(function () {
  'use strict';
  var root = document.getElementById('sf-financial');
  if (!root || root.dataset.initialized === '1') return;
  root.dataset.initialized = '1';

  var db = null, companyId = null, requestSeq = 0;
  var notice = document.getElementById('sf-fin-notice');
  var datePreset = document.getElementById('sf-fin-date-preset');
  var dateFrom = document.getElementById('sf-fin-date-from');
  var dateTo = document.getElementById('sf-fin-date-to');
  var customFrom = document.getElementById('sf-fin-custom-dates');
  var customTo = document.getElementById('sf-fin-custom-dates-to');
  var basis = document.getElementById('sf-fin-basis');
  var refresh = document.getElementById('sf-fin-refresh-btn');

  function localDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  function shift(d,n) { return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n); }
  function validDate(s) {
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(s || '')) return false;
    var p=s.split('-').map(Number), d=new Date(p[0],p[1]-1,p[2]);
    return d.getFullYear()===p[0] && d.getMonth()===p[1]-1 && d.getDate()===p[2];
  }
  function getRange() {
    var now=new Date(), start=null, end=null, p=datePreset ? datePreset.value : 'last30';
    switch(p) {
      case 'last7': start=localDate(shift(now,-6)); end=localDate(now); break;
      case 'last30': start=localDate(shift(now,-29)); end=localDate(now); break;
      case 'thisMonth': start=localDate(new Date(now.getFullYear(),now.getMonth(),1)); end=localDate(now); break;
      case 'lastMonth': start=localDate(new Date(now.getFullYear(),now.getMonth()-1,1)); end=localDate(new Date(now.getFullYear(),now.getMonth(),0)); break;
      case 'thisYear': start=localDate(new Date(now.getFullYear(),0,1)); end=localDate(now); break;
      case 'allTime': break;
      case 'custom':
        start=dateFrom && dateFrom.value ? dateFrom.value : null;
        end=dateTo && dateTo.value ? dateTo.value : null;
        if (start && !validDate(start)) return {error:'Invalid start date.'};
        if (end && !validDate(end)) return {error:'Invalid end date.'};
        if (start && end && start>end) return {error:'Start date cannot be after end date.'};
        break;
      default: start=localDate(shift(now,-29)); end=localDate(now);
    }
    return {start:start,end:end};
  }
  function setNotice(message,type) {
    if (!notice) return;
    notice.textContent=message || '';
    notice.className='sf-fin-notice ' + (type || 'info');
    notice.hidden=!message;
  }
  function showCustomDates() {
    var custom=!!datePreset && datePreset.value==='custom';
    if(customFrom) customFrom.hidden=!custom;
    if(customTo) customTo.hidden=!custom;
  }
  function fmt(v) {
    var n=Number(v);
    if(!Number.isFinite(n)) n=0;
    return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  }
  function renderMetric(id,subId,rows,field,note) {
    var value=document.getElementById(id), sub=document.getElementById(subId);
    if(!value) return;
    var totals={};
    (rows || []).forEach(function(r) {
      var c=String(r.currency || '').toUpperCase();
      if(!c) return;
      var n=Number(r[field]);
      if(!Number.isFinite(n)) n=0;
      totals[c]=(totals[c] || 0)+n;
    });
    var codes=Object.keys(totals).sort(function(a,b) {
      if(a==='EGP') return -1; if(b==='EGP') return 1; return a.localeCompare(b);
    });
    value.textContent=codes.length ? codes.map(function(c){return c+' '+fmt(totals[c]);}).join(' | ') : '—';
    if(sub) sub.textContent=note;
  }
  function render(rows) {
    var selectedBasis=basis ? basis.value : 'cash';
    renderMetric('sf-fin-kpi-revenue','sf-fin-kpi-revenue-sub',rows,'total_revenue',selectedBasis==='cash'?'Cash-basis revenue':'Accrual revenue');
    renderMetric('sf-fin-kpi-expenses','sf-fin-kpi-expenses-sub',rows,'total_expenses',selectedBasis==='cash'?'Cash-basis expenses':'Accrual expenses');
    renderMetric('sf-fin-kpi-profit','sf-fin-kpi-profit-sub',rows,'net_profit','Revenue minus expenses · '+selectedBasis+' basis');
    renderMetric('sf-fin-kpi-inflow','sf-fin-kpi-inflow-sub',rows,'cash_inflow','Actual receipts, net of refunds');
    renderMetric('sf-fin-kpi-outflow','sf-fin-kpi-outflow-sub',rows,'cash_outflow','Actual expense payments');
    renderMetric('sf-fin-kpi-cashnet','sf-fin-kpi-cashnet-sub',rows,'net_cash_flow','Cash inflow minus cash outflow');
  }
  async function loadKpis() {
    if(!db || !companyId) return;
    var seq=++requestSeq, range=getRange();
    if(range.error) { setNotice(range.error,'error'); return; }
    setNotice('');
    if(refresh) refresh.disabled=true;
    ['revenue','expenses','profit','inflow','outflow','cashnet'].forEach(function(k) {
      var el=document.getElementById('sf-fin-kpi-'+k);
      if(el) el.textContent='Loading…';
    });
    try {
      var result=await db.rpc('sf_financial_kpi_summary',{
        p_company_id:companyId,
        p_from:range.start,
        p_to:range.end,
        p_basis:basis ? basis.value : 'cash'
      });
      if(seq!==requestSeq) return;
      if(result.error) throw result.error;
      render(result.data || []);
    } catch(e) {
      if(seq!==requestSeq) return;
      console.error('Financial KPI RPC Error:',e);
      setNotice(e && e.message ? e.message : 'Unable to load financial KPIs.','error');
      ['revenue','expenses','profit','inflow','outflow','cashnet'].forEach(function(k) {
        var el=document.getElementById('sf-fin-kpi-'+k);
        if(el) el.textContent='—';
      });
    } finally {
      if(seq===requestSeq && refresh) refresh.disabled=false;
    }
  }
  function initTabs() {
    var tabs=root.querySelectorAll('.sf-fin-tab');
    tabs.forEach(function(tab) {
      tab.addEventListener('click',function() {
        var target=tab.getAttribute('data-tab');
        tabs.forEach(function(t) {
          var active=t===tab;
          t.classList.toggle('active',active);
          t.setAttribute('aria-selected',active?'true':'false');
        });
        root.querySelectorAll('.sf-fin-panel').forEach(function(panel) {
          var active=panel.id==='sf-fin-panel-'+target;
          panel.classList.toggle('active',active);
          panel.hidden=!active;
        });
      });
    });
  }
  async function init() {
    try {
      var started=Date.now();
      while(!(window.StayFlowSupabase && window.StayFlowReady)) {
        if(Date.now()-started>15000) throw new Error('StayFlow initialization timed out.');
        await new Promise(function(resolve){setTimeout(resolve,100);});
      }
      db=await Promise.resolve(window.StayFlowReady) || window.StayFlowSupabase;
      var userResult=await db.auth.getUser();
      if(userResult.error) throw userResult.error;
      var user=userResult.data && userResult.data.user;
      if(!user) throw new Error('Not authenticated.');
      var profileResult=await db.from('profiles')
        .select('company_id, role, is_active, is_super_admin, is_platform_admin')
        .eq('id',user.id).maybeSingle();
      if(profileResult.error) throw profileResult.error;
      var profile=profileResult.data;
      if(!profile || !profile.company_id || profile.is_active!==true) throw new Error('Active company profile not found.');
      if(profile.is_platform_admin===true) throw new Error('Insufficient permissions to access Financial Management.');
      if(profile.role!=='owner' && profile.role!=='admin' && profile.is_super_admin!==true) throw new Error('Insufficient permissions to access Financial Management.');
      companyId=profile.company_id;
      initTabs();
      if(datePreset) datePreset.addEventListener('change',function() {
        showCustomDates();
        if(datePreset.value==='custom' && dateFrom && dateTo && !dateFrom.value && !dateTo.value) {
          var today=new Date(); dateFrom.value=localDate(shift(today,-29)); dateTo.value=localDate(today);
        }
        loadKpis();
      });
      [dateFrom,dateTo].forEach(function(el){if(el) el.addEventListener('change',loadKpis);});
      if(basis) basis.addEventListener('change',loadKpis);
      if(refresh) refresh.addEventListener('click',loadKpis);
      showCustomDates();
      await loadKpis();
    } catch(e) {
      console.error('Financial Init Error:',e);
      setNotice(e && e.message ? e.message : 'Unable to initialize Financial Management.','error');
    }
  }
  init();
})();
