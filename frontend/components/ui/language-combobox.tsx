'use client';

import * as React from 'react';
import { Check, ChevronDown, Languages, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/**
 * Searchable language selector covering Indian languages and English.
 */
export const INDIAN_LANGUAGES: readonly { name: string; native?: string }[] = [
  { name: 'English' },
  { name: 'Hindi', native: 'हिन्दी' },
  { name: 'Telugu', native: 'తెలుగు' },
  { name: 'Tamil', native: 'தமிழ்' },
  { name: 'Kannada', native: 'ಕನ್ನಡ' },
  { name: 'Malayalam', native: 'മലയാളം' },
  { name: 'Bengali', native: 'বাংলা' },
  { name: 'Marathi', native: 'मराठी' },
  { name: 'Gujarati', native: 'ગુજરાતી' },
  { name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { name: 'Urdu', native: 'اردو' },
  { name: 'Odia', native: 'ଓଡ଼ିଆ' },
  { name: 'Assamese', native: 'অসমীয়া' },
  { name: 'Sanskrit', native: 'संस्कृतम्' },
  { name: 'Konkani', native: 'कोंकणी' },
  { name: 'Manipuri', native: 'মৈতৈলোন্' },
  { name: 'Nepali', native: 'नेपाली' },
  { name: 'Kashmiri', native: 'कॉशुर' },
  { name: 'Sindhi', native: 'सिंधी' },
  { name: 'Maithili', native: 'मैथिली' },
  { name: 'Dogri', native: 'डोगरी' },
  { name: 'Bodo', native: 'बड़ो' },
  { name: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { name: 'Bhojpuri', native: 'भोजपुरी' },
  { name: 'Rajasthani', native: 'राजस्थानी' },
  { name: 'Tulu', native: 'ತುಳು' },
  { name: 'Mizo' },
  { name: 'Khasi' },
  { name: 'Garo' },
];

export function LanguageCombobox({
  id,
  value,
  onChange,
  placeholder = 'Search and select a language',
  invalid,
  describedBy,
  className,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState(value);
  const [active, setActive] = React.useState(0);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const listId = `${id}-listbox`;

  React.useEffect(() => {
    setQuery(value);
  }, [value]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q === value.trim().toLowerCase()) return INDIAN_LANGUAGES;
    return INDIAN_LANGUAGES.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        (lang.native ? lang.native.toLowerCase().includes(q) : false),
    );
  }, [query, value]);

  React.useEffect(() => setActive(0), [query]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, value]);

  const choose = (name: string) => {
    setQuery(name);
    onChange(name);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery(value);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current + delta + matches.length) % Math.max(matches.length, 1));
      return;
    }
    if (event.key === 'Enter' && open && matches[active]) {
      event.preventDefault();
      choose(matches[active].name);
    }
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div className="relative">
        <Languages
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-label="Language"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${id}-opt-${active}` : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            if (!next.trim()) onChange('');
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            'flex h-11 w-full min-w-0 max-w-full rounded-md border border-input bg-surface pl-10 pr-16 text-body text-foreground shadow-sm transition duration-fast ease-out',
            'placeholder:text-muted-foreground',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            'aria-[invalid=true]:border-destructive aria-[invalid=true]:bg-destructive/[0.03] aria-[invalid=true]:focus-visible:ring-destructive',
          )}
        />
        {query ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Clear language"
            onClick={() => {
              setQuery('');
              onChange('');
              setOpen(true);
            }}
            className="absolute right-9 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? 'Hide languages' : 'Show languages'}
          onClick={() => setOpen((current) => !current)}
          className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown
            className={cn('size-4 transition-transform duration-fast', open && 'rotate-180')}
            aria-hidden
          />
        </button>
      </div>

      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Supported languages"
          className="absolute z-dropdown mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-border bg-elevated p-1 shadow-lg"
        >
          {matches.length === 0 ? (
            <li className="flex items-center gap-2 px-3 py-2 text-body-sm text-muted-foreground">
              <Search className="size-4 shrink-0" aria-hidden />
              <button
                type="button"
                onPointerDown={(event) => {
                  event.preventDefault();
                  if (query.trim()) choose(query.trim());
                }}
                className="text-left hover:text-foreground"
              >
                Use &ldquo;{query.trim()}&rdquo;
              </button>
            </li>
          ) : (
            matches.map((lang, index) => {
              const selected = lang.name.toLowerCase() === value.trim().toLowerCase();
              return (
                <li key={lang.name}>
                  <button
                    id={`${id}-opt-${index}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      choose(lang.name);
                    }}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-body-sm',
                      index === active ? 'bg-muted text-foreground' : 'text-foreground',
                    )}
                  >
                    <span className="min-w-0 truncate">
                      {lang.name}
                      {lang.native ? (
                        <span className="ml-1.5 text-muted-foreground">· {lang.native}</span>
                      ) : null}
                    </span>
                    {selected ? (
                      <Check className="size-4 shrink-0 text-primary" aria-hidden />
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
