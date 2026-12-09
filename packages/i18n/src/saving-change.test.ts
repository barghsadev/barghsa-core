import { expect, it } from 'vitest';
import { en, fa, tSavingChange } from './saving-change.js';

it('localizes saving customer and paid-address form feedback and exact retries', () => {
  const keys = Object.keys(en);
  expect(keys.sort()).toEqual(Object.keys(fa).sort());
  expect(keys).toEqual([
    'addressEmpty',
    'addressNoMatches',
    'addressSearch',
    'clearAddress',
    'clearHardware',
    'customerAddressHelp',
    'customerAddressInvalid',
    'customerBackToEditing',
    'customerChecking',
    'customerCurrentTotal',
    'customerEditingUnavailable',
    'customerForbidden',
    'customerHardwareHelp',
    'customerHardwareInvalid',
    'customerKeepAddress',
    'customerKeepHardware',
    'customerMissing',
    'customerPreviousSelection',
    'customerReload',
    'customerRetryCaptured',
    'customerReturnToReview',
    'customerReview',
    'customerRevisedSelection',
    'customerRevisedTotal',
    'customerUncertain',
    'customerUnchanged',
    'hardwareEmpty',
    'hardwareNoMatches',
    'hardwareSearch',
    'staffAddressHelp',
    'staffAddressInvalid',
    'staffAddressOutcome',
    'staffAddressReasonPrompt',
    'staffChecking',
    'staffChooseAddress',
    'staffCurrentAddress',
    'staffForbidden',
    'staffMissing',
    'staffReasonHelp',
    'staffReasonInvalid',
    'staffReplacementAddress',
    'staffRetryCaptured',
    'staffReviewAddressChange',
    'staffUncertain',
    'validationUnavailable',
  ]);
  for (const key of keys) {
    expect(tSavingChange(key, 'en')).not.toBe(key);
    expect(tSavingChange(key, 'fa')).not.toBe(key);
    expect(tSavingChange(key, 'en')).not.toBe(tSavingChange(key, 'fa'));
  }
  expect(tSavingChange('staffReasonInvalid', 'en')).toContain('1,000');
});
