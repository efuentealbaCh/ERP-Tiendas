/** La capa de los servicios del operador, para la api y para sus comandos. */
import { Layer } from 'effect';
import { AuditService } from '../audit/audit.service';
import { InvitationIssuer } from '../members/invitation-issuer';
import { OperatorsService } from './operators.service';
import { PlatformService } from './platform.service';

/** Pide `PlatformDbService`, `EmailSenderService` y `AppConfigService`. */
export const platformLayer = Layer.mergeAll(
  PlatformService.layer,
  OperatorsService.layer,
).pipe(
  Layer.provide(InvitationIssuer.layer),
  Layer.provide(AuditService.layer),
);
