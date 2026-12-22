/*
 * A new picture category, ground: floors, paths and other pictures that
 * repeat to cover an area.
 */

ALTER TABLE gw.account_image DROP CONSTRAINT account_image_category;
ALTER TABLE gw.account_image ADD CONSTRAINT account_image_category
  CHECK (category IN ('ground', 'furniture', 'containers', 'nature', 'structures', 'vehicles', 'dungeon', 'effects', 'other'));
