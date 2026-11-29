import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { supabase } from '@/lib/supabase';
import { deleteEventReview } from '@/lib/reviewsApi';

type SiteItem = { id: string; rating: number; category: string; comment: string; display_name: string; created_at: string };
type EventItem = {
  id: string; rating: number; mood: string | null; comment: string; display_name: string; created_at: string;
  events: { title: string } | { title: string }[] | null;
};
type DeletedItem = {
  id: string; kind: 'site' | 'event'; deleted_at: string;
  payload: { rating: number; comment: string; display_name: string; created_at: string; category?: string; mood?: string | null; event_title?: string | null };
};
type Tab = 'site' | 'event' | 'deleted';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const selectClass = 'rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm';
const titleOf = (e: EventItem) => (Array.isArray(e.events) ? e.events[0]?.title : e.events?.title) ?? '—';

function Stars({ value }: { value: number }) {
  return <span className="flex gap-0.5" aria-label={`${value} out of 5 stars`}>{[1, 2, 3, 4, 5].map(n => <Star key={n} size={15} className={n <= value ? 'fill-amber-400 text-amber-400' : 'text-stone-200'} />)}</span>;
}

export default function AdminFeedback() {
  const [tab, setTab] = useState<Tab>('site');
  const [siteItems, setSiteItems] = useState<SiteItem[]>([]);
  const [eventItems, setEventItems] = useState<EventItem[]>([]);
  const [deletedItems, setDeletedItems] = useState<DeletedItem[]>([]);
  const [deletedError, setDeletedError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [period, setPeriod] = useState<'all' | 'week'>('all');
  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [eventFilter, setEventFilter] = useState('all');
  const [deletedKind, setDeletedKind] = useState<'all' | 'site' | 'event'>('all');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [site, ev, del] = await Promise.all([
        apiRequest<SiteItem[]>('/api/feedback'),
        supabase.from('event_reviews').select('id,rating,mood,comment,display_name,created_at,events(title)').order('created_at', { ascending: false }).limit(500),
        supabase.rpc('get_deleted_feedback'),
      ]);
      if (ev.error) throw new Error(ev.error.message);
      setSiteItems(site);
      setEventItems((ev.data ?? []) as unknown as EventItem[]);
      if (del.error) { setDeletedError(del.error.message); setDeletedItems([]); }
      else { setDeletedError(''); setDeletedItems((del.data ?? []) as DeletedItem[]); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load feedback.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function removeSite(item: SiteItem) {
    if (!window.confirm(`Delete the feedback by ${item.display_name}? You can restore it in the Deleted tab.`)) return;
    try { await apiRequest<{ deleted: boolean }>(`/api/feedback/${encodeURIComponent(item.id)}`, { method: 'DELETE' }, true); setError(''); setNotice('Feedback deleted. You can restore it in the Deleted tab.'); await load(); }
    catch (e) { setNotice(''); setError(e instanceof Error ? e.message : 'Could not delete the feedback.'); }
  }
  async function removeEvent(item: EventItem) {
    if (!window.confirm(`Delete the review by ${item.display_name}? You can restore it in the Deleted tab.`)) return;
    try { await deleteEventReview(item.id); setError(''); setNotice('Review deleted. You can restore it in the Deleted tab.'); await load(); }
    catch (e) { setNotice(''); setError(e instanceof Error ? e.message : 'Could not delete the review.'); }
  }
  async function restore(item: DeletedItem) {
    const { error: err } = await supabase.rpc('restore_deleted_feedback', { p_id: item.id });
    if (err) { setNotice(''); setError(err.message); return; }
    setError(''); setNotice('Restored. It is visible again.'); await load();
  }
  async function purge(item: DeletedItem) {
    if (!window.confirm(`Delete the item by ${item.payload.display_name} forever? This cannot be undone.`)) return;
    const { error: err } = await supabase.rpc('purge_deleted_feedback', { p_id: item.id });
    if (err) { setNotice(''); setError(err.message); return; }
    setError(''); setNotice('Deleted forever.'); await load();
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
  const deletedVisible = useMemo(
    () => deletedItems.filter(i => baseMatch(i.deleted_at, i.payload.rating, i.payload.display_name, i.payload.comment) && (deletedKind === 'all' || i.kind === deletedKind)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deletedItems, period, starFilter, q, deletedKind]);

  const filtering = period !== 'all' || starFilter !== null || q !== '' || categoryFilter !== 'all' || eventFilter !== 'all' || deletedKind !== 'all';
  function resetFilters() { setPeriod('all'); setStarFilter(null); setSearch(''); setCategoryFilter('all'); setEventFilter('all'); setDeletedKind('all'); }
  const total = tab === 'site' ? siteItems.length : tab === 'event' ? eventItems.length : deletedItems.length;
  const shown = tab === 'site' ? siteVisible.length : tab === 'event' ? eventVisible.length : deletedVisible.length;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap rounded-xl bg-stone-100 p-1">
        {([['site', `Site feedback (${siteItems.length})`], ['event', `Event reviews (${eventItems.length})`], ['deleted', `Deleted (${deletedItems.length})`]] as const).map(([k, label]) =>
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-2 text-sm font-bold ${tab === k ? 'bg-white text-teal-900 shadow-sm' : 'text-stone-600'}`}>{label}</button>)}
      </div>
      <button type="button" onClick={() => void load()} className="flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold hover:bg-stone-100"><RefreshCw size={15} />Reload</button>
    </div>

    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-4">
      {(['all', 'week'] as const).map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`rounded-full px-4 py-2 text-sm font-bold ${period === p ? 'bg-teal-800 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}`}>{p === 'all' ? 'All time' : 'This week'}</button>)}
      <select aria-label="Rating" value={starFilter ?? ''} onChange={e => setStarFilter(e.target.value ? Number(e.target.value) : null)} className={selectClass}>
        <option value="">All ratings</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} ★</option>)}
      </select>
      {tab === 'site' && <select aria-label="Category" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className={selectClass}><option value="all">All categories</option>{categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}</select>}
      {tab === 'event' && <select aria-label="Event" value={eventFilter} onChange={e => setEventFilter(e.target.value)} className={`${selectClass} max-w-[220px]`}><option value="all">All events</option>{eventOptions.map(c => <option key={c} value={c}>{c}</option>)}</select>}
      {tab === 'deleted' && <select aria-label="Type" value={deletedKind} onChange={e => setDeletedKind(e.target.value as 'all' | 'site' | 'event')} className={selectClass}><option value="all">All types</option><option value="site">Site feedback</option><option value="event">Event reviews</option></select>}
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or text" className={`${selectClass} min-w-[180px] flex-1`} />
      {filtering && <button type="button" onClick={resetFilters} className="text-sm font-bold text-teal-800 hover:underline">Clear filters</button>}
    </div>
    {tab === 'deleted' && <p className="text-xs text-stone-500">In this tab, “This week” means deleted in the last 7 days.</p>}

    {(error || notice) && <div className={`flex items-center justify-between rounded-xl p-3 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-teal-50 text-teal-800'}`}>{error || notice}<button type="button" onClick={() => { setError(''); setNotice(''); }}><X size={16} /></button></div>}
    {tab === 'deleted' && deletedError && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The deleted list is not available yet: {deletedError}</div>}
    {loading && <p className="text-sm text-stone-500">Loading…</p>}
    {!loading && <p className="text-sm text-stone-500">Showing {shown} of {total}</p>}

    {!loading && shown === 0 && <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">{total === 0 ? (tab === 'deleted' ? 'Nothing deleted yet.' : 'Nothing here yet.') : 'No items match these filters.'}</div>}

    <div className="space-y-3">
      {tab === 'site' && siteVisible.map(i => <article key={i.id} className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-semibold">{i.display_name}</p><div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500"><Stars value={i.rating} /><span>{new Date(i.created_at).toLocaleString()}</span><span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold">{i.category}</span></div></div>
          <button type="button" onClick={() => void removeSite(i)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={16} />Delete</button>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm text-stone-700">{i.comment}</p>
      </article>)}

      {tab === 'event' && eventVisible.map(i => <article key={i.id} className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-semibold">{i.display_name} <span className="font-normal text-stone-500">on {titleOf(i)}</span></p><div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500"><Stars value={i.rating} /><span>{new Date(i.created_at).toLocaleString()}</span>{i.mood && <span className="text-base leading-none">{i.mood}</span>}</div></div>
          <button type="button" onClick={() => void removeEvent(i)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={16} />Delete</button>
        </div>
        {i.comment && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-stone-700">{i.comment}</p>}
      </article>)}

      {tab === 'deleted' && deletedVisible.map(i => <article key={i.id} className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold">{i.payload.display_name}
              <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-stone-600 ring-1 ring-stone-200">{i.kind === 'site' ? 'Site feedback' : `Event review${i.payload.event_title ? ` · ${i.payload.event_title}` : ''}`}</span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500">
              <Stars value={i.payload.rating} />
              <span>Written {new Date(i.payload.created_at).toLocaleString()}</span>
              {i.payload.category && <span className="rounded-full bg-white px-2 py-0.5 font-semibold ring-1 ring-stone-200">{i.payload.category}</span>}
              {i.payload.mood && <span className="text-base leading-none">{i.payload.mood}</span>}
            </div>
            <p className="mt-1 text-xs font-semibold text-red-700">Deleted {new Date(i.deleted_at).toLocaleString()}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void restore(i)} className="flex items-center gap-1.5 rounded-lg bg-teal-800 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700"><RotateCcw size={16} />Restore</button>
            <button type="button" onClick={() => void purge(i)} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={16} />Delete forever</button>
          </div>
        </div>
        {i.payload.comment && <p className="mt-3 whitespace-pre-wrap break-words text-sm text-stone-700">{i.payload.comment}</p>}
      </article>)}
    </div>
  </div>;
}