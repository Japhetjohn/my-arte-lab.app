import { useState, useRef, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { AuthLayout } from '@/layouts/AuthLayout';
import { VerifyCodeStep } from '@/components/auth/VerifyCodeStep';
import { useAuth, api } from '@/contexts/AuthContext';
import {
  signUpSchema,
  CREATOR_CATEGORIES,
  type SignUpFormData,
} from '@/lib/validations/authSchemas';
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
  AUTH_FOOTNOTE_CLASS,
} from '@/components/auth/authFormStyles';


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
      toast.error('Enter the 6-digit code');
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
        email={registeredEmail}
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
      title="Create account"
      subtitle="Hire creatives or get booked."
      illustration="/images/auth-illustration.svg"
      minimal
    >
      <form onSubmit={handleSubmit(onSubmit)} className={AUTH_FORM_CLASS}>
        {/* Role Toggle: Client vs Creator */}
        <div
          role="radiogroup"
          aria-label="Account type"
          className="grid grid-cols-2 gap-[4px] p-[4px] bg-black/[0.04] rounded-[12px] dark:bg-[#202327]"
        >
          {([
            ['client', 'I’m hiring'],
            ['creator', 'I’m a creator'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selectedRole === value}
              onClick={() => handleRoleChange(value)}
              className={cn(
                'h-[40px] px-[8px] rounded-[9px] text-[15px] leading-[1.25] text-center transition-all cursor-pointer',
                selectedRole === value
                  ? 'bg-white text-gray-900 font-semibold dark:bg-black dark:text-[#e7e9ea]'
                  : 'text-gray-500 font-medium hover:text-gray-800 dark:text-[#71767b] dark:hover:text-[#e7e9ea]'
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
              <Input
                id="firstName"
                aria-invalid={errors.firstName ? true : undefined}
                aria-describedby={errors.firstName ? 'firstName-error' : undefined}
                type="text"
                autoComplete="given-name"
                placeholder="First name"
                className={cn(AUTH_FIELD_CLASS, AUTH_FIELD_NO_ICON_CLASS)}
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
              placeholder="Last name"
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
              <option value="">Your creative field</option>
              {CREATOR_CATEGORIES.map((cat) => (
                <option key={cat.id} value={cat.id}>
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
            placeholder="Password"
            className={AUTH_PASSWORD_FIELD_CLASS}
            {...register('password')}
          />
          <p id="password-hint" className="text-[13px] leading-[1.4] text-gray-500 dark:text-[#71767b]">
            At least 8 characters, upper and lower case.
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

        {/* "or" between the two ways in */}
        <p className="text-center text-[14px] text-gray-400 font-medium">or</p>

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

    </AuthLayout>
  );
}
