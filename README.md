# December, Again

[🎄 Listen to December, Again](https://go.snowfm.workers.dev/)

Pick a Christmas station, watch the snow fall, and exchange anonymous letters with strangers. No account needed.

**Coming from X?** Open the link in any browser outside the X app to play music.

## Local development

Use Node.js 24 or newer.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The API runs on port 3001. Vite proxies API and Socket.IO requests there. The radio, soundtrack, favorites and postcard features work without a database or YouTube Data API key. When MONGODB_URI is unset, local development and npm start use an isolated D1 database in .wrangler/local-mailbox. Letters persist across restarts. No .env file is required. The local data is separate from the live Cloudflare mailbox. The fallback is disabled when NODE_ENV=production.

## Environment

- `PORT` sets the production HTTP port. Keep it at 3001 for the default local Vite proxy.
- `PUBLIC_URL` sets the public HTTPS origin used for canonical metadata, social preview URLs and the sitemap.
- `MONGODB_URI` is the Atlas connection string, including the target database. A standalone local MongoDB URI also works.
- `SESSION_SECRET` is a stable, randomly generated secret used to hash anonymous author identifiers.
- `MODERATOR_TOKEN` is a separate, randomly generated bearer token of at least 24 characters.
- `TRUST_PROXY` is the number of trusted reverse-proxy hops. Set this to match the host's topology so rate limits use the correct client address. The default is 0.
- `YOUTUBE_DATA_API_KEY` is optional and used by the catalogue import and validation script.

For Atlas, create a database user with read and write access to the application database, permit the app host to connect, and use the connection string and secret in your host's environment. Create independent secrets using your password manager or `openssl rand -hex 32`. The server creates the collection and indexes. Atlas project limits depend on the selected plan. YouTube Data API validation uses one videos request per batch of up to 50 IDs. Embedded playback needs public videos and is subject to YouTube availability, regional rights, browser playback restrictions and ads.

## Moderate the mailbox

Both backends use shared/moderation.js. Letters that pass the rules are approved immediately. Suspected spam or abuse waits for review. Clear contact details and markup are rejected. Review flagged letters through the protected moderation API. The recipient can report an approved letter, sending it back to the review list. The sender receives a deletion token kept on their device and can delete the submission from Saved letters. The database expires letters after 90 days. Device-local copies stay until the device owner removes them.

```sh
curl -fsS "$PUBLIC_URL/api/moderation" -H "Authorization: Bearer $MODERATOR_TOKEN"
curl -fsS -X PATCH "$PUBLIC_URL/api/moderation/$LETTER_ID" \
  -H "Authorization: Bearer $MODERATOR_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"status":"approved"}'
```

Use `{"status":"removed"}` to remove a letter from public distribution.

## Maintain the music catalogue

`frontend/catalogue.json` contains 375 distinct curated recordings across six stations. The original 300 entries retain their order, followed by 50 vintage songs interleaved with 25 instrumentals. `title-checked` means the submitted ID and title were compared against public YouTube listings. `embeddable` and `unavailable` are derived from Data API status; regional restrictions and runtime failures can still affect an embeddable track. The site excludes unavailable and unverified imports. A successful public oEmbed check confirms the recording returned embeddable metadata at check time. Playback can still vary with location, browser, and YouTube policy.

```sh
npm run catalogue
npm run catalogue -- --public /absolute/path/to/additions.json
```

Run the first command without flags or a key to check the catalogue schema and uniqueness. Pass `--public` to validate through YouTube’s public oEmbed endpoint without a key. Configure `YOUTUBE_DATA_API_KEY` to also fetch duration, publication status and country restrictions via the Data API. Additions are a JSON array containing `id` (the exact 11-character video ID), `title`, `artist`, `station`, `genre`, `era`, and `mood`. Valid station IDs are `classics`, `vintage`, `jazz`, `modern`, `silent`, and `lofi`. Review the returned YouTube titles and channels against the curated song titles and artists. The script atomically updates the catalogue only after successful validation.

## Production

```sh
npm ci
npm run build
npm start
```

Deploy the repository to a Node host that supports WebSockets and outbound connections to Atlas. Use `npm run build` as the build command and `npm start` as the start command. Set production environment variables on the host and configure HTTPS. Express serves the built website, assets, API and Socket.IO from one origin. Validate `/api/health` and configure a moderator before accepting public submissions.

On the Express server, the listener count and rate limiter use process memory. Run a single application instance. Multiple replicas require shared presence and rate-limit storage plus the appropriate Socket.IO adapter and load-balancer routing.

## Design and references

The illustrated storefront, direct play control and optional weather mood in [Deluxe Salon Music](https://deluxesalonmusic.in/) informed the interaction design. The winter artworks are original to this project. The portraits and desktop scene are optimized WebP files exported from generated art. The radio uses the [YouTube IFrame API](https://developers.google.com/youtube/iframe_api_reference) and preserves the visible embed. The ambient soundtrack is synthesized in the browser and plays in a separate mode. Catalogue research used the [SiriusXM Billboard Holiday Countdown](https://www.siriusxm.com/blog/billboard-holiday-countdown) and public YouTube video listings.


## Cloudflare production

Production runs on Cloudflare Workers with D1 storage. Apply the additive delivery index first with `npx wrangler d1 migrations apply december-again --remote`. Then `npm run deploy` builds and publishes the Worker and its SQLite Durable Object migration. Keep both rate limiter namespaces and the PRESENCE binding configured.

The Worker uses encrypted `SESSION_SECRET` and `MODERATOR_TOKEN` bindings. The owner’s local backup is `.production-secrets.json`, excluded from Git. Keep that file private and preserve the session secret across deployments.

Production presence uses WebSockets across 16 Durable Objects. Each counts unique browser IDs across tabs and publishes a summary every 30 seconds while occupied. Changes trigger an earlier update within the affected shard. The totals object ignores summaries older than 75 seconds. No listener heartbeats touch D1. Tabs opened before the upgrade need a refresh to reconnect. General API throttling runs per Cloudflare location, with independent D1 limits for submissions and reactions. Random delivery seeks from a random ID and wraps around, so eligible letters can have different selection probabilities.

For a local WebSocket check, run `npm run build:cloudflare`, `npx wrangler d1 migrations apply december-again --local`, then `npx wrangler dev --local --var SESSION_SECRET:local-only`. The disposable Express preview instead uses the legacy HTTP counter. The automated 10,000-visitor test simulates socket attachments and broadcasts, not network traffic. Verify plan quotas and load-test a staging deployment before planning for sustained peak traffic.

Letters retain the moderation API above and expire after 90 days, with hourly cleanup. Only flagged submissions require manual approval. Local Node development continues to use MongoDB and Socket.IO.

## Isolated preview and tests

Run `npm run preview:local` and open http://127.0.0.1:4176/ to try the Cloudflare build with a disposable local D1 mailbox. This preview needs no MongoDB or production secrets. Restarting the server clears test letters. Use separate browser profiles for two listeners. Each profile keeps its own preferences and saved letters.

Run `npm test` to check moderation, delivery, sharing, reports, presence and cleanup. Reported letters leave circulation immediately until a moderator approves them again. Drafts survive closing the composer within the current page and disappear on reload.
