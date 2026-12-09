// Report preferences are scoped by the existing tenant/user Store. Only an
// explicitly applied, valid period drives screen, CSV and print output.
export function normalizeAccountingReportFilters(input = {}) {
  const date = value => {
    if (value === '' || value == null) return '';
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Fecha inválida.');
    const parsed = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error('Fecha inválida.');
    return value;
  };
  const from = date(input.from);
  const to = date(input.to);
  if (from && to && from > to) throw new Error('La fecha Desde no puede ser posterior a Hasta.');
  return { from, to, account: typeof input.account === 'string' ? input.account : '' };
}

export function appliedAccountingReportFilters(state, report) {
  try { return normalizeAccountingReportFilters(state?.accountingReportFilters?.[report] || {}); }
  catch { return normalizeAccountingReportFilters(); }
}
