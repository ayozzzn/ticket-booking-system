import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Star, Trash2, X } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { supabase } from '@/lib/supabase';
import { deleteEventReview } from '@/lib/reviewsApi';

type SiteItem = { id: string; rating: number; category: string; comment: string; display_name: string; created_at: string };
type EventItem = {
  id: string; rating: number; mood: string | null; comment: string; display_name: string; created_at: string;
  events: { title: string } | { title: string }[] | null;
};
type Kind = 'site' | 'event';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const selectClass = 'rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm';
const titleOf = (e: EventItem) => (Array.isArray(e.events) ? e.events[0]?.title : e.events?.title) ?? '—';

function Stars({ value }: { value: number }) {
  return <span className="flex gap-0.5" aria-label={`${value} out of 5 stars`}>{[1, 2, 3, 4, 5].map(n => <Star key={n} size={15} className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-stone-200'} />)}</span>;
}

export default function AdminFeedback() {
  const [kind, setKind] = useState<Kind>('site');
  const [siteItems, setSiteItems] = useState<SiteItem[]>([]);
  const [eventItems, setEventItems] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [period, setPeriod] = useState<'all' | 'week'>('all');
  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [eventFilter, setEventFilter] = useState('all');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [site, ev] = await Promise.all([
        apiRequest<SiteItem[]>('/api/feedback'),
        supabase.from('event_reviews').select('id,rating,mood,comment,display_name,created_at,events(title)').order('created_at', { ascending: false }).limit(500),
      ]);
      if (ev.error) throw new Error(ev.error.message);
      setSiteItems(site);
      setEventItems((ev.data ?? []) as unknown as EventItem[]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load feedback.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function removeSite(item: SiteItem) {
    if (!window.confirm(`Delete the feedback by ${item.display_name}?`)) return;
    try { await apiRequest<{ deleted: boolean }>(`/api/feedback/${encodeURIComponent(item.id)}`, { method: 'DELETE' }, true); setError(''); setNotice('Feedback deleted.'); await load(); }
    catch (e) { setNotice(''); setError(e instanceof Error ? e.message : 'Could not delete the feedback.'); }
  }
  async function removeEvent(item: EventItem) {
    if (!window.confirm(`Delete the review by ${item.display_name}?`)) return;
    try { await deleteEventReview(item.id); setError(''); setNotice('Review deleted.'); await load(); }
    catch (e) { setNotice(''); setError(e instanceof Error ? e.message : 'Could not delete the review.'); }
  }

  const categoryOptions = useMemo(() => Array.from(new Set(siteItems.map(i => i.category))), [siteItems]);
  const eventOptions = useMemo(() => Array.from(new Set(eventItems.map(titleOf))).sort(), [eventItems]);

  const q = search.trim().toLowerCase();
  const baseMatch = (iso: string, rating: number, name: string, comment: string) =>
    (period === 'all' || Date.now() - new Date(iso).getTime() <= WEEK_MS) &&
    (starFilter === null || rating === starFilter) &&
    (!q || name.toLowerCase().includes(q) || comment.toLowerCase().includes(q));

  const siteVisible = useMemo(
    () => siteItems.filter(i => baseMatch(i.created_at, i.rating, i.display_name, i.comment) && (categoryFilter === 'all' || i.category === categoryFilter)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [siteItems, period, starFilter, q, categoryFilter]);
  const eventVisible = useMemo(
    () => eventItems.filter(i => baseMatch(i.created_at, i.rating, i.display_name, i.comment) && (eventFilter === 'all' || titleOf(i) === eventFilter)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eventItems, period, starFilter, q, eventFilter]);

  const filtering = period !== 'all' || starFilter !== null || q !== '' || categoryFilter !== 'all' || eventFilter !== 'all';
  function resetFilters() { setPeriod('all'); setStarFilter(null); setSearch(''); setCategoryFilter('all'); setEventFilter('all'); }
  const total = kind === 'site' ? siteItems.length : eventItems.length;
  const shown = kind === 'site' ? siteVisible.length : eventVisible.length;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex rounded-xl bg-stone-100 p-1">
        {([['site', `Site feedback (${siteItems.length})`], ['event', `Event reviews (${eventItems.length})`]] as const).map(([k, label]) =>
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`rounded-lg px-4 py-2 text-sm font-bold ${kind === k ? 'bg-white text-teal-900 shadow-sm' : 'text-stone-600'}`}>{label}</button>)}
      </div>
      <button type="button" onClick={() => void load()} className="flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold hover:bg-stone-100"><RefreshCw size={15} />Reload</button>
    </div>

    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-4">
      {(['all', 'week'] as const).map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`rounded-full px-4 py-2 text-sm font-bold ${period === p ? 'bg-teal-800 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}`}>{p === 'all' ? 'All time' : 'This week'}</button>)}
      <select aria-label="Rating" value={starFilter ?? ''} onChange={e => setStarFilter(e.target.value ? Number(e.target.value) : null)} className={selectClass}>
        <option value="">All ratings</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} ★</option>)}
      </select>
      {kind === 'site'
        ? <select aria-label="Category" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className={selectClass}><option value="all">All categories</option>{categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}</select>
        : <select aria-label="Event" value={eventFilter} onChange={e => setEventFilter(e.target.value)} className={`${selectClass} max-w-[220px]`}><option value="all">All events</option>{eventOptions.map(c => <option key={c} value={c}>{c}</option>)}</select>}
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or text" className={`${selectClass} min-w-[180px] flex-1`} />
      {filtering && <button type="button" onClick={resetFilters} className="text-sm font-bold text-teal-800 hover:underline">Clear filters</button>}
    </div>

    {(error || notice) && <div className={`flex items-center justify-between rounded-xl p-3 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-teal-50 text-teal-800'}`}>{error || notice}<button type="button" onClick={() => { setError(''); setNotice(''); }}><X size={16} /></button></div>}
    {loading && <p className="text-sm text-stone-500">Loading…</p>}
    {!loading && <p className="text-sm text-stone-500">Showing {shown} of {total}</p>}

    {!loading && shown === 0 && <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">{total === 0 ? 'Nothing here yet.' : 'No items match these filters.'}</div>}

    <div className="space-y-3">
      {kind === 'site' && siteVisible.map(i => <article key={i.id} className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-semibold">{i.display_name}</p><div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500"><Stars value={i.rating} /><span>{new Date(i.created_at).toLocaleString()}</span><span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold">{i.category}</span></div></div>
          <button type="button" onClick={() => void removeSite(i)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={16} />Delete</button>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm text-stone-700">{i.comment}</p>
      </article>)}

      {kind === 'event' && eventVisible.map(i => <article key={i.id} className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-semibold">{i.display_name} <span className="font-normal text-stone-500">on {titleOf(i)}</span></p><div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500"><Stars value={i.rating} /><span>{new Date(i.created_at).toLocaleString()}</span>{i.mood && <span className="text-base leading-none">{i.mood}</span>}</div></div>
          <button type="button" onClick={() => void removeEvent(i)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={16} />Delete</button>
        </div>
        {i.comment && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-stone-700">{i.comment}</p>}
      </article>)}
    </div>
  </div>;
}