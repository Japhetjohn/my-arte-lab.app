import type { KeyboardEvent, MutableRefObject } from 'react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { Spinner } from '@/components/ui/spinner';
import { AUTH_PRIMARY_BUTTON_CLASS } from './authFormStyles';

interface VerifyCodeStepProps {
  email: string;
  code: string[];
  inputRefs: MutableRefObject<(HTMLInputElement | null)[]>;
  onCodeChange: (index: number, value: string) => void;
  onKeyDown: (index: number, e: KeyboardEvent<HTMLInputElement>) => void;
  onVerify: () => void;
  verifying: boolean;
  onResend: () => void;
  resending: boolean;
  onBack: () => void;
}

/** Email code step after sign up or sign in: a page of its own, six boxes and one button. */
export function VerifyCodeStep({ email, code, inputRefs, onCodeChange, onKeyDown, onVerify, verifying, onResend, resending, onBack }: VerifyCodeStepProps) {
  return (
    <AuthLayout title="Check your email" subtitle={`Enter the 6-digit code sent to ${email}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onVerify();
        }}
        className="space-y-[16px]"
        noValidate
        data-testid="verify-code"
      >
        <div className="grid grid-cols-6 gap-[8px]">
          {code.map((digit, index) => (
            <input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              aria-label={`Digit ${index + 1} of 6`}
              maxLength={6}
              value={digit}
              onChange={(e) => onCodeChange(index, e.target.value)}
              onKeyDown={(e) => onKeyDown(index, e)}
              className="w-full h-[52px] rounded-[12px] bg-black/[0.04] dark:bg-[#202327] text-center text-[22px] font-semibold text-[#111827] dark:text-[#e7e9ea] outline-none border-0 focus:bg-black/[0.07] dark:focus:bg-[#26292d] caret-[#9747FF]"
            />
          ))}
        </div>

        <button type="submit" disabled={verifying} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {verifying ? <Spinner size="sm" variant="white" /> : 'Verify'}
        </button>

        <div className="flex items-center justify-between text-[14px]">
          <button type="button" onClick={onBack} className="min-h-[40px] text-gray-500 dark:text-[#71767b] cursor-pointer">
            Back
          </button>
          <button type="button" onClick={onResend} disabled={resending} className="min-h-[40px] font-semibold text-[#9747FF] disabled:opacity-50 cursor-pointer">
            {resending ? 'Sending…' : 'Resend code'}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
