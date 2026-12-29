import type { Category } from '../types/api';

export const CATEGORIES: readonly Category[] = ['study', 'work', 'todo', 'other'];

export const CATEGORY_LABEL: Record<Category, string> = {
  study: 'Study',
  work: 'Work',
  todo: 'To-do',
  other: 'Other',
};
