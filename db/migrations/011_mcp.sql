-- 011 — Acesso por MCP (Model Context Protocol): agentes de IA usando as ferramentas do sistema em nome do usuário.
-- Permissão própria (opt-in por papel). As ferramentas ainda exigem as permissões de cada funcionalidade.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

INSERT INTO permissao (codigo, grupo, nome, descricao) VALUES
  ('mcp.usar', 'Acesso', 'Usar assistente de IA (MCP)', 'Ferramentas do sistema para agentes de IA; cada chamada é auditada')
ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome, grupo = EXCLUDED.grupo, descricao = EXCLUDED.descricao;

INSERT INTO papel_permissao (papel_id, permissao)
SELECT p.id, 'mcp.usar' FROM papel p WHERE p.codigo IN ('GESTOR', 'REGULADOR')
ON CONFLICT DO NOTHING;

RESET ROLE;
