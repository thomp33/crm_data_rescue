# Data API

The only way into the demo database. One AWS Lambda function behind API Gateway, which checks an API key.
The rules, such as who must stay erased, are in `../db/api.sql`.

- **Set up the database:** run `schema.sql`, `seed.sql`, then `api.sql` from `../db`.
- **Test:** `DATABASE_URL=postgres://... npm test`. It resets the demo data, so use a local database.
- **Build:** `npm run build` writes `dist/index.cjs`. Runtime Node.js 22 or later, handler `index.handler`.
- **Settings:** `DATABASE_URL`, set in the Lambda function and never in this repo.
