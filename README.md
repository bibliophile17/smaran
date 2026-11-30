# Smaran (स्मरण)

**Remember. Understand. Follow through.**

A voice-first memory companion for patients and family caregivers in India. After a clinic visit, the user says what they remember the doctor told them, in Marathi, Hindi, Hinglish or English. Smaran turns it into a simple checklist, shows what the user is **unsure** about, and prepares a question to ask the clinic.

> **Smaran never invents missing instructions.** It is a memory aid, not a diagnostic tool, prescription manager or medical advice service. Every item is _patient-reported and unverified_.

Built for the Scaler x Wispr Flow "India Runs on Voice" hackathon (Healthcare track), Round 2.

## The behaviour that matters

| The user says                                                    | Smaran does                                                                                                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| "…kuch foods avoid karne hain, lekin mujhe yaad nahi kaunse."    | Keeps "told to avoid some foods", marks it **Unclear**, lists **no** foods, prepares: _"Which foods should I avoid?"_  |
| "Tablet subah leni hai, lekin khane se pehle ya baad yaad nahi." | Keeps "a tablet in the morning", marks before/after food **Unclear**, recommends no timing, prepares a clinic question |

Only two statuses exist: **Remembered** (the user said it clearly) and **Unclear**. There is deliberately no "doctor confirmed" status, because the product has no clinician-confirmed source.

## How "never invent" is enforced (not just requested)

1. The AI must return, for every item, an `evidence` quote copied from the user's own words.
2. The server checks that quote actually appears in the transcript (ignoring case and punctuation). **Items that fail are dropped** and the user is told how many were removed. See `lib/validate.js`.
3. Output must pass a strict schema (fixed categories and statuses, length limits, unknown fields stripped) before anything is shown. Malformed output shows a safe error, never partial data.
4. The UI renders all text with `textContent` (no HTML injection) and shows the user's original quote under each item.

Limit: step 2 proves a quote exists, not that the item's wording is a faithful summary of it. That is why every item is editable and labelled unverified.

## Run locally

Requires Node 18+ (developed on Node 22). **No npm install needed: zero dependencies.**

```bash
npm start            # http://localhost:8080
npm test             # 29 automated tests
```

With no API key the app runs in **Demo mode**: only the three built-in fictional sample scenarios can be analysed, results are prewritten, and the UI says so on every screen. Free text is refused with an explanation. Smaran never presents mock output as live AI analysis.

### Environment variables

| Variable               | Purpose                                                                                                                                                                       | Default            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `ANTHROPIC_API_KEY`    | Enables live AI via Anthropic                                                                                                                                                 | unset              |
| `ANTHROPIC_MODEL`      | Model id                                                                                                                                                                      | `claude-haiku-5-5` |
| `GEMINI_API_KEY`       | Enables live AI via Google Gemini (alternative)                                                                                                                               | unset              |
| `GEMINI_MODEL`         | Model id                                                                                                                                                                      | `gemini-3.5-flash` |
| `LLM_PROVIDER`         | `anthropic` or `gemini`. If unset, inferred from whichever key is set (Anthropic wins if both are set). If set but that provider's key is missing, Smaran stays in Demo mode. | inferred           |
| `PORT`                 | HTTP port                                                                                                                                                                     | `8080`             |
| `MAX_TRANSCRIPT_CHARS` | Max input length                                                                                                                                                              | `4000`             |
| `RATE_LIMIT_PER_MIN`   | Requests per minute per client IP on `/api/extract`                                                                                                                           | `20`               |
| `LLM_TIMEOUT_MS`       | Timeout for each AI request, in milliseconds                                                                                                                                  | `25000`            |
| `LLM_BASE_URL`         | Overrides the AI provider's base URL (used by the automated tests with a fake local provider)                                                                                 | provider default   |

Keys are read only on the server and are never sent to the browser or logged. To load a local `.env`: `npm run start:env` (Node 20.6+). See `.env.example`. Never commit a real `.env`.

## Docker

```bash
docker build -t smaran .
docker run --rm -p 8080:8080 smaran                              # demo mode
docker run --rm -p 8080:8080 -e ANTHROPIC_API_KEY=... smaran     # live AI
```

The `Dockerfile` was written **without sight of the hackathon's Docker template** and has **not been built in the environment it was authored in** (no Docker daemon was available). The file layout it copies was verified by running the server and its health check from a copy containing only those files. If the template requires a specific base image, port or structure, adapt the `Dockerfile` to it.

## Deploying

Any host that runs a Dockerfile or plain Node works (the app is one process listening on `$PORT`). Free tiers change, so check current terms. Set `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` as a _secret environment variable_ on the host if you want live AI; otherwise the deployment runs in Demo mode. Free hosts may sleep when idle, so open the link shortly before judging to wake it.

### Vercel

The repo also deploys to Vercel without changing the app: `public/` is served as static files, and `api/health.js`, `api/samples.js` and `api/extract.js` are thin entry points that reuse the same handler as `server.js` (`lib/vercel-handler.js`). `vercel.json` re-applies the same security headers (including the CSP) to static files. `npm start`, Docker and local behaviour are unchanged.

1. Push the repo to GitHub (confirm `.env` is not tracked).
2. In Vercel: **Add New > Project**, import the repo. Leave Framework Preset as **Other**; no build or install command is needed (`vercel.json` sets them to none).
3. Optional, for live AI: **Settings > Environment Variables**, add `ANTHROPIC_API_KEY` (or `GEMINI_API_KEY`) for Production, then redeploy. Without a key the site runs in Demo mode.
4. Deploy, then open `/api/health` on the public URL. It should return `{"ok":true,"liveAi":false,"provider":null}` in Demo mode.

Vercel caveats: the per-minute rate limit is held in memory, so on serverless it applies per warm function instance, not globally. This adapter was tested locally (see below), **not on Vercel itself**; check the deployed URL before relying on it.

## Privacy and safety

- **No audio is stored by Smaran.** Voice input uses the browser's built-in speech recognition. Some browsers (for example Chrome) send audio to their own provider for transcription. The welcome screen says so.
- In live mode the **transcript text** is sent from the server to the AI provider to build the checklist. The server does not log or keep transcripts or keys (it logs nothing about request content).
- Nothing is saved on the device except the chosen language. **"Delete everything"** clears the page state and that preference.
- **Urgent-phrase trigger** (`public/emergency.js`): a fixed, rule-based list of phrases in English, Hinglish, Hindi and Marathi (chest pain, difficulty breathing, heavy bleeding, fainting and similar). It is **not** an emergency detector: it will miss symptoms, misread speech, and fire if a user merely repeats a warning the doctor gave. It shows a fixed message advising 112 or the doctor. No AI is involved in that decision.
- Rate limiting, request-size limits, path-traversal protection and a strict Content-Security-Policy are in `server.js`.

## What has and has not been tested

**Tested (automated, `npm test`, headless Chromium and manual checks):**

- Validation, invention guard, schema handling, provider selection and emergency phrases.
- Server endpoints, input limits, rate limiting and static-file safety.
- Vercel entry points (`api/*.js`) mounted on a local HTTP server: health, samples, demo-mode extract, validation errors and urgent flag.
- Live-AI code path against a **fake local provider** (tests Smaran's plumbing and safeguards, **not** the quality of any real model).
- Full user journey in English, Hindi and Marathi at phone width: welcome, recall, checklist, edit, clinic questions, review and delete; no horizontal scroll at 360px or 1280px; no console or CSP errors.
- Voice wiring against a **simulated** speech-recognition object.
- **Read-aloud (text-to-speech) manually checked on one device.** Voice availability and pronunciation vary by device, installed voices and browser support. The app provides an on-screen text fallback when a suitable voice is unavailable.

**NOT tested; please check before relying on it:**

- **Real microphone input on real phones**, especially Marathi and Hindi recognition quality, regional accents and Android Chrome behaviour.
- **Text-to-speech across different devices and browsers.** A successful check on one device does not establish compatibility elsewhere.
- **Live AI with a real provider key:** request formats follow the providers' documented APIs but have not been exercised against the real services.
- **The Docker image build.**
- **Deployment on Vercel itself** (routing, headers on static files, function limits and Node version). Only local adapter tests have been run.
- Hindi and Marathi UI strings and sample text were drafted by an AI assistant and **need review by a native speaker**.
- No testing with real patients, caregivers or clinicians. All demo data is fictional.

## Project layout

```
server.js            HTTP server, /api/extract, static files (no dependencies)
lib/validate.js      Schema + evidence-quote invention guard
lib/llm.js           Prompt and provider clients (Anthropic / Gemini)
lib/vercel-handler.js  Adapter that reuses server.js's handler on Vercel
api/                 Vercel function entry points (health, samples, extract)
vercel.json          Vercel config (static output dir, security headers)
lib/samples.js       Fictional demo scenarios with prewritten results (Demo mode)
public/              Mobile-first front end (HTML, CSS, vanilla JS)
public/emergency.js  Rule-based urgent-phrase trigger (shared by server and browser)
public/i18n.js       English / Hindi / Marathi UI strings
test/                node:test suite
docs/                Screenshots, demo script
```

## Not in scope

Accounts, hospital or EHR/ABDM integrations, reminders, prescription management, clinician tools, analytics.

## Note on Wispr Flow

Wispr Flow was used by the builder to dictate while building. It is **not** integrated into the app as an API; the app uses the browser's own speech recognition.
