import type {
  InvitationDto,
  InvitationSentResponse,
  MemberDto,
} from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { ListSkeleton, ResourceView } from '@/components/shared/feedback';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { InvitationsTable } from '@/components/team/invitations-table';
import { MembersTable } from '@/components/team/members-table';
import { TeamDialogs } from '@/components/team/team-dialogs';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusiness, useChangeLock } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import type { TeamActor, TeamDialog } from '@/lib/team';
import { toast } from '@/lib/toast';

export const Route = createFileRoute('/_app/equipo')({ component: TeamGate });

function announceSent({ invitation, delivery }: InvitationSentResponse) {
  if (delivery === 'queued') {
    toast(`Enviamos la invitación a ${invitation.email}.`);
  } else {
    toast(
      `La invitación de ${invitation.email} quedó guardada, pero no pudimos enviar el correo. Usa «Reenviar».`,
      'warning',
    );
  }
}

/** Con un cajero activo el equipo no se lee: exige la cuenta (D5). */
function TeamGate() {
  const { acting } = useBusiness();
  if (!acting) return <TeamPage />;
  return (
    <>
      <PageHeader
        title="Equipo"
        description="Quién entra a este negocio, con qué rol y en qué locales."
      />
      <Notice tone="warning" static>
        <strong>Hay un cajero activo.</strong> El equipo, con sus correos e
        invitaciones, se ve solo con tu cuenta. Cierra sesión e ingresa con tu
        correo y clave.
      </Notice>
    </>
  );
}

function TeamPage() {
  const { membership, stores, acting } = useBusiness();
  const { locked } = useChangeLock('members.manage');
  const actor: TeamActor = { ...membership, acting };
  const { refresh } = useAuth();
  const { businessId } = membership;
  const path = (suffix: string) => businessPath(businessId, suffix);

  const members = useResource(
    `members|${businessId}`,
    () => api.request<MemberDto[]>(path('/members')),
    { cache: true },
  );
  const invitations = useResource(
    `invitations|${businessId}`,
    () => api.request<InvitationDto[]>(path('/invitations')),
    { cache: true },
  );
  const [dialog, setDialog] = useState<TeamDialog | null>(null);
  const resend = useAction();

  const closeAndReload = () => {
    setDialog(null);
    void members.reload();
    void invitations.reload();
  };

  const sendAgain = (invitation: InvitationDto) =>
    void resend.run(async () => {
      try {
        announceSent(
          await api.request<InvitationSentResponse>(
            path(`/invitations/${invitation.id}/resend`),
            { method: 'POST' },
          ),
        );
      } finally {
        void invitations.reload();
      }
    });

  return (
    <>
      <PageHeader
        title="Equipo"
        description="Quién entra a este negocio, con qué rol y en qué locales."
        actions={
          <Button
            type="button"
            disabled={locked}
            onClick={() => setDialog({ kind: 'invite' })}
          >
            <UserPlus aria-hidden />
            Invitar persona
          </Button>
        }
      />
      <ResourceView
        resource={members}
        loading={<ListSkeleton label="Cargando el equipo…" rows={6} media />}
      >
        {(rows) => (
          <MembersTable
            members={rows}
            stores={stores}
            actor={actor}
            locked={locked}
            onOpen={setDialog}
          />
        )}
      </ResourceView>

      {resend.error && <Notice tone="error">{resend.error}</Notice>}
      <ResourceView resource={invitations} loading={null}>
        {(rows) =>
          rows.length > 0 && (
            <section
              aria-labelledby="invitations-title"
              className="grid grid-cols-[minmax(0,1fr)] gap-2 pt-3"
            >
              <h2 id="invitations-title" className="font-semibold">
                Invitaciones sin aceptar
              </h2>
              <InvitationsTable
                invitations={rows}
                stores={stores}
                actor={actor}
                locked={locked || resend.pending}
                onResend={sendAgain}
                onRevoke={(invitation) =>
                  setDialog({ kind: 'revoke', invitation })
                }
              />
            </section>
          )
        }
      </ResourceView>

      {dialog && (
        <TeamDialogs
          dialog={dialog}
          businessId={businessId}
          actor={actor}
          stores={stores}
          onClose={() => setDialog(null)}
          onDone={(text) => {
            toast(text);
            closeAndReload();
          }}
          onSent={(sent) => {
            announceSent(sent);
            closeAndReload();
          }}
          onPending={() => void invitations.reload()}
          onStale={(message) => {
            toast(message, 'error');
            closeAndReload();
            void refresh();
          }}
        />
      )}
    </>
  );
}
