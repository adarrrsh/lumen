# Lumen — Local RAG Chatbot (React + Node.js + Ollama)

A private, multilingual knowledge assistant that runs entirely on your machine with lightweight open models.

> **New to this?** Open [Lumen-Setup-Guide.pdf](Lumen-Setup-Guide.pdf) for a step-by-step guide written for non-programmers.

| Feature | How it works |
|---|---|
| **RAG with citations** | Hybrid retrieval (embeddings + keyword match), with up to 2 chunks per doc for diverse sources. Answers cite `[1]`, `[2]`… which render as clickable chips linked to source cards (title, site, "updated X ago", relevance, passage). |
| **Latest citations** | Every chunk stores its document date (page `modified_time` / `Last-Modified` / fetch time). A recency boost favours fresh content, and the prompt tells the model to prefer the newest source when sources disagree. |
| **Regularly updated KB** | Websites are re-crawled on a schedule (hourly … weekly). Unchanged pages are skipped by content hash, changed pages are re-embedded, and pages removed from the site are dropped. |
| **Website crawling** | Same-site breadth-first crawl with depth and page limits. Respects `robots.txt`, throttles requests, and blocks private and intranet addresses (SSRF protection). |
| **File upload & analysis** | PDF, DOCX, TXT, MD, CSV, JSON, HTML, XML, RTF. Upload to the shared KB (admin), or attach privately to a chat and use the one-click **Summarize / Key points / Action items** buttons. Also shows word count, reading time, language and keywords. |
| **Multilingual** | Detects the question's language (script detection + franc) and replies in it, or you pick one of 20+ languages. The UI is available in English, Hindi, Spanish and French. The embedding model is multilingual, so a Hindi question can match English documents. |
| **Authentication** | JWT + bcrypt. The first account to sign up becomes **admin**. Admins manage the KB, settings and users (roles, disable, open/close sign-ups). Login and chat are rate-limited. |
| **Guardrails** | Prompt-injection blocking (in questions *and* in crawled content), PII redaction (email, phone, card with Luhn check, Aadhaar, PAN, SSN, API keys) in both directions, a safety filter (weapons, malware, self-harm with helplines), admin blocked topics, max input length, a guard against leaking the system prompt, and an optional strict-grounding mode. |

## Lightweight by default

| Role | Default model | Size |
|---|---|---|
| Chat | `qwen2.5:0.5b` | ~400 MB, runs on CPU, 4 GB RAM is enough |
| Embeddings | `granite-embedding:278m` | ~540 MB, multilingual |

There's no database server and no native modules: data lives in `backend/data/` (JSON plus an in-process vector index).
You can switch models anytime in **Settings → Models**, with one-click installs. If the machine has 8 GB+ RAM, `qwen2.5:1.5b` gives noticeably better answers.
After changing the embedding model, click **Re-index**.

## Run it

Prerequisites: Node 18+ and [Ollama](https://ollama.com) running (`ollama serve`).

```bash
npm run setup      # installs everything and pulls both models
npm run dev        # API → http://localhost:8787, app → http://localhost:5180
```

Open http://localhost:5180 and create the first (admin) account. Then go to **Knowledge base** and add files, websites or notes.

Production (single server that also serves the built UI):

```bash
npm start          # builds the frontend, serves everything on http://localhost:8787
```

Configuration lives in `backend/.env` (ports, Ollama URL, default models, upload limit, `ALLOW_PRIVATE_CRAWL`).

## Project layout

```
backend/src
  server.js            Express app, security headers, error handling
  config.js            env + default runtime settings
  db/store.js          atomic JSON persistence
  middleware/          auth (JWT, roles), upload (multer)
  routes/              auth, conversations (SSE chat), kb (files/sites/notes), admin
  services/
    ollama.js          chat streaming, embeddings, model management
    rag.js             hybrid retrieval, recency boost, prompt building
    vectorStore.js     in-process cosine index
    ingest.js          file parsing, chunking, indexing
    crawler.js         SSRF-safe crawler with robots.txt
    sources.js         scheduled re-crawl / incremental refresh
    guardrails.js      injection, PII, safety, output checks
    text.js            chunker, language detection, keywords
frontend/src
  pages/               Auth, Chat, Knowledge base, Settings, Account
  components/          Layout/sidebar, Message + citations, Markdown, Toasts
  lib/                 api + SSE client, app context (auth/theme/toasts), i18n
```

## Notes

- Small models can still make mistakes. The source cards let users check every answer.
- The vector index is fine up to roughly 100k chunks. Beyond that, swap `vectorStore.js` for Qdrant/pgvector; the interface is small.
- Scanned PDFs (images only) need OCR before upload.
