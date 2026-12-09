import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  MapPin,
  Clock,
  Sparkles,
  Copy,
  Check,
  Building2,
  AlertCircle,
  Wand2,
  CheckCircle2,
} from 'lucide-react';
import MatchBadge from './MatchBadge.jsx';

function formatRelativeDate(iso) {
  if (!iso) return 'Recent';
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
  if (days === 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function JobDetailPane({
  job,
  isSaved,
  isApplied,
  onSaveJob,
  onMarkApplied,
  onGenerateNote,
}) {
  const [note, setNote] = useState('');
  const [loadingNote, setLoadingNote] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setNote('');
    setCopied(false);
  }, [job?.id]);

  if (!job) {
    return (
      <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Sparkles className="mb-3 h-8 w-8 text-slate-300" />
        <p className="font-display text-sm font-semibold text-slate-700">
          Select a job from the feed to inspect the match breakdown
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-500">
          You&apos;ll see exact matched skills, missing growth areas, tailored pitch points from
          CataCap &amp; Novela, and an instant outreach note.
        </p>
      </div>
    );
  }

  const { match } = job;
  const breakdownItems = [
    { label: 'Tech Stack', value: match.breakdown.stack, color: 'bg-emerald-500' },
    { label: 'Domain Fit', value: match.breakdown.domain, color: 'bg-indigo-500' },
    { label: 'Seniority', value: match.breakdown.seniority, color: 'bg-sky-500' },
    { label: 'Location', value: match.breakdown.location, color: 'bg-amber-500' },
  ];

  const handleDraftNote = async () => {
    setLoadingNote(true);
    try {
      const text = await onGenerateNote(job);
      setNote(text);
    } finally {
      setLoadingNote(false);
    }
  };

  const handleCopy = async () => {
    if (!note) return;
    await navigator.clipboard.writeText(note);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="border-b border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                {job.company}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {job.location}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {formatRelativeDate(job.postedAt)}
              </span>
            </div>

            <h2 className="font-display text-xl font-bold leading-snug text-slate-900">
              {job.title}
            </h2>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {job.isNew && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                  <Sparkles className="h-2.5 w-2.5" />
                  NEW{job.discoveredBy ? ` · ${job.discoveredBy}` : ''}
                </span>
              )}
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  job.sourceType === 'fallback'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Source: {job.source}
              </span>
              {job.remote && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  {job.remoteType || 'Remote'}
                </span>
              )}
              {job.salary && (
                <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                  {job.salary}
                </span>
              )}
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {match.seniorityLabel}
              </span>
            </div>
          </div>

          <MatchBadge score={match.score} tier={match.tier} />
        </div>

        {/* Action Buttons */}
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <a
            href={job.applyUrl}
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Apply on {job.source}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <a
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            title="Open in new browser tab"
          >
            New Tab
            <ExternalLink className="h-3 w-3" />
          </a>

          <button
            type="button"
            onClick={() => onMarkApplied(job)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              isApplied
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
            title="Marks this job as Applied and hides it from your active job feed"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {isApplied ? 'Applied' : 'Mark Applied'}
          </button>

          <button
            type="button"
            onClick={() => onSaveJob(job)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              isSaved
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {isSaved ? (
              <>
                <BookmarkCheck className="h-3.5 w-3.5" />
                Saved in Tracker
              </>
            ) : (
              <>
                <Bookmark className="h-3.5 w-3.5" />
                Save Job
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDraftNote}
            disabled={loadingNote}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {loadingNote ? 'Drafting...' : 'Draft Outreach Note'}
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        {/* 4-Dimension Match Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Match Breakdown
            </h3>
            <span className="text-[11px] text-slate-500">{match.locationNote}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {breakdownItems.map((item) => (
              <div key={item.label} className="rounded-lg bg-white p-2.5 shadow-sm ring-1 ring-slate-200/70">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                  <span>{item.label}</span>
                  <span className="font-mono font-bold text-slate-900">{item.value}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${item.color}`}
                    style={{ width: `${item.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <ul className="mt-3 space-y-1 text-xs text-slate-600">
            {match.reasons.map((reason, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Matched vs Missing Skills */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
            <h4 className="mb-2 text-xs font-semibold text-emerald-800">
              Matched Resume Skills ({match.matchedSkills.length})
            </h4>
            {match.matchedSkills.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {match.matchedSkills.map((s) => (
                  <span
                    key={s.name}
                    className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-xs font-medium text-emerald-700"
                  >
                    {s.name}
                    {s.inTitle ? ' ★' : ''}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No direct technical skill keyword overlap.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              Mentioned in Job, Not on Resume ({match.missingSkills.length})
            </h4>
            {match.missingSkills.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {match.missingSkills.map((s) => (
                  <span
                    key={s.name}
                    className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-600"
                  >
                    {s.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-emerald-700">Zero detected skill gaps for this listing.</p>
            )}
          </div>
        </div>

        {/* Tailored Pitch Angles */}
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-800">
            <Sparkles className="h-3.5 w-3.5" />
            How to Position Your Resume for This Role
          </h4>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            {match.pitchAngles.map((angle, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 font-mono text-[11px] font-bold text-indigo-600">
                  0{i + 1}
                </span>
                <span>{angle}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Generated Cover Note */}
        {note && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Tailored Application / Cold DM Note
              </h4>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={9}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        )}

        {/* Cleaned Job Description */}
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Job Description
          </h4>
          <div className="whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs leading-relaxed text-slate-700">
            {job.description || job.excerpt || 'Open the source link above to view the full listing.'}
          </div>
        </div>
      </div>
    </div>
  );
}
