import { useState, useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AppHeader } from '@/components/layout/MinimalMobileHeader';
import { UnreadContext } from '@/components/layout/unread';
import { AuthProvider, useAuth, api } from '@/contexts/AuthContext';
import { ThemeProvider, useTheme } from '@/contexts/ThemeContext';

import { Login } from '@/pages/auth/Login';
import { Register } from '@/pages/auth/Register';
import { Onboarding } from '@/pages/auth/Onboarding';
import { VerifyEmail } from '@/pages/auth/VerifyEmail';
import { ForgotPassword } from '@/pages/auth/ForgotPassword';
import { ResetPassword } from '@/pages/auth/ResetPassword';
import { Home } from '@/pages/Home';
import { Bookings } from '@/pages/Bookings';
import { BookingDetail } from '@/pages/BookingDetail';
import { Wallet } from '@/pages/Wallet';
import { Messages } from '@/pages/Messages';
import { Notifications } from '@/pages/Notifications';
import { Settings } from '@/pages/Settings';
import { Support } from '@/pages/Support';
import { CreatorProfile } from '@/pages/CreatorProfile';
import { ClientProfile } from '@/pages/ClientProfile';
import { PostDetail } from '@/pages/PostDetail';
import { Creators } from '@/pages/Creators';
import { Projects } from '@/pages/Projects';
import { Legal } from '@/pages/Legal';
import { PrivacyPolicy } from '@/pages/PrivacyPolicy';
import { EmptyState, preloadOfflineImage } from '@/components/shared/EmptyState';
import { Toaster } from '@/components/ui/sonner';
import { usePwaInstall, PwaInstallProvider } from '@/hooks/usePwaInstall';
import { useServiceWorker } from '@/hooks/useServiceWorker';
import { PwaInstallModal } from '@/components/pwa/PwaInstallModal';
import { SplashScreen } from '@/components/ui/spinner';
import './App.css';

// Main App Content Component
function AppContent() {
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const { user, isAuthenticated, isLoading } = useAuth();
  // Must run on every render (before the early returns below) to keep React's hook order stable.
  const { isDark } = useTheme();

  // PWA Service Worker & Install Prompt Controller
  useServiceWorker();
  const { isPromptOpen, modalMode, isIOS, promptInstall, dismissPrompt } = usePwaInstall();

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Preload offline image for when user goes offline
    preloadOfflineImage();
    
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Fetch notification counts
  useEffect(() => {
    if (!isAuthenticated) return;
    
    const fetchCounts = async () => {
      try {
        const [notifRes, msgRes] = await Promise.all([
          api.get('/notifications/unread-count').catch(() => null),
          api.get('/messages/unread-count').catch(() => null)
        ]);
        setUnreadNotifications(notifRes?.data?.data?.unreadCount || 0);
        // Messages API returns { count }, notifications returns { unreadCount }
        const msgCount = msgRes?.data?.data?.count || msgRes?.data?.data?.unreadCount || 0;
        setUnreadMessages(msgCount);
      } catch (error) {
        // Silently fail - don't spam console with server errors
      }
    };
    
    fetchCounts();
    // Poll every 30 seconds while the app is on screen; catch up as soon as it comes back.
    const interval = setInterval(() => {
      if (!document.hidden) fetchCounts();
    }, 30000);
    const onVisible = () => {
      if (!document.hidden) fetchCounts();
    };
    document.addEventListener('visibilitychange', onVisible);
    
    // Listen for messages being marked as read
    const handleMessagesRead = () => {
      fetchCounts();
    };
    window.addEventListener('messagesRead', handleMessagesRead);

    // Listen for notifications being updated or marked as read
    const handleNotificationsUpdated = (e: any) => {
      if (typeof e?.detail?.unreadCount === 'number') {
        setUnreadNotifications(e.detail.unreadCount);
      } else {
        fetchCounts();
      }
    };
    window.addEventListener('notificationsUpdated', handleNotificationsUpdated);
    
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('messagesRead', handleMessagesRead);
      window.removeEventListener('notificationsUpdated', handleNotificationsUpdated);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  
  // Keep currentPath in sync with actual pathname (not full URL with query params)
  useEffect(() => {
    const syncPath = () => setCurrentPath(window.location.pathname);
    // Sync on any navigation event
    window.addEventListener('hashchange', syncPath);
    const originalPushState = window.history.pushState;
    const originalReplaceState = window.history.replaceState;
    window.history.pushState = function(...args) {
      originalPushState.apply(this, args);
      syncPath();
    };
    window.history.replaceState = function(...args) {
      originalReplaceState.apply(this, args);
      syncPath();
    };
    return () => {
      window.removeEventListener('hashchange', syncPath);
      window.history.pushState = originalPushState;
      window.history.replaceState = originalReplaceState;
    };
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    // Only update pathname for routing, ignore query params
    setCurrentPath(window.location.pathname);
    // react-router does not see pushState: let pages that read query params (e.g. /profile?tab=) react.
    window.dispatchEvent(new Event('app:navigate'));
  };

  // Get creator ID from URL for dynamic routing
  const getCreatorFromPath = (path: string) => {
    const match = path.match(/\/creators?\/(.+)/);
    if (match) {
      return match[1];
    }
    return null;
  };

  // Normalize currentPath to remove trailing slash (except for '/')
  const normalizedPath = currentPath.length > 1 && currentPath.endsWith('/')
    ? currentPath.slice(0, -1)
    : currentPath;

  // Show clean lightweight loading while auth state is initializing
  if (isLoading) {
    return (
      <SplashScreen />
    );
  }

  // Auth-only pages (rendered without the main app layout)
  const authRoutes = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/onboarding'];
  const isAuthRoute = authRoutes.some(route => normalizedPath.startsWith(route));

  if (isAuthRoute && !isOnline) {
    return (
      <div className="min-h-[100dvh] bg-[#fafafa] dark:bg-black flex items-center justify-center">
        <EmptyState
          image="/images/offline.png"
          title="You're offline"
          description="Reconnect to continue where you left off."
          actionLabel="Try again"
          onAction={() => window.location.reload()}
        />
      </div>
    );
  }

  if (isAuthRoute) {
    // Auth screens render outside the main layout, so they mount their own Toaster:
    // sign-in, sign-up and reset errors are reported through toasts.
    return (
      <>
        {renderAuthPage()}
        <Toaster theme="light" />
      </>
    );
  }

  function renderAuthPage() {
    switch (true) {
      case normalizedPath === '/login':
        return isAuthenticated ? (user?.isOnboarded === false ? <NavigateToOnboarding /> : <NavigateToHome />) : <Login />;
      case normalizedPath === '/register':
        return isAuthenticated ? (user?.isOnboarded === false ? <NavigateToOnboarding /> : <NavigateToHome />) : <Register />;
      case normalizedPath === '/onboarding':
        return isAuthenticated ? (user?.isOnboarded === false ? <Onboarding /> : <NavigateToHome />) : <Login />;
      case normalizedPath === '/forgot-password':
        return <ForgotPassword />;
      case normalizedPath.startsWith('/reset-password'):
        return <ResetPassword />;
      case normalizedPath.startsWith('/verify-email'):
        return <VerifyEmail />;
      default:
        return <Login />;
    }
  }

  // Redirect authenticated users with genuinely incomplete onboarding to /onboarding
  if (!isLoading && isAuthenticated && user && user.isOnboarded === false && normalizedPath !== '/onboarding') {
    return <NavigateToOnboarding />;
  }

  // Public browsing pages: visible to guests and logged-in users
  const publicBrowsingRoutes = ['/', '/home', '/creators', '/explore', '/projects', '/opportunities', '/legal', '/privacy-policy'];
  const isPublicBrowsingRoute =
    publicBrowsingRoutes.includes(normalizedPath) ||
    normalizedPath.startsWith('/creator/') ||
    normalizedPath.startsWith('/creators/') ||
    normalizedPath.startsWith('/client/') ||
    normalizedPath.startsWith('/post/') ||
    normalizedPath.startsWith('/posts/') ||
    normalizedPath.startsWith('/projects/') ||
    normalizedPath.startsWith('/opportunities/');

  // Protected routes require authentication
  if (!isPublicBrowsingRoute && !isAuthenticated && !isLoading) {
    const targetUrl = window.location.pathname + window.location.search;
    window.location.href = `/login?redirect=${encodeURIComponent(targetUrl)}`;
    return null;
  }

  // Desktop pages that draw the menu in their left column (no menu button needed there).
  const hasDesktopSidebar = (p: string) =>
    ['/', '/home', '/creators', '/projects', '/opportunities', '/bookings', '/wallet', '/messages', '/notifications', '/settings', '/profile', '/support'].includes(p) ||
    /^\/(creators?|clients?|posts?|bookings?|support)\/./.test(p);

  const renderPage = () => {
    if (!isOnline) {
      return (
        <EmptyState
          image="/images/offline.png"
          title="You're offline"
          description="Reconnect to continue where you left off."
          actionLabel="Try again"
          onAction={() => window.location.reload()}
        />
      );
    }

    // A client's profile (what creators see before taking on their work)
    const clientMatch = normalizedPath.match(/^\/client\/([a-f0-9]{24})$/i);
    if (clientMatch) {
      return <ClientProfile clientId={clientMatch[1]} />;
    }

    // Check if it's a creator profile page
    const creatorId = getCreatorFromPath(normalizedPath);
    if (creatorId) {
      return <CreatorProfile creatorId={creatorId} />;
    }

    // Check if it's a dedicated post detail page
    const postMatch = normalizedPath.match(/\/posts?\/(.+)/);
    if (postMatch) {
      return <PostDetail postId={postMatch[1]} />;
    }

    // Check if it's a booking detail page
    const bookingMatch = normalizedPath.match(/\/bookings?\/(.+)/);
    if (bookingMatch) {
      return <BookingDetail bookingId={bookingMatch[1]} />;
    }

    // Help & support: the ticket list, or one ticket by its number
    const supportMatch = normalizedPath.match(/^\/support(?:\/([A-Za-z0-9-]+))?$/);
    if (supportMatch) {
      return <Support ticketId={supportMatch[1]} />;
    }

    // Redirect /explore to /creators
    if (normalizedPath === '/explore' || normalizedPath.startsWith('/explore/')) {
      window.location.replace('/creators' + (window.location.search || ''));
      return null;
    }

    // Redirect obsolete Discover routes cleanly to Home
    if (
      normalizedPath === '/discover' ||
      normalizedPath.startsWith('/discover/')
    ) {
      return <NavigateToHome />;
    }

    // There is no page per opportunity; an old or shared link opens the opportunities list.
    if (/^\/(projects|opportunities)\/./.test(normalizedPath)) {
      return <Projects />;
    }

    switch (normalizedPath) {
      case '/':
      case '/home':
        return <Home />;
      case '/projects':
      case '/opportunities':
        return <Projects />;
      case '/bookings':
        return <Bookings />;
      case '/wallet':
        return <Wallet />;
      case '/messages':
        return <Messages />;
      case '/notifications':
        return <Notifications />;
      case '/settings':
      case '/profile':
        return <Settings />;
      case '/explore':
        window.location.replace('/creators' + (window.location.search || ''));
        return null;
      case '/creators':
        return <Creators />;
      case '/legal':
        return <Legal />;
      case '/privacy-policy':
        return <PrivacyPolicy />;
      default:
        return (
          <EmptyState
            image="/images/error.png"
            title="Page not found"
            description="The page you're looking for doesn't exist or has moved."
            actionLabel="Back to home"
            onAction={() => navigate('/home')}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-black text-gray-900 dark:text-[#e7e9ea] transition-colors duration-150">
      {/* One minimal header on every page (menu, name, avatar). No bottom bar: navigation lives in the side menu. */}
      <UnreadContext.Provider value={{ messages: unreadMessages, notifications: unreadNotifications }}>
        <div className="pt-[env(safe-area-inset-top)]">
          <AppHeader desktopSidebar={isOnline && hasDesktopSidebar(normalizedPath)} />
        </div>

        <main className="min-h-[calc(100vh-56px)] px-3 pt-0 sm:px-4 lg:px-6 lg:pt-4 xl:px-8 pb-[calc(32px+env(safe-area-inset-bottom))]">
          <div className="max-w-7xl mx-auto">
            {renderPage()}
          </div>
        </main>
      </UnreadContext.Provider>
      <PwaInstallModal
        isOpen={isPromptOpen}
        onClose={dismissPrompt}
        onInstall={promptInstall}
        mode={modalMode}
        isIOS={isIOS}
      />
      <Toaster theme={isDark ? 'dark' : 'light'} />
    </div>
  );
}

function NavigateToHome() {
  window.location.href = '/home';
  return null;
}

function NavigateToOnboarding() {
  window.location.href = '/onboarding';
  return null;
}

function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <PwaInstallProvider>
            <AppContent />
          </PwaInstallProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

export default App;
