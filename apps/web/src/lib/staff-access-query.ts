import { listChoice, listPage, parseListQuery, type ListQueryOptions } from './list-query.js';

const base: ListQueryOptions = {
  searchLimit: 0,
  filters: {},
  sortFields: [],
  defaultSort: '',
  pageSizes: [25],
  defaultPageSize: 25,
  pagination: 'page',
};
export const staffDirectoryQueryOptions = base;
export const roleComparisonQueryOptions: ListQueryOptions = {
  ...base,
  filters: {
    module: (value) =>
      typeof value === 'string' && /^[a-z][a-z0-9_-]{0,79}$/.test(value) ? value : '',
    differences: listChoice(['only']),
  },
};
export function staffDirectorySearch(raw: Record<string, unknown>): Record<string, unknown> {
  const page = listPage(raw.page);
  return page > 1 ? { page } : {};
}
export function staffAccountId(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw) ? raw : undefined;
}
export function roleComparisonSearch(raw: Record<string, unknown>): Record<string, unknown> {
  const { module, differences } = parseListQuery(raw, roleComparisonQueryOptions).filters;
  return { ...(module && { module }), ...(differences && { differences }) };
}
