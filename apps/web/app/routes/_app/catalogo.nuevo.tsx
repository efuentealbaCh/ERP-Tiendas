import type { CategoryDto } from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { ProductForm, ServiceForm } from '@/components/catalog/item-form';
import { BackLink } from '@/components/shared/back-link';
import { ResourceView } from '@/components/shared/feedback';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { useCatalogAccess } from '@/hooks/use-catalog-access';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { toast } from '@/lib/toast';

interface NewItemSearch {
  tipo: 'producto' | 'servicio';
}

export const Route = createFileRoute('/_app/catalogo/nuevo')({
  validateSearch: (search: Record<string, unknown>): NewItemSearch => ({
    tipo: search.tipo === 'servicio' ? 'servicio' : 'producto',
  }),
  component: NewItemPage,
});

function NewItemPage() {
  const { tipo } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { membership } = useBusiness();
  const { canManage } = useCatalogAccess();
  const { businessId } = membership;
  const categories = useResource(`categories|${businessId}`, () =>
    api.request<CategoryDto[]>(businessPath(businessId, '/catalog/categories')),
  );

  return (
    <div className="grid w-full max-w-5xl grid-cols-[minmax(0,1fr)] gap-7">
      <BackLink to="/catalogo">Catálogo</BackLink>
      <PageHeader
        title={tipo === 'servicio' ? 'Nuevo servicio' : 'Nuevo producto'}
        description={
          tipo === 'servicio'
            ? 'La foto se agrega después de crearlo.'
            : 'La foto y los precios por local se agregan después de crearlo.'
        }
      />
      {!canManage ? (
        <Notice static tone="warning">
          Crear productos y servicios le corresponde a quien administra todos
          los locales del negocio.
        </Notice>
      ) : (
        <ResourceView resource={categories}>
          {(data) => {
            const Form = tipo === 'servicio' ? ServiceForm : ProductForm;
            return (
              <Form
                key={tipo}
                categories={data}
                onSaved={(saved) => {
                  toast(`Creamos «${saved.name}».`);
                  void navigate({
                    to: '/catalogo/$itemId',
                    params: { itemId: saved.id },
                    replace: true,
                  });
                }}
              />
            );
          }}
        </ResourceView>
      )}
    </div>
  );
}
