'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Download, FileDown, FileSpreadsheet, Upload } from 'lucide-react';
import { Button, DropdownMenu } from '@/components/ui';
import { ImportDialog, type ImportableModule } from '@/components/app/import-dialog';
import { useAuth } from '@/components/app/auth-provider';
import { downloadFile, errorMessage } from '@/lib/client/api';

const MODULE_LABELS: Record<ImportableModule, string> = {
  leads: 'leads',
  contacts: 'contacts',
  companies: 'companies',
  deals: 'deals',
  products: 'products',
};

/**
 * Import + Export controls shared by every list page. Export respects the page's
 * current filters through `query`; import opens the full mapping/validation wizard.
 */
export function ImportExportButtons({
  module,
  query,
  onImported,
  size = 'md',
  compact,
}: {
  module: ImportableModule;
  query?: Record<string, string | number | boolean | null | undefined>;
  onImported?: () => void;
  size?: 'sm' | 'md';
  compact?: boolean;
}) {
  const { can } = useAuth();
  const [importOpen, setImportOpen] = React.useState(false);
  const [exporting, setExporting] = React.useState<string | null>(null);
  const canImport = can(`${module}.import`);
  const canExport = can(`${module}.export`);
  if (!canImport && !canExport) return null;

  const doExport = async (format: 'csv' | 'xlsx') => {
    setExporting(format);
    try {
      await downloadFile(`/${module}/export`, { ...query, format }, `${module}.${format}`);
      toast.success(`${MODULE_LABELS[module][0].toUpperCase()}${MODULE_LABELS[module].slice(1)} exported as ${format.toUpperCase()}.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  return (
    <>
      {canExport ? (
        <DropdownMenu
          align="right"
          trigger={
            <Button variant="secondary" size={size} loading={exporting !== null} leftIcon={<Download className="h-4 w-4" />} rightIcon={compact ? undefined : undefined}>
              Export
            </Button>
          }
          items={[
            { label: exporting === 'csv' ? 'Preparing CSV…' : 'Export as CSV', icon: <FileDown className="h-4 w-4" />, onClick: () => void doExport('csv') },
            { label: exporting === 'xlsx' ? 'Preparing Excel…' : 'Export as Excel (.xlsx)', icon: <FileSpreadsheet className="h-4 w-4" />, onClick: () => void doExport('xlsx') },
          ]}
        />
      ) : null}
      {canImport ? (
        <Button variant="secondary" size={size} leftIcon={<Upload className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
          Import
        </Button>
      ) : null}
      {canImport ? (
        <ImportDialog
          module={module}
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onDone={() => onImported?.()}
        />
      ) : null}
    </>
  );
}
