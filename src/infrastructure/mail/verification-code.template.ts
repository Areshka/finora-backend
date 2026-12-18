import type { EmailCodePurpose } from '~/generated/prisma/client'

import { MailLocale } from './locale'

type Template = (code: string) => { subject: string; text: string }

const templates: Record<EmailCodePurpose, Record<MailLocale, Template>> = {
  EMAIL_VERIFICATION: {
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
  },
  PASSWORD_RECOVERY: {
    uk: (code) => ({
      subject: 'Відновлення пароля Finora',
      text: [
        `Ваш код відновлення пароля: ${code}`,
        '',
        'Код дійсний 15 хвилин. Якщо ви не відновлюєте пароль, проігноруйте цей лист: пароль не зміниться.',
      ].join('\n'),
    }),
    en: (code) => ({
      subject: 'Reset your Finora password',
      text: [
        `Your password recovery code: ${code}`,
        '',
        'The code is valid for 15 minutes. If you did not ask for it, ignore this email: your password stays the same.',
      ].join('\n'),
    }),
  },
}

export const verificationCodeEmail = (
  purpose: EmailCodePurpose,
  locale: MailLocale,
  code: string,
): { subject: string; text: string } => templates[purpose][locale](code)
