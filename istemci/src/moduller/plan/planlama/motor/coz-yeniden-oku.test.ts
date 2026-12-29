import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DegerlendirmeCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { CalismaYazici } from '../kayit.ts';
import { cakismaMetni } from '../ortak/duzenleyen-seridi/kurallar.ts';
import { CALISMA_DEGISTI } from '../siparis/degerlendirme.ts';
import type { BekleyenDegisiklik, PlanlamaCalismasi } from '../tipler.ts';
import { ISLENECEK_KALMADI, KAYDEDILEMEDI, planKurSifirla, useBekleyenUygula, VERI_DEGISTI, YENIDEN_OKUMA_MS, YENIDEN_OKUNDU } from './coz.ts';
import { ornekCalisma } from './ornek.ts';

// 5562: sahte sunucu sürüm denetimini gerçeği gibi yapar; ikinci sekme ve sayfa açıkken değişen emir onun durumunu ilerletir.
const PLAN = { ops: { 'O1.10': { id: 'O1.10', job: 'O1', m: '100', S: 8, C: 9 } }, fail: [], J: { O1: { C: 9, T: 0 } }, ozet: { wT: 1, late: 0, n: 1 } };
const satir = (id: string): BekleyenDegisiklik => ({ id, ne: id, ayrinti: '', kim: 'Deneme', t: 1, isler: ['O1'], geri: [] });
const sunucu = { c: null as unknown as PlanlamaCalismasi, surum: 1, fazla: 0, hesapta: null as (() => void) | null, hesap: 0 };
vi.mock('../siparis/degerlendirme.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  degerlendirmeIste: vi.fn(async (surum: number): Promise<DegerlendirmeCevabi> => {
    sunucu.hesap++;
    if (surum !== sunucu.surum) throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x' });
    sunucu.hesapta?.();
    return { calismaSurumu: surum, dataVer: sunucu.c.dataVer + sunucu.fazla, sonuc: { tur: 'plan-uygula', plan: PLAN } } as unknown as DegerlendirmeCevabi;
  }),
}));
vi.mock('../ortak/duzenleyen-seridi/DuzenleyenSeridi.tsx', () => ({ duzenleyenOku: vi.fn(async () => ({ kisiId: 1, kisi: 'Deneme', zaman: null, surum: sunucu.surum })) }));

const bayat = (dataVer: number, ...id: string[]) => ({ ...ornekCalisma(), dataVer, plan: { ...ornekCalisma().plan, dataVer: 4 }, bekleyen: id.map(satir) }) as PlanlamaCalismasi;
beforeEach(() => { vi.useFakeTimers(); Object.assign(sunucu, { c: bayat(6, 'a'), surum: 7, fazla: 0, hesapta: null, hesap: 0 }); });
afterEach(() => { planKurSifirla(); vi.useRealTimers(); });

function sayfa(o: { okunur?: boolean; sessiz?: boolean } = {}) {
  const uyar = vi.fn(), tamam = vi.fn(), not = vi.fn(), yaziciUyari = vi.fn();
  // Sayfa yeniden okununca geri alma listesi eski yazıcıdan taşınır (PlanlamaYeni).
  const kur = (eski?: CalismaYazici): CalismaYazici => new CalismaYazici({
    ...(eski === undefined || eski.durdu ? {} : { gecmis: eski.gecmis() }),
    calisma: structuredClone(sunucu.c), surum: sunucu.surum, kim: 'Deneme', sayfa: () => 'Kokpit', uyar: yaziciUyari, catismadaYenile: () => { yenile(); },
    yaz: async (g) => {
      if (g.beklenenSurum !== sunucu.surum) throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x' });
      sunucu.surum++; sunucu.c = structuredClone(g.deger as PlanlamaCalismasi); sunucu.fazla = 0;
      return { kayit: { surum: sunucu.surum } } as never;
    },
  });
  let y = kur(); let ciz = (): void => undefined;
  const yenile = vi.fn(() => { if (o.okunur === false) return; void Promise.resolve().then(() => { sunucu.c.dataVer += sunucu.fazla; sunucu.fazla = 0; y = kur(y); ciz(); }); });
  const h = renderHook(() => useBekleyenUygula({ komut: y, calisma: y.calisma, yetki: { planYaz: true }, depo: { ben: null }, yenile } as never, uyar, o.sessiz ? undefined : tamam, not));
  ciz = () => { h.rerender(); };
  const bas = async (devam?: boolean) => { act(() => { h.result.current?.uygula(devam); }); for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(50); }); };
  return { h, uyar, tamam, not, yaziciUyari, yenile, bas, yazici: () => y };
}

describe('Planı güncelle, sayfanın verisi eskimişse (5562)', () => {
  it('veri güncelse olduğu gibi işler, yeniden okumaz', async () => {
    const s = sayfa(); await s.bas();
    expect(s.tamam.mock.calls).toEqual([['Veri değişikliği plana işlendi.']]);
    expect([s.yenile.mock.calls.length, sunucu.hesap, sunucu.surum]).toEqual([0, 1, 8]);
  });
  it('sayfa açıkken emir değiştiyse yeniden okur, bir kez yineler ve bunu söyler', async () => {
    const s = sayfa(); sunucu.fazla = 1; await s.bas();
    expect(s.uyar).not.toHaveBeenCalled();
    expect(s.tamam.mock.calls).toEqual([[`Veri değişikliği plana işlendi. ${YENIDEN_OKUNDU}`]]);
    expect([s.yenile.mock.calls.length, sunucu.hesap]).toEqual([1, 2]);
    expect(sunucu.c.plan?.dataVer).toBe(sunucu.c.dataVer);
  });
  it('başarıyı söylemeyen çağıranda (olay ekleyince kendiliğinden uygulama) yeniden okunduğu bilgi olarak yazılır, hata olarak değil', async () => {
    const s = sayfa({ sessiz: true }); sunucu.fazla = 1; await s.bas();
    expect(s.uyar).not.toHaveBeenCalled();
    expect(s.not.mock.calls).toEqual([[`Veri değişikliği plana işlendi. ${YENIDEN_OKUNDU}`]]);
  });
  it('öteki sekme yazdıysa yeni hâli okuyup onun üstüne işler; onun değişikliği durur', async () => {
    const s = sayfa(); sunucu.c = bayat(9, 'a', 'b'); sunucu.c.ekMesai = [{ m: 'ORN-9', gun: 1, vardiya: 'x' }] as never; sunucu.surum = 9; await s.bas();
    expect(s.tamam.mock.calls).toEqual([[`2 veri değişikliği plana işlendi. ${YENIDEN_OKUNDU}`]]);
    expect(sunucu.c.ekMesai).toEqual([{ m: 'ORN-9', gun: 1, vardiya: 'x' }]);
  });
  it('kayıt hesap sürerken ilerlediyse sonuç eskinin üstüne yazılmaz, yeniden okunup yinelenir', async () => {
    const s = sayfa(); sunucu.hesapta = () => { sunucu.hesapta = null; sunucu.surum = 12; sunucu.c = bayat(8, 'a', 'c'); }; await s.bas();
    expect(s.yaziciUyari).not.toHaveBeenCalled();
    expect(s.tamam.mock.calls).toEqual([[`2 veri değişikliği plana işlendi. ${YENIDEN_OKUNDU}`]]);
  });
  it('öteki sekme hepsini işlediyse hesap istenmez, kalmadığı söylenir', async () => {
    const s = sayfa(); sunucu.c = { ...bayat(9), plan: { ...ornekCalisma().plan, dataVer: 9 } } as PlanlamaCalismasi; sunucu.surum = 9; await s.bas();
    expect(s.not.mock.calls).toEqual([[ISLENECEK_KALMADI]]); expect([s.uyar.mock.calls, s.tamam.mock.calls]).toEqual([[], []]);
    expect(sunucu.hesap).toBe(1);
  });
  it('yinelemede de eskiyse durur ve uyarır: en çok bir yeniden okuma', async () => {
    const s = sayfa(); sunucu.hesapta = () => { sunucu.fazla = 1; }; await s.bas();
    expect(s.uyar.mock.calls).toEqual([[VERI_DEGISTI]]);
    expect([s.yenile.mock.calls.length, sunucu.hesap]).toEqual([1, 2]); await act(async () => { await vi.advanceTimersByTimeAsync(YENIDEN_OKUMA_MS * 2); });
    expect(sunucu.hesap).toBe(2);
  });
  it('kaydedilmemiş değişiklik varken başkası yazdıysa yeniden okumaz, ezmez; çakışmayı söyler', async () => {
    const s = sayfa();
    act(() => { s.yazici().degistir('Benim', (t) => { t.ekMesai = [{ m: 'ORN-1', gun: 2, vardiya: 'x' }] as never; }); });
    s.h.rerender(); sunucu.surum = 9; const once = structuredClone(sunucu.c); await s.bas();
    expect([s.yenile.mock.calls.length, sunucu.hesap, sunucu.surum]).toEqual([0, 0, 9]);
    expect(sunucu.c).toEqual(once);
    expect(s.uyar.mock.calls).toEqual([[KAYDEDILEMEDI]]);
    expect(s.yaziciUyari).toHaveBeenCalledTimes(1);
  });
  it('hesap sürerken kişi değişiklik yaptıysa kendiliğinden yenilenmez', async () => {
    const s = sayfa(); sunucu.hesapta = () => { s.yazici().degistir('Benim', (t) => { t.ekMesai = []; }); sunucu.surum = 12; }; await s.bas();
    expect(s.yenile).not.toHaveBeenCalled();
    expect(s.uyar.mock.calls).toEqual([[CALISMA_DEGISTI]]);
  });
  it('yalnız sayfanın kendi satırı kayıtsızken çakışma: kayıp yoktur, yeniden okuyup yineler', async () => {
    const s = sayfa(); act(() => { s.yazici().kaynakDegisikliginiYaz(satir('dis')); }); s.h.rerender(); sunucu.surum = 9; await s.bas();
    expect(s.yaziciUyari).not.toHaveBeenCalled();
    expect(s.tamam.mock.calls).toEqual([[`Veri değişikliği plana işlendi. ${YENIDEN_OKUNDU}`]]);
  });
  it('komuttan sonraki kendiliğinden uygulama yinelense de komutla tek adımdır: bir Geri al işi yerine döndürür', async () => {
    for (const fazla of [0, 1]) {
      Object.assign(sunucu, { c: bayat(6), surum: 7, fazla: 0 });
      const s = sayfa(); s.yazici().komutBasladi('İş taşındı');
      sunucu.c = { ...bayat(7, 'tasima'), locks: { 'O1.10': { m: '200', S: 5 } } } as unknown as PlanlamaCalismasi; sunucu.surum = 8;
      act(() => { s.yenile(); }); await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      sunucu.fazla = fazla; await s.bas(true);
      expect(s.uyar).not.toHaveBeenCalled(); expect(s.yazici().calisma.plan?.ops).toEqual(PLAN.ops);
      expect(s.yazici().geriAdimlari().map((g) => g.ne)).toEqual(['İş taşındı']);
      s.yazici().geriAl(); expect(s.yazici().calisma.locks).toEqual(bayat(6).locks);
    }
  });
  it('yeniden okuma düşerse düğme dönmede kalmaz, ilk uyarı söylenir', async () => {
    const s = sayfa({ okunur: false }); sunucu.fazla = 1; await s.bas();
    expect(s.h.result.current?.suruyor).toBe(true); expect(s.uyar).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(YENIDEN_OKUMA_MS); });
    expect(s.h.result.current?.suruyor).toBe(false); expect(s.uyar.mock.calls).toEqual([[VERI_DEGISTI]]);
  });
});

describe('çakışmayı kimin yaptığı', () => {
  const c = (kisiId: number | null, kisi: string | null) => ({ kisiId, kisi, zaman: null, surum: 3 });
  it('kendi öteki sekmesi başkası diye anılmaz; başkasının adı yazılır; bilinmiyorsa metin yok', () => {
    expect(cakismaMetni(c(1, 'Deneme A'), 1)).toContain('sizin başka bir işleminizle (öteki sekme ya da cihaz) değiştirildi');
    expect(cakismaMetni(c(2, 'Deneme B'), 1)).toContain('Deneme B tarafından değiştirildi');
    expect([cakismaMetni(c(null, null), 1), cakismaMetni(null, 1)]).toEqual([null, null]);
  });
});
