import { useState, useEffect, forwardRef } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff, Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PasswordInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  showStrength?: boolean;
  label?: string;
  error?: string;
  leftIcon?: React.ReactNode;
}

interface StrengthRequirement {
  label: string;
  test: (password: string) => boolean;
}

const requirements: StrengthRequirement[] = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'At least one uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'At least one lowercase letter', test: (p) => /[a-z]/.test(p) },
];

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ showStrength = false, label, error, leftIcon, className, ...props }, ref) => {
    const [showPassword, setShowPassword] = useState(false);
    const errorId = error && props.id ? `${props.id}-error` : undefined;
    const [currentValue, setCurrentValue] = useState(String(props.value || props.defaultValue || ''));

    useEffect(() => {
      if (props.value !== undefined) {
        setCurrentValue(String(props.value));
      }
    }, [props.value]);

    const password = currentValue;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setCurrentValue(e.target.value);
      props.onChange?.(e);
    };

    const getStrength = () => {
      const passed = requirements.filter((req) => req.test(password)).length;
      return (passed / requirements.length) * 100;
    };

    const getStrengthLabel = () => {
      const passed = requirements.filter((req) => req.test(password)).length;
      if (passed === 0) return '';
      if (passed === 1) return 'Weak';
      if (passed === 2) return 'Medium';
      return 'Strong';
    };

    const getStrengthColor = () => {
      const passed = requirements.filter((req) => req.test(password)).length;
      if (passed <= 1) return 'bg-red-500';
      if (passed === 2) return 'bg-amber-500';
      return 'bg-green-500';
    };

    return (
      <div className="space-y-2">
        {label && (
          <label htmlFor={props.id} className="block text-[14px] font-medium text-gray-500 dark:text-[#71767b]">
            {label}
          </label>
        )}
        <div className="relative">
          {leftIcon && (
            <div className="absolute left-[16px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10 flex items-center justify-center">
              {leftIcon}
            </div>
          )}
          <Input
            ref={ref}
            type={showPassword ? 'text' : 'password'}
            className={cn(
              'h-[56px] pr-10',
              leftIcon && 'pl-10',
              error && 'border-red-500 focus-visible:ring-red-500',
              className
            )}
            aria-invalid={error ? true : props['aria-invalid']}
            aria-describedby={errorId || props['aria-describedby']}
            {...props}
            onChange={handleChange}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="absolute right-0 top-0 h-full w-[44px] px-0 has-[>svg]:px-0 py-2 justify-end rounded-[10px] hover:bg-transparent focus-visible:ring-2 focus-visible:ring-[#9747FF]/40"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            aria-controls={props.id}
          >
            {showPassword ? (
              <EyeOff className="h-[18px] w-[18px] text-gray-400" />
            ) : (
              <Eye className="h-[18px] w-[18px] text-gray-400" />
            )}
          </Button>
        </div>

        {error && (
          <p id={errorId} role="alert" className="text-[14px] leading-[1.4] text-red-500 font-medium">
            {error}
          </p>
        )}

        {showStrength && password.length > 0 && (
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-500 dark:text-[#71767b]">Password strength:</span>
              <span className={cn(
                'font-medium',
                getStrength() <= 40 ? 'text-red-500' :
                getStrength() <= 80 ? 'text-amber-500' : 'text-green-500'
              )}>
                {getStrengthLabel()}
              </span>
            </div>
            <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden dark:bg-[#2f3336]">
              <div
                className={cn('h-full transition-all duration-300', getStrengthColor())}
                style={{ width: `${getStrength()}%` }}
              />
            </div>
            <ul className="space-y-1 pt-1">
              {requirements.map((req, index) => {
                const passed = req.test(password);
                return (
                  <li
                    key={index}
                    className={cn(
                      'flex items-center gap-1.5 text-xs transition-colors',
                      passed ? 'text-green-600' : 'text-gray-400'
                    )}
                  >
                    {passed ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <X className="w-3 h-3" />
                    )}
                    {req.label}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    );
  }
);

PasswordInput.displayName = 'PasswordInput';
