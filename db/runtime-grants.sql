-- Run as the migration owner after creating the intended LOGIN role.
-- Example: psql -v runtime_role=galaxie_app -f db/runtime-grants.sql
GRANT USAGE ON SCHEMA gv TO :"runtime_role";
GRANT SELECT,INSERT,UPDATE ON gv.account,gv.content,gv.settings,gv.recovery,gv.claim,gv.enquiry,gv.media TO :"runtime_role";
GRANT SELECT,INSERT,DELETE ON gv.assignment,gv.private_evidence,gv.correspondence,gv.request_receipt,gv.public_rate TO :"runtime_role";
GRANT UPDATE ON gv.public_rate TO :"runtime_role";
GRANT SELECT,INSERT ON gv.audit,gv.content_revision TO :"runtime_role";
GRANT SELECT,INSERT,UPDATE ON gv.notification TO :"runtime_role";
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA gv TO :"runtime_role";
