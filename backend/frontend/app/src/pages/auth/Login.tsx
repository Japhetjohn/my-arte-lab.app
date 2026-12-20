import { useState, useRef, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { AuthLayout } from '@/layouts/AuthLayout';
import { VerifyCodeStep } from '@/components/auth/VerifyCodeStep';
import { useAuth, api } from '@/contexts/AuthContext';
import { loginSchema, type LoginFormData } from '@/lib/validations/authSchemas';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_PASSWORD_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_GOOGLE_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_FIELD_GROUP_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_ERROR_CLASS,
  AUTH_LINK_CLASS,
  AUTH_FOOTNOTE_CLASS,
} from '@/components/auth/authFormStyles';


export function Login() {
  const { login, loginWithGoogle } = useAuth();
  useSEO({ title: 'Sign In', noindex: true });
  const [isLoading, setIsLoading] = useState(false);
  
  // Verification modal state
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyCode, setVerifyCode] = useState(['', '', '', '', '', '']);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Handle Google OAuth redirect code in query params if present
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const redirectParam = urlParams.get('redirect');
    if (code) {
      setIsLoading(true);
      window.history.replaceState({}, document.title, window.location.pathname);
      loginWithGoogle({
        code,
        redirectUri: window.location.origin + window.location.pathname,
        role: 'client',
      })
        .then((authUser) => {
          if (authUser?.isOnboarded === false) {
            window.location.href = '/onboarding';
          } else {
            const dest = redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//') ? redirectParam : '/home';
            window.location.href = dest;
          }
        })
        .catch(() => {
          setIsLoading(false);
        });
    }
  }, [loginWithGoogle]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    setShowVerifyModal(false);
    try {
      await login(data.email, data.password);
      const storedUser = JSON.parse(localStorage.getItem('user') || sessionStorage.getItem('user') || '{}');
      if (storedUser?.isOnboarded === false) {
        window.location.href = '/onboarding';
      } else {
        const redirectParam = new URLSearchParams(window.location.search).get('redirect');
        const dest = redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//') ? redirectParam : '/home';
        window.location.href = dest;
      }
    } catch (error: any) {
      // Check if the error is due to unverified email
      const response = error.response?.data;
      if (response?.code === 'EMAIL_NOT_VERIFIED') {
        setVerifyEmail(response.email || data.email);
        setShowVerifyModal(true);
        toast.error(response.error || 'Please verify your email to continue');
      }
      // Other errors are handled by the login function
    } finally {
      setIsLoading(false);
    }
  };

  // Handle verification code input
  const handleCodeChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    // A filled box receives its old digit plus the new one; more than that is autofill/paste.
    if (value.length > (verifyCode[index] ? 2 : 1)) {
      // One-time-code autofill / full code typed into one box: spread the digits across the boxes.
      const digits = value.slice(0, 6 - index).split('');
      setVerifyCode((prev) => {
        const next = [...prev];
        digits.forEach((d, i) => { next[index + i] = d; });
        return next;
      });
      inputRefs.current[Math.min(5, index + digits.length - 1)]?.focus();
      return;
    }
    value = value.slice(-1);

    const newCode = [...verifyCode];
    newCode[index] = value;
    setVerifyCode(newCode);

    // Auto-focus next input
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !verifyCode[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  // Verify email
  const handleVerify = async () => {
    const code = verifyCode.join('');
    if (code.length !== 6) {
      toast.error('Enter the 6-digit code');
      return;
    }

    setIsVerifying(true);
    try {
      await api.post('/auth/verify-email', { code, email: verifyEmail || undefined });
      toast.success('Email verified. Sign in');
      setShowVerifyModal(false);
      setVerifyCode(['', '', '', '', '', '']);
    } catch (error: any) {
      toast.error(error.response?.data?.error || error.response?.data?.message || 'Invalid verification code');
    } finally {
      setIsVerifying(false);
    }
  };

  // Resend code
  const handleResend = async () => {
    setIsResending(true);
    try {
      await api.post('/auth/resend-verification', { email: verifyEmail });
      toast.success('New code sent');
    } catch (error: any) {
      toast.error(error.response?.data?.error || error.response?.data?.message || 'Could not resend code. Try again in a moment.');
    } finally {
      setIsResending(false);
    }
  };

  if (showVerifyModal) {
    return (
      <VerifyCodeStep
        email={verifyEmail}
        code={verifyCode}
        inputRefs={inputRefs}
        onCodeChange={handleCodeChange}
        onKeyDown={handleKeyDown}
        onVerify={handleVerify}
        verifying={isVerifying}
        onResend={handleResend}
        resending={isResending}
        onBack={() => setShowVerifyModal(false)}
      />
    );
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back to MyArteLab."
      illustration="/images/auth-illustration.svg"
      minimal
    >
      <form onSubmit={handleSubmit(onSubmit)} className={AUTH_FORM_CLASS}>
        {/* Email Input */}
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="email" className={AUTH_LABEL_CLASS}>
            Email
          </Label>
          <div className="relative">
            <Input
              id="email"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'email-error' : undefined}
              type="email"
              autoComplete="email"
              placeholder="Email"
              className={AUTH_FIELD_CLASS}
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p id="email-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.email.message}</p>
          )}
        </div>

        {/* Password Input with show/hide control */}
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="password" className={AUTH_LABEL_CLASS}>
            Password
          </Label>
          <PasswordInput
            id="password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-error' : undefined}
            autoComplete="current-password"
            placeholder="Password"
            className={AUTH_PASSWORD_FIELD_CLASS}
            {...register('password')}
          />
          {errors.password && (
            <p id="password-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.password.message}</p>
          )}

          {/* Forgot password link */}
          <div className="flex justify-end">
            <Link
              to="/forgot-password"
              className={`inline-flex items-center min-h-[32px] ${AUTH_LINK_CLASS}`}
            >
              Forgot password?
            </Link>
          </div>
        </div>

        {/* Full-width purple Sign in button */}
        <button
          type="submit"
          disabled={isLoading}
          className={AUTH_PRIMARY_BUTTON_CLASS}
        >
          {isLoading ? (
            <>
              <Spinner size="sm" variant="white" />
              <span>Signing in...</span>
            </>
          ) : (
            <span>Sign in</span>
          )}
        </button>

        {/* "or" between the two ways in */}
        <p className="text-center text-[14px] text-gray-400 font-medium">or</p>

        {/* Full-width Continue with Google button */}
        <GoogleAuthButton
          text="Continue with Google"
          disabled={isLoading}
          className={AUTH_GOOGLE_BUTTON_CLASS}
        />

        {/* Account navigation link */}
        <p className={AUTH_FOOTNOTE_CLASS}>
          Don&apos;t have an account?{' '}
          <Link
            to={
              typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('redirect')
                ? `/register?redirect=${encodeURIComponent(new URLSearchParams(window.location.search).get('redirect')!)}`
                : '/register'
            }
            className="text-[#9747FF] hover:text-[#8534f0] font-semibold hover:underline transition-colors ml-0.5"
          >
            Create account
          </Link>
        </p>
      </form>

    </AuthLayout>
  );
}
