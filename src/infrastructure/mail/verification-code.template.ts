import { MailLocale } from './locale'

const templates: Record<MailLocale, (code: string) => { subject: string; text: string }> = {
  uk: (code) => ({
    subject: 'Код підтвердження Finora',
    text: [
      `Ваш код підтвердження: ${code}`,
      '',
      'Код дійсний 15 хвилин. Якщо ви не реєструвалися у Finora, проігноруйте цей лист.',
    ].join('\n'),
  }),
  en: (code) => ({
    subject: 'Your Finora confirmation code',
    text: [
      `Your confirmation code: ${code}`,
      '',
      'The code is valid for 15 minutes. If you did not sign up for Finora, ignore this email.',
    ].join('\n'),
  }),
}

export const verificationCodeEmail = (
  locale: MailLocale,
  code: string,
): { subject: string; text: string } => templates[locale](code)
