export const NOTE_CATEGORIES = ['观点', '疑问', '摘录', '行动', '其他'] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];
export const isNoteCategory = (value: unknown): value is NoteCategory =>
  typeof value === 'string' && NOTE_CATEGORIES.some(category => category === value);
