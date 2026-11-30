-- A minimal global credential directory is needed before the tenant is known at login.
-- It is server-only; all educational data remains tenant scoped and protected by RLS.
CREATE TABLE login_accounts (
 email text PRIMARY KEY CHECK(email=lower(email)),
 tenant_id text NOT NULL,
 user_id text NOT NULL,
 password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,user_id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
CREATE TABLE login_limits (
 bucket text PRIMARY KEY,
 attempts integer NOT NULL DEFAULT 0,
 window_start timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE learner_profiles (
 tenant_id text NOT NULL,
 user_id text NOT NULL,
 version integer NOT NULL DEFAULT 1,
 preferences jsonb NOT NULL DEFAULT '{}',
 onboarded_at timestamptz,
 reset_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,user_id),
 FOREIGN KEY(tenant_id,user_id) REFERENCES users(tenant_id,id)
);
ALTER TABLE learner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON learner_profiles USING (tenant_id=current_setting('app.tenant_id',true)) WITH CHECK(tenant_id=current_setting('app.tenant_id',true));
