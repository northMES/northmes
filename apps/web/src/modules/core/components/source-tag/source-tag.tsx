// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Pencil, ShieldCheck, TriangleAlert } from 'lucide-react';
import { IconMark } from '../../../../ui/components/icon-mark/index.ts';
import { fromTheErp, ReadOnlyMark } from '../../../../ui/components/read-only-mark/index.ts';

/** Who set a master data value (design #729): the ERP, NorthMES, a planner's kept value, the import. */
export type SourceTagKind = 'erp' | 'northmes' | 'kept' | 'import';

/**
 * The mark beside a master data value that says who set it (design #729), as an icon with its
 * words and reason on hover, click or tap: From the ERP (muted lock), Set in NorthMES (info,
 * pencil), Kept in NorthMES (warning, shield: the import leaves it) and Created by the import
 * (warning, alert).
 */
export function SourceTag({ kind }: { readonly kind: SourceTagKind }) {
  switch (kind) {
    case 'erp':
      return <ReadOnlyMark {...fromTheErp} />;
    case 'northmes':
      return (
        <IconMark
          icon={Pencil}
          tone="info"
          label="Set in NorthMES"
          reason="Set in NorthMES, not by the import."
        />
      );
    case 'kept':
      return (
        <IconMark
          icon={ShieldCheck}
          tone="warning"
          label="Kept in NorthMES"
          reason="The import leaves this unchanged."
        />
      );
    case 'import':
      return (
        <IconMark
          icon={TriangleAlert}
          tone="warning"
          label="Created by the import"
          reason="An operation from the ERP named this code, so the import created it with the code as its name."
        />
      );
  }
}
