/** Funcionalidades controladas pelo RBAC (tabela `permissao`, migration 004). */
export const PERMISSOES = [
  'painel.ver', 'alertas.ver', 'fila.ver', 'paciente.ver',
  'guia.cadastrar', 'guia.anexar', 'guia.reenviar', 'guia.regular', 'guia.agendar',
  'relatorio.exportar', 'financeiro.ver', 'financeiro.editar', 'sigtap.ver', 'catalogo.gerenciar',
  'cadastro.gerenciar', 'parametro.gerenciar', 'usuario.gerenciar', 'papel.gerenciar', 'auditoria.ver',
  'escopo.unidade', 'mcp.usar',
] as const;

export type Permissao = (typeof PERMISSOES)[number];
