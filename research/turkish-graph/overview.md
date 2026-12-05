# Turkish CEFR learning graph: overview

Merged from A1–C2 level files into `graph.json`: **323 nodes, 727 prerequisite edges** (285 of them cross-level). The graph is a DAG; `topological_order` in graph.json is a valid study order.

Each diagram shows only the **grammar spine** of its level: the grammar nodes and the grammar→grammar edges inside that level. Grammar prerequisites from lower levels are listed under each diagram.

## A1

```mermaid
flowchart TD
  g0["Two-way vowel harmony (e/a)"]
  g1["Four-way vowel harmony (ı/i/u/ü)"]
  g2["Consonant assimilation (d→t, c→ç)"]
  g3["Consonant softening (p→b, ç→c, t→d, k→ğ)"]
  g4["Personal pronouns and pro-drop"]
  g5["'To be' — personal endings (-(y)Im, -sIn, -(y)Iz, -sInIz, -lAr)"]
  g6["Yes/no questions with mi"]
  g7["Nominal negation with değil"]
  g8["Demonstratives bu / şu / o and burası / şurası / orası"]
  g9["Question words"]
  g10["Plural -ler / -lar"]
  g11["Locative case -de / -da / -te / -ta"]
  g12["Existence: var / yok"]
  g13["Location words (önünde, arkasında, yanında, içinde, üstünde, altında, karşısında)"]
  g14["Possessive suffixes (-(I)m, -(I)n, -(s)I, -(I)mIz, -(I)nIz, -lArI)"]
  g15["Genitive + possessive (Ali'nin arabası) and noun compounds (Türk kahvesi)"]
  g16["Present continuous -(I)yor (positive, negative, question)"]
  g17["Dative case -(y)A (to/towards)"]
  g18["Ablative case -den / -dan / -ten / -tan (from)"]
  g19["Accusative case -(y)I (definite object)"]
  g20["ile / -(y)lA (with, by)"]
  g21["Infinitive -mAk and 'want to' (istemek)"]
  g22["Imperative and polite requests (-(y)In, -(y)InIz, lütfen)"]
  g23["Telling the time (saat kaç? / saat kaçta?)"]
  g24["Simple past -DI (witnessed past)"]
  g25["Future -(y)AcAk"]
  g26["Adjectives, çok/biraz/hiç, and 'bir' as article"]
  g0 --> g1
  g0 --> g2
  g1 --> g3
  g1 --> g5
  g4 --> g5
  g5 --> g6
  g5 --> g7
  g6 --> g7
  g5 --> g8
  g5 --> g9
  g0 --> g10
  g2 --> g11
  g5 --> g11
  g11 --> g12
  g12 --> g13
  g15 --> g13
  g1 --> g14
  g3 --> g14
  g14 --> g15
  g5 --> g16
  g6 --> g16
  g16 --> g17
  g0 --> g17
  g17 --> g18
  g2 --> g18
  g16 --> g19
  g3 --> g19
  g17 --> g20
  g16 --> g21
  g1 --> g22
  g11 --> g23
  g17 --> g23
  g19 --> g23
  g16 --> g24
  g2 --> g24
  g24 --> g25
  g3 --> g25
  g12 --> g26
```

**Nodes by type:** grammar 27 · vocab_set 12 · phrase_set 7 · can_do 6 · pronunciation 4 · culture 1 (total 57)

## A2

```mermaid
flowchart TD
  g0["Imperative (emir kipi): plain and polite"]
  g1["Optative (istek kipi): 'let me / let's / shall I?'"]
  g2["Adjective/noun-forming suffixes -lI, -sIz, -CI, -lIk"]
  g3["Instrumental/comitative ile and -(y)lA"]
  g4["Definite past -DI (full paradigm) and past copula -(y)DI"]
  g5["Future tense -(y)AcAk"]
  g6["Postpositions gibi and kadar (like, as...as, until)"]
  g7["Reported/inferential past -mIş"]
  g8["Intensive (reduplicated) adjectives"]
  g9["Diminutive suffixes -CIk and -CAğIz"]
  g10["Direct speech with dedi / dedi ki"]
  g11["Basic connectors: ve, ama, çünkü, ya da, hem...hem, ne...ne, de/da, bu yüzden"]
  g12["Aorist (geniş zaman) -(A/I)r and negative -mAz"]
  g13["Formal continuous -mAktA"]
  g14["-DIr: formal statement and probability"]
  g15["Ability and permission -(y)Abil / inability -(y)AmA"]
  g16["Converbs -(y)Ip 'and then' and -mAdAn 'without/before'"]
  g0 --> g1
  g4 --> g7
  g2 --> g8
  g0 --> g10
  g4 --> g10
  g12 --> g13
  g12 --> g15
  g4 --> g16
  g0 --> g16
```

**Grammar entry links from lower levels**

| Node | Needs |
|---|---|
| Imperative (emir kipi): plain and polite | Imperative and polite requests (-(y)In, -(y)InIz, lütfen) (A1) |
| Adjective/noun-forming suffixes -lI, -sIz, -CI, -lIk | Four-way vowel harmony (ı/i/u/ü) (A1); Adjectives, çok/biraz/hiç, and 'bir' as article (A1) |
| Instrumental/comitative ile and -(y)lA | ile / -(y)lA (with, by) (A1) |
| Definite past -DI (full paradigm) and past copula -(y)DI | Simple past -DI (witnessed past) (A1); 'To be' — personal endings (-(y)Im, -sIn, -(y)Iz, -sInIz, -lAr) (A1) |
| Future tense -(y)AcAk | Future -(y)AcAk (A1) |
| Postpositions gibi and kadar (like, as...as, until) | Genitive + possessive (Ali'nin arabası) and noun compounds (Türk kahvesi) (A1); Dative case -(y)A (to/towards) (A1) |
| Diminutive suffixes -CIk and -CAğIz | Consonant softening (p→b, ç→c, t→d, k→ğ) (A1); Adjectives, çok/biraz/hiç, and 'bir' as article (A1) |
| Basic connectors: ve, ama, çünkü, ya da, hem...hem, ne...ne, de/da, bu yüzden | 'To be' — personal endings (-(y)Im, -sIn, -(y)Iz, -sInIz, -lAr) (A1); Present continuous -(I)yor (positive, negative, question) (A1) |
| Aorist (geniş zaman) -(A/I)r and negative -mAz | Present continuous -(I)yor (positive, negative, question) (A1); Four-way vowel harmony (ı/i/u/ü) (A1) |
| Formal continuous -mAktA | Infinitive -mAk and 'want to' (istemek) (A1) |
| -DIr: formal statement and probability | 'To be' — personal endings (-(y)Im, -sIn, -(y)Iz, -sInIz, -lAr) (A1); Consonant assimilation (d→t, c→ç) (A1) |
| Ability and permission -(y)Abil / inability -(y)AmA | Two-way vowel harmony (e/a) (A1) |

**Nodes by type:** grammar 17 · vocab_set 13 · can_do 12 · phrase_set 9 · pronunciation 3 · culture 1 (total 55)

## B1

```mermaid
flowchart TD
  g0["Manner converb -(y)ArAk"]
  g1["Repeated converb -(y)A -(y)A"]
  g2["Past continuous -(I)yordu"]
  g3["'While/when' converb -(y)ken"]
  g4["Verbal nouns -mAk and -mA"]
  g5["-mA + possessive and reported requests"]
  g6["Verbal noun -(y)Iş"]
  g7["Necessity: -mAlI, gerek, lazım, zorunda"]
  g8["Negative necessity"]
  g9["Past necessity -mAlIydI / gerekiyordu"]
  g10["Purpose: -mAk için, -mAsI için, -mAk üzere"]
  g11["Concession and preference: rağmen, -mAktAnsA"]
  g12["Wish/optative mood -sA (keşke, -sA mI)"]
  g13["Past wish -sAydI"]
  g14["'When/as soon as': -(y)IncA, -(I/A)r -mAz"]
  g15["Conditional: -(I)rsA, varsa, -sA"]
  g16["Past counterfactual -sAydI ... -(I)rdI"]
  g17["'Since': -DIğIndAn beri, -(y)AlI"]
  g18["Linking words for connected discourse"]
  g0 --> g1
  g2 --> g3
  g4 --> g5
  g4 --> g6
  g5 --> g7
  g7 --> g8
  g8 --> g9
  g2 --> g9
  g5 --> g10
  g10 --> g11
  g12 --> g13
  g3 --> g14
  g12 --> g15
  g15 --> g16
  g13 --> g16
  g14 --> g17
  g11 --> g18
```

**Grammar entry links from lower levels**

| Node | Needs |
|---|---|
| Manner converb -(y)ArAk | Converbs -(y)Ip 'and then' and -mAdAn 'without/before' (A2); Four-way vowel harmony (ı/i/u/ü) (A1) |
| Past continuous -(I)yordu | Definite past -DI (full paradigm) and past copula -(y)DI (A2); Present continuous -(I)yor (positive, negative, question) (A1) |
| 'While/when' converb -(y)ken | 'To be' — personal endings (-(y)Im, -sIn, -(y)Iz, -sInIz, -lAr) (A1) |
| Verbal nouns -mAk and -mA | Infinitive -mAk and 'want to' (istemek) (A1); Possessive suffixes (-(I)m, -(I)n, -(s)I, -(I)mIz, -(I)nIz, -lArI) (A1) |
| -mA + possessive and reported requests | Imperative (emir kipi): plain and polite (A2) |
| Necessity: -mAlI, gerek, lazım, zorunda | Infinitive -mAk and 'want to' (istemek) (A1) |
| Past necessity -mAlIydI / gerekiyordu | Definite past -DI (full paradigm) and past copula -(y)DI (A2) |
| Concession and preference: rağmen, -mAktAnsA | Dative case -(y)A (to/towards) (A1); Ablative case -den / -dan / -ten / -tan (from) (A1) |
| Wish/optative mood -sA (keşke, -sA mI) | Optative (istek kipi): 'let me / let's / shall I?' (A2) |
| Past wish -sAydI | Definite past -DI (full paradigm) and past copula -(y)DI (A2) |
| 'When/as soon as': -(y)IncA, -(I/A)r -mAz | Aorist (geniş zaman) -(A/I)r and negative -mAz (A2) |
| Conditional: -(I)rsA, varsa, -sA | Aorist (geniş zaman) -(A/I)r and negative -mAz (A2); Existence: var / yok (A1) |
| Past counterfactual -sAydI ... -(I)rdI | Aorist (geniş zaman) -(A/I)r and negative -mAz (A2) |
| 'Since': -DIğIndAn beri, -(y)AlI | Ablative case -den / -dan / -ten / -tan (from) (A1); Definite past -DI (full paradigm) and past copula -(y)DI (A2) |
| Linking words for connected discourse | Basic connectors: ve, ama, çünkü, ya da, hem...hem, ne...ne, de/da, bu yüzden (A2) |

**Nodes by type:** grammar 19 · vocab_set 9 · phrase_set 6 · can_do 6 · pronunciation 2 · culture 2 · listening 2 · reading 2 · speaking 2 · writing 2 (total 52)

## B2

```mermaid
flowchart TD
  g0["Unreal past conditional (-sAydI ... -(I)rdI)"]
  g1["Past modals: -mAlIydI, -AbilirdI, -mAsI gerekirdi"]
  g2["Inference and probability: -mIş olmalı, -(I)yor olmalı, -AcAk gibi"]
  g3["Future perfect and future progressive (-mIş olacak, -(I)yor olacak)"]
  g4["Concession: -DIğI halde, -mAsInA rağmen, -sA da / -sA bile"]
  g5["-DIkçA: the more ... / whenever / as long as"]
  g6["Without / before: -mAdAn, -mAksIzIn, -mAdAn önce"]
  g7["Advanced time clauses: -(I)r -mAz, -DIğI an, -DIğI sürece, -(y)AlI"]
  g8["-(y)ken extended: -mIşken, -AcAkken, hazır ...-ken"]
  g9["Preference and 'instead of': -mAktAnsA, -AcAğInA, -mAk yerine, -AcAk yerde"]
  g10["Formal and restrictive conditions: -DIğI takdirde, -mAsI halinde, yeter ki, -mAk şartıyla"]
  g11["-mAk üzere: about to / in order to / on condition"]
  g12["As if: -cAsInA, -mIşçAsInA, -mIş gibi (yapmak)"]
  g13["Spontaneous desire: -(y)AsI gelmek / -(y)AsIm var"]
  g14["Descriptive compound verbs: -(y)Iver, -(y)Akalmak, -(y)Adurmak, -(y)Ayazmak, -(y)Agelmek"]
  g15["Double causative and causative-passive chains"]
  g16["Complex noun clauses: -DIğI/-AcAğI, -mAsI, -(y)Ip -mAdIğI"]
  g17["Reported speech: -DIğInI söylemek, diye, -mIş, dediğine göre"]
  g18["Long relative clauses: -DIğI / -AcAğI with possessor, -mIş olan, -mAktA olan"]
  g19["Written formal register: -mAktAdIr, generalising -DIr, -(y)ArAk, impersonal passive"]
  g20["Discourse connectors: oysa, halbuki, üstelik, ne var ki, dolayısıyla, aksine, kaldı ki"]
  g21["Correlatives and perspective markers: ister ... ister, ne ... ne, -DIğI kadarıyla, -A göre, -cA"]
  g22["Idioms and proverbs in use (deyimler, atasözleri)"]
  g0 --> g1
  g2 --> g3
  g5 --> g6
  g6 --> g7
  g7 --> g8
  g0 --> g10
  g10 --> g11
  g15 --> g16
  g16 --> g17
  g16 --> g18
  g18 --> g19
  g4 --> g20
  g20 --> g21
```

**Grammar entry links from lower levels**

| Node | Needs |
|---|---|
| Unreal past conditional (-sAydI ... -(I)rdI) | Past counterfactual -sAydI ... -(I)rdI (B1) |
| Past modals: -mAlIydI, -AbilirdI, -mAsI gerekirdi | Past necessity -mAlIydI / gerekiyordu (B1); Ability and permission -(y)Abil / inability -(y)AmA (A2) |
| Inference and probability: -mIş olmalı, -(I)yor olmalı, -AcAk gibi | Reported/inferential past -mIş (A2); Necessity: -mAlI, gerek, lazım, zorunda (B1) |
| Future perfect and future progressive (-mIş olacak, -(I)yor olacak) | Future tense -(y)AcAk (A2) |
| Concession: -DIğI halde, -mAsInA rağmen, -sA da / -sA bile | Concession and preference: rağmen, -mAktAnsA (B1); Conditional: -(I)rsA, varsa, -sA (B1) |
| -DIkçA: the more ... / whenever / as long as | 'When/as soon as': -(y)IncA, -(I/A)r -mAz (B1) |
| Without / before: -mAdAn, -mAksIzIn, -mAdAn önce | Converbs -(y)Ip 'and then' and -mAdAn 'without/before' (A2) |
| Advanced time clauses: -(I)r -mAz, -DIğI an, -DIğI sürece, -(y)AlI | 'When/as soon as': -(y)IncA, -(I/A)r -mAz (B1); 'Since': -DIğIndAn beri, -(y)AlI (B1) |
| -(y)ken extended: -mIşken, -AcAkken, hazır ...-ken | 'While/when' converb -(y)ken (B1) |
| Preference and 'instead of': -mAktAnsA, -AcAğInA, -mAk yerine, -AcAk yerde | Concession and preference: rağmen, -mAktAnsA (B1) |
| Formal and restrictive conditions: -DIğI takdirde, -mAsI halinde, yeter ki, -mAk şartıyla | Conditional: -(I)rsA, varsa, -sA (B1) |
| -mAk üzere: about to / in order to / on condition | Purpose: -mAk için, -mAsI için, -mAk üzere (B1) |
| As if: -cAsInA, -mIşçAsInA, -mIş gibi (yapmak) | Postpositions gibi and kadar (like, as...as, until) (A2); Reported/inferential past -mIş (A2) |
| Spontaneous desire: -(y)AsI gelmek / -(y)AsIm var | Verbal nouns -mAk and -mA (B1); Possessive suffixes (-(I)m, -(I)n, -(s)I, -(I)mIz, -(I)nIz, -lArI) (A1) |
| Descriptive compound verbs: -(y)Iver, -(y)Akalmak, -(y)Adurmak, -(y)Ayazmak, -(y)Agelmek | Ability and permission -(y)Abil / inability -(y)AmA (A2); Repeated converb -(y)A -(y)A (B1) |
| Double causative and causative-passive chains | -mA + possessive and reported requests (B1); Ability and permission -(y)Abil / inability -(y)AmA (A2) |
| Complex noun clauses: -DIğI/-AcAğI, -mAsI, -(y)Ip -mAdIğI | -mA + possessive and reported requests (B1); 'Since': -DIğIndAn beri, -(y)AlI (B1) |
| Reported speech: -DIğInI söylemek, diye, -mIş, dediğine göre | Direct speech with dedi / dedi ki (A2) |
| Long relative clauses: -DIğI / -AcAğI with possessor, -mIş olan, -mAktA olan | 'Since': -DIğIndAn beri, -(y)AlI (B1) |
| Written formal register: -mAktAdIr, generalising -DIr, -(y)ArAk, impersonal passive | -DIr: formal statement and probability (A2); Formal continuous -mAktA (A2) |
| Discourse connectors: oysa, halbuki, üstelik, ne var ki, dolayısıyla, aksine, kaldı ki | Linking words for connected discourse (B1) |
| Correlatives and perspective markers: ister ... ister, ne ... ne, -DIğI kadarıyla, -A göre, -cA | Basic connectors: ve, ama, çünkü, ya da, hem...hem, ne...ne, de/da, bu yüzden (A2) |

**Nodes by type:** grammar 23 · can_do 12 · vocab_set 9 · phrase_set 6 · pronunciation 2 · culture 2 (total 54)

## C1

```mermaid
flowchart TD
  g0["Concessive clauses (even if / although)"]
  g1["-DIkçA: the more..., the more..."]
  g2["-cAsInA / -mIşçAsInA: as if"]
  g3["-(I)r -mAz and -DIğI gibi: as soon as"]
  g4["Aspectual compound verbs (-Ivermek, -Adurmak, -Akalmak, -Ayazmak, -Agelmek)"]
  g5["Past counterfactuals (-sAydI / -mIş olsaydı ... -Irdı / -mIş olurdu)"]
  g6["Epistemic modality: -mIş olmalı, -sA gerek, -AbIlIr, -DIr"]
  g7["-DIr in formal and generalising statements"]
  g8["The conjunction ki (öyle ... ki, sanıyorum ki, -AcAktI ki)"]
  g9["Advanced reported speech (diye, -DIğInI / -AcAğInI, -DIğI bildirildi)"]
  g10["Nominalisation for academic and formal style"]
  g11["Impersonal passive and formal -mAktAdIr"]
  g12["Stacked voice: causative + passive"]
  g13["Nested participles and -AsI / -mAyA değer"]
  g14["Formal converbs and comparison (-mAksIzIn, -mAklA birlikte, -mAktansA, -mAktAn ziyade, suretiyle)"]
  g15["Discourse connectors (oysa, hâlbuki, nitekim, ne var ki, kaldı ki, dolayısıyla)"]
  g16["Correlatives (ne...ne, ya...ya, hem...hem, gerek...gerekse, ...olsun ...olsun)"]
  g17["Focus, inverted word order and emphatic particles (bile, dahi, hele, ya, işte)"]
  g18["Abstract word formation (-sAl, -lIk, -CIlIk, -mIşlIk, -ImsI, -gAn)"]
  g19["Hedging and stance (-DIğI söylenebilir, görünen o ki, bildiğim kadarıyla)"]
  g0 --> g5
  g5 --> g6
  g6 --> g7
  g8 --> g9
  g9 --> g10
  g10 --> g11
  g7 --> g11
  g11 --> g12
  g10 --> g13
  g0 --> g14
  g10 --> g14
  g8 --> g15
  g6 --> g19
  g11 --> g19
```

**Grammar entry links from lower levels**

| Node | Needs |
|---|---|
| Concessive clauses (even if / although) | Concession: -DIğI halde, -mAsInA rağmen, -sA da / -sA bile (B2) |
| -DIkçA: the more..., the more... | -DIkçA: the more ... / whenever / as long as (B2) |
| -cAsInA / -mIşçAsInA: as if | As if: -cAsInA, -mIşçAsInA, -mIş gibi (yapmak) (B2) |
| -(I)r -mAz and -DIğI gibi: as soon as | Advanced time clauses: -(I)r -mAz, -DIğI an, -DIğI sürece, -(y)AlI (B2) |
| Aspectual compound verbs (-Ivermek, -Adurmak, -Akalmak, -Ayazmak, -Agelmek) | Descriptive compound verbs: -(y)Iver, -(y)Akalmak, -(y)Adurmak, -(y)Ayazmak, -(y)Agelmek (B2) |
| Past counterfactuals (-sAydI / -mIş olsaydı ... -Irdı / -mIş olurdu) | Unreal past conditional (-sAydI ... -(I)rdI) (B2); Past modals: -mAlIydI, -AbilirdI, -mAsI gerekirdi (B2) |
| Epistemic modality: -mIş olmalı, -sA gerek, -AbIlIr, -DIr | Inference and probability: -mIş olmalı, -(I)yor olmalı, -AcAk gibi (B2); Future perfect and future progressive (-mIş olacak, -(I)yor olacak) (B2) |
| -DIr in formal and generalising statements | Written formal register: -mAktAdIr, generalising -DIr, -(y)ArAk, impersonal passive (B2) |
| The conjunction ki (öyle ... ki, sanıyorum ki, -AcAktI ki) | Complex noun clauses: -DIğI/-AcAğI, -mAsI, -(y)Ip -mAdIğI (B2) |
| Advanced reported speech (diye, -DIğInI / -AcAğInI, -DIğI bildirildi) | Reported speech: -DIğInI söylemek, diye, -mIş, dediğine göre (B2) |
| Nominalisation for academic and formal style | Complex noun clauses: -DIğI/-AcAğI, -mAsI, -(y)Ip -mAdIğI (B2) |
| Impersonal passive and formal -mAktAdIr | Written formal register: -mAktAdIr, generalising -DIr, -(y)ArAk, impersonal passive (B2) |
| Stacked voice: causative + passive | Double causative and causative-passive chains (B2) |
| Nested participles and -AsI / -mAyA değer | Long relative clauses: -DIğI / -AcAğI with possessor, -mIş olan, -mAktA olan (B2) |
| Formal converbs and comparison (-mAksIzIn, -mAklA birlikte, -mAktansA, -mAktAn ziyade, suretiyle) | Without / before: -mAdAn, -mAksIzIn, -mAdAn önce (B2); -mAk üzere: about to / in order to / on condition (B2) |
| Discourse connectors (oysa, hâlbuki, nitekim, ne var ki, kaldı ki, dolayısıyla) | Discourse connectors: oysa, halbuki, üstelik, ne var ki, dolayısıyla, aksine, kaldı ki (B2) |
| Correlatives (ne...ne, ya...ya, hem...hem, gerek...gerekse, ...olsun ...olsun) | Correlatives and perspective markers: ister ... ister, ne ... ne, -DIğI kadarıyla, -A göre, -cA (B2) |
| Focus, inverted word order and emphatic particles (bile, dahi, hele, ya, işte) | Discourse connectors: oysa, halbuki, üstelik, ne var ki, dolayısıyla, aksine, kaldı ki (B2) |
| Abstract word formation (-sAl, -lIk, -CIlIk, -mIşlIk, -ImsI, -gAn) | Adjective/noun-forming suffixes -lI, -sIz, -CI, -lIk (A2); Verbal noun -(y)Iş (B1) |

**Nodes by type:** grammar 20 · vocab_set 9 · phrase_set 7 · speaking 4 · pronunciation 3 · listening 3 · reading 3 · writing 3 · can_do 3 · culture 2 (total 57)

## C2

```mermaid
flowchart TD
  g0["Formal -mAktA(dIr) and generalizing -DIr"]
  g1["Presumptive and epistemic modality stacks"]
  g2["Counterfactual and concessive conditionals"]
  g3["Literary and low-frequency converbs"]
  g4["Long nominalization and relative-clause chains"]
  g5["Stacked voice: causative-passive chains"]
  g6["Ottoman-origin Arabic and Persian structures"]
  g7["Discourse particles and attitude markers"]
  g8["Reduplication, m-doublets and intensive adjectives"]
  g9["Word order, focus and inverted sentences (devrik cümle)"]
  g10["Evidential -mIş in narrative, irony and storytelling"]
  g11["Officialese and academic connectors"]
  g12["Ellipsis, headline and nominal style"]
  g0 --> g11
```

**Grammar entry links from lower levels**

| Node | Needs |
|---|---|
| Formal -mAktA(dIr) and generalizing -DIr | Impersonal passive and formal -mAktAdIr (C1); -DIr in formal and generalising statements (C1) |
| Presumptive and epistemic modality stacks | Epistemic modality: -mIş olmalı, -sA gerek, -AbIlIr, -DIr (C1) |
| Counterfactual and concessive conditionals | Past counterfactuals (-sAydI / -mIş olsaydı ... -Irdı / -mIş olurdu) (C1); Concessive clauses (even if / although) (C1) |
| Literary and low-frequency converbs | Formal converbs and comparison (-mAksIzIn, -mAklA birlikte, -mAktansA, -mAktAn ziyade, suretiyle) (C1) |
| Long nominalization and relative-clause chains | Nested participles and -AsI / -mAyA değer (C1); Nominalisation for academic and formal style (C1) |
| Stacked voice: causative-passive chains | Stacked voice: causative + passive (C1) |
| Ottoman-origin Arabic and Persian structures | Abstract word formation (-sAl, -lIk, -CIlIk, -mIşlIk, -ImsI, -gAn) (C1) |
| Discourse particles and attitude markers | Focus, inverted word order and emphatic particles (bile, dahi, hele, ya, işte) (C1); Discourse connectors (oysa, hâlbuki, nitekim, ne var ki, kaldı ki, dolayısıyla) (C1) |
| Reduplication, m-doublets and intensive adjectives | Intensive (reduplicated) adjectives (A2) |
| Word order, focus and inverted sentences (devrik cümle) | Focus, inverted word order and emphatic particles (bile, dahi, hele, ya, işte) (C1) |
| Evidential -mIş in narrative, irony and storytelling | Reported/inferential past -mIş (A2); Advanced reported speech (diye, -DIğInI / -AcAğInI, -DIğI bildirildi) (C1) |
| Officialese and academic connectors | Discourse connectors (oysa, hâlbuki, nitekim, ne var ki, kaldı ki, dolayısıyla) (C1) |
| Ellipsis, headline and nominal style | Nominalisation for academic and formal style (C1) |

**Nodes by type:** grammar 13 · vocab_set 11 · phrase_set 5 · can_do 5 · pronunciation 3 · reading 3 · listening 2 · speaking 2 · writing 2 · culture 2 (total 48)

## Totals

| Type | Count |
|---|---|
| grammar | 119 |
| vocab_set | 63 |
| can_do | 44 |
| phrase_set | 40 |
| pronunciation | 17 |
| culture | 10 |
| reading | 8 |
| speaking | 8 |
| listening | 7 |
| writing | 7 |
| **all** | **323** |

## Spiral topics and known gaps

- Some topics come back at a higher level: ile (A1→A2), -DI past, -AcAk future and the imperative (A1→A2); the counterfactual -sAydI (B1→B2→C1→C2); concessives, -DIkçA, -cAsInA, compound verbs and discourse connectors (B2→C1). The higher node is kept as a consolidation step and depends on the lower one. They are not duplicates.
- No level has a basic passive (-Il/-In) or causative (-DIr/-t) node, and none has a basic participle/relative-clause node (-(y)An, -DIk). B2 `causative-passive-chains` and `relative-clauses-advanced` are therefore linked to the nearest B1 nodes. Add the basic nodes at A2/B1 before the app depends on this.
- Skill nodes (listening/reading/speaking/writing/can_do) at each level also depend on the matching skill node one level down, so each skill grows level by level.

## How the app uses this

- **Roadmap.** Use topological order (`topological_order` in graph.json, ties broken by level and then by file order). A node unlocks once all of its `prerequisites` are done. Inside a level, the grammar spine above is the main path; vocab and phrase sets fill in around it.
- **Reviews.** Nodes with `knowledge_type` **memory** (vocab and phrase sets, memorised forms) or **procedure** (suffix rules, tenses) go into spaced repetition once learned. Concept nodes get one explanation card and are then reviewed through the procedures that depend on them.
- **Tasks.** Each `can_do` node (and each listening/reading/speaking/writing node) becomes a practice task, using its `tasks` prompts. The node passes once the task passes, and its prerequisites tell the app which content to reteach when a task fails.
- **Audio cards.** Make TTS cards from every example with `audio: true` (735 examples) and from every `phrase_set` item (456 items). Have a native speaker review them before generating audio, as the level reports recommend.
