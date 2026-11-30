import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { DataTable } from '@/components/shared/data-table';
import { FormField } from '@/components/shared/form-field';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { newBusinessSchema } from '@/lib/validation';

// Área del operador: sin menú de negocio y sin acceso a los datos de ninguno.
export const Route = createFileRoute('/plataforma')({
  ssr: false,
  component: PlatformPage,
});

interface BusinessRow {
  id: string;
  name: string;
  ownerEmail: string;
  invited: boolean;
}

function PlatformPage() {
  const [businesses, setBusinesses] = useState<BusinessRow[]>([
    {
      id: 'b1',
      name: 'Comercial de ejemplo',
      ownerEmail: 'duena@example.com',
      invited: false,
    },
  ]);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof newBusinessSchema>>({
    resolver: zodResolver(newBusinessSchema),
  });

  return (
    <main className="mx-auto grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-6 p-4 lg:p-8">
      <p className="rounded-md bg-warning-surface px-4 py-2 text-sm text-warning">
        <strong>Plantilla con datos de ejemplo.</strong> No se crea ningún
        negocio ni se envían correos.
      </p>
      <PageHeader
        title="Plataforma"
        description="El operador crea cada negocio e invita a su primer dueño."
      />
      <Card>
        <CardContent>
          <form
            noValidate
            method="post"
            className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={handleSubmit((values) => {
              setBusinesses((current) => [
                ...current,
                {
                  id: crypto.randomUUID(),
                  name: values.businessName,
                  ownerEmail: values.ownerEmail,
                  invited: true,
                },
              ]);
              reset();
            })}
          >
            <FormField
              label="Nombre del negocio"
              error={errors.businessName?.message}
              {...register('businessName')}
            />
            <FormField
              label="Correo del dueño"
              type="email"
              error={errors.ownerEmail?.message}
              {...register('ownerEmail')}
            />
            <Button type="submit" className="sm:mt-5">
              Crear e invitar
            </Button>
          </form>
        </CardContent>
      </Card>
      <DataTable
        caption="Negocios"
        rows={businesses}
        columns={[
          { header: 'Negocio', cell: (row) => row.name },
          { header: 'Dueño', cell: (row) => row.ownerEmail },
          {
            header: 'Estado',
            cell: (row) =>
              row.invited ? (
                <StatusBadge tone="warning">Invitación pendiente</StatusBadge>
              ) : (
                <StatusBadge tone="success">Activo</StatusBadge>
              ),
          },
        ]}
      />
    </main>
  );
}
