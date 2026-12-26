/** O lint anti-slop: a seção Qualidade do Inspector. */
export const lint = {
  groupQuality: 'Qualidade',
  summary: { one: '{count} problema · visível na revisão', other: '{count} problemas · visíveis na revisão' },
  summaryClean: 'sem problemas',
  summaryNone: 'ainda não verificado',
  noIssues: 'Sem problemas de lint — o design passa em todas as verificações.',
  notLinted: 'Ainda não verificado — a checagem roda após cada mudança no design.',
  issueSeverityError: 'Erro',
  issueSeverityWarning: 'Aviso',
  pickIssueTitle: 'Selecionar o elemento deste problema',
  engineStatic: 'verificado só pelo HTML (sem página renderizada)',
} as const
