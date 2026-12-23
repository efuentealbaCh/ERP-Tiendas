import type { CategoryDto, UpdateCategoryRequest } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Eye, EyeOff, Pencil, Plus, Tags } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { BackLink } from '@/components/shared/back-link';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, ListSkeleton } from '@/components/shared/feedback';
import { FormActions } from '@/components/shared/form-actions';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { RowMenu } from '@/components/shared/row-menu';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useAction } from '@/hooks/use-action';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { cn } from '@/lib/utils';
import { categoryFormSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/catalogo/categorias')({
  component: CategoriesPage,
});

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
      <BackLink to="/catalogo">Catálogo</BackLink>
      <PageHeader
        title="Categorías"
        description="Una categoría desactivada deja de ofrecerse, pero lo que ya la tiene la conserva."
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
        <DataTable
          caption="Categorías, en orden alfabético"
          rows={categories.data}
          rowKey={(category) => category.id}
          columns={[
            {
              header: 'Nombre',
              className: 'w-full',
              cell: (category) => (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Link
                    to="/catalogo"
                    search={{ categoria: category.id }}
                    data-row-action
                    className={cn(ROW_ACTION, 'min-w-0 wrap-anywhere')}
                  >
                    {category.name}
                  </Link>
                  {!category.active && <StatusBadge>Inactiva</StatusBadge>}
                </div>
              ),
            },
            {
              header: 'Ítems',
              numeric: true,
              className: 'text-muted-foreground',
              cell: (category) => category.itemCount,
            },
            {
              header: 'Acciones',
              hideHeader: true,
              className: 'w-12 text-right',
              cell: (category) =>
                canManage && (
                  <RowMenu
                    label={`Acciones de ${category.name}`}
                    disabled={locked || pending}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        clear();
                        setEditing(category);
                      }}
                    >
                      <Pencil aria-hidden />
                      Cambiar nombre
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setActive(category)}>
                      {category.active ? (
                        <EyeOff aria-hidden />
                      ) : (
                        <Eye aria-hidden />
                      )}
                      {category.active ? 'Desactivar' : 'Reactivar'}
                    </DropdownMenuItem>
                  </RowMenu>
                ),
            },
          ]}
        />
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
        <FormActions
          cancelLabel={conflict ? 'Cerrar' : undefined}
          onClose={onClose}
        >
          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Guardando…"
            disabled={conflict}
          >
            {category ? 'Guardar nombre' : 'Crear categoría'}
          </SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}
