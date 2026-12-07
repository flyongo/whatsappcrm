let extracted = [];

function extractFromCurrentPage() {
  const results = [];
  const seen = new Set();
  const phoneRe = /(\+?\d[\d\s\-()]{7,16}\d)/g;

  const addLead = (name, rawPhone) => {
    const digits = (rawPhone || '').replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return;
    if (seen.has(digits)) return;
    seen.add(digits);
    const cleanName = (name || '').replace(/\s+/g, ' ').trim().slice(0, 70) || digits;
    results.push({ name: cleanName, phone: rawPhone.trim() });
  };

  // 1. tel: and wa.me links
  for (const a of document.querySelectorAll('a[href^="tel:"], a[href*="wa.me/"]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/(?:tel:|wa\.me\/)(\+?\d{7,15})/i);
    if (m) {
      const card = a.closest('div, li, article, tr');
      const heading = card?.querySelector('h1,h2,h3,h4,.fontHeadlineSmall,.qBF1Pd,[role="heading"]');
      addLead(heading?.textContent || a.textContent, m[1]);
    }
  }

  // 2. Google Maps cards (.Nv2PK) & directory cards (Justdial, Sulekha, IndiaMART)
  const cards = document.querySelectorAll('.Nv2PK, [role="article"], .resultbox_info, .store-details, .listing, .card');
  for (const card of cards) {
    const titleEl = card.querySelector('.qBF1Pd, .fontHeadlineSmall, h2, h3, h4, .lng_cont_name, a[title]');
    const name = titleEl?.textContent || titleEl?.getAttribute('title') || '';
    const text = card.innerText || '';
    for (const m of text.matchAll(phoneRe)) {
      addLead(name, m[1]);
    }
  }

  // 3. Fallback: visible page text
  if (results.length === 0) {
    const lines = (document.body.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    let prevLabel = '';
    for (const line of lines) {
      const matches = [...line.matchAll(phoneRe)];
      if (matches.length === 0) {
        if (line.length >= 3 && line.length <= 65) prevLabel = line;
      } else {
        for (const m of matches) {
          addLead(prevLabel, m[1]);
        }
      }
    }
  }

  return results;
}

document.getElementById('scanBtn').addEventListener('click', async () => {
  const statusEl = document.getElementById('status');
  const previewEl = document.getElementById('preview');
  const copyBtn = document.getElementById('copyBtn');
  const csvBtn = document.getElementById('csvBtn');
  statusEl.textContent = 'Scanning page...';

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    statusEl.textContent = 'No active tab found.';
    return;
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractFromCurrentPage,
  });

  extracted = Array.isArray(result) ? result : [];
  statusEl.textContent = `Found ${extracted.length} unique phone leads.`;
  if (extracted.length > 0) {
    const text = extracted.map((r) => `${r.name}, ${r.phone}`).join('\n');
    previewEl.textContent = text;
    previewEl.style.display = 'block';
    copyBtn.style.display = 'block';
    csvBtn.style.display = 'block';
  }
});

document.getElementById('copyBtn').addEventListener('click', async () => {
  const text = extracted.map((r) => `${r.name}, ${r.phone}`).join('\n');
  await navigator.clipboard.writeText(text);
  document.getElementById('status').textContent = `Copied ${extracted.length} leads! Paste in CRM -> Group / Bulk.`;
});

document.getElementById('csvBtn').addEventListener('click', () => {
  const rows = [['Name', 'Phone'], ...extracted.map((r) => [r.name, r.phone])];
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `flyongo-leads-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
});
