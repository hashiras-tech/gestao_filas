-- 012 — Tokens de integração: credencial de longa duração de um usuário para sistemas (ex.: Open WebUI -> MCP).
-- Só o hash SHA-256 é guardado. O token vale apenas para CONSULTAS (o backend recusa escrita) e pode ser revogado.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS token_integracao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id int NOT NULL REFERENCES usuario(id),
  nome text NOT NULL,
  prefixo varchar(16) NOT NULL,
  hash char(64) NOT NULL UNIQUE,
  criado_por int REFERENCES usuario(id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  ultimo_uso_em timestamptz,
  revogado_em timestamptz
);
CREATE INDEX IF NOT EXISTS token_integracao_usuario_idx ON token_integracao (usuario_id);
-- Sem políticas: nada exposto pela API REST do Supabase (anon/authenticated); só o backend (dono) acessa.
ALTER TABLE token_integracao ENABLE ROW LEVEL SECURITY;

RESET ROLE;
