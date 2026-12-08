// جدول المسارات. كل شاشة وحدة مستقلة (lazy) تُصدّر default مكوّنًا يستقبل { params, query }.
//   tab: التبويب المضيء في الشريط السفلي   immersive: يخفي الشريط العلوي والسفلي (وضع الحصة)
export const TABS = [
  { id: 'today', label: 'اليوم', icon: 'today', path: '/today' },
  { id: 'students', label: 'الطلاب', icon: 'students', path: '/students' },
  { id: 'grades', label: 'الدرجات', icon: 'grades', path: '/grades' },
  { id: 'accounts', label: 'الحسابات', icon: 'accounts', path: '/accounts' },
  { id: 'more', label: 'المزيد', icon: 'more', path: '/more' },
];

export const routes = [
  { path: '/today', tab: 'today', load: () => import('./views/today.js') },
  { path: '/session/:id', tab: 'today', immersive: true, load: () => import('./views/session.js') },

  { path: '/students', tab: 'students', load: () => import('./views/students.js') },
  { path: '/students/new', tab: 'students', load: () => import('./views/register.js') },
  { path: '/students/:id', tab: 'students', load: () => import('./views/student-profile.js') },

  { path: '/grades', tab: 'grades', load: () => import('./views/grades.js') },
  { path: '/grades/:id', tab: 'grades', immersive: true, load: () => import('./views/grade-sheet.js') },
  { path: '/grades/:id/results', tab: 'grades', load: () => import('./views/grade-results.js') },

  { path: '/accounts', tab: 'accounts', load: () => import('./views/accounts.js') },
  { path: '/accounts/overdue', tab: 'accounts', load: () => import('./views/overdue.js') },
  { path: '/accounts/payments', tab: 'accounts', load: () => import('./views/payments.js') },
  { path: '/accounts/closing', tab: 'accounts', load: () => import('./views/closing.js') },
  { path: '/accounts/expenses', tab: 'accounts', load: () => import('./views/expenses.js') },
  { path: '/receipt/:id', tab: 'accounts', load: () => import('./views/receipt.js') },

  { path: '/more', tab: 'more', load: () => import('./views/more.js') },
  { path: '/more/analytics', tab: 'more', load: () => import('./views/analytics.js') },
  { path: '/more/alerts', tab: 'more', load: () => import('./views/alerts.js') },
  { path: '/more/cards', tab: 'more', load: () => import('./views/cards.js') },
  { path: '/more/messages', tab: 'more', load: () => import('./views/message-log.js') },
  { path: '/more/print', tab: 'more', load: () => import('./views/print-sheets.js') },
  { path: '/more/data', tab: 'more', load: () => import('./views/data-tools.js') },
  { path: '/more/settings', tab: 'more', load: () => import('./views/settings.js') },
  { path: '/more/settings/:section', tab: 'more', load: () => import('./views/settings.js') },
  { path: '/setup', tab: 'more', load: () => import('./views/setup.js') },
];
