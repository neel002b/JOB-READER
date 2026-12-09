import React, { useState } from 'react';
import { ExternalLink, Trash2, Bookmark, CheckCircle2 } from 'lucide-react';

const STAGES = ['Saved', 'Applied', 'Interview', 'Offer', 'Archived'];

const STAGE_STYLES = {
  Saved: 'bg-slate-100 text-slate-700',
  Applied: 'bg-indigo-50 text-indigo-700',
  Interview: 'bg-amber-50 text-amber-700',
  Offer: 'bg-emerald-50 text-emerald-700',
  Archived: 'bg-slate-100 text-slate-400',
};

export default function TrackerTab({ applications, onUpdateStage, onUpdateNotes, onDelete }) {
  const [stageFilter, setStageFilter] = useState('All');

  const counts = STAGES.reduce((acc, s) => {
    acc[s] = applications.filter((a) => a.status === s).length;
    return acc;
  }, {});

  const visible =
    stageFilter === 'All'
      ? applications
      : applications.filter((a) => a.status === stageFilter);

  if (applications.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <Bookmark className="mb-3 h-8 w-8 text-slate-300" />
        <h3 className="font-display text-base font-bold text-slate-800">
          Your application tracker is empty
        </h3>
        <p className="mt-1 max-w-md text-xs text-slate-500">
          Save promising jobs from the Matched Jobs tab to track applications, interview stages,
          and recruiter notes. Saved items persist locally in{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
            data/applications.json
          </code>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Pipeline Summary */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setStageFilter('All')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            stageFilter === 'All'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          All ({applications.length})
        </button>
        {STAGES.map((stage) => (
          <button
            key={stage}
            type="button"
            onClick={() => setStageFilter(stage)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              stageFilter === stage
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {stage} ({counts[stage] || 0})
          </button>
        ))}
      </div>

      {/* Cards */}
      <div className="grid gap-3 md:grid-cols-2">
        {visible.map((app) => (
          <div
            key={app.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">{app.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {app.company} · {app.location}
                    {app.salary ? ` · ${app.salary}` : ''}
                  </p>
                </div>
                {app.score !== null && (
                  <span className="rounded-lg bg-emerald-50 px-2 py-1 font-mono text-xs font-bold text-emerald-700">
                    {app.score}%
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select
                  value={app.status}
                  onChange={(e) => onUpdateStage(app.id, e.target.value)}
                  className={`rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold focus:border-indigo-500 focus:outline-none ${
                    STAGE_STYLES[app.status] || ''
                  }`}
                >
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400">
                  Source: {app.source}
                </span>
              </div>

              <textarea
                rows={2}
                defaultValue={app.notes || ''}
                onBlur={(e) => {
                  if (e.target.value !== (app.notes || '')) {
                    onUpdateNotes(app.id, e.target.value);
                  }
                }}
                placeholder="Add interview notes, recruiter contact, or salary discussion..."
                className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <CheckCircle2 className="h-3 w-3" />
                Updated {new Date(app.updatedAt).toLocaleDateString()}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={app.applyUrl}
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Open Link
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => onDelete(app.id)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Remove saved job"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
