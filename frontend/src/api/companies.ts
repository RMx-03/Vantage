import { request } from './researchRuns';

export type Company = [
  ticker: string,
  name: string,
  exchange: string,
  industry: string | null,
  headquarters: string | null,
  otherShareClasses: string[],
];

/** The stored list of US-listed companies, the same for every user. */
export async function listCompanies(): Promise<{ updated: string; companies: Company[] }> {
  const list = await request<{ updated: string; companies: Company[] } | null>('/companies');
  // `request` gives null for a body cut off on the way, which must not pass for a loaded list.
  if (!list) throw new Error('The company list was cut off.');
  return list;
}
