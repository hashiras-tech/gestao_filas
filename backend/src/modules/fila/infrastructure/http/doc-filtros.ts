import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';

const FILTROS: [string, string][] = [
  ['q', 'nome do paciente, nº da guia, ou CPF/CNS (prefixo, ≥3 dígitos)'],
  ['status', "lista separada por vírgula ou 'ABERTOS'"],
  ['procedimentoId', ''], ['especialidadeId', ''], ['tipo', 'CIRURGIA | CONSULTA | EXAME | OUTRO'],
  ['unidadeId', 'ignorado para papéis com escopo.unidade'], ['regiaoId', ''], ['prestadorId', ''],
  ['prioridade', "1..4 ou 'sem'"], ['cid', 'prefixo (ex.: H25)'], ['instrumento', 'AIH | APAC | BPA'],
  ['origem', 'ACERVO | DIGITAL'], ['dias', 'entrada nos últimos N dias'], ['de', 'AAAA-MM-DD'], ['ate', 'AAAA-MM-DD'],
  ['caixa', ''], ['idadeMin', ''], ['idadeMax', ''], ['esperaMin', 'dias mínimos de espera'],
  ['ordem', "'recentes' | 'situacao' | (padrão: procedimento e posição)"], ['page', ''], ['size', 'máx. 200'],
];

/** Documenta no Swagger os filtros aceitos pela listagem/exportação da fila. */
export const DocFiltrosDaFila = () =>
  applyDecorators(...FILTROS.map(([name, description]) => ApiQuery({ name, required: false, type: String, description })));
