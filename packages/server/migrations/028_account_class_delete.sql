/*
 * Takes an uploaded class off its owner's account. Characters keep the
 * snapshot they took. TRUE when there was such a class.
 */
CREATE OR REPLACE FUNCTION gw.account_class_delete(
  _account_id BIGINT,
  _class_key TEXT) RETURNS BOOLEAN AS
$$
BEGIN
  DELETE FROM gw.account_class k
  WHERE
    k.account_id = _account_id AND
    k.class_key = _class_key;
  RETURN FOUND;
END;
$$ LANGUAGE PLPGSQL;
