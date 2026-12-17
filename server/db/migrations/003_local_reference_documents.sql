ALTER TABLE references_permanentes
  ADD COLUMN IF NOT EXISTS texte_applicable TEXT,
  ADD COLUMN IF NOT EXISTS document JSONB;
