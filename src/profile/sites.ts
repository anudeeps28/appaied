import type { Settings, Site } from '../shared/index.ts';

const SITES: { site: Site; domain: string; risky: boolean }[] = [
  { site: 'LinkedIn', domain: 'linkedin.com', risky: true },
  { site: 'Indeed', domain: 'indeed.com', risky: true },
  { site: 'Greenhouse', domain: 'greenhouse.io', risky: false },
];

const find = (url: string): (typeof SITES)[number] | undefined => {
  const { hostname } = new URL(url);
  return SITES.find(({ domain }) => hostname === domain || hostname.endsWith(`.${domain}`));
};

export const siteOf = (url: string): Site => find(url)?.site ?? 'Company site';

/** LinkedIn and Indeed don't allow tools like this one, so they are only used once the person has accepted that risk. */
export const mayAutomate = (url: string, { riskAccepted }: Pick<Settings, 'riskAccepted'>): boolean => riskAccepted || !find(url)?.risky;
