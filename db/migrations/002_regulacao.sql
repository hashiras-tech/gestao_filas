-- 002 — Regulação, SIGTAP oficial, prestadores, regiões, perfis (reunião 28/11/2026).
-- No Supabase os objetos ficam com o dono app_worker; localmente roda com o usuário da conexão.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

-- ---------- SIGTAP oficial (carregado por api/scripts/sigtap-import.ts) ----------
CREATE TABLE IF NOT EXISTS sigtap_grupo (codigo varchar(2) PRIMARY KEY, nome text NOT NULL);
CREATE TABLE IF NOT EXISTS sigtap_subgrupo (
  codigo varchar(4) PRIMARY KEY, grupo varchar(2) NOT NULL, nome text NOT NULL
);
ALTER TABLE sigtap
  ADD COLUMN IF NOT EXISTS grupo varchar(2),
  ADD COLUMN IF NOT EXISTS subgrupo varchar(4),
  ADD COLUMN IF NOT EXISTS forma varchar(6),
  ADD COLUMN IF NOT EXISTS instrumentos text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS competencia varchar(6),
  -- SIGTAP: ambulatorial = SA; hospitalar = SH + SP. `valor` = ambulatorial quando houver, senão hospitalar.
  ADD COLUMN IF NOT EXISTS valor_ambulatorial numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valor_hospitalar numeric(12,2) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS cid (codigo varchar(4) PRIMARY KEY, nome text NOT NULL);
CREATE TABLE IF NOT EXISTS sigtap_cid (
  procedimento varchar(10) NOT NULL, cid varchar(4) NOT NULL, principal boolean NOT NULL DEFAULT false,
  PRIMARY KEY (procedimento, cid)
);
CREATE INDEX IF NOT EXISTS sigtap_cid_cid_idx ON sigtap_cid (cid);
CREATE INDEX IF NOT EXISTS sigtap_nome_idx ON sigtap USING gin (to_tsvector('portuguese', nome));

-- ---------- Regiões sanitárias e prestadores ----------
CREATE TABLE IF NOT EXISTS regiao_sanitaria (id serial PRIMARY KEY, nome text NOT NULL UNIQUE);
ALTER TABLE unidade_saude ADD COLUMN IF NOT EXISTS regiao_id int REFERENCES regiao_sanitaria(id);
CREATE TABLE IF NOT EXISTS prestador (
  id serial PRIMARY KEY, nome text NOT NULL, razao_social text, cnpj varchar(14) UNIQUE, servicos text
);

-- ---------- Limpeza do seed fictício (decisão: apagar já) ----------
TRUNCATE guia_historico, guia, paciente, anexo;
DELETE FROM procedimento;
DELETE FROM especialidade;
DELETE FROM unidade_saude;
DELETE FROM sigtap;
DELETE FROM usuario;

-- ---------- Guia: novo fluxo de regulação ----------
ALTER TABLE guia ALTER COLUMN prioridade DROP NOT NULL;
ALTER TABLE guia ALTER COLUMN status SET DEFAULT 'AGUARDANDO_ANALISE';
ALTER TABLE guia ALTER COLUMN status TYPE varchar(20);
ALTER TABLE guia ALTER COLUMN cid TYPE varchar(4);
ALTER TABLE guia
  ADD COLUMN IF NOT EXISTS origem varchar(7) NOT NULL DEFAULT 'DIGITAL',
  ADD COLUMN IF NOT EXISTS duplicada_de uuid REFERENCES guia(id),
  ADD COLUMN IF NOT EXISTS prestador_id int REFERENCES prestador(id),
  ADD COLUMN IF NOT EXISTS regulador varchar,
  ADD COLUMN IF NOT EXISTS regulado_em timestamptz,
  ADD COLUMN IF NOT EXISTS status_em timestamptz NOT NULL DEFAULT now();
ALTER TABLE guia DROP CONSTRAINT IF EXISTS guia_status_chk;
ALTER TABLE guia ADD CONSTRAINT guia_status_chk CHECK (status IN
  ('AGUARDANDO_ANALISE','AGUARDANDO_VAGA','AGENDADO','ENCERRADO','DEVOLVIDO','INDEFERIDO'));
ALTER TABLE guia DROP CONSTRAINT IF EXISTS guia_origem_chk;
ALTER TABLE guia ADD CONSTRAINT guia_origem_chk CHECK (origem IN ('ACERVO','DIGITAL'));
ALTER TABLE procedimento ALTER COLUMN sigtap_codigo SET NOT NULL;

CREATE TABLE IF NOT EXISTS guia_link (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), guia_id uuid NOT NULL REFERENCES guia(id) ON DELETE CASCADE,
  url text NOT NULL, descricao text, criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guia_link_guia_idx ON guia_link (guia_id);

ALTER TABLE guia_historico ALTER COLUMN status TYPE varchar(20);
ALTER TABLE guia_historico
  ADD COLUMN IF NOT EXISTS tipo varchar(10) NOT NULL DEFAULT 'STATUS',
  ADD COLUMN IF NOT EXISTS prioridade smallint,
  ADD COLUMN IF NOT EXISTS justificativa text;

-- ---------- Usuários: 4 perfis ----------
ALTER TABLE usuario ALTER COLUMN perfil TYPE varchar(10);
ALTER TABLE usuario
  ADD COLUMN IF NOT EXISTS unidade_id int REFERENCES unidade_saude(id),
  ADD COLUMN IF NOT EXISTS ultimo_acesso timestamptz,
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;
ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_perfil_chk;
ALTER TABLE usuario ADD CONSTRAINT usuario_perfil_chk CHECK (perfil IN ('DIGITADOR','REGULADOR','GESTOR','UBS'));

-- ---------- Parâmetros de alerta ----------
CREATE TABLE IF NOT EXISTS parametro (chave text PRIMARY KEY, valor text NOT NULL);
INSERT INTO parametro VALUES ('alerta_analise_dias','15'), ('alerta_pendencia_dias','15'), ('alerta_regulador_dias','7'),
  ('corte_acervo','2026-12-01')
ON CONFLICT (chave) DO NOTHING;

RESET ROLE;
-- Supabase: bloqueia a API pública (PostgREST) nas tabelas do sistema.
DO $$ DECLARE t text; BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP; END $$;
