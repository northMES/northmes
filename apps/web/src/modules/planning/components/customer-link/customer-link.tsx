// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';

const link = 'text-link underline underline-offset-2 hover:no-underline';

/** Planning samples have no live customer id. Their numbers only filter sample orders. */
export function CustomerLink({ code, name }: { readonly code: string; readonly name: string }) {
  const { plant } = useShell();
  return (
    <Link to={planningLinks.customerOrders({ plant }, { customer: code }).href} className={link}>
      {name}
    </Link>
  );
}
