import type { CatalogItemRowDto, CustomerRowDto, Page, Uuid } from '@app/types';
import { can, formatClp, formatPhone, nameKey } from '@app/utils';
import { useNavigate } from '@tanstack/react-router';
import { Search, type LucideIcon } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ItemImage } from '@/components/catalog/item-image';
import { Avatar } from '@/components/shared/avatar';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { businessPath, useBusiness } from '@/lib/business';
import { visibleGroups } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { NAV_ICONS } from './nav-icons';

const RESULTS = 6;
const TYPING_MS = 150;

interface Option {
  id: string;
  label: string;
  detail?: string;
  media: ReactNode;
  open: () => void;
}

function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

function SectionIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-10 place-items-center rounded-lg bg-secondary text-muted-foreground">
      <Icon aria-hidden className="size-4.5" />
    </span>
  );
}

/** Buscador de toda la aplicación: secciones, productos y clientes. */
export default function CommandMenu({ onClose }: { onClose: () => void }) {
  const { membership, enabledModules, store } = useBusiness();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const { businessId, roles } = membership;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const q = useSettled(text.trim());
  const itemsPath = businessPath(
    businessId,
    store ? `/stores/${store.id}/catalog/items` : '/catalog/items',
  );
  const found = useResource(`buscar|${itemsPath}|${q}`, async () => {
    if (q.length < 2) return { items: [], customers: [] };
    const query = { q, limit: RESULTS };
    const [items, customers] = await Promise.all([
      api.request<Page<CatalogItemRowDto>>(itemsPath, { query }),
      can(roles, 'customers.view')
        ? api.request<Page<CustomerRowDto>>(
            businessPath(businessId, '/customers'),
            { query },
          )
        : null,
    ]);
    return { items: items.items, customers: customers?.items ?? [] };
  });

  const go = (open: () => void) => () => {
    onClose();
    open();
  };
  const key = nameKey(text);
  const sections: Option[] = visibleGroups(roles, enabledModules)
    .flat()
    .filter((item) => nameKey(item.label).includes(key))
    .map((item) => ({
      id: item.to,
      label: item.label,
      media: <SectionIcon icon={NAV_ICONS[item.to]} />,
      open: go(() => void navigate({ to: item.to })),
    }));
  const openItem = (itemId: Uuid) =>
    go(() => void navigate({ to: '/catalogo/$itemId', params: { itemId } }));
  const items: Option[] = (found.data?.items ?? []).map((item) => ({
    id: item.id,
    label: item.name,
    detail:
      item.effectivePrice === null
        ? 'A cotizar'
        : formatClp(item.effectivePrice),
    media: (
      <ItemImage
        photo={item.photo}
        kind={item.kind}
        name={item.name}
        categoryId={item.categoryId}
      />
    ),
    open: openItem(item.id),
  }));
  const customers: Option[] = (found.data?.customers ?? []).map((customer) => ({
    id: customer.id,
    label: customer.name,
    detail: customer.phone ? formatPhone(customer.phone) : undefined,
    media: <Avatar name={customer.name} />,
    open: go(
      () =>
        void navigate({ to: '/clientes', search: { cliente: customer.id } }),
    ),
  }));
  const groups = [
    { title: 'Secciones', options: sections },
    { title: 'Productos y servicios', options: items },
    { title: 'Clientes', options: customers },
  ].filter((group) => group.options.length > 0);
  const options = groups.flatMap((group) => group.options);
  const current = options[Math.min(active, options.length - 1)];
  const searching = q !== text.trim() || (found.data === null && !found.error);

  function move(step: number) {
    const from = Math.min(active, options.length - 1);
    const next = (from + step + options.length) % options.length;
    setActive(next);
    document
      .getElementById(`${listId}-${options[next]?.id}`)
      ?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Buscar en todo"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="mx-auto mt-[12dvh] mb-auto max-h-[min(32rem,76dvh)] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-popover backdrop:bg-foreground/40 open:flex open:flex-col"
    >
      <div className="relative shrink-0 p-2">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-5.5 left-5 size-4.5 text-muted-foreground"
        />
        <input
          role="combobox"
          type="text"
          aria-label="Buscar en todo"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={
            current ? `${listId}-${current.id}` : undefined
          }
          placeholder="Busca un producto, un cliente o una sección"
          autoComplete="off"
          maxLength={100}
          className="h-12 w-full rounded-xl bg-muted pr-3 pl-10 text-base outline-none placeholder:text-muted-foreground"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (options.length > 0) move(event.key === 'ArrowDown' ? 1 : -1);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              current?.open();
            }
          }}
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label="Resultados"
        className="min-h-0 overflow-y-auto px-2 pb-2"
      >
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <p
              aria-hidden
              className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground"
            >
              {group.title}
            </p>
            {group.options.map((option) => (
              // El teclado se maneja en el campo, como pide el patrón combobox.
              <div
                key={option.id}
                id={`${listId}-${option.id}`}
                role="option"
                aria-selected={option === current}
                onPointerMove={() => setActive(options.indexOf(option))}
                onClick={option.open}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm',
                  option === current && 'bg-secondary',
                )}
              >
                {option.media}
                <span className="min-w-0 flex-1 truncate font-medium">
                  {option.label}
                </span>
                {option.detail && (
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {option.detail}
                  </span>
                )}
              </div>
            ))}
          </div>
        ))}
        {options.length === 0 && !searching && (
          <p className="px-3 py-10 text-center text-sm text-muted-foreground">
            Nada coincide con «{text.trim()}».
          </p>
        )}
        {found.error !== null && (
          <p role="alert" className="px-3 py-4 text-sm text-destructive">
            No pudimos buscar productos ni clientes.
          </p>
        )}
      </div>
    </dialog>
  );
}
