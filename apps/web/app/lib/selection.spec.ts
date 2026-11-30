import { describe, expect, it } from 'vitest';
import { pickById, readSelection, writeSelection } from './selection';

const items = [{ id: 'a' }, { id: 'b' }];
const idOf = (item: { id: string }) => item.id;

describe('pickById', () => {
  it('devuelve el elegido si sigue disponible', () => {
    expect(pickById(items, idOf, 'b')).toEqual({ id: 'b' });
  });

  it('cae en el primero si el elegido ya no está', () => {
    expect(pickById(items, idOf, 'z')).toEqual({ id: 'a' });
    expect(pickById(items, idOf, null)).toEqual({ id: 'a' });
  });

  it('devuelve null sin elementos', () => {
    expect(pickById([], idOf, 'a')).toBeNull();
  });
});

describe('selección guardada', () => {
  const ID = '0198c000-0000-7000-8000-000000000001';

  function memory() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
  }

  it('guarda y lee un id', () => {
    const storage = memory();
    writeSelection(storage, 'erp.businessId', ID);
    expect(readSelection(storage, 'erp.businessId')).toBe(ID);
    expect([...storage.data.values()]).toEqual([ID]);
  });

  it('solo guarda y acepta ids', () => {
    const storage = memory();
    writeSelection(storage, 'k', 'eyJhbGciOi.token.largo');
    expect(storage.data.size).toBe(0);
    storage.data.set('k', '<script>');
    expect(readSelection(storage, 'k')).toBeNull();
  });

  it('sigue funcionando sin almacenamiento disponible', () => {
    const denied = (): never => {
      throw new Error('denied');
    };
    const broken = { getItem: denied, setItem: denied };
    expect(readSelection(broken, 'k')).toBeNull();
    expect(() => writeSelection(broken, 'k', ID)).not.toThrow();
    expect(readSelection(null, 'k')).toBeNull();
  });
});
