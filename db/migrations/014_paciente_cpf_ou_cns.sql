-- 014: o paciente é identificado pelo CPF OU pelo CNS (basta um dos dois; regra da Regulação de 16/12/2026).
-- Guias do SUS muitas vezes trazem só o Cartão SUS. Antes o CPF era obrigatório até no banco.
-- Independe do nome das restrições: em produção a tabela foi criada com nomes gerados (IDX_...).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

ALTER TABLE paciente ALTER COLUMN cpf DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'paciente_cpf_ou_cns_chk') THEN
    ALTER TABLE paciente ADD CONSTRAINT paciente_cpf_ou_cns_chk CHECK (cpf IS NOT NULL OR cns IS NOT NULL);
  END IF;
END $$;

-- O CNS passa a identificar o paciente: não pode repetir (o CPF já era único).
CREATE UNIQUE INDEX IF NOT EXISTS paciente_cns_unico ON paciente (cns) WHERE cns IS NOT NULL;

RESET ROLE;
