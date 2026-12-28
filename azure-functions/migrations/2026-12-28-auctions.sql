-- Every Auctioneer drop and its outcome (community/data?type=auctions, type=auctionResults).
-- Written by the auctions collector (hourly). Kept forever.

CREATE TABLE IF NOT EXISTS auctions (
  auction_id     TEXT        PRIMARY KEY,
  type           TEXT        NOT NULL,          -- collectible | wearable | nft
  item           TEXT        NOT NULL,
  supply         INTEGER,
  sfl            DOUBLE PRECISION,              -- the bid's FLOWER, 0 when paid in items only
  ingredients    JSONB,                         -- what one bid step costs besides FLOWER
  chapter_limit  INTEGER,
  start_id       INTEGER,                       -- first token id of an nft drop
  start_at       TIMESTAMPTZ NOT NULL,
  end_at         TIMESTAMPTZ NOT NULL,
  first_seen     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auctions_item ON auctions (item, end_at);

CREATE TABLE IF NOT EXISTS auction_results (
  auction_id    TEXT        PRIMARY KEY REFERENCES auctions (auction_id),
  status        TEXT        NOT NULL,           -- complete | pending | unavailable
  participants  INTEGER,
  supply        INTEGER,
  leaderboard   JSONB,                          -- bids best to worst: rank, farmId, username, tickets, sfl, items, experience…
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT ON auctions, auction_results TO sfl_reader;
