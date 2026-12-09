import React from 'react';
import { X, Clock, RefreshCw, Sparkles, CheckCircle2, Power } from 'lucide-react';

export default function ScheduleModal({
  isOpen,
  onClose,
  schedule,
  onToggleSchedule,
  onRunNow,
  refreshing,
}) {
  if (!isOpen || !schedule) return null;

  const nextRunText = schedule.nextRunAt
    ? new Date(schedule.nextRunAt).toLocaleString([], {
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : schedule.nextRunLabel;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
              <Clock className="h-4 w-4 text-indigo-600" />
              Daily LinkedIn Auto-Crawl Schedule
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Automatically checks Ahmedabad, Surat &amp; Vadodara at 10:00 AM, 7:00 PM, and 9:00 PM
              daily.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close schedule modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Status & Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    schedule.enabled
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <Power className="h-3 w-3" />
                  {schedule.enabled ? 'Auto-Crawl Active' : 'Auto-Crawl Paused'}
                </span>
                <span className="text-xs font-semibold text-slate-700">
                  Next run: {nextRunText}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(schedule.slots || ['10:00 AM', '7:00 PM', '9:00 PM']).map((slot) => (
                  <span
                    key={slot}
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${
                      slot === schedule.nextRunLabel && schedule.enabled
                        ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                        : 'bg-white text-slate-600 ring-slate-200'
                    }`}
                  >
                    {slot}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleSchedule(!schedule.enabled)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {schedule.enabled ? 'Pause' : 'Enable'}
              </button>
              <button
                type="button"
                onClick={onRunNow}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Crawling...' : 'Run Now'}
              </button>
            </div>
          </div>

          {/* Crawl History */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Recent Crawl Runs ({schedule.runs?.length || 0})
            </h3>
            {!schedule.runs?.length ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                No crawl runs recorded yet. Click &quot;Run Now&quot; or wait for the next scheduled
                slot.
              </p>
            ) : (
              <div className="space-y-2">
                {schedule.runs.map((run) => (
                  <div
                    key={run.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="font-semibold text-slate-900">{run.trigger}</span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(run.at).toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {run.newCount > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <Sparkles className="h-2.5 w-2.5" />+{run.newCount} NEW
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                            0 new
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-slate-500">
                          {run.totalTracked} tracked
                        </span>
                      </div>
                    </div>
                    {run.newJobTitles?.length > 0 && (
                      <div className="mt-1.5 text-[11px] text-slate-600">
                        New: {run.newJobTitles.join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
