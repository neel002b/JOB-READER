if (!window.__radarContentLoaded) {
  window.__radarContentLoaded = true;

  const TECH_MATCH_RX =
    /\b(php|laravel|core\s*php|php\s*[78](?:\.\d)?|node\.?js|nodejs|express(?:\.?js)?|full[- ]?stack\s*developer|web\s*developer)\b|#(?:phpdeveloper|phpdevloper|laraveldeveloper|laraveldevloper|phpjobs|phplaravel|phplaraveldeveloper|phplaraveldevlopwer|nodejs|expressjs|nodedeveloper|fullstackdeveloper|webdeveloper|php|laravel)\b/i;

  const NON_PHP_ONLY_RX =
    /\b(python|django|flask|java\s+developer|spring\s*boot|\.net|c#|asp\.net|flutter|react\s+native|ios\s+developer|android\s+developer|devops|sre|qa\s+engineer|data\s+analyst|angular|bde|business\s+development|digital\s+marketing|seo\s+executive|hr\s+executive|telecaller|accountant|graphic\s+designer|ui\/ux)\b/i;

  const MANDATORY_HIRING_RX =
    /\bhiring\b|#(?:hiring|techhiring|contracthiring|hiringnow|wearehiring|nowhiring)\b/i;

  const JOB_SEEKER_RX =
    /\b(?:i\s+am\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|opportunities|role|position)|i['’]?m\s+(?:currently\s+)?(?:actively\s+)?(?:looking|searching|seeking)\s+for\s+(?:a\s+)?(?:job|opportunity|role)|i\s+have\s+\d+\+?\s*years?\s+of\s+experience|available\s+to\s+join\s+(?:within|immediately)|immediately\s+available\s+for|open\s+to\s+work|currently\s+unemployed|laid\s+off|lost\s+my\s+job|please\s+(?:help\s+me\s+find|refer\s+me)|if\s+(?:anyone|you)\s+(?:is|are)\s+hiring|seeking\s+(?:my\s+)?next\s+(?:opportunity|role))\b|#(?:opentowork|jobseeker|lookingforjob|openforwork|needajob)\b/i;

  const HASHTAG_RX =
    /#(?:suratjobs|suratjob|ahmedabadjobs|ahmemdabadjobs|gandhinagarjobs|gujaratjobs|vadodarajobs|remotejobs|contracthiring|laraveldeveloper|laraveldevloper|phpdeveloper|phpdevloper|phpjobs|itjobs|hiring|hiringnow|wearehiring|fullstackdeveloper|techhiring|webdeveloper|nodejs|expressjs|nodedeveloper|phplaravel|phplaraveldeveloper)\b/gi;

  const STACK_MATCHERS = [
    { label: 'PHP', rx: /\bphp\b|#phpdevl?oper|#phpjobs|#phplaravel/i },
    { label: 'PHP Laravel', rx: /\blaravel\b|#laraveldevl?oper|#phplaravel/i },
    { label: 'PHP AI', rx: /(?=.*\bphp\b)(?=.*\b(ai|openai|llm|chatgpt|chatbot)\b)/is },
    { label: 'Laravel AI', rx: /(?=.*\blaravel\b)(?=.*\b(ai|openai|llm|chatgpt|chatbot)\b)/is },
    { label: 'Laravel React', rx: /(?=.*\blaravel\b)(?=.*\breact(?:\.?js)?\b)/is },
    { label: 'Node + Express', rx: /\b(?:node\.?js|nodejs|express(?:\.?js)?)\b|#(?:nodejs|expressjs|nodedeveloper)\b/i },
  ];

  const POST_URN_RX = /(?:urn:li:(?:activity|ugcPost|share):|activity[-:])(\d{15,22})/;
  const POST_URN_ENCODED_RX = /urn%3Ali%3A(?:activity|ugcPost|share)%3A(\d{15,22})/i;
  const POST_PATH_RX =
    /https?:\/\/(?:www\.)?linkedin\.com\/(?:feed\/update\/urn:li:(?:activity|ugcPost|share):\d+[^"'\s\\<]*|posts\/[a-z0-9_-]+-activity-(\d{15,22})[^"'\s\\<]*)/i;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function normalizeText(raw = '') {
    return raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }

  function hashText(str = '') {
    let h = 0;
    for (let i = 0; i < str.length; i += 1) {
      h = (h * 31 + str.charCodeAt(i)) >>> 0;
    }
    return h.toString(36);
  }

  function isNoiseContainer(el) {
    const txt = (el.innerText || '').trim();
    if (txt.length < 35) return true;
    if (/Are these results helpful\?/i.test(txt)) return true;
    if (/^(Posts|Sort by|Content type|From member|All filters|Reset)\b/i.test(txt) && txt.length < 220) {
      return true;
    }
    return false;
  }

  /**
   * Count how many independent post cards seem to exist inside `el`.
   * A true single post card never contains >= 2 independent post control menus
   * or >= 2 independent Like+Comment reaction toolbars.
   */
  function estimatePostCountInside(el) {
    const controlMenus = el.querySelectorAll(
      'button[aria-label*="control menu" i], button[aria-label*="More actions" i], button[aria-label*="actions for" i]'
    ).length;
    if (controlMenus >= 2) return controlMenus;

    const followBtns = Array.from(el.querySelectorAll('button')).filter((b) =>
      /^(Follow|Following|Connect|\+ Follow)$/i.test((b.innerText || '').trim())
    ).length;
    if (followBtns >= 2) return followBtns;

    const commentBtns = Array.from(el.querySelectorAll('button')).filter((b) =>
      /^Comment$/i.test((b.innerText || b.getAttribute('aria-label') || '').trim())
    ).length;
    if (commentBtns >= 2) return commentBtns;

    return 1;
  }

  function looksLikeSinglePostCard(el) {
    if (!el || isNoiseContainer(el)) return false;
    const txt = (el.innerText || '').trim();
    if (txt.length > 6500) return false;
    if (estimatePostCountInside(el) > 1) return false;

    const hasCardSignals =
      /\b\d+\s*[hdwmo]\s*(?:•|\n|$)/i.test(txt) ||
      /\b(1st|2nd|3rd\+?)\b/.test(txt) ||
      Boolean(
        el.querySelector(
          'button[aria-label*="control menu" i], button[aria-label*="More actions" i], [data-urn*="urn:li:"]'
        )
      ) ||
      Array.from(el.querySelectorAll('button')).some((b) =>
        /^(Follow|Like|Comment|Repost|Send)$/i.test((b.innerText || '').trim())
      );

    return hasCardSignals;
  }

  function splitIfMultiPostWrapper(candidates) {
    const out = [];
    const seen = new Set();

    const pushUnique = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      out.push(el);
    };

    for (const el of candidates) {
      if (isNoiseContainer(el)) continue;
      if (estimatePostCountInside(el) <= 1) {
        pushUnique(el);
        continue;
      }
      // Descend directly into children when an outer wrapper spans multiple posts
      const queue = Array.from(el.children || []);
      let depthGuard = 0;
      while (queue.length && depthGuard < 80) {
        depthGuard += 1;
        const child = queue.shift();
        if (!child || isNoiseContainer(child)) continue;
        if (estimatePostCountInside(child) > 1) {
          queue.push(...Array.from(child.children || []));
        } else if (looksLikeSinglePostCard(child)) {
          pushUnique(child);
        }
      }
    }

    // Never keep an outer node that contains a narrower valid post node in `out`
    return out.filter((el) => !out.some((other) => other !== el && el.contains(other)));
  }

  function findFeedContainers() {
    const main = document.querySelector('main') || document.body;

    // Ordered selector tiers — stop at the first tier that returns isolated post cards
    const tiers = [
      () =>
        Array.from(
          main.querySelectorAll(
            '[data-urn*="urn:li:activity:"], [data-urn*="urn:li:ugcPost:"], [data-chameleon-result-urn*="urn:li:"], [data-view-name="feed-full-update"], .feed-shared-update-v2, .reusable-search__result-container'
          )
        ),
      () => Array.from(main.querySelectorAll('[role="list"] > [role="listitem"]')),
      () =>
        Array.from(main.querySelectorAll('ul > li')).filter((li) => {
          // Ignore bullet lists inside an already-contained post body
          const parentList = li.closest('ul');
          if (!parentList) return false;
          return !parentList.parentElement?.closest('[role="listitem"], [data-view-name="feed-full-update"]') &&
            looksLikeSinglePostCard(li);
        }),
      () => {
        // Tier 4: Find the SDUI list container whose direct children are individual post cards
        const containers = Array.from(main.querySelectorAll('div, section, ul'));
        let bestChildren = [];
        for (const parent of containers) {
          if (parent.children.length < 1 || parent.children.length > 60) continue;
          const matchingChildren = Array.from(parent.children).filter(looksLikeSinglePostCard);
          if (matchingChildren.length > bestChildren.length) {
            bestChildren = matchingChildren;
          }
        }
        return bestChildren;
      },
    ];

    for (const getTier of tiers) {
      const raw = getTier().filter((el) => !isNoiseContainer(el));
      if (!raw.length) continue;
      const isolated = splitIfMultiPostWrapper(raw).filter(looksLikeSinglePostCard);
      if (isolated.length > 0) {
        return isolated;
      }
    }

    return [];
  }

  function decodeTrackingPayloadForUrn(rawValue) {
    if (!rawValue) return null;

    const direct = rawValue.match(POST_URN_RX) || rawValue.match(POST_URN_ENCODED_RX);
    if (direct) return direct[1];

    const urlHit = rawValue.match(POST_PATH_RX);
    if (urlHit?.[1]) return urlHit[1];

    // LinkedIn SDUI puts UTF-8 JSON byte arrays inside data-view-tracking-scope ("data":[123,34,...])
    const byteArrayMatches = rawValue.matchAll(/"data"\s*:\s*\[([\d,\s]{20,})\]/g);
    for (const m of byteArrayMatches) {
      try {
        const bytes = m[1]
          .split(',')
          .map((n) => Number(n.trim()))
          .filter((n) => n >= 0 && n <= 255);
        if (!bytes.length) continue;
        const decoded = new TextDecoder().decode(new Uint8Array(bytes));
        const urnHit = decoded.match(POST_URN_RX) || decoded.match(POST_PATH_RX);
        if (urnHit?.[1]) return urnHit[1];
      } catch {
        // ignore invalid byte arrays
      }
    }

    // Also try Base64 tokens inside tracking JSON
    const b64Matches = rawValue.matchAll(/["']([A-Za-z0-9+/=_-]{24,})["']/g);
    for (const m of b64Matches) {
      try {
        const normalized = m[1].replace(/-/g, '+').replace(/_/g, '/');
        const decoded = atob(normalized);
        const urnHit = decoded.match(POST_URN_RX);
        if (urnHit?.[1]) return urnHit[1];
      } catch {
        // ignore non-base64 tokens
      }
    }

    return null;
  }

  function lookupEmbeddedJsonUrn(bodyText) {
    const clean = (bodyText || '').replace(/\s+/g, ' ').trim();
    // Pick a distinctive phrase from inside THIS single post body so it never matches another card
    const probe = clean.slice(35, 85).replace(/[^\w\s.,#/-]/g, '').trim();
    if (probe.length < 18) return null;

    const scripts = document.querySelectorAll('code[id^="bpr-guid-"], code, script:not([src])');
    for (const node of scripts) {
      const text = node.textContent || '';
      if (text.length < 100 || text.length > 600000) continue;
      const idx = text.indexOf(probe);
      if (idx < 0) continue;

      const windowSlice = text.slice(Math.max(0, idx - 2500), Math.min(text.length, idx + 2500));
      const urns = [
        ...new Set(
          Array.from(windowSlice.matchAll(/urn:li:(?:activity|ugcPost|share):(\d{15,22})/g)).map((m) => m[1])
        ),
      ];
      if (urns.length === 1) {
        return {
          activityId: urns[0],
          postUrl: `https://www.linkedin.com/feed/update/urn:li:activity:${urns[0]}/`,
        };
      }
    }
    return null;
  }

  function extractPostIdentity(el, bodyText) {
    // 1. Direct <a href> strictly inside THIS single card
    for (const a of el.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href') || '';
      const fullHref = href.startsWith('/') ? `https://www.linkedin.com${href}` : href;
      if (/\/(?:in|company|school|jobs|search|signup|login)\//i.test(fullHref) && !POST_URN_RX.test(fullHref)) {
        continue;
      }
      const pathMatch = fullHref.match(POST_PATH_RX);
      if (pathMatch) {
        return {
          activityId: pathMatch[1] || (fullHref.match(POST_URN_RX)?.[1] ?? hashText(fullHref)),
          postUrl: pathMatch[0].split('?')[0],
          hasDirectPostUrl: true,
        };
      }
      const act = fullHref.match(POST_URN_RX) || fullHref.match(POST_URN_ENCODED_RX);
      if (act) {
        return {
          activityId: act[1],
          postUrl: `https://www.linkedin.com/feed/update/urn:li:activity:${act[1]}/`,
          hasDirectPostUrl: true,
        };
      }
    }

    // 2. Scan attributes on this card & its descendants (including Base64/byte-array SDUI tracking attributes)
    const nodes = [el, ...el.querySelectorAll('[data-urn], [data-chameleon-result-urn], [data-view-tracking-scope], [data-id], [id]')];
    for (const node of nodes.slice(0, 60)) {
      for (const attr of node.attributes || []) {
        const id = decodeTrackingPayloadForUrn(attr.value);
        if (id) {
          return {
            activityId: id,
            postUrl: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
            hasDirectPostUrl: true,
          };
        }
      }
    }

    // 3. Scan this card's outerHTML directly
    const htmlUrn = (el.outerHTML || '').match(POST_URN_RX) || (el.outerHTML || '').match(POST_URN_ENCODED_RX);
    if (htmlUrn) {
      return {
        activityId: htmlUrn[1],
        postUrl: `https://www.linkedin.com/feed/update/urn:li:activity:${htmlUrn[1]}/`,
        hasDirectPostUrl: true,
      };
    }

    // 4. Scoped lookup inside hydrated <code>/<script> JSON matching a unique phrase from THIS card
    const embedded = lookupEmbeddedJsonUrn(bodyText);
    if (embedded) {
      return { ...embedded, hasDirectPostUrl: true };
    }

    // 5. Fallback before MAIN-world React Fiber & menu inspection in background.js
    return {
      activityId: `dom-${hashText(bodyText.slice(0, 160))}`,
      postUrl: '',
      hasDirectPostUrl: false,
    };
  }

  function extractCleanCardText(el) {
    const rawLines = normalizeText(el.innerText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const uiChromeRx =
      /^(?:Like|Comment|Repost|Send|Share|Follow|Following|Connect|More|See\s+more|…more|\.{3}more|Promoted|Feed post|•\s*\d+(?:st|nd|rd|th)\+?|\d+(?:st|nd|rd|th)\+?|\d+\s+comments?|\d+\s+reposts?|\d+)$/i;

    const cleanLines = rawLines.filter((line) => !uiChromeRx.test(line));

    let author = '';
    let postedAge = '';
    const bodyLines = [];

    for (let i = 0; i < cleanLines.length; i += 1) {
      const line = cleanLines[i];
      if (!author && i === 0 && line.length < 70 && !MANDATORY_HIRING_RX.test(line)) {
        author = line.replace(/\s*•.*$/, '').trim();
        continue;
      }
      if (i <= 4 && /^(?:\d+\s*[hdwmo]|just now)\b/i.test(line) && line.length < 24) {
        postedAge = line.replace(/\s*•.*/, '').trim();
        continue;
      }
      const nextHasTimestamp =
        !postedAge &&
        cleanLines
          .slice(i + 1, i + 3)
          .some((nxt) => /^(?:\d+\s*[hdwmo]|just now)\b/i.test(nxt) && nxt.length < 24);
      if (
        i <= 3 &&
        author &&
        line.length < 110 &&
        !MANDATORY_HIRING_RX.test(line) &&
        (/\|/.test(line) || nextHasTimestamp)
      ) {
        // Author headline line (e.g., "Human Resources Executive Cypherox Technologies Pvt Ltd")
        continue;
      }
      bodyLines.push(line);
    }

    const bodyText = bodyLines.join('\n').trim() || cleanLines.join('\n').trim();
    return {
      author,
      postedAge,
      bodyText,
      flatText: bodyText.replace(/\s+/g, ' ').trim(),
    };
  }

  function extractBestImage(el) {
    for (const img of el.querySelectorAll('img[src]')) {
      const src = img.src || '';
      if (!src.startsWith('http')) continue;
      if (/profile-displayphoto|company-logo|shrink_100|shrink_200|emoji|static\.licdn\.com/i.test(src)) {
        continue;
      }
      const rect = img.getBoundingClientRect();
      if ((img.naturalWidth && img.naturalWidth < 160) || (rect.width > 0 && rect.width < 140)) {
        continue;
      }
      return src;
    }
    return '';
  }

  function extractExternalLinks(el) {
    const links = [];
    for (const a of el.querySelectorAll('a[href]')) {
      const href = a.href || '';
      if (/lnkd\.in\/|forms\.gle\/|docs\.google\.com\/forms/i.test(href)) {
        links.push(href);
      }
    }
    return [...new Set(links)];
  }

  async function expandSingleCardMoreButton(el) {
    let clicked = 0;
    for (const btn of el.querySelectorAll('button, a[role="button"]')) {
      const label = (btn.innerText || btn.getAttribute('aria-label') || '').trim();
      if (/^(?:…|\.{3})?\s*(?:see\s+)?more$/i.test(label)) {
        try {
          btn.click();
          clicked += 1;
        } catch {
          // ignore
        }
      }
    }
    if (clicked > 0) await sleep(320);
  }

  function evaluatePostMatch(flatText, imageUrl) {
    if (JOB_SEEKER_RX.test(flatText)) {
      return { matched: false, reason: 'Skipped (job seeker, not hiring)' };
    }
    const hasExplicitTargetStack =
      /\b(?:php|laravel|core\s*php|php\s*[78](?:\.\d)?|node\.?js|nodejs|express(?:\.?js)?)\b|#(?:phpdeveloper|phpdevloper|laraveldeveloper|laraveldevloper|phpjobs|phplaravel|phplaraveldeveloper|phplaraveldevlopwer|nodejs|expressjs|nodedeveloper)/i.test(
        flatText
      );
    const hasNonPhpOnly = NON_PHP_ONLY_RX.test(flatText) && !hasExplicitTargetStack;
    const hasMandatoryHiring = MANDATORY_HIRING_RX.test(flatText);

    // 1. Best match: text has both Hiring ("We are hiring" / #Hiring) AND PHP/Laravel/Node+Express
    if (hasExplicitTargetStack && hasMandatoryHiring) {
      return { matched: true, reason: 'Hiring + PHP/Laravel match' };
    }

    // 2. Flyer image post: only when short caption (< 160 chars) and not explicitly non-PHP roles
    if (imageUrl && !hasNonPhpOnly && flatText.length < 160 && (hasMandatoryHiring || flatText.length < 100)) {
      return { matched: true, reason: 'Flyer image (Gemini checks Hiring + PHP/Laravel)' };
    }

    return {
      matched: false,
      reason: !hasMandatoryHiring ? 'Skipped (no "Hiring" keyword)' : 'Skipped (not PHP/Laravel)',
    };
  }

  async function waitForFeedResults(timeoutMs = 7500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (/No results found/i.test(document.body?.innerText || '')) return false;
      const found = findFeedContainers();
      if (found.length > 0) return true;
      await sleep(450);
    }
    return findFeedContainers().length > 0;
  }

  function reportProgress(stepIndex, totalCards, statusText, matchedCount) {
    try {
      chrome.runtime.sendMessage({
        type: 'SCAN_CARD_PROGRESS',
        stepIndex,
        totalCards,
        statusText,
        matchedCount,
      });
    } catch {
      // ignore if background not listening
    }
  }

  async function crawlSearchResultsStepByStep({ scrollSteps = 3, maxResults = 10, cityHint = '' } = {}) {
    // Clear stale markers from earlier scans on this tab
    for (const old of document.querySelectorAll('[data-radar-card-idx]')) {
      old.removeAttribute('data-radar-card-idx');
    }

    const hasResults = await waitForFeedResults(7500);
    if (!hasResults) {
      return { posts: [], totalChecked: 0, rawContainers: 0 };
    }

    // Scroll cleanly until we have loaded up to maxResults isolated cards or finished scrollSteps
    for (let s = 0; s < scrollSteps; s += 1) {
      const current = findFeedContainers();
      if (current.length >= maxResults) break;
      window.scrollBy({ top: Math.round(window.innerHeight * 0.9), behavior: 'smooth' });
      await sleep(950);
    }

    const allCards = findFeedContainers();
    const cardsToCheck = allCards.slice(0, maxResults);
    const posts = [];
    const seenIds = new Set();

    for (let i = 0; i < cardsToCheck.length; i += 1) {
      const el = cardsToCheck[i];
      el.setAttribute('data-radar-card-idx', String(i));

      // Scroll smoothly to THIS exact result card so LinkedIn hydrates its full text & media
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        // ignore
      }
      await sleep(280);
      await expandSingleCardMoreButton(el);

      const { author, postedAge, bodyText, flatText } = extractCleanCardText(el);
      const imageUrl = extractBestImage(el);
      const check = evaluatePostMatch(flatText, imageUrl);

      if (!check.matched) {
        reportProgress(i + 1, cardsToCheck.length, check.reason, posts.length);
        continue;
      }

      const identity = extractPostIdentity(el, flatText);
      if (seenIds.has(identity.activityId)) {
        reportProgress(i + 1, cardsToCheck.length, 'Duplicate skipped', posts.length);
        continue;
      }
      seenIds.add(identity.activityId);

      const hashtags = [...new Set((flatText.match(HASHTAG_RX) || []).map((t) => t.toLowerCase()))];
      const stacks = STACK_MATCHERS.filter((m) => m.rx.test(flatText)).map((m) => m.label);
      const externalLinks = extractExternalLinks(el);

      posts.push({
        cardIdx: i,
        activityId: identity.activityId,
        postUrl: identity.postUrl,
        hasDirectPostUrl: identity.hasDirectPostUrl,
        searchPageUrl: window.location.href,
        author,
        postedAge,
        externalLinks,
        text: bodyText.slice(0, 2400),
        flatText: flatText.slice(0, 2400),
        imageUrl,
        cityHint: cityHint || '',
        hashtags,
        stacks: stacks.length ? stacks : imageUrl ? ['Flyer Image'] : ['PHP'],
        hasImage: Boolean(imageUrl),
        sourceName: author || (cityHint ? `LinkedIn ${cityHint}` : 'LinkedIn Post'),
      });

      reportProgress(
        i + 1,
        cardsToCheck.length,
        `Matched${author ? `: ${author}` : ''}`,
        posts.length
      );
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });

    return {
      posts,
      totalChecked: cardsToCheck.length,
      rawContainers: allCards.length,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SCAN_LINKEDIN_POSTS') {
      const steps = Number(msg.scrollSteps ?? 3);
      const maxResults = Number(msg.maxResults ?? 10);
      crawlSearchResultsStepByStep({
        scrollSteps: steps,
        maxResults,
        cityHint: msg.cityHint || '',
      })
        .then((res) =>
          sendResponse({
            ok: true,
            posts: res.posts,
            totalChecked: res.totalChecked,
            rawContainers: res.rawContainers,
            pageUrl: window.location.href,
          })
        )
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    return false;
  });
}