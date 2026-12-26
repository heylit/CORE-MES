import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanlamaYazGovdesi } from '#paylasilan/sozlesme/planlama.ts';
import type { YazCevabi, YazGovdesi } from '#paylasilan/sozlesme/recete-rota.ts';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { calismaOku } from './durum.ts';
import { BUYUK, CATISMA, CalismaYazici, GEREKCE_YOK, PLAN_ESKI, ESKI_DEGISIKLIK, IZ_SINIRI, OTURUM, PLAN_YETKI, RET, bekleyenListesi, bekleyenler, type YaziciAyari } from './kayit.ts';
import type { PlanlamaCalismasi } from './tipler.ts';
import { ONEK, PLANLAMA_ANAHTARI } from './veri.ts';

// Belgeler uydurmadır.
function calisma(ek: Record<string, unknown> = {}): PlanlamaCalismasi {
  const c = calismaOku({ surum: 2, D: { siparisler: [], tezgahlar: [], urunler: [] }, dataVer: 3, plan: { dataVer: 3 }, iz: [], ...ek });
  if (c === null) throw new Error('okunmadı');
  return c;
}

function kur(ayar: Partial<YaziciAyari> = {}, cevap: (g: YazGovdesi) => Promise<YazCevabi> = async (g) => ({ kayit: { anahtar: g.anahtar, bicim: 'json', deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } })) {
  const yazmalar: PlanlamaYazGovdesi[] = [];
  const uyarilar: string[] = [];
  const y = new CalismaYazici({
    calisma: calisma(), surum: 7, kim: 'Deneme Planlamaci', sayfa: () => 'Planlama motoru', simdi: () => 1000,
    yaz: (g) => { yazmalar.push(g); return cevap(g); }, uyar: (i) => { uyarilar.push(i); }, ...ayar,
  });
  return { y, yazmalar, uyarilar };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('CalismaYazici', () => {
  it('değişiklik veri sürümünü artırır, planı bayatlatır, ize yazar; art arda değişiklikler beklemeden sonra tek yazmada gider', async () => {
    const { y, yazmalar } = kur();
    expect(y.degistir('Ağırlık değişti', (t) => { t.w.sure = 5; })).toBe(true);
    y.degistir('Ağırlık değişti', (t) => { t.w.sure = 6; }, { ayrinti: 'süre' });
    expect(y.calisma.dataVer).toBe(5);
    expect(y.calisma.plan?.dataVer).toBe(3);
    expect(y.calisma.iz[0]).toEqual({ t: 1000, kim: 'Deneme Planlamaci', rol: '', sayfa: 'Planlama motoru', ne: 'Ağırlık değişti', ayrinti: 'süre' });
    expect(yazmalar).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar).toHaveLength(1);
    expect(yazmalar[0]).toMatchObject({ anahtar: PLANLAMA_ANAHTARI, bicim: 'json', beklenenSurum: 7 });
    expect((yazmalar[0]?.deger as PlanlamaCalismasi).w.sure).toBe(6);
    expect(y.surum).toBe(8);
  });

  it('başarılı değişiklik bildirilir; bildirimin Geri al düğmesi değişikliği geri alır', () => {
    const iletiler: string[] = [];
    let geri: (() => void) | undefined;
    const { y } = kur({ bildir: (i, g) => { iletiler.push(i); if (g) geri = g; } });
    y.degistir('Ağırlık değişti', (t) => { t.w.sure = 2; });
    y.degistir('Tercih', (t) => { t.pref.a = 1; }, { planKoru: true });
    expect(iletiler).toEqual(['Ağırlık değişti. Plan yeniden çözülünce güncellenir.', 'Tercih.']);
    geri?.();
    expect(iletiler.at(-1)).toBe('Son değişiklik geri alındı.');
    expect(y.calisma.pref.a).toBeUndefined();
  });

  it('yalnız planlama anahtarına yazar; Reçete ve Rota kaydına hiç yazmaz (222 a)', async () => {
    const { y, yazmalar } = kur();
    y.degistir('a', (t) => { t.pref.x = 1; });
    y.degistir('b', (t) => { t.pref.x = 2; });
    await y.hepsiniYaz();
    expect(yazmalar.map((g) => g.anahtar)).toEqual([PLANLAMA_ANAHTARI]);
    expect(yazmalar.some((g) => g.anahtar === ONEK)).toBe(false);
  });

  it('planKoru: güncel plan güncel kalır; false dönen işlev değişiklik yapmaz', async () => {
    const { y, yazmalar } = kur();
    y.degistir('Tercih', (t) => { t.pref.yakinlik = 20; }, { planKoru: true });
    expect(y.calisma.plan?.dataVer).toBe(y.calisma.dataVer);
    expect(y.degistir('Hiç', () => false)).toBe(false);
    expect(y.calisma.iz).toHaveLength(1);
    await y.hepsiniYaz();
    expect(yazmalar).toHaveLength(1);
  });

  it('geri al son değişikliği geri getirir, veri sürümü geri gitmez; yığın boşsa false', async () => {
    const { y } = kur();
    expect(y.geriAlinabilir()).toBe(false);
    y.degistir('Ağırlık', (t) => { t.w.sure = 1; });
    expect(y.geriAl()).toBe(true);
    expect(y.calisma.w.sure).toBe(10);
    expect(y.calisma.dataVer).toBe(5);
    expect(y.calisma.plan?.dataVer).toBe(5);
    expect(y.calisma.iz[0]?.ne).toBe('Geri alındı');
    expect(y.geriAl()).toBe(false);
  });

  it('dinleyici her değişiklikte uyarılır; abonelik kalkınca uyarılmaz', () => {
    const { y } = kur();
    const d = vi.fn();
    const kaldir = y.abone(d);
    y.degistir('a', (t) => { t.pref.a = 1; });
    kaldir();
    y.degistir('b', (t) => { t.pref.b = 1; });
    expect(d).toHaveBeenCalledTimes(1);
  });

  it('sürüm çatışmasında (409) yazma durur, başkasının üstüne yazılmaz, sonraki değişiklik reddedilir', async () => {
    const { y, yazmalar, uyarilar } = kur({}, async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); });
    y.degistir('a', (t) => { t.pref.a = 1; });
    await y.hepsiniYaz();
    expect(uyarilar).toEqual([CATISMA]);
    expect(y.durdu).toBe(true);
    // Son kayıtlı hâl açılışta okunandır; yazılamayan değişiklik onda yoktur.
    expect(y.kayitli.pref).not.toHaveProperty('a');
    expect(y.degistir('b', (t) => { t.pref.b = 1; })).toBe(false);
    await y.hepsiniYaz();
    expect(yazmalar).toHaveLength(1);
  });

  it('çatışmadan önce kabul edilen yazma son kayıtlı hâle geçer; yalnız reddedilen değişiklik onda yoktur', async () => {
    let n = 0;
    const { y } = kur({}, async (g) => { n += 1; if (n > 1) throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); return { kayit: { anahtar: g.anahtar, bicim: 'json', deger: g.deger, surum: 8 } }; });
    y.degistir('a', (t) => { t.pref.a = 1; }); await y.hepsiniYaz();
    y.degistir('b', (t) => { t.pref.b = 1; }); await y.hepsiniYaz();
    expect(y.kayitli.pref).toHaveProperty('a', 1);
    expect(y.kayitli.pref).not.toHaveProperty('b');
  });

  it('yetkisiz yazma (403) plan yetkisi, oturumsuz (401) oturum iletisi verir; başka hata yeniden denenir', async () => {
    let n = 0;
    const { y, yazmalar, uyarilar } = kur({}, async (g) => {
      n += 1;
      if (n === 1) throw new ApiHatasi(403, { kod: 'YETKI_YOK', mesaj: 'yok' });
      if (n === 2) throw new ApiHatasi(401, { kod: 'OTURUM_YOK', mesaj: 'yok' });
      if (n === 3) throw new Error('ağ');
      return { kayit: { anahtar: g.anahtar, bicim: 'json', deger: g.deger, surum: 9 } };
    });
    y.degistir('a', (t) => { t.pref.a = 1; });
    await y.hepsiniYaz();
    y.degistir('b', (t) => { t.pref.b = 1; });
    await y.hepsiniYaz();
    y.degistir('c', (t) => { t.pref.c = 1; });
    await y.hepsiniYaz();
    y.degistir('d', (t) => { t.pref.d = 1; });
    await y.hepsiniYaz();
    expect(uyarilar).toEqual([PLAN_YETKI, OTURUM, RET]);
    expect(yazmalar).toHaveLength(4);
    expect(y.surum).toBe(9);
  });

  it('sınırı aşan belge gönderilmez, bir kez uyarılır', async () => {
    const { y, yazmalar, uyarilar } = kur({ azamiBayt: 200 });
    y.degistir('a', (t) => { t.pref.uzun = 'x'.repeat(300); });
    await y.hepsiniYaz();
    y.degistir('b', (t) => { t.pref.b = 1; });
    await y.hepsiniYaz();
    expect(yazmalar).toHaveLength(0);
    expect(uyarilar).toEqual([BUYUK]);
  });

  it('yazma yoldayken gelen değişiklik ardından ayrıca yazılır; iz sınırı korunur', async () => {
    let coz: (() => void) | null = null;
    const { y, yazmalar } = kur({ calisma: calisma({ iz: Array.from({ length: IZ_SINIRI }, (_, i) => ({ t: i, kim: '', rol: '', sayfa: '', ne: 'eski', ayrinti: '' })) }) },
      (g) => new Promise((r) => { coz = () => { r({ kayit: { anahtar: g.anahtar, bicim: 'json', deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } }); }; }));
    y.degistir('a', (t) => { t.pref.a = 1; });
    expect(y.calisma.iz).toHaveLength(IZ_SINIRI);
    await vi.advanceTimersByTimeAsync(2000);
    y.degistir('b', (t) => { t.pref.b = 1; });
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar).toHaveLength(1);
    (coz as (() => void) | null)?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(yazmalar).toHaveLength(2);
    expect(yazmalar[1]?.beklenenSurum).toBe(8);
  });

  it('sayfa tercihi değişikliği (GERI_ALANLAR dışı alan) geri alınınca eski hâline döner; önceden yoksa silinir', () => {
    const { y } = kur();
    y.degistir('Elle sıra', (t) => { (t as Record<string, unknown>).tpSira = ['2', '1']; }, { planKoru: true });
    y.degistir('Sıra riske göre', (t) => { (t as Record<string, unknown>).tpSira = []; }, { planKoru: true });
    expect(y.geriAl()).toBe(true);
    expect((y.calisma as Record<string, unknown>).tpSira).toEqual(['2', '1']);
    expect(y.geriAl()).toBe(true);
    expect('tpSira' in y.calisma).toBe(false);
  });

  it('sessiz değişiklik ize, bildirime ve geri yığınına girmez, veri sürümünü artırmaz; sunucuya sürüm denetimiyle yazılır', async () => {
    const bildir = vi.fn();
    const { y, yazmalar } = kur({ bildir });
    y.degistir('Gün başı', (t) => { (t as Record<string, unknown>).tpGun = { basi: { gun: '2026-10-25' } }; }, { sessiz: true });
    expect(y.calisma.iz).toHaveLength(0);
    expect(y.calisma.dataVer).toBe(3);
    expect(y.geriAlinabilir()).toBe(false);
    expect(bildir).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar).toHaveLength(1);
    expect(yazmalar[0]?.beklenenSurum).toBe(7);
    expect((yazmalar[0]?.deger as Record<string, unknown>).tpGun).toEqual({ basi: { gun: '2026-10-25' } });
  });

  it('geri adımları en yenisi önce listelenir; geriDon seçilen karardan öncesine tek adımda döner', () => {
    const { y } = kur();
    y.degistir('Bir', (t) => { t.w.sure = 1; });
    y.degistir('İki', (t) => { t.w.sure = 2; });
    y.degistir('Üç', (t) => { t.w.sure = 3; });
    expect(y.geriAdimlari().map((g) => g.ne)).toEqual(['Üç', 'İki', 'Bir']);
    expect(y.geriDon(2)).toBe(true);
    expect(y.calisma.w.sure).toBe(1);
    expect(y.calisma.iz[0]?.ne).toBe('Seçilen karardan öncesine dönüldü');
    expect(y.geriAdimlari().map((g) => g.ne)).toEqual(['Bir']);
    expect(y.geriDon(0)).toBe(false);
  });

  it('yinele geri alınanı sırayla yeniden uygular, yeniden geri alınabilir; yeni değişiklik yineleme listesini boşaltır', () => {
    const { y } = kur();
    y.degistir('Bir', (t) => { t.w.sure = 1; });
    y.degistir('İki', (t) => { t.w.sure = 2; t.locks = { a: { m: 'M1', S: 1 } }; });
    expect(y.yinelenebilir()).toBe(false);
    expect(y.geriDon(2)).toBe(true);
    expect(y.calisma.w.sure).toBe(10);
    expect(y.yinelenebilir()).toBe(true);
    expect(y.yinele()).toBe(true);
    expect(y.calisma.w.sure).toBe(1);
    expect(y.calisma.iz[0]?.ne).toBe('Yinelendi: Bir');
    expect(y.yinele()).toBe(true);
    expect(y.calisma.w.sure).toBe(2);
    expect(Object.keys(y.calisma.locks)).toEqual(['a']);
    expect(y.yinele()).toBe(false);
    expect(y.geriAdimlari().map((g) => g.ne)).toEqual(['İki', 'Bir']);
    expect(y.geriAl()).toBe(true);
    expect(y.calisma.w.sure).toBe(1);
    expect(Object.keys(y.calisma.locks)).toEqual([]);
    y.degistir('Üç', (t) => { t.w.sure = 3; });
    expect(y.yinelenebilir()).toBe(false);
    expect(y.yinele()).toBe(false);
  });

  it('yalnız sessiz değişiklik çatışırsa hata gösterilmez, sayfa yeniden okur; ardından gelen sessiz değişiklik de sessizce bırakılır', async () => {
    const catismadaYenile = vi.fn();
    const { y, uyarilar } = kur({ catismadaYenile }, async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); });
    y.degistir('Gün başı', (t) => { t.pref.g = 1; }, { sessiz: true });
    await y.hepsiniYaz();
    expect(uyarilar).toEqual([]);
    expect(catismadaYenile).toHaveBeenCalledTimes(1);
    expect(y.durdu).toBe(true);
    expect(y.degistir('Gün başı', (t) => { t.pref.g = 2; }, { sessiz: true })).toBe(false);
    expect(uyarilar).toEqual([]);
  });

  it('sessiz değişiklikle birlikte kullanıcı değişikliği çatışırsa çatışma bildirilir', async () => {
    const catismadaYenile = vi.fn();
    const { y, uyarilar } = kur({ catismadaYenile }, async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); });
    y.degistir('Gün başı', (t) => { t.pref.g = 1; }, { sessiz: true });
    y.degistir('Ağırlık', (t) => { t.w.sure = 1; });
    await y.hepsiniYaz();
    expect(uyarilar).toEqual([CATISMA]);
    expect(catismadaYenile).not.toHaveBeenCalled();
  });

  it('kaydet bekleyen değişikliği beklemeden aynı sürüm denetimli yazmayla gönderir ve kayıtlı sürümü verir; değişiklik yoksa yazmaz', async () => {
    const { y, yazmalar } = kur();
    expect(await y.kaydet()).toBe(7);
    expect(yazmalar).toHaveLength(0);
    y.degistir('a', (t) => { t.pref.a = 1; });
    expect(await y.kaydet()).toBe(8);
    expect(yazmalar).toHaveLength(1);
    expect(yazmalar[0]).toMatchObject({ anahtar: PLANLAMA_ANAHTARI, beklenenSurum: 7 });
    await vi.runAllTimersAsync();
    expect(yazmalar).toHaveLength(1);
  });

  describe('başka sayfa satırını taşıyan yazma', () => {
    const SATIR = { id: 'dis-4', ne: 'Başka sayfada değişti: Siparişler', ayrinti: '', kim: '', t: 1, isler: ['*'], geri: null };
    const bayat = () => ({ calisma: calisma({ dataVer: 4 }) });

    it('kayıt yalnız o satırla ilerlediyse iki sürüm aynı plandır; kişinin değişikliği de gittiyse ya da sonradan başka yazma olduysa değildir', async () => {
      const { y, yazmalar } = kur(bayat());
      expect(y.kaynakDegisikliginiYaz(SATIR)).toBe(true);
      expect(await y.kaydet()).toBe(8);
      expect(yazmalar).toHaveLength(1);
      expect(y.yalnizDisSatirMi(7, 8)).toBe(true);
      expect(y.yalnizDisSatirMi(6, 8)).toBe(false);
      y.degistir('a', (t) => { t.pref.a = 1; });
      expect(await y.kaydet()).toBe(9);
      expect([y.yalnizDisSatirMi(7, 9), y.yalnizDisSatirMi(8, 9), y.yalnizDisSatirMi(7, 8)]).toEqual([false, false, false]);

      for (const sessiz of [false, true]) {
        const k = kur(bayat());
        k.y.kaynakDegisikliginiYaz(SATIR);
        k.y.degistir('a', (t) => { t.pref.a = 1; }, { sessiz });
        expect(await k.y.kaydet()).toBe(8);
        expect(k.y.yalnizDisSatirMi(7, 8)).toBe(false);
      }
    });

    it('yazma düşüp yeniden denenince de ayrım korunur', async () => {
      for (const kisiDegisti of [false, true]) {
        let dus = true;
        const { y } = kur(bayat(), async (g) => {
          if (dus) { dus = false; throw new ApiHatasi(500, { kod: 'SUNUCU', mesaj: 'x' }); }
          return { kayit: { anahtar: g.anahtar, bicim: 'json', deger: g.deger, surum: (g.beklenenSurum ?? 0) + 1 } };
        });
        y.kaynakDegisikliginiYaz(SATIR);
        if (kisiDegisti) y.degistir('a', (t) => { t.pref.a = 1; });
        expect(await y.kaydet()).toBeNull();
        expect(await y.kaydet()).toBe(8);
        expect(y.yalnizDisSatirMi(7, 8)).toBe(!kisiDegisti);
      }
    });
  });

  it('kaydet çatışmada (409) null verir, yazma durur ve çatışma her zamanki gibi bildirilir', async () => {
    const { y, yazmalar, uyarilar } = kur({}, async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); });
    y.degistir('a', (t) => { t.pref.a = 1; });
    expect(await y.kaydet()).toBeNull();
    expect(yazmalar[0]?.beklenenSurum).toBe(7);
    expect(uyarilar).toEqual([CATISMA]);
    expect(y.durdu).toBe(true);
    expect(await y.kaydet()).toBeNull();
  });

  it('kaydet başka hatada null verir; değişiklik bekler', async () => {
    const { y, uyarilar } = kur({}, async () => { throw new ApiHatasi(500, { kod: 'SUNUCU', mesaj: 'x' }); });
    y.degistir('a', (t) => { t.pref.a = 1; });
    expect(await y.kaydet()).toBeNull();
    expect(uyarilar).toEqual([RET]);
  });
});

describe('bekleyen değişiklikler (755 a)', () => {
  const veri = { siparisler: [{ id: 'S1', urun: 'U1', adet: 4, termin: null }, { id: 'S2', urun: 'U2', adet: 2, termin: null }], tezgahlar: [{ id: 'T1' }, { id: 'T2' }], urunler: [{ id: 'U1' }, { id: 'U2' }] };
  const plan = { dataVer: 3, ops: { 'S1.10': { id: 'S1.10', job: 'S1', m: 'T1', S: 10 }, 'S2.10': { id: 'S2.10', job: 'S2', m: 'T2', S: 12 } } };
  const kurP = (ek: Record<string, unknown> = {}) => kur({ calisma: calisma({ D: veri, plan, ...ek }) });

  it('plan varken değişiklik bekleyene ne, kim, zaman ve etkilediği siparişle girer; planKoru ve plansız değişiklik girmez', () => {
    const { y } = kurP();
    y.degistir('Adet değişti', (t) => { t.D.siparisler[0]!.adet = 6; }, { ayrinti: 'S1 4 -> 6' });
    y.degistir('Rota değişti', (t) => { (t.D.urunler[1] as Record<string, unknown>).rota = []; });
    y.degistir('Arıza', (t) => { t.down.push({ id: 'a1', m: 'T1', from: 20, to: 30 }); });
    y.degistir('Kilit', (t) => { t.locks['S2.10'] = { m: 'T2', S: 12 }; });
    y.degistir('Ağırlık', (t) => { t.w.famK = 0.5; });
    y.degistir('Tercih', (t) => { t.pref.a = 1; }, { planKoru: true });
    expect(bekleyenler(y.calisma).map((e) => [e.ne, e.kim, e.t, e.isler])).toEqual([
      ['Adet değişti', 'Deneme Planlamaci', 1000, ['S1']], ['Rota değişti', 'Deneme Planlamaci', 1000, ['S2']], ['Arıza', 'Deneme Planlamaci', 1000, ['S1']],
      ['Kilit', 'Deneme Planlamaci', 1000, ['S2']], ['Ağırlık', 'Deneme Planlamaci', 1000, ['*']],
    ]);
    expect(bekleyenler(y.calisma)[0]?.ayrinti).toBe('S1 4 -> 6');
    const p = kur({ calisma: calisma({ D: veri, plan: null }) }).y;
    p.degistir('Adet', (t) => { t.D.siparisler[0]!.adet = 6; });
    expect(p.calisma.bekleyen).toBeUndefined();
  });

  it('geri dönüş yol bazlı farktır: verinin tam kopyası tutulmaz', () => {
    const { y } = kurP();
    y.degistir('Adet değişti', (t) => { t.D.siparisler[0]!.adet = 6; });
    expect(bekleyenler(y.calisma)[0]?.geri).toEqual([{ yol: ['D', 'siparisler'], id: 'S1', once: { id: 'S1', urun: 'U1', adet: 4, termin: null } }]);
  });

  it('ret geri dönüş farkını uygular; ortadaki satır sonraki aynı veriye dokunuyorsa reddedilmez; hepsi reddedilince plan güncel', () => {
    const { y, uyarilar } = kurP();
    y.degistir('Adet', (t) => { t.D.siparisler[0]!.adet = 6; });
    y.degistir('Adet yine', (t) => { t.D.siparisler[0]!.adet = 8; });
    y.degistir('Yeni sipariş', (t) => { t.D.siparisler.push({ id: 'S3', urun: 'U1', adet: 1, termin: null }); });
    const [a, b, c] = bekleyenler(y.calisma);
    expect(y.bekleyeniReddet([a!.id], 'Deneme gerekce')).toMatch(/sonraki "Adet yine" aynı veriye dokunuyor/);
    expect(uyarilar.at(-1)).toMatch(/Önce onu reddedin/);
    expect(y.bekleyeniReddet([c!.id], 'Deneme gerekce')).toBeNull();
    expect(y.calisma.D.siparisler.map((x) => x.id)).toEqual(['S1', 'S2']);
    expect(y.calisma.plan?.dataVer).not.toBe(y.calisma.dataVer);
    expect(y.bekleyeniReddet([a!.id, b!.id], 'Deneme gerekce')).toBeNull();
    expect(y.calisma.D.siparisler[0]?.adet).toBe(4);
    expect(y.calisma.bekleyen).toBeUndefined();
    expect(y.calisma.plan?.dataVer).toBe(y.calisma.dataVer);
  });

  it('kilit ve ağırlık reddi: eklenen kilit silinir, ağırlık eski değerine döner', () => {
    const { y } = kurP();
    y.degistir('Kilit', (t) => { t.locks['S2.10'] = { m: 'T2', S: 12 }; });
    y.degistir('Ağırlık', (t) => { t.w.famK = 0.5; });
    const famK = calisma({ D: veri, plan }).w.famK;
    expect(y.bekleyeniReddet(bekleyenler(y.calisma).map((e) => e.id), 'Deneme gerekce')).toBeNull();
    expect(y.calisma.locks).toEqual({});
    expect(y.calisma.w.famK).toBe(famK);
  });

  it('geri al bekleyeni de geri alır', () => {
    const { y } = kurP();
    y.degistir('Adet', (t) => { t.D.siparisler[0]!.adet = 6; });
    y.degistir('Ağırlık', (t) => { t.w.famK = 0.5; });
    y.geriAl();
    expect(bekleyenler(y.calisma).map((e) => e.ne)).toEqual(['Adet']);
  });

  it('787 a: plan bu özellikten önce bayatladıysa yalnız uygulanabilen satır görünür ve reddedilemez; yeni değişiklik onun ardına girer', () => {
    const { y } = kurP({ dataVer: 5 });
    expect(bekleyenListesi(y.calisma).map((e) => [e.id, e.geri, e.isler])).toEqual([[ESKI_DEGISIKLIK, null, ['*']]]);
    y.degistir('Adet', (t) => { t.D.siparisler[0]!.adet = 6; });
    expect(bekleyenler(y.calisma).map((e) => e.id)).toEqual([ESKI_DEGISIKLIK, expect.any(String)]);
    expect(y.bekleyeniReddet([ESKI_DEGISIKLIK], 'Deneme gerekce')).toMatch(/yalnız uygulanabilir/);
    expect(y.bekleyeniReddet([bekleyenler(y.calisma)[1]!.id], 'Deneme gerekce')).toBeNull();
    expect(bekleyenler(y.calisma).map((e) => e.id)).toEqual([ESKI_DEGISIKLIK]);
    expect(y.calisma.plan?.dataVer).not.toBe(y.calisma.dataVer);
  });

  it('2129-2 b: ret gerekçesiz olmaz; karar ve gerekçe sonraki yazmayla gider ve yazılınca düşer', async () => {
    const { y, yazmalar, uyarilar } = kurP();
    y.degistir('Adet', (t) => { t.D.siparisler[0]!.adet = 6; });
    y.degistir('Yeni sipariş', (t) => { t.D.siparisler.push({ id: 'S3', urun: 'U1', adet: 1, termin: null }); });
    const [a, b] = bekleyenler(y.calisma);
    expect(y.bekleyeniReddet([b!.id], '   ')).toBe(GEREKCE_YOK);
    expect(uyarilar.at(-1)).toBe(GEREKCE_YOK);
    expect(bekleyenler(y.calisma)).toHaveLength(2);
    expect(y.bekleyeniReddet([b!.id], ' Müşteri vazgeçti ')).toBeNull();
    expect(y.calisma.iz[0]).toMatchObject({ ne: 'Bekleyen değişiklik reddedildi', ayrinti: 'Müşteri vazgeçti' });
    y.uygulananlariBildir([a!.id]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar.at(-1)?.kararlar).toEqual([{ id: b!.id, karar: 'reddedildi', gerekce: 'Müşteri vazgeçti' }, { id: a!.id, karar: 'uygulandi' }]);
    y.degistir('Ağırlık', (t) => { t.w.famK = 0.5; });
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar.at(-1)?.kararlar).toBeUndefined();
  });

  it('2791: yeniden okumada geri alma geçmişi yeni yazıcıya taşınır; geri alma okunan çalışmanın üstüne yazar', () => {
    const { y: a } = kur();
    a.degistir('Ağırlık değişti', (t) => { t.w.sure = 5; });
    const okunan = structuredClone(a.calisma);
    const { y: b } = kur({ calisma: okunan, surum: 9, gecmis: a.gecmis() });
    expect(b.geriAlinabilir()).toBe(true);
    expect(b.geriAdimlari().map((g) => g.ne)).toEqual(['Ağırlık değişti']);
    expect(b.geriAl()).toBe(true);
    expect(b.calisma.w.sure).toBe(calisma().w.sure);
  });

  it('2791: sunucu komutu (iş taşı) yeniden okumada geri alma adımı olur; geri alma komuttan önceki kilitleri ve bekleyeni yazar', async () => {
    const { y: a } = kur();
    a.degistir('Ağırlık değişti', (t) => { t.w.sure = 5; });
    a.komutBasladi('İş taşındı');
    // Sunucunun yazdığı: kilit, bekleyen satırı, veri sürümü ve iz.
    const okunan = structuredClone(a.calisma) as PlanlamaCalismasi & Record<string, unknown>;
    okunan.locks = { 'S1.a3': { m: 'M1', S: 12 } };
    okunan.bekleyen = [{ id: 'k1', ne: 'İş saati kaydırıldı', ayrinti: 'S1.a3 → M1', kim: 'Deneme Planlamaci', t: 2, isler: ['S1'], geri: [] }];
    okunan.dataVer = a.calisma.dataVer + 1;
    const { y: b, yazmalar } = kur({ calisma: okunan as PlanlamaCalismasi, surum: 9, gecmis: a.gecmis() });
    expect(b.geriAdimlari().map((g) => g.ne)).toEqual(['İş taşındı', 'Ağırlık değişti']);
    expect(b.geriAl()).toBe(true);
    expect(b.calisma.locks).toEqual({});
    expect(bekleyenler(b.calisma)).toEqual(bekleyenler(a.calisma));
    expect(b.calisma.w.sure).toBe(5);
    expect(b.calisma.dataVer).toBeGreaterThan(okunan.dataVer as number);
    await vi.advanceTimersByTimeAsync(2000);
    expect(yazmalar[0]).toMatchObject({ beklenenSurum: 9 });
    expect((yazmalar[0]?.deger as PlanlamaCalismasi).locks).toEqual({});
    // İkinci geri alma komuttan önceki değişikliği de geri alır.
    expect(b.geriAl()).toBe(true);
    expect(b.calisma.w.sure).toBe(calisma().w.sure);
  });

  it('4836: birden çok kilidi kaydıran komut tek geri alma adımıdır; Geri al hepsini eski saatine döndürür, önceki adımlar eskimez', () => {
    const once = { 'S1.a1': { m: 'M1', S: 8 }, 'S1.a2': { m: 'M1', S: 10 }, 'S1.a3': { m: 'M1', S: 12 } };
    const { y: a } = kur({ calisma: { ...calisma(), locks: once } });
    a.degistir('Ağırlık değişti', (t) => { t.w.sure = 5; });
    a.komutBasladi('Kilitli adımlar kaydırıldı');
    const okunan = structuredClone(a.calisma);
    okunan.locks = { 'S1.a1': { m: 'M1', S: 20 }, 'S1.a2': { m: 'M1', S: 22 }, 'S1.a3': { m: 'M1', S: 24 } };
    okunan.dataVer = a.calisma.dataVer + 1;
    const { y: b } = kur({ calisma: okunan, surum: 9, gecmis: a.gecmis() });
    expect(b.geriAdimlari().map((g) => g.ne)).toEqual(['Kilitli adımlar kaydırıldı', 'Ağırlık değişti']);
    expect(b.gecmis().geri.some((g) => g.eski === true)).toBe(false);
    expect(b.geriAl()).toBe(true);
    expect(b.calisma.locks).toEqual(once);
  });

  it('2791: komut adımı yalnız komutun alanlarına bakar; yeniden okunan kayıttaki başka fark (sessiz yazma, birleşme) adım olmaz', () => {
    const { y: a } = kur();
    a.komutBasladi('İş taşındı');
    const okunan = structuredClone(a.calisma);
    okunan.w.sure = 9;
    const { y: b } = kur({ calisma: okunan, surum: 9, gecmis: a.gecmis() });
    expect(b.geriAlinabilir()).toBe(false);
  });

  it('2791: düşen ya da çalışmayı değiştirmeyen komut geri alma adımı bırakmaz', () => {
    const { y: a } = kur();
    a.komutBasladi('İş taşındı');
    a.komutDustu();
    expect(kur({ calisma: structuredClone(a.calisma), gecmis: a.gecmis() }).y.geriAlinabilir()).toBe(false);
    a.komutBasladi('İş taşındı');
    expect(kur({ calisma: structuredClone(a.calisma), gecmis: a.gecmis() }).y.geriAlinabilir()).toBe(false);
  });

  // 2792 a: plan yerleşimini değiştiren adım (çözüm, uygula) geri alınınca önceki plan gelir.
  const coz = (y: CalismaYazici, n: number) => y.degistir('Plan çözüldü', (t) => { t.plan = { ...(t.plan ?? { dataVer: t.dataVer }), dataVer: t.dataVer, cozum: n }; }, { planKoru: true });
  const cozum = (c: PlanlamaCalismasi) => (c.plan as unknown as { cozum?: number } | null)?.cozum;

  it('2792 a: plan çözümü geri alınınca önceki plan yerleşimi gelir, güncel sayılır; yinele yeniden getirir', () => {
    const { y, uyarilar } = kur();
    coz(y, 1);
    coz(y, 2);
    expect(cozum(y.calisma)).toBe(2);
    expect(y.geriAl()).toBe(true);
    expect(cozum(y.calisma)).toBe(1);
    expect(y.calisma.plan?.dataVer).toBe(y.calisma.dataVer);
    expect(y.yinele()).toBe(true);
    expect(cozum(y.calisma)).toBe(2);
    expect(y.calisma.plan?.dataVer).toBe(y.calisma.dataVer);
    expect(uyarilar).toEqual([]);
  });

  it('2792 a: tarayıcıda en çok 20 plan kopyası; daha eskisi yalnız girdileri getirir', () => {
    const { y } = kur();
    for (let i = 1; i <= 25; i++) coz(y, i);
    for (let i = 0; i < 20; i++) y.geriAl();
    expect(cozum(y.calisma)).toBe(5);
    expect(y.geriAl()).toBe(true);
    expect(cozum(y.calisma)).toBe(5);
  });

  it('2792 a (Atölye): kopyadan sonra veri dışarıdan değiştiyse geri gelen plan güncel sayılmaz, "yeniden çözün" uyarısı çıkar', () => {
    const { y: a } = kur();
    coz(a, 1);
    coz(a, 2);
    // Yeniden okunan çalışmada veri sürümü ilerlemiş: başka sayfa ya da atölye verisi gelmiş.
    const okunan = { ...structuredClone(a.calisma), dataVer: a.calisma.dataVer + 2 };
    const { y: b, uyarilar } = kur({ calisma: okunan, surum: 9, gecmis: a.gecmis() });
    expect(b.geriAl()).toBe(true);
    expect(cozum(b.calisma)).toBe(1);
    expect(b.calisma.plan?.dataVer).not.toBe(b.calisma.dataVer);
    expect(uyarilar).toEqual([PLAN_ESKI]);
  });

  it('2794 1/3 a: taşımadan sonra kendiliğinden uygulanan plan taşımayla tek adımdır; tek Geri al kilidi ve planı birlikte geri getirir', () => {
    const { y: a } = kur();
    coz(a, 1);
    a.komutBasladi('İş taşındı');
    const okunan = structuredClone(a.calisma) as PlanlamaCalismasi & Record<string, unknown>;
    okunan.locks = { 'S1.a3': { m: 'M1', S: 12 } };
    okunan.dataVer = a.calisma.dataVer + 1;
    const { y: b } = kur({ calisma: okunan as PlanlamaCalismasi, surum: 9, gecmis: a.gecmis() });
    b.degistir('Bekleyen değişiklik uygulandı', (t) => { t.plan = { ...(t.plan ?? { dataVer: t.dataVer }), dataVer: t.dataVer, cozum: 2 }; }, { planKoru: true, komutunDevami: true });
    expect(cozum(b.calisma)).toBe(2);
    expect(b.geriAdimlari().map((g) => g.ne)).toEqual(['İş taşındı', 'Plan çözüldü']);
    expect(b.geriAl()).toBe(true);
    expect(b.calisma.locks).toEqual({});
    expect(cozum(b.calisma)).toBe(1);
    // Komutun devamı değilse (elle Uygula) ayrı adımdır.
    b.degistir('Bekleyen değişiklik uygulandı', (t) => { t.plan = { ...(t.plan ?? { dataVer: t.dataVer }), dataVer: t.dataVer, cozum: 3 }; }, { planKoru: true, komutunDevami: true });
    expect(b.geriAdimlari().map((g) => g.ne)).toEqual(['Bekleyen değişiklik uygulandı', 'Plan çözüldü']);
  });
});
