import { lookup } from './lookup.js';

export const contractIssuanceEn = {
  statedContractValue: 'Stated contract value',
  fixedContractValue: 'Fixed amount',
  fixedContractAmount: 'Fixed amount (IRR)',
  variableContractValue: 'Variable price',
  variableContractDescription: 'How the amount is determined',
  commercialValueNotice:
    'Enter only the value stated in the contract terms. An initial invoice is a payment, not the total contract value.',
  'prerequisite.signature': 'Signed copy',
  'prerequisite.initialPayment': 'Initial invoice payment',
  'prerequisite.serviceStart': 'Service start',
  'prerequisite.not_required': 'Not required',
  mandatoryRequirement: 'Required for this service',
};

export const contractIssuanceFa = {
  statedContractValue: 'ارزش مندرج در قرارداد',
  fixedContractValue: 'مبلغ ثابت',
  fixedContractAmount: 'مبلغ ثابت (ریال)',
  variableContractValue: 'قیمت متغیر',
  variableContractDescription: 'روش تعیین مبلغ',
  commercialValueNotice:
    'فقط ارزشی را وارد کنید که در متن قرارداد آمده است. صورتحساب اولیه یک پرداخت است، نه ارزش کل قرارداد.',
  'prerequisite.signature': 'نسخه امضاشده',
  'prerequisite.initialPayment': 'پرداخت صورتحساب اولیه',
  'prerequisite.serviceStart': 'شروع خدمت',
  'prerequisite.not_required': 'نیازی نیست',
  mandatoryRequirement: 'برای این خدمت الزامی است',
};

export function contractIssuanceText(key: string, locale: 'en' | 'fa') {
  return lookup(locale === 'fa' ? contractIssuanceFa : contractIssuanceEn, key) ?? key;
}
