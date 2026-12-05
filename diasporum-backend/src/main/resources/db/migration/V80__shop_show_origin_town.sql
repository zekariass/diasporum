-- Sellers choose whether product pages name the town they dispatch from. The
-- town comes from the shipping address, which for an individual seller may be
-- their home, so it stays hidden until they turn this on.
ALTER TABLE shops ADD COLUMN show_origin_town boolean NOT NULL DEFAULT false;
