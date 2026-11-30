/**
 * Comprueba que un consumidor CommonJS, como la api y los workers, puede usar
 * los paquetes compartidos compilados. Se compila a `require()` y se ejecuta con
 * Node sin cargadores de TypeScript, así que falla si `exports` apunta a código
 * fuente, si falta compilar o si el ESM emitido no se puede cargar.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { PAYMENT_METHODS, type PaymentMethod } from '@app/types';
import {
  assignableRoles,
  can,
  cleanLine,
  cleanText,
  formatClp,
  formatPhone,
  formatRut,
  isNameTaken,
  nameKey,
  normalizePhone,
  normalizeRut,
  roundCashTotal,
} from '@app/utils';

for (const name of ['@app/types', '@app/utils']) {
  const resolved = require.resolve(name);
  assert.ok(
    resolved.endsWith(path.join('dist', 'index.js')),
    `${name} no resuelve a su compilado: ${resolved}`,
  );
}

const method: PaymentMethod = 'cash';
assert.ok(PAYMENT_METHODS.includes(method));
assert.equal(formatClp(12990), '$12.990');
assert.equal(roundCashTotal(1006), 1010);
assert.equal(can('owner', 'settings.manage'), true);
assert.ok(assignableRoles(['owner']).includes('owner'));
assert.equal(normalizeRut('12.345.678-5'), '12345678-5');
assert.equal(formatRut('12345678-5'), '12.345.678-5');
assert.equal(normalizePhone('9 1234 5678'), '+56912345678');
assert.equal(formatPhone('+56912345678'), '+56 9 1234 5678');
assert.equal(cleanLine(' Pan\u200b  amasado '), 'Pan amasado');
assert.equal(cleanText('  uno  '), 'uno');
assert.equal(nameKey('Lácteos Ñuble'), 'lacteos ñuble');
assert.equal(isNameTaken('CAFE', [{ id: '1', name: 'Café' }]), true);
