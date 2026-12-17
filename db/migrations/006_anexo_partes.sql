-- 006: arquivos grandes (fotos de celular em alta qualidade) gravados em partes de 1 MB.
-- O pooler do Supabase encerra a conexão com instruções SQL muito grandes; em partes, cada INSERT fica pequeno.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

ALTER TABLE anexo ALTER COLUMN dados DROP NOT NULL;  -- NULL = conteúdo em anexo_parte
CREATE TABLE IF NOT EXISTS anexo_parte (
  anexo_id text NOT NULL REFERENCES anexo(id) ON DELETE CASCADE,
  ordem int NOT NULL,
  dados bytea NOT NULL,
  PRIMARY KEY (anexo_id, ordem)
);

RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  ALTER TABLE public.anexo_parte ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.anexo_parte FROM anon, authenticated;
END $$;
