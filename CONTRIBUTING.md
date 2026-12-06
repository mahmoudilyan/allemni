# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Before you open a pull request

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test
```

UI text goes through `packages/ui/messages/{en,ar}`; both languages must stay in step.

## Contributor License Agreement

Every pull request needs the author to agree to the [Contributor License Agreement](CLA.md).
Say so once in your first pull request by adding this line to its description:

> I have read the Allemni CLA and agree to it.

**Why:** Allemni is AGPL-3.0. The CLA lets the project keep one copyright holder for licensing,
so it can, for example, add an App Store permission or offer a separate license later, without
having to find every past contributor. You keep the copyright in your work, and the AGPL
version of your contribution stays free forever.
