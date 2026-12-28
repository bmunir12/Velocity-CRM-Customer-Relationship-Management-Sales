'use client';

import * as React from 'react';
import { Field, Select } from '@/components/ui';
import { useRecordOptions } from '@/components/app/form';

export interface RelationOption {
  value: string;
  label: string;
}

export interface CrmRelations {
  leads: RelationOption[];
  contacts: RelationOption[];
  companies: RelationOption[];
  deals: RelationOption[];
}

/** Loads compact option lists for the four CRM record types (first 100 each). */
export function useCrmRelations(enabled: boolean): CrmRelations {
  const leads = useRecordOptions('/leads', (r) => ({ value: r.id, label: `${`${r.firstName ?? ''} ${r.lastName ?? ''}`.trim()} · ${r.leadNumber}` }), enabled);
  const contacts = useRecordOptions('/contacts', (r) => ({ value: r.id, label: `${`${r.firstName ?? ''} ${r.lastName ?? ''}`.trim()}${r.email ? ` · ${r.email}` : ''}` }), enabled);
  const companies = useRecordOptions('/companies', (r) => ({ value: r.id, label: r.name }), enabled);
  const deals = useRecordOptions('/deals', (r) => ({ value: r.id, label: `${r.name}${r.company?.name ? ` · ${r.company.name}` : ''}` }), enabled, { pageSize: 100 });
  return { leads, contacts, companies, deals };
}

/** The four "Related to" selects shared by activity, task and event forms. */
export function RelationFields({
  idPrefix,
  values,
  set,
  errors,
  relations,
  show = ['leadId', 'contactId', 'companyId', 'dealId'],
}: {
  idPrefix: string;
  values: Record<string, any>;
  set: (key: string, value: any) => void;
  errors: Record<string, string>;
  relations: CrmRelations;
  show?: Array<'leadId' | 'contactId' | 'companyId' | 'dealId'>;
}) {
  const defs: Array<{ key: 'leadId' | 'contactId' | 'companyId' | 'dealId'; label: string; options: RelationOption[]; empty: string }> = [
    { key: 'leadId', label: 'Lead', options: relations.leads, empty: 'No lead' },
    { key: 'contactId', label: 'Contact', options: relations.contacts, empty: 'No contact' },
    { key: 'companyId', label: 'Company', options: relations.companies, empty: 'No company' },
    { key: 'dealId', label: 'Deal', options: relations.deals, empty: 'No deal' },
  ];
  return (
    <>
      {defs
        .filter((d) => show.includes(d.key))
        .map((d) => (
          <Field key={d.key} label={d.label} htmlFor={`${idPrefix}-${d.key}`} error={errors[d.key]} hint="Optional">
            <Select id={`${idPrefix}-${d.key}`} value={values[d.key] ?? ''} onChange={(e) => set(d.key, e.target.value)}>
              <option value="">{d.empty}</option>
              {d.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        ))}
    </>
  );
}

/** Renders the related record as a compact link list item. */
export function relationHref(kind: 'lead' | 'contact' | 'company' | 'deal', id: string): string {
  return `/${kind === 'company' ? 'companies' : kind === 'lead' ? 'leads' : kind === 'contact' ? 'contacts' : 'deals'}/${id}`;
}
