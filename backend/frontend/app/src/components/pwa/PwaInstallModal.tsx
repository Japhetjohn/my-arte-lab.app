import { useEffect, useRef, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { PRIMARY_BUTTON, TEXT_BUTTON } from '@/components/booking/bookingStyles';
import { cn } from '@/lib/utils';
import { Download, Share, PlusSquare, CheckCircle2 } from 'lucide-react';
import type { PwaModalMode } from '@/contexts/PwaInstallContext';

export interface PwaInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInstall: () => void;
  mode?: PwaModalMode;
  isIOS?: boolean;
}

export function PwaInstallModal({
  isOpen,
  onClose,
  onInstall,
  mode = 'native',
  isIOS = false,
}: PwaInstallModalProps) {
  const effectiveMode: PwaModalMode = mode || (isIOS ? 'instructions-ios' : 'native');

  // Auto-close timer duration:
  // - iOS Safari hint: 10,000ms (10s) to comfortably read the 3 steps
  // - Native install prompt: 8,500ms (8.5s) to read title and description
  const duration = effectiveMode === 'instructions-ios' ? 10000 : 8500;

  const startTimeRef = useRef<number>(0);
  const remainingTimeRef = useRef<number>(duration);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleManualClose = useCallback(() => {
    clearTimer();
    onClose();
  }, [clearTimer, onClose]);

  const handleTimerComplete = useCallback(() => {
    clearTimer();
    onClose();
  }, [clearTimer, onClose]);

  const startFallbackTimer = useCallback(
    (durationMs: number) => {
      if (effectiveMode === 'installed') return;
      clearTimer();
      startTimeRef.current = Date.now();
      timerRef.current = setTimeout(() => {
        handleTimerComplete();
      }, durationMs + 400);
    },
    [effectiveMode, clearTimer, handleTimerComplete]
  );

  // Initialize or reset timer on modal open
  useEffect(() => {
    if (!isOpen || effectiveMode === 'installed') {
      clearTimer();
      return;
    }

    remainingTimeRef.current = duration;
    startFallbackTimer(duration);

    return () => {
      clearTimer();
    };
  }, [isOpen, effectiveMode, duration, clearTimer, startFallbackTimer]);

  // Pause on hover or touch
  const handleMouseEnter = () => {
    if (effectiveMode === 'installed') return;
    clearTimer();
    const elapsed = Date.now() - startTimeRef.current;
    remainingTimeRef.current = Math.max(remainingTimeRef.current - elapsed, 500);
  };

  const handleMouseLeave = () => {
    if (effectiveMode === 'installed') return;
    startFallbackTimer(remainingTimeRef.current);
  };

  const handleTouchStart = () => {
    handleMouseEnter();
  };

  const handleTouchEnd = () => {
    handleMouseLeave();
  };

  const handleInstallClick = () => {
    // 1. Clear auto-close timer immediately so it doesn't fire while native prompt is open
    clearTimer();
    // 2. Close modal so it doesn't block or overlay the native browser prompt
    onClose();
    // 3. Invoke real PWA install prompt
    onInstall();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleManualClose()}>
      <DialogContent
        className="w-full max-w-[calc(100%-2rem)] mx-auto p-6 bg-white dark:bg-black rounded-[24px] border-0 shadow-2xl focus:outline-none z-[150] sm:max-w-sm overflow-hidden"
        showCloseButton={true}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <DialogHeader className="flex flex-col items-center text-center pt-2 space-y-2">
          {/* Circular Icon Container matching visual design pattern */}
          <div className="w-14 h-14 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] flex items-center justify-center shrink-0 mb-1">
            {effectiveMode === 'installed' ? (
              <CheckCircle2 className="w-7 h-7 text-emerald-500" />
            ) : (
              <Download className="w-7 h-7 text-[#9747FF]" />
            )}
          </div>

          {effectiveMode === 'installed' && (
            <>
              <DialogTitle className="text-[20px] font-semibold text-[#111827] dark:text-[#e7e9ea] text-center leading-snug">
                MyArteLab is installed
              </DialogTitle>
              <DialogDescription className="text-[15px] text-gray-500 dark:text-[#71767b] text-center leading-relaxed max-w-xs">
                You're using the app.
              </DialogDescription>
            </>
          )}

          {effectiveMode === 'native' && (
            <>
              <DialogTitle className="text-[20px] font-semibold text-[#111827] dark:text-[#e7e9ea] text-center leading-snug">
                Install MyArteLab
              </DialogTitle>
              <DialogDescription className="text-[15px] text-gray-500 dark:text-[#71767b] text-center leading-relaxed max-w-xs">
                Open it from your home screen, full screen.
              </DialogDescription>
            </>
          )}

          {effectiveMode === 'instructions-ios' && (
            <>
              <DialogTitle className="text-[20px] font-semibold text-[#111827] dark:text-[#e7e9ea] text-center leading-snug">
                Install MyArteLab
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-gray-500 dark:text-[#71767b] text-center leading-relaxed max-w-xs asChild">
                <div className="flex flex-col gap-4 text-left pt-3">
                  <div className="flex items-start gap-3 text-[15px] text-[#111827] dark:text-[#e7e9ea]">
                    <span className="w-6 h-6 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] font-semibold text-[13px] flex items-center justify-center shrink-0">1</span>
                    <span className="leading-snug pt-0.5">Tap <Share className="w-4 h-4 inline text-[#9747FF] mx-0.5 -mt-0.5" /> <strong className="font-semibold">Share</strong> in Safari</span>
                  </div>
                  <div className="flex items-start gap-3 text-[15px] text-[#111827] dark:text-[#e7e9ea]">
                    <span className="w-6 h-6 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] font-semibold text-[13px] flex items-center justify-center shrink-0">2</span>
                    <span className="leading-snug pt-0.5">Tap <PlusSquare className="w-4 h-4 inline text-[#9747FF] mx-0.5 -mt-0.5" /> <strong className="font-semibold">Add to Home Screen</strong></span>
                  </div>
                  <div className="flex items-start gap-3 text-[15px] text-[#111827] dark:text-[#e7e9ea]">
                    <span className="w-6 h-6 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] font-semibold text-[13px] flex items-center justify-center shrink-0">3</span>
                    <span className="leading-snug pt-0.5">Tap <strong className="font-semibold">Add</strong></span>
                  </div>
                </div>
              </DialogDescription>
            </>
          )}
        </DialogHeader>

        <div className="flex flex-col gap-3 pt-4">
          {effectiveMode === 'native' ? (
            <>
              <button type="button" onClick={handleInstallClick} className={PRIMARY_BUTTON}>
                Install
              </button>
              <button type="button" onClick={handleManualClose} className={cn(TEXT_BUTTON, 'text-gray-600 dark:text-[#e7e9ea]')}>
                Not now
              </button>
            </>
          ) : (
            <button type="button" onClick={handleManualClose} className={PRIMARY_BUTTON}>
              {effectiveMode === 'installed' ? 'Done' : 'Got it'}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
