import { supabase } from '@/lib/supabase';
import { translateError } from '@/i18n';

/** Error with the message in the site language; `original` keeps the English text for checks in code. */
export class ApiError extends Error {
  constructor(public original: string) {
    super(translateError(original));
    this.name = 'ApiError';
  }
}
/** English text of an error, for comparisons like `=== 'Event not found'`. */
export const errorKey = (error: unknown) => (error instanceof ApiError ? error.original : error instanceof Error ? error.message : '');

const apiBase = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '');
if (!apiBase) throw new Error('Missing VITE_API_BASE_URL. Set it in .env.local or Vercel settings.');

/** auth: false = anonymous, true = login required, 'optional' = send the login token when there is one. */
export async function apiRequest<T>(path: string, options: RequestInit = {}, auth: boolean | 'optional' = false): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (auth) {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (session?.access_token && !error) headers.set('Authorization', `Bearer ${session.access_token}`);
    else if (auth === true) throw new ApiError('Please sign in first.');
  }
  let response: Response;
  try { response = await fetch(`${apiBase}${path}`, { ...options, headers }); }
  catch { throw new ApiError('Cannot reach the Kesh backend. Check the server URL and connection.'); }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Backend request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}
