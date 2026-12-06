# Allemni · علّمني

**Allemni** (Arabic for "teach me") is a free Mac app for learning a language, or any topic, a little every day.

It plans your days, runs a short daily session (spaced-repetition review → new topics → practice → a conversation with your AI Guru → a real-world task), keeps a library of your own materials, and stores your plans and progress on your Mac. English and Arabic interface.

Optional **Blank breaks**: every few minutes, a 12-second eyes-closed rest between steps, based on NIH research on waking neural replay (Buch et al., *Cell Reports*, 2021).

**[Download for Mac](https://github.com/mahmoudilyan/allemni/releases/latest/download/Allemni-arm64.dmg)** · Apple Silicon · [Website](https://mahmoudilyan.github.io/allemni/)

## First open

Allemni isn't signed with an Apple Developer ID yet, so macOS asks before opening it the first time:

1. Open the downloaded `.dmg` and drag **Allemni** into **Applications**.
2. Open Allemni. When macOS warns you, open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

Allemni checks GitHub for new versions and tells you when one is ready.

## AI

The built-in Turkish course works without AI. For plans in other languages or topics and for Guru conversations, choose one in Settings → AI:

- **Your Anthropic API key**: billed by Anthropic to you, with a daily budget you set.
- **Your Claude Code**: Allemni runs the `claude` CLI you installed and signed in to yourself, under Anthropic's terms. Allemni never sees your Claude credentials.

What leaves your Mac: what you send to the AI and voice services you turn on, and clips played from YouTube. Nothing else.

## Build from source

Requires macOS on Apple Silicon, Node 22 (`.nvmrc`) and pnpm 9.

```sh
corepack enable
pnpm install
pnpm --filter @allemni/desktop dev      # run the app
pnpm lint && pnpm typecheck && pnpm test # checks
pnpm --filter @allemni/desktop dist     # build the DMG
```

More in [docs/RUN.md](docs/RUN.md).

## License

[GNU AGPL v3](LICENSE) or later. You may use, study, share and change Allemni, including commercially, as long as anything you distribute, or run for others over a network, stays under the same license with its source. See [NOTICE.md](NOTICE.md) for the copyright notice and an extra permission for Anthropic's Claude Agent SDK. Version 1.0.0 was released under PolyForm Noncommercial 1.0.0 and keeps that license.

The Allemni name and logo are not covered by the license; see [TRADEMARK.md](TRADEMARK.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Parts are adapted from third-party work; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

© 2026 Mahmoud Ilyan
