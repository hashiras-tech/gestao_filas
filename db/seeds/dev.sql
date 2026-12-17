-- Carga de DESENVOLVIMENTO (nunca rodar em produção). Idempotente.
-- Pacientes fictícios (CPF/CNS gerados só para passar no dígito verificador). SIGTAP/CID: amostra real e pública.
-- Senha de todos os usuários de teste: senha123
-- docker compose exec -T db psql -U sus -d gestao_fila < db/seeds/dev.sql

BEGIN;

INSERT INTO sigtap_grupo (codigo, nome) VALUES
 ('01','Ações de promoção e prevenção em saúde'),('02','Procedimentos com finalidade diagnóstica'),('03','Procedimentos clínicos'),
 ('04','Procedimentos cirúrgicos'),('05','Transplantes de orgãos, tecidos e células'),('06','Medicamentos'),
 ('07','Órteses, próteses e materiais especiais'),('08','Ações complementares da atenção à saúde'),('09','Procedimentos para Ofertas de Cuidados Integrados')
ON CONFLICT DO NOTHING;
INSERT INTO sigtap_subgrupo (codigo, grupo, nome) VALUES
 ('0205','02','Diagnóstico por ultrasonografia'),('0301','03','Consultas / Atendimentos / Acompanhamentos'),
 ('0405','04','Cirurgia do aparelho da visão'),('0406','04','Cirurgia do aparelho circulatório'),
 ('0408','04','Cirurgia do sistema osteomuscular'),('0409','04','Cirurgia do aparelho geniturinário')
ON CONFLICT DO NOTHING;
INSERT INTO sigtap (codigo, nome, valor, grupo, subgrupo, instrumentos, valor_ambulatorial, valor_hospitalar, competencia) VALUES
 ('0205020046','ULTRASSONOGRAFIA DE ABDOMEN TOTAL',37.95,'02','0205','{BPA,AIH,APAC}',37.95,37.95,'202611'),
 ('0301010072','CONSULTA MEDICA EM ATENÇÃO ESPECIALIZADA',10,'03','0301','{BPA,APAC}',10,0,'202611'),
 ('0405030169','VITRECTOMIA POSTERIOR COM INFUSÃO DE PERFLUOCARBONO E ENDOLASER',4183.12,'04','0405','{AIH}',0,4183.12,'202611'),
 ('0405030177','VITRECTOMIA POSTERIOR COM INFUSÃO DE PERFLUOCARBONO/ÓLEO DE SILICONE/ENDOLASER',4701.84,'04','0405','{AIH}',0,4701.84,'202611'),
 ('0405050372','FACOEMULSIFICAÇÃO COM IMPLANTE DE LENTE INTRA-OCULAR DOBRAVEL',771.6,'04','0405','{AIH,APAC}',771.6,771.6,'202611'),
 ('0406020566','TRATAMENTO CIRURGICO DE VARIZES (BILATERAL)',833.48,'04','0406','{AIH}',0,833.48,'202611'),
 ('0408040076','ARTROPLASTIA DE REVISÃO OU RECONSTRUÇÃO DO QUADRIL',9616.56,'04','0408','{AIH}',0,9616.56,'202611'),
 ('0409030023','PROSTATECTOMIA SUPRAPÚBICA',1001.71,'04','0409','{AIH}',0,1001.71,'202611')
ON CONFLICT DO NOTHING;
INSERT INTO cid (codigo, nome) VALUES
 ('H25','Catarata senil'),('H259','Catarata senil não especificada'),('H33','Descolamentos e defeitos da retina'),
 ('H330','Descolamento da retina com defeito retiniano'),('H40','Glaucoma'),('I83','Varizes dos membros inferiores'),
 ('I839','Varizes dos membros inferiores sem úlcera ou inflamação'),('M16','Coxartrose (artrose do quadril)'),
 ('M169','Coxartrose não especificada'),('N40','Hiperplasia da próstata')
ON CONFLICT DO NOTHING;
INSERT INTO sigtap_cid (procedimento, cid) VALUES
 ('0405030169','H330'),('0405050372','H259'),('0406020566','I839'),('0409030023','N40')
ON CONFLICT DO NOTHING;

INSERT INTO regiao_sanitaria (nome) VALUES ('Região Norte'),('Região Sul') ON CONFLICT DO NOTHING;
INSERT INTO unidade_saude (nome, tipo, regiao_id)
SELECT v.nome, v.tipo, (SELECT id FROM regiao_sanitaria WHERE nome = v.regiao) FROM (VALUES
  ('UBS Justinópolis','UBS','Região Norte'),('UBS Centro','UBS','Região Sul'),('UPA Ribeirão das Neves','UPA','Região Sul'),
  ('Hospital São Judas','HOSPITAL','Região Norte')) v(nome, tipo, regiao)
WHERE NOT EXISTS (SELECT 1 FROM unidade_saude u WHERE u.nome = v.nome);
INSERT INTO prestador (nome, razao_social, cnpj, servicos)
VALUES ('Hospital de Olhos BH','Clínica Oftalmológica BH Ltda','11222333000181','Oftalmologia') ON CONFLICT DO NOTHING;

INSERT INTO especialidade (nome) VALUES ('Oftalmologia'),('Urologia'),('Cirurgia Vascular'),('Ortopedia'),('Clínica Geral')
ON CONFLICT DO NOTHING;
INSERT INTO procedimento (nome, tipo, especialidade_id, sigtap_codigo, valor)
SELECT v.nome, v.tipo, (SELECT id FROM especialidade WHERE nome = v.esp), v.codigo, s.valor
FROM (VALUES
  ('Vitrectomia posterior','CIRURGIA','Oftalmologia','0405030169'),
  ('Facoemulsificação (catarata)','CIRURGIA','Oftalmologia','0405050372'),
  ('Prostatectomia','CIRURGIA','Urologia','0409030023'),
  ('Cirurgia de varizes','CIRURGIA','Cirurgia Vascular','0406020566'),
  ('Revisão de artroplastia de quadril','CIRURGIA','Ortopedia','0408040076'),
  ('Consulta especializada','CONSULTA','Clínica Geral','0301010072'),
  ('Ultrassom de abdômen total','EXAME','Clínica Geral','0205020046')) v(nome, tipo, esp, codigo)
JOIN sigtap s ON s.codigo = v.codigo
WHERE NOT EXISTS (SELECT 1 FROM procedimento p WHERE p.sigtap_codigo = v.codigo);

-- Usuários de teste (um por papel). Senha: senha123
INSERT INTO usuario (login, nome, perfil, papel_id, unidade_id, senha_hash)
SELECT v.login, v.nome, v.papel, (SELECT id FROM papel WHERE codigo = v.papel),
  CASE WHEN v.papel = 'UBS' THEN (SELECT id FROM unidade_saude WHERE nome = 'UBS Justinópolis') END,
  crypt('senha123', gen_salt('bf', 10))
FROM (VALUES ('regulador','Dra. Ana Regula','REGULADOR'),('digitador','Carlos Digitador','DIGITADOR'),
             ('ubs','UBS Justinópolis (recepção)','UBS')) v(login, nome, papel)
ON CONFLICT (login) DO NOTHING;

-- Pacientes e guias fictícios
INSERT INTO paciente (nome, cpf, cns, nascimento, telefone, nome_mae) VALUES
 ('Maria Aparecida Teste','12345678909','702648139057318','1958-03-12','31999990001','Joana Teste'),
 ('João Batista Exemplo','98765432100','809153726405821','1949-07-30','31999990002','Rita Exemplo'),
 ('Antônia Ficticia Souza','24681357928',NULL,'1971-11-02','31999990003',NULL),
 ('Pedro Demonstração','13579246828','700000000000129','1965-01-20',NULL,'Lúcia Demo')
ON CONFLICT (cpf) DO NOTHING;

INSERT INTO guia (numero, paciente_id, unidade_id, procedimento_id, cid, prioridade, data_solicitacao, data_entrada, status, origem, regulador, regulado_em, medico, caixa)
SELECT 'GDEV-' || v.n, (SELECT id FROM paciente WHERE cpf = v.cpf), (SELECT id FROM unidade_saude WHERE nome = v.unidade),
  (SELECT id FROM procedimento WHERE sigtap_codigo = v.codigo), v.cid, v.prio, v.sol::date, v.ent::date, v.status,
  CASE WHEN v.ent::date < '2026-12-01' THEN 'ACERVO' ELSE 'DIGITAL' END,
  CASE WHEN v.prio IS NOT NULL THEN 'Dra. Ana Regula' END, CASE WHEN v.prio IS NOT NULL THEN now() END, 'Dr. Exemplo', 'CX-01'
FROM (VALUES
  ('000001','12345678909','UBS Justinópolis','0405030169','H330',NULL,'2026-12-01','2026-12-02','AGUARDANDO_ANALISE'),
  ('000002','98765432100','UBS Centro','0405050372','H259',2,'2026-10-10','2026-10-11','AGUARDANDO_VAGA'),
  ('000003','24681357928','UBS Justinópolis','0405050372','H259',1,'2026-11-20','2026-11-21','AGUARDANDO_VAGA'),
  ('000004','13579246828','UPA Ribeirão das Neves','0406020566','I839',3,'2026-09-01','2026-09-02','DEVOLVIDO'),
  ('000005','12345678909','UBS Justinópolis','0409030023','N40',NULL,'2026-12-10','2026-12-10','AGUARDANDO_ANALISE')
) v(n, cpf, unidade, codigo, cid, prio, sol, ent, status)
ON CONFLICT (numero) DO NOTHING;

INSERT INTO guia_historico (guia_id, status, usuario, observacao)
SELECT g.id::text, g.status, 'Carga de desenvolvimento', 'Guia de exemplo'
FROM guia g WHERE g.numero LIKE 'GDEV-%' AND NOT EXISTS (SELECT 1 FROM guia_historico h WHERE h.guia_id = g.id::text);

UPDATE orcamento SET teto_mac = 2500000, atencao_especializada = 800000, faec = 300000, comprometido = 450000
WHERE id = 1 AND teto_mac = 0;

-- Extrator local (leitura em lote e ponte do celular): senha da role só para o banco de desenvolvimento.
ALTER ROLE app_extrator LOGIN PASSWORD 'extrator-local';

COMMIT;
