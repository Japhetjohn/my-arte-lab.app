import { useState, useRef, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth, api } from '@/contexts/AuthContext';
import { loginSchema, type LoginFormData } from '@/lib/validations/authSchemas';
import { Mail, Lock } from 'lucide-react';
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
  AUTH_ICON_CLASS,
  AUTH_FOOTNOTE_CLASS,
} from '@/components/auth/authFormStyles';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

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
      toast.error('Enter all 6 digits of your verification code');
      return;
    }

    setIsVerifying(true);
    try {
      await api.post('/auth/verify-email', { code, email: verifyEmail || undefined });
      toast.success('Email verified. You can now sign in.');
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
      toast.success('A new verification code has been sent.');
    } catch (error: any) {
      toast.error(error.response?.data?.error || error.response?.data?.message || 'Could not resend code. Try again in a moment.');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <AuthLayout
      title={
        <>
          <span className="text-[#9747FF]">Ready to get</span>
          <br />
          creative?
        </>
      }
      illustration="/images/auth-illustration.svg"
      minimal
    >
      <form onSubmit={handleSubmit(onSubmit)} className={AUTH_FORM_CLASS}>
        {/* Email Input */}
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="email" className={AUTH_LABEL_CLASS}>
            Enter your email address
          </Label>
          <div className="relative">
            <Mail className={AUTH_ICON_CLASS} />
            <Input
              id="email"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'email-error' : undefined}
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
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
            placeholder="Your password"
            leftIcon={<Lock className="w-[18px] h-[18px]" />}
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

        {/* Subtle divider labelled "or" */}
        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-200" />
          </div>
          <div className="relative flex justify-center text-[14px]">
            <span className="bg-white px-3 text-gray-400 font-medium">or</span>
          </div>
        </div>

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

      {/* Email Verification Modal */}
      <Dialog open={showVerifyModal} onOpenChange={(open) => !open && setShowVerifyModal(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-center text-xl font-bold text-gray-900 dark:text-gray-100">
              Verify your email
            </DialogTitle>
          </DialogHeader>
          
          <div className="py-2 sm:py-4">
            <div className="text-center mb-6">
              <div className="w-14 h-14 bg-[#9747FF]/10 text-[#9747FF] rounded-2xl flex items-center justify-center mx-auto mb-3">
                <Mail className="w-7 h-7" />
              </div>
              <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400">
                Enter the 6-digit code sent to<br />
                <span className="font-semibold text-gray-900 dark:text-gray-100">{verifyEmail}</span>
              </p>
            </div>

            {/* Code Input */}
            <div className="flex justify-center gap-2 mb-6">
              {verifyCode.map((digit, index) => (
                <Input
                  key={index}
                  ref={el => { inputRefs.current[index] = el; }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Digit ${index + 1} of 6`}
                  maxLength={6}
                  value={digit}
                  onChange={(e) => handleCodeChange(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  className="w-11 sm:w-12 h-13 sm:h-14 text-center text-xl sm:text-2xl font-bold border-2 border-gray-200 dark:border-[#2f3032] dark:bg-[#121212] dark:text-gray-100 rounded-[10px] focus-visible:border-[#9747FF] focus-visible:ring-[#9747FF]/20"
                />
              ))}
            </div>

            <Button
              onClick={handleVerify}
              disabled={isVerifying}
              className={AUTH_PRIMARY_BUTTON_CLASS}
            >
              {isVerifying ? (
                <>
                  <Spinner size="sm" variant="white" className="mr-2" />
                  Verifying...
                </>
              ) : (
                'Verify Email'
              )}
            </Button>

            <p className="text-center text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-4">
              Didn&apos;t receive the code?{' '}
              <button
                type="button"
                onClick={handleResend}
                disabled={isResending}
                className="inline-flex items-center min-h-[44px] px-1 text-[#9747FF] hover:text-[#8534f0] hover:underline font-semibold disabled:opacity-50 cursor-pointer ml-1"
              >
                {isResending ? 'Sending...' : 'Resend'}
              </button>
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </AuthLayout>
  );
}
