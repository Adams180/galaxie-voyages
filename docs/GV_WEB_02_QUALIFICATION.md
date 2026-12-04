# GV-WEB-02 · source and qualification guide

## Data ownership

| Authority | Store |
| --- | --- |
| Named accounts, role bundles, site scopes and account audit | PostgreSQL schema `gv` |
| Auth.js users, revocable sessions and expiring email verification | Existing Redis integration |
| News articles, revisions, slug reservations, moderation and migration tombstones | Existing Redis integration |
| Structured content, immutable revision snapshots, bilingual public projections and settings | PostgreSQL schema `gv` |
| Last-good public projection cache | Redis, derived from PostgreSQL |
| Media catalogue and optimized published website image variants | PostgreSQL. Existing checked-in photos retain their URLs. Legacy newsroom media still uses public Blob. |
| Recovery records, claims, enquiries, correspondence and private evidence | PostgreSQL. Sensitive values and evidence use authenticated encryption. |
| Rate buckets, idempotency receipts and transactional notification queue | PostgreSQL for the new workflows. Existing newsroom and comment controls remain in Redis. |

The source branch starts from production commit `6c469627c5b75433364262eb719c453ee5364824`, tree `0a17f9a04f8b7ea655be8c9ea34a9f53f3d70995`. Production is assigned to Vercel deployment `dpl_CdScev9i1b1zuw5HAhRhYa3pcg3B` on `main`. The project had zero environment variables when inspected. The old modernization acceptance document describes historical development conditions.

## What to review

| Area | Runtime behavior |
| --- | --- |
| Administration | Named invitation and revocation flow, individual permission bundles, agency and itinerary scoping, verified email sign-in, recent-authentication checks, effective assignments and history. |
| Publishing | Structured editors, stable slugs, revision conflicts, private previews, approvals, scheduling, archival and restoration. Public pages read published projections. The newsroom retains its rich-text and moderation workflows. |
| Passenger information | Editable route and agency records, route details and scoped notices, central agency contacts and explicit unknown schedules. The migrated Yaoundé–Djoum route stays directional. |
| Lost and Found | Neutral public acknowledgement, protected exact matching, encrypted evidence, clear custody handover, verification, case history and retention controls. Real identity processing is gated by explicit configuration and approval. |
| Media and communications | Batched gallery uploads, optimization, ordering, reference checks, structured site sections and a scoped inbox. Transactional notices use a controlled outbox after mail is approved. |

Run `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm lint` and `pnpm build`. The public accessibility smoke uses `pnpm test:e2e`. Run `pnpm test:e2e:platform` with the Docker engine and a Playwright browser available. It starts disposable PostgreSQL and Redis, an isolated loopback application, a synthetic mail capture and a synthetic scanner. Set `GV_EVIDENCE_DIR` outside the repository to retain screenshots.

Production mail and private scanner qualification require approved provider configuration and independent acceptance. Use a protected preview with its own PostgreSQL database, Redis keys, mail routing and media credentials. Limit Vercel preview variables to the intended branch. Check Vercel SSO and keep the production hostname assigned to the current release until acceptance. There is no application-owned Vercel cron schedule. If a qualified scheduler is available, it may POST the authenticated maintenance endpoint without exposing data.

## Security checks

| Boundary | Application control and review |
| --- | --- |
| Admission and replay | The form returns the same result for existing and unrecognized email addresses. Auth.js consumes each short-lived verification token atomically, checks session issuance against account revocation, and limits requests per eligible mailbox. The direct HTTP sign-in endpoint redirects to the controlled form. |
| Administrative rights | Server routes and actions resolve actual assignments. Database writes recheck active sessions and scopes inside the transaction. Technical bootstrap is out of band. Corporate administrators manage ordinary accounts. Recent sign-in is required for account administration and retention holds. |
| Request and presentation | Browser-facing origins are validated on public JSON mutations. Managed redirects and fields use typed allowlists. Structured fields are rendered as text, while newsroom HTML uses server sanitization. Dynamic administrative pages and file responses use private access, and private records are absent from the sitemap. |
| Case privacy and files | Exact lookup uses keyed digests. Public matched and unmatched submissions return the same fields. File signatures and content are checked before optimization. Private evidence uses an authenticated scanner, encrypted storage, scope checks and retrieval auditing. |
| Integrity and observability | Publisher and custody transitions use revision checks, transactions and immutable audit records. Public form receipts support retries without duplicate records. Review test logs and screenshots using synthetic records. Restore secrets through the infrastructure owner. |

Source and browser evidence use disposable services. A protected Vercel deployment can be verified without configured providers. Live email delivery, private scanner behavior, authenticated hosted workflows, production migration and identity processing each require independent acceptance.

## Identity and hosting

Email links prove possession of the approved mailbox. They provide one authentication factor. Sensitive changes require recent sign-in. Future passkey or corporate identity-provider support should map the verified identity to an existing named account and preserve the PostgreSQL scope checks. Any Entra ID integration would need management approval and configured tenant binding. The current workflow accepts approved existing email identities.

PostgreSQL requires backed-up schema migrations, encrypted recovery data, separate migration and runtime users, TLS certificate verification and tested backup restore. Redis remains a required dependency for sign-in and newsroom availability. Monitor mail and scanning separately. Keep storage, credentials and synthetic records isolated by environment. See the operating and privacy guides for cutover and incident recovery.
