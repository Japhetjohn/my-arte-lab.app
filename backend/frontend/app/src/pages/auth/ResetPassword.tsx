import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { resetPasswordSchema, type ResetPasswordFormData } from '@/lib/validations/authSchemas';
import { CheckCircle2, ArrowLeft } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import { Lock } from 'lucide-react';
import {
  AUTH_PASSWORD_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_LINK_CLASS,
} from '@/components/auth/authFormStyles';

export function ResetPassword() {
  useSEO({ title: 'Reset Password', noindex: true });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resetPassword } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isValidToken, setIsValidToken] = useState(true);

  const token = searchParams.get('token');
  const email = searchParams.get('email') || '';

  useEffect(() => {
    if (!token) {
      setIsValidToken(false);
      toast.error('Invalid or missing reset token');
    }
  }, [token]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordFormData>({
    resolver: zodResolver(resetPasswordSchema),
  });

  const onSubmit = async (data: ResetPasswordFormData) => {
    if (!token) return;

    setIsLoading(true);
    try {
      await resetPassword(token, data.password);
      setIsSuccess(true);
    } catch (error) {
      // Error handled in resetPassword function
    } finally {
      setIsLoading(false);
    }
  };

  if (!isValidToken) {
    return (
      <AuthLayout
        minimal
        title="Link expired"
        subtitle="This password reset session is invalid or has expired."
        illustration="/images/undraw_opened_47gd.svg"
        showBackButton={false}
      >
        <div className="text-center space-y-6">
          <p className="text-gray-600 text-sm dark:text-[#71767b]">
            Request a new 6-digit verification code to reset your password.
          </p>
          <Link to={email ? `/forgot-password?email=${encodeURIComponent(email)}` : '/forgot-password'}>
            <Button className={AUTH_PRIMARY_BUTTON_CLASS}>
              Request new code
            </Button>
          </Link>
          <div className="pt-2">
            <Link
              to="/login"
              className="inline-flex items-center text-sm text-[#9747FF] hover:underline font-medium"
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Back to sign in
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (isSuccess) {
    return (
      <AuthLayout
        minimal
        title="Password updated"
        subtitle="Your password has been changed."
        illustration="/images/undraw_opened_47gd.svg"
        showBackButton={false}
      >
        <div className="text-center space-y-6">
          <div className="w-16 h-16 bg-[#F3E8FF] rounded-full flex items-center justify-center mx-auto text-[#9747FF]">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <p className="text-gray-700 font-medium dark:text-[#e7e9ea]">
              Your password has been updated.
            </p>
            <p className="text-sm text-gray-500 dark:text-[#71767b]">
              You can now sign in with your new password.
            </p>
          </div>

          <Button
            onClick={() => navigate('/login')}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            Sign in
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      minimal
      title="Reset password"
      subtitle="Choose a new password for your account."
      illustration="/images/undraw_opened_47gd.svg"
      showBackButton={false}
    >
      <form onSubmit={handleSubmit(onSubmit)} className={AUTH_FORM_CLASS} noValidate>
        <div>
          <PasswordInput
            id="password"
            label="New password"
            showStrength
            autoComplete="new-password"
            placeholder="Create a new password"
            leftIcon={<Lock className="w-[18px] h-[18px]" />}
            className={AUTH_PASSWORD_FIELD_CLASS}
            error={errors.password?.message}
            {...register('password')}
          />
        </div>

        <div>
          <PasswordInput
            id="confirmPassword"
            label="Confirm password"
            autoComplete="new-password"
            placeholder="Confirm your new password"
            leftIcon={<Lock className="w-[18px] h-[18px]" />}
            className={AUTH_PASSWORD_FIELD_CLASS}
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
        </div>

        <button type="submit" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? (
            <>
              <Spinner size="sm" variant="white" />
              <span>Updating password...</span>
            </>
          ) : (
            <span>Update password</span>
          )}
        </button>

        <p className="text-center pt-1">
          <Link
            to="/login"
            className={`inline-flex items-center min-h-[44px] ${AUTH_LINK_CLASS}`}
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Back to Login
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
