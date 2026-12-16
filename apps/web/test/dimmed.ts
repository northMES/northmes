// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/**
 * Whether one of the element's `opacity-50` classes applies, read through the selector that
 * Tailwind compiles its variant to, since happy-dom computes no Tailwind styles. A variant this
 * helper does not know fails the test, so a new one is never read as "not dimmed".
 */
export function dimmed(element: Element): boolean {
  const ancestor = (selector: string) => element.parentElement?.closest(selector) ?? null;
  return element.className.split(/\s+/).some((name) => {
    const at = name.lastIndexOf(':');
    if (at < 0 || name.slice(at + 1) !== 'opacity-50') return false;
    const variant = name.slice(0, at);
    switch (variant) {
      case 'disabled':
        return element.matches(':disabled');
      case 'peer-disabled':
        return element.matches('.peer:disabled ~ *');
      case 'group-has-disabled/field':
        return ancestor('.group\\/field')?.matches(':has(:disabled)') ?? false;
      case 'group-data-[disabled=true]':
        return ancestor('.group[data-disabled="true"]') !== null;
      default:
        throw new Error(`dimmed() does not know the variant ${variant}`);
    }
  });
}
