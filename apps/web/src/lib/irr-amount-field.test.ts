// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { normalizeIrrAmountField } from './irr-amount-field.js';

it('keeps the selected digits and selection direction when amounts lose grouping and spaces', () => {
  const input = document.createElement('input');
  input.value = ' ۱۲۳٬۴۵۶ ';
  input.setSelectionRange(3, 7, 'backward');

  expect(normalizeIrrAmountField(input)).toBe('123456');
  expect(input.value).toBe('123456');
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
    2,
    5,
    'backward',
  ]);
});

it('leaves malformed grouping available for correction and keeps the caret in place', () => {
  const input = document.createElement('input');
  input.value = '۱۲٬۵';
  input.setSelectionRange(3, 3);

  expect(normalizeIrrAmountField(input)).toBe('12٬5');
  expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3]);
});
