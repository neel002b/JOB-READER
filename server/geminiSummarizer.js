const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent';

function getGeminiApiKey() {
  if (typeof Netlify !== 'undefined' && Netlify?.env?.get) {
    const val = Netlify.env.get('GEMINI_API_KEY');
    if (val) return val;
  }
  return process.env.GEMINI_API_KEY || '';
}

async function fetchImageAsBase64(imageUrl) {
  const res = await fetch(imageUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > 4 * 1024 * 1024) return null;
  return {
    mimeType: contentType.split(';')[0],
    data: buf.toString('base64'),
  };
}

const SYSTEM_PROMPT = `Extract structured job hiring info from the LinkedIn post text and/or flyer image.
MANDATORY RULES:
1. Only set "isHiring": true if the post or flyer image is actively hiring developers. Set "isHiring": false for tutorials, courses, or self-promotion.
2. When "isHiring": true, ALWAYS include the keyword "Hiring" clearly inside "summary" (e.g. "Company is hiring a PHP/Laravel Developer...").
Return ONLY valid JSON with these exact keys:
{
  "isHiring": boolean,
  "title": string (concise role title, e.g. "PHP Laravel Developer"),
  "company": string (company or recruiter name, or "LinkedIn Hiring Post"),
  "location": string (city/state/country or "Remote" or "Unspecified"),
  "experience": string or null (e.g. "1-3 years"),
  "salary": string or null,
  "skills": string[] (max 10 normalized tech skills like "PHP","Laravel","React.js","MySQL","OpenAI","Stripe"),
  "emails": string[],
  "phones": string[],
  "summary": string (max 2 crisp sentences starting/including "Hiring", summarizing role, stack, and how to apply),
  "extractedText": string (clean concise OCR transcript of important details from image/post, max 700 chars)
}
Keep output compact to save tokens.`;

export async function summarizePostWithGemini({
  text = '',
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  imageUrl = '',
} = {}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const parts = [{ text: SYSTEM_PROMPT }];
  if (text && text.trim()) {
    parts.push({ text: `Post Text:\n${text.trim().slice(0, 2200)}` });
  }

  let inlineImg = null;
  if (imageBase64) {
    inlineImg = {
      mimeType: imageMimeType || 'image/jpeg',
      data: imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
    };
  } else if (imageUrl) {
    inlineImg = await fetchImageAsBase64(imageUrl).catch(() => null);
  }

  if (inlineImg) {
    parts.push({ inlineData: inlineImg });
  }

  if (parts.length === 1) {
    throw new Error('Either post text or an image is required for summarization.');
  }

  const res = await fetch(GEMINI_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 450,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const err = new Error(`Gemini API HTTP ${res.status}: ${bodyText.slice(0, 180)}`);
    err.status = res.status;
    err.retryable = res.status === 429 || res.status >= 500;
    throw err;
  }

  const json = await res.json();
  const rawReply = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawReply) {
    throw new Error('Empty response from Gemini Flash');
  }

  const cleaned = rawReply
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned);
  return {
    isHiring: parsed.isHiring !== false,
    title: String(parsed.title || 'PHP / Laravel Opportunity').slice(0, 140),
    company: String(parsed.company || 'LinkedIn Hiring Post').slice(0, 100),
    location: String(parsed.location || 'Gujarat / Remote').slice(0, 100),
    experience: parsed.experience ? String(parsed.experience).slice(0, 60) : null,
    salary: parsed.salary ? String(parsed.salary).slice(0, 60) : null,
    skills: Array.isArray(parsed.skills) ? parsed.skills.slice(0, 10).map(String) : [],
    emails: Array.isArray(parsed.emails) ? parsed.emails.slice(0, 5).map(String) : [],
    phones: Array.isArray(parsed.phones) ? parsed.phones.slice(0, 5).map(String) : [],
    summary: String(parsed.summary || '').slice(0, 500),
    extractedText: String(parsed.extractedText || text || '').slice(0, 900),
    usageTokens: json?.usageMetadata?.totalTokenCount || null,
  };
}
