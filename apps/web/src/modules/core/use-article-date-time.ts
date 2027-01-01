// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { usePlantTime } from '@northmes/web-sdk';

/** Keep the zone on repeated local hours and on every timestamp for remote readers. */
export function useArticleDateTime() {
  const time = usePlantTime();
  const browser = Temporal.Now.timeZoneId();
  const local =
    browser === time.timeZone ||
    new Temporal.ZonedDateTime(0n, browser).equals(new Temporal.ZonedDateTime(0n, time.timeZone));
  return (instant: string) => time.formatDateTime(instant, { zoneName: local ? 'auto' : 'always' });
}
