/*
 * The token library is what ships in the code (the SRD monsters and any art
 * added with them), not something each GM keeps in the database. A GM's own
 * variations live on the map: copied and pasted there, with pictures that
 * belong to the campaign. Drops the per-account library from 003.
 */

DROP FUNCTION gw.library_token_delete(BIGINT, INT);
DROP FUNCTION gw.library_token_save(BIGINT, INT, TEXT, JSONB, INT);
DROP FUNCTION gw.asset_import(BIGINT, BIGINT, INT);
DROP FUNCTION gw.campaign_asset_import(BIGINT, BIGINT, INT);
DROP FUNCTION gw.asset_put(BIGINT, TEXT, BYTEA, TEXT);
DROP TABLE gw.library_token;
DROP TABLE gw.asset;
ALTER TABLE gw.account
  DROP COLUMN next_asset_id,
  DROP COLUMN next_token_id;
