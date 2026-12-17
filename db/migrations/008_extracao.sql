-- 008: leitura de guias por IA (Gemma local na DGX Spark) com revisão humana obrigatória.
-- Fluxo: o Worker grava o arquivo em `anexo` + `guia_rascunho` (PENDENTE); o extrator na DGX conecta de saída,
-- pega o próximo pendente, lê com o modelo e grava `dados` (EXTRAIDO) ou `erro` (FALHA). Um digitador confere e
-- confirma; só então a guia entra na fila (criarGuia). O extrator nunca cria guia.

-- Role do extrator (sem senha aqui: definir no Supabase com ALTER ROLE app_extrator PASSWORD '...').
-- Não recebe acesso a tabelas: só EXECUTE nas funções extrator_* abaixo.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_extrator') THEN
    CREATE ROLE app_extrator LOGIN NOINHERIT;
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS guia_rascunho (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id uuid,
  anexo_id text NOT NULL REFERENCES anexo(id),
  nome_arquivo text,
  caixa varchar(30),
  status varchar(12) NOT NULL DEFAULT 'PENDENTE'
    CONSTRAINT guia_rascunho_status_chk CHECK (status IN ('PENDENTE','PROCESSANDO','EXTRAIDO','FALHA','CONFIRMADO','DESCARTADO')),
  tentativas smallint NOT NULL DEFAULT 0,
  iniciado_em timestamptz,
  processado_em timestamptz,
  dados jsonb,
  modelo text,
  erro text,
  criado_por int REFERENCES usuario(id),
  criado_em timestamptz NOT NULL DEFAULT now(),
  confirmado_por int REFERENCES usuario(id),
  confirmado_em timestamptz,
  guia_id uuid REFERENCES guia(id)
);
CREATE INDEX IF NOT EXISTS guia_rascunho_fila_idx ON guia_rascunho (criado_em) WHERE status IN ('PENDENTE','PROCESSANDO');
CREATE INDEX IF NOT EXISTS guia_rascunho_lote_idx ON guia_rascunho (lote_id, criado_em);
CREATE INDEX IF NOT EXISTS guia_rascunho_revisao_idx ON guia_rascunho (criado_em) WHERE status IN ('EXTRAIDO','FALHA');

-- Batimento do extrator: a tela mostra "leitor IA offline" quando fica velho.
CREATE TABLE IF NOT EXISTS extrator_estado (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  visto_em timestamptz,
  modelo text
);
INSERT INTO extrator_estado (id) VALUES (1) ON CONFLICT DO NOTHING;

-- ---------- API do extrator (SECURITY DEFINER: roda como dono das tabelas) ----------

/** Pega o próximo rascunho (ou um travado há mais de 10 min) e marca o batimento. */
CREATE OR REPLACE FUNCTION extrator_pegar(p_modelo text, p_max_tentativas int DEFAULT 3)
RETURNS TABLE (id uuid, mime text, dados bytea, nome_arquivo text, tentativas smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE r_id uuid;
BEGIN
  UPDATE extrator_estado e SET visto_em = now(), modelo = p_modelo WHERE e.id = 1;
  -- Esgotou as tentativas: vira FALHA (vai para digitação manual).
  UPDATE guia_rascunho g SET status = 'FALHA', processado_em = now(),
    erro = COALESCE(g.erro, 'Leitura interrompida várias vezes')
  WHERE g.status = 'PROCESSANDO' AND g.iniciado_em < now() - interval '10 minutes' AND g.tentativas >= p_max_tentativas;

  SELECT g.id INTO r_id FROM guia_rascunho g
  WHERE g.status = 'PENDENTE' OR (g.status = 'PROCESSANDO' AND g.iniciado_em < now() - interval '10 minutes')
  ORDER BY g.criado_em LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF r_id IS NULL THEN RETURN; END IF;

  UPDATE guia_rascunho g SET status = 'PROCESSANDO', iniciado_em = now(), tentativas = g.tentativas + 1 WHERE g.id = r_id;
  RETURN QUERY SELECT g.id, a.mime, a.dados, g.nome_arquivo, g.tentativas
    FROM guia_rascunho g JOIN anexo a ON a.id = g.anexo_id WHERE g.id = r_id;
END $$;

/** Grava o resultado. Só vale se o rascunho ainda estiver PROCESSANDO (o digitador pode ter confirmado antes). */
CREATE OR REPLACE FUNCTION extrator_concluir(p_id uuid, p_status text, p_dados jsonb, p_modelo text, p_erro text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_status NOT IN ('EXTRAIDO', 'FALHA', 'PENDENTE') THEN RAISE EXCEPTION 'status inválido: %', p_status; END IF;
  UPDATE guia_rascunho SET status = p_status, dados = COALESCE(p_dados, dados), modelo = p_modelo,
    erro = left(p_erro, 500), processado_em = CASE WHEN p_status = 'PENDENTE' THEN NULL ELSE now() END
  WHERE id = p_id AND status = 'PROCESSANDO';
  RETURN FOUND;
END $$;

/** Batimento enquanto o extrator está ocupado lendo (a cada 30 s). */
CREATE OR REPLACE FUNCTION extrator_batimento(p_modelo text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE extrator_estado SET visto_em = now(), modelo = p_modelo WHERE id = 1;
$$;

/** Catálogo para o extrator casar o que leu com os ids do sistema; CIDs conferidos sob demanda. */
CREATE OR REPLACE FUNCTION extrator_catalogo(p_cids text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'unidades', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'nome', nome)) FROM unidade_saude), '[]'),
    'procedimentos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'sigtapCodigo', sigtap_codigo,
      'especialidadeId', especialidade_id)) FROM procedimento), '[]'),
    'cids', COALESCE((SELECT jsonb_agg(codigo ORDER BY codigo) FROM cid
      WHERE codigo = ANY (p_cids) OR left(codigo, 3) = ANY (p_cids)), '[]'));
$$;

REVOKE ALL ON FUNCTION extrator_pegar(text, int), extrator_concluir(uuid, text, jsonb, text, text), extrator_catalogo(text[]),
  extrator_batimento(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION extrator_pegar(text, int), extrator_concluir(uuid, text, jsonb, text, text), extrator_catalogo(text[]),
  extrator_batimento(text)
  TO app_extrator;

RESET ROLE;
GRANT USAGE ON SCHEMA public TO app_extrator;
DO $$ DECLARE t text; BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  FOR t IN SELECT unnest(ARRAY['guia_rascunho','extrator_estado']) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP;
  REVOKE ALL ON FUNCTION extrator_pegar(text, int), extrator_concluir(uuid, text, jsonb, text, text), extrator_catalogo(text[]),
  extrator_batimento(text)
    FROM anon, authenticated;
END $$;
