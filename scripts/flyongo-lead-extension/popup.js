let extracted = [];
let activeUrl = '';
let detectedSource = 'extension';

const crmUrlInput = document.getElementById('crmUrl');
const syncTokenInput = document.getElementById('syncToken');
const siteBadge = document.getElementById('siteBadge');
const statusEl = document.getElementById('status');
const previewEl = document.getElementById('preview');
const pushBtn = document.getElementById('pushBtn');
const copyBtn = document.getElementById('copyBtn');
const csvBtn = document.getElementById('csvBtn');

chrome.storage.local.get(['crmUrl', 'syncToken'], (res) => {
  crmUrlInput.value = res.crmUrl || 'https://whatsappcrm-orpin.vercel.app';
  syncTokenInput.value = res.syncToken || '';
});

crmUrlInput.addEventListener('change', () => {
  chrome.storage.local.set({ crmUrl: crmUrlInput.value.trim().replace(/\/+$/, '') });
});
syncTokenInput.addEventListener('change', () => {
  chrome.storage.local.set({ syncToken: syncTokenInput.value.trim() });
});

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  activeUrl = tab?.url || '';
  if (/linkedin\.com/i.test(activeUrl)) {
    siteBadge.textContent = 'LinkedIn';
    detectedSource = 'linkedin_b2b';
  } else if (/google\.[^/]+\/maps/i.test(activeUrl)) {
    siteBadge.textContent = 'Google Maps';
    detectedSource = 'google_places';
  } else if (/justdial|sulekha|indiamart/i.test(activeUrl)) {
    siteBadge.textContent = 'Directory';
    detectedSource = 'web_search';
  } else {
    siteBadge.textContent = 'Web Page';
    detectedSource = 'website_extract';
  }
});

async function extractPageLeads(autoScroll) {
  if (autoScroll) {
    const feed = document.querySelector('[role="feed"], .scaffold-layout__list-container, main');
    for (let i = 0; i < 4; i++) {
      if (feed && feed.scrollHeight > feed.clientHeight) {
        feed.scrollTop = feed.scrollHeight;
      } else {
        window.scrollTo(0, document.body.scrollHeight);
      }
      await new Promise((r) => setTimeout(r, 900));
    }
  }

  const url = window.location.href;
  const results = [];
  const seen = new Set();
  const phoneRe = /(\+?\d[\d\s\-()]{7,16}\d)/g;
  const emailRe = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

  const pushLead = (lead) => {
    const key = [
      (lead.phone || '').replace(/\D/g, ''),
      (lead.email || '').toLowerCase(),
      (lead.linkedinUrl || '').toLowerCase(),
      (lead.name || '').toLowerCase(),
    ].join('|');
    if (seen.has(key)) return;
    if (!lead.phone && !lead.email && !lead.linkedinUrl && !lead.website) return;
    seen.add(key);
    results.push(lead);
  };

  // 1. LinkedIn People / Company / Profile Extractor
  if (/linkedin\.com/i.test(url)) {
    const cards = document.querySelectorAll(
      'li.reusable-search__result-container, [data-chameleon-result-urn], .entity-result, .org-people-profile-card',
    );
    for (const card of cards) {
      const linkEl = card.querySelector('a[href*="/in/"], a[href*="/company/"]');
      const linkedinUrl = linkEl ? linkEl.href.split('?')[0] : '';
      const nameEl = card.querySelector('.entity-result__title-text a span[aria-hidden="true"], .artdeco-entity-lockup__title, h1, h2, h3');
      const name = (nameEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const titleEl = card.querySelector('.entity-result__primary-subtitle, .artdeco-entity-lockup__subtitle');
      const title = (titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const locEl = card.querySelector('.entity-result__secondary-subtitle');
      const address = (locEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const text = card.innerText || '';
      const phone = (text.match(phoneRe)?.[0] || '').trim();
      const email = (text.match(emailRe)?.[0] || '').trim();
      if (name || linkedinUrl) {
        pushLead({
          name: name || 'LinkedIn Lead',
          phone,
          email,
          company: title.includes(' at ') ? title.split(' at ').pop().trim() : '',
          title,
          address,
          linkedinUrl,
          source: 'linkedin_b2b',
        });
      }
    }

    // Single LinkedIn profile page fallback
    if (results.length === 0 && /linkedin\.com\/(?:in|company)\//i.test(url)) {
      const name = (document.querySelector('h1')?.textContent || document.title).trim();
      const title = (document.querySelector('.text-body-medium')?.textContent || '').trim();
      const text = document.body.innerText || '';
      pushLead({
        name,
        phone: (text.match(phoneRe)?.[0] || '').trim(),
        email: (text.match(emailRe)?.[0] || '').trim(),
        title,
        linkedinUrl: url.split('?')[0],
        source: 'linkedin_b2b',
      });
    }
  }

  // 2. Google Maps Deep Card Extractor
  if (/google\.[^/]+\/maps/i.test(url)) {
    const cards = document.querySelectorAll('.Nv2PK, [role="article"]');
    for (const card of cards) {
      const name = (card.querySelector('.qBF1Pd, .fontHeadlineSmall, a[aria-label]')?.textContent || '').trim();
      const mapsUrl = card.querySelector('a.hfpxzc')?.href || '';
      const ratingText = card.querySelector('.MW4etd')?.textContent || '';
      const rating = ratingText ? parseFloat(ratingText) : undefined;
      const website = card.querySelector('a[data-value="Website"]')?.href || '';
      const text = card.innerText || '';
      const phone = (text.match(phoneRe)?.[0] || '').trim();
      if (name && (phone || website || mapsUrl)) {
        pushLead({
          name,
          company: name,
          phone,
          email: '',
          website,
          mapsUrl,
          rating: Number.isFinite(rating) ? rating : undefined,
          source: 'google_places',
        });
      }
    }
  }

  // 3. tel:, wa.me, Justdial, Sulekha, IndiaMART & generic pages
  for (const a of document.querySelectorAll('a[href^="tel:"], a[href*="wa.me/"]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/(?:tel:|wa\.me\/)(\+?\d{7,15})/i);
    if (m) {
      const card = a.closest('div, li, article, tr');
      const heading = card?.querySelector('h1,h2,h3,h4,.fontHeadlineSmall,.qBF1Pd,[role="heading"]');
      pushLead({
        name: (heading?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim(),
        phone: m[1],
        email: '',
        source: 'website_extract',
      });
    }
  }

  if (results.length === 0) {
    const cards = document.querySelectorAll('.resultbox_info, .store-details, .listing, .card');
    for (const card of cards) {
      const titleEl = card.querySelector('h2, h3, h4, .lng_cont_name, a[title]');
      const name = (titleEl?.textContent || titleEl?.getAttribute('title') || '').trim();
      const text = card.innerText || '';
      const phone = (text.match(phoneRe)?.[0] || '').trim();
      const email = (text.match(emailRe)?.[0] || '').trim();
      if (phone || email) pushLead({ name: name || phone, company: name, phone, email, source: 'web_search' });
    }
  }

  return results;
}

async function runScan(autoScroll) {
  statusEl.textContent = autoScroll ? 'Auto-scrolling & extracting leads...' : 'Scanning page...';
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    statusEl.textContent = 'No active tab found.';
    return;
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractPageLeads,
    args: [autoScroll],
  });

  extracted = Array.isArray(result) ? result : [];
  statusEl.textContent = `Extracted ${extracted.length} lead(s) from ${siteBadge.textContent}.`;
  if (extracted.length > 0) {
    previewEl.textContent = extracted
      .map((r) => [r.name, r.phone, r.email, r.title, r.linkedinUrl].filter(Boolean).join(' · '))
      .join('\n');
    previewEl.style.display = 'block';
    pushBtn.style.display = 'block';
    copyBtn.style.display = 'block';
    csvBtn.style.display = 'block';
  }
}

document.getElementById('scanBtn').addEventListener('click', () => runScan(false));
document.getElementById('scrollScanBtn').addEventListener('click', () => runScan(true));

pushBtn.addEventListener('click', async () => {
  const crmUrl = crmUrlInput.value.trim().replace(/\/+$/, '');
  const token = syncTokenInput.value.trim();
  if (!crmUrl || !token) {
    statusEl.textContent = 'Paste your CRM Sync Token above first (from CRM Lead Finder).';
    return;
  }
  chrome.storage.local.set({ crmUrl, syncToken: token });
  statusEl.textContent = 'Pushing leads to FLYONGO CRM...';
  try {
    const res = await fetch(`${crmUrl}/api/contacts/lead-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        source: detectedSource,
        pageUrl: activeUrl,
        queryLabel: `${siteBadge.textContent} Sync`,
        leads: extracted,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    statusEl.textContent = `Synced ${json.count} leads directly into FLYONGO CRM!`;
  } catch (err) {
    statusEl.textContent = `Sync failed: ${err.message}. Use Copy Leads as fallback.`;
  }
});

copyBtn.addEventListener('click', async () => {
  const text = extracted
    .map((r) => [r.name, r.phone, r.email, r.company].filter(Boolean).join(', '))
    .join('\n');
  await navigator.clipboard.writeText(text);
  statusEl.textContent = `Copied ${extracted.length} leads! Paste in CRM -> Group / Bulk.`;
});

csvBtn.addEventListener('click', () => {
  const rows = [
    ['Name', 'Phone', 'Email', 'Company', 'Title', 'Website', 'LinkedIn'],
    ...extracted.map((r) => [
      r.name || '',
      r.phone || '',
      r.email || '',
      r.company || '',
      r.title || '',
      r.website || '',
      r.linkedinUrl || '',
    ]),
  ];
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `flyongo-leads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
});
