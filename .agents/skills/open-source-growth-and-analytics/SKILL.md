---
name: open-source-growth-and-analytics
description: >-
  100% free, open-source, privacy-safe growth, SEO, ad research, and CRM
  analytics workflows using SearXNG, DuckDuckGo, public Meta Ad Library,
  Ollama/open-weight LLMs, and built-in CRM CSV/JSON analytics with zero
  paid SaaS lock-in or harmful automation.
---

# Open-Source Free Growth & Analytics Runbook

## Safe, Free, Open-Source Stack
1. **Free Web & Competitor Research (No Paid APIs Required)**:
   - Use **DuckDuckGo** or self-hosted **SearXNG** (configured in `src/lib/connectors/search-providers.ts`) for live market, competitor, and travel trend discovery.
   - Use the public **Meta Ad Library** (`https://www.facebook.com/ads/library/`) or official `ads_archive` Graph API — never use unauthorized scrapers or anti-bot bypasses.
2. **Free & Open-Weight AI Models**:
   - Prefer **Ollama** (`http://localhost:11434/v1`), **vLLM**, **Google AI Studio Free Tier** (`gemini-4-hydrogen` / `gemini-2.5-flash`), or **Groq Free Tier** for zero-cost CRM drafting, template generation, and analytics Q&A.
3. **Built-In CRM Analytics & Exports**:
   - Use `/api/analytics/overview` and `/api/analytics/ask` for natural-language ROI, response-time, and conversion reporting.
   - Export reports with UTF-8 BOM CSV formatting so Excel opens multilingual/Hindi/currency data cleanly.
4. **Safety & Compliance**:
   - Never store plaintext API keys; always encrypt secrets via AES-256-GCM (`encrypt` / `encryptCrmSecrets`).
   - Respect Meta WhatsApp opt-in/DND flags and 24-hour customer service windows on every campaign.
