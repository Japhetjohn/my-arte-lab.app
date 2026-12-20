import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { forgotPasswordSchema, type ForgotPasswordFormData } from '@/lib/validations/authSchemas';
import { Spinner } from '@/components/ui/spinner';
import { VerificationCodeScreen } from '@/components/auth/VerificationCodeScreen';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_ERROR_CLASS,
} from '@/components/auth/authFormStyles';

export function ForgotPassword() {
  useSEO({ title: 'Forgot Password', noindex: true });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { forgotPassword, verifyResetCode } = useAuth();

  const initialEmail = searchParams.get('email') || '';
  const initialStep = searchParams.get('step') === 'verify' && initialEmail ? 'verify' : 'request';

  const [step, setStep] = useState<'request' | 'verify'>(initialStep);
  const [targetEmail, setTargetEmail] = useState(initialEmail);
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ForgotPasswordFormData>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: initialEmail,
    },
  });

  const onRequestSubmit = async (data: ForgotPasswordFormData) => {
    setIsLoading(true);
    const emailToUse = data.email.trim().toLowerCase();
    try {
      await forgotPassword(emailToUse);
      setTargetEmail(emailToUse);
      setStep('verify');
    } catch (error) {
      const err = error as { response?: { data?: { error?: string; message?: string } } };
      setError('email', { type: 'server', message: err.response?.data?.error || err.response?.data?.message || 'We couldn’t send the code. Try again.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyResetCode = async (code: string) => {
    const resetToken = await verifyResetCode(targetEmail, code);
    // Navigate user directly to Reset Password screen with scoped reset token
    navigate(`/reset-password?token=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(targetEmail)}`);
  };

  const handleResendCode = async () => {
    await forgotPassword(targetEmail);
  };

  // Step 2: Verification Code Screen matching reference image
  if (step === 'verify') {
    return (
      <VerificationCodeScreen
        email={targetEmail}
        heading="Check your email"
        subheadingPrefix="Enter the 6-digit code sent to "
        onVerify={handleVerifyResetCode}
        onResend={handleResendCode}
        onBack={() => setStep('request')}
        submitButtonText="Verify"
      />
    );
  }

  // Step 1: Enter email address
  return (
    <AuthLayout
      title="Forgot password?"
      subtitle="We'll email you a code to reset it."
      onBack={() => navigate('/login')}
      legal={false}
      actions={
        <button type="submit" form="forgot-form" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? <Spinner size="sm" variant="white" /> : 'Send code'}
        </button>
      }
    >
      <form id="forgot-form" onSubmit={handleSubmit(onRequestSubmit)} noValidate>
        <Label htmlFor="email" className={AUTH_LABEL_CLASS}>Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? 'email-error' : undefined}
          className={AUTH_FIELD_CLASS}
          {...register('email')}
        />
        {errors.email && <p id="email-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.email.message}</p>}
      </form>
    </AuthLayout>
  );
}
