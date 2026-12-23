import type { CustomerRowDto, Page } from '@app/types';
import { formatClp, formatPhone } from '@app/utils';
import { SearchX } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/shared/avatar';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { SearchField } from '@/components/shared/filters';
import { Modal } from '@/components/shared/modal';
import { usePaged } from '@/hooks/use-paged';
import { api } from '@/lib/api';

export const availableCredit = ({ creditLimit, balance }: CustomerRowDto) =>
  Math.max(0, (creditLimit ?? 0) - balance);

/** Elige a quién se le fía, entre quienes tienen fiado habilitado. */
export function CreditCustomerDialog({
  path,
  onChoose,
  onClose,
}: {
  /** `/businesses/:businessId/customers` */
  path: string;
  onChoose: (customer: CustomerRowDto) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const customers = usePaged(path, `fiado|${q}`, (cursor) =>
    api.request<Page<CustomerRowDto>>(path, {
      query: { q, filter: 'credit', cursor },
    }),
  );
  return (
    <Modal
      place="side"
      title="¿A quién se le fía?"
      description="Clientes con fiado habilitado."
      onClose={onClose}
    >
      <SearchField
        label="Buscar cliente"
        placeholder="Nombre o teléfono"
        className="sm:max-w-none"
        value={q}
        onSearch={(text) => setQ(text.trim())}
      />
      <PagedView
        list={customers}
        loading={<ListSkeleton media rows={6} label="Cargando los clientes…" />}
      >
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="Nadie coincide"
              description="El fiado se habilita por cliente."
            />
          ) : (
            <ul className="-mx-2 grid">
              {rows.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    className="focus-ring flex w-full cursor-pointer items-center gap-3 rounded-xl p-2 text-left hover:bg-muted"
                    onClick={() => onChoose(customer)}
                  >
                    <Avatar name={customer.name} />
                    <span className="grid min-w-0 flex-1">
                      <span className="font-medium wrap-anywhere">
                        {customer.name}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {customer.phone
                          ? formatPhone(customer.phone)
                          : 'Sin teléfono'}
                      </span>
                    </span>
                    <span className="grid shrink-0 justify-items-end text-sm tabular-nums">
                      {formatClp(availableCredit(customer))}
                      <span className="text-xs text-muted-foreground">
                        disponible
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </PagedView>
    </Modal>
  );
}
