# Does the AI get it right?

12 scenarios in `cases.json` (8 data corruption types and 4 normal), each tried 5 times with real calls: `npm run evals`. It needs AI Gateway access. On the free credit, the pause between calls keeps it under the rate limit.

A **miss** is bad data let through. A **false alarm** is a normal change held for a person. Misses matter more.

## Results, 28 and 31 December 2026

| Run | AI alone | AI with the code rules |
| --- | --- | --- |
| 1. First version, 10 cases | 41 of 49, 8 misses | not measured |
| 2. After the code rules | 58 of 60, 2 misses | 60 of 60 |
| 3. Same rules, plain field names | 56 of 60, 2 misses, 2 false alarms | 58 of 60, no misses, 2 false alarms |
| 4. After pull request 1 (31 December) | 56 of 60, 3 misses, 1 false alarm | 59 of 60, no misses, 1 false alarm |

Checks take about 1.2 seconds and cost $0.0003 each.

Explanations: the numbers are checked in code. Wording was good in 7 of 9 tries, then 6 of 9 with stricter checks, and 6 of 9 again in run 4. The rest used a technical word, mentioned a zero, or had wrong numbers and were replaced by plain text. Zeros are now removed in code.

The worst one, in run 4, had the right numbers and a false sentence: nobody had asked to be erased, and it said 15 contacts "will also stay erased". Code now refuses that wording and shows the plain text. Other false sentences could still get through, which is why a person sees the counts and approves.

### 2 January 2027: the explanation on its own

A warning on the live site showed the AI's explanation being refused twice in a row on the night nobody asked about. So we logged the numbers and tried it more.

| Version | Tries | AI text used | What went wrong |
| --- | --- | --- | --- |
| As it was, that night only | 10 | 5 | 5 wrong counts: it proposed restoring 2 or 3 accounts when none were damaged |
| Told plainly "accounts: 0" | 26 | 25 | No wrong counts, but some stopped before the recommendation |
| Told to always recommend | 26 | 20 | One passed with the numbers swapped: "3 contacts and 40 accounts" |
| Code writes the recommendation | 26 | 23 | Nothing wrong reached the reader. The other 3 showed the standard text |

The cause was ours. We hid the zero, but listed the 3 accounts the contacts belong to, so it counted those.

### 2 January 2027: the administrator message

The same kind of cause. The AI was given the explanation, which says 46 contacts were wiped, and repeated it. Our check refuses 46, because 6 of them had asked. Now code writes what happened and how much, and the AI writes only what to correct, with no numbers.

| Version | Tries | AI text used |
| --- | --- | --- |
| The AI wrote the whole message | 8 | 4. The other 4 all said 46 |
| Code writes the numbers | 25 | 25 |

Fallback: with the main model broken, or its provider shut off, Google's model answered both times.

## What run 1 taught us

The AI is good at "does this look odd?" and poor at noticing what is missing. It let through an erasure that had skipped two of the six people, four times out of five. So `mustHold` in `lib/evidence.ts` now decides anything that only needs counting.

## Read these results with care

- The rules were written after seeing run 1, and runs 2 to 4 use the same cases. New kinds of mistake will do worse.
- On these 12 scenarios, the code rules alone would also have given every right answer. The AI earns its place by explaining what happened, reading the job's instructions, and judging what no rule covers. That last part needs harder cases to prove.
- The nights are invented. The real test is to watch a customer's jobs without holding anything.
