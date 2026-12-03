import type { Locale } from '@barghsa/i18n';

const en = {
  attachedEvidenceCount: 'Evidence files attached',
  confirmApproval: 'Record the review so the customer can verify the new contact.',
  confirmRejection: 'Reject the recovery request and record the reviewer’s reason.',
  confirmSendCode: 'Send a verification code to the new contact below.',
  confirmApply:
    'Replace the login contact with the verified contact and sign the customer out of existing sessions.',
  confirmComplete: 'Record both notice references and close this recovery case.',
};

const fa: Record<keyof typeof en, string> = {
  attachedEvidenceCount: 'تعداد مدارک پیوست',
  confirmApproval: 'یافته‌های بازبین ثبت می‌شود تا تأیید تماس جدید انجام شود.',
  confirmRejection: 'درخواست بازیابی رد می‌شود و دلیل بازبین در پرونده ثبت می‌شود.',
  confirmSendCode: 'کد تأیید برای تماس جدید زیر ارسال می‌شود.',
  confirmApply:
    'تماس تأییدشدهٔ جدید جایگزین تماس ورود قبلی می‌شود و مشتری از نشست‌های فعلی خارج خواهد شد.',
  confirmComplete: 'هر دو مرجع اطلاع‌رسانی ثبت می‌شوند و پرونده بسته می‌شود.',
};

export function staffRecoveryActionText(key: keyof typeof en, locale: Locale): string {
  return (locale === 'fa' ? fa : en)[key];
}
