import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  GONDERME_MADDELERI, type GondermeMaddesi, gondermeAdlari, gondermeEksikleri, gondermeEtkisi, gondermeKarari, gondermeSablonuOku,
} from './gonderme-kurallari.ts';

// Ekranın tam saydığı paket: her türde eksiksiz başlar, test tek alanı bozar.
const tam = (e: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'ORN-1', no: 'ORN-IE-1', part: 'ORN parça', rev: 'A', op: '10', target: 5, primary: 'f1', steps: [{ t: 'ORN adım' }],
  plan: [{ id: 'b1' }], st: {}, ...e,
});

describe('4471 gönderme eksikleri (T1)', () => {
  test('eksiksiz paket her türde boş liste', () => {
    assert.deepEqual(gondermeEksikleri(tam()), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'depo', st: { items: [{ code: 'ORN-K', qty: 1 }] } })), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'montaj', st: { bom: [{ code: 'ORN-M' }] } })), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'mark' })), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'boya' })), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'kalite' })), []);
  });

  test('her madde tek başına eksikken listede (şablonsuz tür kuralı)', () => {
    assert.deepEqual(gondermeEksikleri(tam({ steps: [] })), ['gonderme-adim']);
    assert.deepEqual(gondermeEksikleri(tam({ rev: '' })), ['gonderme-bilgi']);
    assert.deepEqual(gondermeEksikleri(tam({ target: 0 })), ['gonderme-bilgi']);
    assert.deepEqual(gondermeEksikleri(tam({ primary: null })), ['gonderme-resim']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'kalite', plan: [] })), ['gonderme-plan']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'kalite', st: { n: 0 } })), ['gonderme-plan']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'depo', st: { items: [{ code: '', qty: 1 }] } })), ['gonderme-liste']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'montaj', st: { bom: [] } })), ['gonderme-liste']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'boya', st: { dftMin: 90, dftMax: 60 } })), ['gonderme-liste']);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'mark', st: { fmt: '{PARCA}-{YY}' } })), ['gonderme-seri']);
  });

  test('tür kuralı: resim yalnız talaşlıda, plan yalnız muayenede gerekir', () => {
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'montaj', st: { bom: [{}] }, primary: null, plan: [] })), []);
    assert.deepEqual(gondermeEksikleri(tam({ plan: [] })), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'bilinmeyen', primary: null })), ['gonderme-resim']);
  });

  test('şablon "gerekmez" eksik saymaz, "gerekli" tür kuralı dışında da sayar; ölçülmeyen madde sayılmaz', () => {
    assert.deepEqual(gondermeEksikleri(tam({ steps: [], primary: null }), { 'gonderme-adim': false, 'gonderme-resim': false }), []);
    assert.deepEqual(gondermeEksikleri(tam({ opType: 'tesviye', primary: null, plan: [] }), { 'gonderme-resim': true, 'gonderme-plan': true }),
      ['gonderme-resim', 'gonderme-plan']);
    assert.deepEqual(gondermeEksikleri(tam(), { 'gonderme-liste': true, 'gonderme-seri': true }), []);
  });

  test('şablon pakette tmi.gonderme alanından okunur; tanımsız değer atılır', () => {
    const p = tam({ steps: [], tmi: { gonderme: { 'gonderme-adim': false, 'gonderme-resim': 'evet', yabanci: true } } });
    assert.deepEqual(gondermeSablonuOku(p), { 'gonderme-adim': false });
    assert.deepEqual(gondermeEksikleri(p), []);
  });

  test('bozuk gövde talaşlı sayılır, çökmez', () => {
    assert.deepEqual(gondermeEksikleri(null), ['gonderme-adim', 'gonderme-bilgi', 'gonderme-resim']);
  });
});

describe('4471 gönderme kararı (T2)', () => {
  test('etkiye göre ayrılır', () => {
    const etki: Record<GondermeMaddesi, unknown> = {
      'gonderme-adim': 'durdur', 'gonderme-bilgi': 'sor', 'gonderme-resim': 'gec', 'gonderme-plan': undefined, 'gonderme-liste': 'gec', 'gonderme-seri': 'xx',
    };
    assert.deepEqual(gondermeKarari(GONDERME_MADDELERI, (m) => gondermeEtkisi(etki[m])), {
      durdur: ['gonderme-adim', 'gonderme-plan', 'gonderme-seri'], sor: ['gonderme-bilgi'], gec: ['gonderme-resim', 'gonderme-liste'],
    });
  });
  test('okunamayan değer Durdurur', () => {
    assert.equal(gondermeEtkisi(null), 'durdur');
    assert.equal(gondermeEtkisi('Uyarır'), 'durdur');
  });
  test('adlar madde sırasıyla', () => {
    assert.deepEqual(gondermeAdlari(['gonderme-adim', 'gonderme-resim']), ['Operasyon adımı', 'Teknik resim']);
  });
});
