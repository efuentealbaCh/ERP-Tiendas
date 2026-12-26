import {
  DEV_ACCOUNTS,
  type DevAccountKey,
  type MeResponse,
  type Role,
} from '@app/types';
import { Link } from '@tanstack/react-router';
import {
  Building2,
  ChevronsUpDown,
  LogOut,
  Store,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { Avatar } from '@/components/shared/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAction } from '@/hooks/use-action';
import { useAuth } from '@/lib/auth';
import { switchDevAccount } from '@/lib/dev-session';
import { errorMessage } from '@/lib/form-errors';
import { describeRoles } from '@/lib/labels';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Quién está usando el sistema y lo que es de su cuenta. */
export function AccountMenu({
  me,
  roles,
  platform,
  compact,
}: {
  me: MeResponse;
  /** Los que rigen ahora; sin negocio, ninguno. */
  roles: readonly Role[];
  /** Está en el área del operador. */
  platform: boolean;
  /** Solo las iniciales. */
  compact: boolean;
}) {
  const { signOut } = useAuth();
  const { pending, run } = useAction();
  const name = me.acting ? me.acting.name : me.user.name;
  const detail = me.acting
    ? 'Con PIN en este equipo'
    : roles.length > 0
      ? describeRoles(roles)
      : me.user.isPlatformAdmin
        ? 'Operador'
        : me.user.email;

  async function leave() {
    await run(async () => {
      try {
        await signOut();
        // Recarga para descartar el estado en memoria de la cuenta anterior.
        window.location.replace('/ingresar');
      } catch (error) {
        toast(`No se pudo cerrar la sesión. ${errorMessage(error)}`, 'error');
      }
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Cuenta de ${name}`}
        className={cn(
          'focus-ring flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-foreground/5 data-[state=open]:bg-foreground/5',
          !compact && 'w-full',
        )}
      >
        <Avatar name={name} size="sm" />
        {!compact && (
          <>
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-sm font-medium">{name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {detail}
              </span>
            </span>
            <ChevronsUpDown
              aria-hidden
              className="mr-1 size-4 shrink-0 text-muted-foreground"
            />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <p className="truncate px-2.5 pt-1.5 pb-2 text-xs text-muted-foreground">
          {me.user.email}
        </p>
        <DropdownMenuItem asChild>
          <Link to="/cuenta">
            <UserRound aria-hidden />
            Mi cuenta
          </Link>
        </DropdownMenuItem>
        {me.user.isPlatformAdmin && !platform && (
          <DropdownMenuItem asChild>
            <Link to="/plataforma">
              <Building2 aria-hidden />
              Plataforma
            </Link>
          </DropdownMenuItem>
        )}
        {platform && me.memberships.length > 0 && (
          <DropdownMenuItem asChild>
            <Link to="/inicio">
              <Store aria-hidden />
              Ir a mi negocio
            </Link>
          </DropdownMenuItem>
        )}
        {import.meta.env.DEV && <DevAccounts email={me.user.email} />}
        <DropdownMenuItem disabled={pending} onSelect={() => void leave()}>
          <LogOut aria-hidden />
          {pending ? 'Cerrando…' : 'Cerrar sesión'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Cambio de rol con las cuentas del seed. Solo en desarrollo. */
function DevAccounts({ email }: { email: string }) {
  const current = DEV_ACCOUNTS.find((account) => account.email === email)?.key;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <UsersRound aria-hidden />
        Cambiar de rol
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup
          value={current ?? ''}
          onValueChange={(key) => {
            switchDevAccount(key as DevAccountKey).catch((error: unknown) =>
              toast(
                `${errorMessage(error)} ¿Corriste «bun run dev:seed»?`,
                'error',
              ),
            );
          }}
        >
          {DEV_ACCOUNTS.map((account) => (
            <DropdownMenuRadioItem key={account.key} value={account.key}>
              {account.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
