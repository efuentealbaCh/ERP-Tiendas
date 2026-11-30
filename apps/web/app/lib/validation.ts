import { z } from 'zod';

/*
 * Esquemas de formularios. Deben reflejar los DTO de la api cuando existan.
 * El largo mínimo de la clave es provisorio: lo fija la tarea T1.3.
 */
export const MIN_PASSWORD_LENGTH = 10;

const email = z.email('Escribe un correo válido');

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Escribe tu contraseña'),
});

export const invitationSchema = z
  .object({
    name: z.string().trim().min(1, 'Escribe tu nombre'),
    password: z
      .string()
      .min(
        MIN_PASSWORD_LENGTH,
        `Usa al menos ${MIN_PASSWORD_LENGTH} caracteres`,
      ),
    confirmation: z.string(),
  })
  .refine((values) => values.password === values.confirmation, {
    path: ['confirmation'],
    message: 'Las contraseñas no coinciden',
  });

export const newBusinessSchema = z.object({
  businessName: z.string().trim().min(1, 'Escribe el nombre del negocio'),
  ownerEmail: email,
});
