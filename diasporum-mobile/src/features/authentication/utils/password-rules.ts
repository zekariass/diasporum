/**
 * Client-side password guidance for registration and reset. The backend
 * enforces 8–128 characters; the letter + number rules are an extra
 * client-side strength floor shown as a live checklist.
 */

import { t } from '@/core/i18n';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export interface PasswordRule {
  readonly key: 'length' | 'letter' | 'number';
  readonly label: string;
  readonly met: boolean;
}

export function passwordRules(password: string): PasswordRule[] {
  return [
    {
      key: 'length',
      label: t('auth.passwordMinLength', { count: PASSWORD_MIN }),
      met: password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX,
    },
    { key: 'letter', label: t('auth.passwordLetter'), met: /\p{L}/u.test(password) },
    { key: 'number', label: t('auth.passwordNumber'), met: /\d/.test(password) },
  ];
}

export function isPasswordAcceptable(password: string): boolean {
  return passwordRules(password).every((r) => r.met);
}

export function isValidEmail(email: string): boolean {
  return /^\S+@\S+\.\S+$/.test(email.trim());
}
