import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { resetPasswordSchema, type ResetPasswordFormData } from '@/lib/validations/authSchemas';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';

import {
  AUTH_PASSWORD_FIELD_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_FORM_CLASS,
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
        title="Link expired"
        subtitle="Ask for a new code to reset your password."
        onBack={() => navigate('/login')}
        legal={false}
        actions={
          <button
            type="button"
            onClick={() => navigate(email ? `/forgot-password?email=${encodeURIComponent(email)}` : '/forgot-password')}
            className={AUTH_PRIMARY_BUTTON_CLASS}
          >
            Get a new code
          </button>
        }
      >
        <span />
      </AuthLayout>
    );
  }

  if (isSuccess) {
    return (
      <AuthLayout
        title="Password updated"
        subtitle="Sign in with your new password."
        legal={false}
        actions={
          <button type="button" onClick={() => navigate('/login')} className={AUTH_PRIMARY_BUTTON_CLASS}>
            Sign in
          </button>
        }
      >
        <span />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="New password"
      subtitle="Choose a new password for your account."
      onBack={() => navigate('/login')}
      legal={false}
      actions={
        <button type="submit" form="reset-form" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? <Spinner size="sm" variant="white" /> : 'Update password'}
        </button>
      }
    >
      <form id="reset-form" onSubmit={handleSubmit(onSubmit)} className={AUTH_FORM_CLASS} noValidate>
        <div>
        <label htmlFor="password" className={AUTH_LABEL_CLASS}>New password</label>
        <PasswordInput
          id="password"
          showStrength
          autoComplete="new-password"
          className={AUTH_PASSWORD_FIELD_CLASS}
          error={errors.password?.message}
          {...register('password')}
        />
        </div>
        <div>
        <label htmlFor="confirmPassword" className={AUTH_LABEL_CLASS}>Confirm password</label>
        <PasswordInput
          id="confirmPassword"
          autoComplete="new-password"
          className={AUTH_PASSWORD_FIELD_CLASS}
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        </div>
      </form>
    </AuthLayout>
  );
}
