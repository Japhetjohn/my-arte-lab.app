import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { forgotPasswordSchema, type ForgotPasswordFormData } from '@/lib/validations/authSchemas';
import { Mail, ArrowLeft } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { VerificationCodeScreen } from '@/components/auth/VerificationCodeScreen';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_FIELD_GROUP_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_ERROR_CLASS,
  AUTH_ICON_CLASS,
  AUTH_LINK_CLASS,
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
      // Error toast is handled by forgotPassword in AuthContext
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
        heading="Reset your password"
        subheadingPrefix="We sent a 6-digit reset code to: "
        illustration="/images/undraw_opened_47gd.svg"
        onVerify={handleVerifyResetCode}
        onResend={handleResendCode}
        onBack={() => setStep('request')}
        submitButtonText="Verify code"
      />
    );
  }

  // Step 1: Enter email address
  return (
    <AuthLayout
      minimal
      title="Forgot password?"
      subtitle="Enter your email and we'll send you a 6-digit reset code."
      illustration="/images/undraw_opened_47gd.svg"
    >
      <form onSubmit={handleSubmit(onRequestSubmit)} className={AUTH_FORM_CLASS} noValidate>
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="email" className={AUTH_LABEL_CLASS}>
            Email address
          </Label>
          <div className="relative">
            <Mail className={AUTH_ICON_CLASS} />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'email-error' : undefined}
              className={AUTH_FIELD_CLASS}
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p id="email-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.email.message}</p>
          )}
        </div>

        <button type="submit" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? (
            <>
              <Spinner size="sm" variant="white" />
              <span>Sending code...</span>
            </>
          ) : (
            <span>Continue</span>
          )}
        </button>

        <p className="text-center pt-1">
          <Link
            to="/login"
            className={`inline-flex items-center min-h-[44px] ${AUTH_LINK_CLASS}`}
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Back to sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
