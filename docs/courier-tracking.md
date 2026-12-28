# Galaxie Courier tracking

`/{fr,en}/suivi/` supports the opaque reference printed or supplied for a shipment or baggage group. A QR can prefill the form with a URL fragment, for example `/fr/suivi/#<opaque-reference>`. The browser removes the fragment after reading it, and submits the reference in a same-origin POST body. Commercial identifiers and operational QR payloads are refused.

The website calls the existing Central public endpoints with their current published schema. It forwards neither client headers nor private agency context. Responses are allowlisted to confirmed milestones and eligible baggage group counts. The UI shows the reported effective event time in the Africa/Douala timezone. Responses have no-store and no-referrer headers.

For controlled deployment, set `COURIER_TRACKING_CENTRAL_ORIGIN` to the approved HTTPS Central origin and supply `COURIER_TRACKING_RATE_KEY` as a protected random value of at least 32 characters. The website uses its existing Redis service for rate limits and fails closed if it cannot count requests. On Vercel, the server uses the Vercel-supplied client address. Other hosting environments use a shared bucket and do not accept arbitrary forwarding headers.

Leave `COURIER_TRACKING_ENABLED` unset until the site proxy and Central publication consent have passed an authorized joined test. Website availability and Central parcel and baggage publication are independently controlled. After the actual customer route is qualified, configure the approved base for new V3 receipt grants. Retain earlier printed references and original documents.
