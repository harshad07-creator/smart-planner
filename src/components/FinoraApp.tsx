import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  LayoutDashboard, ArrowLeftRight, WalletCards, Target, GraduationCap, Calculator,
  ReceiptText, ChartNoAxesCombined, HeartPulse, Sparkles, Settings, Search,
  Plus, Bell, Moon, Sun, Menu, X, Pencil, Trash2, Download, Check, ChevronRight,
  Landmark, TrendingUp, ShieldCheck, Lightbulb, LogOut, TriangleAlert, CalendarDays,
  FileDown, Upload, ExternalLink, CircleCheck, BookOpen
} from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { jsPDF } from 'jspdf';
import { categories, money, shortMoney, seedBills, seedBudgets, seedGoals, seedTransactions } from '../lib/finora';
import type { Bill, Contribution, Goal, Transaction, Budget } from '../lib/finora';

const nav = [
  ['dashboard', 'Overview', LayoutDashboard],
  ['transactions', 'Transactions', ArrowLeftRight],
  ['budgets', 'Budgets', WalletCards],
  ['goals', 'Savings goals', Target],
  ['academy', 'Academy', GraduationCap],
  ['calculators', 'Calculators', Calculator],
  ['bills', 'Bills', ReceiptText],
  ['reports', 'Reports', ChartNoAxesCombined],
  ['health', 'Health score', HeartPulse],
  ['advanced', 'More insights', Sparkles],
  ['settings', 'Settings', Settings],
] as const;

type AppNotice = { id: string; title: string; message: string; route: string; kind: 'warning' | 'reminder' | 'success' };
type FinoraBackup = {
  format: 'finora-backup';
  version: 1;
  createdAt: string;
  transactions: Transaction[];
  goals: Goal[];
  bills: Bill[];
  budgets: Budget[];
};

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function daysUntil(date: string, from = localDateKey()) {
  const targetDate = new Date(`${date}T12:00:00`).getTime();
  const fromDate = new Date(`${from}T12:00:00`).getTime();
  return Math.round((targetDate - fromDate) / 86400000);
}

function currentMonthTransactions(transactions: Transaction[]) {
  const month = localDateKey().slice(0, 7);
  return transactions.filter(transaction => transaction.date.slice(0, 7) === month);
}

function buildNotifications(transactions: Transaction[], budgets: Budget[], bills: Bill[], goals: Goal[]): AppNotice[] {
  const today = localDateKey();
  const month = today.slice(0, 7);
  const monthExpenses = transactions.filter(transaction => transaction.type === 'expense' && transaction.date.slice(0, 7) === month);
  const notices: AppNotice[] = [];

  budgets.forEach(budget => {
    if (budget.limit <= 0) return;
    const spent = monthExpenses.filter(transaction => transaction.category === budget.category).reduce((sum, transaction) => sum + transaction.amount, 0);
    const ratio = spent / budget.limit;
    if (ratio >= 0.8) {
      notices.push({
        id: `budget-${month}-${budget.category}`,
        title: ratio >= 1 ? `${budget.category} budget exceeded` : `${budget.category} budget at ${Math.floor(ratio * 100)}%`,
        message: `${money(spent)} spent of your ${money(budget.limit)} monthly limit.`,
        route: 'budgets',
        kind: 'warning',
      });
    }
  });

  bills.filter(bill => !bill.paid).forEach(bill => {
    const dueIn = daysUntil(bill.due, today);
    if (dueIn >= 0 && dueIn <= 7) {
      notices.push({
        id: `bill-${bill.id}-${bill.due}`,
        title: dueIn === 0 ? `${bill.name} is due today` : `${bill.name} due in ${dueIn} day${dueIn === 1 ? '' : 's'}`,
        message: `${money(bill.amount)} · Due ${new Date(`${bill.due}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`,
        route: 'bills',
        kind: 'reminder',
      });
    } else if (dueIn < 0) {
      notices.push({
        id: `bill-overdue-${bill.id}-${bill.due}`,
        title: `${bill.name} is overdue`,
        message: `${money(bill.amount)} · Was due ${new Date(`${bill.due}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`,
        route: 'bills',
        kind: 'warning',
      });
    }
  });

  goals.filter(goal => goal.saved >= goal.target).forEach(goal => notices.push({
    id: `goal-${goal.id}-complete`,
    title: `${goal.name} goal reached`,
    message: `You have saved your target of ${money(goal.target)}.`,
    route: 'goals',
    kind: 'success',
  }));
  return notices;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTransaction(value: unknown): value is Transaction {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && (value.type === 'income' || value.type === 'expense') &&
    typeof value.title === 'string' && value.title.trim().length > 0 &&
    typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount > 0 &&
    typeof value.category === 'string' && typeof value.date === 'string' &&
    typeof value.payment === 'string' && typeof value.notes === 'string';
}

function isGoal(value: unknown): value is Goal {
  if (!isRecord(value)) return false;
  const contributionsValid = value.contributions === undefined || (Array.isArray(value.contributions) && value.contributions.every(item =>
    isRecord(item) && typeof item.id === 'string' && typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0 &&
    typeof item.date === 'string' && typeof item.note === 'string'
  ));
  return typeof value.id === 'string' && typeof value.name === 'string' && value.name.trim().length > 0 &&
    typeof value.target === 'number' && Number.isFinite(value.target) && value.target > 0 &&
    typeof value.saved === 'number' && Number.isFinite(value.saved) && value.saved >= 0 &&
    typeof value.date === 'string' && (value.monthlyContribution === undefined || (typeof value.monthlyContribution === 'number' && Number.isFinite(value.monthlyContribution) && value.monthlyContribution >= 0)) &&
    contributionsValid;
}

function isBill(value: unknown): value is Bill {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && value.name.trim().length > 0 &&
    typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount > 0 &&
    typeof value.due === 'string' && typeof value.paid === 'boolean' && typeof value.category === 'string';
}

function isBudget(value: unknown): value is Budget {
  return isRecord(value) && typeof value.category === 'string' &&
    typeof value.limit === 'number' && Number.isFinite(value.limit) && value.limit > 0;
}

function isFinoraBackup(value: unknown): value is FinoraBackup {
  return isRecord(value) && value.format === 'finora-backup' && value.version === 1 &&
    typeof value.createdAt === 'string' && Array.isArray(value.transactions) && value.transactions.every(isTransaction) &&
    Array.isArray(value.goals) && value.goals.every(isGoal) && Array.isArray(value.bills) && value.bills.every(isBill) &&
    Array.isArray(value.budgets) && value.budgets.every(isBudget);
}

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) setValue(JSON.parse(saved));
    } catch {}
    setHydrated(true);
  }, [key]);
  useEffect(() => {
    if (hydrated) localStorage.setItem(key, JSON.stringify(value));
  }, [key, value, hydrated]);
  return [value, setValue] as const;
}

type FinoraUser = { name: string; email: string };
type LocalAccount = FinoraUser & { salt: string; passwordHash: string };

async function hashPassword(password: string, salt: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 210000, hash: 'SHA-256' },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('');
}

function readLocalAccount(): LocalAccount | null {
  try {
    const account = localStorage.getItem('finora-demo-account');
    return account ? JSON.parse(account) as LocalAccount : null;
  } catch {
    return null;
  }
}

function PageTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="app-page-title"><div>{eyebrow && <span>{eyebrow}</span>}<h1>{title}</h1></div>{action}</div>;
}

function Stat({ label, value, change, tone = 'green' }: { label: string; value: string; change?: string; tone?: 'green' | 'navy' | 'gold' }) {
  return <article className={`stat stat-${tone}`}><span>{label}</span><strong>{value}</strong>{change && <small>{change}</small>}</article>;
}

export default function FinoraApp() {
  const [route, setRoute] = useState('dashboard');
  useEffect(() => {
    const path = window.location.pathname;
    setRoute(path.split('/').filter(Boolean)[1] || 'dashboard');
  }, []);
  const [transactions, setTransactions] = useStored<Transaction[]>('finora-trans', seedTransactions);
  const [goals, setGoals] = useStored<Goal[]>('finora-goals', seedGoals);
  const [bills, setBills] = useStored<Bill[]>('finora-bills', seedBills);
  const [budgets, setBudgets] = useStored<Budget[]>('finora-budgets', seedBudgets);
  const [theme, setTheme] = useStored<'light' | 'dark'>('finora-theme', 'light');
  const [readNoticeIds, setReadNoticeIds] = useStored<string[]>('finora-read-notifications', []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [user, setUser] = useState<FinoraUser>({ name: 'Arjun Sharma', email: 'demo@finora.local' });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notices = useMemo(() => buildNotifications(transactions, budgets, bills, goals), [transactions, budgets, bills, goals]);
  const unreadCount = notices.filter(notice => !readNoticeIds.includes(notice.id)).length;

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    try {
      const session = localStorage.getItem('finora-demo-auth');
      if (session) setUser(JSON.parse(session) as FinoraUser);
    } catch {
      setUser({ name: 'Arjun Sharma', email: 'demo@finora.local' });
    }
  }, []);
  const navigate = (to: string) => { window.location.href = `/app/${to}`; };
  const signOut = () => {
    localStorage.removeItem('finora-demo-auth');
    window.location.href = '/app/auth';
  };
  const markAllRead = () => setReadNoticeIds([...new Set([...readNoticeIds, ...notices.map(notice => notice.id)])]);
  const openNotice = (notice: AppNotice) => {
    setReadNoticeIds([...new Set([...readNoticeIds, notice.id])]);
    setNotificationsOpen(false);
    navigate(notice.route);
  };

  if (route === 'auth') return <Auth />;

  const pageProps = { transactions, setTransactions, goals, setGoals, bills, setBills, budgets, setBudgets, user };
  const resetDemoData=()=>{setTransactions(seedTransactions);setGoals(seedGoals);setBills(seedBills);setBudgets(seedBudgets);setReadNoticeIds([])};
  const restoreBackup=(backup:FinoraBackup)=>{
    setTransactions(backup.transactions);
    setGoals(backup.goals);
    setBills(backup.bills);
    setBudgets(backup.budgets);
    setReadNoticeIds([]);
  };

  return (
    <div className="app-shell">
      <aside className={`app-sidebar ${mobileOpen ? 'open' : ''}`}>
        <a className="app-brand" href="/"><span>F</span><b>FINORA</b></a>
        <nav>
          {nav.map(([key, label, Icon]) => (
            <button key={key} className={route === key ? 'active' : ''} onClick={() => navigate(key)}>
              <Icon size={18} /><span>{label}</span>{route === key && <ChevronRight size={14} />}
            </button>
          ))}
        </nav>
        <div className="sidebar-profile"><div className="avatar">{user.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div><div><b>{user.name}</b><small>{user.email}</small></div><button aria-label="Theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={16}/> : <Sun size={16}/>}</button><button aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={15}/></button></div>
      </aside>
      {mobileOpen && <button className="sidebar-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}
      <main className="app-main">
        <header className="app-header">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileOpen(true)}><Menu size={20}/></button>
          <div className="global-search"><Search size={16}/><input aria-label="Search" placeholder="Search your finances" /></div>
          <div className="header-actions">
            <div className="notification-wrap">
              <button className="notification-trigger" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}>
                <Bell size={18}/>{unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>
              {notificationsOpen&&<section className="notification-panel" aria-label="Notifications">
                <div className="notification-panel-head"><div><b>Notifications</b><small>{unreadCount ? `${unreadCount} new update${unreadCount===1?'':'s'}` : 'You’re all caught up'}</small></div>{unreadCount>0&&<button onClick={markAllRead}>Mark all read</button>}</div>
                <div className="notification-items">
                  {notices.length===0&&<div className="notification-empty"><CircleCheck size={18}/><span>No budget or bill updates right now.</span></div>}
                  {notices.map(notice=><button key={notice.id} className={`notification-item ${notice.kind} ${readNoticeIds.includes(notice.id)?'read':''}`} onClick={()=>openNotice(notice)}>
                    <span className="notification-icon">{notice.kind==='reminder'?<CalendarDays size={16}/>:notice.kind==='success'?<CircleCheck size={16}/>:<TriangleAlert size={16}/>}</span>
                    <span className="notification-copy"><b>{notice.title}</b><small>{notice.message}</small></span>
                    {!readNoticeIds.includes(notice.id)&&<i/>}
                  </button>)}
                </div>
                <div className="notification-panel-foot">Updates are based on your saved demo data.</div>
              </section>}
            </div>
            <button className="header-avatar" onClick={() => navigate('settings')}>{user.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</button>
          </div>
        </header>
        <div className="app-content">
          <div className="demo-notice"><span>DEMO MODE</span><p>Sample financial records are for illustration only and are not linked to any bank account.</p><button aria-label="Dismiss demo notice" onClick={event=>event.currentTarget.parentElement?.remove()}><X size={14}/></button></div>
          {route === 'dashboard' && <Dashboard {...pageProps} />}
          {route === 'transactions' && <TransactionsPage {...pageProps} />}
          {route === 'budgets' && <BudgetsPage {...pageProps} />}
          {route === 'goals' && <GoalsPage {...pageProps} />}
          {route === 'academy' && <AcademyPage />}
          {route === 'calculators' && <CalculatorsPage />}
          {route === 'bills' && <BillsPage {...pageProps} />}
          {route === 'reports' && <ReportsPage {...pageProps} />}
          {route === 'health' && <HealthPage {...pageProps} />}
          {route === 'advanced' && <AdvancedPage {...pageProps} />}
          {route === 'settings' && <SettingsPage user={user} data={{transactions,goals,bills,budgets}} reset={resetDemoData} onRestore={restoreBackup} />}
        </div>
      </main>
    </div>
  );
}

function Auth() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') || '').trim().toLowerCase();
    const password = String(data.get('password') || '');
    setError('');
    if (!email.includes('@') || password.length < 8) { setError('Enter a valid email and a password of at least 8 characters.'); return; }
    if (mode === 'signup' && !String(data.get('name') || '').trim()) { setError('Enter your name to create a profile.'); return; }
    if (mode === 'signup' && password !== String(data.get('confirmPassword') || '')) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      if (!crypto.subtle) throw new Error('Secure browser cryptography is unavailable. Use the demo account instead.');
      if (mode === 'signup') {
        if (readLocalAccount()) {
          setError('A local account already exists in this browser. Sign in with it instead.');
          return;
        }
        const salt = crypto.randomUUID();
        const account: LocalAccount = {
          name: String(data.get('name') || '').trim(),
          email,
          salt,
          passwordHash: await hashPassword(password, salt),
        };
        localStorage.setItem('finora-demo-account', JSON.stringify(account));
        localStorage.setItem('finora-demo-auth', JSON.stringify({ name: account.name, email: account.email }));
      } else {
        const account = readLocalAccount();
        if (!account || account.email !== email) {
          setError('No matching local account. Create one or continue with the demo account.');
          return;
        }
        if (await hashPassword(password, account.salt) !== account.passwordHash) {
          setError('That password does not match this local account.');
          return;
        }
        localStorage.setItem('finora-demo-auth', JSON.stringify({ name: account.name, email: account.email }));
      }
      window.location.href = '/app/dashboard';
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const useDemo = () => {
    localStorage.setItem('finora-demo-auth', JSON.stringify({ name: 'Arjun Sharma', email: 'demo@finora.local' }));
    window.location.href = '/app/dashboard';
  };
  return <div className="auth-page"><a className="app-brand auth-brand" href="/"><span>F</span><b>FINORA</b></a><div className="auth-card"><span className="auth-kicker">LOCAL DEMO ACCOUNT</span><h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1><p>{mode === 'login' ? 'Sign in to your local FINORA profile.' : 'Create a profile stored only in this browser.'}</p>{error && <div className="form-error">{error}</div>}<form onSubmit={submit}>{mode === 'signup' && <label>Full name<input name="name" autoComplete="name" required placeholder="Your name" /></label>}<label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label><label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8} placeholder="At least 8 characters" /></label>{mode === 'signup' && <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} placeholder="Enter password again" /></label>}<button className="button button-dark auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'} →</button></form>{mode === 'login' && <button className="button button-light auth-demo" onClick={useDemo}>Continue with demo account</button>}<button className="auth-switch" onClick={() => { setError(''); setMode(mode === 'login' ? 'signup' : 'login'); }}>{mode === 'login' ? 'New to FINORA? Create account' : 'Already have an account? Sign in'}</button><small className="auth-note">Local educational demo only. Never use a real password here. Passwords are hashed in this browser; this is not production authentication.</small></div></div>;
}

type AppData = {
  transactions: Transaction[]; setTransactions: (v: Transaction[]) => void;
  goals: Goal[]; setGoals: (v: Goal[]) => void;
  bills: Bill[]; setBills: (v: Bill[]) => void;
  budgets: Budget[]; setBudgets: (v: Budget[]) => void;
  user: FinoraUser;
};

function Dashboard(p: AppData) {
  const income = p.transactions.filter(t => t.type === 'income').reduce((a, t) => a + t.amount, 0);
  const expenses = p.transactions.filter(t => t.type === 'expense').reduce((a, t) => a + t.amount, 0);
  const savings = Math.max(income - expenses, 0);
  const categoryData = categories.map(name => ({ name, value: p.transactions.filter(t => t.type === 'expense' && t.category === name).reduce((a, t) => a + t.amount, 0) })).filter(v => v.value);
  const flowData = [
    { month: 'Jul', income: 94000, expense: 62000 }, { month: 'Aug', income: 98000, expense: 68000 },
    { month: 'Sep', income: 92000, expense: 71000 }, { month: 'Oct', income: 105000, expense: 66000 },
    { month: 'Nov', income: 100000, expense: 64000 }, { month: 'Dec', income, expense: expenses },
  ];
  return <>
    <PageTitle eyebrow="SATURDAY, 5 DECEMBER" title={`Good morning, ${p.user.name.split(/\s+/)[0]}`} action={<button className="button button-dark" onClick={() => window.location.href='/app/transactions'}><Plus size={16}/> Add transaction</button>} />
    <div className="stats-grid">
      <Stat label="Total balance" value={money(savings + 182000)} change="+12.4% this month" />
      <Stat label="Monthly income" value={money(income)} change="+8.2% from last month" tone="navy" />
      <Stat label="Monthly expenses" value={money(expenses)} change={`${Math.round(expenses / income * 100)}% of income`} />
      <Stat label="Monthly savings" value={money(savings)} change={`${Math.round(savings / income * 100)}% savings rate`} tone="gold" />
    </div>
    <div className="dashboard-grid">
      <section className="panel cashflow"><div className="panel-head"><div><span>CASH FLOW</span><h2>Income vs expenses</h2></div><small>Last 6 months</small></div><div className="chart-wrap"><ResponsiveContainer width="100%" height={250}><AreaChart data={flowData}><defs><linearGradient id="income" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#16795a" stopOpacity={0.25}/><stop offset="95%" stopColor="#16795a" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month" tickLine={false} axisLine={false}/><YAxis tickFormatter={v=>shortMoney(v)} tickLine={false} axisLine={false}/><Tooltip formatter={(v)=>money(Number(v))}/><Area type="monotone" dataKey="income" stroke="#16795a" fill="url(#income)" strokeWidth={2}/><Area type="monotone" dataKey="expense" stroke="#91a7a0" fill="transparent" strokeWidth={2}/></AreaChart></ResponsiveContainer></div></section>
      <section className="panel spending"><div className="panel-head"><div><span>THIS MONTH</span><h2>Spending</h2></div></div><div className="donut-row"><div className="pie-wrap"><ResponsiveContainer width="100%" height={170}><PieChart><Pie data={categoryData} dataKey="value" innerRadius={58} outerRadius={78} paddingAngle={3}>{categoryData.map((_, i)=><Cell key={i} fill={['#16795a','#79a693','#d9aa62','#263f46','#cddbd6'][i%5]}/>)}</Pie><Tooltip formatter={(v)=>money(Number(v))}/></PieChart></ResponsiveContainer></div><div className="legend">{categoryData.slice(0,4).map((d,i)=><span key={d.name}><i style={{background:['#16795a','#79a693','#d9aa62','#263f46'][i]}}/><b>{d.name}</b><em>{money(d.value)}</em></span>)}</div></div></section>
      <section className="panel transactions-panel"><div className="panel-head"><div><span>RECENT ACTIVITY</span><h2>Transactions</h2></div><button onClick={() => window.location.href='/app/transactions'}>View all</button></div><TransactionList transactions={p.transactions.slice(0,5)} /></section>
      <section className="panel insights"><div className="panel-head"><div><span>FINORA INSIGHT</span><h2>Built for your next move</h2></div><Lightbulb size={18}/></div><div className="insight-feature"><b>Your savings rate is strong</b><p>You saved {Math.round(savings/income*100)}% of income this month. Increasing it by 5% could add {money(income*0.05)} to your yearly savings.</p><button onClick={() => window.location.href='/app/advanced'}>Explore what-if <ChevronRight size={14}/></button></div></section>
    </div>
  </>;
}

function TransactionList({ transactions, onEdit, onDelete }: { transactions: Transaction[]; onEdit?: (t: Transaction)=>void; onDelete?: (id:string)=>void }) {
  return <div className="transaction-list">{transactions.length === 0 && <div className="empty-state">No transactions match these filters.</div>} {transactions.map(t => <div className="transaction-row" key={t.id}><div className={`transaction-icon ${t.type}`}>{t.type === 'income' ? <TrendingUp size={17}/> : <ArrowLeftRight size={17}/>}</div><div className="transaction-name"><b>{t.title}</b><small>{t.category} · {t.payment}</small></div><div className="transaction-date">{new Date(`${t.date}T12:00:00`).toLocaleDateString('en-IN',{day:'2-digit',month:'short'})}</div><strong className={t.type}>{t.type === 'income'?'+':'−'}{money(t.amount)}</strong>{onEdit && <div className="row-actions"><button aria-label={`Edit ${t.title}`} onClick={()=>onEdit(t)}><Pencil size={15}/></button><button aria-label={`Delete ${t.title}`} onClick={()=>onDelete?.(t.id)}><Trash2 size={15}/></button></div>}</div>)}</div>;
}

function TransactionsPage(p: AppData) {
  const [query,setQuery]=useState('');
  const [type,setType]=useState('all');
  const [category,setCategory]=useState('all');
  const [dateFrom,setDateFrom]=useState('');
  const [dateTo,setDateTo]=useState('');
  const [editing,setEditing]=useState<Transaction|null>(null);
  const [open,setOpen]=useState(false);
  const [formError,setFormError]=useState('');
  const filtered=p.transactions.filter(t=>
    (type==='all'||t.type===type)&&
    (category==='all'||t.category===category)&&
    (!dateFrom||t.date>=dateFrom)&&
    (!dateTo||t.date<=dateTo)&&
    (`${t.title} ${t.notes} ${t.category}`).toLowerCase().includes(query.toLowerCase())
  ).sort((a,b)=>b.date.localeCompare(a.date));
  const clearFilters=()=>{setQuery('');setType('all');setCategory('all');setDateFrom('');setDateTo('')};
  const deleteTransaction=(id:string)=>{
    const transaction=p.transactions.find(item=>item.id===id);
    if(transaction&&confirm(`Delete "${transaction.title}"? This cannot be undone.`))p.setTransactions(p.transactions.filter(item=>item.id!==id));
  };
  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const d=new FormData(e.currentTarget);
    const amount=Number(d.get('amount'));
    const title=String(d.get('title')||'').trim();
    if(!title||!Number.isFinite(amount)||amount<=0){setFormError('Enter a description and an amount greater than zero.');return}
    const item={id:editing?.id||crypto.randomUUID(),type:String(d.get('type')) as 'income'|'expense',title,amount,category:String(d.get('category')),date:String(d.get('date')),payment:String(d.get('payment')),notes:String(d.get('notes')||'').trim()};
    p.setTransactions(editing?[...p.transactions.map(t=>t.id===editing.id?item:t)]:[item,...p.transactions]);
    setOpen(false);setEditing(null);setFormError('');
  };
  return <>
    <PageTitle eyebrow="MONEY MOVEMENTS" title="Transactions" action={<button className="button button-dark" onClick={()=>{setEditing(null);setFormError('');setOpen(true)}}><Plus size={16}/> Add transaction</button>} />
    <section className="panel transaction-page"><div className="filter-bar">
      <div className="filter-search"><Search size={15}/><input aria-label="Search transactions" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search transactions"/></div>
      <select aria-label="Filter by transaction type" value={type} onChange={e=>setType(e.target.value)}><option value="all">All types</option><option value="income">Income</option><option value="expense">Expense</option></select>
      <select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
      <label className="date-filter">From<input aria-label="Filter from date" type="date" value={dateFrom} max={dateTo||undefined} onChange={e=>setDateFrom(e.target.value)}/></label>
      <label className="date-filter">To<input aria-label="Filter to date" type="date" value={dateTo} min={dateFrom||undefined} onChange={e=>setDateTo(e.target.value)}/></label>
      <button className="clear-filters" onClick={clearFilters}>Clear filters</button>
    </div><TransactionList transactions={filtered} onEdit={t=>{setEditing(t);setFormError('');setOpen(true)}} onDelete={deleteTransaction}/></section>
    {open&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false)}}><form className="modal" onSubmit={submit}><div className="modal-head"><div><span>{editing?'EDIT':'NEW'} ENTRY</span><h2>{editing?'Edit transaction':'Add transaction'}</h2></div><button type="button" onClick={()=>setOpen(false)}><X size={18}/></button></div><div className="form-grid"><label>Type<select name="type" defaultValue={editing?.type||'expense'}><option value="expense">Expense</option><option value="income">Income</option></select></label><label>Amount (₹)<input name="amount" type="number" min="1" required defaultValue={editing?.amount}/></label><label>Title<input name="title" required defaultValue={editing?.title} placeholder="e.g. Grocery shopping"/></label><label>Category<select name="category" defaultValue={editing?.category||'Food'}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Date<input name="date" type="date" required defaultValue={editing?.date||localDateKey()}/></label><label>Payment method<select name="payment" defaultValue={editing?.payment||'UPI'}><option>UPI</option><option>Cash</option><option>Bank</option><option>Credit card</option><option>Debit card</option></select></label><label className="full">Notes<textarea name="notes" defaultValue={editing?.notes} placeholder="Optional description"/></label></div>{formError&&<div className="form-error">{formError}</div>}<div className="modal-actions"><button type="button" className="button button-light" onClick={()=>setOpen(false)}>Cancel</button><button className="button button-dark" type="submit">{editing?'Save changes':'Add transaction'}</button></div></form></div>}
  </>;
}

function BudgetsPage(p: AppData) {
  const [category,setCategory]=useState('Food');const [limit,setLimit]=useState('');
  const monthTransactions=currentMonthTransactions(p.transactions);
  const income=monthTransactions.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const expenses=monthTransactions.filter(t=>t.type==='expense');
  const spent=(cat:string)=>expenses.filter(t=>t.category===cat).reduce((a,t)=>a+t.amount,0);
  const budgetAlerts=p.budgets.map(b=>({category:b.category,limit:b.limit,amount:spent(b.category),ratio:b.limit>0?spent(b.category)/b.limit:0})).filter(b=>b.ratio>=.8);
  const totalSpent=expenses.reduce((a,t)=>a+t.amount,0);
  const add=(e:FormEvent)=>{e.preventDefault();if(!Number(limit)||Number(limit)<=0)return;p.setBudgets([...p.budgets.filter(b=>b.category!==category),{category,limit:Number(limit)}]);setLimit('')};
  return <><PageTitle eyebrow="MONTHLY PLAN" title="Budget planner" action={<span className="month-chip">{new Date(`${localDateKey().slice(0,7)}-01T12:00:00`).toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</span>}/><div className="budget-summary"><Stat label="Monthly income" value={money(income)} tone="navy"/><Stat label="Budgeted" value={money(p.budgets.reduce((a,b)=>a+b.limit,0))}/><Stat label="Spent this month" value={money(totalSpent)}/><Stat label="Remaining" value={money(p.budgets.reduce((a,b)=>a+b.limit,0)-totalSpent)} tone="gold"/></div>
    {budgetAlerts.length>0&&<div className="budget-alerts" role="status"><TriangleAlert size={18}/><div><b>Budget alert · spending has reached 80% or more</b><span>{budgetAlerts.map(b=>`${b.category}: ${Math.floor(b.ratio*100)}% used`).join(' · ')}</span></div></div>}
    <div className="two-col"><section className="panel"><div className="panel-head"><div><span>CATEGORY LIMITS</span><h2>Actual vs planned</h2></div></div><div className="budget-list">{p.budgets.map(b=>{const s=spent(b.category);const pct=Math.min(s/b.limit*100,100);return <div className="budget-row" key={b.category}><div><b>{b.category}</b><span>{money(s)} of {money(b.limit)}</span></div><div className="progress"><i className={s>=b.limit?'over':s/b.limit>=.8?'near-limit':''} style={{width:`${pct}%`}}/></div><strong className={s>=b.limit?'danger':s/b.limit>=.8?'warning-text':''}>{Math.round(s/b.limit*100)}%</strong></div>})}</div></section><section className="panel"><div className="panel-head"><div><span>ADD OR EDIT</span><h2>Category budget</h2></div></div><form className="compact-form" onSubmit={add}><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Monthly limit (₹)<input type="number" min="1" value={limit} onChange={e=>setLimit(e.target.value)} required placeholder="12000"/></label><button className="button button-dark" type="submit">Save budget</button></form><div className="rule-card"><span>50 / 30 / 20 RULE</span><div><p><b>Needs</b><strong>{money(income*.5)}</strong></p><p><b>Wants</b><strong>{money(income*.3)}</strong></p><p><b>Savings</b><strong>{money(income*.2)}</strong></p></div></div></section></div></>;
}

function GoalsPage(p: AppData) {
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState<Goal|null>(null);
  const [contributionGoal,setContributionGoal]=useState<Goal|null>(null);
  const [activityGoal,setActivityGoal]=useState<Goal|null>(null);
  const [contributionError,setContributionError]=useState('');
  const [simGoalId,setSimGoalId]=useState(p.goals[0]?.id||'');
  const [simMonthly,setSimMonthly]=useState(5000);
  const [simMonths,setSimMonths]=useState(12);
  const simulatedGoal=p.goals.find(goal=>goal.id===simGoalId)||p.goals[0];

  useEffect(()=>{
    setSimMonthly(simulatedGoal?.monthlyContribution||5000);
  },[simulatedGoal?.id]);

  const simRemaining=simulatedGoal?Math.max(simulatedGoal.target-simulatedGoal.saved,0):0;
  const projectedSaved=simulatedGoal?simulatedGoal.saved+simMonthly*simMonths:0;
  const projectedProgress=simulatedGoal?.target?Math.min(projectedSaved/simulatedGoal.target*100,100):0;
  const monthsToTarget=simRemaining===0?0:simMonthly>0?Math.ceil(simRemaining/simMonthly):null;
  const projectedDate=monthsToTarget&&monthsToTarget>0
    ?(()=>{const date=new Date();date.setMonth(date.getMonth()+monthsToTarget);return date.toLocaleDateString('en-IN',{month:'short',year:'numeric'})})()
    :null;
  const totalGoalSaved=p.goals.reduce((total,goal)=>total+goal.saved,0);
  const totalGoalTarget=p.goals.reduce((total,goal)=>total+goal.target,0);
  const completedGoals=p.goals.filter(goal=>goal.saved>=goal.target).length;
  const totalGoalProgress=totalGoalTarget?Math.min(totalGoalSaved/totalGoalTarget*100,100):0;

  const save=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget);
    const target=Number(data.get('target'));
    const saved=editing?.saved||0;
    if(!Number.isFinite(target)||target<1||target<saved)return;
    const monthlyContribution=Number(data.get('monthlyContribution'))||0;
    const goal:Goal={
      id:editing?.id||crypto.randomUUID(),
      name:String(data.get('name')).trim(),
      target,
      saved,
      date:String(data.get('date')),
      monthlyContribution:monthlyContribution>0?monthlyContribution:undefined,
      contributions:editing?.contributions||[],
    };
    p.setGoals(editing?p.goals.map(item=>item.id===goal.id?goal:item):[goal,...p.goals]);
    setOpen(false);
    setEditing(null);
  };

  const addContribution=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if(!contributionGoal)return;
    const data=new FormData(e.currentTarget);
    const amount=Number(data.get('amount'));
    const remaining=Math.max(contributionGoal.target-contributionGoal.saved,0);
    if(!Number.isFinite(amount)||amount<=0){setContributionError('Enter an amount greater than zero.');return}
    if(amount>remaining){setContributionError(`You can add up to ${money(remaining)} to reach this goal.`);return}
    const contribution:Contribution={
      id:crypto.randomUUID(),
      amount,
      date:String(data.get('date')),
      note:String(data.get('note')||'').trim(),
    };
    p.setGoals(p.goals.map(goal=>goal.id===contributionGoal.id
      ?{...goal,saved:goal.saved+amount,contributions:[contribution,...(goal.contributions||[])]}
      :goal));
    setContributionGoal(null);
    setContributionError('');
  };

  const estimatedCompletion=(goal:Goal)=>{
    if(!goal.monthlyContribution||goal.saved>=goal.target)return null;
    const months=Math.ceil((goal.target-goal.saved)/goal.monthlyContribution);
    const date=new Date();
    date.setMonth(date.getMonth()+months);
    return date.toLocaleDateString('en-IN',{month:'short',year:'numeric'});
  };

  return <>
    <PageTitle eyebrow="FUTURE YOU" title="Savings goals" action={<button className="button button-dark" onClick={()=>{setEditing(null);setOpen(true)}}><Plus size={16}/> New goal</button>}/>
    <div className="goal-tools-grid">
      <section className="panel goal-simulator" id="goal-simulator">
        <div className="panel-head"><div><span>WHAT-IF SIMULATOR</span><h2>Explore a monthly savings plan</h2></div><Sparkles size={17}/></div>
        {simulatedGoal?<div className="goal-simulator-content">
          <label className="simulator-goal-select">Goal to simulate
            <select value={simulatedGoal.id} onChange={event=>setSimGoalId(event.target.value)}>{p.goals.map(goal=><option key={goal.id} value={goal.id}>{goal.name}</option>)}</select>
          </label>
          <div className="simulator-controls">
            <label>Monthly contribution <b>{money(simMonthly)}</b>
              <input aria-label="Monthly contribution amount" type="range" min="0" max="100000" step="500" value={Math.min(simMonthly,100000)} onChange={event=>setSimMonthly(Number(event.target.value))}/>
              <input aria-label="Monthly contribution amount in rupees" type="number" min="0" step="1" value={simMonthly} onChange={event=>setSimMonthly(Math.max(0,Number(event.target.value)||0))}/>
            </label>
            <label>Projection period <b>{simMonths} months</b>
              <input aria-label="Projection period in months" type="range" min="1" max="60" step="1" value={simMonths} onChange={event=>setSimMonths(Number(event.target.value))}/>
            </label>
          </div>
          <div className="simulator-result">
            <div><small>PROJECTED SAVED</small><strong>{money(projectedSaved)}</strong><span>in {simMonths} months</span></div>
            <div><small>GOAL PROGRESS</small><strong>{Math.round(projectedProgress)}%</strong><span>{projectedDate?`Target reached around ${projectedDate}`:monthsToTarget===0?'Already reached':'Set an amount to estimate'}</span></div>
          </div>
          <div className="progress simulator-progress"><i style={{width:`${projectedProgress}%`}}/></div>
          <small className="simulator-disclaimer">Illustrative estimate assumes the same contribution every month; it does not change your saved goal.</small>
        </div>:<div className="goal-tools-empty">Create a savings goal to use the simulator.</div>}
      </section>
      <section className="panel goal-overview">
        <div className="panel-head"><div><span>GOAL OVERVIEW</span><h2>Saved vs remaining</h2></div></div>
        {p.goals.length>0?<>
          <div className="goal-overview-stats">
            <div><small>TOTAL SAVED</small><strong>{money(totalGoalSaved)}</strong><span>Across {p.goals.length} {p.goals.length===1?'goal':'goals'}</span></div>
            <div><small>COMBINED TARGET</small><strong>{money(totalGoalTarget)}</strong><span>{Math.round(totalGoalProgress)}% overall progress</span></div>
            <div><small>GOALS REACHED</small><strong>{completedGoals}<em> / {p.goals.length}</em></strong><span>Keep building momentum</span></div>
          </div>
          <div className="goal-overview-chart"><ResponsiveContainer width="100%" height={Math.max(190,p.goals.length*54)}>
            <BarChart data={p.goals.map(goal=>({name:goal.name,saved:Math.min(goal.saved,goal.target),remaining:Math.max(goal.target-goal.saved,0)}))} layout="vertical" margin={{top:8,right:14,bottom:8,left:0}} barCategoryGap="28%">
              <defs>
                <linearGradient id="goal-saved-fill" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#13825f"/><stop offset="100%" stopColor="#5db894"/></linearGradient>
                <linearGradient id="goal-remaining-fill" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#edf4f0"/><stop offset="100%" stopColor="#f5f7f5"/></linearGradient>
              </defs>
              <CartesianGrid stroke="#eef1ef" strokeDasharray="3 5" horizontal={false}/>
              <XAxis type="number" tickFormatter={value=>shortMoney(Number(value))} tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#777'}}/>
              <YAxis type="category" dataKey="name" width={108} tickLine={false} axisLine={false} tick={{fontSize:10,fill:'#444'}}/>
              <Tooltip formatter={(value)=>money(Number(value))} contentStyle={{border:'1px solid #e5e7eb',borderRadius:8,fontSize:11,boxShadow:'0 4px 16px rgba(0,0,0,.08)'}}/>
              <Bar dataKey="saved" name="Saved" stackId="goal" fill="url(#goal-saved-fill)" radius={[7,0,0,7]}/>
              <Bar dataKey="remaining" name="Remaining" stackId="goal" fill="url(#goal-remaining-fill)" radius={[0,7,7,0]}/>
            </BarChart>
          </ResponsiveContainer></div>
        </>:<div className="goal-tools-empty">Your goals will appear here.</div>}
        <div className="goal-chart-legend"><span><i/>Saved</span><span><i/>Remaining</span></div>
      </section>
    </div>
    <div className="goals-grid">
      {p.goals.map(goal=>{
        const pct=goal.target>0?Math.min(goal.saved/goal.target*100,100):0;
        const complete=goal.saved>=goal.target;
        const estimate=estimatedCompletion(goal);
        return <article className="goal-card" key={goal.id}>
          <div className="goal-top">
            <span>{goal.name}</span>
            <div className="row-actions">
              <button aria-label={`Edit ${goal.name}`} title="Edit goal" onClick={()=>{setEditing(goal);setOpen(true)}}><Pencil size={15}/></button>
              <button aria-label={`Delete ${goal.name}`} title="Delete goal" onClick={()=>{if(confirm(`Delete "${goal.name}" and its contribution history?`))p.setGoals(p.goals.filter(item=>item.id!==goal.id))}}><Trash2 size={15}/></button>
            </div>
          </div>
          <div className="goal-progress">
            <div className="goal-ring" style={{background:`conic-gradient(#16795a ${pct}%, #e7ece9 0)`}}><b>{Math.round(pct)}%</b></div>
            <div><small>SAVED</small><strong>{money(goal.saved)}</strong><span>of {money(goal.target)}</span></div>
          </div>
          <div className="goal-details">
            {goal.monthlyContribution ? <span>Monthly plan <b>{money(goal.monthlyContribution)}</b></span> : <span>No monthly plan set</span>}
            {estimate&&<span>Estimated finish <b>{estimate}</b></span>}
            {complete&&<span className="goal-complete"><Check size={13}/> Goal reached</span>}
          </div>
          <div className="goal-footer">
            <span>Target <b>{new Date(`${goal.date}T00:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</b></span>
            <div>
              {(goal.contributions||[]).length>0&&<button onClick={()=>setActivityGoal(goal)}>Activity</button>}
              {!complete&&<button onClick={()=>{setContributionGoal(goal);setContributionError('')}}>Add money</button>}
            </div>
          </div>
        </article>
      })}
      {p.goals.length===0&&<div className="panel goals-empty"><Target size={22}/><b>No savings goals yet</b><span>Create your first goal and track each contribution.</span></div>}
    </div>
    {open&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setOpen(false);setEditing(null)}}}>
      <form className="modal" onSubmit={save}>
        <div className="modal-head"><div><span>SAVINGS GOAL</span><h2>{editing?'Edit goal':'Create goal'}</h2></div><button type="button" onClick={()=>{setOpen(false);setEditing(null)}}><X size={18}/></button></div>
        <div className="form-grid">
          <label className="full">Goal name<input name="name" required defaultValue={editing?.name} placeholder="Emergency fund"/></label>
          <label>Target amount (₹)<input name="target" type="number" min={Math.max(1,editing?.saved||0)} step="1" required defaultValue={editing?.target}/></label>
          <label>Target date<input name="date" type="date" required defaultValue={editing?.date}/></label>
          <label className="full">Monthly contribution plan (₹)<input name="monthlyContribution" type="number" min="0" step="1" defaultValue={editing?.monthlyContribution||''} placeholder="Optional"/></label>
        </div>
        <div className="modal-actions"><button type="button" className="button button-light" onClick={()=>{setOpen(false);setEditing(null)}}>Cancel</button><button className="button button-dark">Save goal</button></div>
      </form>
    </div>}
    {contributionGoal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setContributionGoal(null)}}>
      <form className="modal" onSubmit={addContribution}>
        <div className="modal-head"><div><span>ADD TO SAVINGS</span><h2>{contributionGoal.name}</h2></div><button type="button" onClick={()=>setContributionGoal(null)}><X size={18}/></button></div>
        <p className="contribution-remaining">Remaining to target <b>{money(contributionGoal.target-contributionGoal.saved)}</b></p>
        <div className="form-grid">
          <label>Amount (₹)<input name="amount" type="number" min="1" max={contributionGoal.target-contributionGoal.saved} step="1" autoFocus required placeholder="5000"/></label>
          <label>Date<input name="date" type="date" defaultValue={new Date().toISOString().slice(0,10)} required/></label>
          <label className="full">Note (optional)<input name="note" maxLength={100} placeholder="e.g. Monthly savings"/></label>
        </div>
        {contributionError&&<div className="form-error">{contributionError}</div>}
        <div className="modal-actions"><button type="button" className="button button-light" onClick={()=>setContributionGoal(null)}>Cancel</button><button className="button button-dark">Add contribution</button></div>
      </form>
    </div>}
    {activityGoal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setActivityGoal(null)}}>
      <div className="modal">
        <div className="modal-head"><div><span>CONTRIBUTION HISTORY</span><h2>{activityGoal.name}</h2></div><button onClick={()=>setActivityGoal(null)}><X size={18}/></button></div>
        <div className="goal-activity-list">{(activityGoal.contributions||[]).map(contribution=><div key={contribution.id}><div><b>{contribution.note||'Savings contribution'}</b><small>{new Date(`${contribution.date}T00:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})}</small></div><strong>+{money(contribution.amount)}</strong></div>)}</div>
        <div className="modal-actions"><button className="button button-dark" onClick={()=>setActivityGoal(null)}>Done</button></div>
      </div>
    </div>}
  </>;
}

const lessons=[
  {title:'Basics of finance',level:'Beginner',count:4,takeaway:'A useful starting point is to know what you earn, what you spend, and what you owe.',question:'Which three figures give a basic snapshot of personal finances?',answers:['Income, spending, and debt','Age, occupation, and bank','Rent, tax, and credit limit'],correct:0,explanation:'Income, expenses, and debts help form a practical picture of cash flow and obligations.'},
  {title:'Budgeting fundamentals',level:'Beginner',count:6,takeaway:'A budget is a flexible plan for directing income, not a restriction on every purchase.',question:'What is the main purpose of a budget?',answers:['To plan how income will be used','To guarantee investment returns','To eliminate every discretionary expense'],correct:0,explanation:'A budget helps you plan spending, saving, and financial priorities using your income.'},
  {title:'Emergency fund',level:'Beginner',count:5,takeaway:'Build a liquid buffer for unexpected costs before taking on risk for longer-term goals.',question:'What is a common emergency fund target?',answers:['One week of expenses','3–6 months of essential expenses','Six years of income'],correct:1,explanation:'A 3–6 month buffer is a common guideline; the right amount depends on income stability and responsibilities.'},
  {title:'Understanding UPI',level:'Beginner',count:4,takeaway:'Never share your UPI PIN or approve a collect request to receive money.',question:'To receive money through UPI, do you need to enter your UPI PIN?',answers:['Yes, for every incoming payment','No, a PIN is not needed to receive money','Only when the sender is unknown'],correct:1,explanation:'A UPI PIN authorizes a debit or payment. Do not enter it to receive funds.'},
  {title:'Banking in India',level:'Beginner',count:5,takeaway:'Understand deposit terms, fees, account statements, and the bank grievance process.',question:'What is the safest source for checking bank charges?',answers:['A message from an unknown number','The bank’s official schedule of charges','A social media comment'],correct:1,explanation:'Use the bank’s official website, account documents, or branch to verify fees.'},
  {title:'Saving consistently',level:'Beginner',count:4,takeaway:'Automating a manageable transfer after payday can make saving more consistent.',question:'When is a practical time to automate a savings transfer?',answers:['After payday, once income arrives','Only at the end of the year','Only when no bills remain'],correct:0,explanation:'Saving soon after income arrives helps make the contribution part of your plan.'},
  {title:'Needs vs wants',level:'Beginner',count:4,takeaway:'Needs support basic living and obligations; wants are flexible and can be adjusted.',question:'Which is most likely a need?',answers:['Essential medicines','A premium streaming plan','An extra gaming accessory'],correct:0,explanation:'Essential healthcare is a basic need; subscriptions and optional accessories are generally flexible wants.'},
  {title:'Tracking expenses',level:'Beginner',count:3,takeaway:'Record purchases regularly and review category totals to spot patterns early.',question:'Why review expenses each week?',answers:['To catch patterns and correct course early','To increase your credit limit','To avoid keeping any records'],correct:0,explanation:'Frequent reviews make it easier to notice recurring charges and spending changes.'},
  {title:'Credit cards',level:'Intermediate',count:5,takeaway:'Paying the full statement balance by the due date generally avoids revolving interest.',question:'What action usually avoids interest on regular card purchases?',answers:['Pay the full statement balance by the due date','Pay only the minimum every month','Use the card for cash withdrawals'],correct:0,explanation:'Paying in full by the due date typically avoids interest on purchases, subject to issuer terms.'},
  {title:'Credit scores',level:'Intermediate',count:5,takeaway:'Pay on time, keep borrowing manageable, and review credit reports for errors.',question:'Which action can support a healthy credit history?',answers:['Paying dues on time','Applying for many loans at once','Ignoring your credit report'],correct:0,explanation:'Timely repayments are an important part of a credit history. Check official reports for accuracy.'},
  {title:'Loans and interest',level:'Intermediate',count:6,takeaway:'Compare the total cost, fees, rate type, and repayment schedule—not only the EMI.',question:'When comparing loans, what should you look beyond?',answers:['Only the advertised EMI','Interest rate, fees, terms, and total repayment','The lender’s logo'],correct:1,explanation:'A low EMI can come from a longer term. Compare fees, interest, and total repayment.'},
  {title:'Inflation',level:'Intermediate',count:4,takeaway:'Inflation reduces purchasing power over time, so compare returns after inflation and costs.',question:'What does inflation generally do to money’s purchasing power?',answers:['Increases it automatically','Reduces it over time','Keeps it unchanged'],correct:1,explanation:'When prices rise, the same amount of money usually buys fewer goods and services.'},
  {title:'Investing fundamentals',level:'Intermediate',count:7,takeaway:'Match investments to time horizon and risk capacity; diversify rather than chase certainty.',question:'What is diversification intended to do?',answers:['Spread exposure across investments','Guarantee a profit','Remove all market risk'],correct:0,explanation:'Diversification can reduce concentration risk, but it does not guarantee returns or eliminate all risk.'},
  {title:'Compound interest',level:'Intermediate',count:4,takeaway:'Compounding means returns can earn returns over time; starting earlier gives more time to grow.',question:'What is compounding?',answers:['Returns earning returns over time','A fixed guaranteed interest rate','A tax charged on savings'],correct:0,explanation:'Compounding occurs when accumulated returns are added to the balance and can generate further returns.'},
  {title:'Tax basics in India',level:'Advanced',count:6,takeaway:'Use official Income Tax Department guidance and verify the applicable tax year and rules.',question:'Where should you verify current income tax rules?',answers:['Official Income Tax Department resources','An anonymous forwarded message','An old social media post'],correct:0,explanation:'Tax provisions change. Check official government resources or seek qualified tax advice.'},
  {title:'Avoiding financial scams',level:'Advanced',count:5,takeaway:'Treat guaranteed high returns, urgency, and requests for OTPs or PINs as warning signs.',question:'What should you do with an unsolicited guaranteed-return offer?',answers:['Send a small test payment','Verify the provider independently and do not share credentials','Share your OTP to confirm identity'],correct:1,explanation:'Verify registration through official channels and never share OTPs, passwords, or PINs.'},
  {title:'Insurance basics',level:'Intermediate',count:5,takeaway:'Insurance is for managing defined risks; read exclusions, waiting periods, and claim terms.',question:'What should you review before choosing insurance?',answers:['Coverage, exclusions, waiting periods, and claim terms','Only the advertisement','Only the premium amount'],correct:0,explanation:'A low premium may come with exclusions or limited cover. Read the policy wording carefully.'},
  {title:'Retirement planning',level:'Advanced',count:6,takeaway:'Set a long-term target, contribute consistently, and review the plan as circumstances change.',question:'Why review a retirement plan periodically?',answers:['Goals, income, and circumstances can change','To time every market movement','To guarantee a fixed return'],correct:0,explanation:'Regular reviews help keep contributions and assumptions aligned with changing needs.'},
] as const;

function AcademyPage() {
  const [progress,setProgress]=useStored<number>('finora-learning',30);
  const [completedLessons,setCompletedLessons]=useStored<string[]>('finora-completed-lessons',[]);
  const [selectedLesson,setSelectedLesson]=useState<typeof lessons[number]|null>(null);
  const [answer,setAnswer]=useState<number|null>(null);
  const [score,setScore]=useState<number|null>(null);
  const submitQuiz=()=>{if(!selectedLesson||answer===null)return;const s=answer===selectedLesson.correct?100:0;setScore(s);if(s===100&&!completedLessons.includes(selectedLesson.title)){setCompletedLessons([...completedLessons,selectedLesson.title]);setProgress(Math.min(progress+Math.ceil(100/lessons.length),100))}};
  const earnedBadges=Math.floor(completedLessons.length/3);
  return <><PageTitle eyebrow="LEARN WITH CONFIDENCE" title="Financial academy" action={<span className="progress-chip">{progress}% complete</span>}/><div className="academy-progress"><div><span>YOUR LEARNING SCORE</span><b>{progress}</b></div><div className="progress"><i style={{width:`${progress}%`}}/></div><span><ShieldCheck size={18}/> {earnedBadges} badge{earnedBadges===1?'':'s'} earned</span></div>
  <section className="savings-guide panel">
    <div className="panel-head"><div><span>PRACTICAL GUIDE</span><h2>Small habits for better savings</h2></div></div>
    <div className="savings-guide-grid">
      <article><span>01</span><div><h3>Pay yourself first</h3><p>Move a fixed amount to savings on salary day before discretionary spending begins.</p></div></article>
      <article><span>02</span><div><h3>Build a safety buffer</h3><p>Start with one month of essential expenses, then gradually work towards 3–6 months.</p></div></article>
      <article><span>03</span><div><h3>Review spending weekly</h3><p>A 10-minute weekly review helps identify repeat charges and non-essential purchases.</p></div></article>
      <article><span>04</span><div><h3>Invest with safeguards</h3><p>Understand risk, diversification and fees. Avoid guaranteed-return claims from unknown sources.</p></div></article>
    </div>
    <div className="trusted-resources">
      <span>TRUSTED ONLINE RESOURCES</span>
      <div>
        <a href="https://www.rbi.org.in/" target="_blank" rel="noreferrer">Reserve Bank of India <ChevronRight size={14}/></a>
        <a href="https://www.sebi.gov.in/investor.html" target="_blank" rel="noreferrer">SEBI Investor Education <ChevronRight size={14}/></a>
        <a href="https://www.npscra.nsdl.co.in/" target="_blank" rel="noreferrer">NPS Trust <ChevronRight size={14}/></a>
        <a href="https://www.incometax.gov.in/" target="_blank" rel="noreferrer">Income Tax India <ChevronRight size={14}/></a>
      </div>
    </div>
  </section>
  <div className="lesson-grid">{lessons.map((lesson,i)=><article className="lesson-card" key={lesson.title}><div className={`lesson-art art-${i%4}`}><span>{i+1}</span></div><div><span className={`level ${lesson.level.toLowerCase()}`}>{lesson.level}</span><h3>{lesson.title}</h3><p>{lesson.count} short lessons · 10 min</p><button onClick={()=>{setSelectedLesson(lesson);setAnswer(null);setScore(null)}}>{completedLessons.includes(lesson.title)?'Review lesson':'Start lesson'} <ChevronRight size={14}/></button></div></article>)}</div>{selectedLesson&&<div className="modal-backdrop"><div className="modal"><div className="modal-head"><div><span>{selectedLesson.level.toUpperCase()} LESSON & QUIZ</span><h2>{selectedLesson.title}</h2></div><button aria-label="Close lesson" onClick={()=>setSelectedLesson(null)}><X size={18}/></button></div><div className="lesson-takeaway"><BookOpen size={17}/><p>{selectedLesson.takeaway}</p></div><p className="quiz-question">{selectedLesson.question}</p>{selectedLesson.answers.map((option,i)=><button key={option} className={`quiz-option ${answer===i?'selected':''}`} onClick={()=>setAnswer(i)}>{option}{answer===i&&<Check size={16}/>}</button>)}{score!==null&&<div className={score===100?'quiz-result good':'quiz-result'}><b>{score===100?'Correct!':'Not quite.'}</b><p>{selectedLesson.explanation}</p></div>}<div className="modal-actions"><button className="button button-light" onClick={()=>setSelectedLesson(null)}>Close</button><button className="button button-dark" onClick={submitQuiz} disabled={answer===null}>{score===100?'Completed':'Check answer'}</button></div></div></div>}</>;
}

function CalculatorsPage() {
  const [kind,setKind]=useState('SIP');
  const [a,setA]=useState('10000');const [r,setR]=useState('12');const [y,setY]=useState('10');
  const principal=Number(a)||0, rate=Number(r)||0, years=Number(y)||0;
  let result=0, formula='', explanation='';
  if(kind==='SIP'){const monthlyRate=rate/100/12;result=principal*((Math.pow(1+monthlyRate,years*12)-1)/monthlyRate)*(1+monthlyRate);formula='A = P × (((1 + i)^n − 1) / i) × (1 + i)';explanation='Monthly investment, compounded monthly.'}
  if(kind==='Personal savings'){const monthlyRate=rate/100/12;result=principal*((Math.pow(1+monthlyRate,years*12)-1)/monthlyRate)*(1+monthlyRate);formula='Future value of regular monthly savings';explanation='Assumes monthly deposits at the selected annual return.'}
  if(kind==='Compound interest'){result=principal*Math.pow(1+rate/100,years);formula='A = P × (1 + r)^t';explanation='Interest is added to principal each year.'}
  if(kind==='Simple interest'){result=principal*(1+rate/100*years);formula='A = P × (1 + rt)';explanation='Interest is calculated only on the original principal.'}
  if(kind==='Loan EMI'||kind==='Home loan'){const mr=rate/100/12,n=years*12;result=n?principal*mr*Math.pow(1+mr,n)/(Math.pow(1+mr,n)-1):0;formula='EMI = P × r × (1+r)^n / ((1+r)^n − 1)';explanation='Monthly repayment for a reducing-balance loan.'}
  if(kind==='FD maturity'){result=principal*Math.pow(1+rate/100/4,4*years);formula='A = P × (1 + r/4)^(4t)';explanation='Assumes quarterly compounding.'}
  if(kind==='Emergency fund'){result=principal*years;formula='Fund = monthly essentials × months';explanation='Typical target is 3–6 months of essential expenses.'}
  if(kind==='Monthly budget'){result=principal;formula='Needs 50% · Wants 30% · Savings 20%';explanation=`Needs ${money(principal*.5)} · Wants ${money(principal*.3)} · Savings ${money(principal*.2)}`}
  if(kind==='50/30/20'){return <><PageTitle eyebrow="FAST PLANNER" title="Financial calculators"/><div className="calculator-layout"><div className="panel calculator-panel"><div className="calc-tabs">{['50/30/20','Monthly budget','SIP','Compound interest','Simple interest','Loan EMI','FD maturity','Emergency fund'].map(k=><button key={k} className={kind===k?'active':''} onClick={()=>setKind(k)}>{k}</button>)}</div><div className="form-grid"><label>Monthly income (₹)<input type="number" value={a} onChange={e=>setA(e.target.value)}/></label></div></div><div className="panel calc-result"><span>RECOMMENDED SPLIT</span><div className="split-row"><p><small>Needs · 50%</small><strong>{money(Number(a)*.5)}</strong></p><p><small>Wants · 30%</small><strong>{money(Number(a)*.3)}</strong></p><p><small>Savings · 20%</small><strong>{money(Number(a)*.2)}</strong></p></div></div></div></>}
  return <><PageTitle eyebrow="PLAN WITH NUMBERS" title="Financial calculators"/><div className="calculator-layout"><div className="panel calculator-panel"><div className="calc-tabs">{['Monthly budget','SIP','Compound interest','Simple interest','Loan EMI','Home loan','Personal savings','Emergency fund','FD maturity','50/30/20'].map(k=><button key={k} className={kind===k?'active':''} onClick={()=>setKind(k)}>{k}</button>)}</div><div className="form-grid"><label>{kind==='Emergency fund'?'Monthly essentials (₹)':'Principal / monthly amount (₹)'}<input type="number" min="0" value={a} onChange={e=>setA(e.target.value)}/></label><label>{kind==='Emergency fund'?'Target months':'Annual interest rate (%)'}<input type="number" min="0" step="0.1" value={r} onChange={e=>setR(e.target.value)} disabled={kind==='Emergency fund'}/></label><label>{kind==='Emergency fund'?'Not used':'Time period (years)'}<input type="number" min="0" value={kind==='Emergency fund'?y:'10'} onChange={e=>setY(e.target.value)} disabled={kind==='Emergency fund'}/></label>{kind==='Emergency fund'&&<label>Months<input type="number" min="1" value={y} onChange={e=>setY(e.target.value)} /></label>}</div></div><div className="panel calc-result"><span>CALCULATED RESULT</span><strong>{money(result)}</strong><div className="formula"><small>FORMULA</small><code>{formula}</code><p>{explanation}</p></div></div></div></>;
}

function BillsPage(p: AppData) {
  const [open,setOpen]=useState(false);const [editing,setEditing]=useState<Bill|null>(null);
  const billReminders=p.bills.filter(bill=>!bill.paid).map(bill=>({...bill,days:daysUntil(bill.due)})).filter(bill=>bill.days<=7).sort((a,b)=>a.days-b.days);
  const save=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const d=new FormData(e.currentTarget);const b={id:editing?.id||crypto.randomUUID(),name:String(d.get('name')),amount:Number(d.get('amount')),due:String(d.get('due')),paid:editing?.paid||false,category:String(d.get('category'))};p.setBills(editing?p.bills.map(x=>x.id===b.id?b:x):[b,...p.bills]);setOpen(false);setEditing(null)};
  return <><PageTitle eyebrow="COMING UP" title="Bills & recurring" action={<button className="button button-dark" onClick={()=>{setEditing(null);setOpen(true)}}><Plus size={16}/> Add bill</button>}/><div className="bill-summary"><Stat label="Monthly recurring" value={money(p.bills.reduce((a,b)=>a+b.amount,0))}/><Stat label="Due this month" value={money(p.bills.filter(b=>!b.paid).reduce((a,b)=>a+b.amount,0))} tone="gold"/><Stat label="Paid" value={money(p.bills.filter(b=>b.paid).reduce((a,b)=>a+b.amount,0))} tone="navy"/></div>
  {billReminders.length>0&&<section className="bill-reminders" aria-label="Upcoming bill reminders"><div><CalendarDays size={17}/><b>Upcoming bill reminders</b></div>{billReminders.map(bill=><span key={bill.id} className={bill.days<0?'overdue':''}>{bill.days<0?`${bill.name} overdue by ${Math.abs(bill.days)}d`:bill.days===0?`${bill.name} is due today`:`${bill.name} due in ${bill.days}d`} · {money(bill.amount)}</span>)}</section>}
  <section className="panel bills-panel"><div className="bill-list">{p.bills.map(b=><div className="bill-row" key={b.id}><button aria-label={`${b.paid?'Mark unpaid':'Mark paid'}: ${b.name}`} className={`check ${b.paid?'checked':''}`} onClick={()=>p.setBills(p.bills.map(x=>x.id===b.id?{...x,paid:!x.paid}:x))}>{b.paid&&<Check size={14}/>}</button><div className="bill-name"><b>{b.name}</b><small>{b.category}</small></div><div className="bill-date"><small>DUE</small><b>{new Date(`${b.due}T12:00:00`).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</b></div><strong>{money(b.amount)}</strong><div className="row-actions"><button aria-label={`Edit ${b.name}`} onClick={()=>{setEditing(b);setOpen(true)}}><Pencil size={15}/></button><button aria-label={`Delete ${b.name}`} onClick={()=>{if(confirm(`Delete "${b.name}"?`))p.setBills(p.bills.filter(x=>x.id!==b.id))}}><Trash2 size={15}/></button></div></div>)}</div></section>{open&&<div className="modal-backdrop"><form className="modal" onSubmit={save}><div className="modal-head"><div><span>RECURRING PAYMENT</span><h2>{editing?'Edit bill':'Add bill'}</h2></div><button type="button" onClick={()=>setOpen(false)}><X size={18}/></button></div><div className="form-grid"><label className="full">Bill name<input name="name" required defaultValue={editing?.name} placeholder="Electricity"/></label><label>Amount (₹)<input name="amount" type="number" min="1" required defaultValue={editing?.amount}/></label><label>Due date<input name="due" type="date" required defaultValue={editing?.due}/></label><label className="full">Category<select name="category" defaultValue={editing?.category||'Utilities'}><option>Utilities</option><option>Rent</option><option>Internet</option><option>Subscriptions</option><option>Insurance</option><option>Other</option></select></label></div><div className="modal-actions"><button type="button" className="button button-light" onClick={()=>setOpen(false)}>Cancel</button><button className="button button-dark">Save bill</button></div></form></div>}</>;
}

function ReportsPage(p: AppData) {
  const [selectedMonth,setSelectedMonth]=useState(localDateKey().slice(0,7));
  const selectedTransactions=p.transactions.filter(transaction=>transaction.date.slice(0,7)===selectedMonth).sort((a,b)=>a.date.localeCompare(b.date));
  const income=selectedTransactions.filter(t=>t.type==='income').reduce((sum,t)=>sum+t.amount,0);
  const expense=selectedTransactions.filter(t=>t.type==='expense').reduce((sum,t)=>sum+t.amount,0);
  const savings=income-expense;
  const categoryTotals=selectedTransactions.filter(t=>t.type==='expense').reduce<Record<string,number>>((totals,t)=>{totals[t.category]=(totals[t.category]||0)+t.amount;return totals},{});
  const selectedDate=new Date(`${selectedMonth}-01T12:00:00`);
  const reportMonth=selectedDate.toLocaleDateString('en-IN',{month:'long',year:'numeric'});
  const chartData=Array.from({length:6},(_,index)=>{
    const date=new Date();date.setDate(1);date.setMonth(date.getMonth()-5+index);
    const monthKey=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
    const matching=p.transactions.filter(transaction=>transaction.date.slice(0,7)===monthKey);
    return {month:date.toLocaleDateString('en-IN',{month:'short'}),income:matching.filter(t=>t.type==='income').reduce((sum,t)=>sum+t.amount,0),expense:matching.filter(t=>t.type==='expense').reduce((sum,t)=>sum+t.amount,0)};
  });
  const downloadCsv=()=>{
    const escape=(value:string)=>`"${value.replace(/"/g,'""')}"`;
    const rows=['Date,Type,Title,Category,Amount,Payment',...selectedTransactions.map(t=>[t.date,t.type,t.title,t.category,String(t.amount),t.payment].map(escape).join(','))].join('\n');
    const url=URL.createObjectURL(new Blob([rows],{type:'text/csv;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`finora-report-${selectedMonth}.csv`;anchor.click();URL.revokeObjectURL(url);
  };
  const downloadPdf=()=>{
    const doc=new jsPDF();
    const left=16;
    let y=18;
    doc.setFont('helvetica','bold');doc.setFontSize(18);doc.text('FINORA | Monthly financial report',left,y);y+=8;
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text(reportMonth,left,y);y+=7;
    doc.setTextColor(130,90,25);doc.setFont('helvetica','bold');doc.text('DEMO REPORT — sample data unless replaced by your own entries',left,y);y+=9;
    doc.setTextColor(30,30,30);doc.setFont('helvetica','bold');doc.text('Monthly summary',left,y);y+=6;
    doc.setFont('helvetica','normal');
    [`Income: INR ${income.toLocaleString('en-IN')}`,`Expenses: INR ${expense.toLocaleString('en-IN')}`,`Net savings: INR ${savings.toLocaleString('en-IN')}`,`Savings rate: ${income?Math.round(savings/income*100):0}%`].forEach(line=>{doc.text(line,left,y);y+=6});
    y+=3;doc.setFont('helvetica','bold');doc.text('Spending by category',left,y);y+=6;doc.setFont('helvetica','normal');
    const categoriesInMonth=Object.entries(categoryTotals);
    if(categoriesInMonth.length===0){doc.text('No expense entries recorded for this month.',left,y);y+=6}
    categoriesInMonth.forEach(([category,amount])=>{if(y>275){doc.addPage();y=18}doc.text(`${category}: INR ${amount.toLocaleString('en-IN')}`,left,y);y+=6});
    y+=3;doc.setFont('helvetica','bold');doc.text('Transactions',left,y);y+=7;
    doc.setFontSize(9);doc.setFont('helvetica','normal');
    if(selectedTransactions.length===0){doc.text('No transactions recorded for this month.',left,y)}
    selectedTransactions.forEach(transaction=>{
      const line=doc.splitTextToSize(`${transaction.date} | ${transaction.type.toUpperCase()} | ${transaction.category} | ${transaction.title} | INR ${transaction.amount.toLocaleString('en-IN')}`,178);
      if(y+line.length*5>280){doc.addPage();y=18}
      doc.text(line,left,y);y+=line.length*5+2;
    });
    doc.save(`finora-monthly-report-${selectedMonth}.pdf`);
  };
  return <><PageTitle eyebrow="MONTHLY REPORT" title="Reports & analytics" action={<div className="report-actions"><button className="button button-light" onClick={downloadCsv}><Download size={16}/> Export CSV</button><button className="button button-dark" onClick={downloadPdf}><FileDown size={16}/> Download PDF</button></div>}/><div className="report-period"><label htmlFor="report-month">REPORT MONTH</label><input id="report-month" type="month" value={selectedMonth} onChange={event=>setSelectedMonth(event.target.value)}/><span>Report uses only recorded transactions for the selected month.</span></div><div className="stats-grid"><Stat label="Income" value={money(income)} tone="navy"/><Stat label="Expenses" value={money(expense)}/><Stat label="Net savings" value={money(savings)} tone="gold"/><Stat label="Savings rate" value={`${income?Math.round(savings/income*100):0}%`}/></div><div className="two-col"><section className="panel"><div className="panel-head"><div><span>RECORDED TRANSACTIONS</span><h2>Last six months</h2></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height={300}><BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month" axisLine={false} tickLine={false}/><YAxis tickFormatter={v=>shortMoney(v)} axisLine={false} tickLine={false}/><Tooltip formatter={(v)=>money(Number(v))}/><Bar dataKey="income" name="Income" fill="#16795a" radius={[4,4,0,0]}/><Bar dataKey="expense" name="Expenses" fill="#b5c6bf" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div></section><section className="panel"><div className="panel-head"><div><span>{reportMonth.toUpperCase()}</span><h2>Monthly summary</h2></div></div><div className="summary-list"><p><span>Income</span><b>{money(income)}</b></p><p><span>Expenses</span><b>{money(expense)}</b></p><p><span>Savings</span><b>{money(savings)}</b></p><p><span>Savings rate</span><b>{income?Math.round(savings/income*100):0}%</b></p>{Object.entries(categoryTotals).sort((a,b)=>b[1]-a[1]).map(([category,amount])=><p key={category}><span>{category}</span><b>{money(amount)}</b></p>)}</div></section></div></>;
}

function HealthPage(p: AppData) {
  const income=p.transactions.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const expense=p.transactions.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const savingsRate=income?(income-expense)/income:0;
  const budgetLimit=p.budgets.reduce((a,b)=>a+b.limit,0);
  const budgetScore=Math.min(expense/budgetLimit*100,100)<100?90:55;
  const savingsScore=Math.min(Math.max(savingsRate*200,0),100);
  const expenseScore=Math.max(0,100-expense/income*100);
  const goalProgress=p.goals.length?p.goals.reduce((a,g)=>a+Math.min(g.saved/g.target,1),0)/p.goals.length*100:0;
  const score=Math.round(savingsScore*.35+budgetScore*.25+expenseScore*.25+goalProgress*.15);
  const items=[['Savings rate',Math.round(savingsScore),'Build a monthly savings habit'],['Budget management',budgetScore,'Keep category spending within limits'],['Expense control',Math.round(expenseScore),'Watch recurring and variable costs'],['Goal progress',Math.round(goalProgress),'Increase emergency fund contributions']];
  return <><PageTitle eyebrow="EDUCATIONAL ESTIMATE" title="Financial health"/><div className="health-layout"><section className="panel health-score-panel"><span>OVERALL SCORE</span><div className="health-ring" style={{background:`conic-gradient(#16795a ${score*3.6}deg, #e9eeeb 0deg)`}}><div><strong>{score}</strong><small>/100</small></div></div><b>{score>=75?'Strong foundation':score>=50?'Building momentum':'Needs attention'}</b><p>This is a financial wellbeing estimate, not an official credit score or lending decision.</p></section><section className="panel"><div className="panel-head"><div><span>SCORE BREAKDOWN</span><h2>What is shaping your result</h2></div></div><div className="health-breakdown">{items.map(([name,value,tip])=>{const n=Number(value);return <div key={String(name)}><div><b>{name}</b><strong>{n}/100</strong></div><div className="progress"><i style={{width:`${n}%`}}/></div><p>{tip}</p></div>})}</div></section></div><section className="panel recommendations"><div className="panel-head"><div><span>ACTION PLAN</span><h2>Recommended next steps</h2></div></div><div className="recommendation-grid"><article><TrendingUp size={18}/><div><b>Raise your savings rate</b><p>Automate 5% of next month's income into a savings goal.</p></div></article><article><WalletCards size={18}/><div><b>Review category limits</b><p>Adjust budgets for categories that exceeded their plan.</p></div></article><article><ShieldCheck size={18}/><div><b>Grow your emergency fund</b><p>Target 3–6 months of essential monthly expenses.</p></div></article></div></section></>;
}

function AdvancedPage(p: AppData) {
  const [reduce,setReduce]=useState(5000);const [increase,setIncrease]=useState(3000);const [challenge,setChallenge]=useStored<boolean>('finora-challenge',false);
  const income=p.transactions.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const expense=p.transactions.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const essentials=p.transactions.filter(t=>t.type==='expense'&&['Housing','Food','Health','Transport'].includes(t.category)).reduce((a,t)=>a+t.amount,0);
  const monthlySaved=income-expense;
  const newMonthly=monthlySaved+reduce+increase;
  const wants=p.transactions.filter(t=>t.type==='expense'&&['Shopping','Entertainment','Food'].includes(t.category)).reduce((a,t)=>a+t.amount,0);
  const currentEssential=essentials;
  const emergencyGoal=p.goals.find(g=>g.name.toLowerCase().includes('emergency'));
  const emergencyPct=Math.min((emergencyGoal?.saved || 0)/(essentials*6)*100,100);
  return <><PageTitle eyebrow="SMARTER DECISIONS" title="Financial insights"/><div className="advanced-grid"><section className="panel simulator"><div className="panel-head"><div><span>WHAT-IF SIMULATOR</span><h2>Change the next 12 months</h2></div></div><div className="range-control"><label>Reduce monthly expenses <b>{money(reduce)}</b><input type="range" min="0" max="20000" step="500" value={reduce} onChange={e=>setReduce(Number(e.target.value))}/></label><label>Increase monthly savings <b>{money(increase)}</b><input type="range" min="0" max="20000" step="500" value={increase} onChange={e=>setIncrease(Number(e.target.value))}/></label></div><div className="simulation-result"><div><small>MONTHLY SAVINGS</small><strong>{money(newMonthly)}</strong></div><div><small>12-MONTH OUTCOME</small><strong>{money(newMonthly*12)}</strong></div></div></section><section className="panel needs-wants"><div className="panel-head"><div><span>NEEDS VS WANTS</span><h2>Spending mix</h2></div></div><div className="mix-bar"><i style={{width:`${expense?currentEssential/expense*100:0}%`}}/><b>Needs {Math.round(expense?currentEssential/expense*100:0)}%</b></div><div className="mix-bar wants"><i style={{width:`${expense?wants/expense*100:0}%`}}/><b>Wants {Math.round(expense?wants/expense*100:0)}%</b></div><p><Lightbulb size={16}/> Review dining and shopping entries before the next budget cycle.</p></section><section className="panel challenge"><div className="panel-head"><div><span>NO-SPEND CHALLENGE</span><h2>7 days of mindful spending</h2></div></div><div className="challenge-days">{[1,2,3,4,5,6,7].map(d=><button key={d} className={challenge&&d<=3?'done':''} onClick={()=>setChallenge(true)}>{challenge&&d<=3?<Check size={15}/>:d}</button>)}</div><button className="button button-dark" onClick={()=>setChallenge(!challenge)}>{challenge?'Pause challenge':'Start challenge'}</button></section><section className="panel"><div className="panel-head"><div><span>EMERGENCY FUND</span><h2>Safety net planner</h2></div></div><div className="emergency-plan"><div className="goal-ring" style={{background:`conic-gradient(#16795a ${emergencyPct}%, #e7ece9 0)`}}><b>6 mo.</b></div><div><small>RECOMMENDED FUND</small><strong>{money(essentials*6)}</strong><p>Based on {money(essentials)} of essential monthly spending.</p></div></div></section></div></>;
}

function SettingsPage({user,data,reset,onRestore}:{user:FinoraUser;data:Pick<AppData,'transactions'|'goals'|'bills'|'budgets'>;reset:()=>void;onRestore:(backup:FinoraBackup)=>void}) {
  const [currency,setCurrency]=useState('INR');
  const [notifications,setNotifications]=useStored('finora-notifications',true);
  const [backupMessage,setBackupMessage]=useState<{kind:'success'|'error';text:string}|null>(null);
  const backupInput=useRef<HTMLInputElement>(null);
  const resetData=()=>{if(confirm('Reset all FINORA demo data to the original sample?'))reset()};
  const downloadBackup=()=>{
    const backup:FinoraBackup={format:'finora-backup',version:1,createdAt:new Date().toISOString(),...data};
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`finora-backup-${localDateKey()}.json`;anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    setBackupMessage({kind:'success',text:'Backup downloaded. Store it somewhere private and safe.'});
  };
  const restoreFromFile=async(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.currentTarget.files?.[0];
    event.currentTarget.value='';
    if(!file)return;
    if(file.size>10*1024*1024){setBackupMessage({kind:'error',text:'Backup file is too large. Choose a file smaller than 10 MB.'});return}
    try {
      const parsed:unknown=JSON.parse(await file.text());
      if(!isFinoraBackup(parsed)){setBackupMessage({kind:'error',text:'This file is not a valid FINORA backup. No data was changed.'});return}
      if(!confirm('Restore this backup? It will replace your current transactions, goals, bills, and budgets.'))return;
      onRestore(parsed);
      setBackupMessage({kind:'success',text:'Backup restored successfully.'});
    } catch {
      setBackupMessage({kind:'error',text:'Could not read this backup file. Check that it is valid JSON and try again.'});
    }
  };
  const initials=user.name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
  return <><PageTitle eyebrow="YOUR ACCOUNT" title="Profile & settings"/><div className="settings-grid"><section className="panel settings-profile"><div className="profile-avatar">{initials}</div><div><span>LOCAL PROFILE</span><h2>{user.name}</h2><p>{user.email}</p></div><button className="button button-light" onClick={()=>alert('Profile editing is available in this local demo.')}>Edit profile</button></section><section className="panel"><div className="panel-head"><div><span>PREFERENCES</span><h2>Workspace settings</h2></div></div><div className="settings-list"><label><span><b>Currency</b><small>Used for amounts throughout FINORA</small></span><select value={currency} onChange={e=>setCurrency(e.target.value)}><option value="INR">INR — Indian Rupee</option><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option></select></label><label><span><b>Notifications</b><small>Bill and goal reminders</small></span><button className={`toggle ${notifications?'on':''}`} aria-pressed={notifications} onClick={()=>setNotifications(!notifications)}><i/></button></label></div></section><section className="panel settings-data"><div className="panel-head"><div><span>DATA CONTROL</span><h2>Backup, restore & reset</h2></div></div><div className="backup-actions"><div><b>Download a backup</b><p>Save a copy of your transactions, goals, bills, and budgets to a JSON file.</p><button className="button button-light" onClick={downloadBackup}><Download size={15}/> Download backup</button></div><div><b>Restore from a backup</b><p>Choose a FINORA backup file. Restoring replaces the current financial data.</p><input ref={backupInput} className="visually-hidden" type="file" accept=".json,application/json" onChange={restoreFromFile}/><button className="button button-light" onClick={()=>backupInput.current?.click()}><Upload size={15}/> Choose backup</button></div><div><b>Reset demo data</b><p>Restore the original sample transactions, goals, bills, and budgets.</p><button className="button button-danger" onClick={resetData}>Reset demo</button></div></div>{backupMessage&&<div className={`backup-message ${backupMessage.kind}`} role={backupMessage.kind==='error'?'alert':'status'}>{backupMessage.text}<button aria-label="Dismiss message" onClick={()=>setBackupMessage(null)}><X size={14}/></button></div>}<p className="backup-privacy">Backup files contain financial records. Keep them private. FINORA stores data locally in this browser.</p></section></div></>;
}
