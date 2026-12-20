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
    <AuthLayout
      title="Check your email"
      subtitle={<>Enter the 6-digit code sent to <span className="text-[#111827] dark:text-[#e7e9ea]">{email}</span></>}
      onBack={onBack}
      legal={false}
      actions={
        <button type="submit" form="verify-form" disabled={verifying} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {verifying ? <Spinner size="sm" variant="white" /> : 'Verify'}
        </button>
      }
    >
      <form
        id="verify-form"
        onSubmit={(e) => {
          e.preventDefault();
          onVerify();
        }}
        noValidate
        data-testid="verify-code"
      >
        <div className="grid grid-cols-6 gap-[10px]">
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
              className="w-full h-[56px] bg-transparent border-0 rounded-none text-center text-[26px] font-semibold outline-none caret-[#9747FF] transition-shadow text-[#111827] dark:text-[#e7e9ea] shadow-[inset_0_-2px_0_#d5d8dd] dark:shadow-[inset_0_-2px_0_#333639] focus:shadow-[inset_0_-2px_0_#9747FF]"
            />
          ))}
        </div>
        <button type="button" onClick={onResend} disabled={resending} className="mt-6 min-h-[40px] text-[15px] font-medium text-[#9747FF] disabled:opacity-50 cursor-pointer">
          {resending ? 'Sending…' : 'Resend code'}
        </button>
      </form>
    </AuthLayout>
  );
}
