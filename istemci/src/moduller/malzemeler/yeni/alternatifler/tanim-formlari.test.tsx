import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AlternatifKurali, AlternatifTanimlariCevabi, GrupSinirlariCevabi, KartZarfiCevabi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { ESKI_SURUM_ILETISI, ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import { YONETICI, json, sunucuKur, yeniEkranAc } from '../test-ortak.tsx';
import { kuralHatalari, kuralOzeti, sayiHatasi, sayiMetni, sinirHatalari, sinirOzeti, type KuralFormu, type SinirFormu } from './form-ozeti.ts';
import { sinirGovdesi } from './GrupSinirlari.tsx';
import { kuralGovdesi } from './pencereler.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 5502: alternatif kuralı, muadil ve grup sınırı pencereleri ortak özetli formda.
const KURAL_YOLU = '/malzeme-alternatifleri/kurallar/kaydet', SINIR_YOLU = '/malzeme-alternatifleri/siniri/kaydet', MUADIL_YOLU = '/malzeme-alternatifleri/kalite-muadilleri/kaydet';
const kural = (ek: Partial<AlternatifKurali>): AlternatifKurali => ({
  id: 3, kapsamTuru: 'aile', kapsam: 'metal', kapsamAdi: null, kaliteAcik: null, durumAcik: null, sartliAcik: null, boyUzunKesilir: null, yuzeySerbest: null,
  payTuru: 'yuzde', payDeger: 12.5, payEnAzMm: 1.125, kapali: null, gerekce: 'Örnek gerekçe', surum: 2, guncelleyen: 'Deneme Yönetici', guncelleme: '2026-11-19T08:00:00.000+03:00', ...ek,
});
const tanimlar = (kurallar: AlternatifKurali[]): AlternatifTanimlariCevabi => ({
  kurallar, kaliteMuadilleri: [{ kalite: 'C45', muadil: '42CrMo4', tur: 'ust', notu: null, surum: 1 }], durumMuadilleri: [],
});
const SINIRLAR: GrupSinirlariCevabi = {
  siniri: [
    { id: 4, kapsamTuru: 'kalite', kapsam: 'C45', nitelik: 'd', degerler: null, alt: 12.5, ust: 1.125 * 1000, surum: 2 },
    { id: 6, kapsamTuru: 'kalite', kapsam: 'ORN-SILINDI', nitelik: 'durum', degerler: [], alt: null, ust: null, surum: 5 },
  ],
  kapsamlar: [{ kapsamTuru: 'kalite', kapsam: 'C45', kart: 7 }, { kapsamTuru: 'sinif', kapsam: 'metal/celik', kart: 12 }],
};
const ZARF: KartZarfiCevabi = {
  kart: { no: 1, kod: 'HM-MET-C45-0001', ad: 'Örnek çubuk C45 Ø50', aile: 'metal', sinif: 'celik' },
  zarf: {
    kapali: false, gerekce: null, kapaliKaynak: null, sartliAcik: false, sartliKaynak: null,
    kalite: { istenen: 'C45', acik: true, secenekler: [], kaynak: null, sinir: false }, durum: { istenen: null, acik: true, secenekler: [], kaynak: null, sinir: false },
    form: 'cubuk', olcu: [], pay: { tur: 'tam', deger: 0, enAzMm: 0, kaynak: null },
    boy: { anahtar: 'l', istenen: 1000, uzunKesilir: true, kaynak: null, enAz: null, enCok: null, sinirKaynak: null },
    yuzey: { istenen: null, serbest: false, kaynak: null, secenekler: [], sinir: false },
  },
  kartlar: [],
};
type Yollar = NonNullable<Parameters<typeof sunucuKur>[1]>;
const kur = (ek: Yollar = {}, kurallar: () => AlternatifKurali[] = () => [kural({})]) => sunucuKur(YONETICI, {
  'GET /malzeme-alternatifleri': () => json(200, tanimlar(kurallar())), 'GET /malzeme-alternatifleri/siniri': () => json(200, SINIRLAR),
  'GET /malzeme-alternatifleri/zarf/1': () => json(200, ZARF), ...ek,
});
const sekme = async (ad: RegExp) => {
  yeniEkranAc('/malzemeler/alternatifler');
  fireEvent.click(await screen.findByRole('tab', { name: /Genel kurallar/ }));
  fireEvent.click(await screen.findByRole('tab', { name: ad }));
};
const pencereAc = async (ad: RegExp, dugme: string | RegExp) => {
  await sekme(ad);
  fireEvent.click(await screen.findByRole('button', { name: dugme }));
  return within(await screen.findByRole('dialog'));
};
const yaz = (p: ReturnType<typeof within>, etiket: RegExp | string, value: string) => { fireEvent.change(p.getByLabelText(etiket), { target: { value } }); };
const deger = (p: ReturnType<typeof within>, etiket: RegExp | string) => (p.getByLabelText(etiket) as HTMLInputElement).value;
const kaydet = (p: ReturnType<typeof within>) => { fireEvent.click(p.getByRole('button', { name: /^Kaydet/ })); };
const gidenler = (istekler: { yol: string; yontem: string; govde?: unknown }[], yol: string) => istekler.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde);

const adres = (g: Parameters<typeof fetch>[0]): string => (g instanceof Request ? g.url : String(g));

const BOS_KURAL: KuralFormu = {
  kapsamTuru: 'aile', kapsam: 'metal', kaliteAcik: '', durumAcik: '', sartliAcik: '', boyUzunKesilir: '', yuzeySerbest: '', payTuru: '', payDeger: '', payEnAzMm: '', kapali: '', gerekce: '',
};
const BOS_SINIR: SinirFormu = { kapsamTuru: 'sinif', kapsam: 'metal/celik', nitelik: 'kalite', degerler: [], yeni: '', alt: '', ust: '' };

describe('sayı denetimi ve gövde (5502)', () => {
  test('harf, eksi, fazlası ve belirsiz nokta durur; sıfır, virgül ve kayıtlı ondalık geçer', () => {
    for (const x of ['abc', '-1', '1.250', '1000,5', '1e2']) expect(sayiHatasi(x, 1000), x).not.toBeNull();
    for (const x of ['', '0', '12,5', '12.5', '0.125', '1000', sayiMetni(1.125)]) expect(sayiHatasi(x, 1000), x).toBeNull();
    expect(sayiHatasi('6000', 100_000)).toBeNull();
  });

  test('gizlenen pay değeri gitmez; kural pay sınırı 1000, grup sınırı 100000 mm', () => {
    const dolu = { ...BOS_KURAL, payDeger: '5', payEnAzMm: '3' };
    expect(kuralGovdesi(dolu, undefined)).toMatchObject({ payTuru: null, payDeger: null, payEnAzMm: null });
    expect(kuralGovdesi({ ...dolu, payTuru: 'tam' }, undefined)).toMatchObject({ payDeger: null, payEnAzMm: null });
    expect(kuralGovdesi({ ...dolu, payTuru: 'mm' }, undefined)).toMatchObject({ payDeger: 5, payEnAzMm: null });
    expect(kuralGovdesi({ ...dolu, payTuru: 'yuzde' }, undefined)).toMatchObject({ payDeger: 5, payEnAzMm: 3 });
    expect(kuralHatalari({ ...dolu, payTuru: 'mm', payDeger: '1001' }, null)).toHaveProperty('payDeger');
    expect(kuralHatalari({ ...dolu, payTuru: 'mm', payEnAzMm: 'abc' }, null)).toEqual({});
    expect(kuralHatalari({ ...dolu, payTuru: 'yuzde', payEnAzMm: 'abc' }, null)).toHaveProperty('payEnAzMm');
    expect(sinirHatalari({ ...BOS_SINIR, nitelik: 'l', ust: '6000' }, false)).toEqual({});
  });

  test('grup sınırı: sıfır ve eşit uç geçer, iki ucu boş ve ters aralık durur; boş liste geçer ve anlamı yazar', () => {
    const olcu = { ...BOS_SINIR, nitelik: 'd' as const };
    expect(sinirHatalari({ ...olcu, alt: '0' }, false)).toEqual({});
    expect(sinirGovdesi({ ...olcu, alt: '0' }, undefined)).toMatchObject({ alt: 0, ust: null, degerler: null });
    expect(sinirHatalari({ ...olcu, alt: '5', ust: '5' }, false)).toEqual({});
    expect(sinirHatalari(olcu, false)).toHaveProperty('alt');
    expect(sinirHatalari({ ...olcu, alt: '6', ust: '5' }, false)).toHaveProperty('alt');
    expect(sinirHatalari({ ...olcu, alt: 'abc', ust: '5' }, false)).toHaveProperty('alt');
    expect(sinirHatalari(BOS_SINIR, true)).toEqual({});
    expect(sinirOzeti(BOS_SINIR, {}, true).sonuc).toBe('İzinli değer yok, alternatif çıkmaz');
    expect(sinirHatalari({ ...BOS_SINIR, yeni: 'C40' }, true)).toHaveProperty('yeni');
  });

  test('kural özeti yalnız üst kapsamdan ayrılan alanları yazar', () => {
    expect(kuralOzeti(BOS_KURAL, {}, 'metal')).toMatchObject({ sonuc: 'Hepsi üst kapsamdan', satirlar: [{ deger: 'Aile metal' }, { deger: 'hepsi üst kapsamdan' }] });
    const d = { ...BOS_KURAL, payTuru: 'yuzde', payDeger: '12,5', payEnAzMm: '3', durumAcik: 'hayir' };
    expect(kuralOzeti(d, {}, 'metal').satirlar.map((x) => x.deger)).toEqual(['Aile metal', '+%12,5, en az 3 mm', 'Yalnız aynı durum']);
    expect(kuralOzeti({ ...BOS_KURAL, kapali: 'evet' }, { gerekce: 'x' }, 'metal').satirlar.at(-1)).toMatchObject({ ad: 'Gerekçe', deger: null, zorunlu: true });
  });
});

describe('Kural penceresi (5502)', () => {
  test('eksikler birlikte yazar, ilkine gidilir; kapatmadan vazgeçince gerekçe durur', async () => {
    const istekler = kur();
    const p = await pencereAc(/Kurallar/, 'Kural ekle');
    yaz(p, 'Ölçü payı', 'mm');
    expect((p.getByLabelText(/^Gerekçe/) as HTMLTextAreaElement).required).toBe(false);
    yaz(p, 'Alternatif', 'evet');
    expect((p.getByLabelText(/^Gerekçe/) as HTMLTextAreaElement).required).toBe(true);
    fireEvent.click(p.getByRole('button', { name: 'Kaydet (3 eksik)' }));
    expect(p.getByText('Kapsamı yazın.')).toBeTruthy();
    expect(p.getByText('Pay değeri girin.')).toBeTruthy();
    expect(p.getByText('Alternatifi kapatırken gerekçe yazın.')).toBeTruthy();
    expect(document.activeElement).toBe(p.getByLabelText(/^Uygulandığı yer/));
    yaz(p, /^Gerekçe/, 'Örnek şart');
    yaz(p, 'Alternatif', 'hayir');
    expect(deger(p, /^Gerekçe/)).toBe('Örnek şart');
    expect(gidenler(istekler, KURAL_YOLU)).toEqual([]);
  });

  test('harf ve belirsiz sayı alanda durur; kapsam türü değişince yer boşalır, yüzdeye dönünce "En az" durur', async () => {
    const istekler = kur();
    const p = await pencereAc(/Kurallar/, 'Kural ekle');
    yaz(p, /^Uygulandığı yer/, 'metal');
    yaz(p, 'Ölçü payı', 'yuzde');
    yaz(p, /^Pay \(%\)/, '1.250');
    yaz(p, 'En az (mm)', 'abc');
    kaydet(p);
    expect(p.getByText('Nokta belirsiz: 1250 ya da 1,25 gibi yazın.')).toBeTruthy();
    expect(p.getByLabelText(/^Pay \(%\)/).getAttribute('aria-invalid')).toBe('true');
    expect(p.getByLabelText('En az (mm)').getAttribute('aria-invalid')).toBe('true');
    yaz(p, 'En az (mm)', '3');
    yaz(p, 'Ölçü payı', 'mm');
    yaz(p, 'Ölçü payı', 'yuzde');
    expect(deger(p, 'En az (mm)')).toBe('3');
    yaz(p, 'Kapsam', 'sinif');
    expect(deger(p, /^Uygulandığı yer/)).toBe('');
    expect(gidenler(istekler, KURAL_YOLU)).toEqual([]);
  });

  test('kayıtlı ondalık dokunulmadan aynı gider; iki basış tek istek yollar', async () => {
    let cevapla = (): void => undefined;
    const istekler = kur({ [`POST ${KURAL_YOLU}`]: () => json(200, { tamam: true }) });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => {
      const c = await asil(...a);
      if (adres(a[0]).includes('kurallar/kaydet')) await new Promise<void>((r) => { cevapla = r; });
      return c;
    });
    await sekme(/Kurallar/);
    fireEvent.click(await screen.findByText('metal'));
    const p = within(await screen.findByRole('dialog'));
    expect(deger(p, /^Pay \(%\)/)).toBe('12,5');
    const form = p.getByRole('button', { name: /^Kaydet/ }).closest('form')!;
    act(() => { form.requestSubmit(); form.requestSubmit(); });
    await waitFor(() => expect(gidenler(istekler, KURAL_YOLU)).toHaveLength(1));
    expect(gidenler(istekler, KURAL_YOLU)[0]).toMatchObject({ kapsam: 'metal', payDeger: 12.5, payEnAzMm: 1.125, surum: 2 });
    await act(async () => { cevapla(); await Promise.resolve(); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gidenler(istekler, KURAL_YOLU)).toHaveLength(1);
  });

  test('başkası değiştirmişse yazılan durur, "Kaydı yenile" yeni kaydı ve sürümünü getirir', async () => {
    let yazildi = false;
    const istekler = kur({
      [`POST ${KURAL_YOLU}`]: () => { if (yazildi) return json(200, { tamam: true }); yazildi = true; return json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }); },
    }, () => [yazildi ? kural({ payDeger: 20, surum: 3 }) : kural({})]);
    await sekme(/Kurallar/);
    fireEvent.click(await screen.findByText('metal'));
    const p = within(await screen.findByRole('dialog'));
    yaz(p, /^Gerekçe/, 'Benim yazdığım');
    kaydet(p);
    const yenile = await p.findByRole('button', { name: 'Kaydı yenile' });
    expect(deger(p, /^Gerekçe/)).toBe('Benim yazdığım');
    fireEvent.click(yenile);
    expect(deger(p, /^Pay \(%\)/)).toBe('20');
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, KURAL_YOLU)).toHaveLength(2));
    expect(gidenler(istekler, KURAL_YOLU).map((g) => (g as { surum: number }).surum)).toEqual([2, 3]);
  });

  test('muadil ve grup sınırında da çakışma yazılanı silmez; yenileyince yeni sürüm gider', async () => {
    let surum = 1;
    const yazma = (g: unknown) => {
      surum = 9;
      return (g as { surum: number }).surum === 9 ? json(200, { tamam: true }) : json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } });
    };
    const istekler = kur({
      'GET /malzeme-alternatifleri': () => json(200, { ...tanimlar([]), kaliteMuadilleri: [{ kalite: 'C45', muadil: '42CrMo4', tur: 'ust', notu: surum === 1 ? null : 'Başkasının notu', surum }] }),
      'GET /malzeme-alternatifleri/siniri': () => json(200, { ...SINIRLAR, siniri: [{ ...SINIRLAR.siniri[0]!, alt: surum === 1 ? 12.5 : 40, surum }] }),
      [`POST ${MUADIL_YOLU}`]: yazma, [`POST ${SINIR_YOLU}`]: yazma,
    });
    for (const x of [
      { sekme: /Muadil tablosu/, satir: '42CrMo4', kutu: 'Not', yeni: 'Başkasının notu', yol: MUADIL_YOLU },
      { sekme: /Grup sınırları/, satir: 'C45', kutu: 'En az (mm)', yeni: '40', yol: SINIR_YOLU },
    ]) {
      surum = 1;
      await sekme(x.sekme);
      fireEvent.click((await screen.findAllByText(x.satir))[0]!);
      const p = within(await screen.findByRole('dialog'));
      yaz(p, x.kutu, '55');
      kaydet(p);
      await p.findByRole('button', { name: 'Kaydı yenile' });
      // Liste arkada yenilendi; yenilemeden yeniden kaydedilirse sürüm yine açılıştakidir, başkasının yazdığı ezilmez.
      kaydet(p);
      await waitFor(() => expect(gidenler(istekler, x.yol)).toHaveLength(2));
      const yenile = await p.findByRole('button', { name: 'Kaydı yenile' });
      expect(deger(p, x.kutu)).toBe('55');
      fireEvent.click(yenile);
      expect(deger(p, x.kutu)).toBe(x.yeni);
      kaydet(p);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(gidenler(istekler, x.yol).map((g) => (g as { surum: number }).surum), x.yol).toEqual([1, 1, 9]);
      cleanup();
    }
  });

  test('kartlar okunamamışken "kart yok" denmez; okununca aynı kod geçer', async () => {
    let acik = false;
    const istekler = kur({ [`POST ${KURAL_YOLU}`]: () => json(200, { tamam: true }) });
    const asil = globalThis.fetch;
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => (!acik && adres(a[0]).includes('malzeme-katalogu-kartlari')
      ? json(500, { kod: 'SUNUCU', mesaj: 'Örnek hata' }) : asil(...a)));
    const p = await pencereAc(/Kurallar/, 'Kural ekle');
    yaz(p, 'Kapsam', 'kart');
    yaz(p, /^Uygulandığı yer/, 'HM-MET-C45-0001');
    kaydet(p);
    expect(await p.findByText(/^Kart listesi (okunuyor|okunamadı)/)).toBeTruthy();
    expect(p.queryByText('Bu stok koduyla kart yok.')).toBeNull();
    acik = true;
    await waitFor(() => { kaydet(p); expect(gidenler(istekler, KURAL_YOLU)).toMatchObject([{ kapsamTuru: 'kart', kapsam: '1' }]); });
  });

  test('sunucunun kapsam reddi alanında yazar, yazılan silinmez; cevapsız denemeden sonraki ret bunu hatırlatır', async () => {
    let n = 0;
    const istekler = kur({
      [`POST ${KURAL_YOLU}`]: () => { n += 1; if (n === 1) throw new TypeError('fetch failed'); return json(400, { kod: 'DOGRULAMA', mesaj: 'Bu kapsam için kural zaten var.', alan: 'kapsam' }); },
    });
    const p = await pencereAc(/Kurallar/, 'Kural ekle');
    yaz(p, /^Uygulandığı yer/, 'metal');
    yaz(p, /^Gerekçe/, 'Örnek');
    kaydet(p);
    expect(await p.findByText(/Cevap gelmedi\. Kayıt yazılmış olabilir/)).toBeTruthy();
    kaydet(p);
    expect(await p.findByText(/Bu kapsam için kural zaten var\. Önceki denemenin cevabı gelmemişti; kayıt yazılmış olabilir/)).toBeTruthy();
    expect(p.getByLabelText(/^Uygulandığı yer/).getAttribute('aria-invalid')).toBe('true');
    expect(deger(p, /^Gerekçe/)).toBe('Örnek');
    expect(gidenler(istekler, KURAL_YOLU)).toHaveLength(2);
  });

  test('karttan açılan kural stok kodunu gösterir, kart numarasını yollar', async () => {
    const istekler = kur({ [`POST ${KURAL_YOLU}`]: () => json(200, { tamam: true }) });
    await sekme(/Kart sonucu/);
    fireEvent.click(await screen.findByRole('button', { name: /HM-MET-C45-0001/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bu kartın kuralı' }));
    const p = within(await screen.findByRole('dialog'));
    expect(deger(p, 'Uygulandığı yer')).toBe('HM-MET-C45-0001');
    expect((p.getByLabelText('Uygulandığı yer') as HTMLInputElement).readOnly).toBe(true);
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, KURAL_YOLU)).toMatchObject([{ kapsamTuru: 'kart', kapsam: '1' }]));
  });

  test('kaldırma formu göndermez; ret okunur, pencere yazılanla kalır', async () => {
    const istekler = kur({ 'POST /malzeme-alternatifleri/kurallar/3/kaldir': () => json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI, ayrinti: { neden: ESKI_SURUM_NEDENI } }) });
    await sekme(/Kurallar/);
    fireEvent.click(await screen.findByText('metal'));
    const p = within(await screen.findByRole('dialog'));
    yaz(p, /^Gerekçe/, 'Benim yazdığım');
    fireEvent.click(p.getByRole('button', { name: 'Kuralı kaldır' }));
    const onay = await screen.findByRole('dialog', { name: 'Kuralı kaldır' });
    fireEvent.keyDown(within(onay).getByRole('button', { name: 'Vazgeç' }), { key: 'Enter' });
    fireEvent.keyDown(within(onay).getByRole('button', { name: 'Vazgeç' }), { key: 'Enter', ctrlKey: true });
    fireEvent.click(within(onay).getByRole('button', { name: 'Kaldır' }));
    expect(await screen.findByText(ESKI_SURUM_ILETISI)).toBeTruthy();
    expect(deger(p, /^Gerekçe/)).toBe('Benim yazdığım');
    expect(gidenler(istekler, KURAL_YOLU)).toEqual([]);
  });
});

describe('Grup sınırı ve muadil pencereleri (5502)', () => {
  test('eklenmemiş değer kaybolmaz; Enter ekler, aynı değer iki kez girmez, liste gövdeye gider', async () => {
    const istekler = kur({ [`POST ${SINIR_YOLU}`]: () => json(200, { tamam: true }) });
    const p = await pencereAc(/Grup sınırları/, 'Sınır ekle');
    yaz(p, /^Uygulandığı yer/, 'metal/celik');
    yaz(p, 'İzinli değer ekle', 'C45');
    kaydet(p);
    expect(p.getByText(/Bu değer listeye eklenmedi/)).toBeTruthy();
    expect(gidenler(istekler, SINIR_YOLU)).toEqual([]);
    fireEvent.keyDown(p.getByLabelText('İzinli değer ekle'), { key: 'Enter' });
    expect(deger(p, 'İzinli değer ekle')).toBe('');
    fireEvent.keyDown(p.getByLabelText('İzinli değer ekle'), { key: 'Enter' });
    expect(document.activeElement?.textContent).toMatch(/^Kaydet/);
    yaz(p, 'İzinli değer ekle', ' C45 ');
    fireEvent.keyDown(p.getByLabelText('İzinli değer ekle'), { key: 'Enter' });
    expect(p.getByText('Bu değer listede var.')).toBeTruthy();
    yaz(p, 'İzinli değer ekle', '');
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, SINIR_YOLU)).toEqual([{ kapsamTuru: 'sinif', kapsam: 'metal/celik', nitelik: 'kalite', degerler: [{ deger: 'C45', tur: 'tam' }], alt: null, ust: null }]));
  });

  test('nitelik değişince yazılan sayı ve liste yeni niteliğe taşınmaz', async () => {
    kur();
    const p = await pencereAc(/Grup sınırları/, 'Sınır ekle');
    yaz(p, 'İzinli değer ekle', 'C45');
    fireEvent.click(p.getByRole('button', { name: 'Ekle' }));
    yaz(p, 'Nitelik', 'd');
    yaz(p, 'En az (mm)', '50');
    yaz(p, 'En çok (mm)', '60');
    yaz(p, 'Nitelik', 'l');
    expect([deger(p, 'En az (mm)'), deger(p, 'En çok (mm)')]).toEqual(['', '']);
    yaz(p, 'Nitelik', 'kalite');
    expect(p.queryByText('C45')).toBeNull();
  });

  test('kartı kalmamış, listesi boş kayıtlı sınır düzenlenir; kayıtlı ondalık aynı gider', async () => {
    const istekler = kur({ [`POST ${SINIR_YOLU}`]: () => json(200, { tamam: true }) });
    await sekme(/Grup sınırları/);
    fireEvent.click(await screen.findByText('ORN-SILINDI'));
    let p = within(await screen.findByRole('dialog'));
    expect(p.getByText('İzinli değer yok, alternatif çıkmaz')).toBeTruthy();
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, SINIR_YOLU)).toEqual([{ kapsamTuru: 'kalite', kapsam: 'ORN-SILINDI', nitelik: 'durum', degerler: [], alt: null, ust: null, surum: 5 }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(await screen.findByText('C45'));
    p = within(await screen.findByRole('dialog'));
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, SINIR_YOLU)[1]).toMatchObject({ alt: 12.5, ust: 1125, surum: 2 }));
  });

  test('sunucunun liste reddi ekleme kutusunda, "zaten var" reddi nitelikte yazar', async () => {
    let n = 0;
    kur({ [`POST ${SINIR_YOLU}`]: () => { n += 1; return json(400, n === 1 ? { kod: 'DOGRULAMA', mesaj: 'Örnek liste hatası.', alan: 'degerler' } : { kod: 'DOGRULAMA', mesaj: 'Bu nitelik için sınır zaten var.', alan: 'nitelik' }); } });
    const p = await pencereAc(/Grup sınırları/, 'Sınır ekle');
    yaz(p, /^Uygulandığı yer/, 'metal/celik');
    kaydet(p);
    expect(await p.findByText('Örnek liste hatası.')).toBeTruthy();
    kaydet(p);
    expect(await p.findByText('Bu nitelik için sınır zaten var.')).toBeTruthy();
    expect(p.getByLabelText('Nitelik').getAttribute('aria-invalid')).toBe('true');
  });

  test('muadil: iki eksik birlikte yazar, eksikken istek gitmez', async () => {
    const istekler = kur({ 'POST /malzeme-alternatifleri/kalite-muadilleri/kaydet': () => json(200, { tamam: true }) });
    await sekme(/Muadil tablosu/);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Kalite muadilleri' })).getByRole('button', { name: 'Muadil ekle' }));
    const p = within(await screen.findByRole('dialog'));
    fireEvent.click(p.getByRole('button', { name: 'Kaydet (2 eksik)' }));
    expect(p.getByText('Kalite yazın.')).toBeTruthy();
    expect(p.getByText('Muadili yazın.')).toBeTruthy();
    yaz(p, /^Kalite/, '6082');
    yaz(p, /^Yerine kullanılabilir/, '6061');
    kaydet(p);
    await waitFor(() => expect(gidenler(istekler, '/malzeme-alternatifleri/kalite-muadilleri/kaydet')).toEqual([{ kalite: '6082', muadil: '6061', tur: 'tam', notu: null }]));
  });
});
