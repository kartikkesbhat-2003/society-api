# society-api

REST API for the gated-society apps. Node.js, Express 5, TypeScript, MongoDB.

**Available now:** phone sign-in, sessions, profile, privacy consent, account deletion, audit log,
societies, towers, flats, gates, join requests, residents with CSV import, guards, family members,
platform administration, visitor approvals, guest passcodes, parcels, visitor photos, emergency alerts,
notices with attachments, complaints with photos and comments, monthly bills, online and offline payments,
receipts, notifications, live updates, and reports on visitors, collections and overdue bills.

## Requirements

- Node.js 22, 24 or later (use an LTS release in production)
- MongoDB running as a replica set. MongoDB Atlas already is one; the free tier is enough.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env`, if you do not have one yet.
3. In Atlas, create a free cluster and a database user, and allow your IP address under
   **Network Access**. Copy the connection string from **Connect > Drivers** into `MONGODB_URI`, and
   add a database name before the `?`, for example `/society_dev?`.
4. Set the secrets using the command shown in `.env`.
5. `npm run dev`

The API runs at `http://localhost:4000`, with interactive docs at `/api/v1/docs`. With
`SMS_PROVIDER=console`, sign-in codes are printed in this terminal instead of being sent.
To also show them in the apps while testing, set `SHOW_OTP_ON_SCREEN=true`. Anyone who can reach the API can
then sign in as anyone, so use it only on your own network. Production refuses it.

## Creating the first platform admin

```
npx tsx --env-file=.env scripts/create-user.ts --phone 9876543210 --name "Asha Rao" --platform-admin
```

There is no API for making a platform admin. Everyone else is added in the apps:

1. The platform admin creates a society in the dashboard and adds its admins.
2. The society admin adds towers, flats, gates, guards and residents.
3. Residents can also sign up themselves and ask to join with the society code.

## Society requests

Requests about one society need an `X-Membership-Id` header, with an ID from `GET /me/memberships`. The
server takes the role and the society from that membership, never from the client.

## Importing residents

Send a CSV file of up to 2,000 rows to `POST /residents/imports`. Towers and flats must already exist.

```csv
name,phone,tower,flat,type
Asha Rao,9876543210,A,101,OWNER
```

`type` is `OWNER`, `TENANT` or `FAMILY`. Rows with errors are skipped and reported by line number.

## Files

`STORAGE_PROVIDER=local` keeps photos and attachments in `uploads/` and is for development only. In production use `s3`
with a **private** bucket on Cloudflare R2 or AWS S3, and set the `S3_*` variables. Clients only get links
that expire after 5 minutes. Visitor photos are deleted after 90 days.
Complaint photos are kept with the complaint.

## Payments

Each society uses its own Razorpay account, so there are no payment keys in `.env`. A society admin enters
them in the dashboard under **Online payment**, and they are stored encrypted.

- **In development**, choose **Use pretend payments** there. The whole flow works and no money moves.
- **With Razorpay**, add a webhook for the event `payment_link.paid` in the Razorpay dashboard. The address is
  shown when entering the keys. Razorpay must be able to reach it, so on your own computer the webhook does
  not arrive. Payments are still found, because the API also checks open payments every minute.

Money is stored in paise as whole numbers. A bill is marked paid only after the API has asked Razorpay.

## Push messages

`PUSH_PROVIDER=console` prints messages in this terminal. With `expo` they go through Expo's push service
to Firebase and Apple. Setup is in the README of each mobile app. If you turn on enhanced push security
in Expo, set `EXPO_ACCESS_TOKEN`.

## Live updates

Socket.IO runs on the same port as the API. Connect with `auth: { token, membershipId }`. Events carry only
IDs, so clients load the data through the API, where access is checked. Events reach only clients connected
to the same process: run one API instance until a Socket.IO adapter is added.

## Scripts

| Command                             | Purpose                                     |
| ----------------------------------- | ------------------------------------------- |
| `npm run dev`                       | Start with reload                           |
| `npm run build`, `npm start`        | Compile, then run (set env vars yourself)   |
| `npm test`                          | All tests, on a temporary in-memory MongoDB |
| `npm run lint`, `npm run typecheck` | Static checks                               |
| `npm run openapi:export`            | Write `openapi.json`                        |

The first test run downloads a MongoDB binary.

After an API change, export `openapi.json`, copy it into each client repository, and run
`npm run api:types` there.

## Production notes

- Set `NODE_ENV=production`. This turns on secure cookies and refuses the console SMS, console
  push and local storage providers.
- Keep `ENCRYPTION_SECRET` safe and do not change it. Guest passcodes and payment keys are encrypted with it.
- Razorpay is tested against a mock. Make a payment with a Razorpay test key before launch, then a small real one.
- Receipts show only Western letters. Names in other scripts appear as "?".
- Set `TRUST_PROXY` to the number of proxies in front of the API. If it is wrong, rate limits apply
  to the proxy instead of the user.
- Serve the dashboard and API from the same parent domain, such as `admin.example.com` and
  `api.example.com`. The refresh cookie is not sent across different sites.
- For MSG91, `MSG91_OTP_VARIABLE` must match the variable in your template exactly. The integration
  is tested against a mock, so send yourself a real code before launch.
