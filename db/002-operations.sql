CREATE TABLE IF NOT EXISTS gv.notification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL CHECK (event IN ('enquiry-received','publishing-review','claim-assigned')),
  subject uuid NOT NULL,
  recipient_account uuid REFERENCES gv.account(id),
  attempts integer NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  finished_at timestamptz,
  result text NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','sent','unavailable')),
  UNIQUE NULLS NOT DISTINCT(event,subject,recipient_account)
);
CREATE INDEX IF NOT EXISTS gv_notification_due ON gv.notification (due_at) WHERE result='pending';

ALTER TABLE gv.recovery ADD COLUMN IF NOT EXISTS legal_hold boolean NOT NULL DEFAULT false;
ALTER TABLE gv.claim ADD COLUMN IF NOT EXISTS legal_hold boolean NOT NULL DEFAULT false;
ALTER TABLE gv.claim ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE gv.enquiry ADD COLUMN IF NOT EXISTS legal_hold boolean NOT NULL DEFAULT false;
ALTER TABLE gv.enquiry ADD COLUMN IF NOT EXISTS closed_at timestamptz;
