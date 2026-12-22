import { useState, useEffect, useCallback } from 'react';
import { RowListSkeleton } from '@/components/ui/skeletons';
import { useNavigate } from 'react-router-dom';
import { api } from '@/contexts/AuthContext';
import { getAvatarUrl } from '@/lib/imageUrl';
import { Spinner } from '@/components/ui/spinner';
import { useSEO } from '@/hooks/useSEO';
import { cn } from '@/lib/utils';
import { AppSidebar } from '@/components/layout/Rail';
import { PushPromptCard } from '@/components/shared/PushNotifications';
import { ActionScreen, ErrorLine } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON } from '@/components/booking/bookingStyles';
import {
  Briefcase,
  Calendar,
  CloseCircle,
  DocumentUpload,
  Heart,
  MessageQuestion,
  MessageText1,
  MoneyRecive,
  MoneySend,
  Notification as BellIcon,
  Star1,
  TickCircle,
  Wallet3,
  type Icon,
  Repeat,
} from 'iconsax-reactjs';

interface NotificationItem {
  _id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  link?: string;
  createdAt: string;
  sender?: { _id: string; firstName?: string; lastName?: string; name?: string; avatar?: string };
}

type Tone = 'brand' | 'good' | 'bad';

/** One clean icon per kind of notification. */
function iconFor(type: string): [Icon, Tone] {
  if (type === 'post_like' || type === 'comment_like') return [Heart, 'brand'];
  if (type === 'post_repost' || type === 'post_quote') return [Repeat, 'brand'];
  if (type.startsWith('post_') || type === 'comment_mention' || type === 'message' || type === 'project_message') return [MessageText1, 'brand'];
  if (type === 'review_received') return [Star1, 'brand'];
  if (type === 'support_reply') return [MessageQuestion, 'brand'];
  if (/(rejected|cancelled|failed|insufficient|unsupported)/.test(type)) return [CloseCircle, 'bad'];
  if (type === 'work_delivered' || type === 'project_delivered') return [DocumentUpload, 'brand'];
  if (type === 'payment_received' || type === 'deposit_credited') return [MoneyRecive, 'good'];
  if (type === 'payment_deducted' || type === 'withdrawal_completed') return [MoneySend, 'brand'];
  if (type === 'counter_proposal') return [Wallet3, 'brand'];
  if (/(accepted|completed|started)/.test(type)) return [TickCircle, 'good'];
  if (type.startsWith('booking')) return [Calendar, 'brand'];
  if (type.startsWith('project')) return [Briefcase, 'brand'];
  return [BellIcon, 'brand'];
}

const TONE_CIRCLE: Record<Tone, string> = {
  brand: 'bg-[#9747FF]/10 text-[#9747FF]',
  good: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  bad: 'bg-red-500/10 text-red-600 dark:text-red-400',
};

/** Old notifications were stored with hash links ("/#/bookings"). */
const normalizeLink = (link: string) => link.replace(/^\/#\//, '/');

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

function groupOf(dateString: string): string {
  const day = startOfDay(new Date(dateString));
  const today = startOfDay(new Date());
  if (day >= today) return 'Today';
  if (day >= today - 86_400_000) return 'Yesterday';
  return 'Earlier';
}

function timeLabel(dateString: string): string {
  const date = new Date(dateString);
  const mins = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)}h`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function Notifications() {
  useSEO({ title: 'Notifications', noindex: true });
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [isClearOpen, setIsClearOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearError, setClearError] = useState('');

  const broadcastUnreadCount = (count: number) => {
    window.dispatchEvent(new CustomEvent('notificationsUpdated', { detail: { unreadCount: count } }));
  };

  const fetchNotifications = useCallback(async () => {
    try {
      const response = await api.get('/notifications?limit=100');
      const unread = response.data.data?.unreadCount || 0;
      setNotifications(response.data.data?.notifications || []);
      setUnreadCount(unread);
      broadcastUnreadCount(unread);
      setLoadFailed(false);
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(() => {
      if (!document.hidden) fetchNotifications();
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  const markAsRead = async (id: string) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, read: true } : n)));
      setUnreadCount((prev) => {
        const next = Math.max(0, prev - 1);
        broadcastUnreadCount(next);
        return next;
      });
    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      await api.patch('/notifications/mark-all-read');
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      broadcastUnreadCount(0);
    } catch (error) {
      console.error('Failed to mark all as read:', error);
    }
  };

  const clearAll = async () => {
    try {
      setIsClearing(true);
      setClearError('');
      await api.delete('/notifications/all');
      setNotifications([]);
      setUnreadCount(0);
      broadcastUnreadCount(0);
      setIsClearOpen(false);
    } catch {
      setClearError("Couldn't clear your notifications. Try again.");
    } finally {
      setIsClearing(false);
    }
  };

  const open = (n: NotificationItem) => {
    if (!n.read) markAsRead(n._id);
    if (!n.link) return;
    const link = normalizeLink(n.link);
    if (link.startsWith('/')) navigate(link);
    else window.location.href = link;
  };

  const visible = tab === 'unread' ? notifications.filter((n) => !n.read) : notifications;
  const groups = ['Today', 'Yesterday', 'Earlier']
    .map((g) => [g, visible.filter((n) => groupOf(n.createdAt) === g)] as const)
    .filter(([, items]) => items.length > 0);

  const tabBtn = (active: boolean) =>
    cn(
      'h-[40px] px-4 rounded-full text-[15px] font-medium whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 transition-colors',
      active ? 'bg-[#9747FF] text-white' : 'text-gray-600 dark:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-white/[0.06]'
    );

  return (
    <div className="w-full relative">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <section aria-label="Notifications" className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto px-1 lg:px-0 pb-16 flex flex-col">
          {/* Title + one action */}
          <div className="flex items-center justify-between gap-3 pt-2 min-h-[40px]">
            <h1 className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea] lg:text-[30px] lg:font-normal">Notifications</h1>
            {unreadCount > 0 ? (
              <button type="button" onClick={markAllAsRead} className="h-[40px] px-1 text-[15px] font-medium text-[#9747FF] cursor-pointer">
                Read all
              </button>
            ) : notifications.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setClearError('');
                  setIsClearOpen(true);
                }}
                className="h-[40px] px-1 text-[15px] font-medium text-gray-500 dark:text-[#71767b] cursor-pointer"
              >
                Clear
              </button>
            ) : null}
          </div>

          <PushPromptCard />

          {/* Tabs */}
          <div role="group" aria-label="Show" className="mt-4 flex items-center gap-2">
            <button type="button" aria-pressed={tab === 'all'} onClick={() => setTab('all')} className={tabBtn(tab === 'all')}>
              All
            </button>
            <button type="button" aria-pressed={tab === 'unread'} onClick={() => setTab('unread')} className={tabBtn(tab === 'unread')}>
              Unread{unreadCount > 0 ? ` ${unreadCount}` : ''}
            </button>
          </div>

          {/* List */}
          <div className="mt-2">
            {isLoading ? (
              <RowListSkeleton className="mt-4" />
            ) : loadFailed && notifications.length === 0 ? (
              <div className="py-20 text-center" role="alert">
                <p className="text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">Couldn't load notifications</p>
                <button type="button" onClick={fetchNotifications} className="mt-3 text-[15px] font-medium text-[#9747FF] cursor-pointer">
                  Try again
                </button>
              </div>
            ) : groups.length === 0 ? (
              <div className="py-20 flex flex-col items-center text-center" data-testid="notifications-empty">
                <span className="w-16 h-16 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
                  <BellIcon size={28} color="currentColor" variant="Linear" />
                </span>
                <p className="mt-4 text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">
                  {tab === 'unread' && notifications.length > 0 ? "You're all caught up" : 'No notifications yet'}
                </p>
              </div>
            ) : (
              groups.map(([group, items]) => (
                <div key={group} className="mt-7 first:mt-4">
                  <h2 className="text-[15px] font-medium text-gray-500 dark:text-[#71767b]">{group}</h2>
                  <ul className="mt-2 flex flex-col gap-3">
                    {items.map((n) => {
                      const [I, tone] = iconFor(n.type);
                      return (
                        <li key={n._id}>
                          <button
                            type="button"
                            onClick={() => open(n)}
                            data-testid="notification"
                            className="w-full py-2.5 flex items-start gap-4 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-[8px]"
                          >
                            {n.sender?.avatar ? (
                              <img src={getAvatarUrl(n.sender.avatar)} alt="" className="w-12 h-12 rounded-full object-cover shrink-0" />
                            ) : (
                              <span className={cn('w-12 h-12 rounded-full flex items-center justify-center shrink-0', TONE_CIRCLE[tone])} aria-hidden="true">
                                <I size={24} color="currentColor" variant="Linear" />
                              </span>
                            )}
                            <span className="flex-1 min-w-0">
                              <span className="flex items-start justify-between gap-3">
                                <span className={cn('text-[17px] leading-snug text-[#111827] dark:text-[#e7e9ea] line-clamp-2', n.read ? 'font-medium' : 'font-semibold')}>
                                  {n.title}
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0 pt-0.5">
                                  <span className="text-[14px] text-gray-500 dark:text-[#71767b]">{timeLabel(n.createdAt)}</span>
                                  {!n.read && <span className="w-2.5 h-2.5 rounded-full bg-[#9747FF]" aria-label="Unread" />}
                                </span>
                              </span>
                              {n.message && <span className="mt-1 block text-[15px] leading-normal text-gray-500 dark:text-[#71767b] line-clamp-2">{n.message}</span>}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </div>
        </section>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      {/* Clear all: full page on phones, popup on desktop, button at the bottom */}
      <ActionScreen
        open={isClearOpen}
        onClose={() => setIsClearOpen(false)}
        title="Clear notifications"
        busy={isClearing}
        testId="clear-screen"
        footer={
          <button type="button" onClick={clearAll} disabled={isClearing} className={DANGER_BUTTON}>
            {isClearing && <Spinner size="sm" variant="white" />}
            Clear all
          </button>
        }
      >
        <p className="text-[15px] text-gray-500 dark:text-[#71767b]">This removes all your notifications. It can’t be undone.</p>
        {clearError && <ErrorLine>{clearError}</ErrorLine>}
      </ActionScreen>
    </div>
  );
}
