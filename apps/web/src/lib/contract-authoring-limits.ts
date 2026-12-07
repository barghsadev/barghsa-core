export const contractContentMaxBytes = 65_536;
export const contractNoteMaxLength = 1000;
export const contractValueDescriptionMaxLength = 500;

const utf8 = new TextEncoder();

export function contractContentBytes(serializedContent: string) {
  return utf8.encode(serializedContent).length;
}
