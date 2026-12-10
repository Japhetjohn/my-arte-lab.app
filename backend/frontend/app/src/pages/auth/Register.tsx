import { useState, useRef, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth, api } from '@/contexts/AuthContext';
import {
  signUpSchema,
  CREATOR_CATEGORIES,
  type SignUpFormData,
} from '@/lib/validations/authSchemas';
import { User, Mail, Lock } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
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
  AUTH_FIELD_NO_ICON_CLASS,
  AUTH_SELECT_CLASS,
  AUTH_ICON_CLASS,
  AUTH_FOOTNOTE_CLASS,
} from '@/components/auth/authFormStyles';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function Register() {
  const navigate = useNavigate();
  const { register: registerUser, login, loginWithGoogle } = useAuth();
  useSEO({ title: 'Join MyArteLab', noindex: true });
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRole, setSelectedRole] = useState<'client' | 'creator'>('client');
  
  // Verification modal state
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyCode, setVerifyCode] = useState(['', '', '', '', '', '']);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [registeredPassword, setRegisteredPassword] = useState('');
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors },
  } = useForm<SignUpFormData>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      role: 'client',
      category: '',
    },
  });

  // Handle Google OAuth redirect code in query params if present
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    if (code) {
      setIsLoading(true);
      window.history.replaceState({}, document.title, window.location.pathname);
      loginWithGoogle({
        code,
        redirectUri: window.location.origin + window.location.pathname,
        role: selectedRole,
      })
        .then((authUser) => {
          if (authUser?.isOnboarded === false) {
            navigate('/onboarding');
          } else {
            navigate('/home');
          }
        })
        .catch(() => {
          setIsLoading(false);
        });
    }
  }, [loginWithGoogle, selectedRole, navigate]);

  const handleRoleChange = (role: 'client' | 'creator') => {
    setSelectedRole(role);
    setValue('role', role, { shouldValidate: true });
    if (role === 'client') {
      setValue('category', '');
    }
  };

  const onSubmit = async (data: SignUpFormData) => {
    setIsLoading(true);
    try {
      // Map categories to array for backend compatibility
      const payload: any = {
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
        email: data.email.trim(),
        password: data.password,
        role: data.role || 'client',
        category: data.role === 'creator' && data.category ? [data.category] : undefined,
        avatar: '/images/default-avatar.png',
        coverImage: '/images/hero-bg.jpg',
        location: {
          country: 'Nigeria',
          state: '',
          localArea: '',
        },
      };

      await registerUser(payload);
      // Store credentials for auto-login after verification
      setRegisteredEmail(data.email.trim());
      setRegisteredPassword(data.password);
      setShowVerifyModal(true);
    } catch (error: any) {
      const errRes = error?.response?.data;
      const errorMsg = (errRes?.error || errRes?.message || error?.message || '').toLowerCase();
      
      if (errorMsg.includes('email') || errorMsg.includes('already registered')) {
        setError('email', {
          type: 'manual',
          message: 'This email is already registered. Please log in or use a different email.',
        });
      } else if (errorMsg.includes('password')) {
        setError('password', {
          type: 'manual',
          message: errRes?.error || errRes?.message || 'Password must be at least 8 characters and contain at least one uppercase and one lowercase letter.',
        });
      } else {
        toast.error(errRes?.error || errRes?.message || 'Registration failed. Please try again.');
      }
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
      await api.post('/auth/verify-email', { code, email: registeredEmail || undefined });
      toast.success('Email verified. Signing you in...');
      
      // Auto-login after verification
      await login(registeredEmail, registeredPassword);
      const redirectParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirect') : null;
      const dest = redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//') ? redirectParam : '/home';
      navigate(dest);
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
      await api.post('/auth/resend-verification', { email: registeredEmail });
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
        {/* Role Toggle: Client vs Creator */}
        <div
          role="radiogroup"
          aria-label="Account type"
          className="grid grid-cols-2 gap-[4px] p-[4px] bg-gray-100 rounded-[10px] border border-gray-200"
        >
          {([
            ['client', 'Client (hire talent)'],
            ['creator', 'Creator (get booked)'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selectedRole === value}
              onClick={() => handleRoleChange(value)}
              className={cn(
                'h-[48px] px-[8px] rounded-[8px] text-[14px] leading-[1.25] text-center transition-all cursor-pointer',
                selectedRole === value
                  ? 'bg-white text-gray-900 font-semibold shadow-2xs ring-1 ring-gray-200'
                  : 'text-gray-500 font-medium hover:text-gray-800'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Name Fields */}
        <div className="grid grid-cols-2 gap-[12px]">
          <div className={`${AUTH_FIELD_GROUP_CLASS} min-w-0`}>
            <Label htmlFor="firstName" className={AUTH_LABEL_CLASS}>
              First name
            </Label>
            <div className="relative">
              <User className={AUTH_ICON_CLASS} />
              <Input
                id="firstName"
                aria-invalid={errors.firstName ? true : undefined}
                aria-describedby={errors.firstName ? 'firstName-error' : undefined}
                type="text"
                autoComplete="given-name"
                placeholder="Jane"
                className={AUTH_FIELD_CLASS}
                {...register('firstName')}
              />
            </div>
            {errors.firstName && <p id="firstName-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.firstName.message}</p>}
          </div>

          <div className={`${AUTH_FIELD_GROUP_CLASS} min-w-0`}>
            <Label htmlFor="lastName" className={AUTH_LABEL_CLASS}>
              Last name
            </Label>
            <Input
              id="lastName"
              aria-invalid={errors.lastName ? true : undefined}
              aria-describedby={errors.lastName ? 'lastName-error' : undefined}
              type="text"
              autoComplete="family-name"
              placeholder="Doe"
              className={cn(AUTH_FIELD_CLASS, AUTH_FIELD_NO_ICON_CLASS)}
              {...register('lastName')}
            />
            {errors.lastName && <p id="lastName-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.lastName.message}</p>}
          </div>
        </div>

        {/* Creator Category Dropdown (only for creators) */}
        {selectedRole === 'creator' && (
          <div className={`${AUTH_FIELD_GROUP_CLASS} animate-in fade-in slide-in-from-top-1 duration-150`}>
            <Label htmlFor="category" className={AUTH_LABEL_CLASS}>
              Primary creative category
            </Label>
            <select
              id="category"
              aria-invalid={errors.category ? true : undefined}
              aria-describedby={errors.category ? 'category-error' : undefined}
              className={AUTH_SELECT_CLASS}
              {...register('category')}
            >
              <option value="">Choose your creative field...</option>
              {CREATOR_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
            {errors.category && <p id="category-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.category.message}</p>}
          </div>
        )}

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
          {errors.email && <p id="email-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.email.message}</p>}
        </div>

        {/* Password Input with show/hide control */}
        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="password" className={AUTH_LABEL_CLASS}>
            Password
          </Label>
          <PasswordInput
            id="password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? 'password-hint password-error' : 'password-hint'}
            autoComplete="new-password"
            placeholder="Create a password"
            leftIcon={<Lock className="w-[18px] h-[18px]" />}
            className={AUTH_PASSWORD_FIELD_CLASS}
            {...register('password')}
          />
          <p id="password-hint" className="text-[13px] leading-[1.4] text-gray-500">
            At least 8 characters, with upper and lower case letters.
          </p>
          {errors.password && <p id="password-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.password.message}</p>}
        </div>

        {/* Full-width purple Create account button */}
        <button type="submit" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? (
            <>
              <Spinner size="sm" variant="white" />
              <span>Creating account...</span>
            </>
          ) : (
            <span>Create account</span>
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
          role={selectedRole}
          category={selectedRole === 'creator' ? (watch('category') || undefined) : undefined}
          className={AUTH_GOOGLE_BUTTON_CLASS}
        />

        {/* Account navigation link */}
        <p className={AUTH_FOOTNOTE_CLASS}>
          Already have an account?{' '}
          <Link
            to={
              typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('redirect')
                ? `/login?redirect=${encodeURIComponent(new URLSearchParams(window.location.search).get('redirect')!)}`
                : '/login'
            }
            className="text-[#9747FF] hover:text-[#8534f0] font-semibold hover:underline transition-colors ml-0.5"
          >
            Sign in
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
                We sent a 6-digit confirmation code to<br />
                <span className="font-semibold text-gray-900 dark:text-gray-100">{registeredEmail}</span>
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
                  Verifying code...
                </>
              ) : (
                'Verify email'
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
                {isResending ? 'Sending...' : 'Resend code'}
              </button>
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </AuthLayout>
  );
}
