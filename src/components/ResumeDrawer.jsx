import React, { useEffect, useRef, useState } from 'react';
import { X, Upload, RotateCcw, Sparkles, CheckCircle2 } from 'lucide-react';
import { DEFAULT_RESUME_TEXT } from '../data/defaultResume.js';

export default function ResumeDrawer({
  isOpen,
  onClose,
  resumeText,
  profile,
  onApplyResume,
  onUploadFile,
  isParsing,
}) {
  const [draft, setDraft] = useState(resumeText);
  const [expYears, setExpYears] = useState(profile?.experienceYears ?? 2.5);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(resumeText);
      setExpYears(profile?.experienceYears ?? 2.5);
      setUploadError('');
    }
  }, [isOpen, resumeText, profile?.experienceYears]);

  if (!isOpen) return null;

  const groupedSkills = (profile?.skills || []).reduce((acc, skill) => {
    acc[skill.category] = acc[skill.category] || [];
    acc[skill.category].push(skill.name);
    return acc;
  }, {});

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      const parsed = await onUploadFile(file);
      if (parsed?.rawText) {
        setDraft(parsed.rawText);
        setExpYears(parsed.experienceYears ?? 2.5);
      }
    } catch (err) {
      setUploadError(err.message || 'Could not parse uploaded file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleReset = () => {
    setDraft(DEFAULT_RESUME_TEXT);
    setExpYears(2.5);
    setUploadError('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Resume Profile & Skill Extractor
            </h2>
            <p className="text-xs text-slate-500">
              Upload a PDF/TXT resume or edit the text below to re-score all live jobs instantly.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close resume editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Upload & Experience Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsing}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-100 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {isParsing ? 'Extracting PDF...' : 'Upload PDF / TXT'}
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-200/70"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset to Neel&apos;s Resume
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <span>Experience (yrs):</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="30"
                value={expYears}
                onChange={(e) => setExpYears(parseFloat(e.target.value) || 0)}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </label>
          </div>

          {uploadError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {uploadError}
            </div>
          )}

          {/* Extracted Skills Preview */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Detected Skills ({profile?.skills?.length || 0})
              </h3>
              <span className="text-xs text-slate-500">
                {profile?.name} · {profile?.headline}
              </span>
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
              {Object.entries(groupedSkills).map(([category, items]) => (
                <div key={category} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-24 shrink-0 text-[11px] font-semibold text-slate-400">
                    {category}
                  </span>
                  {items.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Raw Resume Text */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              Resume Content
            </label>
            <textarea
              rows={13}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              placeholder="Paste your resume text here..."
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onApplyResume(draft, expYears);
              onClose();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Re-Score Jobs Against Resume
          </button>
        </div>
      </div>
    </div>
  );
}
