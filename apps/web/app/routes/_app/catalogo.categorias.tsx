import type { CategoryDto, UpdateCategoryRequest } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute } from '@tanstack/react-router';
import { Plus, Tags } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { BackLink } from '@/components/shared/back-link';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, ListSkeleton } from '@/components/shared/feedback';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { businessPath, useBusiness } from '@/lib/business';
import { categoryFormSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/catalogo/categorias')({
  component: CategoriesPage,
});

const items = (count: number) =>
  count === 0
    ? 'Sin productos ni servicios'
    : count === 1
      ? '1 producto o servicio'
      : `${count} productos y servicios`;

function CategoriesPage() {
  const { membership } = useBusiness();
  const { canManage, locked } = useCatalogAccess();
  const { pending, error, run, clear } = useAction();
  const path = businessPath(membership.businessId, '/catalog/categories');
  const categories = useResource(`categories|${membership.businessId}`, () =>
    api.request<CategoryDto[]>(path),
  );
  /** `new`: se está creando; una categoría: se le cambia el nombre. */
  const [editing, setEditing] = useState<CategoryDto | 'new' | null>(null);

  const setActive = (category: CategoryDto) =>
    void run(async () => {
      try {
        const body: UpdateCategoryRequest = {
          active: !category.active,
          revision: category.revision,
        };
        await api.request<CategoryDto>(`${path}/${category.id}`, {
          method: 'PATCH',
          body,
        });
      } finally {
        // También si otra persona se adelantó: la lista queda al día.
        await categories.reload();
      }
    });

  return (
    <div className="grid w-full max-w-2xl grid-cols-[minmax(0,1fr)] gap-6">
      <div className="grid gap-2">
        <BackLink to="/catalogo">Catálogo</BackLink>
        <PageHeader
          title="Categorías"
          description="Agrupan los productos y servicios. Una categoría desactivada deja de ofrecerse, pero lo que ya tiene la conserva."
          actions={
            canManage && (
              <Button
                type="button"
                disabled={locked}
                onClick={() => {
                  clear();
                  setEditing('new');
                }}
              >
                <Plus aria-hidden />
                Nueva categoría
              </Button>
            )
          }
        />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {categories.error !== null && (
        <ErrorState
          error={categories.error}
          onRetry={() => void categories.reload()}
        />
      )}
      {categories.data === null ? (
        categories.error === null && (
          <ListSkeleton label="Cargando las categorías…" rows={4} />
        )
      ) : categories.data.length === 0 ? (
        <EmptyState
          icon={Tags}
          title="Todavía no hay categorías"
          description={
            canManage
              ? 'Crea la primera, por ejemplo «Lácteos» o «Aseo».'
              : 'Quien administra el negocio puede crearlas.'
          }
        />
      ) : (
        <ul
          aria-label="Categorías, en orden alfabético"
          className="grid gap-0.5 rounded-lg border bg-card p-1"
        >
          {categories.data.map((category) => (
            <li
              key={category.id}
              className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-2.5 py-2"
            >
              <div className="grid min-w-0 gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 font-medium break-words">
                    {category.name}
                  </span>
                  {!category.active && <StatusBadge>Inactiva</StatusBadge>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {items(category.itemCount)}
                </span>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={locked || pending}
                    aria-label={`Cambiar el nombre de ${category.name}`}
                    onClick={() => {
                      clear();
                      setEditing(category);
                    }}
                  >
                    Cambiar nombre
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={locked || pending}
                    aria-label={`${category.active ? 'Desactivar' : 'Reactivar'} ${category.name}`}
                    onClick={() => setActive(category)}
                  >
                    {category.active ? 'Desactivar' : 'Reactivar'}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <CategoryModal
          path={path}
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onStale={categories.reload}
          onSaved={async () => {
            await categories.reload();
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function CategoryModal({
  path,
  category,
  onClose,
  onStale,
  onSaved,
}: {
  path: string;
  /** `null`: se crea una nueva. */
  category: CategoryDto | null;
  onClose: () => void;
  onStale: () => Promise<void>;
  onSaved: () => Promise<void>;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: category?.name ?? '' },
  });

  const submit = handleSubmit(async ({ name }) => {
    setFailure(null);
    try {
      await api.request<CategoryDto>(
        category ? `${path}/${category.id}` : path,
        category
          ? { method: 'PATCH', body: { name, revision: category.revision } }
          : { method: 'POST', body: { name } },
      );
      await onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CATEGORY_CHANGED') {
        setConflict(true);
        void onStale();
      }
      setFailure(applyFormErrors(setError, error, ['name']));
    }
  });

  return (
    <Modal
      title={category ? 'Cambiar nombre' : 'Nueva categoría'}
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Nombre"
          autoComplete="off"
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {conflict ? 'Cerrar' : 'Cancelar'}
          </Button>
          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Guardando…"
            disabled={conflict}
          >
            {category ? 'Guardar nombre' : 'Crear categoría'}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
