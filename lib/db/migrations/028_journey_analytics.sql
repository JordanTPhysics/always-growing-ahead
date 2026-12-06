-- Visit statistics. Live rows are deleted when a visit is finalised.
-- Daily tables have no session id and no exact timestamp.
-- Nothing here runs on a schedule. The app finalises idle visits from
-- ordinary requests and from the admin dashboard. With neither, rows wait.

CREATE TABLE IF NOT EXISTS journey_sessions (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_hash      CHAR(64) NOT NULL,
  segment           ENUM('guest','new_signup','account_holder') NOT NULL DEFAULT 'guest',
  locale            CHAR(3) NOT NULL,
  started_at        DATETIME(3) NOT NULL,
  last_activity_at  DATETIME(3) NOT NULL,
  expires_at        DATETIME(3) NOT NULL,
  signup_recorded   TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_journey_session_hash (session_hash),
  KEY idx_journey_sessions_activity (last_activity_at),
  KEY idx_journey_sessions_expires (expires_at)
);

CREATE TABLE IF NOT EXISTS journey_events (
  id           CHAR(36) NOT NULL,
  session_id   BIGINT UNSIGNED NOT NULL,
  event_type   ENUM('page_view','engaged','click','signup_completed') NOT NULL,
  page_key     VARCHAR(120) NULL,
  click_name   VARCHAR(64) NULL,
  event_at     DATETIME(3) NOT NULL,
  received_at  DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_journey_events_session (session_id, event_at),
  CONSTRAINT fk_journey_events_session
    FOREIGN KEY (session_id) REFERENCES journey_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS journey_daily_totals (
  day       DATE NOT NULL,
  locale    CHAR(3) NOT NULL,
  segment   ENUM('guest','new_signup','account_holder') NOT NULL,
  visits    INT UNSIGNED NOT NULL DEFAULT 0,
  bounces   INT UNSIGNED NOT NULL DEFAULT 0,
  signups   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, locale, segment)
);

CREATE TABLE IF NOT EXISTS journey_daily_journeys (
  day         DATE NOT NULL,
  locale      CHAR(3) NOT NULL,
  segment     ENUM('guest','new_signup','account_holder') NOT NULL,
  route_hash  CHAR(64) NOT NULL,
  route       VARCHAR(2048) NOT NULL,
  truncated   TINYINT(1) NOT NULL DEFAULT 0,
  visits      INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, locale, segment, route_hash)
);

CREATE TABLE IF NOT EXISTS journey_daily_pages (
  day       DATE NOT NULL,
  locale    CHAR(3) NOT NULL,
  segment   ENUM('guest','new_signup','account_holder') NOT NULL,
  page_key  VARCHAR(120) NOT NULL,
  views     INT UNSIGNED NOT NULL DEFAULT 0,
  visits    INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, locale, segment, page_key)
);

CREATE TABLE IF NOT EXISTS journey_daily_landings (
  day       DATE NOT NULL,
  locale    CHAR(3) NOT NULL,
  segment   ENUM('guest','new_signup','account_holder') NOT NULL,
  page_key  VARCHAR(120) NOT NULL,
  visits    INT UNSIGNED NOT NULL DEFAULT 0,
  bounces   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, locale, segment, page_key)
);

CREATE TABLE IF NOT EXISTS journey_daily_clicks (
  day       DATE NOT NULL,
  locale    CHAR(3) NOT NULL,
  segment   ENUM('guest','new_signup','account_holder') NOT NULL,
  page_key  VARCHAR(120) NOT NULL,
  element   VARCHAR(64) NOT NULL,
  clicks    INT UNSIGNED NOT NULL DEFAULT 0,
  visits    INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (day, locale, segment, page_key, element)
);

CREATE TABLE IF NOT EXISTS journey_maintenance (
  id                TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  last_finalised_at DATETIME(3) NULL
);

INSERT IGNORE INTO journey_maintenance (id, last_finalised_at) VALUES (1, NULL);
