import { Home2, Profile2User, Briefcase, Calendar, EmptyWallet, MessageQuestion, Messages2, Notification, type Icon } from 'iconsax-reactjs';

/**
 * Single navigation map for the whole app (side menu on phones, left column on desktop).
 * Icons are Iconsax: Linear for idle items, Bold for the current page.
 * Profile & Settings is reached from the avatar in the header, so it is not in the menu.
 */
export interface NavDestination {
  label: string;
  path: string;
  icon: Icon;
  authOnly?: boolean;
  isActive: (pathname: string) => boolean;
}

const startsWithAny = (pathname: string, prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));

export const NAV = {
  home: {
    label: 'Home',
    path: '/home',
    icon: Home2,
    // Post detail pages belong to the Home feed.
    isActive: (p) => p === '/' || startsWithAny(p, ['/home', '/post', '/posts']),
  },
  creators: {
    label: 'Creators',
    path: '/creators',
    icon: Profile2User,
    isActive: (p) => startsWithAny(p, ['/creators', '/creator', '/explore']),
  },
  opportunities: {
    label: 'Opportunities',
    path: '/projects',
    icon: Briefcase,
    isActive: (p) => startsWithAny(p, ['/projects', '/opportunities']),
  },
  bookings: {
    label: 'Bookings',
    path: '/bookings',
    icon: Calendar,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/bookings', '/booking']),
  },
  wallet: {
    label: 'Wallet',
    path: '/wallet',
    icon: EmptyWallet,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/wallet']),
  },
  messages: {
    label: 'Messages',
    path: '/messages',
    icon: Messages2,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/messages']),
  },
  notifications: {
    label: 'Notifications',
    path: '/notifications',
    icon: Notification,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/notifications']),
  },
  support: {
    label: 'Support',
    path: '/support',
    icon: MessageQuestion,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/support']),
  },
} satisfies Record<string, NavDestination>;

export const PRIMARY_NAV: NavDestination[] = [
  NAV.home,
  NAV.creators,
  NAV.opportunities,
  NAV.bookings,
  NAV.wallet,
];

export const formatBadge = (count: number) => (count > 99 ? '99+' : String(count));
