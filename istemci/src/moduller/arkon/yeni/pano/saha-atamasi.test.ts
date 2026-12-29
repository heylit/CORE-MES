import { describe, expect, it } from 'vitest';
import type { Pkg, User } from '../../../../../../arkon/shared/model.ts';
import { SAHA_REDLERI, baskaIstasyonUyarisi, sahaHedefReddi, type SahaHedefi } from './kurallar.ts';
import type { Plant } from '../../../../../../arkon/shared/model.ts';
import { kisiSutunlari, tahtaIsleri } from '../takip/tahta.ts';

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
  it('parça yalnız aynı istasyona verilir', () => {
    const parca = is({ tmi: { emirId: 1, isEmriId: 1, opNo: 10, parca: { no: 2, adet: 5, toplam: 2 } } } as Partial<Pkg>);
    expect(sahaHedefReddi(parca, makine('ORN-T2'), M, false)).toBeNull();
    expect(sahaHedefReddi(parca, makine('ORN-F1', 'ORN-F'), M, false)).toBe(SAHA_REDLERI.parcaIstasyon);
  });
  it('başka istasyon reddedilmez (onayla verilir), aynı yer reddedilir', () => {
    expect(sahaHedefReddi(is({}), makine('ORN-F1', 'ORN-F'), M, false)).toBeNull();
    expect(sahaHedefReddi(is({}), makine('ORN-T1'), M, false)).toBe(SAHA_REDLERI.ayni);
    expect(sahaHedefReddi(is({}), { tur: 'kisi', kod: '7', ad: 'x' }, { tur: 'kisi', id: 7 }, false)).toBe(SAHA_REDLERI.ayni);
  });
});

describe('başka istasyon onayı', () => {
  const tesis = {
    wcs: [{ id: 'ORN-W', name: 'ORN Merkez' }],
    sts: [{ id: 'ORN-T', name: 'Torna', wc: 'ORN-W', t: 'cnc' }, { id: 'ORN-F', name: 'Freze', wc: 'ORN-W', t: 'cnc' }, { id: 'ORN-K', name: 'Kalite', wc: 'ORN-W', t: 'kalite' }],
    mcs: [],
  } as unknown as Plant;
  it('planın istasyonunda onay yok; başka istasyonda var, başka tipte tipi de söyler; kişide yok', () => {
    expect(baskaIstasyonUyarisi(tesis, 'ORN-T', makine('ORN-T2'))).toBeNull();
    const f = baskaIstasyonUyarisi(tesis, 'ORN-T', makine('ORN-F1', 'ORN-F'));
    expect(f).toContain('başka istasyonda (ORN-F; plan ORN-T)');
    expect(f).not.toContain('tipi farklı');
    expect(baskaIstasyonUyarisi(tesis, 'ORN-T', makine('ORN-K1', 'ORN-K'))).toContain('İstasyon tipi farklı: Talaşlı imalat yerine Kalite kontrol');
    expect(baskaIstasyonUyarisi(tesis, 'ORN-T', { tur: 'kisi', kod: '7', ad: 'x' })).toBeNull();
  });
});

describe('kişi sütunları', () => {
  const kisiler = [
    { id: '7', name: 'ORN Bir', role: 'operator', st: 'ORN-T' },
    { id: '8', name: 'ORN İki', role: 'operator', sts: ['ORN-F'] },
  ] as unknown as User[];
  it('görünen istasyonun kişileri ve kişi kaynaklı işler; listede olmayan kişi kimlikle', () => {
    const l = kisiSutunlari(kisiler, ['ORN-T'], tahtaIsleri([is({ yer: { tur: 'kisi', id: 9 } }), is({ id: 'tmi-2', yer: M })], {}, []));
    expect(l.map((k) => [k.id, k.ad, k.isler.length])).toEqual([['kisi:9', 'Kişi 9', 1], ['kisi:7', 'ORN Bir', 0]]);
  });
});
