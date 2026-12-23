import type { MemberDto, StoreDto, UpdateMemberRequest } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Avatar } from '@/components/shared/avatar';
import { FormActions } from '@/components/shared/form-actions';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { isStale, type TeamActor } from '@/lib/team';
import { memberAccessSchema } from '@/lib/validation';
import { AccessFields, type AccessValues } from './access-fields';

export function EditMemberDialog({
  path,
  member,
  actor,
  stores,
  onClose,
  onSaved,
  onStale,
}: {
  path: string;
  member: MemberDto;
  actor: TeamActor;
  stores: StoreDto[];
  onClose: () => void;
  onSaved: () => void;
  onStale: (message: string) => void;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { isSubmitting },
  } = useForm<AccessValues>({
    resolver: zodResolver(memberAccessSchema),
    defaultValues: {
      roles: member.roles,
      allStores: member.storeIds.length === 0,
      storeIds: member.storeIds,
    },
  });

  const submit = handleSubmit(async ({ roles, allStores, storeIds }) => {
    setFailure(null);
    const body: UpdateMemberRequest = {
      roles,
      storeIds: allStores ? [] : storeIds,
      revision: member.revision,
    };
    try {
      await api.request(path, { method: 'PATCH', body });
      onSaved();
    } catch (error) {
      if (isStale(error)) onStale(error.message);
      else {
        setFailure(applyFormErrors(setError, error, ['roles', 'storeIds']));
      }
    }
  });

  return (
    <Modal
      title={member.name}
      description={member.email}
      media={<Avatar name={member.name} />}
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <AccessFields
          control={control}
          allStoresField={register('allStores')}
          actor={actor}
          stores={stores}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting} pendingLabel="Guardando…">
            Guardar cambios
          </SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}
