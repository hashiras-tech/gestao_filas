-- 007: leitura automática da guia por IA (servidor de IA local da equipe), a partir da foto enviada pelo celular.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS extracao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anexo_id text NOT NULL REFERENCES anexo(id) ON DELETE CASCADE,
  captura_id uuid REFERENCES captura(id) ON DELETE SET NULL,
  usuario_id int REFERENCES usuario(id) ON DELETE SET NULL,
  -- PENDENTE: aguardando envio/coleta · ENVIADA: com a IA · CONCLUIDA · ERRO (tentativas esgotadas ou IA recusou)
  status varchar(12) NOT NULL DEFAULT 'PENDENTE',
  tentativas int NOT NULL DEFAULT 0,
  callback_hash text,                 -- hash do token de retorno (o token vai só para a IA)
  campos jsonb,                       -- resultado bruto da IA: {campo: {valor, confianca}}
  sugestao jsonb,                     -- resultado validado/normalizado pelo sistema (o que o front usa)
  modelo text,
  erro text,
  criada_em timestamptz NOT NULL DEFAULT now(),
  enviada_em timestamptz,
  concluida_em timestamptz,
  CONSTRAINT extracao_status_chk CHECK (status IN ('PENDENTE','ENVIADA','CONCLUIDA','ERRO'))
);
CREATE INDEX IF NOT EXISTS extracao_fila_idx ON extracao (status, criada_em) WHERE status IN ('PENDENTE','ENVIADA');
CREATE INDEX IF NOT EXISTS extracao_anexo_idx ON extracao (anexo_id);

INSERT INTO parametro VALUES ('ia_leitura_ativa', '1') ON CONFLICT (chave) DO NOTHING;

RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  ALTER TABLE public.extracao ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.extracao FROM anon, authenticated;
END $$;
