import { useState } from 'react';
import { NotificationBing } from 'iconsax-reactjs';
import { X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { MenuRow } from '@/components/booking/BookingScreen';
import { usePush } from '@/hooks/usePush';

const HINT: Partial<Record<string, string>> = {
  install: 'On iPhone, add MyArteLab to your Home Screen first (Share → Add to Home Screen), then turn this on from there.',
  blocked: 'Notifications are blocked for MyArteLab. Allow them in your browser or phone settings, then come back.',
  unsupported: "This browser can't show notifications.",
};

/** Settings row: push on this device. */
export function PushSettingRow() {
  const { state, busy, error, turnOn, turnOff } = usePush();
  const value =
    state === 'install' ? 'Needs Home Screen' : state === 'blocked' ? 'Blocked' : state === 'unsupported' ? 'Not available' : undefined;
  return (
    <div data-testid="push-row">
      <MenuRow
        icon={NotificationBing}
        label="Push on this device"
        value={value}
        chevron={false}
        trailing={
          state === 'on' || state === 'off' || state === 'loading' ? (
            <Switch
              checked={state === 'on'}
              disabled={busy || state === 'loading'}
              onCheckedChange={(on) => (on ? turnOn() : turnOff())}
              aria-label="Push notifications on this device"
            />
          ) : null
        }
      />
      {HINT[state] && <p className="-mt-1 mb-2 pl-[38px] text-[13px] leading-snug text-gray-500 dark:text-[#71767b]">{HINT[state]}</p>}
      {error && <p className="-mt-1 mb-2 pl-[38px] text-[13px] text-red-600">{error}</p>}
    </div>
  );
}

const DISMISS_KEY = 'mal-push-card-dismissed';

/** One quiet card on the Notifications page until push is on or dismissed. */
export function PushPromptCard() {
  const { state, busy, error, turnOn } = usePush();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden || (state !== 'off' && state !== 'install')) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* storage blocked */
    }
  };

  return (
    <div
      className="relative mt-4 flex items-start gap-3 rounded-[12px] border border-gray-200 dark:border-[#2f3336] p-4"
      data-testid="push-card"
    >
      <span className="w-10 h-10 shrink-0 rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
        <NotificationBing size={20} color="currentColor" variant="Linear" />
      </span>
      <div className="flex-1 min-w-0 pr-6">
        <p className="text-[15px] font-semibold text-[#111827] dark:text-[#e7e9ea]">Get notified when you're away</p>
        <p className="mt-0.5 text-[14px] leading-snug text-gray-500 dark:text-[#71767b]">
          {state === 'install'
            ? 'Add MyArteLab to your Home Screen (Share → Add to Home Screen) to get messages and updates on your phone.'
            : 'New messages, bookings and updates, right on your phone or computer.'}
        </p>
        {state === 'off' && (
          <button
            type="button"
            onClick={turnOn}
            disabled={busy}
            className="mt-3 h-9 px-4 rounded-full bg-[#9747FF] text-white text-[14px] font-semibold disabled:opacity-60"
          >
            {busy ? 'Turning on…' : 'Turn on'}
          </button>
        )}
        {error && <p className="mt-2 text-[13px] text-red-600">{error}</p>}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
      >
        <X size={16} />
      </button>
    </div>
  );
}
