CREATE SCHEMA IF NOT EXISTS gv;

CREATE TABLE IF NOT EXISTS gv.account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('invited','active','suspended','revoked')),
  invitation_expires timestamptz,
  sessions_after timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_activity timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS gv.content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('itineraries','agencies','gallery','services','pages','notices','fleet','careers','legal','navigation')),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  agency_id uuid REFERENCES gv.content(id),
  itinerary_id uuid REFERENCES gv.content(id),
  state text NOT NULL CHECK (state IN ('draft','review','approved','scheduled','published','unpublished','archived')),
  revision integer NOT NULL DEFAULT 1,
  draft jsonb NOT NULL,
  published jsonb,
  scheduled jsonb,
  scheduled_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(kind, slug),
  CHECK ((scheduled IS NULL) = (scheduled_at IS NULL))
);
CREATE INDEX IF NOT EXISTS gv_content_scope ON gv.content (kind, agency_id, itinerary_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS gv.content_revision (
  content_id uuid NOT NULL REFERENCES gv.content(id),
  revision integer NOT NULL,
  actor uuid REFERENCES gv.account(id),
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL,
  data jsonb NOT NULL,
  PRIMARY KEY(content_id, revision)
);

CREATE TABLE IF NOT EXISTS gv.assignment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES gv.account(id),
  bundle text NOT NULL CHECK (bundle IN ('technical','corporate','publisher','editor','agency-it','custodian','moderator','service-agent','viewer')),
  agency_id uuid REFERENCES gv.content(id),
  itinerary_id uuid REFERENCES gv.content(id),
  UNIQUE NULLS NOT DISTINCT(account_id, bundle, agency_id, itinerary_id),
  CHECK (bundle NOT IN ('technical','corporate') OR (agency_id IS NULL AND itinerary_id IS NULL))
);

CREATE TABLE IF NOT EXISTS gv.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor uuid REFERENCES gv.account(id),
  action text NOT NULL,
  subject uuid,
  agency_id uuid REFERENCES gv.content(id),
  itinerary_id uuid REFERENCES gv.content(id)
);
CREATE INDEX IF NOT EXISTS gv_audit_scope ON gv.audit (agency_id, itinerary_id, id DESC);
CREATE OR REPLACE FUNCTION gv.deny_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'immutable audit history';
END
$$;
DROP TRIGGER IF EXISTS immutable_audit ON gv.audit;
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON gv.audit
FOR EACH STATEMENT EXECUTE FUNCTION gv.deny_audit_change();

CREATE TABLE IF NOT EXISTS gv.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS gv.recovery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  category text NOT NULL,
  agency_id uuid NOT NULL REFERENCES gv.content(id),
  itinerary_id uuid REFERENCES gv.content(id),
  responsible uuid REFERENCES gv.account(id),
  pending_agency_id uuid REFERENCES gv.content(id),
  found_on date NOT NULL,
  custody text NOT NULL DEFAULT 'held' CHECK (custody IN ('held','transfer-pending','returned','closed','disposed')),
  verified boolean NOT NULL DEFAULT false,
  private_payload bytea,
  exact_lookup bytea,
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((custody = 'transfer-pending') = (pending_agency_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS gv_recovery_exact ON gv.recovery (category, exact_lookup);
CREATE INDEX IF NOT EXISTS gv_recovery_agency ON gv.recovery (agency_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS gv.claim (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  item_id uuid REFERENCES gv.recovery(id),
  agency_id uuid REFERENCES gv.content(id),
  itinerary_id uuid REFERENCES gv.content(id),
  assigned_to uuid REFERENCES gv.account(id),
  category text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','review','rejected','verified','returned','closed')),
  private_payload bytea,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS gv_claim_one_success ON gv.claim(item_id)
WHERE state IN ('verified','returned');

CREATE TABLE IF NOT EXISTS gv.private_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES gv.recovery(id),
  hash text NOT NULL,
  encrypted bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(item_id, hash)
);

CREATE TABLE IF NOT EXISTS gv.enquiry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  category text NOT NULL,
  agency_id uuid REFERENCES gv.content(id),
  assigned_to uuid REFERENCES gv.account(id),
  state text NOT NULL DEFAULT 'new' CHECK (state IN ('new','review','resolved','spam')),
  private_payload bytea,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS gv.correspondence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('claim','enquiry')),
  claim_id uuid REFERENCES gv.claim(id),
  enquiry_id uuid REFERENCES gv.enquiry(id),
  actor uuid NOT NULL REFERENCES gv.account(id),
  private_payload bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'claim' AND claim_id IS NOT NULL AND enquiry_id IS NULL)
      OR (kind = 'enquiry' AND enquiry_id IS NOT NULL AND claim_id IS NULL))
);
CREATE TABLE IF NOT EXISTS gv.request_receipt (
  purpose text NOT NULL,
  token_hash bytea NOT NULL,
  body_hash bytea NOT NULL,
  reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(purpose, token_hash)
);
CREATE TABLE IF NOT EXISTS gv.public_rate (
  bucket bytea NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL,
  PRIMARY KEY(bucket, window_start)
);
CREATE TABLE IF NOT EXISTS gv.media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id uuid REFERENCES gv.content(id),
  sha256 text NOT NULL,
  url text NOT NULL,
  thumb_url text NOT NULL,
  width integer,
  height integer,
  image_bytes bytea,
  thumb_bytes bytea,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  archived_at timestamptz,
  UNIQUE NULLS NOT DISTINCT(agency_id, sha256)
);
