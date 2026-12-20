import { useState, useRef, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/shared/PasswordInput';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';
import { AuthLayout, AuthOr } from '@/layouts/AuthLayout';
import { RoleChoice, CreativeFieldChips, MAX_CREATIVE_FIELDS } from '@/components/auth/AuthChoices';
import { VerifyCodeStep } from '@/components/auth/VerifyCodeStep';
import { useAuth, api } from '@/contexts/AuthContext';
import {
  signUpSchema,
  type SignUpFormData,
} from '@/lib/validations/authSchemas';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/sonner';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_PASSWORD_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_GOOGLE_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_FIELD_GROUP_CLASS,
  AUTH_ERROR_CLASS,
  AUTH_FOOTNOTE_CLASS,
} from '@/components/auth/authFormStyles';


type Step = 'role' | 'name' | 'fields' | 'account';

export function Register() {
  const navigate = useNavigate();
  const { register: registerUser, login, loginWithGoogle } = useAuth();
  useSEO({ title: 'Join MyArteLab', noindex: true });
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRole, setSelectedRole] = useState<'client' | 'creator'>('client');
  // Sign up in short steps: who you are, your name, (creators) what you do, then your login.
  const [step, setStep] = useState<Step>('role');
  const [fields, setFields] = useState<string[]>([]);
  const [fieldsError, setFieldsError] = useState('');
  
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
    trigger,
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
      setFields([]);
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
        category: data.role === 'creator' && fields.length ? fields : undefined,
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

  const steps: Step[] = selectedRole === 'creator' ? ['role', 'name', 'fields', 'account'] : ['role', 'name', 'account'];
  const stepIndex = steps.indexOf(step);
  const goBack = stepIndex > 0 ? () => setStep(steps[stepIndex - 1]) : undefined;
  const goNext = async () => {
    if (step === 'name' && !(await trigger(['firstName', 'lastName']))) return;
    if (step === 'fields' && fields.length === 0) {
      setFieldsError('Pick at least one');
      return;
    }
    setStep(steps[stepIndex + 1]);
  };
  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    if (step === 'account') return handleSubmit(onSubmit)(e);
    e.preventDefault();
    void goNext();
  };
  const signInHref = (() => {
    const redirect = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('redirect') : null;
    return redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login';
  })();

  const nextButton = (
    <button type="submit" form="register-form" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
      {isLoading ? <Spinner size="sm" variant="white" /> : step === 'account' ? 'Create account' : 'Next'}
    </button>
  );

  const screen = {
    role: { title: 'Join MyArteLab', subtitle: 'How will you use MyArteLab?' },
    name: { title: 'What’s your name?', subtitle: selectedRole === 'creator' ? 'This is how clients will see you.' : 'This is how creatives will see you.' },
    fields: { title: 'What do you do?', subtitle: `Pick up to ${MAX_CREATIVE_FIELDS}.` },
    account: { title: 'Create your login', subtitle: 'You’ll use this to sign in.' },
  }[step];

  return (
    <AuthLayout
      title={screen.title}
      subtitle={screen.subtitle}
      onBack={goBack}
      step={step === 'role' ? undefined : { current: stepIndex + 1, total: steps.length }}
      legal={step === 'account' || step === 'role'}
      actions={
        step === 'role' ? (
          <>
            {nextButton}
            <AuthOr />
            <GoogleAuthButton text="Continue with Google" disabled={isLoading} className={AUTH_GOOGLE_BUTTON_CLASS} />
            <p className={`pt-4 ${AUTH_FOOTNOTE_CLASS}`}>
              Already have an account?{' '}
              <Link to={signInHref} className="font-semibold text-[#9747FF] hover:underline">
                Sign in
              </Link>
            </p>
          </>
        ) : (
          nextButton
        )
      }
    >
      <form id="register-form" onSubmit={onFormSubmit} className={AUTH_FORM_CLASS} noValidate>
        {step === 'role' && <RoleChoice value={selectedRole} onChange={handleRoleChange} />}

        {step === 'name' && (
          <>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="firstName" className={AUTH_LABEL_CLASS}>First name</Label>
              <Input
                id="firstName"
                aria-invalid={errors.firstName ? true : undefined}
                aria-describedby={errors.firstName ? 'firstName-error' : undefined}
                type="text"
                autoComplete="given-name"
                autoFocus
                className={AUTH_FIELD_CLASS}
                {...register('firstName')}
              />
              {errors.firstName && <p id="firstName-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.firstName.message}</p>}
            </div>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="lastName" className={AUTH_LABEL_CLASS}>Last name</Label>
              <Input
                id="lastName"
                aria-invalid={errors.lastName ? true : undefined}
                aria-describedby={errors.lastName ? 'lastName-error' : undefined}
                type="text"
                autoComplete="family-name"
                className={AUTH_FIELD_CLASS}
                {...register('lastName')}
              />
              {errors.lastName && <p id="lastName-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.lastName.message}</p>}
            </div>
          </>
        )}

        {step === 'fields' && (
          <div>
            <CreativeFieldChips
              value={fields}
              onChange={(next) => {
                setFields(next);
                setFieldsError('');
                setValue('category', next[0] || '');
              }}
            />
            {fieldsError && <p role="alert" className={`pt-4 ${AUTH_ERROR_CLASS}`}>{fieldsError}</p>}
          </div>
        )}

        {step === 'account' && (
          <>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="email" className={AUTH_LABEL_CLASS}>Email</Label>
              <Input
                id="email"
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? 'email-error' : undefined}
                type="email"
                autoComplete="email"
                inputMode="email"
                autoFocus
                className={AUTH_FIELD_CLASS}
                {...register('email')}
              />
              {errors.email && <p id="email-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.email.message}</p>}
            </div>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="password" className={AUTH_LABEL_CLASS}>Password</Label>
              <PasswordInput
                id="password"
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? 'password-error' : 'password-hint'}
                autoComplete="new-password"
                className={AUTH_PASSWORD_FIELD_CLASS}
                {...register('password')}
              />
              {errors.password ? (
                <p id="password-error" role="alert" className={AUTH_ERROR_CLASS}>{errors.password.message}</p>
              ) : (
                <p id="password-hint" className="pt-2 text-[13px] text-gray-500 dark:text-[#71767b]">At least 8 characters, upper and lower case.</p>
              )}
            </div>
          </>
        )}
      </form>
    </AuthLayout>
  );
}
