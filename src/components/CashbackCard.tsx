import { useEffect, useState } from 'react';
import { Wallet, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatKzt, formatEventDate } from '@/lib/format';
import { t, useI18n } from '@/i18n';

type Entry = { payment_id: string; booking_code: string; kind: 'earned' | 'reversed' | 'spent' | 'restored'; amount_kzt: number; created_at: string };
type Snapshot = { balance: number; history: Entry[] };

export default function CashbackCard({ userId, revision }: { userId: string; revision: unknown }) {
  useI18n();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    setData(null);
    void (async () => {
      try {
        const { data: result, error: failure } = await supabase.rpc('get_my_cashback');
        if (failure) throw failure;
        if (active) setData(result as Snapshot);
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [userId, revision, refresh]);
  useEffect(() => {
    const reload = () => setRefresh(n => n + 1);
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, []);
  return (
    <section className="mt-6 overflow-hidden rounded-3xl bg-cream text-wine-900 shadow-xl shadow-black/20">
      <div className="bg-gradient-to-br from-wine-900 to-crimson p-6 text-cream">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold"><Wallet className="h-6 w-6" />{t('My cashback')}</h2>
          <span className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">10%</span>
        </div>
        <p className="mt-4 text-sm text-cream/80">{t('Cashback balance')}</p>
        <p className="font-display text-4xl font-bold text-gold" aria-live="polite">{data ? formatKzt(data.balance) : '—'}</p>
        <p className="mt-2 text-sm text-cream/80">{t('Earn 10% cashback on paid tickets and use it on your next purchase.')}</p>
      </div>
      <div className="p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xl font-bold">{t('Cashback history')}</h3>
          <button type="button" disabled={loading} onClick={() => setRefresh(n => n + 1)} className="rounded-full p-2 hover:bg-wine-900/10 disabled:opacity-50" aria-label={t('Refresh cashback')}><RefreshCw className="h-5 w-5" /></button>
        </div>
        {loading && <p className="mt-3 text-sm">{t('Loading...')}</p>}
        {error && <p role="alert" className="mt-3 text-sm text-crimson">{t('Could not load cashback. Please refresh.')}</p>}
        {data && data.history.length === 0 && <p className="mt-3 text-sm">{t('No cashback transactions yet.')}</p>}
        {data && <ul className="mt-2 divide-y divide-wine-900/10">{data.history.map(entry => (
          <li key={`${entry.payment_id}-${entry.kind}`} className="flex items-center justify-between gap-3 py-3">
            <div><p className="font-semibold">{t(({ earned: 'Cashback earned', reversed: 'Cashback reversed', spent: 'Cashback spent', restored: 'Cashback returned' } as const)[entry.kind])}</p><p className="text-xs text-wine-900/65">{entry.booking_code} · {formatEventDate(entry.created_at)}</p></div>
            <span className={`shrink-0 font-semibold ${entry.amount_kzt > 0 ? 'text-emerald-700' : 'text-crimson'}`}>{entry.amount_kzt > 0 ? '+' : '−'}{formatKzt(Math.abs(entry.amount_kzt))}</span>
          </li>
        ))}</ul>}
        {data && data.history.length === 50 && <p className="mt-2 text-xs">{t('Showing the latest 50 transactions.')}</p>}
      </div>
    </section>
  );
}
