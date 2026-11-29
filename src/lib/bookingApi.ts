import { getLang } from '@/i18n';
import { apiRequest, errorKey } from '@/lib/apiClient';
import type { BookingReceipt, EventRecord, Seat, TransferResult } from '@/types/ticketing';

const EVENT_SELECT = '*, ticket_tiers(*)';

function sortEvent(event: EventRecord): EventRecord {
  return {
    ...event,
    ticket_tiers: [...event.ticket_tiers].sort((a, b) => a.price_cents - b.price_cents),
  };
}

export async function fetchEvents(): Promise<EventRecord[]> {
  const data = await apiRequest<EventRecord[]>('/api/events');
  return data.map(sortEvent);
}

export async function fetchEvent(eventId: string): Promise<EventRecord | null> {
  try {
    const data = await apiRequest<EventRecord>(`/api/events/${encodeURIComponent(eventId)}`);
    return sortEvent(data);
  } catch (error) {
    if (errorKey(error) === 'Event not found') return null;
    throw error;
  }
}

interface CreateBookingInput {
  tierId: string;
  quantity: number;
  customerName: string;
  customerEmail: string;
}

/** Creates a PENDING booking: the tickets are held for a few minutes until the payment is confirmed. */
export async function createBooking(input: CreateBookingInput): Promise<BookingReceipt> {
  const data = await apiRequest<unknown>('/api/bookings', {
    method: 'POST', body: JSON.stringify(input),
  }, 'optional'); // logged-in customers get the booking linked to their account
  if (!isBookingReceipt(data)) throw new Error('Invalid booking confirmation from backend.');
  return data;
}

export async function fetchTierSeats(tierId: string): Promise<Seat[]> {
  const data = await apiRequest<unknown>(`/api/tiers/${encodeURIComponent(tierId)}/seats`);
  return Array.isArray(data) ? (data as Seat[]) : [];
}

interface CreateSeatBookingInput {
  tierId: string;
  seatIds: string[];
  customerName: string;
  customerEmail: string;
}

/** Like createBooking, but for chosen seats. Also PENDING: the seats are held until the payment is confirmed. */
export async function createSeatBooking(input: CreateSeatBookingInput): Promise<BookingReceipt> {
  const data = await apiRequest<unknown>('/api/bookings/seats', {
    method: 'POST', body: JSON.stringify(input),
  }, 'optional');
  if (!isBookingReceipt(data)) throw new Error('Invalid booking confirmation from backend.');
  return data;
}

interface CreateFareBookingInput {
  tierId: string;
  /** Seats for a session with a seat map, null otherwise. */
  seatIds: string[] | null;
  fares: { fareId: string; quantity: number }[];
  customerName: string;
  customerEmail: string;
}

/** Movie session with ticket types (Adult / Student / Child). Also PENDING until paid. */
export async function createFareBooking(input: CreateFareBookingInput): Promise<BookingReceipt> {
  const data = await apiRequest<unknown>('/api/bookings/fares', {
    method: 'POST', body: JSON.stringify(input),
  }, 'optional');
  if (!isBookingReceipt(data)) throw new Error('Invalid booking confirmation from backend.');
  return data;
}

export async function fetchBooking(code: string, email: string): Promise<BookingReceipt | null> {
  let data: unknown;
  try {
    data = await apiRequest<unknown>('/api/bookings/lookup', {
      method: 'POST', body: JSON.stringify({ code, email }),
    });
  } catch (error) {
    if (errorKey(error) === 'Booking not found') return null;
    throw error;
  }
  if (!isBookingReceipt(data)) throw new Error('Invalid booking response from backend.');
  return data;
}

export async function cancelBooking(code: string, email: string): Promise<BookingReceipt> {
  const data = await apiRequest<unknown>('/api/bookings/cancel', {
    method: 'POST', body: JSON.stringify({ code, email }),
  });
  if (!isBookingReceipt(data)) throw new Error('Invalid cancellation response from backend.');
  return data;
}

/** Guest flow: the booking code and email prove ownership. */
export const transferBooking = (code: string, email: string, newName: string, newEmail: string) =>
  apiRequest<TransferResult>('/api/bookings/transfer', {
    method: 'POST', body: JSON.stringify({ code, email, newName, newEmail, lang: getLang() }),
  });

function isBookingReceipt(value: unknown): value is BookingReceipt {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.booking_code === 'string' &&
    typeof v.event_title === 'string' &&
    typeof v.quantity === 'number' &&
    typeof v.total_cents === 'number' &&
    (v.status === 'confirmed' || v.status === 'cancelled' || v.status === 'pending' || v.status === 'expired') &&
    (v.cancelled_at === null || typeof v.cancelled_at === 'string')
  );
}
