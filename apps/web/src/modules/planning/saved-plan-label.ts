// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatDuration } from '@northmes/contracts/format';

export function savedPlanLabel(delay: number | null | undefined) {
  if (delay == null) return 'Unknown';
  if (delay <= 0) return 'On time';
  return `Late by ${delay < 1 ? 'less than 1 second' : formatDuration(delay)}`;
}
