'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Upload } from 'lucide-react';
import { Badge, Button, Field, Modal, Select, Textarea } from '@/components/ui';
import { api, errorMessage } from '@/lib/client/api';
import { cn } from '@/lib/client/format';
import { csvToObjects, parseCsv } from '@/lib/tabular';

export type ImportableModule = 'leads' | 'contacts' | 'companies' | 'deals' | 'products';

interface ImportField {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
  example: string;
  hint: string | null;
}

interface MetaResponse {
  module: ImportableModule;
  fields: ImportField[];
  template: string;
}

interface ValidationResult {
  module: string;
  mapping: Record<string, string>;
  missingRequired: string[];
  summary: { total: number; valid: number; duplicates: number; invalid: number };
  errors: Array<{ rowNumber: number; field: string; message: string }>;
  duplicatesPreview: Array<{ rowNumber: number; preview: Record<string, unknown> }>;
  validPreview: Array<{ rowNumber: number; preview: Record<string, unknown> }>;
}

interface CommitResult {
  module: string;
  total: number;
  imported: number;
  skippedDuplicates: number;
  skippedInvalid: number;
  failed: Array<{ rowNumber: number; message: string }>;
}

type Row = Record<string, string>;
type Step = 'upload' | 'map' | 'preview' | 'done';

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function suggest(fields: ImportField[], headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const h of headers) {
    const n = norm(h);
    if (!n) continue;
    const match = fields.find((f) => norm(f.key) === n || norm(f.label) === n || f.aliases.some((a) => norm(a) === n));
    if (match && !Object.values(mapping).includes(h)) mapping[match.key] = h;
  }
  return mapping;
}

export function ImportDialog({
  module,
  open,
  onClose,
  onDone,
}: {
  module: ImportableModule;
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [meta, setMeta] = React.useState<MetaResponse | null>(null);
  const [step, setStep] = React.useState<Step>('upload');
  const [rows, setRows] = React.useState<Row[]>([]);
  const [headers, setHeaders] = React.useState<string[]>([]);
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [strategy, setStrategy] = React.useState<'skip' | 'import'>('skip');
  const [validation, setValidation] = React.useState<ValidationResult | null>(null);
  const [result, setResult] = React.useState<CommitResult | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = React.useState(false);

  const reset = React.useCallback(() => {
    setStep('upload');
    setRows([]);
    setHeaders([]);
    setMapping({});
    setValidation(null);
    setResult(null);
    setError(null);
    setPasteOpen(false);
    setPasteText('');
    setStrategy('skip');
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  React.useEffect(() => {
    if (!open) return;
    reset();
    setMeta(null);
    api<MetaResponse>('/imports/meta', { query: { module } })
      .then((m) => setMeta(m))
      .catch((err) => setError(errorMessage(err)));
  }, [open, module, reset]);

  const acceptRows = (parsed: Row[]) => {
    const cleaned = parsed.filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''));
    if (cleaned.length === 0) {
      setError('No data rows were found. Make sure the first row contains column headers and there is at least one data row.');
      return;
    }
    if (cleaned.length > 2000) {
      setError(`This file has ${cleaned.length.toLocaleString()} rows. Imports are limited to 2,000 rows — split the file and try again.`);
      return;
    }
    const hdrs = Object.keys(cleaned[0]);
    setRows(cleaned);
    setHeaders(hdrs);
    setMapping(meta ? suggest(meta.fields, hdrs) : {});
    setError(null);
    setStep('map');
  };

  const handleFile = async (file: File) => {
    setError(null);
    const name = file.name.toLowerCase();
    if (name.endsWith('.xlsx')) {
      setBusy('file');
      try {
        const form = new FormData();
        form.append('file', file);
        const parsed = await api<{ rows: Row[] }>('/imports/parse', { method: 'POST', formData: form });
        acceptRows(parsed.rows);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(null);
      }
    } else if (name.endsWith('.csv') || name.endsWith('.txt')) {
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        acceptRows(csvToObjects(parseCsv(text)));
      } catch {
        setError('We could not read that CSV file. Check that it is comma-separated and try again.');
      }
    } else {
      setError('Unsupported file type. Upload a .csv or .xlsx file.');
    }
  };

  const handlePaste = () => {
    const delimiter = pasteText.includes('\t') && !pasteText.includes(',') ? '\t' : ',';
    const text = delimiter === '\t' ? pasteText.replace(/\t/g, ',') : pasteText;
    if (!text.trim()) {
      setError('Paste some rows first (include the header row).');
      return;
    }
    acceptRows(csvToObjects(parseCsv(text)));
  };

  const downloadTemplate = () => {
    if (!meta) return;
    const blob = new Blob([meta.template], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${module}-import-template.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const activeMapping = React.useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(mapping)) if (v) out[k] = v;
    return out;
  }, [mapping]);

  const missingRequired = React.useMemo(() => (meta ? meta.fields.filter((f) => f.required && !activeMapping[f.key]).map((f) => f.label) : []), [meta, activeMapping]);

  const validate = async () => {
    setError(null);
    setBusy('validate');
    try {
      const res = await api<ValidationResult>(`/${module}/import`, { method: 'POST', body: { module, mode: 'validate', rows, mapping: activeMapping } });
      setValidation(res);
      setStep('preview');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const commit = async () => {
    setError(null);
    setBusy('commit');
    try {
      const res = await api<CommitResult>(`/${module}/import`, { method: 'POST', body: { module, mode: 'commit', rows, mapping: activeMapping, duplicateStrategy: strategy } });
      setResult(res);
      setStep('done');
      if (res.imported > 0) {
        toast.success(`${res.imported} ${module} imported successfully.`);
        onDone?.();
      } else {
        toast.warning('No rows were imported. Review the skipped and failed rows.');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const stepIndex = { upload: 0, map: 1, preview: 2, done: 3 }[step];
  // `summary.valid` already excludes duplicates (they are counted separately), so
  // skipping imports exactly `valid` rows while "Import anyway" adds the duplicates back.
  const importCount = validation ? (strategy === 'skip' ? validation.summary.valid : validation.summary.valid + validation.summary.duplicates) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Import ${module}`}
      description="Upload a CSV or Excel file, map your columns, validate, then import. Up to 2,000 rows per file."
      size="2xl"
      footer={
        step === 'upload' ? (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            {meta ? <Button variant="ghost" onClick={downloadTemplate} leftIcon={<Download className="h-4 w-4" />}>Download template</Button> : null}
          </>
        ) : step === 'map' ? (
          <>
            <Button variant="secondary" onClick={() => setStep('upload')} disabled={busy !== null}>Back</Button>
            <Button onClick={() => void validate()} loading={busy === 'validate'} disabled={missingRequired.length > 0}>Validate {rows.length} rows</Button>
          </>
        ) : step === 'preview' ? (
          <>
            <Button variant="secondary" onClick={() => setStep('map')} disabled={busy !== null}>Back to mapping</Button>
            <Button onClick={() => void commit()} loading={busy === 'commit'} disabled={!validation || importCount === 0 || validation.missingRequired.length > 0}>
              Import {importCount} rows
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={reset}>Import more</Button>
            <Button onClick={onClose}>Done</Button>
          </>
        )
      }
    >
      <ol className="mb-5 flex flex-wrap items-center gap-2 text-[12px] font-semibold" aria-label="Import steps">
        {['Upload file', 'Map columns', 'Review & validate', 'Import'].map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-[12px]', i < stepIndex ? 'bg-success text-white' : i === stepIndex ? 'bg-primary text-white' : 'bg-surface-3 text-muted')}>
              {i < stepIndex ? '✓' : i + 1}
            </span>
            <span className={i === stepIndex ? 'text-fg' : 'text-muted'}>{label}</span>
            {i < 3 ? <span className="mx-1 h-px w-5 bg-border-strong" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-[10px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {step === 'upload' ? (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={cn(
              'flex flex-col items-center justify-center rounded-[16px] border-2 border-dashed px-6 py-10 text-center transition-colors',
              dragOver ? 'border-primary bg-primary-soft' : 'border-border-strong bg-surface-2',
            )}
          >
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              {busy === 'file' ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" /> : <FileUp className="h-6 w-6" />}
            </div>
            <p className="text-sm font-bold text-fg">Drag and drop your file here</p>
            <p className="mt-1 text-[13px] text-muted">CSV or Excel (.xlsx) — first row must contain column headers</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()} disabled={busy === 'file'}>Browse files</Button>
              <Button variant="ghost" size="sm" onClick={() => setPasteOpen((o) => !o)}>Paste data instead</Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label="Choose a CSV or Excel file to import"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
          </div>

          {pasteOpen ? (
            <div className="space-y-2">
              <Field label="Paste rows (CSV or tab-separated, including the header row)" htmlFor="import-paste">
                <Textarea id="import-paste" rows={6} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={'First Name,Last Name,Email\nAyesha,Khan,ayesha@example.com'} />
              </Field>
              <Button size="sm" onClick={handlePaste} disabled={!pasteText.trim()}>Use pasted data</Button>
            </div>
          ) : null}

          {meta ? (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-fg-2">
                <FileSpreadsheet className="h-4 w-4 text-primary" /> Supported columns ({meta.fields.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {meta.fields.map((f) => (
                  <Badge key={f.key} tone={f.required ? 'primary' : 'muted'}>
                    {f.label}
                    {f.required ? ' *' : ''}
                  </Badge>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-muted">Columns are matched automatically by name — you can adjust the mapping on the next step.</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'map' && meta ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-2 px-3.5 py-2.5 text-[13px] text-fg-2">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            <span><strong className="text-fg">{rows.length.toLocaleString()}</strong> rows detected with <strong className="text-fg">{headers.length}</strong> columns.</span>
          </div>
          {missingRequired.length > 0 ? (
            <div className="rounded-[10px] border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
              Map the required column{missingRequired.length > 1 ? 's' : ''}: <strong>{missingRequired.join(', ')}</strong>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {meta.fields.map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`map-${f.key}`} required={f.required} hint={f.hint ?? undefined}>
                <Select
                  id={`map-${f.key}`}
                  value={mapping[f.key] ?? ''}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  options={[{ value: '', label: '— Not mapped —' }, ...headers.map((h) => ({ value: h, label: h }))]}
                />
              </Field>
            ))}
          </div>
          <div className="vc-scroll overflow-x-auto rounded-[10px] border border-border">
            <table className="vc-table w-full text-left">
              <thead>
                <tr>
                  {meta.fields.filter((f) => activeMapping[f.key]).slice(0, 6).map((f) => (
                    <th key={f.key}>{f.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 4).map((r, i) => (
                  <tr key={i}>
                    {meta.fields.filter((f) => activeMapping[f.key]).slice(0, 6).map((f) => (
                      <td key={f.key} className="max-w-[200px] !h-auto truncate !py-2">{r[activeMapping[f.key]] || <span className="text-muted">—</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-muted">Showing the first 4 of {rows.length.toLocaleString()} rows.</p>
        </div>
      ) : null}

      {step === 'preview' && validation ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Total rows', value: validation.summary.total, tone: 'default' as const },
                { label: 'Ready to import', value: validation.summary.valid, tone: 'success' as const },
                { label: 'Possible duplicates', value: validation.summary.duplicates, tone: 'warning' as const },
                { label: 'Rows with errors', value: validation.summary.invalid, tone: 'danger' as const },
              ].map((s) => (
                <div key={s.label} className="rounded-[12px] border border-border bg-surface-2 px-3.5 py-3">
                  <p className="text-[12px] font-semibold text-muted">{s.label}</p>
                  <p className="mt-0.5 font-display text-xl font-extrabold text-fg">{s.value.toLocaleString()}</p>
                </div>
              ))}
          </div>

          {validation.missingRequired.length > 0 ? (
            <div className="rounded-[10px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">Required columns are missing: {validation.missingRequired.join(', ')}. Go back and map them.</div>
          ) : null}

          {validation.summary.duplicates > 0 ? (
            <div className="rounded-[12px] border border-border p-3.5">
              <p className="text-[13px] font-bold text-fg">How should duplicates be handled?</p>
              <p className="mt-0.5 text-[12.5px] text-muted">{validation.summary.duplicates} row(s) match an existing record or another row in this file.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStrategy('skip')}
                  className={cn('rounded-[10px] border px-3 py-2 text-left text-[13px]', strategy === 'skip' ? 'border-primary bg-primary-soft text-fg' : 'border-border text-fg-2 hover:bg-surface-2')}
                  aria-pressed={strategy === 'skip'}
                >
                  <span className="block font-semibold">Skip duplicates</span>
                  <span className="text-[12px] text-muted">Recommended — only new records are created</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStrategy('import')}
                  className={cn('rounded-[10px] border px-3 py-2 text-left text-[13px]', strategy === 'import' ? 'border-primary bg-primary-soft text-fg' : 'border-border text-fg-2 hover:bg-surface-2')}
                  aria-pressed={strategy === 'import'}
                >
                  <span className="block font-semibold">Import anyway</span>
                  <span className="text-[12px] text-muted">Create duplicates if needed</span>
                </button>
              </div>
            </div>
          ) : null}

          {validation.errors.length > 0 ? (
            <div>
              <p className="mb-2 text-[13px] font-bold text-fg">Rows with errors ({validation.summary.invalid})</p>
              <div className="vc-scroll max-h-48 overflow-auto rounded-[10px] border border-border">
                <table className="vc-table w-full">
                  <thead>
                    <tr><th>Row</th><th>Column</th><th>Problem</th></tr>
                  </thead>
                  <tbody>
                    {validation.errors.map((e, i) => (
                      <tr key={i}>
                        <td className="!h-auto !py-2">{e.rowNumber}</td>
                        <td className="!h-auto !py-2">{e.field}</td>
                        <td className="!h-auto !py-2 text-danger">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[12px] text-muted">Rows with errors are skipped during import. Fix them and re-upload to include them.</p>
            </div>
          ) : null}

          {validation.validPreview.length > 0 ? (
            <div>
              <p className="mb-2 text-[13px] font-bold text-fg">Preview of rows to import</p>
              <div className="vc-scroll max-h-56 overflow-auto rounded-[10px] border border-border">
                <table className="vc-table w-full">
                  <thead>
                    <tr>
                      <th>Row</th>
                      {Object.keys(validation.validPreview[0].preview).slice(0, 7).map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {validation.validPreview.slice(0, 20).map((p) => (
                      <tr key={p.rowNumber}>
                        <td className="!h-auto !py-2">{p.rowNumber}</td>
                        {Object.keys(validation.validPreview[0].preview).slice(0, 7).map((k) => (
                          <td key={k} className="max-w-[180px] !h-auto truncate !py-2">{String(p.preview[k] ?? '') || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[12px] text-muted">Showing up to 20 of {validation.summary.valid} valid rows.</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'done' && result ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center py-4 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h3 className="text-lg font-bold text-fg">Import complete</h3>
            <p className="mt-1 text-sm text-muted">Here is what happened to your {result.total.toLocaleString()} rows.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Imported', value: result.imported, cls: 'text-success' },
              { label: 'Duplicates skipped', value: result.skippedDuplicates, cls: 'text-warning' },
              { label: 'Invalid skipped', value: result.skippedInvalid, cls: 'text-danger' },
              { label: 'Failed', value: result.failed.length, cls: 'text-danger' },
            ].map((s) => (
              <div key={s.label} className="rounded-[12px] border border-border bg-surface-2 px-3.5 py-3 text-center">
                <p className={cn('font-display text-2xl font-extrabold', s.cls)}>{s.value.toLocaleString()}</p>
                <p className="mt-0.5 text-[12px] font-semibold text-muted">{s.label}</p>
              </div>
            ))}
          </div>
          {result.failed.length > 0 ? (
            <div className="rounded-[10px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
              {result.failed.slice(0, 5).map((f) => (
                <p key={f.rowNumber}>Row {f.rowNumber}: {f.message}</p>
              ))}
              {result.failed.length > 5 ? <p>…and {result.failed.length - 5} more.</p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}

export function ImportIcon() {
  return <Upload className="h-4 w-4" />;
}
