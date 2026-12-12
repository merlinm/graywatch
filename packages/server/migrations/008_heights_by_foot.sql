/*
 * Heights go from 5 ft squares to 1 ft cells, like the terrain. A scene's
 * snapshot keeps its heights as one code per cell (SceneState.heights);
 * here each 5 ft square of a stored snapshot is spread to the feet it
 * covers. Stored events stay as they were: the engine reads a
 * scene.heightPainted without `ft` as counting in 5 ft squares.
 */

CREATE FUNCTION gw.heights_by_foot(
  _heights TEXT,
  _width INT,
  _height INT) RETURNS TEXT AS
$$
DECLARE
  _cols INT := (_width + 4) / 5;
  _row TEXT;
  _out TEXT := '';
BEGIN
  IF length(_heights) = _width * _height
    OR length(_heights) <> _cols * ((_height + 4) / 5) THEN
    RETURN _heights;
  END IF;

  FOR _y IN 0 .. _height - 1 LOOP
    _row := '';
    FOR _x IN 0 .. _width - 1 LOOP
      _row := _row || substr(_heights, (_y / 5) * _cols + _x / 5 + 1, 1);
    END LOOP;
    _out := _out || _row;
  END LOOP;
  RETURN _out;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

UPDATE gw.scene s SET
  state = jsonb_set(s.state, '{heights}', to_jsonb(gw.heights_by_foot(
    s.state ->> 'heights',
    (s.state -> 'map' ->> 'width')::INT,
    (s.state -> 'map' ->> 'height')::INT)))
WHERE jsonb_typeof(s.state -> 'heights') = 'string';

DROP FUNCTION gw.heights_by_foot(TEXT, INT, INT);
