/**
 * The company behind Mkan, as registered at RDB. The TIN is printed on purpose: renters can check it.
 * No imports — the site footers and the TikTok card scripts both load this file.
 */
export const COMPANY = { name: "Databayt Ltd", tin: "157332933" } as const;

export const COMPANY_LINE_EN = "Mkan is a product of {company} · TIN {tin}";

/** The line in a dictionary's words (`{company}` and `{tin}` filled in), or in English. */
export const companyLine = (template: string = COMPANY_LINE_EN): string =>
  template.replace("{company}", COMPANY.name).replace("{tin}", COMPANY.tin);
