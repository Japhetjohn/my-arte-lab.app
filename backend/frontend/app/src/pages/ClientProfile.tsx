import { useEffect, useState } from 'react';
import { Briefcase, Calendar, Location, Messages2, ShieldTick, Sms, TickCircle, Wallet } from 'iconsax-reactjs';
import { api, useAuth } from '@/contexts/AuthContext';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { ProfileSkeleton } from '@/components/ui/skeletons';
import { AppSidebar } from '@/components/layout/Rail';
import { getAvatarUrl } from '@/lib/imageUrl';
import { useSEO } from '@/hooks/useSEO';
import { cn } from '@/lib/utils';
import { budgetLabel } from '@/lib/opportunities';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';

interface ClientData {
  client: {
    id: string; name: string; firstName?: string; avatar?: string; bio: string; location: string;
    memberSince: string; lastActive: string | null; emailConfirmed: boolean; isVerified: boolean; isCreator: boolean;
  };
  stats: { posted: number; hired: number; completed: number; paymentsMade: number; disputes: number };
  openOpportunities: Array<{ _id: string; title: string; category?: string; budget?: { min?: number; max?: number; currency?: string; negotiable?: boolean }; createdAt: string; applicationsCount?: number }>;
}

const INK = 'text-[#111827] dark:text-[#e7e9ea]';
const MUTED = 'text-gray-500 dark:text-[#71767b]';
const monthYear = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return monthYear(iso);
};

/**
 * A client as creators see them: who they are, the badge, and how they hire and pay on MyArteLab,
 * so a creator can decide whether to trust them. Reached from the client's name on an opportunity.
 */
export function ClientProfile({ clientId }: { clientId: string }) {
  const { user } = useAuth();
  const [data, setData] = useState<ClientData | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/projects/client/${clientId}`)
      .then((r) => { if (live) setData(r.data?.data || null); })
      .catch(() => { if (live) setNotFound(true); });
    return () => { live = false; };
  }, [clientId]);

  useSEO({ title: data ? `${data.client.name} on MyArteLab` : 'Client', description: 'Client on MyArteLab', canonical: `/client/${clientId}` });

  if (notFound) {
    return <EmptyState image="/images/error.png" title="Client not found" description="This account isn't available." actionLabel="Opportunities" onAction={() => (window.location.href = '/projects')} />;
  }

  const isMe = !!user?.id && user.id === clientId;
  const c = data?.client;
  const s = data?.stats;
  const hireRate = s && s.posted > 0 ? Math.round((s.hired / s.posted) * 100) : null;

  const stat = (label: string, value: string | number, testId: string) => (
    <div className="rounded-[16px] bg-white dark:bg-[#16181c] border border-black/[0.06] dark:border-[#2f3336] p-4" data-testid={testId}>
      <p className={cn('text-[24px] leading-none font-semibold tabular-nums', INK)}>{value}</p>
      <p className={cn('mt-2 text-[13px]', MUTED)}>{label}</p>
    </div>
  );

  const trust: Array<{ icon: typeof ShieldTick; text: string; good: boolean }> = c && s ? [
    { icon: ShieldTick, text: c.isVerified ? 'Verified client' : 'Not verified yet', good: c.isVerified },
    { icon: Sms, text: c.emailConfirmed ? 'Email confirmed' : 'Email not confirmed', good: c.emailConfirmed },
    { icon: Wallet, text: s.paymentsMade > 0 ? `Paid through MyArteLab ${s.paymentsMade} ${s.paymentsMade === 1 ? 'time' : 'times'}` : 'No payments yet', good: s.paymentsMade > 0 },
    { icon: TickCircle, text: s.disputes === 0 ? 'No disputes' : `${s.disputes} ${s.disputes === 1 ? 'dispute' : 'disputes'}`, good: s.disputes === 0 },
  ] : [];

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <main className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto flex flex-col pb-16 px-1 lg:px-0" data-testid="client-profile">
          {!c || !s ? (
            <ProfileSkeleton />
          ) : (
            <>
              <section className="flex flex-col items-center text-center pt-4">
                <span className="w-[88px] h-[88px] rounded-full overflow-hidden bg-gray-200/70 dark:bg-[#16181c] flex items-center justify-center">
                  {c.avatar ? (
                    <img src={getAvatarUrl(c.avatar)} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className={cn('text-[30px] font-semibold', INK)}>{c.name[0]?.toUpperCase()}</span>
                  )}
                </span>
                <h1 className={cn('mt-4 text-[22px] font-semibold flex items-baseline justify-center gap-1.5 leading-tight', INK)}>
                  <span>{c.name}</span>
                  {c.isVerified && <VerifiedBadge size="lg" showTooltip={false} />}
                </h1>
                <p className={cn('mt-1 text-[15px]', MUTED)}>Client</p>
                <p className={cn('mt-2 flex items-center justify-center flex-wrap gap-x-3 gap-y-1 text-[14px]', MUTED)}>
                  {c.location && (
                    <span className="inline-flex items-center gap-1">
                      <Location size={16} color="currentColor" variant="Linear" />
                      {c.location}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={16} color="currentColor" variant="Linear" />
                    Joined {monthYear(c.memberSince)}
                  </span>
                </p>
                {c.lastActive && <p className={cn('mt-1 text-[13px]', MUTED)}>Active {ago(c.lastActive)}</p>}
                {c.bio && <p className={cn('mt-4 max-w-md text-[15px] leading-relaxed whitespace-pre-line break-words', INK)}>{c.bio}</p>}
                {!isMe && (
                  <a href={`/messages?user=${c.id}`} className={cn(PRIMARY_BUTTON, 'mt-6 w-full')} data-testid="message-client">
                    <Messages2 size={20} color="currentColor" variant="Linear" />
                    Message
                  </a>
                )}
              </section>

              {/* How they hire */}
              <section className="mt-8">
                <h2 className={cn('text-[17px] font-semibold', INK)}>On MyArteLab</h2>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  {stat('Opportunities posted', s.posted, 'client-posted')}
                  {stat('Creators hired', s.hired, 'client-hired')}
                  {stat('Jobs completed', s.completed, 'client-completed')}
                  {stat('Hire rate', hireRate === null ? '—' : `${hireRate}%`, 'client-hire-rate')}
                </div>
              </section>

              {/* Trust */}
              <section className="mt-6 rounded-[16px] bg-white dark:bg-[#16181c] border border-black/[0.06] dark:border-[#2f3336] px-4" data-testid="client-trust">
                {trust.map(({ icon: I, text, good }, i) => (
                  <div key={text} className={cn('min-h-[56px] flex items-center gap-3', i > 0 && 'border-t border-black/[0.06] dark:border-[#2f3336]')}>
                    <I size={22} color="currentColor" variant={good ? 'Bold' : 'Linear'} className={good ? 'text-[#9747FF]' : 'text-gray-400 dark:text-[#71767b]'} />
                    <span className={cn('text-[15px]', good ? INK : MUTED)}>{text}</span>
                  </div>
                ))}
              </section>

              {/* Open opportunities */}
              <section className="mt-8">
                <h2 className={cn('text-[17px] font-semibold', INK)}>Open opportunities</h2>
                {data.openOpportunities.length === 0 ? (
                  <p className={cn('mt-3 text-[15px]', MUTED)}>Nothing open right now.</p>
                ) : (
                  <ul className="mt-3 flex flex-col gap-3">
                    {data.openOpportunities.map((o) => (
                      <li key={o._id}>
                        <a href={`/projects/${o._id}`} className="block rounded-[16px] bg-white dark:bg-[#16181c] border border-black/[0.06] dark:border-[#2f3336] p-4 hover:border-[#9747FF]/40 transition-colors" data-testid="client-opportunity">
                          <span className="flex items-start gap-3">
                            <span className="w-10 h-10 shrink-0 rounded-[12px] bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
                              <Briefcase size={20} color="currentColor" variant="Linear" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={cn('block text-[15px] font-semibold truncate', INK)}>{o.title}</span>
                              <span className={cn('block mt-0.5 text-[13px]', MUTED)}>
                                {[budgetLabel(o.budget), `Posted ${ago(o.createdAt)}`].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </main>
        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>
    </div>
  );
}
