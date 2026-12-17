BEGIN;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS code_acces TEXT,
  ADD COLUMN IF NOT EXISTS actif BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS configuration JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS actif BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS derniere_connexion TIMESTAMPTZ;

ALTER TABLE arretes
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS signature_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS date_signature TIMESTAMPTZ;

ALTER TABLE arretes DROP CONSTRAINT IF EXISTS arretes_statut_check;
ALTER TABLE arretes ADD CONSTRAINT arretes_statut_check
  CHECK (statut IN ('brouillon', 'en_relecture', 'valide', 'publie', 'modifie', 'abroge'));

ALTER TABLE references_permanentes DROP CONSTRAINT IF EXISTS references_permanentes_categorie_check;
ALTER TABLE references_permanentes ADD CONSTRAINT references_permanentes_categorie_check
  CHECK (categorie IN ('base_legale', 'delegation', 'circulation', 'stationnement'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_code_acces
  ON tenants (upper(code_acces)) WHERE code_acces IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_arretes_tenant_numero
  ON arretes (tenant_id, numero);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  lue BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_date
  ON notifications (tenant_id, user_id, created_at DESC);

-- National law is stored apart from municipality-maintained references.
-- Each change is appended as a new version; previous versions are retained.
CREATE TABLE IF NOT EXISTS national_texts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  latest_version_id UUID,
  last_checked_at TIMESTAMPTZ,
  UNIQUE (source, source_id)
);

CREATE TABLE IF NOT EXISTS national_text_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  text_id UUID NOT NULL REFERENCES national_texts(id) ON DELETE RESTRICT,
  version_label TEXT NOT NULL,
  content TEXT NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  effective_from DATE,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (text_id, content_sha256)
);

ALTER TABLE national_texts
  ADD CONSTRAINT national_texts_latest_version_fk
  FOREIGN KEY (latest_version_id) REFERENCES national_text_versions(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS arrete_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  arrete_id UUID NOT NULL REFERENCES arretes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  payload JSONB NOT NULL,
  content_sha256 CHAR(64) NOT NULL,
  signed_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, arrete_id, version_number)
);

-- A signed snapshot is append-only. Later legal-text updates cannot rewrite it.
CREATE OR REPLACE FUNCTION prevent_signed_snapshot_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Signed order versions are immutable';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_signed_arrete_version ON arrete_versions;
CREATE TRIGGER trg_immutable_signed_arrete_version
  BEFORE UPDATE OR DELETE ON arrete_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_signed_snapshot_mutation();

-- Tenant policies read a transaction-local tenant set by the API on every request.
DROP POLICY IF EXISTS tenant_isolation_users ON users;
CREATE POLICY tenant_isolation_users ON users
  USING (
    tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid
    OR lower(email) = current_setting('app.login_email', true)
  )
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_arretes ON arretes;
CREATE POLICY tenant_isolation_arretes ON arretes
  USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_references ON references_permanentes;
CREATE POLICY tenant_isolation_references ON references_permanentes
  USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_audit ON audit_log;
CREATE POLICY tenant_isolation_audit ON audit_log
  USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_notifications ON notifications;
CREATE POLICY tenant_isolation_notifications ON notifications
  USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE arrete_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_arrete_versions ON arrete_versions;
CREATE POLICY tenant_isolation_arrete_versions ON arrete_versions
  USING (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.current_tenant_id', true), '')::uuid);

COMMIT;
