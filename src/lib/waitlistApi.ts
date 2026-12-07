import { apiRequest } from '@/lib/apiClient';
import { getLang } from '@/i18n';

export interface WaitlistResult {
  joined: boolean;
  already_waiting: boolean;
}

/** Leave an email for a sold-out ticket type or movie session. The login token is sent when there is one. */
export function joinWaitlist(tierId: string, email: string): Promise<WaitlistResult> {
  return apiRequest<WaitlistResult>('/api/waitlist', {
    method: 'POST',
    body: JSON.stringify({ tierId, email, lang: getLang() }),
  }, 'optional');
}
