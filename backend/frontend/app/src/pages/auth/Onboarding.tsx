import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { CREATOR_CATEGORIES } from '@/lib/validations/authSchemas';
import { RoleChoice, CreativeFieldChips, MAX_CREATIVE_FIELDS, type AccountRole } from '@/components/auth/AuthChoices';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_FIELD_GROUP_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_ERROR_CLASS,
} from '@/components/auth/authFormStyles';

const VALID_IDS = new Set<string>(CREATOR_CATEGORIES.map((c) => c.id));

/** The user's saved categories, as ids (older accounts may hold a display name). */
function initialFields(category: unknown): string[] {
  const raw = Array.isArray(category) ? category : category ? [category] : [];
  return raw
    .map((c) => {
      const s = String(c);
      if (VALID_IDS.has(s)) return s;
      return CREATOR_CATEGORIES.find((x) => x.name.toLowerCase() === s.toLowerCase())?.id || '';
    })
    .filter(Boolean)
    .slice(0, MAX_CREATIVE_FIELDS);
}

type Step = 'role' | 'fields' | 'details';

/** Finishing an account (Google sign-ups land here): one question per screen, Next, Next, Finish. */
export function Onboarding() {
  useSEO({ title: 'Set up your account', noindex: true });
  const navigate = useNavigate();
  const { user, completeOnboarding } = useAuth();

  const [step, setStep] = useState<Step>('role');
  const [role, setRole] = useState<AccountRole>(user?.role === 'creator' ? 'creator' : 'client');
  const [fields, setFields] = useState<string[]>(() => initialFields(user?.category));
  const [country, setCountry] = useState(user?.location?.country || 'Nigeria');
  const [state, setState] = useState(user?.location?.state || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const steps: Step[] = role === 'creator' ? ['role', 'fields', 'details'] : ['role', 'details'];
  const stepIndex = steps.indexOf(step);
  const isLast = stepIndex === steps.length - 1;

  const finish = async () => {
    setIsLoading(true);
    try {
      await completeOnboarding({
        role,
        category: role === 'creator' ? fields : undefined,
        location: { country: country.trim() || 'Nigeria', state: state.trim(), localArea: user?.location?.localArea || '' },
        bio: user?.bio || '',
        phoneNumber: phoneNumber.trim(),
      });
      navigate('/home');
    } catch (err) {
      const data = (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data;
      setError(data?.error || data?.message || 'Could not save your profile. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (step === 'fields' && fields.length === 0) {
      setError('Pick at least one');
      return;
    }
    if (isLast) void finish();
    else setStep(steps[stepIndex + 1]);
  };

  const screen = {
    role: { title: 'How will you use MyArteLab?', subtitle: 'You can change this later.' },
    fields: { title: 'What do you do?', subtitle: `Pick up to ${MAX_CREATIVE_FIELDS}.` },
    details: { title: 'Where are you based?', subtitle: role === 'creator' ? 'So clients near you can find you.' : 'So we can show you creatives near you.' },
  }[step];

  return (
    <AuthLayout
      title={screen.title}
      subtitle={screen.subtitle}
      onBack={stepIndex > 0 ? () => { setError(''); setStep(steps[stepIndex - 1]); } : undefined}
      step={{ current: stepIndex + 1, total: steps.length }}
      actions={
        <button type="submit" form="onboarding-form" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? <Spinner size="sm" variant="white" srLabel="Saving" /> : isLast ? 'Finish' : 'Next'}
        </button>
      }
    >
      <form id="onboarding-form" onSubmit={handleSubmit} className={AUTH_FORM_CLASS} noValidate data-testid="onboarding">
        {step === 'role' && <RoleChoice value={role} onChange={(r) => { setRole(r); setError(''); }} />}

        {step === 'fields' && <CreativeFieldChips value={fields} onChange={(next) => { setFields(next); setError(''); }} />}

        {step === 'details' && (
          <>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="country" className={AUTH_LABEL_CLASS}>Country</Label>
              <Input id="country" autoComplete="country-name" value={country} onChange={(e) => setCountry(e.target.value)} className={AUTH_FIELD_CLASS} />
            </div>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="state" className={AUTH_LABEL_CLASS}>State or city</Label>
              <Input id="state" autoComplete="address-level1" value={state} onChange={(e) => setState(e.target.value)} className={AUTH_FIELD_CLASS} />
            </div>
            <div className={AUTH_FIELD_GROUP_CLASS}>
              <Label htmlFor="phoneNumber" className={AUTH_LABEL_CLASS}>
                Phone <span className="text-gray-400 dark:text-[#71767b] font-normal">(optional)</span>
              </Label>
              <Input id="phoneNumber" type="tel" inputMode="tel" autoComplete="tel" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} className={AUTH_FIELD_CLASS} />
            </div>
          </>
        )}

        {error && <p role="alert" className={AUTH_ERROR_CLASS}>{error}</p>}
      </form>
    </AuthLayout>
  );
}
