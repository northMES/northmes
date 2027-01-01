// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { ChartColumn, Hash, List, Table2 } from 'lucide-react';

// Shared layouts travel between example and regular plants. Old widgets have only a title,
// never a source. Give new plant widgets a distinct id namespace so renaming cannot rebind one.
export const plantWidgetPrefix = 'plant-v1-';

export const sources = {
  LIST: {
    type: 'list',
    name: 'Production orders',
    description: 'List of up to ten order numbers and their release status.',
    permission: 'planning.productionOrder:read',
    Icon: List,
  },
  TABLE: {
    type: 'table',
    name: 'Machines',
    description: 'Table of up to ten active machines and their planning settings.',
    permission: 'core.equipment:read',
    Icon: Table2,
  },
  VALUE: {
    type: 'value',
    name: 'Active articles',
    description: 'Number of active articles available at this plant.',
    permission: 'core.article:read',
    Icon: Hash,
  },
  CHART: {
    type: 'chart',
    name: 'Machine planning',
    description: 'Chart of active machines by whether planners can schedule jobs on them.',
    permission: 'core.equipment:read',
    Icon: ChartColumn,
  },
} as const;
