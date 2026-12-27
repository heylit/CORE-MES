import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiHatasi } from '../../../ortak/veri/api.ts';
import { ALAN_ILETISI, BUYUK_ILETISI, CATISMA_ILETISI, KayitYazici, YETKI_ILETISI, type KayitAyari } from './kayit.ts';

const ONEK = 'cnc-kurulum-motoru';
const ANAHTAR = `${ONEK}.v1`;
const EMIR = `${ONEK}.emir`;

function kur(ayar: Partial<KayitAyari> = {}, ilk: Record<string, { deger: string; surum: number }> = {}) {
  const istekler: { tip: string; veri: Record<string, unknown> }[] = [];
  const uyarilar: string[] = [];
  let surum = 1;
  const isle = vi.fn(async (tip: string, veri: unknown) => {
    istekler.push({ tip, veri: veri as Record<string, unknown> });
    surum += 1;
    return { kayit: { surum } };
  });
  const y = new KayitYazici({ isle, yazabilir: true, maliyetGorur: true, onek: ONEK, emirAnahtari: EMIR, uyar: (i) => { uyarilar.push(i); }, ...ayar }, ilk);
  return { y, istekler, uyarilar, isle };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('KayitYazici', () => {
  it('kullanıcı dokunmadan yazmaz; ilk eylemden sonra bekleyip tek yazmada birleştirir', async () => {
    const { y, istekler } = kur({}, { [ANAHTAR]: { deger: '{"a":0}', surum: 3 } });
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(istekler).toHaveLength(0);
    y.eylem();
    y.degistir(ANAHTAR, '{"a":2}');
    await vi.advanceTimersByTimeAsync(1000);
    expect(istekler).toEqual([{ tip: 'kayit-yaz', veri: { anahtar: ANAHTAR, bicim: 'json', deger: { a: 2 }, beklenenSurum: 3 } }]);
    expect(y.surum(ANAHTAR)).toBe(2);
  });

  it('maliyet yetkisi yoksa para alanları kayda gönderilmez, ölçüler gider; yetkiliyse hepsi gider', async () => {
    const durum = { machine: 'f5a', stock: { ax: 40, price: 92.5 }, life: { vc: 180, price: 840, rate: 1750 } };
    const yetkisiz = kur({ maliyetGorur: false });
    yetkisiz.y.eylem();
    yetkisiz.y.degistir(ANAHTAR, JSON.stringify(durum));
    await vi.advanceTimersByTimeAsync(1000);
    expect(yetkisiz.istekler[0]?.veri['deger']).toEqual({ machine: 'f5a', stock: { ax: 40 }, life: { vc: 180 } });
    const yetkili = kur({ maliyetGorur: true });
    yetkili.y.eylem();
    yetkili.y.degistir(ANAHTAR, JSON.stringify(durum));
    await vi.advanceTimersByTimeAsync(1000);
    expect(yetkili.istekler[0]?.veri['deger']).toEqual(durum);
  });

  it('metni yazma anında üretir; JSON olmayan metin düz metin gider; silme sürümle gider', async () => {
    const { y, istekler } = kur({}, { [`${ONEK}.not`]: { deger: 'x', surum: 4 } });
    y.eylem();
    const uret = vi.fn(() => 'duz metin');
    y.degistir(`${ONEK}.ek`, uret);
    expect(uret).not.toHaveBeenCalled();
    y.degistir(`${ONEK}.not`, null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(uret).toHaveBeenCalledTimes(1);
    expect(istekler).toContainEqual({ tip: 'kayit-yaz', veri: { anahtar: `${ONEK}.ek`, bicim: 'metin', deger: 'duz metin', beklenenSurum: null } });
    expect(istekler).toContainEqual({ tip: 'kayit-sil', veri: { anahtar: `${ONEK}.not`, beklenenSurum: 4 } });
  });

  it('emir anahtarlarını, önek dışını ve yazma yetkisi yokken hiçbirini yazmaz', async () => {
    const { y, istekler } = kur();
    y.eylem();
    y.degistir(EMIR, '1');
    y.degistir(`${EMIR}.7`, '{}');
    y.degistir('baska', '{}');
    await vi.advanceTimersByTimeAsync(1000);
    expect(istekler).toHaveLength(0);
    const salt = kur({ yazabilir: false });
    salt.y.eylem();
    salt.y.degistir(ANAHTAR, '{}');
    await vi.advanceTimersByTimeAsync(1000);
    expect(salt.istekler).toHaveLength(0);
    expect(salt.y.deger(ANAHTAR)).toBe('{}');
  });

  it('yalnız takım değiştirebilen kişide yalnız durum işleyiciye gider', async () => {
    const { y, istekler } = kur({ yalnizDurum: true, durumAnahtari: ANAHTAR });
    y.eylem();
    y.degistir(`${ONEK}.secim`, '{}');
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(1000);
    expect(istekler.map((i) => (i.veri as { anahtar: string }).anahtar)).toEqual([ANAHTAR]);
  });

  it('409 ve 403 yazmayı durdurur ve bir kez uyarır', async () => {
    for (const [durum, ileti] of [[409, CATISMA_ILETISI], [403, YETKI_ILETISI]] as const) {
      const isle = vi.fn(async () => { throw new ApiHatasi(durum, { kod: durum === 409 ? 'CAKISMA' : 'YETKI_YOK', mesaj: 'x' }); });
      const { y, uyarilar } = kur({ isle });
      y.eylem();
      y.degistir(ANAHTAR, '{"a":1}');
      await vi.advanceTimersByTimeAsync(1000);
      y.degistir(ANAHTAR, '{"a":2}');
      await vi.advanceTimersByTimeAsync(1000);
      expect(isle).toHaveBeenCalledTimes(1);
      expect(uyarilar).toEqual([ileti]);
      expect(y.durduMu).toBe(true);
    }
  });

  it('sunucunun reddettiği kayıt söylenir ve gösterge "kaydedilmedi" der; sonraki yazma kabul edilince "kaydedildi" olur (4957)', async () => {
    const durumlar: (string | null)[] = [];
    const cevaplar = [() => Promise.reject(new ApiHatasi(422, { kod: 'GECERSIZ', mesaj: 'Adet eksi olamaz.' })), () => Promise.resolve({ kayit: { surum: 5 } })];
    const { y, uyarilar } = kur({ isle: () => cevaplar.shift()!(), kayitDurumu: (d) => { if (durumlar.at(-1) !== d) durumlar.push(d); } }, { [ANAHTAR]: { deger: '{"a":0}', surum: 3 } });
    y.eylem();
    expect(durumlar).toEqual([]);
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(uyarilar).toEqual(['Kurulum kaydedilmedi: Adet eksi olamaz.']);
    expect(durumlar).toEqual(['kaydediliyor', 'kaydedilmedi']);
    y.degistir(ANAHTAR, '{"a":2}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(uyarilar).toHaveLength(1);
    expect(durumlar.at(-1)).toBe('kaydedildi');
  });

  it('sunucuya gitmeyen değişiklikte gösterge "kaydedildi" demez (4957)', async () => {
    const durumlar: (string | null)[] = [];
    const cevaplar = [{ kayit: { surum: 3 }, gonderilmedi: true }, { kayit: { surum: 4 } }];
    const { y } = kur({ isle: () => Promise.resolve(cevaplar.shift()), kayitDurumu: (d) => { durumlar.push(d); } }, { [ANAHTAR]: { deger: '{"a":0}', surum: 3 } });
    y.eylem();
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(durumlar.at(-1)).toBeNull();
    y.degistir(ANAHTAR, '{"a":2}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(durumlar.at(-1)).toBe('kaydedildi');
  });

  it('sınırı aşan kaydı göndermez, bir kez uyarır', async () => {
    const durumlar: (string | null)[] = [];
    const { y, istekler, uyarilar } = kur({ azamiBayt: 50, kayitDurumu: (d) => { durumlar.push(d); } });
    y.eylem();
    y.degistir(ANAHTAR, JSON.stringify({ uzun: 'x'.repeat(100) }));
    await vi.advanceTimersByTimeAsync(1000);
    y.degistir(ANAHTAR, JSON.stringify({ uzun: 'y'.repeat(100) }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(istekler).toHaveLength(0);
    expect(uyarilar).toEqual([BUYUK_ILETISI]);
    expect(durumlar.at(-1)).toBe('kaydedilmedi');
  });

  it('bağlantı hatasında yeniden dener; bosalt bekleyen her yazmayı bitirir', async () => {
    let kez = 0;
    const isle = vi.fn(async () => { kez += 1; if (kez === 1) throw new TypeError('ag'); return { kayit: { surum: 9 } }; });
    const { y } = kur({ isle });
    y.degistir(ANAHTAR, '{"a":1}');
    const bitti = y.bosalt();
    await vi.advanceTimersByTimeAsync(6000);
    await bitti;
    expect(isle).toHaveBeenCalledTimes(2);
    expect(y.surum(ANAHTAR)).toBe(9);
  });

  it('bağlantı hatasından sonra kişinin yeni kaydı gittiyse eski metin yeniden yazılmaz (5333)', async () => {
    const yazilan: unknown[] = [];
    const isle = vi.fn(async (_tip: string, veri: unknown) => {
      yazilan.push((veri as { deger: unknown }).deger);
      if (yazilan.length === 1) throw new TypeError('ag');
      return { kayit: { surum: 9 } };
    });
    const { y } = kur({ isle });
    y.eylem();
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(1000);
    y.degistir(ANAHTAR, '{"a":2}');
    await vi.advanceTimersByTimeAsync(20000);
    expect(yazilan).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('kayıt yazıldı ama takım değişimi bekliyorsa kişi bir şey yapmadan 5 sn sonra yeniden denenir; kesin cevapta durur', async () => {
    let kez = 0;
    const isle = vi.fn(async () => { kez += 1; return { kayit: { surum: 4 }, ...(kez === 1 ? { yenidenDene: true } : {}) }; });
    const { y } = kur({ isle, durumAnahtari: ANAHTAR });
    y.eylem();
    y.degistir(ANAHTAR, '{"a":1}');
    await vi.advanceTimersByTimeAsync(1000);
    expect(isle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(isle).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20000);
    expect(isle).toHaveBeenCalledTimes(2);
  });

  it('durdur sonrası yazmaz', async () => {
    const { y, istekler } = kur();
    y.eylem();
    y.durdur();
    y.degistir(ANAHTAR, '{}');
    y.hepsiniYaz();
    await vi.advanceTimersByTimeAsync(1000);
    expect(istekler).toHaveLength(0);
  });

  describe('4957: durum alan alan ve ekrandaki iş emriyle yazılır', () => {
    const ILK = {
      [ANAHTAR]: { deger: JSON.stringify({ material: 'c45', inv: { T1: { qty: 1 }, T2: { qty: 2 } } }), surum: 5, ortakSurum: 4, emirSurum: 5 },
      [EMIR]: { deger: JSON.stringify({ id: 7, uretimEmriId: 3 }), surum: 2 },
    };
    const yazdir = async (y: KayitYazici, deger: unknown) => { y.eylem(); y.degistir(ANAHTAR, JSON.stringify(deger)); await vi.advanceTimersByTimeAsync(1000); };
    const cakisma = (neden: string) => new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Sunucu iletisi', ayrinti: { neden } });

    it('görünen iş emrini, gördüğü sürümleri ve yalnız değişen alanları gönderir; başkasının değiştirdiğini ekrana verir', async () => {
      const baskasi = vi.fn(), istekler: Record<string, unknown>[] = [];
      const isle = vi.fn(async (_tip: string, veri: unknown) => {
        istekler.push(veri as Record<string, unknown>);
        return { kayit: { surum: 9, ortakSurum: 8, emirSurum: 9 }, baskasi: istekler.length === 1 ? [{ alan: ['inv', 'T2'], deger: { qty: 6 } }] : undefined };
      });
      const { y } = kur({ isle, durumAnahtari: ANAHTAR, baskasi }, ILK);
      await yazdir(y, { material: 'al', inv: { T1: { qty: 0 }, T2: { qty: 2 } } });
      expect(istekler[0]).toMatchObject({ isEmriId: 7, emirSurum: 5, ortak: { surum: 4, alanlar: [['material'], ['inv', 'T1']] } });
      expect(baskasi).toHaveBeenCalledWith([{ alan: ['inv', 'T2'], eski: { qty: 2 }, deger: { qty: 6 } }]);
      // Ekran yeni değeri aldıktan sonra o alan kişinin değişikliği sayılmaz.
      await yazdir(y, { material: 'ti', inv: { T1: { qty: 0 }, T2: { qty: 6 } } });
      expect(istekler[1]).toMatchObject({ emirSurum: 9, ortak: { surum: 8, alanlar: [['material']] } });
    });

    it('aynı alanı başkası da değiştirdiyse değer ekranda kalır, kendiliğinden yazılmaz; kişi yeniden değiştirince güncel sürümle yazılır', async () => {
      const yazilan: Record<string, unknown>[] = [];
      const isle = vi.fn(async (tip: string, veri: unknown) => {
        if (tip === 'kayitlar') return { kayitlar: [{ anahtar: ANAHTAR, bicim: 'json', deger: { material: 'ti', inv: { T1: { qty: 1 }, T2: { qty: 3 } } }, surum: 11, ortakSurum: 11, emirSurum: 5 }] };
        yazilan.push(veri as Record<string, unknown>);
        if (yazilan.length === 1) throw cakisma('ALAN_CAKISMASI');
        return { kayit: { surum: 12, ortakSurum: 12, emirSurum: 5 } };
      });
      const baskasi = vi.fn();
      const { y, uyarilar } = kur({ isle, durumAnahtari: ANAHTAR, baskasi }, ILK);
      await yazdir(y, { material: 'al', inv: { T1: { qty: 1 }, T2: { qty: 2 } } });
      await vi.advanceTimersByTimeAsync(20000);
      expect(uyarilar).toEqual([ALAN_ILETISI]);
      expect(yazilan).toHaveLength(1);
      expect(baskasi).toHaveBeenCalledWith([{ alan: ['inv', 'T2'], eski: { qty: 2 }, deger: { qty: 3 } }]);
      // İlgisiz kayıt çakışan alanı göndermez: ötekinin değeri habersiz silinmez.
      await yazdir(y, { material: 'al', inv: { T1: { qty: 0 }, T2: { qty: 3 } } });
      expect(yazilan[1]).toMatchObject({ deger: { material: 'ti' }, ortak: { surum: 11, alanlar: [['inv', 'T1']] } });
      await yazdir(y, { material: 'cu', inv: { T1: { qty: 0 }, T2: { qty: 3 } } });
      expect(yazilan[2]).toMatchObject({ deger: { material: 'cu' }, ortak: { surum: 12, alanlar: [['material']] } });
    });

    it('iş emri başka sekmede değiştiyse sunucunun iletisi gösterilir ve yazma durur', async () => {
      const isle = vi.fn(async () => { throw cakisma('BASKA_IS_EMRI'); });
      const { y, uyarilar } = kur({ isle, durumAnahtari: ANAHTAR }, ILK);
      await yazdir(y, { material: 'al' });
      expect(uyarilar).toEqual(['Sunucu iletisi']);
      expect(y.durduMu).toBe(true);
    });
  });
});
