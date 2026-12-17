-- 009: referências para o extrator validar o que leu (só leitura, SECURITY DEFINER; app_extrator continua sem tabelas).
-- - extrator_referencias(): todos os códigos SIGTAP (com nome) e todos os CIDs — o extrator guarda em cache por horas.
-- - extrator_compat(procs): CIDs compatíveis com os procedimentos (sigtap_cid), para achar o CID mais provável.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_worker') AND current_user <> 'app_worker' THEN
    EXECUTE 'SET ROLE app_worker';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION extrator_referencias()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'sigtap', COALESCE((SELECT jsonb_agg(jsonb_build_array(codigo, nome) ORDER BY codigo) FROM sigtap), '[]'),
    'cids', COALESCE((SELECT jsonb_agg(codigo ORDER BY codigo) FROM cid), '[]'));
$$;

CREATE OR REPLACE FUNCTION extrator_compat(p_procs text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(DISTINCT cid), '[]') FROM sigtap_cid WHERE procedimento = ANY (p_procs);
$$;

REVOKE ALL ON FUNCTION extrator_referencias(), extrator_compat(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION extrator_referencias(), extrator_compat(text[]) TO app_extrator;

RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION extrator_referencias(), extrator_compat(text[]) FROM anon, authenticated;
  END IF;
END $$;
