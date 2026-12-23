import type { BusinessDto } from '@app/types';
import { useState } from 'react';
import { ImageUpload } from '@/components/shared/image-upload';
import { Section } from '@/components/shared/section';
import { useBusiness, useChangeLock } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { cn } from '@/lib/utils';

const FRAME = 'size-28 rounded-xl bg-muted';

/**
 * El logo del negocio; sin logo, o si no carga, la inicial de su nombre. No
 * cambia la revisión del negocio, así que no choca con el formulario de datos.
 */
export function LogoSection() {
  const { business, readOnly, reload } = useBusiness();
  const { accountRequired } = useChangeLock('settings.manage');
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = business.logo?.fullUrl ?? null;

  return (
    <Section
      title="Logo"
      description="Aparece junto al nombre del negocio en todo el sistema."
    >
      <ImageUpload<BusinessDto>
        path={businessPath(business.id, '/logo')}
        noun="logo"
        editable={!accountRequired}
        hasImage={business.logo !== null}
        disabled={readOnly}
        onChanged={reload}
        image={(previewUrl) => {
          const src = previewUrl ?? (url === failedUrl ? null : url);
          return src ? (
            <img
              src={src}
              alt={
                previewUrl
                  ? 'Vista previa del logo elegido'
                  : `Logo de ${business.name}`
              }
              onError={() => setFailedUrl(src)}
              className={cn(FRAME, 'object-contain')}
            />
          ) : (
            <div
              role="img"
              aria-label="Sin logo"
              className={cn(
                FRAME,
                'grid place-items-center text-4xl font-semibold text-muted-foreground',
              )}
            >
              <span aria-hidden>
                {Array.from(business.name.trim())[0]?.toLocaleUpperCase(
                  'es-CL',
                )}
              </span>
            </div>
          );
        }}
      />
    </Section>
  );
}
