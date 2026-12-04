-- 001 — Esquema base do protótipo (o que o TypeORM criava com synchronize). Idempotente.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SEQUENCE IF NOT EXISTS guia_numero_seq START 100000;

CREATE TABLE IF NOT EXISTS unidade_saude (id serial PRIMARY KEY, nome varchar NOT NULL, tipo varchar(10) NOT NULL);
CREATE TABLE IF NOT EXISTS especialidade (id serial PRIMARY KEY, nome varchar NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS sigtap (codigo varchar(10) PRIMARY KEY, nome varchar NOT NULL, valor numeric(12,2) NOT NULL);
CREATE TABLE IF NOT EXISTS procedimento (
  id serial PRIMARY KEY, nome varchar NOT NULL, tipo varchar(10) NOT NULL,
  especialidade_id int NOT NULL REFERENCES especialidade(id), sigtap_codigo varchar(10), valor numeric(12,2) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS paciente (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome varchar NOT NULL, cpf varchar(11) NOT NULL UNIQUE, cns varchar(15),
  nascimento date NOT NULL, telefone varchar, nome_mae varchar
);
CREATE INDEX IF NOT EXISTS paciente_cns_idx ON paciente (cns);
CREATE TABLE IF NOT EXISTS guia (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero varchar(20) NOT NULL UNIQUE,
  paciente_id uuid NOT NULL REFERENCES paciente(id), unidade_id int NOT NULL REFERENCES unidade_saude(id),
  procedimento_id int NOT NULL REFERENCES procedimento(id), cid varchar(6), prioridade smallint NOT NULL,
  data_solicitacao date NOT NULL, data_entrada date NOT NULL, status varchar(12) NOT NULL DEFAULT 'AGUARDANDO',
  medico varchar, caixa varchar(30), anexo_url varchar, criado_em timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guia_fila_idx ON guia (status, procedimento_id, prioridade, data_entrada);
CREATE TABLE IF NOT EXISTS guia_historico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), guia_id varchar NOT NULL, status varchar(12) NOT NULL,
  usuario varchar NOT NULL, observacao varchar, data timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guia_historico_guia_idx ON guia_historico (guia_id);
CREATE TABLE IF NOT EXISTS usuario (
  id serial PRIMARY KEY, login varchar NOT NULL UNIQUE, nome varchar NOT NULL, senha_hash varchar NOT NULL, perfil varchar(10) NOT NULL
);
CREATE TABLE IF NOT EXISTS orcamento (
  id int PRIMARY KEY, teto_mac numeric(14,2) NOT NULL, atencao_especializada numeric(14,2) NOT NULL,
  faec numeric(14,2) NOT NULL, comprometido numeric(14,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS anexo (id text PRIMARY KEY, mime text NOT NULL, dados bytea NOT NULL, criado_em timestamptz DEFAULT now());
INSERT INTO orcamento VALUES (1, 0, 0, 0, 0) ON CONFLICT (id) DO NOTHING;
