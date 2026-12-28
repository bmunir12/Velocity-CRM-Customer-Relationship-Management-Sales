import { protectedRoute } from '@/lib/api';
import {
  AUTOMATION_TRIGGERS,
  AUTOMATION_FIELDS,
  AUTOMATION_ACTION_TYPES,
  CONDITION_OPERATORS,
} from '@/lib/constants';

/** Catalog used by the automation builder: triggers, entity fields, operators and action types. */
export const GET = protectedRoute(
  async () => ({
    triggers: AUTOMATION_TRIGGERS.map((t) => ({ value: t.value, label: t.label, entity: t.entity })),
    fields: AUTOMATION_FIELDS,
    operators: CONDITION_OPERATORS,
    actionTypes: AUTOMATION_ACTION_TYPES,
  }),
  { permission: ['automation.view'] },
);
