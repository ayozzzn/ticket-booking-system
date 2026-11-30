import { createClient } from '@supabase/supabase-js';

// Connection settings come from environment variables (.env.local locally, Vercel settings in
// production), so no project URL or key is written in the repository. See .env.example.
// The anon key is a public key: what it can do is limited by Row Level Security in the database.
// Never put the service_role key here: everything in this file is sent to every browser.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local (or set them in Vercel).');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);


// Password reset: the link in the "Reset password" email opens the site with
// "#access_token=...&type=recovery". Supabase reads that token, signs the user in
// and fires PASSWORD_RECOVERY — then we open the "set a new password" page.
// The listener is registered right here (not in a component) so the event is never missed.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    window.location.hash = '#/reset-password';
  }
});
