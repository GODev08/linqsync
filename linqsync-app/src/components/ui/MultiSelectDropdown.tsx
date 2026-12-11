import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '../../lib/utils';

export type MultiSelectOption = {
  value: string;
  label: string;
};

type Props = {
  options: MultiSelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
};

export function MultiSelectDropdown({
  options,
  value,
  onChange,
  placeholder = 'Select roles…',
  disabled = false,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selectedSet = new Set(value);
  const selectedLabels = options
    .filter((o) => selectedSet.has(o.value))
    .map((o) => o.label);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (optionValue: string) => {
    const next = new Set(value);
    if (next.has(optionValue)) next.delete(optionValue);
    else next.add(optionValue);
    onChange(Array.from(next));
  };

  const removeOne = (optionValue: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(value.filter((v) => v !== optionValue));
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'input min-h-[42px] h-auto flex items-center justify-between gap-2 text-left',
          disabled && 'opacity-60 cursor-not-allowed',
        )}
      >
        <span className="flex-1 min-w-0 flex flex-wrap gap-1.5 items-center">
          {selectedLabels.length === 0 ? (
            <span className="text-gray-400">{placeholder}</span>
          ) : (
            selectedLabels.map((label) => {
              const optionValue = options.find((o) => o.label === label)?.value ?? '';
              return (
                <span
                  key={optionValue || label}
                  className="inline-flex items-center gap-1 rounded-md bg-orange-50 border border-orange-200/80 px-2 py-0.5 text-xs font-medium text-gray-800"
                >
                  {label}
                  <span
                    role="button"
                    tabIndex={0}
                    className="text-gray-500 hover:text-gray-800"
                    onClick={(e) => removeOne(optionValue, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        removeOne(optionValue, e as unknown as React.MouseEvent);
                      }
                    }}
                    aria-label={`Remove ${label}`}
                  >
                    <X size={12} />
                  </span>
                </span>
              );
            })
          )}
        </span>
        <ChevronDown
          size={16}
          className={cn('shrink-0 text-gray-400 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg py-1"
        >
          {options.map((opt) => {
            const checked = selectedSet.has(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={checked}
                onClick={() => toggle(opt.value)}
                className={cn(
                  'w-full text-left px-3 py-2 text-sm flex items-center gap-2 hover:bg-gray-50',
                  checked && 'bg-orange-50/80',
                )}
              >
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                    checked
                      ? 'border-brand-orange bg-brand-orange text-white'
                      : 'border-gray-300 bg-white',
                  )}
                  aria-hidden
                >
                  {checked && (
                    <svg viewBox="0 0 12 12" className="h-3 w-3" fill="currentColor">
                      <path d="M10.28 2.28a.75.75 0 0 1 0 1.06l-5.25 5.25a.75.75 0 0 1-1.06 0L1.72 6.34a.75.75 0 1 1 1.06-1.06l2.47 2.47 4.72-4.72a.75.75 0 0 1 1.06 0Z" />
                    </svg>
                  )}
                </span>
                <span className="text-gray-800">{opt.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
