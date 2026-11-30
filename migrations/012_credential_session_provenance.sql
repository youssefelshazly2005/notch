-- Legacy role-picker sessions must never become authenticated account sessions,
-- even if created by an older deployment during the release transition.
ALTER TABLE auth_sessions ADD COLUMN authentication_method text NOT NULL DEFAULT 'demo'
 CHECK(authentication_method IN ('demo','password'));
