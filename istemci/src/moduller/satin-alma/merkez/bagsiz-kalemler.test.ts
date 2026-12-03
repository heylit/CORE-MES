import { afterEach, describe, expect, it } from 'vitest';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from './store.ts';
import { unlinkedItems } from './memory.ts';
import type { PurchaseRequest } from './tipler.ts';

const talep = (id: string, status: PurchaseRequest['status']): PurchaseRequest =>
  ({ id, no: id, title: 'Deneme', status, items: [{ id: `${id}-1`, name: 'Deneme sert krom kaplama', qty: 1, unit: 'adet' }] }) as unknown as PurchaseRequest;

// Ad dizini (matIndex) S.ver'e göre önbellektedir; sürüm artmazsa sonraki test önceki testin kartını görür.
afterEach(() => { S.requests = {}; S.materials = {}; S.ver += 1; });

describe('Kataloğa bağla listesi (3984)', () => {
  it('iptal talebin bağsız kalemi listelenmez; açık talebinki listelenir', () => {
    S.requests = { a: talep('a', 'cancelled'), b: talep('b', 'draft') };
    expect(unlinkedItems().map((x) => x.r.id)).toEqual(['b']);
  });
});

describe('Kataloğa bağla birim denetimi (3984)', () => {
  it('kalem ve kart birimi farklıysa uyuşmaz; büyük-küçük harf ve boş birim uyuşmazlık sayılmaz', async () => {
    const { birimUyusmaz } = await import('./calc.ts');
    expect(birimUyusmaz('adet', 'kg')).toBe(true);
    expect(birimUyusmaz('Adet', 'adet')).toBe(false);
    expect(birimUyusmaz('', 'kg')).toBe(false);
  });
  it('adı ya da takma adı tutan kart birimi farklıysa kalem bağlı sayılmaz ve bağla listesinde kalır; birimi tutan kartla eşleşir', async () => {
    const { matOf } = await import('./calc.ts');
    S.ver += 1;
    S.materials = { m1: { id: 'm1', code: 'HZ-ORN-1', name: 'Deneme kaplama', unit: 'kg', aliases: ['Deneme sert krom kaplama'] } } as unknown as typeof S.materials;
    S.requests = { b: talep('b', 'draft') };
    expect(matOf({ name: 'Deneme sert krom kaplama', unit: 'adet' })).toBeNull();
    expect(unlinkedItems().map((x) => x.r.id)).toEqual(['b']);
    expect(matOf({ name: 'Deneme sert krom kaplama', unit: 'KG' })).toBe('m1');
    expect(matOf({ materialId: 'm1', name: 'baska ad', unit: 'adet' })).toBe('m1');
  });
});
