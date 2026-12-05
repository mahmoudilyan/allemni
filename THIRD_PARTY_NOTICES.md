# Third-Party Notices

## DeepTutor

Parts of the learning method (scheduler, policy, and mastery logic) are adapted from
DeepTutor v1.7.2 (https://github.com/HKUDS/DeepTutor).

Copyright (c) HKUDS. Licensed under the Apache License, Version 2.0.
A copy of the License is in `licenses/Apache-2.0.txt` (also at http://www.apache.org/licenses/LICENSE-2.0).

Files adapted from DeepTutor note the original source in a header comment. Changes:
ported from Python to TypeScript and reshaped into pure functions.

### Prompt wording and AI rules (Plan 3)

The AI layer (`packages/ai`, `packages/core/src/exercise`) adapts prompt wording and rules from these
DeepTutor files, rewritten in TypeScript and English for this app:

- `services/prompt/language.py`: the language directive, placed last, with "do NOT switch languages"
  (`packages/ai/src/language.ts`).
- `services/memory/consolidator/prompts/en/update_l2.yaml`: memory notes at most 240 characters,
  verb-led, no absolute claims, and an empty list as a valid answer (`packages/ai/src/notes.ts`,
  `packages/ai/src/prompts/summary.ts`).
- `multi_user/learner_profile.py`: the learner profile injected as untrusted data, every field capped
  (`packages/ai/src/context.ts`).
- `learning/semantic_assessment.py`: deterministic grading first, a judge that returns a confidence
  with a 0.8 floor, and source-bound questions checked by string containment
  (`packages/core/src/exercise/grade.ts`, `packages/core/src/exercise/check.ts`,
  `packages/ai/src/prompts/grade.ts`, `packages/ai/src/prompts/extract.ts`).
- `agents/question/prompts/en/pipeline.yaml`: the anti-giveaway rule that the correct option is not
  noticeably longer (`packages/core/src/exercise/check.ts`).
- `services/llm/structured_retry.py`: one retry with lower effort after empty JSON
  (`packages/ai/src/agent-sdk.ts`).

Copyright (c) HKUDS. Licensed under the Apache License, Version 2.0.
