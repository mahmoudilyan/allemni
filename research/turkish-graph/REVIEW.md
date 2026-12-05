# Turkish graph: curriculum review

Reviewed `graph.json` (323 nodes and 727 edges before the review, 332 nodes and 759 edges after) against the CEFR Companion Volume (2020) and the usual Yunus Emre (Yedi İklim) / TÖMER grammar order. One web search was run. It did not return the official Yedi İklim table of contents. Secondary sources (DergiPark syllabus comparisons, the MEB A2 framework) put **gereklilik (-mAlI) at A2–B1** and **sıfat-fiil (participles) from A2 onward**. Treat any placement claim tied to "Yedi İklim" as **unverified** until someone checks it against the books.

The file is still valid JSON and still a DAG. `edges`, `topological_order` and `levels[].node_count/types` were rebuilt from `prerequisites`. A backup of the pre-review file is at `/private/tmp/claude-501/-Users-mahmoudilyan-Sites-personal-strategy/7f6b9add-464e-46e4-abfa-92987ed9d8e8/scratchpad/graph.backup.json`.

## Fixes made

### Missing core grammar: 9 nodes added (all marked `added by curriculum review (unverified)` in `sources`)
| New node | Why |
|---|---|
| `tr.a2.grammar.comparative-superlative` | daha / -DAn / en were missing. They are core A1–A2 material in every syllabus. |
| `tr.a2.grammar.ki-dAki` | -DAki / -ki (masadaki, yarınki, benimki) were missing. High frequency at A2. |
| `tr.a2.grammar.ordinals-distributives` | -(I)ncI / -(ş)Ar were missing (floors, dates, "two each"). |
| `tr.a2.grammar.participle-an` | The basic subject relative -(y)An was missing everywhere. |
| `tr.b1.grammar.participle-dik-acak` | The basic object relatives -DIk / -AcAk + possessive were missing, yet B1 `since-digindan-beri` and many B2 nodes already used them. |
| `tr.b1.grammar.adverbial-clauses-dik` | -DIğI zaman, -DIktAn sonra, -mAdAn önce and -DIğI için were missing. These are the main B1 subordinators. |
| `tr.b1.grammar.passive-voice` | The basic passive -(I)l / -(I)n was missing. Only B2+ "chains" existed. |
| `tr.b1.grammar.causative-voice` | The basic causative -DIr / -t / -Ir / -Ar was missing. |
| `tr.b1.grammar.reflexive-reciprocal` | kendi, -(I)n, -(I)ş and birbiri were missing entirely. |

### Prerequisite edges corrected
- `b2.causative-passive-chains`: dropped `b1.ma-possessive-indirect-command` (it has nothing to do with voice). Added the new B1 passive and causative nodes.
- `b2.noun-clauses-advanced`: dropped `b2.causative-passive-chains`. Noun clauses do not need voice, and this edge forced voice before reported speech. Added `b1.participle-dik-acak`.
- `b2.relative-clauses-advanced`: replaced the stand-in `b1.since-digindan-beri-yali` with `b1.participle-dik-acak`.
- `b2.madan-maksizin`: dropped `b2.dikca` (unrelated) and added `b1.adverbial-clauses-dik` (for -mAdAn önce).
- `b2.mak-uzere`: dropped `b2.conditional-formal` (unrelated).
- `c1.past-counterfactual`: dropped `c1.concessive-clauses` (unrelated).
- `b1.participle-dik-acak` added as a prerequisite to `b1.since-digindan-beri-yali`, `b2.concessive-clauses` (-DIğI halde), `b2.conditional-formal` (-DIğI takdirde), `b2.dikca` (-DIk base), `b2.reported-speech` (-DIğInI).
- `b1.passive-voice` added as a prerequisite to `b2.formal-register-dir` and `c1.impersonal-passive-mektedir`.
- `b1.adverbial-clauses-dik` added as a prerequisite to `b2.temporal-clauses-advanced`.
- `a2.comparative-superlative` added as a prerequisite to `a2.gibi-kadar` (equality builds on comparison).

### Turkish and gloss corrections
- `b1.converb-yarak` description said -(y)ArAk has "4-way harmony". It has **2-way** harmony (-arak/-erek). Fixed.
- `a2.vocab_set.home-renting`: "Aidat kira dahil mi?" → "Aidat **kiraya** dahil mi?" (dahil takes the dative).
- `b2.inference-mis-olmali`: "toplantıda oluyor olmalı" is unnatural. Replaced with "araba kullanıyor olmalı" (he must be driving).
- `b1.conditional-sa`: "Param olsa … ev alırım" → "alırdım". This is the standard hypothetical; the -Ir form is colloquial.
- `a1.vocab_set.time-days-months`: "on iki mayıs" → "12 Mayıs" (month names are capitalised in specific dates).
- `c2.voice-stacking`: rewrote the ungrammatical English glosses ("was had demolished", "must be had certified").
- `c1.discourse-connectors`: removed the false claim that nitekim and dolayısıyla are Arabic loans. dolayı is Turkish. Only hâlbuki contains Arabic hâl.

## Remaining issues (not fixed, need a human or an author decision)
1. **Triplicated nodes.** The same structure appears at three levels with near-identical examples. The worst case is the past counterfactual -sAydI … -(I)rdI: `b1.conditional-past-counterfactual`, `b2.unreal-conditional-past`, `c1.past-counterfactual` and `c2.counterfactual-conditionals` all use "Bilseydim söylerdim". The formal register is split across four nodes: `b2.formal-register-dir`, `c1.dir-generalizing`, `c1.impersonal-passive-mektedir`, `c2.formal-mekte-dir-register`. Voice stacking is split across `c1.causative-passive-stacking` and `c2.voice-stacking`. The same pattern holds for concessives, -DIkçA, -cAsInA and compound verbs (B2 vs C1), and for imperative, -DI and -AcAk (A1 vs A2). Recommendation: keep one teaching node and make the higher ones explicit "consolidation/production" nodes with **new** examples, or merge them.
2. **-mAlI placement.** It is at B1. The MEB A2 framework and several syllabi introduce it at A2. Consider splitting a simple A2 `-mAlI` node out of `b1.necessity-mali-gerek-lazim`. That B1 node also lists `ma-possessive` as a prerequisite, which is right for "-mAm lazım/gerek" but not for -mAlI.
3. **`a2.progressive-makta` at A2** is recognition-only in the description, which is acceptable. Most syllabi teach it at B1–B2, though.
4. **B1 placement of -sA wish before the -sA conditional.** `wish-mood-sa` ← `a2.optative-let-us` is defensible. The real dependency is the -sA morpheme itself, so check this choice against the learner app's sequencing.
5. **No question-word + case node** (kime, kimden, nereye, neyi) and **no indefinite pronouns / negative polarity** node (hiç kimse, hiçbir şey, herkes, biri). Both are A2 material. Not added.
6. **Copular -(y)mIş / -(y)sA / -(y)ken as one paradigm (ek-fiil)** is never taught as a unit. It is scattered across nodes.
7. **A1 is heavy.** It has 27 grammar nodes, including -DI and -AcAk. That matches Yedi İklim A1 but makes A1 long; it is a sequencing choice to confirm.
8. **Cultural and attribution claims are unverified**: "Bir garip yolcuyum, gidiyorum yalnız" (unsourced poetic line), "Bir insanı sevmekle başlar her şey" (Sait Faik), "Gel, gel…" (Mevlânâ attribution is disputed; the node already says "attributed"), and the Black Sea "Ne yapaysun?". "Ahval-i şahsiye mahkemesi" is an Ottoman/Levantine legal term, not current Turkish usage.
9. The `tr.a1.vocab_set.arabic-loanwords` gloss "masa (ماصة via Italian)" is shaky. masa comes from Italian/Portuguese *mesa*, and the Arabic ماصة is not a standard link.
10. `overview.md` was **not** regenerated. Its Mermaid diagrams and counts predate this review and do not show the 9 new nodes. It needs a rerun of the merge or diagram script.

## Confidence per level
| Level | Confidence | Notes |
|---|---|---|
| A1 | **High** | The core is complete: vowel harmony, mutation, all 6 cases, -Iyor, var/yok, possessives, -DI, -AcAk. Turkish in the examples is clean. |
| A2 | **Medium** | The comparatives, -DAki and -(y)An gaps are now filled. -mAlI placement and missing pronoun/case nodes remain open. |
| B1 | **Medium** | The structural gaps (voice, participles, subordinators) are filled with new nodes that a native speaker has not checked. |
| B2 | **Medium** | Good coverage. Redundant with B1 and C1. Prerequisites are now sounder. |
| C1 | **Medium-low** | Mostly a repeat of B2 topics with a C1 label. Distinct C1 content (nominalisation, hedging, ki) is good. |
| C2 | **Low** | Topic list is reasonable. Several examples recycle lower levels. Cultural attributions are unverified. |

## Unverified nodes
- **All 9 new nodes** (listed above). A native teacher should check their examples and level placement.
- **Every node whose `sources` contains "pedagogy-standard (unverified)"**, plus every node citing Gazi TÖMER C1 themes (the theme names were not checked against the book).
- Level placements throughout, until they are checked against the official Yedi İklim A1–C1 tables of contents.
- The specific examples noted under Remaining issues 8–9.
