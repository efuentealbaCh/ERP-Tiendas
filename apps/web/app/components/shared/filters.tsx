import { ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Búsqueda y filtros de un listado, en una fila que se acomoda. */
export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      {children}
    </div>
  );
}

const SEARCH_DELAY_MS = 200;

/** Busca mientras se escribe. Enter busca de inmediato: un lector lo envía. */
export function SearchField({
  label,
  placeholder = label,
  value,
  onSearch,
  className,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onSearch: (text: string) => void;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const [applied, setApplied] = useState(value);
  // Los filtros se limpiaron desde fuera.
  if (value !== applied) {
    setApplied(value);
    setText(value);
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function search(next: string, delay: number) {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setApplied(next);
      onSearch(next);
    }, delay);
  }

  return (
    <div
      className={cn(
        'relative min-w-48 flex-1 max-sm:basis-full sm:max-w-sm',
        className,
      )}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground"
      />
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={100}
        className="px-9"
        value={text}
        onChange={(event) => search(event.target.value, SEARCH_DELAY_MS)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') search(text, 0);
        }}
      />
      {text !== '' && (
        <button
          type="button"
          aria-label="Borrar la búsqueda"
          className="focus-ring absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          onClick={() => {
            search('', 0);
            input.current?.focus();
          }}
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

/**
 * Un filtro: en reposo muestra su nombre; con algo elegido, el valor teñido. La
 * primera opción es la que no filtra.
 */
export function FilterMenu({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  const chosen = options.find((option) => option.value === value);
  const active = value !== options[0]?.value;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`${label}: ${chosen?.label ?? 'Todos'}`}
          className={cn(
            'max-w-56 gap-1.5 pr-2.5 font-normal',
            active &&
              'border-transparent bg-accent font-medium text-accent-foreground hover:bg-accent/70',
            className,
          )}
        >
          <span className="truncate">{active ? chosen?.label : label}</span>
          <ChevronDown aria-hidden className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-w-72">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <span className="min-w-0 wrap-anywhere">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Solo aparece cuando hay algo que limpiar. */
export function ClearFilters({
  visible,
  onClear,
}: {
  visible: boolean;
  onClear: () => void;
}) {
  if (!visible) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      className="px-3 text-muted-foreground"
      onClick={onClear}
    >
      Limpiar
    </Button>
  );
}

/** Pocas opciones excluyentes, todas a la vista. */
export function Segmented<Value extends string | number>({
  label,
  name,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  /** Único en la pantalla: agrupa los botones de opción. */
  name: string;
  value: Value;
  options: readonly { value: Value; label: ReactNode }[];
  onChange: (value: Value) => void;
  className?: string;
}) {
  return (
    <fieldset
      className={cn(
        'flex min-w-0 rounded-lg bg-secondary p-1 text-sm',
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex min-h-8 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-center font-medium whitespace-nowrap text-muted-foreground select-none hover:text-foreground has-checked:bg-card has-checked:text-foreground has-checked:shadow-panel has-focus-visible:ring-2 has-focus-visible:ring-ring"
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
