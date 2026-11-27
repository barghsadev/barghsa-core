export const ELECTRICITY_CORRECTION_ADDRESS_LIMIT = 500;
export const ELECTRICITY_CORRECTION_NOTE_LIMIT = 1000;

export function electricityCorrectionTextLimit(name: string) {
  if (name === 'fullAddress') return ELECTRICITY_CORRECTION_ADDRESS_LIMIT;
  if (name === 'responseNote') return ELECTRICITY_CORRECTION_NOTE_LIMIT;
  return undefined;
}
