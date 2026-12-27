import type { CompanyParts } from '../types/company';
import { request } from './researchRuns';

export type Company = [
  ticker: string,
  name: string,
  exchange: string,
  industry: string | null,
  headquarters: string | null,
  otherShareClasses: string[],
];

/** `request` gives null for a body cut off on the way, which must not pass for loaded data. */
async function whole<T>(path: string, name: string): Promise<T> {
  const body = await request<T | null>(path);
  if (!body) throw new Error(`The ${name} was cut off.`);
  return body;
}

/** The stored list of US-listed companies, the same for every user. */
export const listCompanies = () => whole<{ updated: string; companies: Company[] }>('/companies', 'company list');

/** One part of a company's page, read live from its source. */
export const getCompanyPart = <P extends keyof CompanyParts>(symbol: string, part: P) =>
  whole<CompanyParts[P]>(`/companies/${encodeURIComponent(symbol)}/${part}`, 'answer');
