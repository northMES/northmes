// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconMark } from '../icon-mark/index.ts';

export interface ReadOnlyMarkProps {
  /** Why the value is read-only, in a few words, such as "From the ERP" or "Fixed". */
  readonly label: string;
  /** What sets the value and where to change it, when the screen does not already say so. */
  readonly reason?: ReactNode;
}

/** The label and reason of a value the ERP owns, for the screens that show one. */
export const fromTheErp = {
  label: 'From the ERP',
  reason: 'The next import sets this value. Change it in the ERP.',
} as const satisfies ReadOnlyMarkProps;

/**
 * The lock beside a value the person cannot change on this screen (designs #686 PO5, #688 MA4,
 * #728 and #729): the lock alone, with the label and the reason on hover, click or tap. The value
 * may come from the ERP, be fixed at creation, or be read-only for another reason.
 */
export function ReadOnlyMark({ label, reason }: ReadOnlyMarkProps) {
  return <IconMark icon={Lock} label={label} reason={reason} />;
}
