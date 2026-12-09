import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  FileText,
  Sparkles,
  Globe2,
  Bookmark,
  Briefcase,
  MessageSquareText,
  MapPin,
  ExternalLink,
  Clock,
  Copy,
  Check,
  ArrowUpDown,
  CheckCheck,
} from 'lucide-react';
import { DEFAULT_RESUME_PROFILE, DEFAULT_RESUME_TEXT } from './data/defaultResume.js';
import MatchBadge from './components/MatchBadge.jsx';
import JobDetailPane from './components/JobDetailPane.jsx';
import ResumeDrawer from './components/ResumeDrawer.jsx';
import ScheduleModal from './components/ScheduleModal.jsx';
import TrackerTab from './components/TrackerTab.jsx';
import PostsTab from './components/PostsTab.jsx';

const CITY_TABS = ['All Cities', 'Ahmedabad', 'Surat', 'Vadodara', 'Gandhinagar', 'Remote (India)'];
const STACK_CHIPS = ['All Stacks', 'PHP', 'PHP Laravel', 'PHP AI', 'Laravel AI', 'Laravel React', 'Node + Express'];

export default function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'posts' || t === 'tracker' ? t : 'jobs';
  });
  const [resumeText, setResumeText] = useState(DEFAULT_RESUME_TEXT);
  const [experienceYears, setExperienceYears] = useState(2.5);
  const [profile, setProfile] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [cityLinks, setCityLinks] = useState([]);
  const [postSearchLinks, setPostSearchLinks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(null);

  const [selectedJobId, setSelectedJobId] = useState(null);
  const [applications, setApplications] = useState([]);
  const [posts, setPosts] = useState([]);
  const [postQueue, setPostQueue] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [error, setError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [toast, setToast] = useState('');

  // LinkedIn Gujarat, Target Stack, Sort & Visibility Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState('All Cities');
  const [selectedStack, setSelectedStack] = useState('All Stacks');
  const [includeRemoteIndia, setIncludeRemoteIndia] = useState(false);
  const [hideApplied, setHideApplied] = useState(true);
  const [newOnly, setNewOnly] = useState(false);
  const [sortBy, setSortBy] = useState('new-first');
  const [copiedJobId, setCopiedJobId] = useState(null);

  const lastKnownRunAtRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  const handleCopyJobUrl = async (job) => {
    if (!job?.applyUrl) return;
    try {
      await navigator.clipboard.writeText(job.applyUrl);
      setCopiedJobId(job.id);
      showToast('LinkedIn job URL copied to clipboard');
      setTimeout(() => setCopiedJobId((prev) => (prev === job.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const loadTrackerAndPosts = useCallback(async () => {
    try {
      const [appsRes, postsRes] = await Promise.all([
        fetch('/api/applications'),
        fetch('/api/linkedin/posts'),
      ]);
      if (appsRes.ok) {
        const d = await appsRes.json();
        setApplications(d.applications || []);
      }
      if (postsRes.ok) {
        const p = await postsRes.json();
        setPosts(p.posts || []);
        setPostQueue(p.queue || []);
        if (p.searchLinks) setPostSearchLinks(p.searchLinks);
      }
    } catch {
      // Ignore startup secondary fetch failures
    }
  }, []);

  const fetchLinkedInJobs = useCallback(
    async ({
      text = resumeText,
      exp = experienceYears,
      remoteIndia = includeRemoteIndia,
      forceRefresh = false,
      silent = false,
    } = {}) => {
      if (forceRefresh) setRefreshing(true);
      else if (!silent) setLoading(true);
      setError('');

      try {
        const res = await fetch('/api/jobs/match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resumeText: text,
            experienceYears: exp,
            includeRemoteIndia: remoteIndia,
            forceRefresh,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to crawl LinkedIn jobs');

        setProfile(data.profile);
        setJobs(data.jobs || []);
        setCityLinks(data.cityLinks || []);
        if (data.postSearchLinks) setPostSearchLinks(data.postSearchLinks);
        setSummary(data.summary || null);
        if (data.schedule) {
          setSchedule(data.schedule);
          lastKnownRunAtRef.current = data.schedule.lastRunAt;
        }
        setFetchedAt(data.fetchedAt);
        setSelectedJobId((prev) =>
          data.jobs?.some((j) => j.id === prev) ? prev : data.jobs?.[0]?.id || null
        );

        if (forceRefresh) {
          const n = data.newlyDiscoveredCount || 0;
          showToast(
            n > 0
              ? `Crawl complete: ${n} new job${n === 1 ? '' : 's'} discovered!`
              : 'Crawl complete: no brand-new jobs since last check.'
          );
        }
      } catch (err) {
        setError(err.message || 'Unable to crawl LinkedIn jobs');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [resumeText, experienceYears, includeRemoteIndia, showToast]
  );

  useEffect(() => {
    fetchLinkedInJobs();
    loadTrackerAndPosts();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Background poll every 60s to detect 10am / 7pm / 9pm scheduled runs automatically
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/schedule');
        if (!res.ok) return;
        const { schedule: nextSched } = await res.json();
        setSchedule(nextSched);
        if (
          nextSched?.lastRunAt &&
          lastKnownRunAtRef.current &&
          nextSched.lastRunAt !== lastKnownRunAtRef.current
        ) {
          lastKnownRunAtRef.current = nextSched.lastRunAt;
          await fetchLinkedInJobs({ forceRefresh: false, silent: true });
          showToast(
            `${nextSched.lastTrigger || 'Scheduled crawl'} finished — ${nextSched.lastNewCount || 0} new job(s)`
          );
        }
      } catch {
        // Ignore background poll error
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [fetchLinkedInJobs, showToast]);

  // Poll post queue every 5s while items are pending or processing
  useEffect(() => {
    const hasActiveQueue = postQueue.some(
      (q) => q.status === 'pending' || q.status === 'processing'
    );
    if (!hasActiveQueue) return undefined;

    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/linkedin/posts');
        if (!res.ok) return;
        const data = await res.json();
        setPosts(data.posts || []);
        setPostQueue(data.queue || []);
      } catch {
        // Ignore transient poll error
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [postQueue]);

  const savedIds = useMemo(() => new Set(applications.map((a) => a.id)), [applications]);
  const appliedIds = useMemo(
    () =>
      new Set(
        applications
          .filter((a) => ['Applied', 'Interview', 'Offer', 'Archived'].includes(a.status))
          .map((a) => a.id)
      ),
    [applications]
  );

  const newJobsCount = useMemo(
    () => jobs.filter((j) => j.isNew && !(hideApplied && appliedIds.has(j.id))).length,
    [jobs, hideApplied, appliedIds]
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (hideApplied && appliedIds.has(job.id)) return false;
      if (newOnly && !job.isNew) return false;
      if (selectedCity !== 'All Cities' && job.city !== selectedCity) return false;
      if (selectedStack !== 'All Stacks' && !(job.targetStacks || []).includes(selectedStack)) {
        return false;
      }
      if (q) {
        const hay = `${job.title} ${job.company} ${job.location} ${(job.targetStacks || []).join(' ')} ${job.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'new-first') {
        if (Boolean(a.isNew) !== Boolean(b.isNew)) return a.isNew ? -1 : 1;
        if (b.match.score !== a.match.score) return b.match.score - a.match.score;
        return Date.parse(b.firstSeenAt || b.postedAt) - Date.parse(a.firstSeenAt || a.postedAt);
      }
      if (sortBy === 'best-match') {
        return b.match.score - a.match.score;
      }
      if (sortBy === 'latest-posted') {
        return Date.parse(b.postedAt || 0) - Date.parse(a.postedAt || 0);
      }
      if (sortBy === 'city') {
        return (a.city || '').localeCompare(b.city || '') || b.match.score - a.match.score;
      }
      return 0;
    });
  }, [jobs, searchQuery, selectedCity, selectedStack, hideApplied, newOnly, appliedIds, sortBy]);

  const selectedJob = useMemo(
    () => filteredJobs.find((j) => j.id === selectedJobId) || filteredJobs[0] || null,
    [filteredJobs, selectedJobId]
  );

  // Up/Down arrow navigation across filtered jobs when not typing in an input
  useEffect(() => {
    const onKeyDown = (e) => {
      if (activeTab !== 'jobs' || drawerOpen || scheduleOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!filteredJobs.length) return;

      const idx = filteredJobs.findIndex((j) => j.id === selectedJob?.id);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = filteredJobs[Math.min(filteredJobs.length - 1, Math.max(0, idx) + 1)];
        if (next) setSelectedJobId(next.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = filteredJobs[Math.max(0, idx - 1)];
        if (prev) setSelectedJobId(prev.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, drawerOpen, scheduleOpen, filteredJobs, selectedJob?.id]);

  const handleToggleRemoteIndia = () => {
    const next = !includeRemoteIndia;
    setIncludeRemoteIndia(next);
    if (!next && selectedCity === 'Remote (India)') setSelectedCity('All Cities');
    fetchLinkedInJobs({ remoteIndia: next, forceRefresh: true });
  };

  const handleSaveJob = async (job, status = 'Saved') => {
    const res = await fetch('/api/applications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job, status }),
    });
    if (res.ok) {
      const data = await res.json();
      setApplications(data.applications || []);
      showToast(
        status === 'Applied'
          ? `Marked "${job.title}" as Applied (hidden from active feed)`
          : `Saved "${job.title}" to Tracker`
      );
    }
  };

  const handleMarkAllSeen = async () => {
    const res = await fetch('/api/jobs/mark-seen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      setJobs((prev) => prev.map((j) => ({ ...j, isNew: false })));
      setNewOnly(false);
      showToast('Cleared all NEW badges');
    }
  };

  const handleToggleSchedule = async (enabled) => {
    const res = await fetch('/api/schedule/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = await res.json();
      setSchedule(data.schedule);
      showToast(enabled ? 'Daily auto-crawl enabled' : 'Daily auto-crawl paused');
    }
  };

  const handleSavePostToTracker = async (post) => {
    await handleSaveJob({
      id: post.id,
      title: `LinkedIn Hiring Post (${(post.stacks || []).join(', ')})`,
      company: post.locationHint || 'LinkedIn Network',
      location: post.locationHint || 'LinkedIn',
      source: 'LinkedIn Post',
      applyUrl: post.postUrl || 'https://www.linkedin.com',
      match: { score: 85 },
    });
  };

  const handleUpdateStage = async (id, status) => {
    const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      const data = await res.json();
      setApplications(data.applications || []);
    }
  };

  const handleUpdateNotes = async (id, notes) => {
    const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
    });
    if (res.ok) {
      const data = await res.json();
      setApplications(data.applications || []);
    }
  };

  const handleDeleteApp = async (id) => {
    const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setApplications(data.applications || []);
    }
  };

  const handleGenerateNote = async (job) => {
    const res = await fetch('/api/jobs/cover-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job, resumeText }),
    });
    const data = await res.json();
    return data.note || '';
  };

  const handleUploadFile = async (file) => {
    setParsingFile(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/resume/parse', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to parse resume');
      setProfile(data.profile);
      return data.profile;
    } finally {
      setParsingFile(false);
    }
  };

  const handleEnqueueItems = async (payload) => {
    const res = await fetch('/api/posts/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, resumeText }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to enqueue posts');
    setPostQueue(data.queue || []);
    setPosts(data.posts || []);
    if (data.addedCount > 0) {
      // Trigger sequential background worker from authenticated browser session
      fetch('/api/posts/queue/process-background', { method: 'POST' }).catch(() => {});
      showToast(`Queued ${data.addedCount} post(s) for sequential Gemini AI summary`);
    }
    return data;
  };

  const handleProcessNextQueue = async () => {
    const res = await fetch('/api/posts/queue/next', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText }),
    });
    const data = await res.json();
    if (data.queue) setPostQueue(data.queue);
    if (data.posts) setPosts(data.posts);
    if (data.processed && data.card?.title) {
      showToast(`Summarized: ${data.card.title}`);
    }
    return data;
  };

  const handleClearQueue = async (all = false) => {
    const res = await fetch(`/api/posts/queue${all ? '?all=1' : ''}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setPostQueue(data.queue || []);
    }
  };

  const handleDeletePost = async (id) => {
    const res = await fetch(`/api/linkedin/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setPosts(data.posts || []);
    }
  };

  const handleClearPosts = async () => {
    const res = await fetch('/api/linkedin/posts', { method: 'DELETE' });
    if (res.ok) setPosts([]);
  };

  const handleApplyResume = (newText, newExp) => {
    setResumeText(newText);
    setExperienceYears(newExp);
    fetchLinkedInJobs({ text: newText, exp: newExp, forceRefresh: false });
  };

  const visibleCityTabs = includeRemoteIndia
    ? CITY_TABS
    : CITY_TABS.filter((c) => c !== 'Remote (India)');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <Sparkles className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base font-extrabold tracking-tight text-slate-900">
                  LinkedIn PHP &amp; Laravel Radar
                </h1>
                <span className="hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 sm:inline-block">
                  Ahmedabad · Surat · Vadodara · Gandhinagar · Past 7 Days
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Resume:{' '}
                <span className="font-semibold text-slate-700">
                  {profile?.name || DEFAULT_RESUME_PROFILE.name}
                </span>{' '}
                · Stacks: PHP, PHP Laravel, PHP AI, Laravel AI, Laravel React
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScheduleOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ring-1 transition ${
                schedule?.enabled !== false
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                  : 'bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200'
              }`}
              title={fetchedAt ? `Last synced: ${new Date(fetchedAt).toLocaleTimeString()}` : ''}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>
                Auto: 10am · 7pm · 9pm
                {schedule?.nextRunLabel ? ` (Next: ${schedule.nextRunLabel})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5 text-indigo-600" />
              Resume ({profile?.skills?.length || 0})
            </button>

            <button
              type="button"
              onClick={() => fetchLinkedInJobs({ forceRefresh: true })}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Crawling...' : 'Re-Crawl LinkedIn'}
            </button>
          </div>
        </div>

        {/* Navigation Tabs & Quick Stats */}
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-2 sm:px-6">
          <nav className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'jobs'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" />
              LinkedIn Jobs ({filteredJobs.length})
              {newJobsCount > 0 && (
                <span className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {newJobsCount} NEW
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('posts')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'posts'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              #phpdeveloper Posts ({posts.length})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('tracker')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'tracker'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              Saved Tracker ({applications.length})
            </button>
          </nav>

          {summary && (
            <div className="hidden items-center gap-4 text-xs text-slate-500 lg:flex">
              <span>
                <strong className="font-mono text-emerald-700">{newJobsCount}</strong> New
              </span>
              <span>
                <strong className="font-mono text-slate-900">{summary.totalMatched}</strong> Total
              </span>
              <span>
                <strong className="font-mono text-indigo-700">{summary.laravelCount}</strong>{' '}
                Laravel
              </span>
              <span>
                <strong className="font-mono text-emerald-700">{summary.aiCount}</strong> AI
              </span>
              <span>
                <strong className="font-mono text-sky-700">{summary.reactCount}</strong> React
              </span>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {activeTab === 'jobs' && (
          <div className="space-y-4">
            {/* Search, Sort & Filter Toolbar */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by company, Laravel, React, AI, Inertia..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Sort Selector */}
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
                  <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
                  <span className="text-slate-500">Sort:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="bg-transparent font-semibold text-slate-900 focus:outline-none"
                  >
                    <option value="new-first">New First</option>
                    <option value="best-match">Best Match %</option>
                    <option value="latest-posted">Latest Posted</option>
                    <option value="city">City (A–Z)</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setNewOnly((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    newOnly
                      ? 'border-emerald-400 bg-emerald-600 text-white'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  New Only ({newJobsCount})
                </button>

                {newJobsCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllSeen}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    title="Dismiss NEW badges on current jobs"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark Seen
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setHideApplied((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    hideApplied
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {hideApplied
                    ? `Hide Applied: ON (${appliedIds.size})`
                    : `Show Applied (${appliedIds.size})`}
                </button>

                <button
                  type="button"
                  onClick={handleToggleRemoteIndia}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    includeRemoteIndia
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Globe2 className="h-3.5 w-3.5" />
                  {includeRemoteIndia ? 'Remote India: ON' : '+ Remote India'}
                </button>
              </div>

              {/* City Tabs + Stack Chips */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleCityTabs.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => setSelectedCity(city)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        selectedCity === city
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <MapPin className="h-3 w-3" />
                      {city}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {STACK_CHIPS.map((stack) => (
                    <button
                      key={stack}
                      type="button"
                      onClick={() => setSelectedStack(stack)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                        selectedStack === stack
                          ? 'bg-indigo-600 text-white'
                          : 'bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100'
                      }`}
                    >
                      {stack}
                    </button>
                  ))}
                </div>
              </div>

              {/* Direct Links to LinkedIn Search Pages */}
              {cityLinks.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-600">Open on LinkedIn (Past Week):</span>
                    {cityLinks.map((c) => (
                      <a
                        key={c.id}
                        href={c.userSearchUrl}
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 font-medium text-indigo-700 ring-1 ring-slate-200 hover:bg-indigo-50"
                      >
                        {c.label} PHP
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ))}
                  </div>
                  <span className="hidden text-[10px] text-slate-400 md:inline">
                    Tip: Use ↑ / ↓ keys to browse jobs
                  </span>
                </div>
              )}
            </div>

            {/* Split Master-Detail Feed */}
            {loading ? (
              <div className="grid gap-4 md:grid-cols-12">
                <div className="space-y-3 md:col-span-5">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
                    />
                  ))}
                </div>
                <div className="h-[520px] animate-pulse rounded-2xl border border-slate-200 bg-white md:col-span-7" />
              </div>
            ) : (
              <div className="grid items-start gap-4 md:grid-cols-12">
                <div className="space-y-2.5 md:col-span-5 md:max-h-[calc(100vh-240px)] md:overflow-y-auto md:pr-1">
                  {filteredJobs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                      <p className="text-sm font-semibold text-slate-700">
                        No jobs match the current filters
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Try clearing &quot;New Only&quot;, switching city/stack filters, or
                        toggling &quot;Show Applied&quot;.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCity('All Cities');
                          setSelectedStack('All Stacks');
                          setNewOnly(false);
                        }}
                        className="mt-3 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    filteredJobs.map((job) => {
                      const isActive = selectedJob?.id === job.id;
                      const isSaved = savedIds.has(job.id);
                      const isApplied = appliedIds.has(job.id);
                      return (
                        <div
                          key={job.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedJobId(job.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedJobId(job.id);
                            }
                          }}
                          className={`w-full cursor-pointer rounded-2xl border p-4 text-left transition ${
                            isActive
                              ? 'border-indigo-500 bg-white ring-2 ring-indigo-500/15'
                              : job.isNew
                                ? 'border-emerald-300 bg-emerald-50/25 hover:border-emerald-400'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
                                {job.isNew && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                                    NEW
                                  </span>
                                )}
                                <span className="truncate">
                                  {job.company} · {job.postedText || 'Past week'}
                                </span>
                              </div>
                              <a
                                href={job.applyUrl}
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="mt-1 line-clamp-2 inline-block font-display text-sm font-bold text-slate-900 underline-offset-2 hover:text-indigo-700 hover:underline"
                              >
                                {job.title}
                              </a>
                            </div>
                            <MatchBadge score={job.match.score} tier={job.match.tier} compact />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <MapPin className="h-3 w-3 text-slate-400" />
                              {job.location}
                            </span>
                            {isSaved && !isApplied && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                Saved
                              </span>
                            )}
                            {isApplied && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">
                                Applied
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                {job.city}
                              </span>
                              {(job.targetStacks || []).map((stack) => (
                                <span
                                  key={stack}
                                  className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700"
                                >
                                  {stack}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSaveJob(job, 'Applied');
                                }}
                                className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                {isApplied ? 'Applied' : 'Mark Applied'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyJobUrl(job);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                                title="Copy LinkedIn Job URL"
                              >
                                {copiedJobId === job.id ? (
                                  <>
                                    <Check className="h-2.5 w-2.5 text-emerald-600" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-2.5 w-2.5" />
                                    Copy
                                  </>
                                )}
                              </button>
                              <a
                                href={job.applyUrl}
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-800"
                              >
                                Open
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="md:sticky md:top-32 md:col-span-7 md:h-[calc(100vh-165px)]">
                  <JobDetailPane
                    job={selectedJob}
                    isSaved={selectedJob ? savedIds.has(selectedJob.id) : false}
                    isApplied={selectedJob ? appliedIds.has(selectedJob.id) : false}
                    onSaveJob={(j) => handleSaveJob(j, 'Saved')}
                    onMarkApplied={(j) => handleSaveJob(j, 'Applied')}
                    onGenerateNote={handleGenerateNote}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'posts' && (
          <PostsTab
            searchLinks={postSearchLinks}
            posts={posts}
            queue={postQueue}
            savedIds={savedIds}
            appliedIds={appliedIds}
            onEnqueueItems={handleEnqueueItems}
            onProcessNext={handleProcessNextQueue}
            onClearQueue={handleClearQueue}
            onDeletePost={handleDeletePost}
            onClearPosts={handleClearPosts}
            onSaveJob={handleSaveJob}
            onGenerateNote={handleGenerateNote}
          />
        )}

        {activeTab === 'tracker' && (
          <TrackerTab
            applications={applications}
            onUpdateStage={handleUpdateStage}
            onUpdateNotes={handleUpdateNotes}
            onDelete={handleDeleteApp}
          />
        )}
      </main>

      <ResumeDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        resumeText={resumeText}
        profile={profile}
        onApplyResume={handleApplyResume}
        onUploadFile={handleUploadFile}
        isParsing={parsingFile}
      />

      <ScheduleModal
        isOpen={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        schedule={schedule}
        onToggleSchedule={handleToggleSchedule}
        onRunNow={() => fetchLinkedInJobs({ forceRefresh: true })}
        refreshing={refreshing}
      />

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
