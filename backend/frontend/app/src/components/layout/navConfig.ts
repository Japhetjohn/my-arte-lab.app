import type { ComponentType } from 'react';
import {
  Home,
  Users,
  Briefcase,
  Calendar,
  Wallet,
  MessageSquare,
  Bell,
  UserCog,
} from 'lucide-react';

/**
 * Single navigation map for the whole app.
 *
 * - PRIMARY_NAV: destinations shown in the desktop sidebar and the mobile bottom bar.
 * - Messages, Notifications and Profile & Settings are global utilities and live
 *   in the top bar (icons + account menu) on every screen size, so each
 *   destination has exactly one home.
 */
export interface NavDestination {
  label: string;
  path: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  authOnly?: boolean;
  isActive: (pathname: string) => boolean;
}

const startsWithAny = (pathname: string, prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));

export const NAV = {
  home: {
    label: 'Home',
    path: '/home',
    icon: Home,
    // Post detail pages belong to the Home feed.
    isActive: (p) => p === '/' || startsWithAny(p, ['/home', '/post', '/posts']),
  },
  creators: {
    label: 'Creators',
    path: '/creators',
    icon: Users,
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
    icon: Wallet,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/wallet']),
  },
  messages: {
    label: 'Messages',
    path: '/messages',
    icon: MessageSquare,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/messages']),
  },
  notifications: {
    label: 'Notifications',
    path: '/notifications',
    icon: Bell,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/notifications']),
  },
  profile: {
    label: 'Profile & Settings',
    path: '/profile',
    icon: UserCog,
    authOnly: true,
    isActive: (p) => startsWithAny(p, ['/profile', '/settings']),
  },
} satisfies Record<string, NavDestination>;

export const PRIMARY_NAV: NavDestination[] = [
  NAV.home,
  NAV.creators,
  NAV.opportunities,
  NAV.bookings,
  NAV.wallet,
];

export const visibleNav = (items: NavDestination[], signedIn: boolean) =>
  items.filter((item) => !item.authOnly || signedIn);

export const formatBadge = (count: number) => (count > 99 ? '99+' : String(count));
