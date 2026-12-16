-- 005: sessões com expiração por inatividade, várias imagens por guia e captura de foto pelo celular (QR code).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

-- ---------- Sessões (controle no servidor: inatividade, logout, revogação) ----------
CREATE TABLE IF NOT EXISTS sessao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id int NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
  criada_em timestamptz NOT NULL DEFAULT now(),
  ultimo_uso timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,            -- limite absoluto (8h), independe de uso
  encerrada_em timestamptz,
  motivo varchar(20),                         -- LOGOUT, INATIVIDADE, REVOGADA
  ip text,
  agente text
);
CREATE INDEX IF NOT EXISTS sessao_usuario_idx ON sessao (usuario_id) WHERE encerrada_em IS NULL;

-- ---------- Anexos: metadados e várias imagens por guia ----------
ALTER TABLE anexo
  ADD COLUMN IF NOT EXISTS tamanho int,
  ADD COLUMN IF NOT EXISTS nome text,
  ADD COLUMN IF NOT EXISTS captura_id uuid;

CREATE TABLE IF NOT EXISTS guia_anexo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guia_id uuid NOT NULL REFERENCES guia(id) ON DELETE CASCADE,
  anexo_id text NOT NULL REFERENCES anexo(id),
  descricao text,
  origem varchar(10) NOT NULL DEFAULT 'UPLOAD',   -- UPLOAD (computador) ou CELULAR (captura por QR)
  usuario text,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guia_anexo_guia_idx ON guia_anexo (guia_id);
-- Anexo único antigo (guia.anexo_url) vira o primeiro item da lista.
INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem)
SELECT g.id, substr(g.anexo_url, 7), 'Guia digitalizada', 'UPLOAD' FROM guia g
WHERE g.anexo_url LIKE 'anexo:%' AND NOT EXISTS (SELECT 1 FROM guia_anexo ga WHERE ga.guia_id = g.id);

-- ---------- Captura pelo celular ----------
-- O computador abre uma captura; o celular envia fotos pelo link do QR (token de uso único, só o hash fica no banco).
CREATE TABLE IF NOT EXISTS captura (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  usuario_id int NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
  guia_id uuid REFERENCES guia(id) ON DELETE CASCADE,  -- nulo = captura para uma guia ainda em cadastro
  criada_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  max_arquivos int NOT NULL DEFAULT 10,
  encerrada_em timestamptz,
  ip_celular text
);

INSERT INTO parametro VALUES
  ('sessao_inatividade_min', '15'),
  ('captura_validade_min', '15'),
  ('anexo_max_mb', '15')
ON CONFLICT (chave) DO NOTHING;

RESET ROLE;
DO $$ DECLARE t text; BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  FOR t IN SELECT unnest(ARRAY['sessao','guia_anexo','captura']) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP; END $$;
