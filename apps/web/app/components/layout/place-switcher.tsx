import { Check, ChevronsUpDown } from 'lucide-react';
import { Avatar } from '@/components/shared/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { CurrentBusiness } from '@/lib/business';
import { cn } from '@/lib/utils';

/**
 * El negocio y el local en los que se trabaja. Es el único lugar donde se
 * eligen; con una sola opción solo informa.
 */
export function PlaceSwitcher({
  business,
  compact = false,
}: {
  business: CurrentBusiness;
  compact?: boolean;
}) {
  const { membership, memberships, store } = business;
  const stores = business.stores.filter((item) => item.active);
  const hasChoice = stores.length > 1 || memberships.length > 1;
  const name = business.business.name;

  const content = (
    <>
      <Avatar
        square
        size="sm"
        name={name}
        image={business.business.logo?.thumbnailUrl}
      />
      {!compact && (
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-sm font-semibold">{name}</span>
          {store && (
            <span className="truncate text-xs text-muted-foreground">
              {store.name}
            </span>
          )}
        </span>
      )}
    </>
  );
  const frame = cn(
    'flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left',
    !compact && 'w-full',
  );
  if (!hasChoice) return <div className={frame}>{content}</div>;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Cambiar de local. Ahora: ${[name, store?.name].filter(Boolean).join(', ')}`}
        className={cn(
          frame,
          'focus-ring hover:bg-foreground/5 data-[state=open]:bg-foreground/5',
        )}
      >
        {content}
        {!compact && (
          <ChevronsUpDown
            aria-hidden
            className="mr-1 size-4 shrink-0 text-muted-foreground"
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        {stores.length > 0 && <DropdownMenuLabel>Locales</DropdownMenuLabel>}
        {stores.map((item) => (
          <DropdownMenuItem
            key={item.id}
            aria-current={item.id === store?.id || undefined}
            onSelect={() => business.selectStore(item.id)}
          >
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="wrap-anywhere">{item.name}</span>
              {item.address && (
                <span className="truncate text-xs text-muted-foreground">
                  {item.address}
                </span>
              )}
            </span>
            {item.id === store?.id && (
              <Check aria-hidden className="text-primary" />
            )}
          </DropdownMenuItem>
        ))}
        {memberships.length > 1 && (
          <>
            <DropdownMenuLabel className="pt-3">Negocios</DropdownMenuLabel>
            {memberships.map((item) => {
              const current = item.businessId === membership.businessId;
              return (
                <DropdownMenuItem
                  key={item.businessId}
                  aria-current={current || undefined}
                  onSelect={() => {
                    if (!current) business.selectBusiness(item.businessId);
                  }}
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {item.businessName}
                  </span>
                  {current && <Check aria-hidden className="text-primary" />}
                </DropdownMenuItem>
              );
            })}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
