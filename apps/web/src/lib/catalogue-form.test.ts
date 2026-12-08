import { expect, it } from 'vitest';
import {
  catalogueInteger,
  cataloguePrice,
  productDefaults,
  productDraftDiffers,
  mergeProductDraft,
  priceDefaults,
  categoryOptions,
  detailBasis,
  validDetail,
  validProducts,
  matchesProductReceipt,
  matchesPriceReceipt,
} from './catalogue-form.js';
import { productFormSchema, priceFormSchema } from './catalogue-form-schemas.js';
import { catalogueDetail, catalogueProduct, hardwareId } from '../test/catalogue-fixtures.js';
const messages = {
  ...(Object.fromEntries(Object.keys(productDefaults).map((key) => [key, key])) as Record<
    keyof typeof productDefaults,
    string
  >),
  unavailableHardware: 'unavailableHardware',
};
const context = {
  type: 'saving_plan' as const,
  isNew: true,
  categories: [],
  hardwareIds: [hardwareId],
};
const draft = {
  ...productDefaults,
  titleFa: ' محصول ',
  titleEn: ' Product ',
  hardwareIds: [hardwareId],
  price: ' ۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳ ',
};
it('keeps authored product text and individual selections while adopting other saved edits', () => {
  const original = {
    ...productDefaults,
    categories: ['previous-category', 'unchanged-category'],
    hardwareIds: ['existing-meter', 'existing-sensor'],
  };
  const local = {
    ...original,
    titleFa: ' عنوان جدید ',
    categories: ['local-category', 'unchanged-category'],
    hardwareIds: ['existing-sensor', 'draft-meter'],
  };
  const saved = {
    ...original,
    titleEn: 'Saved title',
    categories: ['server-category', 'previous-category'],
    hardwareIds: ['existing-meter', 'existing-sensor', 'new-remote-device'],
  };
  expect(
    productDraftDiffers(original, { ...original, categories: [...original.categories].reverse() })
  ).toBe(false);
  expect(productDraftDiffers(original, local)).toBe(true);
  expect(mergeProductDraft(original, local, saved)).toEqual({
    ...saved,
    titleFa: local.titleFa,
    categories: ['server-category', 'local-category'],
    hardwareIds: ['existing-sensor', 'new-remote-device', 'draft-meter'],
  });
});

it('retains edited electricity bounds if a newer record switches off the range', () => {
  const original = { ...productDefaults, configureLimits: true, minKwh: '100', maxKwh: '600' };
  const local = { ...original, minKwh: ' ۲۵۰ ' };
  const saved = { ...productDefaults, titleEn: 'New saved title' };
  expect(mergeProductDraft(original, local, saved)).toEqual({ ...local, titleEn: saved.titleEn });
  expect(mergeProductDraft(original, local, { ...original, maxKwh: '800' })).toMatchObject({
    minKwh: local.minKwh,
    maxKwh: '800',
  });
});

it('keeps large localized integer amounts exact and accepts zero without decimal/exponent coercion', () => {
  expect(catalogueInteger(draft.price)).toBe('9007199254740993');
  expect(catalogueInteger('٠٠١٢٣')).toBe('123');
  expect(catalogueInteger('۰')).toBe('0');
  for (const invalid of ['', '-1', '1.2', '1e3', '1,000', '1000000000000000000'])
    expect(catalogueInteger(invalid)).toBeNull();
});
it('accepts grouped catalogue prices without changing whole-number limits', () => {
  expect(cataloguePrice('۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳')).toBe('9007199254740993');
  expect(cataloguePrice('1,250,000')).toBe('1250000');
  for (const invalid of ['1,25', '1.25', '1,000,000,000,000,000,000'])
    expect(cataloguePrice(invalid)).toBeNull();
});
it('validates bilingual title limits and descriptions without changing the raw draft', () => {
  const schema = productFormSchema(context, messages, cataloguePrice);
  expect(schema.safeParse({ ...draft, price: '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳' }).success).toBe(true);
  expect(schema.safeParse(draft).success).toBe(true);
  const result = schema.safeParse({
    ...draft,
    titleFa: ' ',
    titleEn: 'x'.repeat(301),
    descriptionEn: 'x'.repeat(4001),
  });
  expect(result.success).toBe(false);
  if (!result.success)
    expect(result.error.issues.map((issue) => issue.path[0])).toEqual([
      'titleFa',
      'titleEn',
      'descriptionEn',
    ]);
  expect(draft.price).toBe(' ۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳ ');
});
it('requires a positive initial hardware price without changing optional prices or edits', () => {
  const hardware = { ...context, type: 'hardware' as const };
  const create = productFormSchema(hardware, messages, cataloguePrice);
  for (const price of ['', '۰۰۰', '0', '-1', '1.5']) {
    const result = create.safeParse({ ...draft, price });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.map((issue) => issue.path)).toEqual([['price']]);
  }
  expect(create.safeParse({ ...draft, price: '۱٬۲۵۰٬۰۰۰' }).success).toBe(true);
  expect(
    productFormSchema({ ...hardware, isNew: false }, messages, cataloguePrice).safeParse({
      ...draft,
      price: '',
    }).success
  ).toBe(true);
  const optional = productFormSchema(context, messages, cataloguePrice);
  for (const price of ['', '۰']) expect(optional.safeParse({ ...draft, price }).success).toBe(true);
});
it.each([
  { hardwareIds: [], message: 'hardwareIds' },
  { hardwareIds: [hardwareId, hardwareId], message: 'hardwareIds' },
  { hardwareIds: [hardwareId, 'withdrawn'], message: 'unavailableHardware' },
  {
    hardwareIds: Array.from({ length: 101 }, (_, index) => String(index)),
    message: 'hardwareIds',
  },
])('explains invalid hardware selections ($message)', ({ hardwareIds, message }) => {
  const validated = productFormSchema(
    {
      ...context,
      hardwareIds: [...context.hardwareIds, ...hardwareIds.filter((id) => id !== 'withdrawn')],
    },
    messages,
    catalogueInteger
  ).safeParse({ ...draft, hardwareIds });
  expect(validated.success).toBe(false);
  if (!validated.success)
    expect(validated.error.issues).toMatchObject([{ path: ['hardwareIds'], message }]);
});
it('rejects unavailable categories and accepts the consultation category set', () => {
  const schema = productFormSchema(
    { ...context, type: 'consultation', categories: categoryOptions.consultation },
    messages,
    catalogueInteger
  );
  expect(
    schema.safeParse({ ...draft, categories: [categoryOptions.consultation[0]!] }).success
  ).toBe(true);
  expect(schema.safeParse({ ...draft, categories: ['thermal_electricity'] }).success).toBe(false);
});
it('compares exact electricity bounds and supports an unbounded maximum', () => {
  const schema = productFormSchema(
    { ...context, type: 'electricity', isNew: false },
    messages,
    catalogueInteger
  );
  const limits = {
    ...draft,
    configureLimits: true,
    minKwh: '9007199254740993',
    maxKwh: '9007199254740992',
  };
  const parsed = schema.safeParse(limits);
  expect(parsed.success).toBe(false);
  if (!parsed.success)
    expect(parsed.error.issues).toMatchObject([{ path: ['maxKwh'], message: 'maxKwh' }]);
  expect(schema.safeParse({ ...limits, maxKwh: '۰' }).success).toBe(true);
  expect(schema.safeParse({ ...limits, maxKwh: '' }).success).toBe(true);
  expect(schema.safeParse({ ...limits, minKwh: '' }).success).toBe(true);
  expect(schema.safeParse({ ...limits, minKwh: '', maxKwh: '' }).success).toBe(false);
  expect(schema.safeParse({ ...limits, minKwh: '0', maxKwh: '0' }).success).toBe(false);
  expect(schema.safeParse({ ...limits, configureLimits: false }).success).toBe(true);
});
it('scheduled price validation rejects missing dates, invalid time and nonexistent wall time', () => {
  const schema = priceFormSchema(
    { price: 'price', scheduled: 'scheduled', date: 'date', time: 'time' },
    cataloguePrice,
    () => null
  );
  expect(schema.safeParse({ ...priceDefaults, price: '۱۲۳' }).success).toBe(true);
  expect(schema.safeParse({ ...priceDefaults, price: '۱٬۲۳۴' }).success).toBe(true);
  for (const value of [
    { ...priceDefaults, price: '1', scheduled: true },
    { ...priceDefaults, price: '1', scheduled: true, date: '2026-03-08', time: '25:00' },
    { ...priceDefaults, price: '1', scheduled: true, date: '2026-03-08', time: '02:30' },
  ])
    expect(schema.safeParse(value).success).toBe(false);
});
it('rejects malformed or wrong-type reads and retains only valid version windows', () => {
  expect(validProducts([catalogueProduct('hardware')], 'consultation')).toBe(false);
  expect(
    validDetail({
      ...catalogueDetail(),
      priceHistory: [
        { id: 'v', price: '1', effectiveFrom: '2026-01-02', effectiveUntil: '2026-01-01' },
      ],
    })
  ).toBe(false);
  expect(validDetail(catalogueDetail())).toBe(true);
});
it('ignores audit timestamps and ordering but detects changes to rules, selections and financial versions', () => {
  const value = catalogueDetail('saving_plan');
  const refs = { greenModes: ['a', 'b'], vatOverride: false };
  const config = { hardwareIds: [hardwareId], preventActiveDuplicates: true };
  const basis = detailBasis(value, refs, config);
  expect(
    detailBasis(
      { ...value, updatedAt: 'later' } as typeof value,
      { ...refs, greenModes: ['b', 'a'] },
      config
    )
  ).toBe(basis);
  expect(detailBasis(value, { ...refs, vatOverride: true }, config)).not.toBe(basis);
  expect(detailBasis(value, refs, { ...config, hardwareIds: [] })).not.toBe(basis);
});
it('accepts a persisted saving-plan receipt and rejects dropped selections or changed product identity', () => {
  const selected = catalogueDetail('saving_plan');
  const body = {
    title: selected.title,
    description: selected.description,
    categories: [],
    hardwareIds: [hardwareId],
  };
  const receipt = { ...selected, hardwareIds: [hardwareId] };
  expect(matchesProductReceipt(body, receipt, selected, 'saving_plan')).toBe(true);
  expect(matchesProductReceipt(body, selected, selected, 'saving_plan')).toBe(false);
  expect(
    matchesProductReceipt(body, { ...receipt, hardwareIds: [] }, selected, 'saving_plan')
  ).toBe(false);
  expect(matchesProductReceipt(body, { ...receipt, id: 'wrong' }, selected, 'saving_plan')).toBe(
    false
  );
});
it('creation acknowledgement must match initial exact price and inactive status', () => {
  const body = {
    title: { fa: 'محصول', en: 'Product' },
    description: { fa: '', en: '' },
    categories: [],
    price: '9007199254740993',
    status: 'inactive',
  };
  const receipt = { ...catalogueDetail(), ...body };
  expect(matchesProductReceipt(body, receipt, null, 'consultation')).toBe(true);
  expect(
    matchesProductReceipt(body, { ...receipt, price: '9007199254740992' }, null, 'consultation')
  ).toBe(false);
  expect(matchesProductReceipt(body, { ...receipt, status: 'active' }, null, 'consultation')).toBe(
    false
  );
});
it('accepts future price history without requiring the legacy price cache to change and permits identical-price no-ops', () => {
  const selected = catalogueDetail();
  const version = {
    id: 'v1',
    price: '9007199254740993',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    effectiveUntil: null,
  };
  const body = { price: version.price, effectiveFrom: version.effectiveFrom };
  const receipt = { ...selected, priceHistory: [version] };
  expect(matchesPriceReceipt(body, receipt, selected)).toBe(true);
  expect(
    matchesPriceReceipt(
      body,
      { ...receipt, priceHistory: [{ ...version, effectiveFrom: '2026-12-01T00:00:00Z' }] },
      selected
    )
  ).toBe(false);
  expect(
    matchesPriceReceipt({ ...body, effectiveFrom: '2026-12-01T00:00:00Z' }, receipt, receipt)
  ).toBe(true);
  expect(
    matchesPriceReceipt(body, { ...receipt, priceHistory: [{ ...version, price: '1' }] }, selected)
  ).toBe(false);
});
