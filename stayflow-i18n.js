/* StayFlow Internationalization Core
 * Display-layer localization only. Never changes database values or user-entered content.
 * Load before page-specific scripts when integrating a page.
 */
(function (window, document) {
  'use strict';

  if (window.StayFlowI18n) return;

  var STORAGE_KEY = 'stayflow_language';
  var DEFAULT_LANGUAGE = 'en';
  var SUPPORTED_LANGUAGES = ['en', 'ar'];

  var DICTIONARY = {
    en: {
      'nav.workspace':'WORKSPACE','nav.dashboard':'Dashboard','nav.properties':'Properties & Units',
      'nav.calendar':'Calendar','nav.reservations':'Reservations','nav.guests':'Guests',
      'nav.longTermRentals':'Long-Term Rentals','nav.leads':'Leads & Follow-up',
      'nav.financials':'FINANCIALS','nav.financialManagement':'Financial Management',
      'nav.operations':'OPERATIONS','nav.housekeeping':'Housekeeping','nav.maintenance':'Maintenance',
      'nav.tasks':'Tasks','nav.reports':'Reports','nav.settings':'SETTINGS',
      'nav.employees':'Employees','nav.plugins':'Plugins','common.save':'Save',
      'common.cancel':'Cancel','common.close':'Close','common.edit':'Edit','common.delete':'Delete',
      'common.search':'Search','common.filter':'Filter','common.clear':'Clear','common.apply':'Apply',
      'common.create':'Create','common.add':'Add','common.actions':'Actions','common.status':'Status',
      'common.date':'Date','common.notes':'Notes','common.loading':'Loading...',
      'common.noData':'No data available','common.today':'Today','common.yesterday':'Yesterday',
      'status.active':'Active','status.inactive':'Inactive','status.maintenance':'Maintenance',
      'status.available':'Available','status.reserved':'Reserved','status.occupied':'Occupied',
      'status.confirmed':'Confirmed','status.pending':'Pending','status.cancelled':'Cancelled',
      'status.completed':'Completed','status.paid':'Paid','status.unpaid':'Unpaid',
      'reservation.checkIn':'Check-in','reservation.checkOut':'Check-out',
      'reservation.guest':'Guest','reservation.source':'Source','reservation.totalAmount':'Total amount',
      'reservation.paidAmount':'Paid amount','financial.cashBasis':'Cash Basis',
      'financial.accrualBasis':'Accrual Basis','financial.totalIncome':'Total Income',
      'financial.totalExpenses':'Total Expenses','financial.netProfit':'Net Profit',
      'financial.cashOutflow':'Cash Outflow',
      'financial.expenses':'Expenses',
      'financial.pageTitle':'Financial Management',
      'financial.pageSubtitle':'Company-wide collections, outstanding balances and security deposits across reservations and long-term rentals.',
      'financial.readOnly':'Read-only · RPC-backed',
      'financial.last7':'Last 7 Days',
      'financial.last30':'Last 30 Days',
      'financial.thisMonth':'This Month',
      'financial.lastMonth':'Last Month',
      'financial.thisYear':'This Year',
      'financial.allTime':'All Time',
      'financial.customRange':'Custom Range',
      'financial.cashFlowHint':'Cash flow cards always show actual cash movement.',
      'financial.totalRevenue':'Total Revenue',
      'financial.cashInflow':'Cash Inflow',
      'financial.netCashFlow':'Net Cash Flow',
      'financial.overview':'Overview',
      'financial.propertyPerformance':'Property Performance',
      'financial.rentalPayments':'Rental Payments',
      'financial.revenueVsExpenses':'Revenue vs Expenses',
      'financial.monthlyComparison':'Monthly comparison · follows selected accounting basis',
      'financial.revenueBreakdown':'Revenue Breakdown',
      'financial.byRevenueSource':'By revenue source',
      'financial.expenseBreakdown':'Expense Breakdown',
      'financial.byExpenseCategory':'By expense category',
      'financial.recentActivity':'Recent Financial Activity',
      'financial.latestTransactions':'Latest recorded receipts and expense payments',
      'financial.cashBasisRevenue':'Cash-basis revenue',
      'financial.accrualRevenue':'Accrual revenue',
      'financial.cashBasisExpenses':'Cash-basis expenses',
      'financial.accrualExpenses':'Accrual expenses',
      'financial.actualReceipts':'Actual receipts, net of refunds',
      'financial.noActivity':'No financial activity in this period.',
      'financial.noRevenue':'No revenue recorded in this period.',
      'financial.noExpenses':'No expenses recorded in this period.',
      'financial.noRecordedActivity':'No recorded financial activity in this period.',
      'financial.overviewLoadError':'Unable to load this overview section. Check permissions and reload.',
      'financial.kpiLoadError':'Unable to load financial KPIs.',
      'financial.invalidDateRange':'Start date cannot be after end date.',
      'financial.reservationTransaction':'Reservation transaction',
      'financial.rentalPayment':'Rental payment',
      'financial.rentalReceipt':'Rental receipt',
      'financial.expensePayment':'Expense payment',
      'financial.uncategorized':'Uncategorized',
      'financial.recurringUncategorized':'Recurring / uncategorized',
      'financial.initError':'Unable to initialize Financial Management.',
      'common.description':'Description',
      'common.type':'Type',
      'common.amount':'Amount',
      'common.from':'From',
      'common.toInclusive':'To (Inclusive)',
      'common.refresh':'Refresh',
      'common.locale':'en-US',
      'auth.notAuthenticated':'Not authenticated.',
      'auth.insufficientFinancialPermissions':'Insufficient permissions to access Financial Management.',
      'financial.selectedBasis':'Based on selected accounting basis',
      'financial.revenueMinusExpenses':'Revenue minus expenses',
      'financial.actualExpensePayments':'Actual expense payments',
      'financial.cashInflowMinusOutflow':'Cash inflow minus cash outflow',
      'financial.expensesBackendNotice':'Expenses backend is not connected.',
      'financial.revenue':'Revenue',
      'financial.showing':'Showing',
      'financial.currenciesShownSeparately':'currencies shown separately in breakdowns',
      'financial.reservations':'Reservations',
      'financial.longTermRentals':'Long-Term Rentals',
      'financial.payment':'Payment',
      'financial.receipt':'Receipt',
      'financial.expense':'Expense',
      'financial.expenseEntry':'Expense entry',
      'financial.monthFormat':'MMM yy',
      'expense.paymentAmount':'Payment amount *',
      'expense.paymentMethod':'Payment method',
      'expense.confirmPayment':'Confirm Payment',
      'expense.createRecurringRule':'Create Recurring Rule',
      'expense.recurringSubtitle':'Due obligations, outstanding balances and actual payment history. No payment is recorded until you confirm it.',
      'expense.outstandingSubtitle':'Outstanding balances and payment status',
      'expense.paymentLedger':'Payment Ledger',
      'expense.paymentHistory':'Payment history',
      'common.notSpecified':'Not specified',
      'common.cash':'Cash',
      'common.bankTransfer':'Bank transfer',
      'common.card':'Card',
      'common.wallet':'Wallet',
      'common.other':'Other',
      'common.locale':'en-US','expense.create':'Create Expense',
      'expense.recurring':'Create Recurring Expense','expense.category':'Expense Category',
      'expense.amount':'Amount','expense.paymentDate':'Payment Date'
    },
    ar: {
      'nav.workspace':'مساحة العمل','nav.dashboard':'لوحة التحكم','nav.properties':'العقارات والوحدات',
      'nav.calendar':'التقويم','nav.reservations':'الحجوزات','nav.guests':'النزلاء',
      'nav.longTermRentals':'الإيجارات طويلة الأجل','nav.leads':'العملاء والمتابعة',
      'nav.financials':'الإدارة المالية','nav.financialManagement':'الإدارة المالية',
      'nav.operations':'العمليات','nav.housekeeping':'التدبير المنزلي','nav.maintenance':'الصيانة',
      'nav.tasks':'المهام','nav.reports':'التقارير','nav.settings':'الإعدادات',
      'nav.employees':'الموظفون','nav.plugins':'الإضافات','common.save':'حفظ',
      'common.cancel':'إلغاء','common.close':'إغلاق','common.edit':'تعديل','common.delete':'حذف',
      'common.search':'بحث','common.filter':'تصفية','common.clear':'مسح','common.apply':'تطبيق',
      'common.create':'إنشاء','common.add':'إضافة','common.actions':'الإجراءات','common.status':'الحالة',
      'common.date':'التاريخ','common.notes':'ملاحظات','common.loading':'جارٍ التحميل...',
      'common.noData':'لا توجد بيانات','common.today':'اليوم','common.yesterday':'أمس',
      'status.active':'نشط','status.inactive':'غير نشط','status.maintenance':'صيانة',
      'status.available':'متاح','status.reserved':'محجوز','status.occupied':'مشغول',
      'status.confirmed':'مؤكد','status.pending':'قيد الانتظار','status.cancelled':'ملغي',
      'status.completed':'مكتمل','status.paid':'مدفوع','status.unpaid':'غير مدفوع',
      'reservation.checkIn':'تسجيل الوصول','reservation.checkOut':'تسجيل المغادرة',
      'reservation.guest':'النزيل','reservation.source':'المصدر','reservation.totalAmount':'إجمالي المبلغ',
      'reservation.paidAmount':'المبلغ المدفوع','financial.cashBasis':'الأساس النقدي',
      'financial.accrualBasis':'أساس الاستحقاق','financial.totalIncome':'إجمالي الإيرادات',
      'financial.totalExpenses':'إجمالي المصروفات','financial.netProfit':'صافي الربح',
      'financial.cashOutflow':'التدفق النقدي الخارج',
      'financial.expenses':'المصروفات',
      'financial.pageTitle':'الإدارة المالية',
      'financial.pageSubtitle':'تحصيلات الشركة والأرصدة المستحقة والتأمينات عبر الحجوزات والإيجارات طويلة الأجل.',
      'financial.readOnly':'للعرض فقط · متصل عبر RPC',
      'financial.last7':'آخر 7 أيام',
      'financial.last30':'آخر 30 يومًا',
      'financial.thisMonth':'الشهر الحالي',
      'financial.lastMonth':'الشهر السابق',
      'financial.thisYear':'السنة الحالية',
      'financial.allTime':'كل الفترات',
      'financial.customRange':'فترة مخصصة',
      'financial.cashFlowHint':'بطاقات التدفق النقدي تعرض دائمًا الحركة النقدية الفعلية.',
      'financial.totalRevenue':'إجمالي الإيرادات',
      'financial.cashInflow':'التدفق النقدي الداخل',
      'financial.netCashFlow':'صافي التدفق النقدي',
      'financial.overview':'نظرة عامة',
      'financial.propertyPerformance':'أداء العقارات',
      'financial.rentalPayments':'مدفوعات الإيجار',
      'financial.revenueVsExpenses':'الإيرادات مقابل المصروفات',
      'financial.monthlyComparison':'مقارنة شهرية وفقًا لأساس المحاسبة المحدد',
      'financial.revenueBreakdown':'تفصيل الإيرادات',
      'financial.byRevenueSource':'حسب مصدر الإيراد',
      'financial.expenseBreakdown':'تفصيل المصروفات',
      'financial.byExpenseCategory':'حسب فئة المصروف',
      'financial.recentActivity':'أحدث النشاطات المالية',
      'financial.latestTransactions':'أحدث المقبوضات ومدفوعات المصروفات المسجلة',
      'financial.cashBasisRevenue':'الإيرادات وفق الأساس النقدي',
      'financial.accrualRevenue':'الإيرادات وفق أساس الاستحقاق',
      'financial.cashBasisExpenses':'المصروفات وفق الأساس النقدي',
      'financial.accrualExpenses':'المصروفات وفق أساس الاستحقاق',
      'financial.actualReceipts':'المقبوضات الفعلية بعد خصم المبالغ المستردة',
      'financial.noActivity':'لا يوجد نشاط مالي خلال هذه الفترة.',
      'financial.noRevenue':'لا توجد إيرادات مسجلة خلال هذه الفترة.',
      'financial.noExpenses':'لا توجد مصروفات مسجلة خلال هذه الفترة.',
      'financial.noRecordedActivity':'لا يوجد نشاط مالي مسجل خلال هذه الفترة.',
      'financial.overviewLoadError':'تعذر تحميل هذا القسم. تحقق من الصلاحيات ثم أعد التحميل.',
      'financial.kpiLoadError':'تعذر تحميل المؤشرات المالية.',
      'financial.invalidDateRange':'لا يمكن أن يكون تاريخ البداية بعد تاريخ النهاية.',
      'financial.reservationTransaction':'معاملة حجز',
      'financial.rentalPayment':'دفعة إيجار',
      'financial.rentalReceipt':'إيصال إيجار',
      'financial.expensePayment':'سداد مصروف',
      'financial.uncategorized':'غير مصنف',
      'financial.recurringUncategorized':'متكرر / غير مصنف',
      'financial.initError':'تعذر تهيئة الإدارة المالية.',
      'common.description':'الوصف',
      'common.type':'النوع',
      'common.amount':'المبلغ',
      'common.from':'من',
      'common.toInclusive':'إلى (شامل)',
      'common.refresh':'تحديث',
      'common.locale':'ar-EG',
      'auth.notAuthenticated':'لم يتم تسجيل الدخول.',
      'auth.insufficientFinancialPermissions':'ليست لديك صلاحية الوصول إلى الإدارة المالية.',
      'financial.selectedBasis':'وفقًا لأساس المحاسبة المحدد',
      'financial.revenueMinusExpenses':'الإيرادات ناقص المصروفات',
      'financial.actualExpensePayments':'مدفوعات المصروفات الفعلية',
      'financial.cashInflowMinusOutflow':'التدفق النقدي الداخل ناقص التدفق النقدي الخارج',
      'financial.expensesBackendNotice':'نظام المصروفات غير متصل حاليًا.',
      'financial.revenue':'الإيرادات',
      'financial.showing':'عرض',
      'financial.currenciesShownSeparately':'يتم عرض العملات منفصلة في تفاصيل الإيرادات والمصروفات',
      'financial.reservations':'الحجوزات',
      'financial.longTermRentals':'الإيجارات طويلة الأجل',
      'financial.payment':'دفعة',
      'financial.receipt':'إيصال',
      'financial.expense':'مصروف',
      'financial.expenseEntry':'قيد مصروف',
      'financial.monthFormat':'MMM yy',
      'expense.paymentAmount':'مبلغ الدفع *',
      'expense.paymentMethod':'طريقة الدفع',
      'expense.confirmPayment':'تأكيد الدفع',
      'expense.createRecurringRule':'إنشاء قاعدة متكررة',
      'expense.recurringSubtitle':'الالتزامات المستحقة والأرصدة المتبقية وسجل المدفوعات الفعلية. لن يتم تسجيل أي دفعة إلا بعد تأكيدها.',
      'expense.outstandingSubtitle':'الأرصدة المستحقة وحالة السداد',
      'expense.paymentLedger':'سجل المدفوعات',
      'expense.paymentHistory':'سجل الدفع',
      'common.notSpecified':'غير محدد',
      'common.cash':'نقدًا',
      'common.bankTransfer':'تحويل بنكي',
      'common.card':'بطاقة',
      'common.wallet':'محفظة إلكترونية',
      'common.other':'أخرى',
      'common.locale':'ar-EG','expense.create':'إنشاء مصروف',
      'expense.recurring':'إنشاء مصروف متكرر','expense.category':'تصنيف المصروف',
      'expense.amount':'المبلغ','expense.paymentDate':'تاريخ الدفع'
    }
  };

  function normalizeLanguage(language) {
    return SUPPORTED_LANGUAGES.indexOf(language) !== -1 ? language : DEFAULT_LANGUAGE;
  }

  function getLanguage() {
    try { return normalizeLanguage(window.localStorage.getItem(STORAGE_KEY)); }
    catch (error) { return DEFAULT_LANGUAGE; }
  }

  function t(key, fallback) {
    var language = getLanguage();
    var translated = DICTIONARY[language][key];
    if (translated != null) return translated;
    if (fallback != null) return fallback;
    return DICTIONARY.en[key] || key;
  }

  function apply(root) {
    root = root || document;
    if (root.nodeType === 1 && root.hasAttribute('data-i18n')) {
      root.textContent = t(root.getAttribute('data-i18n'), root.textContent);
    }
    if (!root.querySelectorAll) return;
    var nodes = root.querySelectorAll('[data-i18n]');
    Array.prototype.forEach.call(nodes, function (node) {
      node.textContent = t(node.getAttribute('data-i18n'), node.textContent);
    });
    var attributes = root.querySelectorAll('[data-i18n-placeholder], [data-i18n-title], [data-i18n-aria-label]');
    Array.prototype.forEach.call(attributes, function (node) {
      ['placeholder', 'title', 'aria-label'].forEach(function (attribute) {
        var key = node.getAttribute('data-i18n-' + attribute);
        if (key) node.setAttribute(attribute, t(key));
      });
    });
  }

  function setLanguage(language) {
    language = normalizeLanguage(language);
    try { window.localStorage.setItem(STORAGE_KEY, language); } catch (error) {}
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('data-sf-language', language);
    apply(document);
    window.dispatchEvent(new CustomEvent('stayflow:languagechange', {
      detail: { language: language, direction: language === 'ar' ? 'rtl' : 'ltr' }
    }));
    return language;
  }

  function register(key, english, arabic) {
    if (!key) return;
    DICTIONARY.en[key] = english == null ? key : String(english);
    DICTIONARY.ar[key] = arabic == null ? DICTIONARY.en[key] : String(arabic);
  }

  window.StayFlowI18n = {
    t: t,
    apply: apply,
    setLanguage: setLanguage,
    getLanguage: getLanguage,
    register: register,
    supportedLanguages: SUPPORTED_LANGUAGES.slice()
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setLanguage(getLanguage()); }, { once: true });
  } else {
    setLanguage(getLanguage());
  }
})(window, document);
