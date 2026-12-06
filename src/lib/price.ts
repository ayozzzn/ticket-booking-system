import { centsToKzt } from '@/hooks/useExchangeRate';
import { hasSessions, minFareKzt, upcomingSessions } from '@/lib/sessions';
import type { EventRecord } from '@/types/ticketing';

/** Lowest ticket price of an event in tenge, or null if we cannot know it yet. */
export function minPriceKzt(event: EventRecord, rate: number | null): number | null {
  // Movies: prices are per ticket type (Adult, Student, Child) in tenge.
  if (hasSessions(event)) {
    const fares = upcomingSessions(event)
      .map(minFareKzt)
      .filter((v): v is number => v !== null);
    return fares.length ? Math.min(...fares) : null;
  }
  // Other events: price in cents, converted with the exchange rate.
  const tiers = event.ticket_tiers;
  if (tiers.length === 0 || rate === null) return null;
  return centsToKzt(Math.min(...tiers.map((tier) => tier.price_cents)), rate);
}

/** Price filter options for the home page. max = the highest allowed price in tenge (inclusive). */
export const PRICE_FILTERS = [
  { id: 'all', label: 'Any price', max: null },
  { id: 'free', label: 'Free', max: 0 },
  { id: '5000', label: 'Up to 5 000 ₸', max: 5000 },
  { id: '10000', label: 'Up to 10 000 ₸', max: 10000 },
  { id: '20000', label: 'Up to 20 000 ₸', max: 20000 },
] as const;

export type PriceFilterId = (typeof PRICE_FILTERS)[number]['id'];

/** True when the event's lowest price fits the filter. Unknown price only matches "Any price". */
export function matchesPrice(price: number | null, filterId: PriceFilterId): boolean {
  const filter = PRICE_FILTERS.find((f) => f.id === filterId);
  if (!filter || filter.max === null) return true;
  return price !== null && price <= filter.max;
}
