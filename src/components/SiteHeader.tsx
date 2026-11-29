import { Ticket } from 'lucide-react';
import type { Route } from '@/hooks/useRoute';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useSession } from '@/hooks/useSession';
import { supabase } from '@/lib/supabase';

import LanguageSwitcher from '@/components/LanguageSwitcher';
import { t, useI18n } from '@/i18n';
interface SiteHeaderProps {
  activeRoute: Route['name'];
}

type NavItem = { label: string; href: string; route: Route['name']; highlight?: boolean };

const BASE_ITEMS: NavItem[] = [
  { label: 'Events', href: '#/', route: 'home' },
  { label: 'Feedback', href: '#/feedback', route: 'feedback' },
];

const GUEST_ITEMS: NavItem[] = [
  { label: 'Log in', href: '#/login', route: 'login' },
  { label: 'Sign up', href: '#/register', route: 'register', highlight: true },
];

const USER_ITEMS: NavItem[] = [{ label: 'My profile', href: '#/profile', route: 'profile' }];
// Shown only to accounts with admin rights. They log in like everyone else.
const ADMIN_ITEMS: NavItem[] = [{ label: 'Admin', href: '#/admin', route: 'admin' }];

export default function SiteHeader({ activeRoute }: SiteHeaderProps) {
  useI18n(); // re-render when the language changes
  const { session } = useSession();
  const isAdmin = useIsAdmin();
  const items = [...BASE_ITEMS, ...(session ? USER_ITEMS : GUEST_ITEMS), ...(session && isAdmin ? ADMIN_ITEMS : [])];

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.hash = '#/';
  }

  return (
    <header className="sticky top-0 z-40 border-b border-gold/20 bg-wine-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a href="#/" className="group flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-crimson text-cream ring-1 ring-cream/25 transition group-hover:bg-crimson-bright">
            <Ticket className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="font-display text-3xl font-bold text-cream">Kesh</span>
        </a>

        <nav className="flex items-center gap-1 sm:gap-2" aria-label={t('Main')}>
          {items.map((item) => {
            const isActive = item.route === activeRoute;
            const style = isActive
              ? 'bg-cream font-semibold text-wine-900'
              : item.highlight
                ? 'bg-crimson font-semibold text-cream hover:bg-crimson-bright'
                : 'text-cream-dim hover:bg-cream/10 hover:text-cream';
            return (
              <a
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={`rounded-full px-3 py-2 text-sm transition sm:px-4 ${style}`}
              >
                {t(item.label)}
              </a>
            );
          })}

          {session && (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full px-3 py-2 text-sm text-cream-dim transition hover:bg-cream/10 hover:text-cream sm:px-4"
            >
              {t('Log out')}
            </button>
          )}
          <LanguageSwitcher />
        </nav>
      </div>
    </header>
  );
}
