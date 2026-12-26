import type {
  InvitationPendingDetails,
  InvitationSentResponse,
  StoreDto,
} from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, type Control } from 'react-hook-form';
import { FormActions } from '@/components/shared/form-actions';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import type { TeamActor } from '@/lib/team';
import { inviteSchema } from '@/lib/validation';
import { AccessFields, type AccessValues } from './access-fields';

type InviteValues = AccessValues & { email: string };

export function InviteDialog({
  path,
  actor,
  stores,
  onClose,
  onSent,
  onPending,
}: {
  path: string;
  actor: TeamActor;
  stores: StoreDto[];
  onClose: () => void;
  onSent: (sent: InvitationSentResponse) => void;
  onPending: () => void;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const resend = useAction();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      email: '',
      roles: [],
      allStores: actor.storeIds.length === 0,
      storeIds: [],
    },
  });

  const submit = handleSubmit(async ({ email, roles, allStores, storeIds }) => {
    setFailure(null);
    setPendingId(null);
    try {
      onSent(
        await api.request<InvitationSentResponse>(path, {
          method: 'POST',
          body: { email, roles, storeIds: allStores ? [] : storeIds },
        }),
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVITATION_PENDING') {
        const details = error.details as InvitationPendingDetails | undefined;
        setPendingId(details?.invitationId ?? null);
        onPending();
      }
      setFailure(
        applyFormErrors(setError, error, ['email', 'roles', 'storeIds']),
      );
    }
  });

  return (
    <Modal
      title="Invitar persona"
      description="Le enviamos un enlace por correo. Vence en 24 horas."
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Correo"
          type="email"
          autoComplete="off"
          data-autofocus
          error={errors.email?.message}
          {...register('email')}
        />
        <AccessFields
          control={control as unknown as Control<AccessValues>}
          allStoresField={register('allStores')}
          actor={actor}
          stores={stores}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        {resend.error && <Notice tone="error">{resend.error}</Notice>}
        {pendingId && (
          <Button
            type="button"
            variant="outline"
            disabled={resend.pending}
            onClick={() =>
              void resend.run(async () => {
                onSent(
                  await api.request<InvitationSentResponse>(
                    `${path}/${pendingId}/resend`,
                    { method: 'POST' },
                  ),
                );
              })
            }
          >
            Reenviar la invitación pendiente
          </Button>
        )}
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting}>Enviar invitación</SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}
