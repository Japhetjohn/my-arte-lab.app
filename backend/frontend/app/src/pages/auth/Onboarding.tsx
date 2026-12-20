import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { useAuth } from '@/contexts/AuthContext';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { CREATOR_CATEGORIES } from '@/lib/validations/authSchemas';
import { cn } from '@/lib/utils';
import { useSEO } from '@/hooks/useSEO';
import {
  AUTH_FIELD_CLASS,
  AUTH_FIELD_NO_ICON_CLASS,
  AUTH_PRIMARY_BUTTON_CLASS,
  AUTH_FORM_CLASS,
  AUTH_FIELD_GROUP_CLASS,
  AUTH_LABEL_CLASS,
  AUTH_ERROR_CLASS,
  AUTH_ICON_CLASS,
} from '@/components/auth/authFormStyles';

const MAX_FIELDS = 3;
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
    .slice(0, MAX_FIELDS);
}

export function Onboarding() {
  useSEO({ title: 'Onboarding', noindex: true });
  const navigate = useNavigate();
  const { user, completeOnboarding } = useAuth();

  const [role, setRole] = useState<'client' | 'creator'>(user?.role === 'creator' ? 'creator' : 'client');
  const [fields, setFields] = useState<string[]>(() => initialFields(user?.category));
  const [country, setCountry] = useState(user?.location?.country || 'Nigeria');
  const [state, setState] = useState(user?.location?.state || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const toggleField = (id: string) => {
    setError('');
    setFields((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : prev.length >= MAX_FIELDS ? prev : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role === 'creator' && fields.length === 0) {
      setError('Choose at least one creative field.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      await completeOnboarding({
        role,
        category: role === 'creator' ? fields : undefined,
        location: { country: country.trim() || 'Nigeria', state: state.trim(), localArea: user?.location?.localArea || '' },
        bio: bio.trim(),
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

  return (
    <AuthLayout minimal title="Set up your profile" subtitle="A few details so we can show you the right work.">
      <form onSubmit={handleSubmit} className={AUTH_FORM_CLASS} noValidate data-testid="onboarding">
        {/* Account type: the same switch as sign-up */}
        <div role="radiogroup" aria-label="Account type" className="grid grid-cols-2 gap-[4px] p-[4px] bg-black/[0.04] rounded-[14px] dark:bg-[#202327]">
          {([
            ['client', 'Client (hire talent)'],
            ['creator', 'Creator (get booked)'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={role === value}
              onClick={() => { setRole(value); setError(''); }}
              className={cn(
                'h-[48px] px-[8px] rounded-[11px] text-[14px] leading-[1.25] text-center transition-all cursor-pointer',
                role === value ? 'bg-white text-gray-900 font-semibold shadow-sm dark:bg-black dark:text-[#e7e9ea]' : 'text-gray-500 font-medium hover:text-gray-800 dark:text-[#71767b] dark:hover:text-[#e7e9ea]'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {role === 'creator' && (
          <div className={AUTH_FIELD_GROUP_CLASS}>
            <p id="fields-label" className={AUTH_LABEL_CLASS}>
              Your creative fields <span className="text-gray-400 font-normal">(up to {MAX_FIELDS})</span>
            </p>
            <div role="group" aria-labelledby="fields-label" className="flex flex-wrap gap-[8px]">
              {CREATOR_CATEGORIES.map((cat) => {
                const on = fields.includes(cat.id);
                const full = !on && fields.length >= MAX_FIELDS;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={on}
                    disabled={full}
                    onClick={() => toggleField(cat.id)}
                    className={cn(
                      'min-h-[40px] px-[14px] rounded-full text-[14px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                      on ? 'bg-[#9747FF] text-white font-medium' : 'bg-black/[0.04] text-gray-700 hover:bg-black/[0.07] dark:bg-[#202327] dark:text-[#e7e9ea] dark:hover:bg-[#26292d]'
                    )}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-[12px]">
          <div className={`${AUTH_FIELD_GROUP_CLASS} min-w-0`}>
            <Label htmlFor="country" className={AUTH_LABEL_CLASS}>Country</Label>
            <div className="relative">
              <MapPin className={AUTH_ICON_CLASS} />
              <Input id="country" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Nigeria" className={AUTH_FIELD_CLASS} />
            </div>
          </div>
          <div className={`${AUTH_FIELD_GROUP_CLASS} min-w-0`}>
            <Label htmlFor="state" className={AUTH_LABEL_CLASS}>State or city</Label>
            <Input id="state" value={state} onChange={(e) => setState(e.target.value)} placeholder="Lagos" className={`${AUTH_FIELD_CLASS} ${AUTH_FIELD_NO_ICON_CLASS}`} />
          </div>
        </div>

        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="phoneNumber" className={AUTH_LABEL_CLASS}>
            Phone <span className="text-gray-400 font-normal">(optional)</span>
          </Label>
          <Input id="phoneNumber" type="tel" inputMode="tel" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} placeholder="+234 801 234 5678" className={`${AUTH_FIELD_CLASS} ${AUTH_FIELD_NO_ICON_CLASS}`} />
        </div>

        <div className={AUTH_FIELD_GROUP_CLASS}>
          <Label htmlFor="bio" className={AUTH_LABEL_CLASS}>
            Bio <span className="text-gray-400 font-normal">(optional)</span>
          </Label>
          <Textarea
            id="bio"
            variant="line"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={role === 'creator' ? 'What you make and the work you love' : 'The kind of work you are looking for'}
            className="resize-none"
          />
        </div>

        {error && <p role="alert" className={AUTH_ERROR_CLASS}>{error}</p>}

        <button type="submit" disabled={isLoading} className={AUTH_PRIMARY_BUTTON_CLASS}>
          {isLoading ? <Spinner size="sm" variant="white" srLabel="Saving" /> : 'Continue'}
        </button>
      </form>
    </AuthLayout>
  );
}
