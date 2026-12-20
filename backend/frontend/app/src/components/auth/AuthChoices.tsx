import { cn } from '@/lib/utils';
import { CREATOR_CATEGORIES } from '@/lib/validations/authSchemas';

export type AccountRole = 'client' | 'creator';
export const MAX_CREATIVE_FIELDS = 3;

const ROLES: ReadonlyArray<readonly [AccountRole, string, string]> = [
  ['client', 'I’m hiring', 'Find and book creatives for your work.'],
  ['creator', 'I’m a creator', 'Show your work and get booked.'],
];

/** Hiring or creating: two rows with a round check, no boxes. */
export function RoleChoice({ value, onChange }: { value: AccountRole; onChange: (role: AccountRole) => void }) {
  return (
    <div role="radiogroup" aria-label="Account type" className="flex flex-col gap-3">
      {ROLES.map(([role, label, line]) => {
        const on = value === role;
        return (
          <button
            key={role}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(role)}
            className={cn(
              'w-full flex items-center gap-4 px-4 py-4 rounded-[16px] text-left outline-none cursor-pointer transition-colors',
              on ? 'bg-[#9747FF]/[0.08] dark:bg-[#9747FF]/[0.14]' : 'bg-black/[0.03] dark:bg-[#16181c] hover:bg-black/[0.05] dark:hover:bg-[#202327]'
            )}
          >
            <span className="flex-1 min-w-0">
              <span className="block text-[16px] font-semibold text-[#181d27] dark:text-[#e7e9ea]">{label}</span>
              <span className="block mt-0.5 text-[14px] text-[#4b5563] dark:text-[#71767b]">{line}</span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'w-[22px] h-[22px] shrink-0 rounded-full flex items-center justify-center transition-colors',
                on ? 'bg-[#9747FF]' : 'shadow-[inset_0_0_0_2px_#d5d8dd] dark:shadow-[inset_0_0_0_2px_#333639]'
              )}
            >
              {on && <span className="w-2 h-2 rounded-full bg-white" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Creative fields as rounded chips: tap to pick, up to three. */
export function CreativeFieldChips({ value, onChange }: { value: string[]; onChange: (fields: string[]) => void }) {
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((f) => f !== id) : value.length >= MAX_CREATIVE_FIELDS ? value : [...value, id]);
  return (
    <div role="group" aria-label="Creative fields" className="flex flex-wrap gap-2.5">
      {CREATOR_CATEGORIES.map((cat) => {
        const on = value.includes(cat.id);
        const full = !on && value.length >= MAX_CREATIVE_FIELDS;
        return (
          <button
            key={cat.id}
            type="button"
            aria-pressed={on}
            disabled={full}
            onClick={() => toggle(cat.id)}
            className={cn(
              'min-h-[42px] px-4 rounded-full text-[15px] transition-colors cursor-pointer outline-none disabled:opacity-40 disabled:cursor-not-allowed',
              on
                ? 'bg-[#9747FF] text-white font-medium'
                : 'bg-black/[0.04] text-[#181d27] dark:bg-[#16181c] dark:text-[#e7e9ea] hover:bg-black/[0.07] dark:hover:bg-[#202327]'
            )}
          >
            {cat.name}
          </button>
        );
      })}
    </div>
  );
}
