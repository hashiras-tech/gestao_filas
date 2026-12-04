-- 003: sincronização do catálogo com o web service SOAP do SIGTAP.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

-- valor_manual = o gestor fixou um valor próprio; a sincronização não sobrescreve.
ALTER TABLE procedimento
  ADD COLUMN IF NOT EXISTS valor_manual boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sigtap_sync_em timestamptz,
  ADD COLUMN IF NOT EXISTS sigtap_status varchar(20);

-- Resumo da última sincronização (JSON).
INSERT INTO parametro VALUES ('sigtap_ultima_sync', '{}') ON CONFLICT (chave) DO NOTHING;

RESET ROLE;
