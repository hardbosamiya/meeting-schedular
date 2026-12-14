import { useRef } from 'react';
import { FileText, RefreshCw, UploadCloud, X } from 'lucide-react';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface ResumeFieldProps {
  id: string;
  value: File | null;
  onChange: (file: File | null) => void;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}

/** PDF picker showing the chosen file's name and size, with replace and remove actions. */
export function ResumeField({ id, value, onChange, invalid, describedBy, disabled }: ResumeFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const input = (
    <input
      ref={inputRef}
      id={id}
      type="file"
      accept="application/pdf,.pdf"
      className="sr-only"
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      disabled={disabled}
      onChange={(e) => {
        const file = e.target.files?.[0] ?? null;
        onChange(file);
        e.target.value = ''; // allow choosing the same file again after removal
      }}
    />
  );

  if (!value) {
    return (
      <label
        htmlFor={id}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-5 text-center transition hover:bg-brand-mist/60 focus-within:ring-2 focus-within:ring-brand-blue/30 ${
          invalid ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
        }`}
      >
        {input}
        <UploadCloud className="size-7 text-brand-blue" aria-hidden />
        <span className="text-sm font-semibold text-brand-navy">Click to upload your resume</span>
        <span className="text-xs text-slate-500">PDF only · up to 4 MB</span>
      </label>
    );
  }

  return (
    <div className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${invalid ? 'border-red-400' : 'border-slate-300'}`}>
      {input}
      <FileText className="size-8 shrink-0 text-brand-blue" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-800" title={value.name}>
          {value.name}
        </p>
        <p className="text-xs text-slate-500">{formatBytes(value.size)}</p>
      </div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-brand-blue hover:bg-brand-mist"
      >
        <RefreshCw className="size-4" aria-hidden /> Replace
      </button>
      <button
        type="button"
        onClick={() => onChange(null)}
        disabled={disabled}
        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600"
        aria-label="Remove resume"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
