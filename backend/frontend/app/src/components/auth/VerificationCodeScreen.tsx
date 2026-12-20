import React, { useState, useRef, useEffect } from 'react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { AUTH_PRIMARY_BUTTON_CLASS } from './authFormStyles';
import { Spinner } from '@/components/ui/spinner';

export interface VerificationCodeScreenProps {
  email: string;
  heading?: string;
  subheadingPrefix?: string;
  illustration?: string;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  onBack?: () => void;
  submitButtonText?: string;
  initialCooldown?: number;
}

export function VerificationCodeScreen({
  email,
  heading = 'Check your email',
  subheadingPrefix = 'Enter the 6-digit code sent to ',
  onVerify,
  onResend,
  onBack,
  submitButtonText = 'Verify',
  initialCooldown = 30,
}: VerificationCodeScreenProps) {
  const [code, setCode] = useState<string[]>(['', '', '', '', '', '']);
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Focus first input on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  // Cooldown countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown]);

  const handleInputChange = (index: number, value: string) => {
    // Only accept numeric digits
    const cleaned = value.replace(/\D/g, '');
    if (!cleaned && value !== '') return;

    setHasError(false);
    setErrorMessage('');

    const newCode = [...code];
    // A filled box receives its old digit plus the new one, so only more than that is a multi-digit entry.
    if (cleaned.length > (code[index] ? 2 : 1)) {
      // One-time-code autofill (iOS/Android) or typing a whole code into one box: spread the digits.
      cleaned.slice(0, 6 - index).split('').forEach((d, i) => { newCode[index + i] = d; });
      setCode(newCode);
      inputRefs.current[Math.min(5, index + cleaned.length - 1)]?.focus();
    } else {
      newCode[index] = cleaned.slice(-1); // Take the latest single digit
      setCode(newCode);
      // Auto-advance to next input if digit entered
      if (cleaned && index < 5) {
        inputRefs.current[index + 1]?.focus();
      }
    }

    // Auto-submit if all 6 digits entered
    const fullCode = newCode.join('');
    if (fullCode.length === 6) {
      triggerVerify(fullCode);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!code[index] && index > 0) {
        // Move back and clear previous box
        const newCode = [...code];
        newCode[index - 1] = '';
        setCode(newCode);
        inputRefs.current[index - 1]?.focus();
      } else {
        // Clear current box
        const newCode = [...code];
        newCode[index] = '';
        setCode(newCode);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter') {
      const fullCode = code.join('');
      if (fullCode.length === 6 && !isLoading) {
        e.preventDefault();
        triggerVerify(fullCode);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;

    const newCode = pasted.split('').concat(Array(6 - pasted.length).fill(''));
    setCode(newCode);
    setHasError(false);
    setErrorMessage('');

    // Focus last filled or next empty box
    const focusIndex = Math.min(pasted.length, 5);
    inputRefs.current[focusIndex]?.focus();

    if (pasted.length === 6) {
      triggerVerify(pasted);
    }
  };

  const triggerVerify = async (codeToSubmit: string) => {
    if (codeToSubmit.length !== 6 || isLoading) return;

    setIsLoading(true);
    setHasError(false);
    setErrorMessage('');

    try {
      await onVerify(codeToSubmit);
    } catch (err: any) {
      setHasError(true);
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || 'Invalid verification code';
      setErrorMessage(msg);
      // Keep entered digits and focus first
      inputRefs.current[0]?.focus();
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || isResending) return;

    setIsResending(true);
    setHasError(false);
    setErrorMessage('');

    try {
      await onResend();
      setCooldown(30);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to resend code';
      setErrorMessage(msg);
    } finally {
      setIsResending(false);
    }
  };

  const isComplete = code.join('').length === 6;

  // Same clean page as the rest of sign in: heading, one line, six filled boxes, one button.
  return (
    <AuthLayout title={heading} subtitle={`${subheadingPrefix}${email || 'your email'}`}>
      <div className="space-y-[16px]" data-testid="verify-code">
        <div className="grid grid-cols-6 gap-[8px]">
          {code.map((digit, index) => (
            <input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={6}
              value={digit}
              onChange={(e) => handleInputChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onPaste={handlePaste}
              disabled={isLoading}
              aria-label={`Digit ${index + 1}`}
              className={`w-full h-[52px] rounded-[12px] border-0 text-center text-[22px] font-semibold outline-none caret-[#9747FF] transition-colors ${
                hasError
                  ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
                  : 'bg-black/[0.04] text-[#111827] focus:bg-black/[0.07] dark:bg-[#202327] dark:text-[#e7e9ea] dark:focus:bg-[#26292d]'
              }`}
            />
          ))}
        </div>

        {hasError && errorMessage && (
          <p role="alert" className="text-[14px] text-red-600 dark:text-red-400">
            {errorMessage}
          </p>
        )}

        <button type="button" onClick={() => triggerVerify(code.join(''))} disabled={!isComplete || isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? <Spinner size="sm" variant="white" /> : submitButtonText}
        </button>

        <div className="flex items-center justify-between text-[14px]">
          {onBack ? (
            <button type="button" onClick={onBack} className="min-h-[40px] text-gray-500 dark:text-[#71767b] cursor-pointer">
              Back
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={handleResend}
            disabled={cooldown > 0 || isResending || isLoading}
            className="min-h-[40px] font-semibold text-[#9747FF] disabled:text-gray-400 dark:disabled:text-[#71767b] cursor-pointer disabled:cursor-not-allowed"
          >
            {isResending ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
