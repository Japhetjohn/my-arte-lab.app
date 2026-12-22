import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Briefcase, Calendar, Chart, EmptyWallet, Gallery, Logout, MessageQuestion, Moon, Verify, Profile2User, ShieldTick, Sun1, type Icon } from 'iconsax-reactjs';
import { PanelLeft } from 'lucide-react';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { Spinner } from '@/components/ui/spinner';
import { AuthLayout } from '@/layouts/AuthLayout';
import { BrandLockup, Wordmark } from '@/components/layout/Wordmark';
import {
  AUTH_ERROR_CLASS, AUTH_FIELD_CLASS, AUTH_FIELD_GROUP_CLASS, AUTH_FORM_CLASS, AUTH_LABEL_CLASS,
  AUTH_PASSWORD_FIELD_CLASS, AUTH_PRIMARY_BUTTON_CLASS
} from '@/components/auth/authFormStyles';
import { cn } from '@/lib/utils';
import { clearSession, dash, errorText, readSession, saveSession } from './api';
import { SupportPage, SupportTicketPage } from './support';
import { BadgesPage } from './badges';
import { ActivityPage, BookingsPage, ContentPage, HealthPage, MoneyPage, OverviewPage, ProjectsPage, UserDetailPage, UsersPage } from './pages';

/*
 * MyArteLab analytics dashboard, at /analystics. Owner-only; read-only except the support desk.
 * Same look as the app: Inter, purple #9747FF, Sendana-style side menu, underlined fields.
 */

const NAV: Array<{ id: string; label: string; icon: Icon }> = [
  { id: 'overview', label: 'Overview', icon: Chart },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'users', label: 'Users', icon: Profile2User },
  { id: 'bookings', label: 'Bookings', icon: Calendar },
  { id: 'projects', label: 'Opportunities', icon: Briefcase },
  { id: 'money', label: 'Money', icon: EmptyWallet },
  { id: 'content', label: 'Content', icon: Gallery },
  { id: 'support', label: 'Support', icon: MessageQuestion },
  { id: 'badges', label: 'Badges', icon: Verify },
  { id: 'health', label: 'Health', icon: ShieldTick }
];

const ROW = 'w-full flex items-center gap-4 h-12 px-3 text-[16px] leading-none text-left transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-[10px] cursor-pointer';
const IDLE = 'text-[#414651] dark:text-[#e7e9ea] hover:text-[#9747FF]';
const ACTIVE = 'text-[#9747FF] font-semibold';

function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '') || 'overview';
  const [pathPart, query = ''] = raw.split('?');
  const [section, id] = pathPart.split('/');
  return { section: NAV.some((n) => n.id === section) ? section : 'overview', id: id || '', params: new URLSearchParams(query), raw };
}

/** The dashboard's own light/dark setting (light by default), separate from the app's. */
const THEME_KEY = 'mal_analytics_theme';
type DashTheme = 'light' | 'dark';
function readTheme(): DashTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
function applyTheme(t: DashTheme) {
  document.documentElement.classList.toggle('dark', t === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#000000' : '#ffffff');
}
function useDashTheme() {
  const [theme, setTheme] = useState<DashTheme>(readTheme);
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}

function ThemeToggle({ theme, onToggle, compact = false }: { theme: DashTheme; onToggle: () => void; compact?: boolean }) {
  const Icon = theme === 'dark' ? Sun1 : Moon;
  const text = theme === 'dark' ? 'Light mode' : 'Dark mode';
  return compact ? (
    <button type="button" onClick={onToggle} aria-label={`Switch to ${text.toLowerCase()}`} className="w-11 h-11 rounded-full inline-flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer">
      <Icon size={20} color="currentColor" variant="Linear" />
    </button>
  ) : (
    <button type="button" onClick={onToggle} className={cn(ROW, IDLE)}>
      <Icon size={20} color="currentColor" variant="Linear" className="shrink-0" />
      <span>{text}</span>
    </button>
  );
}

function useNoIndex() {
  useEffect(() => {
    document.title = 'Analytics · MyArteLab';
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.content = 'noindex, nofollow';
  }, []);
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!email.trim() || !password) return setError('Enter your email and password.');
    setBusy(true);
    setError('');
    try {
      const r = await dash.post('/login', { email: email.trim(), password });
      const d = r.data?.data;
      saveSession(d.token, d.email, d.expiresIn);
      onSignedIn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Analytics"
      subtitle="Sign in with your MyArteLab account. Admins only."
      actions={
        <button type="submit" form="analytics-sign-in" disabled={busy} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {busy ? <Spinner size="sm" variant="white" /> : 'Sign in'}
        </button>
      }
    >
      <form id="analytics-sign-in" onSubmit={submit} className={AUTH_FORM_CLASS} noValidate>
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <label htmlFor="a-email" className={AUTH_LABEL_CLASS}>Email</label>
          <Input id="a-email" type="email" autoComplete="username" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className={AUTH_FIELD_CLASS} aria-invalid={!!error || undefined} />
        </div>
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <label htmlFor="a-password" className={AUTH_LABEL_CLASS}>Password</label>
          <PasswordInput id="a-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={AUTH_PASSWORD_FIELD_CLASS} aria-invalid={!!error || undefined} />
          {error && <p role="alert" className={AUTH_ERROR_CLASS}>{error}</p>}
        </div>
      </form>
    </AuthLayout>
  );
}

function Menu({ current, go, onSignOut, email, theme, onToggleTheme, badges }: { current: string; go: (h: string) => void; onSignOut: () => void; email: string; theme: DashTheme; onToggleTheme: () => void; badges: Record<string, number> }) {
  return (
    <nav aria-label="Analytics menu" className="flex flex-col h-full min-h-0">
      {/* The sections scroll when the screen is short; theme, account and Sign out stay at the bottom. */}
      <ul className="flex-1 min-h-0 overflow-y-auto overscroll-contain grid content-start gap-y-2 -mx-1 px-1">
        {NAV.map(({ id, label, icon: I }) => (
          <li key={id}>
            <button type="button" onClick={() => go(id)} aria-current={current === id ? 'page' : undefined} className={cn(ROW, current === id ? ACTIVE : IDLE)}>
              <I size={20} color="currentColor" variant={current === id ? 'Bold' : 'Linear'} className="shrink-0" />
              <span className="flex-1 min-w-0 truncate">{label}</span>
              {badges[id] > 0 && (
                <span aria-label={`${badges[id]} need a reply`} className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#9747FF] text-white text-[12px] font-semibold leading-[22px] text-center tabular-nums">
                  {badges[id] > 99 ? '99+' : badges[id]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="shrink-0 pt-4 border-t border-black/[0.06] dark:border-[#2f3336] mt-4">
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        <p className="px-3 pt-4 pb-2 text-[13px] text-gray-500 dark:text-[#71767b] truncate">{email}</p>
        <button type="button" onClick={onSignOut} className={cn(ROW, IDLE)}>
          <Logout size={20} color="currentColor" variant="Linear" className="shrink-0" />
          <span>Sign out</span>
        </button>
      </div>
    </nav>
  );
}

function Dashboard({ onSignOut, theme, onToggleTheme }: { onSignOut: () => void; theme: DashTheme; onToggleTheme: () => void }) {
  const [route, setRoute] = useState(parseHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const email = readSession()?.email || '';
  const [badges, setBadges] = useState<Record<string, number>>({});

  // Tickets waiting for a reply, for the Support badge.
  useEffect(() => {
    let live = true;
    const load = () =>
      dash.get('/support', { params: { limit: 1 } })
        .then((r) => { if (live) setBadges({ support: r.data?.data?.counts?.unread || 0 }); })
        .catch(() => {});
    load();
    const id = window.setInterval(load, 60000);
    return () => { live = false; window.clearInterval(id); };
  }, [route.raw]);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (hash: string) => {
    setMenuOpen(false);
    if (`#${hash}` === window.location.hash) setRoute(parseHash());
    else window.location.hash = hash;
  };

  const { section, id, params, raw } = route;
  const page = (() => {
    switch (section) {
      case 'activity': return <ActivityPage go={go} />;
      case 'users': return id ? <UserDetailPage key={id} id={id} go={go} /> : <UsersPage key={raw} go={go} initial={params} />;
      case 'bookings': return <BookingsPage key={raw} go={go} initial={params} />;
      case 'money': return <MoneyPage key={raw} go={go} initial={params} />;
      case 'projects': return <ProjectsPage key={raw} go={go} initial={params} />;
      case 'content': return <ContentPage go={go} />;
      case 'health': return <HealthPage go={go} />;
      case 'badges': return <BadgesPage go={go} />;
      case 'support': return id ? <SupportTicketPage key={id} id={id} go={go} /> : <SupportPage key={raw} go={go} initial={params} />;
      default: return <OverviewPage go={go} />;
    }
  })();

  return (
    <div className="min-h-[100dvh] bg-white dark:bg-black text-[#111827] dark:text-[#e7e9ea]">
      {/* Phone and tablet: the app's header, menu in a drawer. */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/90 dark:bg-black/90 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-3 flex items-center gap-2">
          <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" className="w-11 h-11 rounded-full inline-flex items-center justify-center hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer">
            <PanelLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
          </button>
          <Wordmark className="text-[20px]" />
          <span className="text-[15px] text-gray-500 dark:text-[#71767b]">Analytics</span>
          <span className="ml-auto"><ThemeToggle theme={theme} onToggle={onToggleTheme} compact /></span>
        </div>
      </header>
      <Drawer open={menuOpen} onOpenChange={setMenuOpen} direction="left">
        <DrawerContent className="data-[vaul-drawer-direction=left]:w-[288px] data-[vaul-drawer-direction=left]:max-w-[85vw] data-[vaul-drawer-direction=left]:sm:max-w-[288px] data-[vaul-drawer-direction=left]:border-r-0 h-full rounded-none bg-white dark:bg-black shadow-xl pt-[env(safe-area-inset-top)] pb-[max(16px,env(safe-area-inset-bottom))]">
          <DrawerTitle className="sr-only">Menu</DrawerTitle>
          <DrawerDescription className="sr-only">Go to another section</DrawerDescription>
          <div className="px-7 pt-6 pb-8"><BrandLockup /></div>
          <div className="px-4 flex-1 min-h-0 flex flex-col"><Menu current={section} go={go} onSignOut={onSignOut} email={email} theme={theme} onToggleTheme={onToggleTheme} badges={badges} /></div>
        </DrawerContent>
      </Drawer>

      <div className="max-w-[1400px] mx-auto lg:flex">
        {/* Laptop: fixed side menu like the app's. */}
        <aside className="hidden lg:flex flex-col w-[264px] shrink-0 sticky top-0 h-[100dvh] px-4 py-8">
          <div className="px-3 pb-8"><BrandLockup /><p className="mt-2 text-[14px] text-gray-500 dark:text-[#71767b]">Analytics</p></div>
          <div className="flex-1 min-h-0 flex flex-col"><Menu current={section} go={go} onSignOut={onSignOut} email={email} theme={theme} onToggleTheme={onToggleTheme} badges={badges} /></div>
        </aside>
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-10 pt-6 lg:pt-10 pb-[calc(48px+env(safe-area-inset-bottom))]">
          {page}
        </main>
      </div>
    </div>
  );
}

export default function AnalyticsApp() {
  useNoIndex();
  const { theme, toggle } = useDashTheme();
  const [signedIn, setSignedIn] = useState(() => !!readSession());
  const [checked, setChecked] = useState(false);

  // Confirm a stored session is still valid before showing data.
  useEffect(() => {
    if (!signedIn) return setChecked(true);
    dash.get('/session').catch(() => setSignedIn(false)).finally(() => setChecked(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const out = () => setSignedIn(false);
    window.addEventListener('mal-analytics:signed-out', out);
    return () => window.removeEventListener('mal-analytics:signed-out', out);
  }, []);

  const signOut = () => {
    clearSession();
    setSignedIn(false);
    window.location.hash = '';
  };

  return (
    <>
      {!checked ? (
        <div className="min-h-[100dvh] flex items-center justify-center bg-white dark:bg-black"><Spinner /></div>
      ) : signedIn ? (
        <Dashboard onSignOut={signOut} theme={theme} onToggleTheme={toggle} />
      ) : (
        <SignIn onSignedIn={() => setSignedIn(true)} />
      )}
    </>
  );
}
