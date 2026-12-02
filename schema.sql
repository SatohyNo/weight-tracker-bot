CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY,
    goal    TEXT NOT NULL DEFAULT 'maintain',
    kcal    INTEGER
);
CREATE TABLE IF NOT EXISTS weights (
    user_id INTEGER NOT NULL,
    day     TEXT NOT NULL,   -- YYYY-MM-DD, one weight per day
    kg      REAL NOT NULL,
    waist   REAL,            -- cm, optional
    PRIMARY KEY (user_id, day)
);
