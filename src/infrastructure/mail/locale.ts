export type MailLocale = 'uk' | 'en'

/** An email is written in the language of the screen that requested it; Ukrainian by default. */
export const toMailLocale = (acceptLanguage?: string): MailLocale =>
  acceptLanguage?.trim().toLowerCase().startsWith('en') ? 'en' : 'uk'
