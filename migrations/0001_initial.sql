CREATE TABLE IF NOT EXISTS system_runs (
  scheduled_at TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS market_snapshots (
  symbol TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  price_usd REAL NOT NULL CHECK(price_usd > 0),
  source TEXT NOT NULL,
  PRIMARY KEY(symbol, observed_at, source)
);
