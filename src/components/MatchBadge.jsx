import React from 'react';

const TIER_STYLES = {
  'Strong Match': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Good Fit': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Adjacent: 'bg-amber-50 text-amber-700 border-amber-200',
  Stretch: 'bg-slate-100 text-slate-600 border-slate-200',
};

const SCORE_RING = {
  'Strong Match': 'text-emerald-600',
  'Good Fit': 'text-indigo-600',
  Adjacent: 'text-amber-600',
  Stretch: 'text-slate-500',
};

export default function MatchBadge({ score, tier, compact = false }) {
  const pillStyle = TIER_STYLES[tier] || TIER_STYLES.Stretch;
  const numColor = SCORE_RING[tier] || SCORE_RING.Stretch;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${pillStyle}`}
      >
        <span className={`font-mono font-bold ${numColor}`}>{score}%</span>
        <span>{tier}</span>
      </span>
    );
  }

  return (
    <div className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 ${pillStyle}`}>
      <span className={`font-mono text-lg font-bold leading-none tabular-nums ${numColor}`}>
        {score}%
      </span>
      <div className="text-left leading-tight">
        <div className="text-[11px] font-semibold uppercase tracking-wide">{tier}</div>
        <div className="text-[10px] opacity-80">Resume Fit</div>
      </div>
    </div>
  );
}
