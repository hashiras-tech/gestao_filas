-- 004: RBAC (papéis × permissões por funcionalidade) e auditoria de todas as movimentações.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

-- ---------- Catálogo de permissões (funcionalidades do sistema) ----------
CREATE TABLE IF NOT EXISTS permissao (
  codigo varchar(40) PRIMARY KEY, nome text NOT NULL, grupo text NOT NULL, descricao text
);
INSERT INTO permissao (codigo, grupo, nome, descricao) VALUES
  ('painel.ver',          'Painel',      'Ver painel',                     'Indicadores e gráficos do início'),
  ('alertas.ver',         'Painel',      'Ver alertas da gerência',        'Análises e pendências paradas, reguladores sem acesso'),
  ('fila.ver',            'Fila',        'Ver fila e encaminhamentos',     'Listas de guias e posição na fila'),
  ('paciente.ver',        'Fila',        'Ver ficha do paciente',          'Busca e ficha com dados pessoais (acesso auditado)'),
  ('guia.cadastrar',      'Guias',       'Digitalizar guia',               'Cadastrar paciente e guia, enviar anexo'),
  ('guia.anexar',         'Guias',       'Gerenciar links de exames',      'Adicionar e remover links externos'),
  ('guia.reenviar',       'Guias',       'Reenviar pendência',             'Devolvido → Aguardando análise'),
  ('guia.regular',        'Regulação',   'Regular (classificação de risco)', 'Definir prioridade, aprovar, devolver, indeferir'),
  ('guia.agendar',        'Regulação',   'Agendar e encerrar',             'Aguardando vaga → Agendado → Encerrado'),
  ('relatorio.exportar',  'Relatórios',  'Exportar relatórios',            'Baixar CSV com dados de pacientes (auditado)'),
  ('financeiro.ver',      'Financeiro',  'Ver gestão financeira',          'Demanda e simulador'),
  ('financeiro.editar',   'Financeiro',  'Editar orçamento',               'Teto MAC, FAEC, comprometido'),
  ('sigtap.ver',          'SIGTAP',      'Consultar SIGTAP',               'Tabela e conferência no web service oficial'),
  ('catalogo.gerenciar',  'SIGTAP',      'Gerenciar catálogo',             'Adicionar/editar procedimentos e sincronizar com o SIGTAP'),
  ('cadastro.gerenciar',  'Cadastros',   'Gerenciar cadastros',            'Unidades, regiões, prestadores, especialidades'),
  ('parametro.gerenciar', 'Cadastros',   'Gerenciar parâmetros',           'Prazos de alerta e data de corte do acervo'),
  ('usuario.gerenciar',   'Acesso',      'Gerenciar usuários',             'Criar, editar, desativar usuários'),
  ('papel.gerenciar',     'Acesso',      'Gerenciar papéis e permissões',  'RBAC'),
  ('auditoria.ver',       'Acesso',      'Ver auditoria',                  'Trilha de todas as movimentações'),
  ('escopo.unidade',      'Escopo',      'Restrito à própria unidade',     'Só enxerga guias da unidade do usuário (UBS)')
ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, grupo = EXCLUDED.grupo, descricao = EXCLUDED.descricao;

-- ---------- Papéis ----------
CREATE TABLE IF NOT EXISTS papel (
  id serial PRIMARY KEY, codigo varchar(30) NOT NULL UNIQUE, nome text NOT NULL, descricao text,
  sistema boolean NOT NULL DEFAULT false  -- papéis padrão: não podem ser excluídos
);
CREATE TABLE IF NOT EXISTS papel_permissao (
  papel_id int NOT NULL REFERENCES papel(id) ON DELETE CASCADE,
  permissao varchar(40) NOT NULL REFERENCES permissao(codigo) ON DELETE CASCADE,
  PRIMARY KEY (papel_id, permissao)
);
INSERT INTO papel (codigo, nome, descricao, sistema) VALUES
  ('DIGITADOR', 'Digitador', 'Digitaliza guias e acompanha a fila', true),
  ('REGULADOR', 'Regulador', 'Médico regulador: classificação de risco', true),
  ('GESTOR',    'Gerência de regulação', 'Gestão, cadastros, usuários e auditoria', true),
  ('UBS',       'Unidade de saúde', 'Consulta a posição das guias da própria unidade', true)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO papel_permissao (papel_id, permissao)
SELECT p.id, x.perm FROM papel p JOIN (VALUES
  ('DIGITADOR','painel.ver'),('DIGITADOR','fila.ver'),('DIGITADOR','paciente.ver'),('DIGITADOR','guia.cadastrar'),
  ('DIGITADOR','guia.anexar'),('DIGITADOR','guia.reenviar'),('DIGITADOR','relatorio.exportar'),('DIGITADOR','financeiro.ver'),
  ('DIGITADOR','sigtap.ver'),
  ('REGULADOR','painel.ver'),('REGULADOR','alertas.ver'),('REGULADOR','fila.ver'),('REGULADOR','paciente.ver'),
  ('REGULADOR','guia.anexar'),('REGULADOR','guia.regular'),('REGULADOR','guia.agendar'),('REGULADOR','relatorio.exportar'),
  ('REGULADOR','financeiro.ver'),('REGULADOR','sigtap.ver'),
  ('UBS','painel.ver'),('UBS','fila.ver'),('UBS','paciente.ver'),('UBS','escopo.unidade')
) AS x(papel, perm) ON x.papel = p.codigo
ON CONFLICT DO NOTHING;
-- Gerência: tudo, exceto regular (decisão clínica do regulador) e o escopo restrito.
INSERT INTO papel_permissao (papel_id, permissao)
SELECT p.id, pe.codigo FROM papel p CROSS JOIN permissao pe
WHERE p.codigo = 'GESTOR' AND pe.codigo NOT IN ('guia.regular', 'escopo.unidade')
ON CONFLICT DO NOTHING;

-- ---------- Usuário → papel ----------
ALTER TABLE usuario ADD COLUMN IF NOT EXISTS papel_id int REFERENCES papel(id);
UPDATE usuario u SET papel_id = p.id FROM papel p WHERE u.papel_id IS NULL AND p.codigo = u.perfil;
ALTER TABLE usuario DROP CONSTRAINT IF EXISTS usuario_perfil_chk;
ALTER TABLE usuario ALTER COLUMN perfil DROP NOT NULL;  -- legado; o papel manda
ALTER TABLE usuario ALTER COLUMN perfil TYPE varchar(30); -- cabe o código de qualquer papel

-- ---------- Auditoria (só inserção) ----------
CREATE TABLE IF NOT EXISTS auditoria (
  id bigserial PRIMARY KEY,
  em timestamptz NOT NULL DEFAULT now(),
  usuario_id int,
  usuario_nome text,
  acao varchar(30) NOT NULL,       -- CRIAR, ALTERAR, EXCLUIR, LOGIN, LOGIN_FALHA, VISUALIZAR, EXPORTAR, REGULAR, STATUS, SINCRONIZAR
  entidade varchar(40) NOT NULL,   -- guia, paciente, usuario, papel, unidade...
  entidade_id text,
  resumo text,
  antes jsonb,
  depois jsonb,
  ip text
);
CREATE INDEX IF NOT EXISTS auditoria_em_idx ON auditoria (em DESC);
CREATE INDEX IF NOT EXISTS auditoria_entidade_idx ON auditoria (entidade, entidade_id);
CREATE INDEX IF NOT EXISTS auditoria_usuario_idx ON auditoria (usuario_id, em DESC);

CREATE OR REPLACE FUNCTION auditoria_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Registros de auditoria não podem ser alterados nem excluídos'; END $$;
DROP TRIGGER IF EXISTS auditoria_sem_alteracao ON auditoria;
CREATE TRIGGER auditoria_sem_alteracao BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION auditoria_imutavel();
DROP TRIGGER IF EXISTS auditoria_sem_truncate ON auditoria;
CREATE TRIGGER auditoria_sem_truncate BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION auditoria_imutavel();

RESET ROLE;
DO $$ DECLARE t text; BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN RETURN; END IF;
  FOR t IN SELECT unnest(ARRAY['permissao','papel','papel_permissao','auditoria']) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
  END LOOP; END $$;
