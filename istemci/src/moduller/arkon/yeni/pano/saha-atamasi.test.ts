import { describe, expect, it } from 'vitest';
import type { Pkg, User } from '../../../../../../arkon/shared/model.ts';
import { SAHA_REDLERI, sahaHedefReddi, type SahaHedefi } from './kurallar.ts';
import { kisiSeritleri } from './PlanKuyrugu.tsx';

// Kart 3784: Hazırlık işi aynı istasyonda başka makineye ya da kişiye verir; tür kilidi ve bölünmüş iş ekranda da reddedilir.
const is = (x: Partial<Pkg> & { yer?: { tur: 'makine' | 'kisi'; id: number } }): Pkg => ({
  id: 'tmi-1', no: 'ORN-1', machine: 'ORN-T', mc: 'ORN-T1', status: 'published',
  tmi: { emirId: 1, isEmriId: 1, opNo: 10, ...(x.yer ? { yer: x.yer } : {}) }, ...x,
} as unknown as Pkg);
const makine = (kod: string, st = 'ORN-T'): SahaHedefi => ({ tur: 'makine', kod, ad: kod, st });
const M = { tur: 'makine', id: 5 } as const;

describe('saha ataması hedef reddi', () => {
  it('aynı istasyonun başka makinesine verilir', () => {
    expect(sahaHedefReddi(is({}), makine('ORN-T2'), M, false)).toBeNull();
  });
  it('TMI dışı, bölünmüş, kaynaksız iş reddedilir', () => {
    expect(sahaHedefReddi(is({ id: 'p-1' }), makine('ORN-T2'), M, false)).toBe(SAHA_REDLERI.tmi);
    expect(sahaHedefReddi(is({}), makine('ORN-T2'), M, true)).toBe(SAHA_REDLERI.bolunmus);
    expect(sahaHedefReddi(is({}), makine('ORN-T2'), null, false)).toBe(SAHA_REDLERI.kaynaksiz);
  });
  it('tür kilidi: makine işi kişiye, kişi işi makineye verilmez', () => {
    expect(sahaHedefReddi(is({}), { tur: 'kisi', kod: '7', ad: 'ORN Kişi' }, M, false)).toBe(SAHA_REDLERI.kisiye);
    expect(sahaHedefReddi(is({}), makine('ORN-T2'), { tur: 'kisi', id: 7 }, false)).toBe(SAHA_REDLERI.makineye);
  });
  it('başka istasyon ve aynı yer reddedilir', () => {
    expect(sahaHedefReddi(is({}), makine('ORN-F1', 'ORN-F'), M, false)).toBe(SAHA_REDLERI.istasyon);
    expect(sahaHedefReddi(is({}), makine('ORN-T1'), M, false)).toBe(SAHA_REDLERI.ayni);
    expect(sahaHedefReddi(is({}), { tur: 'kisi', kod: '7', ad: 'x' }, { tur: 'kisi', id: 7 }, false)).toBe(SAHA_REDLERI.ayni);
  });
});

describe('kişi şeritleri', () => {
  const kisiler = [
    { id: '7', name: 'ORN Bir', role: 'operator', st: 'ORN-T' },
    { id: '8', name: 'ORN İki', role: 'operator', sts: ['ORN-F'] },
  ] as unknown as User[];
  it('görünen istasyonun kişileri ve kişi kaynaklı işler; listede olmayan kişi kimlikle', () => {
    const l = kisiSeritleri(kisiler, ['ORN-T'], [is({ yer: { tur: 'kisi', id: 9 } }), is({ id: 'tmi-2', yer: M })]);
    expect(l.map((k) => [k.id, k.ad, k.isler.length])).toEqual([['9', 'Kişi 9', 1], ['7', 'ORN Bir', 0]]);
  });
});
