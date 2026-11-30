import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { DEMO_BUSINESS } from '@/lib/demo/data';

export const Route = createFileRoute('/_app/ajustes')({
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <>
      <PageHeader title="Ajustes" description="Datos y módulos del negocio." />
      <Card>
        <CardContent className="grid gap-2 text-sm">
          <p>
            <strong>Negocio:</strong> {DEMO_BUSINESS.name}
          </p>
          <p>
            <strong>Local:</strong> {DEMO_BUSINESS.store}
          </p>
          <p className="text-muted-foreground">
            En la plantilla, los módulos se activan desde la barra superior.
          </p>
        </CardContent>
      </Card>
    </>
  );
}
