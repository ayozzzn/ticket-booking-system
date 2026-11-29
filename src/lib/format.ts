import { intlLocale } from '@/i18n';
import { dayKey, formatDay } from '@/lib/calendar';
const priceFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export function formatPrice(cents: number): string {
  return priceFormatter.format(cents / 100);
}

const kztFormatter = new Intl.NumberFormat('ru-KZ', {
  style: 'currency',
  currency: 'KZT',
  maximumFractionDigits: 0,
});

/** Tenge, e.g. "22 500 ₸". */
export function formatKzt(amount: number): string {
  return kztFormatter.format(amount).replace(/\u00a0/g, '\u202f');
}

/** "Sat, 28 Nov 2026" / "Сб, 28 нояб. 2026 г." / "Сб, 28 қар. 2026" (Almaty date). */
export function formatEventDate(iso: string): string {
  return formatDay(dayKey(iso), 'medium');
}

export function formatEventTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(intlLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Almaty',
  });
}

export function ticketsRemaining(tier: { capacity: number; sold: number }): number {
  return Math.max(tier.capacity - tier.sold, 0);
}
