# Running Allemni

All commands run from the repository root unless noted. Requires Node 22 (`.nvmrc`) and pnpm 9 (`corepack enable` picks up `packageManager` from `package.json`). macOS on Apple Silicon for the DMG.

## Install

```sh
corepack enable
pnpm install
```

## Run the desktop app in dev

```sh
pnpm --filter @allemni/desktop dev
```

Opens the Electron window with renderer hot reload. To start on a throwaway database:

```sh
ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

A fresh data dir opens on **Welcome** (your name, the explanation language), then the **AI step** (what AI does here, the same three connection choices as Settings, and **Not now**; skipping leaves AI off), then the **New plan** window: language, then your level (*I know my level*, *Test me* for the placement check, or *I'm new*), goal and materials. Close the window without creating a plan and Today offers "Create your first plan".

### Demo learner (dev only)

```sh
ALLEMNI_DATA_DIR="$(mktemp -d)" ALLEMNI_DEMO_SEED=1 pnpm --filter @allemni/desktop dev
```

`ALLEMNI_DEMO_SEED=1` fills an empty data dir with a mid-A1 Turkish learner (`apps/desktop/src/main/dev-seed.ts`): 18 topics mastered, 22 cards due today, a saved mistake, a talk and a weekly review. It only seeds a dir without a learner, and a packaged app ignores it.

## Run the built app (no dev server)

```sh
pnpm --filter @allemni/desktop build
pnpm --filter @allemni/desktop exec electron .
```

## Checks

```sh
pnpm lint            # eslint (literal UI text, logical properties, tokens) + CSS token check
pnpm typecheck       # tsc across every workspace
pnpm test            # vitest in every package + root script tests
pnpm check:locales   # en/ar message parity
pnpm e2e             # builds the app, then Playwright _electron: smoke, plans, placement, practice + talk, AI off, audio, phone, Arabic at 360 px, axe (WCAG 2.2 AA, en+ar), security
```

The e2e first run goes through the real flow: Welcome, then the New plan window (`apps/desktop/e2e/fixtures.ts`: `welcome`, `createPlan`, `completeOnboarding`, `onboardToPlacement`). `plans` covers closing the window without a plan, "I know my level" A1 (Today reviews the assumed A1 cards) and a second "Test me" plan that reaches the placement check. The axe spec audits Welcome, every New plan step, Today, Learning, Library, Talk, the roadmap, Progress and Settings pages in en and ar; it waits for dialog animations to finish before judging contrast.

### Screenshots (`pnpm shots`)

```sh
pnpm shots                          # build, then photograph every screen
pnpm shots --no-build               # reuse the last build
pnpm shots --only=today,roadmap     # some screens only
```

Launches the built app on fresh temp data (first-run screens) and on the demo learner (every other screen), in en and ar at 1280×800 and 390×844, plus the matching screens of `docs/design/prototype-a.html` (and of `docs/design/prototype-c.html` for the Gurus pages, the six Make a Guru steps and the plan page). PNGs land in `artifacts/shots/` (`<screen>.<locale>.<desktop|phone>.png`, references under `ref/`), and `artifacts/shots/index.html` is the contact sheet: the app beside the prototype, row per screen. A screen the app cannot reach is listed with its reason in `skipped.jsonl`, not failed. Every UI change is checked by opening these PNGs against the reference shots. `artifacts/` is not committed; the sheet from the Plan 5 final review is kept in `docs/design/shots-plan5/` (open its `index.html`).

`rtl-phone` checks the hardest combination in the built app: Arabic at 360 px, the sidebar drawer slides in from the right, no screen scrolls sideways, and Turkish text stays left-to-right.

The e2e specs never reach a model, a system voice, whisper or Tailscale:

- `placement`, `practice-talk` and the talk part of `audio` launch the app with `ALLEMNI_FAKE_AI=1`, which answers every AI call from `apps/desktop/e2e/fixtures/fake-ai.json`. `ai-off` runs with no AI configured.
- `audio` launches with `ALLEMNI_FAKE_AUDIO=1`: `say`/`afconvert` produce `apps/desktop/e2e/fixtures/merhaba.m4a` for every text (voice "Yelda"), and `whisper-cli` hears every recording as "Merhaba". The microphone is Chromium's fake device (`--use-fake-device-for-media-stream`).
- `phone` launches with `ALLEMNI_PHONE_LOCAL=1`: the phone server runs on `http://127.0.0.1:47821` without Tailscale, and a Playwright Chromium page plays the phone (iPhone 14 size). It needs that browser once: `pnpm --filter @allemni/desktop exec playwright install chromium`. Port 47821 must be free, so quit a dev instance that has phone access on.
- Every launch gets its own `ALLEMNI_USER_DATA_DIR` (lock, audio cache, `phone.json`), so a Allemni already open on the Mac no longer makes the e2e launches quit.
- The talk microphone test skips itself when `getUserMedia` never settles (no system audio service, e.g. a sandboxed shell).
- A packaged app ignores all four switches, so `audio` and `phone` skip when `ALLEMNI_PACKAGED_APP` is set. Only the local phone server sets its cookie without `Secure`; the Tailscale path always sets it.

<a id="ai-tutor"></a>

## AI for your Gurus

The AI parts (generated explanations and exercises, the Guru you talk to, judged answers, task checks, the weekly suggestion, the Recaps and About me notes) run in the Electron main process through the Claude Agent SDK. Every one of them has a non-AI fallback, so the app is fully usable with AI off.

### Set it up

Quick start: on the first run's AI step (or later in **Settings → AI for Gurus**) choose **Anthropic API key (recommended)**, paste a key from the Anthropic Console (it starts with `sk-ant-`), press **Save key**, then **Test connection**. The status should read "Connected".

Pick a connection:

- **Anthropic API key (recommended).** Paste an Anthropic API key. It is encrypted with the OS keychain (Electron `safeStorage`) into `<userData>/secrets/anthropic.key` and never crosses IPC to the renderer. If that file can no longer be decrypted (the app was renamed or re-signed, so the keychain no longer opens it), Settings says "Your saved key can’t be read anymore. Enter it again." (`issue: 'key_unreadable'`) instead of showing AI as off.
- **Use my Claude Code.** Allemni runs the learner's own installed Claude Code CLI (`claude`), on their own Claude plan and under Anthropic's terms, by passing it to the Agent SDK as `pathToClaudeCodeExecutable` (`apps/desktop/src/main/ai/claude-code.ts`). It looks on the login shell's `PATH` (`$SHELL -ilc`), then `~/.local/bin/claude`, `~/.claude/local/claude`, `/opt/homebrew/bin/claude` and `/usr/local/bin/claude`, at launch, when the mode is chosen and on **Check again**. Allemni never shows a login screen and never reads, copies or stores Claude credentials; `claude` handles its own sign-in. Not found (`issue: 'claude_code_missing'`) or not signed in (`auth_failed`), Settings lists the steps: install Claude Code, run `claude` in Terminal and sign in, then **Check again**. Learners who were on the old "Claude login" mode were moved to this one (migration `0017`).
- **Off** (the default). Reviews, practice and tasks still work, with code-checked answers. Talk shows a notice that links to Settings.

Press **Test connection** to check it. The status line reads "Connected" (`ready`), or explains `auth_failed`, `unavailable` or `budget_exceeded`.

### Costs

- Models (pinned in `packages/ai/src/models.ts`): the tutor and the validator use `claude-sonnet-5-5`; generation, grading, mistake extraction and summaries use `claude-haiku-5-5`.
- Every call's cost is the `total_cost_usd` the SDK reports; there is no price table to go stale. Calls are logged to the `ai_calls` table.
- The **daily budget** defaults to **$1.00** and is set in Settings (any amount from $0.10 to $50). With a key saved you can change it without pasting the key again. Once today's spend reaches it, AI calls return `budget_exceeded` and every feature falls back until the next local day.
- Background pre-generation starts 10 seconds after launch and stores tomorrow's explanations and exercises only after the validator passes.

### Fake AI (development and e2e)

```sh
ALLEMNI_FAKE_AI=1 ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

Answers every AI call from `apps/desktop/e2e/fixtures/fake-ai.json` (the first listed value that fits the call's schema and, when `when` gives it a text, whose prompt contains that text; anything unlisted is `unavailable`). It writes a German plan, a Go topic plan, and a Turkish draft too small for the critic's reference, so Turkish fails by design. `ALLEMNI_FAKE_AI_DELAY_MS=600` slows every answer, to watch a draft write. A packaged app ignores both.

### Live smoke test (opt-in, costs a few cents)

Calls the real API with your key: one JSON call and one streamed chat turn that uses a tool. Never part of `pnpm test`.

```sh
ANTHROPIC_API_KEY=sk-ant-... pnpm --filter @allemni/ai test:live
```

Without `ANTHROPIC_API_KEY` (or with `ALLEMNI_LIVE_AI` unset when running vitest directly) the suite is skipped. It checks the API-key path only; the Claude Code path is checked by hand: with `claude` installed and signed in, choose **Use my Claude Code** and expect "Connected".

## Gurus

A **Guru** is the teacher you learn with: a name, a face, a role, a personality, the languages it speaks and explains in, how it corrects you, its skills and its voice. Open **Gurus** in the sidebar.

- **Presets.** Allemni ships five, under **From Allemni**: **Ahmet** (Turkish teacher), **Lale** (language teacher), **Deniz** (backend mentor), **Kerem** (AI engineering tutor) and **Selin** (maths coach). They live in the app (`packages/core/seed/gurus.json`) and update with the app: on every launch a newer preset version replaces its character and skills. Nothing is fetched. A preset is never deleted, and an update never changes the voice you picked for it or which plans it teaches. Which Guru can teach which plan is under "Plans written by AI" below.
- **Make a Guru.** **Make a Guru** on the Gurus page opens six steps: **Who** (name, face, color, or start from a preset), **Calling** (role, personality up to 600 characters, the language it teaches, whether it explains in English or Arabic, how it corrects), **Craft** (one way of teaching plus up to five helpers from the built-in skills), **Sources**, **Voice** and **Meet** (one greeting from the Guru; a fixed greeting when AI is off). Sources are read-only for now: a preset lists its books, YouTube libraries and MCP servers, and every Guru uses your Library. Connecting sources and custom `SKILL.md` skills come in later plans. You can keep up to 50 Gurus of your own.
- **Copy on edit.** A preset's character cannot be edited. **Make my own copy** on its profile makes a Guru of your own ("Copy of Ahmet") and opens it on Calling. **Move my plans with Ahmet to the copy** is on by default; off, your plans stay with the preset. Copies never change with app updates. Your own Gurus have **Edit** and **Delete** under **More**.
- **Voice per Guru.** On a Guru's **Voice** tab, **Change** picks **Use my voice from Settings** (the default for every preset), the Mac voice, or a Google or ElevenLabs voice (listed once that key is saved in Settings → Voice). A Guru's voice is used only when it can be: the provider's key is saved, and a Google voice is for the clip's language (`tr-…` for Turkish). Otherwise the clip plays in your Settings voice, and the tab says why. Switching the plan's Guru, or its voice, changes the very next clip.
- **Every plan has a Guru.** Plans made before Gurus have Ahmet. The plan page's **Guru** panel shows it; **Change** picks another Guru who speaks the plan's language. Changing a plan's Guru, copying a preset or deleting a Guru never touches progress, cards or notes. Deleting a Guru sends its plans back to Ahmet; the confirmation says how many.
- **The Guru teaches.** Talk and the session's talk step speak as the plan's Guru: its name, role, personality, languages and corrections lead the prompt, after which the teaching method, the tools and the language rule follow as before. Explanations and exercises stay shared, in a neutral voice.
- **The Notebook.** What your Gurus know about you is in three notebooks, in Library and on each Guru's **What I know about you** tab: **Diary** (what happened, as it happened), **Recaps** (written after each session and talk) and **About me** (notes you can edit; your Gurus read them first). These were memory L1, L2 and L3.
- **On the phone** the Gurus page, a Guru's profile and the plan's Guru are read-only: no Make a Guru, Copy, Delete, Change or voice picker, and "Change this in Allemni on your Mac." Every Guru write is desktop-only and the phone server answers it with 404.
- **Where it is stored:** the `gurus` table (presets and yours; `origin` is `preset`, `user` or `copy`) and `guru_skills`, in the same PGlite database; each plan's Guru is `goals.guru_id` (empty means Ahmet).

## Plans written by AI

**New plan** (sidebar) has five steps: **Type**, **What**, **About you**, **Goal** and **Draft**. On Draft your plan's Guru writes it, in the background, with your AI connection.

- **Two plan types, each with a ladder.**
  - **Learn a language:** Turkish, English, Arabic, German, Spanish or French, on the CEFR levels A1 to C2. You pick where you are and where you want to get (A1 → B1).
  - **Master a topic:** anything else ("Backend engineering with Go"), in four stages: **Basics**, **Core**, **Applied**, **Mastery**. You pick how deep.
  - The plan page shows the ladder: "You are here" on the current level or stage, and "Written when you get close" on the ones not written yet. The sidebar tile shows the plan's code (`DE`, `GO`).
- **What the four steps do.**
  1. **Reading sources:** one `research` call names the frameworks, syllabi, official docs and textbooks to build from (for German, the CEFR Companion Volume and Goethe-Institut specifications), and proposes the plan's name, code and the Guru's first line.
  2. **Building the graph:** one `plan` call per level writes its topics, prerequisites and can-do goals. The app makes every id, checks every prerequisite and that nothing depends on a later topic (`validateGraph`).
  3. **Critic check:** a `validate` call reviews each level (keep, fix or drop each topic). For Turkish, the code also checks that every grammar and pronunciation topic of the built-in course's level is covered; one automatic repair is tried, then the step fails and names the missing topics.
  4. **Matching clips and sentences:** language plans only, as for a new plan; topic plans skip it.
- **Checked, cited, unverified: what they mean, and what they don't.**
  - **Checked on the web:** the source's page was opened (fetched without error) while your plan was written. The app records the fetched URLs itself; the model cannot claim it.
  - **Cited:** the AI named the source without opening it, from memory or from search results. It may not exist as named.
  - **Unverified:** a topic with no source at all. The count is on the Critic row and in the review note. There is no per-topic badge on the roadmap yet.
  - **Nobody checks that a source says what a topic says.** "Checked" proves only that the page exists and loaded. Generated topics are never marked as reviewed by a person (`verified` stays false), and the plan page says the plan was written with AI and how many topics cite no source.
- **The web switch and what leaves your Mac.** **Look up sources on the web** is on by default. On, the `research` call may use the Agent SDK's `WebSearch` and `WebFetch` tools (at most 6 uses); every other AI task, and every other tool, stays off. Your topic text, your reason for learning and your interests go to the AI provider in every plan call, and with the switch on into its web searches; `WebFetch` opens pages from the Agent SDK's process on this Mac. Off, sources are at best "cited". Source links open in your browser, never inside the app.
- **The estimate and the daily budget.** Before anything runs, Draft shows what writing should cost and take ("About $0.62–$0.93 and 7–19 minutes" for German A1–A2 with web lookup; a topic plan is less) and what is left of today's budget. The estimate is a range from fixed token sizes and list prices (`packages/ai/src/plan/estimate.ts`, `models.ts`), checked against two live runs (a 26-topic critic call cost $0.12; a Spanish draft $0.31 before its critic) and counting about 20k tokens of Agent SDK overhead per call; it is not a quote; it makes no AI call. **Draft my plan** is disabled when the high end is more than what is left today; raise the budget in **Settings → AI for Gurus** (the default $1.00 just covers one two-level language draft with web lookup; a "Write it again" the same day needs more). The per-call budget check still stops a run that crosses the budget mid-way: that step fails with "Today’s AI budget ran out." What the draft really cost is shown on the review.
- **Stop, continue, write it again, and resume after quit.** **Stop writing** aborts the call in flight. **Continue** picks up at the step that stopped or failed; steps already done are not paid for again. **Write it again** keeps the sources and writes a fresh graph. You can close the window while it writes: Today shows a card with the four steps and **Open**. Quit while a draft is writing and it continues from its unfinished step on the next launch. Drafts never made into a plan are deleted after 7 days (stopped ones after a day), with their graphs.
- **Two levels now, the rest later.** A draft writes the first two levels (or stages). The next one is written when you get close (70% of the last written one mastered, AI ready, and it fits today's budget), or when you press **Write {level} now** on the plan page. Nothing is written past your target, so a plan to C2 is never paid for all at once.
- **The built-in Turkish course.**
  - With AI off, Turkish is offered as the **Built-in course**: the bundled graph, made with no AI call. With AI on, **Use the built-in course instead** is a link on Draft. Every other language and every topic says "Writing this plan needs AI" with a link to Settings.
  - It is the critic's reference for an AI-written Turkish plan, which reuses its topic ids, so progress on the built-in course carries over.
  - Plans made before this change stay on the built-in course, untouched, with its native-review note. AI is set up on the AI step after Welcome; with "Not now" there, a first plan is the built-in course.
- **Topic plans** have no audio, clips or placement test. They start from Basics; "I know this" quick checks work. Sessions are composed the same way for every topic plan, whichever method the Guru has: new topics, reviews and practice from the topic's facts, and a talk about the topic in your explanation language. The Guru's method changes only how the plan is written.
- **Which Gurus can teach which plans.** Language plans need a Guru who speaks the language: **Ahmet** (Turkish) or **Lale**, the language teacher, who speaks all six (the default for every language but Turkish). Topic plans need a Guru with a topic method who explains in the plan's language: **Deniz**, **Kerem** (English) or **Selin** (English or Arabic), or one of yours. The New plan window and the plan's **Change** list only the Gurus who can.
- **On the phone** a plan's ladder is read-only. Every draft method (`estimatePlan`, `draftPlan`, `makePlanFromDraft`, `writeNextRung`, …) is desktop-only, and the phone server answers it with 404.

## Today and your days

**Today** lists every plan you have, not only the one in progress.

- **What it shows.**
  - **This week's rhythm:** a table of your plans by weekday, today's column outlined. A row opens its plan; **Change days** opens the first.
  - **Today:** one card per plan that is on today, in your order. Each card shows its Guru, its minutes, the next topic and the session's steps as chips (reviews due, a new topic, practice, talk, a task), which are exactly what **Start** runs. The first plan still to do is raised and has the one **Start session**; the others have **Start**. A plan whose session you finished today says **Done today** and keeps **Start** for extra practice.
  - **Not today:** the plans that are not on today, with their days, the cards waiting and when they are next ("Tomorrow", "Mon"). Any of them can be started today.
- **Which plan is in progress.** **Start** on a card, opening a plan (sidebar, a rhythm row, **Change days**), the first plan you make, and a new plan whose placement test runs now ("Test me") make a plan the one in progress. Making any other plan, or one from an AI draft, does not: the plan you were on stays in progress, and its Guru stays in Talk, until you open the new one. Talk, the plan page, placement and Library follow the plan in progress; Today does not depend on it.
- **Days per plan.** Pick a plan's days on its plan page (**Days**, beside the Guru) or in **New plan** on the Goal step (it preselects Mon–Fri). A plan always keeps at least one day. Plans made before this change are on every day, so nothing moved off Today after updating. The weekday is yours, in the time zone of **Settings → General**, not the Mac's.
- **Off days.** A plan on an off day adds nothing to Today's header, minutes or the sidebar's Today badge. Its cards keep their review dates (FSRS is not touched), nothing is called overdue, and on its next day the reviews step takes them in due order, capped by the plan's minutes, as always.
- **The >90 min note.** When today's plans still to do add up to more than 90 minutes, Today says so gently and offers **Change days**. Nothing is blocked.
- **Week start.** **Settings → General → Week starts on** orders the rhythm, the day chips and the sidebar's day letters: Monday, Saturday or Sunday. **Follow the language** (the default) is Saturday in Arabic and Monday otherwise. It never changes which days a plan is on.
- **Order.** Plans are listed in your order in the sidebar, the rhythm and Today: oldest first after updating, a new plan last. **Move up** and **Move down** are in a plan's **⋯** menu.
- **On the phone** Today shows the same rhythm and cards, and **Start** runs that plan's session on the phone. Days and order are changed on the Mac: the phone's day chips are not buttons, there is no Move up or down, and `movePlan` answers 404.
- Two plans of one language share their topics, so a card due on a shared topic counts on both cards until you review it once.

## Hear and speak Turkish

Pronunciation uses a macOS voice or ElevenLabs; speech input uses whisper.cpp on this Mac or ElevenLabs Scribe. Both are optional and typing always works. Without a voice the play buttons are hidden. Without speech input every microphone place shows **Set up speech input**, which opens **Settings → Voice**, where each missing piece and its fix is listed.

1. **Voice.** Open System Settings → Accessibility → Spoken Content → System voice → Manage Voices, download a Turkish voice (Yelda), then quit and reopen Allemni. Settings → Voice then names the voice and plays a sample.
2. **whisper.cpp.** In Terminal:

   ```sh
   brew install whisper-cpp
   ```

   Allemni looks for `whisper-cli` in `/opt/homebrew/bin` and `/usr/local/bin`. Press **Check again** in Settings → Voice.
3. **Speech model.** Press **Download speech model** in Settings → Voice. It fetches `ggml-small-q5_1.bin` (about 190 MB) from Hugging Face into `<userData>/models/`, checks it against a pinned sha256 and only then keeps it.
4. The first time you press a microphone button, macOS asks to let Allemni use the microphone. Allow it. If you said no, turn it on in System Settings → Privacy & Security → Microphone.

Clips are cached in `<userData>/audio/` (one `.m4a` per voice and text; for ElevenLabs the voice includes its id and model, so changing voices never plays an old clip). Recordings go to a temp file for whisper and are deleted right after.

Only the Turkish words are spoken. Every text passes through `speakableText` (`packages/core/src/text/speakable.ts`) in main before any voice: arrows, slashes, ellipses, brackets, Arabic glosses and bare suffixes like `-lar` are dropped, so `ev → evler` is spoken as "ev. evler" and `kitap (كتاب)` says "kitap". A text with nothing left to say gets no play button.

## Voice and speech

**Settings → Voice** picks the voice (**Mac voice**, **ElevenLabs** or **Google**) and the speech input (**On this Mac (whisper)** or **ElevenLabs Scribe**). These settings are desktop-only; the phone uses whatever the Mac chose, because it speaks and transcribes through the Mac.

### A better free voice: Yelda (Enhanced)

The basic Yelda sounds robotic. System Settings → Accessibility → Spoken Content → System voice → Manage Voices → Turkish → download **Yelda (Enhanced)** (or Premium), then quit and reopen Allemni. Allemni prefers Yelda Premium, then Enhanced, then the basic one. Settings → Voice shows this hint until an enhanced voice is installed.

### ElevenLabs (natural voice)

1. Create an account at elevenlabs.io, then **Settings → API Keys → Create** (the **Get an API key** link in Settings → Voice opens that page).
2. In Allemni: **Settings → Voice → ElevenLabs**, paste the key, **Save key**. Allemni checks it against `GET /v1/user/subscription` first; a refused key says "Key not accepted" and is not saved.
3. Pick a voice from the list (Turkish voices from the ElevenLabs library, then your own) and press **Preview** to hear it. Saving the key switches the voice to ElevenLabs with the first voice in the list.

The key is encrypted with macOS `safeStorage` into `<userData>/secrets/elevenlabs.key`. It stays in main: the screens only learn whether a key is saved, and it never appears in logs or errors. Allemni talks to `https://api.elevenlabs.io` only and refuses redirects. **Remove key** deletes it and goes back to the Mac voice and whisper; clips already made stay cached.

**Cost.** ElevenLabs counts characters. Each sentence is made once per voice and kept in `<userData>/audio/` forever, so replaying it, or replaying it on the phone, costs nothing. Prefetch only makes the next session's items. Settings → Voice shows this month's use, for example "12,400 of 30,000 characters this month". Scribe also uses your ElevenLabs quota.

**Fallback.** When ElevenLabs cannot make a clip (quota used up, offline, the key revoked), that clip plays in the Mac voice and a notice says why, once per app session: "Using the Mac voice: ElevenLabs quota reached". The next play asks ElevenLabs again. A revoked key shows "Key not accepted. Remove it and save a new one." in Settings.

### Google Cloud voices

1. In [Google Cloud Console](https://console.cloud.google.com/) create or pick a project, turn on billing, and enable the **Cloud Text-to-Speech API**. Then **APIs & Services → Credentials → Create credentials → API key** (the **Get an API key** link in Settings → Voice opens that page). Restricting the key to the Text-to-Speech API is recommended.
2. In Allemni: **Settings → Voice → Google**, paste the key, **Save key**. Allemni checks it by listing the Turkish voices (`GET /v1/voices?languageCode=tr-TR`); a refused key says "Key not accepted" and is not saved, and a project without the API turned on says so.
3. Pick a voice (Chirp3-HD, Neural2, Wavenet and Standard, as Google offers them for Turkish) and press **Preview** to hear it. Saving the key switches the voice to Google with the first voice in the list.

The key is encrypted with macOS `safeStorage` into `<userData>/secrets/google.key`. It stays in main and is sent only as the `X-Goog-Api-Key` header to `https://texttospeech.googleapis.com`, never in a URL; redirects are refused, and the key never appears in logs or errors. **Remove key** deletes it and goes back to the Mac voice (ElevenLabs and speech input are left alone); clips already made stay cached.

**Cost.** Google bills per character. Each sentence is made once per voice and speed and kept in `<userData>/audio/`, so replaying it, or playing it on the phone, costs nothing. An API key cannot read billing, so there is no usage meter: Settings → Voice links to the quotas page in Cloud Console instead.

**Speed.** The speech speed (Normal or Slower) is sent to Google as `speakingRate`, so the clip already has the speed in it and plays at 1×. Changing the speed makes new clips the next time each sentence plays.

**Fallback.** When Google cannot make a clip (quota used up, billing off, offline, the key revoked), that clip plays in the Mac voice and a notice says why, once per app session: "Using the Mac voice: Google quota or billing limit reached". The next play asks Google again. A revoked key shows "Key not accepted. Remove it and save a new one." in Settings. Speech input stays whisper or ElevenLabs Scribe.

### whisper or Scribe (speech input)

| | On this Mac (whisper) | ElevenLabs Scribe |
| --- | --- | --- |
| Setup | `brew install whisper-cpp` and the 190 MB model (steps above) | an ElevenLabs key |
| Your voice goes to | nowhere, it stays on this Mac | ElevenLabs, as a WAV recording of what you said |
| Cost | free | your ElevenLabs quota |
| Offline | works | does not work |

Either one is enough. Until whisper is set up, a saved key lets Scribe stand in. When the chosen one fails, the other one (if ready) gets the same recording, so a recording is never lost silently; if neither works, the error says what to do and your words stay in the box. The text always lands in the message box for you to check before sending. On the Talk page, **Send as soon as I stop speaking** sends it straight away instead.

### Hands-free speaking

With speech input ready, the mic opens by itself; no button is needed.

- **Conversation** (the Talk page and the session's talk step): the bar under the conversation says what the mic is doing (Listening, Hearing you, Got it, Tutor speaking) beside a pulsing dot. When you stop talking, your turn is sent as heard and the reply plays aloud. The mic opens again 300 ms after the reply ends. It stays closed while any clip plays, so the tutor's voice never counts as yours.
- **Practice spots** (Say it after a review card, a Tatoeba sentence, a clip): once the audio ends the mic opens for one attempt and grades it. For a YouTube clip, "Your turn" shows when the clip's end time passes. **Again** opens it once more.
- **Keys:** Space pauses and resumes (and skips a reply that is playing), Esc stops. **Type instead** and **Push-to-talk** go back to the Plan 9 composer.
- **Settings → Voice:** **Hands-free speaking** (on by default), **Play tutor replies aloud** (on), and **Pause between turns**: Short 0.8 s, Normal 1.0 s or Long 1.5 s of quiet before a turn ends. Choose Long if you stop to think mid-sentence. These settings are stored with your profile, so the phone uses them too.
- **Privacy and cost:** only a detected utterance (300 ms to 30 s, plus 200 ms before it) is recorded and sent to whisper or Scribe; silence never is. The mic closes when you leave the screen, pause or stop, when the window is hidden, and after 30 s in the background. Two failed transcriptions in a row (quota, offline) pause hands-free with the error and **Retry**.
- Speech is detected by loudness: it must stay 12 dB over the room's level for 200 ms, and a steady fan or café hum raises that level instead of counting as speech. In a very noisy room, use push-to-talk.

### Fake audio (development)

```sh
ALLEMNI_FAKE_AUDIO=1 ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

Every text plays the fixture clip and every recording becomes "Merhaba". ElevenLabs is faked too, with no network: any key is accepted except one starting with `bad` ("Key not accepted"), the voices are Ayşe and Mehmet, usage is 12,400 of 30,000, Scribe hears "Merhaba", and a key starting with `quota` makes every clip hit the quota (the Mac-voice notice). Google is faked the same way: any key is accepted except one starting with `bad` (or a key sent in the URL), a key starting with `quota` makes every clip hit the quota, the voices are Wavenet A (female) and Wavenet B (male), and each clip carries `google:<voice>:<rate>:<text>`. A packaged app ignores it.

The e2e `launchApp({ fakeAudio: true, speakingMic: true })` also replaces Chromium's beeping fake microphone with a generated WAV (`speechBurstsWav` in `e2e/fixtures.ts`): 600 ms of silence, one second of voice-like sound, then 2.4 s of silence, looped, so each hands-free listen hears one turn. Electron's sandboxed audio service on macOS cannot read that file, so those launches add `--no-sandbox`.

### Live audio tests (opt-in)

Run the real programs on this Mac. Never part of `pnpm test`.

```sh
# say + afconvert: needs the Yelda voice
ALLEMNI_LIVE_AUDIO=1 pnpm --filter @allemni/desktop exec vitest run src/main/audio/tts.live.test.ts
# whisper-cli: needs brew install whisper-cpp and the downloaded model
ALLEMNI_LIVE_STT=1 ALLEMNI_STT_MODEL_DIR="$HOME/Library/Application Support/Allemni/models" \
  pnpm --filter @allemni/desktop exec vitest run src/main/audio/stt.live.test.ts
```

## Library and real-speech clips

**Library** holds your own materials for the active language plan: files (`.txt`, `.md`, `.srt`, `.vtt`, `.pdf`), web pages and YouTube channels, playlists or videos. One search box finds passages across all of them, and lessons use them for "Heard in real videos" and "More examples". Adding, removing and installing happen on the Mac; the phone can search and play.

### YouTube (yt-dlp, personal use only)

1. Nothing to install: a new plan downloads Allemni's own `yt-dlp` (see "Your plan sets itself up" below). If you prefer Homebrew's, in Terminal:

   ```sh
   brew install yt-dlp
   ```

   Allemni looks for `yt-dlp` in `/opt/homebrew/bin` and `/usr/local/bin` first, then for its own copy. With neither, the YouTube window shows the same command.
2. In Library, press **YouTube** and paste a `youtube.com` or `youtu.be` link. **Also use auto-generated captions** adds more clips, with more caption mistakes.
3. Or let Allemni pick: a lesson with no YouTube source shows **Add suggested channels**, which adds Turkish channels made for learners up to the plan's level (`packages/core/seed/youtube-channels.tr.json`). Library → YouTube offers the same list. The New plan window's **Materials** step does it for you: **Native audio from Tatoeba** installs Tatoeba and **Clips from YouTube** adds the suggested channels when the plan is created. Since Plan 10 the plan's setup does this by itself, YouTube tool included. The list (checked 2026-11-13, each with Turkish subtitles made by hand on its latest videos): Turkish Story Bites, Turkish for Foreigners and Türkçe Talks (A1), Turkish Podcast with a Cat and Türkçe Lingua (A2), My Turkish Channel (B1). Members-only videos are skipped.

The rule: yt-dlp runs only on your Mac, for your own study. It fetches Turkish captions only (`--skip-download`, at most 200 videos per link). Allemni never downloads, stores or re-hosts video or audio. A clip plays from YouTube itself in a `youtube-nocookie.com` frame, starting at the line and stopping after it, and nothing is requested from YouTube until you press **Play clip**. Videos without Turkish captions and private or removed videos are skipped, and the source says so ("12 of 15 videos had Turkish captions"). Without an internet connection a clip says "Clips need an internet connection".

### Your plan sets itself up

Creating a plan sets up its real-speech material in the background, with nothing to add by hand. Today shows a **Setting up your plan** card with one row per step, its progress and any failure, and **Try again** when a step failed. You can study meanwhile. The card goes away when every step is done, and quitting mid-setup resumes on the next launch.

1. **YouTube tool.** Allemni uses Homebrew's `yt-dlp` if you have one. Otherwise it downloads its own copy once, into `<userData>/bin/yt-dlp`: release `2026.10.26`, asset `yt-dlp_macos` (37,466,304 bytes), from `github.com`, which redirects to `release-assets.githubusercontent.com` (checked 2026-11-14 against the release's `SHA2-256SUMS`). The file is kept only when its size and sha256 match the pin. It is made executable and its quarantine flag is removed. An interrupted or mismatched download leaves nothing behind and the card says "Couldn't get the YouTube tool".
2. **Suggested channels.** The learner channels for the plan's language and level (Turkish only for now) are added to the Library and their captions indexed. A second plan for the same language reuses them; nothing is added twice.
3. **Example sentences.** Tatoeba is installed once and shared by every Turkish plan.
4. **Clips for your lessons.** Every roadmap topic up to the plan's target level is matched to its best clips and native example sentences, by plain text search over captions and sentences (no AI, no embeddings). A clip must contain one of the topic's phrases as a whole word or word start, so `ev` matches "evde" but never "devlet". Manual captions, 2–8 s lines, one clip per video per topic and channels at or below your level come first. Matching runs again when a source finishes indexing or is removed, and when the plan is edited.

The results show up in each lesson ("Heard in real videos"), on each roadmap topic (**See it in real videos**), on the **Watch** page (a level and topic feed with Turkish captions you can tap to look up) and as **Phrase of the day** on Today, once you have met a topic. A step that fails never blocks the others: without the YouTube tool, sentences and matching still finish. A plan with no clips says why on the Watch page (clips off, no suggested channels for the language, or nothing matched yet).

The New plan window also asks for the plan's name, your native language, the explanation language, why you are learning, up to 5 interests, your level, a target level, minutes per day and an optional target date. The tutor uses them, and **Edit plan** changes them later.

### Free sources

**Library → Free sources** lists open data you can install. Nothing downloads until you press **Install**: the size shows first, progress shows while it runs, and **Cancel** or a lost connection leaves nothing half-imported (**Try again** starts clean). Downloads go to a temp folder that is emptied after the import.

| Source | Gives | Download | Licence |
| --- | --- | --- | --- |
| Tatoeba (`downloads.tatoeba.org`) | Example sentences with English and Arabic translations. Recordings come from `audio.tatoeba.org` the first time one is played, then from the cache | about 39 MB | CC BY 2.0 FR. Every sentence links to its page on tatoeba.org |
| FrequencyWords (`raw.githubusercontent.com`) | The 50,000 most frequent words, for "Top N word" in word lookup | 0.7 MB | CC BY-SA 4.0 (the repo's `LICENSE`) |
| Wiktionary via Kaikki (`kaikki.org`) | Dictionary entries for word lookup | 463 MB | CC BY-SA 4.0 |
| Mozilla Common Voice | Sentences recorded by native speakers | manual, see below | CC0 |

Allemni never downloads or copies Common Voice: its dataset terms forbid re-hosting, so it is read in place from your disk.

1. Open https://commonvoice.mozilla.org/datasets, pick **Turkish**, accept the terms and download the archive.
2. Extract it. It holds a folder like `cv-corpus-<version>/tr` with `validated.tsv` and a `clips/` folder.
3. In Library → Free sources, press **Choose folder** and pick that `tr` folder. Allemni indexes `validated.tsv` and plays the clips from that folder, so keep it where it is.

### Smart search

Search works at once as keyword search (Postgres full text, Turkish-aware: `ev` finds "Evde" and "evler", `İstanbul` and `ISTANBUL` match, `ı` and `i` stay distinct). **Turn on smart search** downloads `Xenova/multilingual-e5-small` (about 135 MB: the 118 MB quantized model plus its tokenizer) from Hugging Face into `<userData>/models/multilingual-e5-small/`, checks each file against a pinned sha256 and only then keeps it. Your own files, pages and captions are then embedded on this Mac in a background process, and search merges keyword and meaning matches. Every result list says which mode it used ("Smart search" or "Keyword search"). Tatoeba and Common Voice stay keyword-only.

Library text reaches the tutor only as quoted data, fenced and capped, never as instructions.

A web page you add is refused when its host resolves to this Mac or a private network (loopback, `10/8`, `172.16/12`, `192.168/16`, link-local, Tailscale's `100.64/10`, multicast, and IPv6 forms that wrap one of these), and every redirect is checked again. Free-source downloads only go to the hosts listed above.

### Fake library (development and e2e)

```sh
ALLEMNI_FAKE_SOURCES=1 ALLEMNI_FAKE_EMBED=1 ALLEMNI_FAKE_DIALOG="$PWD/apps/desktop/e2e/fixtures/library/notes.md" \
  ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

`ALLEMNI_FAKE_SOURCES=1` answers free-source downloads from `apps/desktop/e2e/fixtures/library/` and runs its `fake-yt-dlp.mjs` in place of yt-dlp (a link with `@lesson`, or a `/channel/` link such as the suggested channels, gives clips for the first lesson). `ALLEMNI_FAKE_EMBED=1` uses deterministic vectors and no model. `ALLEMNI_FAKE_DIALOG=<path>` makes the Files tile add that file without the open dialog. `ALLEMNI_FAKE_YTDLP_RELEASE=<folder>` makes plan setup download its yt-dlp from `<folder>/yt-dlp_macos` instead of GitHub, checked against the hash of `apps/desktop/e2e/fixtures/yt-dlp-release.sh` (a script that runs the program in `ALLEMNI_FAKE_YT_DLP`, the fake yt-dlp in e2e); with it, no other yt-dlp is found, so the download always runs. A packaged app ignores all of them.

## Use it on your phone

The phone runs the same app as an installable web app, served by Allemni on your Mac over your private Tailscale network. Nothing is published to the internet: the server listens on `127.0.0.1` only and `tailscale serve` shares it with your own devices (never Funnel). The Mac must be awake with Allemni open.

1. Install Tailscale on the Mac (https://tailscale.com/download) and on the phone, and sign in to the same account on both.
2. In the Tailscale admin console, open **DNS**, make sure MagicDNS is on, and turn on **HTTPS Certificates**.
3. In Allemni on the Mac, open **Settings → Phone** and turn on **Use Allemni on your phone**. It shows an address like `https://<mac>.<tailnet>.ts.net`. If it shows a Tailscale problem instead, fix that and press **Check again**.
4. Press **Pair a phone**. Scan the QR code with the phone's camera (or open the address and type the 6-digit code). The code works once and expires after 5 minutes.
5. On the phone, add the page to the home screen (Safari: Share → Add to Home Screen; Chrome: menu → Install app).

Paired phones are listed in Settings → Phone; **Remove** signs one out. Turning phone access off stops the server and the `tailscale serve` share. Phone access is off by default and stays as you left it across restarts.

For development without Tailscale:

```sh
ALLEMNI_PHONE_LOCAL=1 ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

serves the phone app on `http://127.0.0.1:47821` (open it in a desktop browser with a phone-sized window). A packaged app ignores it.

## Build the DMG

```sh
pnpm --filter @allemni/desktop dist
```

Output in `apps/desktop/dist/` (the same names for every version): `Allemni-arm64.dmg`, `Allemni-arm64.zip` (what the app updates itself from), `allemni-update.json` and `allemni-update.json.sig` (the signed manifest), and `mac-arm64/Allemni.app`. The version is `apps/desktop/package.json`'s, and the GitHub release tag is `v` plus it:

```sh
cd apps/desktop/dist
gh release create v1.1.0 Allemni-arm64.dmg Allemni-arm64.zip allemni-update.json allemni-update.json.sig
```

- **Update key.** `dist` ends with `scripts/sign-update.mjs`, which signs the manifest with the Ed25519 key in `~/.config/allemni/update-signing-key.pem` (or `ALLEMNI_UPDATE_KEY`). Keep that file off GitHub and back it up somewhere safe (a password manager): installed apps only accept updates signed by it (`UPDATE_PUBLIC_KEY` in `src/main/update/manifest.ts`). If it is lost, make a new pair, put the new public key in the app, and everyone installs that release by hand once.

- **Signing.** Ad-hoc (`mac.identity: "-"`), under the hardened runtime with `build/entitlements.mac.plist` (JIT, library validation off, microphone). There is no Apple Developer ID yet, so it is not notarized: after dragging to Applications, open it with right-click → Open the first time (or System Settings → Privacy & Security → Open Anyway). Check the signature with `codesign -dv --verbose=2 apps/desktop/dist/mac-arm64/Allemni.app`.
- **Fuses.** `electronFuses` turns off `RunAsNode`, `NODE_OPTIONS` and `--inspect`, loads the app only from `app.asar` and checks its integrity. They are flipped in the packaged binary only; e2e and `pnpm dev` run the `electron` package's own binary, untouched.

### Update check

A packaged app asks GitHub for `https://api.github.com/repos/mahmoudilyan/allemni/releases/latest` on launch and every 24 hours (no sign-in, 10 s timeout; offline, errors and rate limits are silent, and a rate limit waits for GitHub's reset time). When the tag is a newer version than the app's, the sidebar foot shows "Allemni 1.2.0 is ready" with **Update** and **What's new** (the release page). Both open in the browser through main, which only opens `https://github.com/mahmoudilyan/allemni/releases/…`. Hiding it lasts until a later version (`<userData>/update.json`). The phone never shows it. Dev and e2e builds never ask GitHub; `ALLEMNI_FAKE_UPDATE=9.9.9` fakes a release:

```sh
ALLEMNI_FAKE_UPDATE=9.9.9 ALLEMNI_DATA_DIR="$(mktemp -d)" pnpm --filter @allemni/desktop dev
```

**Self-update** (`src/main/update/installer.ts`). Ad-hoc signed apps cannot use Squirrel.Mac, so the app does it itself. **Update** downloads the release's `allemni-update.json` and `.sig`, checks the Ed25519 signature and that it names this version, downloads `Allemni-arm64.zip` into `<userData>/updates/` (size and SHA-256 must match, only from github.com and GitHub's download hosts), unpacks it with `ditto`, and checks the app's bundle id, version and `codesign --verify --deep --strict`. **Restart to update** writes `swap.sh`, which waits for the app to quit, copies the new app beside the old, swaps them with two renames (putting the old one back if a step fails) and opens it. Files the app downloads carry no quarantine flag, so Gatekeeper does not ask again. The app falls back to **Download** (the DMG in the browser) when the release has no signed update, when it runs from the DMG, a translocated copy or a folder the user cannot write, and when any step fails.

The DMG ships the phone web app in `Allemni.app/Contents/Resources/phone/` and the microphone usage string (`NSMicrophoneUsageDescription`) in `Info.plist`.

Smoke-test the packaged app (proves migrations load from `resourcesPath` and PGlite loads outside the asar):

```sh
ALLEMNI_PACKAGED_APP="$PWD/apps/desktop/dist/mac-arm64/Allemni.app/Contents/MacOS/Allemni" \
  pnpm --filter @allemni/desktop exec playwright test e2e/smoke.spec.ts
```

Check the Agent SDK in the packaged app (proves its native `claude` binary runs from `app.asar.unpacked`). This needs a person at the keyboard:

1. Open `apps/desktop/dist/mac-arm64/Allemni.app`, get through Welcome and create a plan.
2. Go to **Settings → AI for Gurus**, choose **Anthropic API key (recommended)**, save a key and press **Test connection** (the API key path uses the bundled binary; **Use my Claude Code** runs the learner's own `claude` instead).
3. Expected: the status reads "Connected" (`ready`), or a clear `auth_failed` message for a bad key. A spawn error (`ENOENT`, `EACCES`, "not found") means the binary was not unpacked.

Check the search worker in the packaged app (proves `embed-worker.js` starts from the asar and `onnxruntime-node` loads from `app.asar.unpacked`). This needs network and a person:

1. Confirm the files are there: `Allemni.app/Contents/Resources/app.asar` holds `out/main/embed-worker.js`, and `app.asar.unpacked/node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/` holds `onnxruntime_binding.node` and `libonnxruntime.*.dylib`.
2. Open the app, go to **Library**, press **Turn on smart search** and wait for the download (about 135 MB).
3. Add a small `.md` file and search a word from it. Expected: the result list says "Smart search". "Keyword search" after the download, or a crash of "Allemni Search" in Activity Monitor, means the worker or onnxruntime did not load.

Check YouTube clips in the packaged app (the `Referer` fix for YouTube "Error 153"): with `yt-dlp` installed, add a Turkish channel, open a lesson with "Heard in real videos" and press **Play clip**. Expected: the video plays from the cue. "Error 153" in the frame means the fix did not apply; note the result in the plan index.

## Where data is stored

- The PGlite database lives in the Electron main process at `<userData>/pglite`.
  - On macOS that is `~/Library/Application Support/Allemni/pglite` (`userData` follows `productName`).
- The env var `ALLEMNI_DATA_DIR=/some/dir` overrides this path. e2e tests use it with a temp dir.
- To reset the app to first run, quit it and delete that `pglite` folder.
- Gurus are the `gurus` and `guru_skills` tables; a plan's Guru is `goals.guru_id` (empty means Ahmet). The five presets are re-read from the app bundle on every launch.
- Today and your days: a plan's days are `goals.days` (a 7-bit number, Monday = bit 0, 127 = every day), your order is `goals.position` (0, 1, 2, … without gaps), and the week start is `users.week_start` (`mon`, `sat`, `sun`, or empty to follow the language).
- Plans written by AI: a plan being written is a row in `plan_drafts` (its steps, sources, cost, and the graph it is writing) until it is made into a plan or deleted. Each AI-written plan has its own row in `graphs`, with `origin` `generated`, `status` `draft`, and `meta` holding the levels written so far and the sources. The built-in Turkish graph has `origin` `seed` and is never changed.
- Nothing leaves the device except AI calls you turned on (and, for plans written with web lookup, the Agent SDK's web searches and page fetches): the renderer blocks every remote request.
