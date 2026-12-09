import React from 'react';
import { ExternalLink, Compass, TrendingUp, CheckCircle2, Briefcase } from 'lucide-react';
import { DEFAULT_RESUME_PROFILE } from '../data/defaultResume.js';

export default function BoardsTab({ boardLinks, summary, profile }) {
  const topGaps = summary?.topMissingSkills || [];

  return (
    <div className="space-y-6">
      {/* Custom Deep-Linked Job Boards */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <Compass className="h-4 w-4 text-indigo-600" />
              Tailored Job Board Search Launcher
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Pre-built search queries for India (Ahmedabad / Remote) &amp; global Laravel/React/AI
              boards based on your parsed resume.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {boardLinks.map((item) => (
            <a
              key={item.board}
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition hover:border-indigo-300 hover:bg-indigo-50/40"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                    {item.board}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400 group-hover:text-indigo-600" />
                </div>
                <span className="mt-1 inline-block rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  {item.region}
                </span>
                <p className="mt-2 text-xs text-slate-600">{item.focus}</p>
              </div>
              <div className="mt-3 truncate border-t border-slate-200/70 pt-2 font-mono text-[11px] text-slate-500">
                q: {item.query}
              </div>
            </a>
          ))}
        </div>
      </div>

      {/* Skill Gap Radar + Resume Proof Highlights */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
            <TrendingUp className="h-4 w-4 text-amber-600" />
            High-Leverage Skills to Add Next
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Most frequently requested skills across your top 20 matched listings that aren&apos;t
            currently listed on your resume:
          </p>

          {topGaps.length > 0 ? (
            <div className="mt-4 space-y-2.5">
              {topGaps.map((gap) => (
                <div key={gap.name} className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-800">{gap.name}</span>
                  <div className="flex items-center gap-2.5">
                    <div className="h-2 w-36 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, (gap.count / 20) * 100)}%` }}
                      />
                    </div>
                    <span className="w-16 text-right font-mono text-[11px] text-slate-500">
                      {gap.count} roles
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500">
              Your resume already covers the core skills in your top matched listings.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
            <Briefcase className="h-4 w-4 text-emerald-600" />
            Resume Proof Points ({profile?.name || DEFAULT_RESUME_PROFILE.name})
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Core projects &amp; production experience the matcher leverages in your outreach notes:
          </p>
          <div className="mt-3 space-y-3">
            {DEFAULT_RESUME_PROFILE.highlights.map((h) => (
              <div key={h.title} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {h.title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{h.summary}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {h.tags.map((t) => (
                    <span
                      key={t}
                      className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
