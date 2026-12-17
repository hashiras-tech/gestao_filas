-- 013: o extrator passa a ler arquivos gravados em partes (anexo_parte, migration 006).
-- Desde a 006, `anexo.dados` fica NULL e o conteúdo vai em partes de 256 KB. Sem esta correção, o extrator
-- recebia `dados = NULL` para qualquer arquivo novo. A assinatura não muda, então os GRANTs da 008 continuam valendo.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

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
  RETURN QUERY SELECT g.id, a.mime,
      COALESCE(a.dados, (SELECT string_agg(p.dados, ''::bytea ORDER BY p.ordem) FROM anexo_parte p WHERE p.anexo_id = a.id)),
      g.nome_arquivo, g.tentativas
    FROM guia_rascunho g JOIN anexo a ON a.id = g.anexo_id WHERE g.id = r_id;
END $$;

RESET ROLE;
