-- 010 — Ajustes para o backend NestJS (backend/): índices da fila, ordem do histórico e rótulo de treino da IA.
-- Aditiva e idempotente (só cria índices/coluna e troca um DEFAULT): pode rodar com o Worker ainda em produção.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

-- Posição na fila (ROW_NUMBER por procedimento) só olha guias abertas: índice parcial na ordem da janela.
CREATE INDEX IF NOT EXISTS guia_fila_aberta_idx ON guia (procedimento_id, prioridade, data_entrada, criado_em, numero)
  WHERE status IN ('AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'DEVOLVIDO');
-- Escopo por unidade (todo usuário de UBS), ficha do paciente e filtros/série por data.
CREATE INDEX IF NOT EXISTS guia_unidade_idx ON guia (unidade_id);
CREATE INDEX IF NOT EXISTS guia_paciente_idx ON guia (paciente_id, procedimento_id);
CREATE INDEX IF NOT EXISTS guia_data_entrada_idx ON guia (data_entrada);

-- Eventos gravados na mesma transação tinham o mesmo now(): clock_timestamp() mantém a ordem real (ex.: PRIORIDADE antes de STATUS).
ALTER TABLE guia_historico ALTER COLUMN data SET DEFAULT clock_timestamp();

-- Rótulo de treino do leitor de IA: valores finais revisados pelo digitador (docs/ia-mcp-e-fine-tuning.md).
ALTER TABLE guia_rascunho ADD COLUMN IF NOT EXISTS dados_confirmados jsonb;

RESET ROLE;
