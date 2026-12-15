import { describe, expect, it } from 'bun:test';
import {
  barcodeCandidates,
  expandUpcE,
  isValidBarcode,
  normalizeBarcode,
} from './barcode.js';

describe('normalizeBarcode', () => {
  it.each([
    ['EAN-13', '4006381333931', '4006381333931'],
    ['EAN-8', '96385074', '96385074'],
    ['UPC-A, como EAN-13', '036000291452', '0036000291452'],
    ['UPC-E, expandido', '04252614', '0042100005264'],
    ['espacios en los bordes', '  4006381333931\t', '4006381333931'],
    [
      'EAN-13 que empieza con 2 (sin balanza)',
      '2000000000008',
      '2000000000008',
    ],
  ])('acepta %s', (_case, code, normalized) => {
    expect(normalizeBarcode(code)).toBe(normalized);
    expect(isValidBarcode(code)).toBe(true);
  });

  it('da lo mismo con un UPC-A y su EAN-13 (R11)', () => {
    expect(normalizeBarcode('036000291452')).toBe(
      normalizeBarcode('0036000291452'),
    );
  });

  it.each([
    ['EAN-13 con verificador incorrecto', '4006381333932'],
    ['EAN-8 y UPC-E incorrectos', '96385075'],
    ['UPC-A incorrecto', '036000291453'],
    ['letras', '40063813339A1'],
    ['espacios dentro', '4006381 333931'],
    ['vacío', ''],
    ['7 dígitos', '9638507'],
    ['9 dígitos', '963850740'],
    ['10 dígitos', '9638507400'],
    ['11 dígitos', '03600029145'],
    ['14 dígitos', '14006381333938'],
    ['un código interno', 'PAN-001'],
  ])('rechaza %s', (_case, code) => {
    expect(normalizeBarcode(code)).toBeNull();
    expect(isValidBarcode(code)).toBe(false);
  });
});

describe('expandUpcE', () => {
  it.each([
    ['0', '01234505', '012000003455'],
    ['1', '01234514', '012100003454'],
    ['2', '01234523', '012200003453'],
    ['3', '01234531', '012300000451'],
    ['4', '01234543', '012340000053'],
    ['5', '01234558', '012345000058'],
    ['6', '01234565', '012345000065'],
    ['7', '01234572', '012345000072'],
    ['8', '01234589', '012345000089'],
    ['9', '01234596', '012345000096'],
  ])('expande uno terminado en %s', (_last, upcE, upcA) => {
    expect(expandUpcE(upcE)).toBe(upcA);
  });

  it.each([
    ['verificador incorrecto', '01234506'],
    ['sistema distinto de 0 y 1', '21234505'],
    ['largo distinto de 8', '0123450'],
    ['letras', '0123450A'],
  ])('rechaza %s', (_case, code) => {
    expect(expandUpcE(code)).toBeNull();
  });

  it('acepta el sistema 1', () => {
    expect(expandUpcE('11234502')).toBe('112000003452');
  });
});

describe('barcodeCandidates', () => {
  it('prueba un código de 8 dígitos tal cual y después como UPC-E', () => {
    // Válido como EAN-8 y como UPC-E a la vez.
    expect(barcodeCandidates('01234565')).toEqual([
      '01234565',
      '0012345000065',
    ]);
  });

  it('un UPC-E que no es EAN-8 válido llega ya expandido', () => {
    expect(barcodeCandidates('01234505')).toEqual(['0012000003455']);
  });

  it('un EAN-8 que no es UPC-E se busca solo tal cual', () => {
    expect(barcodeCandidates('96385074')).toEqual(['96385074']);
  });

  it('un EAN-13 o UPC-A se busca normalizado', () => {
    expect(barcodeCandidates('036000291452')).toEqual(['0036000291452']);
  });

  it('nada para un código inválido', () => {
    expect(barcodeCandidates('123')).toEqual([]);
  });
});
