/*
 * Classes an account uploaded (docs/class-format.md): the file as sent, the
 * class the engine made of it, and its report of what plays by itself and
 * what the GM rules on. Owner only: no one else lists, reads or plays them,
 * for only the owner answers for what they upload. Uploading a file with
 * the same id again makes a new version of it; a character keeps the
 * snapshot it took until its owner moves it up.
 */

CREATE TABLE gw.account_class (
  account_id BIGINT NOT NULL REFERENCES gw.account ON DELETE CASCADE,
  class_key TEXT NOT NULL,
  version INT NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  file JSONB NOT NULL,
  def JSONB NOT NULL,
  report JSONB NOT NULL,
  uploaded TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, class_key),
  CONSTRAINT account_class_key CHECK (class_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(class_key) <= 40)
);

/*
 * Keeps an uploaded class: a new one, or a new version of one with the same
 * key (the same file again keeps its version). The version kept; NULL when
 * the account already has _max classes and this is another.
 */
CREATE OR REPLACE FUNCTION gw.account_class_put(
  _account_id BIGINT,
  _class_key TEXT,
  _name TEXT,
  _file JSONB,
  _def JSONB,
  _report JSONB,
  _max INT) RETURNS INT AS
$$
DECLARE
  _version INT;
BEGIN
  PERFORM 1
  FROM gw.account a
  WHERE a.account_id = _account_id
  FOR UPDATE;
  IF NOT EXISTS (
    SELECT 1
    FROM gw.account_class k
    WHERE
      k.account_id = _account_id AND
      k.class_key = _class_key) AND
    (
      SELECT count(*)
      FROM gw.account_class k
      WHERE k.account_id = _account_id) >= _max THEN
    RETURN NULL;
  END IF;
  INSERT INTO gw.account_class AS k (account_id, class_key, name, file, def, report)
  VALUES (_account_id, _class_key, _name, _file, _def, _report)
  ON CONFLICT (account_id, class_key) DO UPDATE SET
    version = k.version + CASE WHEN k.file = excluded.file AND k.def = excluded.def THEN 0 ELSE 1 END,
    name = excluded.name,
    file = excluded.file,
    def = excluded.def,
    report = excluded.report,
    uploaded = CASE WHEN k.file = excluded.file AND k.def = excluded.def THEN k.uploaded ELSE now() END
  RETURNING k.version INTO _version;
  RETURN _version;
END;
$$ LANGUAGE PLPGSQL;
