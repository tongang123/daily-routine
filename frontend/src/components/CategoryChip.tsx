import { CATEGORY_LABEL } from '../lib/categories';
import type { Category } from '../types/api';

/** Category chip: a tinted pill with the category's dot so color is never the only cue. */
export function CategoryChip({ category }: { category: Category }) {
  return (
    <span className={`chip chip--tone tone-${category}`}>
      <span className="chip__dot" aria-hidden="true" />
      {CATEGORY_LABEL[category]}
    </span>
  );
}
