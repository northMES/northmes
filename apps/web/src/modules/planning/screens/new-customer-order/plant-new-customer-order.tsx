// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { Link, useNavigate } from '@tanstack/react-router';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { CustomerEntry } from '../../components/customer-entry/index.ts';
import { useCustomerAccess } from '../../use-customer-access.ts';
export function PlantNewCustomerOrder() {
  const { plant, source, createHeader } = useCustomerAccess();
  const navigate = useNavigate();
  return (
    <PageFrame
      title="New customer order"
      actions={
        <Link
          className="text-link underline"
          to={planningLinks.customerOrders({ plant }).href}
          search={source}
        >
          Back to customer orders
        </Link>
      }
    >
      {createHeader ? (
        <CustomerEntry
          mode="new"
          saved={async (customerOrderId) => {
            await navigate({
              to: planningLinks.customerOrders.customerOrder({ plant, customerOrderId }).href,
              search: source,
              replace: true,
            });
            announce('Customer order created.');
          }}
        />
      ) : (
        <p>
          Creating an order requires company create access and permission to read customers and
          articles.
        </p>
      )}
    </PageFrame>
  );
}
