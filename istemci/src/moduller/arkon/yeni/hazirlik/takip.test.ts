import { describe, expect, it } from 'vitest';
import { paketleriGrupla } from '../../../../../../arkon/web/src/data/paket-grup.ts';
import { baslamaDurumu } from '../operator/HazirlikListesi.tsx';
import { calisiyorMu, geriCekilebilir, paketIsDurumu, takipEmirleri, takipSuzgeciOku, topluGeriCekilebilir } from './kurallar.ts';
import type { Pkg, Result } from './tipler.ts';

// 3111: takip tablosunun saf hesapları. Emir, operasyon ve sayılar uydurmadır (ORN-).

const P = (id: string, opNo: number, isEmriId: number, status: Pkg['status'], ek: Partial<Pkg> = {}): Pkg => ({
  id, no: 'ORN-UE-1', opType: 'cnc', st: {}, partNo: 'ORN-P-1', part: 'ORN parça', rev: 'A', op: `Op ${String(opNo)}`, machine: 'ORN-IST',
  target: 10, cycle: 1, due: '', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [], status, version: 1,
  dirty: false, createdAt: 1, updatedAt: 1, by: 'ORN', tmi: { emirId: 7, isEmriId, opNo }, ...ek,
} as Pkg);
const R = (id: string, state: Result['state']): Result => ({ id, no: 'ORN-UE-1', state, good: 3, scrap: 0, meas: {}, pins: [], at: 1 });
const ADIMLAR = { isEmirleri: [
  { isEmriId: 1, opNo: 10, ad: 'Torna', bitti: true }, { isEmriId: 2, opNo: 20, ad: 'Freze', bitti: false },
  { isEmriId: 3, opNo: 30, ad: 'Kalite', bitti: false }, { isEmriId: 4, opNo: 40, ad: 'Paketleme', bitti: false },
] };

describe('3111 takip tablosu', () => {
  const paketler = [P('a', 10, 1, 'published'), P('b', 20, 2, 'published'), P('c', 30, 3, 'draft')];
  const sonuclar = { a: R('a', 'done'), b: R('b', 'running') };
  const gruplar = paketleriGrupla(paketler, 'emir');

  it('payda emrin bütün adımlarıdır; paketi olmayan adım satırdır, biten sayılır', () => {
    const [e] = takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'tumu');
    expect(e!.dilimler).toEqual(['bitti', 'calisiyor', 'taslak', 'yok']);
    expect(e!.biten).toBe(1);
    expect(e!.satirlar.map((s) => [s.opNo, s.paket?.id ?? null])).toEqual([[20, 'b'], [30, 'c'], [40, null]]);
    expect(takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'biten')[0]!.satirlar.map((s) => s.opNo)).toEqual([10]);
  });

  it('hazırlık okunmadıysa emir paketlerden kurulur', () => {
    const [e] = takipEmirleri(gruplar, sonuclar, new Map(), 'tumu');
    expect(e!.dilimler).toEqual(['bitti', 'calisiyor', 'taslak']);
  });

  it('süzgeç: Tümü biteni gizler, paketsiz açık adım bağlam olarak kalır; yalnız paketsiz kalan emir listelenmez', () => {
    const [e] = takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'tumu');
    expect(e!.satirlar.map((s) => s.opNo)).toEqual([20, 30, 40]);
    // 3606-2: "Terminalde" yayındaki ve üretimdeki işi birlikte gösterir.
    expect(takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'terminalde')[0]!.satirlar.map((s) => s.opNo)).toEqual([20]);
    expect(takipSuzgeciOku('bozuk')).toBe('tumu');
    // Eski oturumda kalan kaldırılmış süzgeç Tümü'ne döner.
    for (const eski of ['hepsi', 'uretimde', 'taslak', 'beklemede']) expect(takipSuzgeciOku(eski)).toBe('tumu');
    // 4487: saklı eski çip adı aynı anlamdaki yeni çipe çevrilir.
    expect(['acik', 'durur', 'uyari', 'yayinda', 'paketsiz', 'bitti', 'kmBagsiz'].map(takipSuzgeciOku))
      .toEqual(['tumu', 'eksik', 'uyarili', 'terminalde', 'hazirlanacak', 'biten', 'kmBagsiz']);
  });

  it('4487 Hazırlanacak: paketsiz açık adım ve hazırlığı bilinmeyen taslak; biten ve terminaldeki iş girmez', () => {
    const [e] = takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'hazirlanacak');
    expect(e!.satirlar.map((s) => [s.opNo, s.paket?.id ?? null])).toEqual([[30, 'c'], [40, null]]);
    // Hazırlık durumu biliniyorsa (durumu verilirse) taslak kendi çipine gider; yalnız paketsiz adım kalan emir de listelenir.
    const [y] = takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'hazirlanacak', null, true, (s) => (s.paket?.id === 'c' ? 'eksik' : paketIsDurumu(s)));
    expect(y!.satirlar.map((s) => [s.opNo, s.paket?.id ?? null])).toEqual([[40, null]]);
  });

  it('3606-2 ek süzgeç: yalnız uyan paketli satır kalır, paketsiz adım bağlam olarak gösterilmez; hiç satırı kalmayan emir düşer', () => {
    const [e] = takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'tumu', (s) => s.paket?.id === 'c');
    expect(e!.satirlar.map((s) => s.paket?.id ?? null)).toEqual(['c']);
    expect(takipEmirleri(gruplar, sonuclar, new Map([[7, ADIMLAR]]), 'tumu', () => false)).toEqual([]);
  });

  it('3606-2 iş emri dışı grupta (istasyon) emrin paketsiz adımları eklenmez, başlık grubun adıdır', () => {
    const ist = paketleriGrupla(paketler, 'istasyon');
    const [e] = takipEmirleri(ist, sonuclar, new Map([[7, ADIMLAR]]), 'tumu', null, false);
    expect(e!.no).toBe('ORN-IST');
    expect(e!.satirlar.map((s) => s.paket?.id ?? null)).toEqual(['b', 'c']);
    expect(e!.termin).toBe('');
  });

  it('geri çekme: taslak dışı her paket tek tek; toplu yalnız yayında ve başlamamış', () => {
    expect(geriCekilebilir({ status: 'draft' })).toBe(false);
    expect(geriCekilebilir({ status: 'review' })).toBe(true);
    expect(topluGeriCekilebilir({ status: 'published' }, null)).toBe(true);
    expect(topluGeriCekilebilir({ status: 'published' }, { state: 'queued' })).toBe(true);
    for (const s of ['setup', 'running', 'paused', 'stopped', 'done'] as const) expect(topluGeriCekilebilir({ status: 'published' }, { state: s })).toBe(false);
    expect(topluGeriCekilebilir({ status: 'review' }, null)).toBe(false);
    expect(calisiyorMu({ state: 'paused' })).toBe(true);
    expect(calisiyorMu({ state: 'done' })).toBe(false);
  });

  it('başlama durumu matrisle aynı: durduran eksik durur, yalnız uyaran eksik uyarıyla başlar', () => {
    expect(baslamaDurumu([{ hal: 'eksik', uyarir: false }, { hal: 'eksik', uyarir: true }])).toBe('durur');
    expect(baslamaDurumu([{ hal: 'eksik', uyarir: true }, { hal: 'tamam', uyarir: false }])).toBe('uyari');
    expect(baslamaDurumu([{ hal: 'muaf', uyarir: false }, { hal: 'gerekmez', uyarir: false }])).toBe('hazir');
  });
});
