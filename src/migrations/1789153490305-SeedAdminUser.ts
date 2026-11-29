import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seed del primer usuario del sistema — sin esto, en cuanto `UsersController`
 * quede protegido por `AuthGuard` (ver commit que aplica el guard), no habría
 * forma de crear ningún usuario sin ya tener una sesión. Mismo criterio que
 * el seed conceptual de `business_profile` (una fila base para no arrancar
 * en un estado sin salida).
 *
 * SEGURIDAD: el hash de abajo corresponde al password `ChangeMe123` — a
 * propósito un valor conocido y documentado (ver CLAUDE.md regla 21 y
 * README de despliegue), NO un secreto real. Es responsabilidad de quien
 * despliega cambiarlo en el primer login; este seed vive en el historial
 * de git de este repo, así que cualquiera con acceso al código conoce este
 * password hasta que se cambie.
 */
export class SeedAdminUser1789153490305 implements MigrationInterface {
  name = 'SeedAdminUser1789153490305';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "roles" ("id", "name", "description")
      VALUES (uuid_generate_v4(), 'Administrador', 'Rol con acceso completo — creado por el seed inicial del sistema')
    `);

    await queryRunner.query(`
      INSERT INTO "users" ("id", "username", "password_hash", "role_id", "active")
      SELECT uuid_generate_v4(), 'admin', '$2b$12$B7lQ/SJ2E4/gqwGOUCZonun4aJUIidTpk8QGqt09fmbiJI2D0sfcK', "id", true
      FROM "roles" WHERE "name" = 'Administrador'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "users" WHERE "username" = 'admin'`);
    await queryRunner.query(
      `DELETE FROM "roles" WHERE "name" = 'Administrador'`,
    );
  }
}
