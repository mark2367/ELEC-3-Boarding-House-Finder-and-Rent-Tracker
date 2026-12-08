# Balay — Boarding House Finder and Rent Tracker

Collaborator 1: public catalog, responsive navigation, listing CRUD, maps,
and shared frontend, based on the supplied Balay Full Stack Handbook.

## Collaborator 1 implementation

Includes public browsing, name/location and amenity filters, maximum rent,
listing details, responsive navigation, landlord listing forms and ownership
checks, soft archive, Leaflet maps, address geocoding and driving distance to
campus. The shared frontend includes account, inquiry and rent screens from
the handbook for later integration with the other collaborators' APIs.

The public UI uses the supplied Balay logo (`public/assets/balay-logo.png`),
navy blue and amber branding. The homepage and filters remain visible when
the catalog API is unavailable; only the results section shows a retry state.

Requires Node.js 22 or newer and MySQL 8. Dependencies are installed with
`npm install` (or `npm.cmd install` if PowerShell blocks npm scripts). Run
`npm test` for validation, mocked listing API and map-provider tests. These
tests do not require a database or call external map providers.

## Local database setup

Run `schema.sql` against a new local MySQL database. It creates the `cs10`
database and the shared users, sessions, listings, inquiries, rents and payments
tables. Existing tables are retained; this file does not migrate existing schemas.

Create a local application user with access to `cs10`, then copy
`.env.example` to `.env` and configure its credentials. Keep `.env` private;
it is excluded from Git. Supply verified campus coordinates and a contact
email for geocoding before testing map services. Xendit fields are used by Collaborator 3's sandbox integration.

The database helper exports `pool` and `q(sql, params)` from `src/db.js`.
Pass user input through bound parameters. Call `pool.end()` when finishing
standalone scripts or database tests.

Run `npm run dev` and open http://localhost:3000 after configuring the database.
`npm start` runs without watch mode. The health endpoint is `/api/health`.
From an interactive terminal, run `npm.cmd run db:setup` and enter the MySQL
administrator password at the hidden prompt. The script creates the handbook's
`cs10` schema, a new application user with only SELECT/INSERT/UPDATE/DELETE
permissions, and an ignored `.env`. It never resets a password or overwrites an
existing `.env`. The setup script defaults the admin port to 3307; set
`MYSQL_ADMIN_PORT=3306` when MySQL listens on the standard port.

Then run `npm.cmd run seed` to add six clearly labelled fictional demo listings,
and restart `npm.cmd run dev` so it reads `.env`. Re-running the seed preserves
existing records and avoids duplicates. The sample landlord is
`landlord1@example.invalid` / `DemoOnly123!`; it is only for local development.
Never seed a production database. Demo coordinates are intentionally blank
rather than claiming real locations.

For local MySQL 8 password authentication, setup enables
`DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` only for loopback addresses. The app rejects
this option for remote hosts and production. Keep the template default `false`
for deployments and configure verified TLS before connecting remotely.

## Collaborator 3 integration

The shared server now mounts the account/session, inquiry, rent, and payment
routes used by the existing frontend. Landlords can reply to inquiries and
assign rent; students and landlords see owner-scoped rent records with
Upcoming, Overdue, or Paid status. Students can request Xendit test checkout
only when `XENDIT_TEST_KEY` is a development key. The callback validates the
configured callback token, invoice ID, amount, and currency, and handles
duplicate paid callbacks idempotently.

The `payments.rent_id` index is non-unique so an expired invoice can be retried
without losing the prior payment attempt. For a database created from the older
Collaborator 1 schema, run `scripts/migrations/001-retryable-payments.sql`
once before using payment retries.

## Authentication and integration boundaries

`src/auth.js` provides hashed passwords, random bearer sessions with 12-hour
expiry, and role middleware used by listing, inquiry, rent, and payment routes.
`src/access.js` guards listing operations. The C3 branch includes these
authentication and inquiry endpoints so the shared frontend and rent flows can
be exercised; coordinate with Collaborator 2 before final integration to avoid
duplicating their owned routes.

Guest browsing, details and driving distance do not require a session. Account,
inquiry, rent, and payment actions require the appropriate authenticated role,
except the Xendit callback, which uses its configured callback token.

Map tiles and Leaflet load from external services. Set both coordinates on a
listing to show its map. Campus distance requires verified `CAMPUS_LAT` and
`CAMPUS_LON`; it is a driving route, not a walking-distance estimate.

## Verification

Automated tests cover validation, public reads, landlord access, cross-owner
denial, bound query parameters, archive behavior, mocked map service errors and
caching, rent ownership/status routes, and sandbox payment/callback behavior.
They do not establish live MySQL persistence, a real Xendit transaction or
callback, live geocoding/routing, or browser layout correctness.

## Team integration

- Collaborator 1 owns the public catalog, listing CRUD, maps and shared frontend.
- Collaborator 2 owns authentication, sessions, permissions and inquiries.
- Collaborator 3 owns rent assignment, statuses and test payments.

Coordinate changes to `schema.sql`, `package.json`, `src/server.js`,
`src/rent.js` and `public/app.js` with the integration owner. The schema includes
all team tables so later modules can share the handbook's foreign keys.

Collaborator 3 changes are being prepared on `Collaborator-3` for review.
Merging to `main` is deferred until the collaborators' work is ready for
integration.
