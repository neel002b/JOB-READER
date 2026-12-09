import React, { useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Upload,
  Sparkles,
  Trash2,
  MapPin,
  Copy,
  Check,
  Search,
  Plus,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Clock,
  Play,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import MatchBadge from './MatchBadge.jsx';
import JobDetailPane from './JobDetailPane.jsx';

const CONSOLE_SNIPPET = `copy((document.querySelector('main') || document.body).innerHTML)`;
const STACK_CHIPS = ['All Stacks', 'PHP', 'PHP Laravel', 'PHP AI', 'Laravel AI', 'Laravel React', 'Node + Express'];

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Invalid image: ${file.name}`));
      img.onload = () => {
        const maxW = 1280;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve({
          name: file.name,
          imageMimeType: 'image/jpeg',
          imageBase64: dataUrl.split(',')[1],
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function PostsTab({
  searchLinks,
  posts,
  queue,
  savedIds,
  appliedIds,
  onEnqueueItems,
  onProcessNext,
  onClearQueue,
  onDeletePost,
  onClearPosts,
  onSaveJob,
  onGenerateNote,
}) {
  const [selectedPostId, setSelectedPostId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStack, setSelectedStack] = useState('All Stacks');
  const [hideApplied, setHideApplied] = useState(true);

  const [showAdder, setShowAdder] = useState(posts.length === 0);
  const [showLinks, setShowLinks] = useState(false);

  const [postUrl, setPostUrl] = useState('');
  const [rawInput, setRawInput] = useState('');
  const [pendingImages, setPendingImages] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [processingStep, setProcessingStep] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const imageInputRef = useRef(null);
  const htmlInputRef = useRef(null);

  const pendingCount = queue.filter((q) => q.status === 'pending').length;
  const processingCount = queue.filter((q) => q.status === 'processing').length;
  const doneCount = queue.filter((q) => q.status === 'done').length;
  const failedItems = queue.filter((q) => q.status === 'failed');

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts
      .filter((post) => {
        if (hideApplied && appliedIds.has(post.id)) return false;
        if (
          selectedStack !== 'All Stacks' &&
          !(post.targetStacks || post.stacks || []).includes(selectedStack)
        ) {
          return false;
        }
        if (q) {
          const hay = `${post.title} ${post.company} ${post.location} ${(
            post.targetStacks || []
          ).join(' ')} ${(post.hashtags || []).join(' ')} ${post.description || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (Boolean(a.isNew) !== Boolean(b.isNew)) return a.isNew ? -1 : 1;
        return (b.match?.score || 0) - (a.match?.score || 0);
      });
  }, [posts, searchQuery, selectedStack, hideApplied, appliedIds]);

  const selectedPost = useMemo(
    () => filteredPosts.find((p) => p.id === selectedPostId) || filteredPosts[0] || null,
    [filteredPosts, selectedPostId]
  );

  const handleImagesPicked = async (e) => {
    const files = [...(e.target.files || [])].slice(0, 15);
    if (!files.length) return;
    setFeedback('Compressing images for fast AI summarization...');
    try {
      const compressed = await Promise.all(files.map(compressImageFile));
      setPendingImages((prev) => [...prev, ...compressed].slice(0, 15));
      setFeedback(`${compressed.length} image(s) ready to queue.`);
    } catch (err) {
      setFeedback(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleHtmlUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
    setFeedback(`Loaded ${file.name}. Click "Add to AI Queue" to extract and summarize posts.`);
    e.target.value = '';
  };

  const handleEnqueueSubmit = async (e) => {
    e.preventDefault();
    if (!pendingImages.length && !rawInput.trim()) return;
    setSubmitting(true);
    setFeedback('');

    try {
      const items = pendingImages.map((img, idx) => ({
        postUrl: idx === 0 && postUrl.trim() ? postUrl.trim() : '',
        text: idx === 0 && !rawInput.includes('<') ? rawInput.trim() : '',
        imageBase64: img.imageBase64,
        imageMimeType: img.imageMimeType,
        sourceName: img.name,
      }));

      // If no images attached and rawInput is plain text with optional URL, queue as 1 post or HTML batch
      const isHtml = /<(?:div|section|article|a|span|p)\b/i.test(rawInput);
      const payload =
        items.length > 0
          ? { items, rawInput: isHtml ? rawInput : '' }
          : isHtml
            ? { items: [], rawInput }
            : {
                items: [{ postUrl: postUrl.trim(), text: rawInput.trim(), sourceName: 'Post Text' }],
                rawInput: '',
              };

      const res = await onEnqueueItems(payload);
      setPendingImages([]);
      setPostUrl('');
      setRawInput('');
      setFeedback(
        `Added ${res.addedCount} item(s) to sequential Gemini Flash queue (summarizing 1-by-1).`
      );
      if (res.addedCount > 0) setShowAdder(false);
    } catch (err) {
      setFeedback(err.message || 'Failed to enqueue items.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStepNext = async () => {
    setProcessingStep(true);
    try {
      const res = await onProcessNext();
      if (res?.error) setFeedback(res.error);
      else if (res?.processed) setFeedback(`Summarized: ${res.card?.title}`);
    } finally {
      setProcessingStep(false);
    }
  };

  const handleCopyUrl = async (post) => {
    const url = post.applyUrl || post.postUrl;
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopiedId(post.id);
    setTimeout(() => setCopiedId((prev) => (prev === post.id ? null : prev)), 1800);
  };

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(CONSOLE_SNIPPET);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Matches LinkedIn Jobs Tab UX */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search post cards by role, company, city, hashtag..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowAdder((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Post / Flyer Image
          </button>

          <button
            type="button"
            onClick={() => setShowLinks((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            LinkedIn Hashtag Links
            {showLinks ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setHideApplied((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              hideApplied
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {hideApplied ? `Hide Applied: ON (${appliedIds.size})` : `Show Applied (${appliedIds.size})`}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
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

          {posts.length > 0 && (
            <button
              type="button"
              onClick={onClearPosts}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600"
            >
              Clear Post Cards
            </button>
          )}
        </div>

        {/* Collapsible LinkedIn Hashtag Shortcuts */}
        {showLinks && (
          <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {searchLinks.map((item) => (
              <a
                key={item.id}
                href={item.url}
                rel="noopener noreferrer"
                className="group flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 transition hover:border-indigo-300 hover:bg-indigo-50/40"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                    {item.label}
                  </div>
                  <div className="truncate text-[10px] text-slate-500">{item.query}</div>
                </div>
                <ExternalLink className="ml-2 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-indigo-600" />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Sequential Gemini Queue Status Strip */}
      {queue.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {pendingCount > 0 || processingCount > 0 ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            ) : (
              <Clock className="h-4 w-4 text-emerald-600" />
            )}
            <span className="font-semibold text-slate-800">
              AI Image+Text Queue: {doneCount}/{queue.length} summarized
            </span>
            {pendingCount > 0 && (
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                {pendingCount} waiting (paced 1-by-1)
              </span>
            )}
            {failedItems.length > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                title={failedItems[0]?.error || 'Queue item error'}
              >
                <AlertCircle className="h-3 w-3" />
                {failedItems.length} failed ({failedItems[0]?.error?.slice(0, 60)})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={handleStepNext}
                disabled={processingStep}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {processingStep ? 'Processing...' : 'Process Next Now'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onClearQueue(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
            >
              Clear Done
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Upload / Paste Form (Phone + PC Friendly) */}
      {showAdder && (
        <form
          onSubmit={handleEnqueueSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Add Hiring Flyer Images or LinkedIn Posts to AI Queue
              </h3>
              <p className="text-xs text-slate-500">
                PC Chrome Extension (<code>chrome-extension/</code>) scans LinkedIn hashtag pages
                in 1 click &amp; syncs cards here + to your phone — or upload flyer screenshots below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleImagesPicked}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Upload Flyer Image(s)
              </button>

              <input
                ref={htmlInputRef}
                type="file"
                accept=".html,.htm,.txt"
                onChange={handleHtmlUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => htmlInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload `.html`
              </button>

              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedSnippet ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSnippet ? 'Copied' : 'Copy PC Extractor'}
              </button>
            </div>
          </div>

          {pendingImages.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {pendingImages.map((img, i) => (
                <span
                  key={`${img.name}-${i}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800"
                >
                  <ImageIcon className="h-3 w-3" />
                  {img.name}
                  <button
                    type="button"
                    onClick={() =>
                      setPendingImages((prev) => prev.filter((_, idx) => idx !== i))
                    }
                    className="ml-1 text-indigo-500 hover:text-rose-600"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            <input
              type="url"
              value={postUrl}
              onChange={(e) => setPostUrl(e.target.value)}
              placeholder="Optional: LinkedIn post link (from Share -> Copy link)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <textarea
              rows={3}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Optional: Paste LinkedIn post caption text or search-page HTML..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-emerald-700">{feedback}</span>
            <button
              type="submit"
              disabled={submitting || (!pendingImages.length && !rawInput.trim())}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {submitting ? 'Adding to Queue...' : 'Add to AI Queue & Summarize'}
            </button>
          </div>
        </form>
      )}

      {/* Split Master-Detail Feed — Same Job-Card UX as LinkedIn Jobs */}
      <div className="grid items-start gap-4 md:grid-cols-12">
        <div className="space-y-2.5 md:col-span-5 md:max-h-[calc(100vh-240px)] md:overflow-y-auto md:pr-1">
          {filteredPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-slate-700">No post cards yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Upload hiring flyer images or paste LinkedIn posts above — Gemini Flash will turn
                each one into a scored Job Card here.
              </p>
            </div>
          ) : (
            filteredPosts.map((post) => {
              const isActive = selectedPost?.id === post.id;
              const isSaved = savedIds.has(post.id);
              const isApplied = appliedIds.has(post.id);
              return (
                <div
                  key={post.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedPostId(post.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedPostId(post.id);
                    }
                  }}
                  className={`w-full cursor-pointer rounded-2xl border p-4 text-left transition ${
                    isActive
                      ? 'border-indigo-500 bg-white ring-2 ring-indigo-500/15'
                      : post.isNew
                        ? 'border-emerald-300 bg-emerald-50/25 hover:border-emerald-400'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
                        {post.isNew && (
                          <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                            NEW
                          </span>
                        )}
                        {post.hasImage && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                            Flyer OCR
                          </span>
                        )}
                        <span className="truncate">{post.company}</span>
                      </div>
                      <a
                        href={post.applyUrl}
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 line-clamp-2 inline-block font-display text-sm font-bold text-slate-900 underline-offset-2 hover:text-indigo-700 hover:underline"
                      >
                        {post.title}
                      </a>
                    </div>
                    {post.match && (
                      <MatchBadge score={post.match.score} tier={post.match.tier} compact />
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <MapPin className="h-3 w-3 text-slate-400" />
                      {post.location}
                    </span>
                    {post.experience && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {post.experience}
                      </span>
                    )}
                    {isSaved && !isApplied && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                        Saved
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                      {(post.targetStacks || []).map((stack) => (
                        <span
                          key={stack}
                          className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700"
                        >
                          {stack}
                        </span>
                      ))}
                      {(post.hashtags || []).slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSaveJob(post, 'Applied');
                        }}
                        className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        {isApplied ? 'Applied' : 'Mark Applied'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyUrl(post);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedId === post.id ? (
                          <Check className="h-2.5 w-2.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" />
                        )}
                        {copiedId === post.id ? 'Copied' : 'Copy'}
                      </button>
                      <a
                        href={post.applyUrl}
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-800"
                      >
                        Open
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePost(post.id);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Delete post card"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="md:sticky md:top-32 md:col-span-7 md:h-[calc(100vh-165px)]">
          <JobDetailPane
            job={selectedPost}
            isSaved={selectedPost ? savedIds.has(selectedPost.id) : false}
            isApplied={selectedPost ? appliedIds.has(selectedPost.id) : false}
            onSaveJob={(j) => onSaveJob(j, 'Saved')}
            onMarkApplied={(j) => onSaveJob(j, 'Applied')}
            onGenerateNote={onGenerateNote}
          />
        </div>
      </div>
    </div>
  );
}
