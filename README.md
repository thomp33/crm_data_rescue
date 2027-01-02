# CRM Data Rescue

A data job in Salesforce goes wrong and wipes the wrong customers. Today the business finds out days or weeks later and waits for IT to recover a backup. This demo spots it the same night, explains it in plain English, and lets a sales operations manager put it right in one click.

**Live demo:** https://crm-data-rescue.vercel.app

Built as a take-home exercise. The company, its customers and every person shown are invented, and Salesforce is simulated.

## Try it in two minutes

1. Open the demo with the one-click test account. Last night's check has just run.
2. Follow the alert. Six contacts asked to be erased, but the job wiped 46, and three accounts.
3. Review the fix, leave out anyone you like, and restore the rest. The six who asked stay erased.
4. Watch **Data flow** as you go. It shows each step as it happens, and lets you try to restore an erased person.
5. Use the **gear** at the top (Demo controls) for a different night, or to switch AI off.

Refresh at any point. The run carries on where it was. The dashboard's earlier days are sample data; today is live.

## How it works

```mermaid
flowchart LR
  User[Sales operations] --> App[Next.js console]
  subgraph Vercel
    App --> WF[Workflow]
    WF --> AI[AI SDK] --> GW[AI Gateway]
  end
  subgraph AWS
    API[API Gateway + Lambda]
  end
  WF --> API
  App --> API
  API --> DB[(Postgres)]
```

| Piece | Its job | Where |
| --- | --- | --- |
| AI SDK | Decides whether the extract looks wrong, and explains why | `lib/ai` |
| AI Gateway | One endpoint for two models, each with a fallback from another provider | `lib/ai/models.ts` |
| Live data flow | Shows what the workflow recorded, never a timed animation | `components/data-flow.tsx` |
| Workflows | Holds the data and waits for a person, for minutes or days | `workflows/rescue.ts` |
| Data API | The only way into the customer's data | `aws` |
| Rules | Who must stay erased, and what can be restored | `db/api.sql` |

## Decisions worth knowing

- **The AI can't change data.** It has two read-only tools. A person approves, and the database checks again.
- **If the AI is unsure or down, the data is held.** Nothing is overwritten.
- **The database refuses to restore anyone who asked to be erased,** whoever or whatever asks.
- **The AI never sees names or contact details,** only counts and the job's query.
- **It works without a request.** Most jobs run with nobody asking. Each one is compared with its own earlier nights, so a usual number of an unusual change is still caught.
- **Code has the final say on anything that only needs counting.** The first evals found the AI missing 8 of 49. Rules now catch those, and the AI judges what is in between.
- **Deleted records are a separate question.** Comparing two copies row by row can't see a row that is gone. Found while writing the design for a data lake, and fixed with `missing_records` in `db/api.sql`. The copy is held while the administrator restores them in Salesforce. **Check again** accepts it only once they are all back. Restoring them from this app isn't built yet.
- **Damage counts whoever edited last.** Salesforce keeps one name per record, so a rep's edit could hide what a job wiped. Any detail wiped without a request can be restored, and more than five wiped outside the job hold the copy.
- **The risk level is a rule, not an AI opinion,** so the same damage always gets the same level.
- **Every run has its own copy of the data,** so two visitors can't affect each other.

## Run it locally

You need Node.js 22 or later and a Postgres database.

1. Run `db/schema.sql`, `db/seed.sql`, then `db/api.sql`.
2. Deploy the data API: see `aws/README.md`.
3. Copy `.env.example` to `.env.local` and fill it in.
4. `npm install`, then `npm run dev`.

`npm test` checks the code around the AI. `npm run evals` tests the AI itself on 12 scenarios (8 data corruption types and 4 normal), with real calls. `cd aws && npm test` checks the data rules against a real Postgres.

**See it in the data:** open the demo, then run the two read-only queries in `db/show` before and after a restore. They compare the last good copy, last night's copy and Salesforce.

**On every push,** GitHub Actions runs both sets of tests, the linter and the type check (`.github/workflows/checks.yml`). Vercel runs `npm test` before it builds, so a failing test stops the release and the live site stays as it was. The evals are run by hand, because they make paid calls.
