import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, YAZAN, YONETICI, adreseGit, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';

// Kart özetli açılır: başlıkta sayılar, Özet'te onların açılımı ve künye. Veriler uydurmadır (ORN-).
const kisi = (...islemler: Islem[]): Kullanici => ({ ...OKUYAN, id: 41, islemler: [...OKUYAN.islemler, ...islemler] });
const HEPSI = kisi('sayfa.stok', 'sayfa.malzeme-izi', 'sayfa.recete-rota', 'sayfa.uretim-emirleri', 'siparisler.oku');
const kartlar = (...l: [string, number, string, string, object?][]): Yanit => () => json(200, {
  ...ORNEK_KARTLAR, toplam: l.length,
  satirlar: l.map(([kimlik, no, kod, tur, ek]) => { const k = ornekKayit(kimlik, kod, `Örnek ${kod}`, tur) as { com: object }; return { kimlik, no, surum: 1, kayit: { ...k, ...ek, com: { ...k.com, birim: 'kg' } } }; }),
});
const bakiye = (id: number, konumKod: string, miktar: string, serbestte: boolean) => ({
  id, malzemeId: 1, malzemeAd: null, konumId: id, konumKod, partiId: null, partiEtiketi: `ORN-LOT-${String(id)}`, miktar, ilkGiris: '2026-12-01T08:00:00Z', ambalaj: null, statuId: null, serbestte,
});
const hareket = (id: number, tur: string) => ({ id, tur, miktar: '5', zaman: '2026-12-20T08:00:00Z', kaynakKonumKod: tur === 'giris' ? null : 'ORN-A1', hedefKonumKod: tur === 'cikis' ? null : 'ORN-A2', emirNo: null, kisiAd: 'ORN Kişi' });
const STOK = {
  satir: { malzemeId: 1, birim: 'kg', toplam: '172', serbest: '132', statude: '80', rezerve: '140', kritikSeviye: null, durum: 'tanimsiz', varsayilanKonum: null },
  bakiyeler: [bakiye(1, 'ORN-A1', '12', true), bakiye(2, 'ORN-KRN', '40', false), bakiye(3, 'ORN-A2', '60', true), bakiye(4, 'ORN-A3', '20', true), bakiye(5, 'ORN-A4', '40', true)],
  rezerveler: [
    { statuId: null, uretimEmriId: 11, emirNo: 'ORN-UE-11', miktar: '10' }, { statuId: 9, uretimEmriId: 12, emirNo: 'ORN-UE-12', miktar: '70' },
    ...[13, 14, 15].map((id) => ({ statuId: null, uretimEmriId: id, emirNo: `ORN-UE-${String(id)}`, miktar: '20' })),
  ],
  statuKirilimi: [], tanimliStatuler: [], bekleyenler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null },
  sonHareketler: ['giris', 'cikis', 'transfer', 'giris', 'cikis'].map((t, i) => hareket(i + 1, t)),
};
const gelen = (n: number, tarih: string | null, miktar = '10', birim = 'kg') => ({ siparisNo: `ORN-SA-${String(n)}`, tarih, miktar, birim, tedarikciAdi: 'ORN Tedarikçi' });
const IZ = { stok: null, gelecek: [gelen(1, '2020-01-05'), gelen(2, '2099-03-01'), gelen(3, null), gelen(4, '2099-04-01', '6', 'boy')], tedarikciGorunur: true, partiler: [], paraGorunur: false, para: null };
const emir = (id: number, adet: number, ek: object = {}) => ({ id, emirNo: `ORN-UE-${String(id)}`, adet, durum: 'planli', teslim: null, siradaki: null, tamamAdim: 0, adimSayisi: 4, ustKayit: false, parti: null, ...ek });
const SIPARIS = (n: number, termin: string | null) => ({ id: n, no: `ORN-SS-${String(n)}`, durum: 'onayli', firmaAd: 'ORN Müşteri', firmaKodu: null, termin });
const HAMMADDE = { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde']), 'GET /stok/malzemeler/1': () => json(200, STOK), 'GET /malzeme-izi/malzemeler/1': () => json(200, IZ) };
const MAMUL = {
  'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'MM-ORN-1', 'mamul']), 'GET /stok/malzemeler/1': () => json(200, STOK),
  'GET /rota/urunler/1': () => json(200, { rotalar: [], revizyonlar: [{ id: 1, rotaId: 1, harf: 'B', durum: 'yururlukte' }, { id: 2, rotaId: 1, harf: 'C', durum: 'taslak' }] }),
  'GET /adimli-emirler': () => json(200, { emirler: [emir(20, 100, { ustKayit: true }), emir(21, 60, { durum: 'basladi' }), emir(22, 40), emir(23, 500, { durum: 'taslak' })] }),
  'GET /siparisler': () => json(200, { satirlar: [SIPARIS(1, '2020-02-01'), SIPARIS(2, '2099-01-01'), SIPARIS(3, null)], toplam: 25, sayfa: 1, sayfaBoyu: 3 }),
  'GET /cizimler/kucuk-resimler': () => json(200, { resimler: [] }),
};
const KART = '/malzemeler/kart/k1';
const bolum = (ad: string) => screen.findByRole('region', { name: ad });
// Sayının adı, değeri, notları ve götürdüğü yer.
const sayilar = () => [...(screen.queryByRole('group', { name: 'Kısa durum' })?.querySelectorAll('dl > div') ?? [])].map((k) => [
  k.querySelector('dt')?.textContent, k.querySelector('dd')?.textContent, [...k.querySelectorAll('.tc-ms-sayi-not > span')].map((n) => n.textContent).join('; '), k.querySelector('a')?.getAttribute('href'),
]);
const satirlar = async (ad: string) => within(await within(await bolum(ad)).findByRole('list')).getAllByRole('listitem').map((x) => x.textContent);
const okumalar = (l: { yol: string }[]) => l.map((i) => i.yol).filter((y) => /^\/(stok\/malzemeler|malzeme-izi|rota|adimli-emirler|siparisler)/.test(y)).sort();

beforeEach(() => { window.scrollTo = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('5369 üstteki sayılar', () => {
  test('hammaddede serbest, işlere ayrılan ve gelecek; ara durumdan ayrılan ve başka birimdeki satır katılmaz', async () => {
    sunucuKur(HEPSI, HAMMADDE);
    yeniEkranAc(KART);
    await waitFor(() => {
      expect(sayilar()).toEqual([
        ['Stokta serbest', '132 kg', 'Serbest sayılmayan 40 kg', `${KART}?sekme=stok`],
        ['İşlere ayrılan', '70 kg', 'Ayrılmamış 62 kg', `${KART}?sekme=stok#ayrilan`],
        ['Gelecek', '30 kg', '4 açık sipariş, geciken var; 1 satır başka birimde', `${KART}?sekme=stok#gelecek`],
      ]);
    });
    // Çubuk aynı üç sayıyı oranlar.
    expect(screen.getByRole('img', { name: 'Eldekinin 70 kg kadarı ayrılmış, 62 kg kadarı ayrılmamış; 30 kg gelecek' }).querySelectorAll('line')).toHaveLength(3);
  });

  test('mamulde serbest, üretimde ve açık sipariş; dağıtılmış ana iş ve taslak toplama girmez', async () => {
    const istekler = sunucuKur(HEPSI, MAMUL);
    yeniEkranAc(KART);
    await waitFor(() => {
      expect(sayilar()).toEqual([
        ['Stokta serbest', '132 kg', 'Serbest sayılmayan 40 kg', `${KART}?sekme=stok`],
        ['Üretimde', '100 kg', 'Rota Rev B yürürlükte; Rev C taslak', `${KART}?sekme=islem`],
        ['Satış siparişi', '25 sipariş', 'termini geçen var, 01.02.2020', `${KART}?sekme=islem`],
      ]);
    });
    // Her bilgi bir kez okunur; mamulün Özet'i beklenen satın almayı istemez.
    expect(okumalar(istekler)).toEqual([
      '/adimli-emirler?malzemeNo=1', '/rota/urunler/1', '/siparisler?malzemeNo=1&durum=onayli&arsiv=hayir&sirala=termin&yon=artan&sayfaBoyu=3', '/stok/malzemeler/1',
    ]);
  });

  test('termini bugün olan sipariş gecikmiş sayılmaz', async () => {
    const bugun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(Date.now());
    sunucuKur(kisi('siparisler.oku'), { ...MAMUL, 'GET /siparisler': () => json(200, { satirlar: [SIPARIS(1, bugun)], toplam: 1, sayfa: 1, sayfaBoyu: 3 }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar()[0]?.[2]).toMatch(/^ilk termin /i); });
  });

  test('yalnız Malzeme 360 okuyanın Gelecek sayısı var olan bir bölümü açar', async () => {
    sunucuKur(kisi('sayfa.malzeme-izi'), HAMMADDE);
    yeniEkranAc(KART);
    fireEvent.click(await within(await screen.findByRole('group', { name: 'Kısa durum' })).findByRole('link', { name: /Gelecek/ }));
    expect((await screen.findByRole('tab', { name: /Stok ve ihtiyaç/ })).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => { expect(document.getElementById('gelecek')).not.toBeNull(); });
  });

  test('hiçbir satır kartın biriminde değilse toplam yerine çizgi', async () => {
    sunucuKur(kisi('sayfa.malzeme-izi'), { ...HAMMADDE, 'GET /malzeme-izi/malzemeler/1': () => json(200, { ...IZ, gelecek: [gelen(1, null, '6', 'boy')] }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar()).toEqual([['Gelecek', '— ', '1 açık sipariş; 1 satır başka birimde', `${KART}?sekme=stok#gelecek`]]); });
  });

  test.each<[string, Islem[], string[], string[]]>([
    ['yalnız katalog', [], [], []],
    ['stok', ['sayfa.stok'], ['Stokta serbest', 'İşlere ayrılan'], ['/stok/malzemeler/1']],
    ['Malzeme 360', ['sayfa.malzeme-izi'], ['Gelecek'], ['/malzeme-izi/malzemeler/1']],
    ['satış', ['siparisler.oku'], [], ['/siparisler?malzemeNo=1&sayfaBoyu=1']],
  ])('%s okuyan hammaddede yalnız kendi sayılarını görür, ötekine istek atılmaz', async (_ad, islemler, kutular, yollar) => {
    const istekler = sunucuKur(kisi(...islemler), HAMMADDE);
    yeniEkranAc(KART);
    await bolum('Tanım');
    await waitFor(() => { expect(okumalar(istekler)).toEqual(yollar); });
    expect(sayilar().map((s) => s[0])).toEqual(kutular);
    expect(screen.queryByRole('region', { name: 'Nerede duruyor' }) !== null).toBe(kutular.includes('Stokta serbest'));
  });

  test('hizmet kartında sayı ve canlı bölüm yoktur', async () => {
    const istekler = sunucuKur(HEPSI, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HZ-ORN-1', 'hizmet']) });
    yeniEkranAc(KART);
    await screen.findByRole('tabpanel', { name: 'Özet' });
    expect(sayilar()).toEqual([]);
    // Satışı olan hizmetin sekmesi kaybolmasın diye tek kayıtlık soru sorulur.
    expect(okumalar(istekler)).toEqual(['/siparisler?malzemeNo=1&sayfaBoyu=1']);
  });
});

describe('5369 Özet listeleri', () => {
  test('Nerede duruyor: serbest yerler çoktan aza iki satır, kalanı sayıyla; serbest sayılmayan yer listede yok', async () => {
    sunucuKur(HEPSI, HAMMADDE);
    yeniEkranAc(KART);
    expect((await satirlar('Nerede duruyor')).map((x) => x?.slice(0, 6))).toEqual(['ORN-A2', 'ORN-A4']);
    const b = within(await bolum('Nerede duruyor'));
    expect(b.getByRole('link', { name: '2 yer daha' }).getAttribute('href')).toBe(`${KART}?sekme=stok`);
    expect(b.queryByText('ORN-KRN')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Depo yeri tanımla' })).toBeNull();
  });

  test('Ne zaman geliyor ve Hangi işe ayrıldı: geciken ve tarihsiz söylenir; ara durumdan ayrılan listede yok', async () => {
    sunucuKur(HEPSI, { ...HAMMADDE, 'GET /malzeme-izi/malzemeler/1': () => json(200, { ...IZ, gelecek: [IZ.gelecek[0], IZ.gelecek[2], IZ.gelecek[1]] }) });
    yeniEkranAc(KART);
    const g = await satirlar('Ne zaman geliyor');
    expect(g).toHaveLength(2);
    expect(g[0]).toContain('gecikti, 05.01.2020');
    expect(g[1]).toContain('tarih yok');
    expect(within(await bolum('Ne zaman geliyor')).getByRole('link', { name: '1 sipariş daha' }).getAttribute('href')).toBe(`${KART}?sekme=stok#gelecek`);
    expect((await satirlar('Hangi işe ayrıldı')).join()).not.toContain('ORN-UE-12');
    expect(within(await bolum('Hangi işe ayrıldı')).getByRole('link', { name: '2 iş daha' }).getAttribute('href')).toBe(`${KART}?sekme=stok#ayrilan`);
  });

  test('mamulde açık işler ve siparişler; çizimi olmayan kartta boş çizim alanı açılmaz', async () => {
    sunucuKur(HEPSI, MAMUL);
    yeniEkranAc(KART);
    expect((await satirlar('Hangi iş emrinde')).map((x) => x?.slice(0, 9))).toEqual(['ORN-UE-21', 'ORN-UE-22']);
    expect(within(await bolum('Hangi iş emrinde')).getByText(/1 taslak iş sayılmadı/)).toBeTruthy();
    expect(await satirlar('Kime söz verildi')).toHaveLength(2);
    expect(within(await bolum('Kime söz verildi')).getByRole('link', { name: '23 sipariş daha' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Çizimi aç' })).toBeNull();
  });

  test('bir okuma düşerse yalnız kendi bölümü söyler; Yenile onu yeniden okur', async () => {
    let bozuk = true;
    sunucuKur(HEPSI, { ...HAMMADDE, 'GET /malzeme-izi/malzemeler/1': () => (bozuk ? json(500, { kod: 'IC_HATA', mesaj: 'ORN okuma hatası' }) : json(200, IZ)) });
    yeniEkranAc(KART);
    const b = within(await bolum('Ne zaman geliyor'));
    expect(await b.findByText(/^Okunamadı/)).toBeTruthy();
    expect(await satirlar('Nerede duruyor')).toHaveLength(2);
    expect(sayilar().map((s) => s[1])).toEqual(['132 kg', '70 kg', 'Okunamadı ']);
    expect(screen.getByRole('img', { name: /^Eldekinin/ }).getAttribute('aria-label')).toBe('Eldekinin 70 kg kadarı ayrılmış, 62 kg kadarı ayrılmamış');
    bozuk = false;
    fireEvent.click(b.getByRole('button', { name: 'Yenile' }));
    expect(await b.findByRole('list')).toBeTruthy();
  });

  test('stoğu ve hareketi olmayan kart bunu söyler, satır uydurmaz', async () => {
    const bos = { ...STOK, satir: { ...STOK.satir, toplam: '0', serbest: '0' }, bakiyeler: [], rezerveler: [], sonHareketler: [] };
    sunucuKur(kisi('sayfa.stok'), { ...HAMMADDE, 'GET /stok/malzemeler/1': () => json(200, bos) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(screen.getByRole('group', { name: 'Kısa durum' }).textContent).toContain('Stokta yok'); });
    expect(sayilar()).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Nerede duruyor' })).toBeNull();
    cleanup();
    // Stoku okumayan kişiye "Stokta yok" denmez.
    sunucuKur(kisi('sayfa.malzeme-izi'), { ...HAMMADDE, 'GET /malzeme-izi/malzemeler/1': () => json(200, { ...IZ, gelecek: [] }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(screen.getByRole('group', { name: 'Kısa durum' }).querySelector('dl')).toBeNull(); });
    expect(screen.queryByText(/Stokta yok/)).toBeNull();
  });

  const HIC = { ...STOK, satir: { ...STOK.satir, toplam: '0', serbest: '0' }, bakiyeler: [], rezerveler: [], sonHareketler: [] };
  test('hiç girmemiş kart kritik seviyedeyse boş sayılmaz, uyarısı görünür', async () => {
    sunucuKur(kisi('sayfa.stok'), { ...HAMMADDE, 'GET /stok/malzemeler/1': () => json(200, { ...HIC, satir: { ...HIC.satir, kritikSeviye: '100', durum: 'kritik' } }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar()[0]).toEqual(['Stokta serbest', '0 kg', 'Kritik stok, seviye 100', `${KART}?sekme=stok`]); });
    expect(screen.getByText('Kritik stok, seviye 100').className).toBe('tc-ms-gec');
  });

  test('eksi bakiye ve şartlı kabul Özet\'te işaretlidir', async () => {
    sunucuKur(kisi('sayfa.stok'), {
      ...HAMMADDE,
      'GET /stok/malzemeler/1': () => json(200, { ...STOK, bakiyeler: [{ ...bakiye(1, 'ORN-A1', '60', true), kaliteDurumu: 'sartli' }, bakiye(2, 'ORN-A2', '20', true), bakiye(3, 'ORN-A3', '-4', true)] }),
    });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar()[0]?.[2]).toBe('1 yerde eksi bakiye'); });
    const yerler = await satirlar('Nerede duruyor');
    expect(yerler.map((s) => s?.includes('Şartlı kabul'))).toEqual([true, false]);
  });

  test('stoğu, işi ve siparişi olmayan mamulde rotanın hâli yine söylenir', async () => {
    const bosMamul = {
      ...MAMUL, 'GET /stok/malzemeler/1': () => json(200, HIC), 'GET /adimli-emirler': () => json(200, { emirler: [] }),
      'GET /siparisler': () => json(200, { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 3 }), 'GET /rota/urunler/1': () => json(200, { rotalar: [], revizyonlar: [] }),
    };
    const durum = () => screen.getByRole('group', { name: 'Kısa durum' });
    sunucuKur(HEPSI, bosMamul);
    yeniEkranAc(KART);
    await waitFor(() => { expect([...durum().children].map((n) => n.textContent)).toEqual(['Stokta yok', 'Stok hareketi, açık iş ve satış siparişi de yok.', 'Yürürlükte rota yok']); });
    cleanup();
    sunucuKur(HEPSI, { ...bosMamul, 'GET /rota/urunler/1': () => json(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata' }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(within(durum()).getByText('Rota okunamadı')).toBeTruthy(); });
  });

  test('ayrılan serbesti aşınca eksi yazmaz, farkı söyler; oranı yanıltan çubuk çizilmez', async () => {
    sunucuKur(HEPSI, { ...HAMMADDE, 'GET /stok/malzemeler/1': () => json(200, { ...STOK, satir: { ...STOK.satir, serbest: '50' } }) });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar()[1]?.[2]).toBe('Serbestten 20 kg fazla'); });
    expect(screen.queryByRole('img', { name: /^Eldekinin/ })).toBeNull();
  });

  test('bir okuma sürerken ötekiler beklemez: sayı yerine … durur, adı bellidir', async () => {
    sunucuKur(HEPSI, { ...HAMMADDE, 'GET /malzeme-izi/malzemeler/1': () => new Promise<Response>(() => undefined) as unknown as Response });
    yeniEkranAc(KART);
    await waitFor(() => { expect(sayilar().map((s) => [s[0], s[1]])).toEqual([['Stokta serbest', '132 kg'], ['İşlere ayrılan', '70 kg'], ['Gelecek', '…Yükleniyor']]); });
  });

  test('bölüm adresi okumalar bitince hedefe iner; üstteki tablo sonradan uzarsa yeniden iner', async () => {
    const inenler: string[] = [];
    Element.prototype.scrollIntoView = function in_(this: Element) { inenler.push(this.id); };
    const izleyenler: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class {
      readonly f: () => void;
      constructor(f: () => void) { this.f = f; }
      observe(e: Element) { if (e.matches('.tc-ms-govde')) izleyenler.push(this.f); }
      disconnect() { /* yok */ }
    });
    try {
      sunucuKur(HEPSI, HAMMADDE);
      yeniEkranAc(`${KART}?sekme=stok#ayrilan`);
      await waitFor(() => { expect(inenler.filter((x) => x !== '')).toEqual(['ayrilan']); });
      expect(izleyenler).toHaveLength(1);
      izleyenler[0]!();
      expect(inenler.filter((x) => x !== '')).toEqual(['ayrilan', 'ayrilan']);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  test('aynı sayıya ikinci kez basınca bölümüne yine iner', async () => {
    const inenler: string[] = [];
    Element.prototype.scrollIntoView = function in_(this: Element) { inenler.push(this.id); };
    try {
      sunucuKur(HEPSI, HAMMADDE);
      yeniEkranAc(KART);
      await waitFor(() => { expect(sayilar()).toHaveLength(3); });
      const bas = () => { fireEvent.click(within(screen.getByRole('group', { name: 'Kısa durum' })).getByRole('link', { name: /İşlere ayrılan/ })); };
      bas();
      await waitFor(() => { expect(inenler.filter((x) => x === 'ayrilan')).toHaveLength(1); });
      bas();
      await waitFor(() => { expect(inenler.filter((x) => x === 'ayrilan')).toHaveLength(2); });
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  test('Stok sekmesinde başlıktaki sayı yinelenmez; ara durumdakinden ayrılan ayrı yazılır. Üretilende ayrılan başlıkta yok, buradadır', async () => {
    const ozet = async () => [...(await screen.findByRole('heading', { name: 'Lotlar ve yerleri' })).closest('.tc-kart')!.querySelectorAll('dl > div')].map((d) => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent]);
    sunucuKur(HEPSI, HAMMADDE);
    yeniEkranAc(`${KART}?sekme=stok`);
    expect(await ozet()).toEqual([['Toplam', '172 kg'], ['Ara durumda', '80 kg'], ['Ara durumdakinden ayrılan', '70 kg']]);
    cleanup();
    sunucuKur(HEPSI, MAMUL);
    yeniEkranAc(`${KART}?sekme=stok`);
    expect((await ozet()).slice(0, 3)).toEqual([['Toplam', '172 kg'], ['İşlere ayrılan', '70 kg'], ['Ayrılmamış', '62 kg']]);
  });
});

describe('mamulde önemli alanlar', () => {
  const ac = (tur: string, g: object, ek: object = {}, zorunlu: object = {}, genel: object = {}) => {
    sunucuKur(YONETICI, { ...MAMUL, 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'MM-ORN-1', tur, { g, ...ek }]),
      'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, genel: { ...ORNEK_AYAR.genel, ...genel }, malzeme: { ...ORNEK_AYAR.malzeme, kurallar: { mamul: { zorunlu } } } }) });
    yeniEkranAc(KART);
  };
  const kunye = async () => [...(await screen.findByRole('group', { name: 'Künye' })).querySelectorAll('dl > div')].map((d) => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent]);

  test.each(['mamul', 'yarimamul'])('%s: yazılı resim bilgisi başlıkta, yazılmamış resim no künyede; yerlilikte sıfır değerdir', async (tur) => {
    ac(tur, { ad: 'ORN', resim: 'ORN-TR-1', yerlilik: 0 });
    expect([...(await screen.findByLabelText('Teknik resim')).children].map((d) => d.textContent)).toEqual(['Resim noORN-TR-1']);
    expect(await kunye()).toContainEqual(['Yerlilik', '%0']);
    expect((await kunye()).map((s) => s[0])).not.toContain('Teknik resim no');
    expect(screen.getByRole('button', { name: 'Net ağırlık yaz' })).toBeTruthy();
    cleanup();
    ac(tur, { ad: 'ORN' });
    fireEvent.click(await screen.findByRole('button', { name: 'Teknik resim no yaz' }));
    expect(await screen.findByRole('textbox', { name: /resim no/i })).toBeTruthy();
  });

  test('hammaddede yoktur', async () => {
    ac('hammadde', {});
    await bolum('Tanım');
    expect(screen.queryByLabelText('Teknik resim')).toBeNull();
  });

  test('taslakta onay için gerekenler önce ve ayrı, künye onları yinelemez; Tamamla onların bölümünü açar. Aktif kartta yalnız künyede satırı olmayan söylenir', async () => {
    const g = { ad: 'ORN', resim: '' };
    ac('mamul', g, { onay: { durum: 'taslak' } }, { musteri: true, resim: true });
    expect(await screen.findByText('Onay için gerekli: teknik resim no, müşteri parça no. Eksik bilgi: net ağırlık.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Net ağırlık yaz' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tamamla' }));
    expect(await screen.findByRole('textbox', { name: /^Müşteri parça no/ })).toBeTruthy();
    cleanup();
    ac('mamul', g, {}, { musteri: true });
    expect(await screen.findByText('Eksik bilgi: müşteri parça no.')).toBeTruthy();
    cleanup();
    ac('mamul', g, { onay: { durum: 'taslak' } }, { musteri: true }, { onayAkisi: false });
    expect(await screen.findByText(/^Aktifleştirmek için gerekli: müşteri parça no\./)).toBeTruthy();
  });
});

describe('5369 eksik bilgi ve menü', () => {
  test('eksik alanı yazan kişi yerinden açar, okuyan "Yazılmamış" görür; pasif kartta satır çıkmaz', async () => {
    sunucuKur(YONETICI, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde']) });
    yeniEkranAc(KART);
    fireEvent.click(await screen.findByRole('button', { name: 'Tedarikçi yaz' }));
    expect(await screen.findByRole('heading', { name: 'Ticari ve sertifika' })).toBeTruthy();
    cleanup();
    sunucuKur(OKUYAN, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde']) });
    yeniEkranAc(KART);
    expect(await screen.findByText('Yazılmamış')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tedarikçi yaz' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde', { onay: { durum: 'pasif' } }]) });
    yeniEkranAc(KART);
    expect(await screen.findByRole('region', { name: 'Onay durumu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tedarikçi yaz' })).toBeNull();
    expect(screen.queryByText(/^(Eksik bilgi|Yazılmamış)/)).toBeNull();
  });

  test('Pasife al yalnız onaylayana çıkar', async () => {
    sunucuKur(YAZAN, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde']) });
    yeniEkranAc(KART);
    await bolum('Tanım');
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler$/ }));
    expect(await screen.findByRole('menuitem', { name: 'Kopyala' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Pasife al' })).toBeNull();
  });

  test('aktif kartta onay paneli yok; Pasife al menüden nedeni sorar ve yazar', async () => {
    const istekler = sunucuKur(YONETICI, { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde']) });
    yeniEkranAc(KART);
    await bolum('Tanım');
    expect(screen.queryByRole('region', { name: 'Onay durumu' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /diğer işlemler$/ }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pasife al' }));
    const p = within(await screen.findByRole('dialog', { name: 'HM-ORN-1 pasife alınsın mı?' }));
    fireEvent.change(p.getByRole('textbox', { name: /Pasife alma nedeni/ }), { target: { value: 'ORN kullanılmıyor' } });
    fireEvent.click(p.getByRole('button', { name: 'Pasife al' }));
    await waitFor(() => { expect(JSON.stringify(istekler.filter((i) => i.yontem !== 'GET').map((i) => i.govde))).toContain('ORN kullanılmıyor'); });
  });
});

describe('5369 önceki ve sonraki kart', () => {
  const UC = { 'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde'], ['k2', 2, 'SF-ORN-2', 'sarf'], ['k3', 3, 'HM-ORN-3', 'hammadde']) };

  test('katalogda görünen sırada gezer, sekme korunur, odak okta kalır, kataloğa dönünce arama durur', async () => {
    sunucuKur(OKUYAN, UC);
    yeniEkranAc('/malzemeler');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: 'HM-ORN' } });
    await waitFor(() => { expect(screen.queryByText('SF-ORN-2')).toBeNull(); });
    const sira = [...document.querySelectorAll('[data-satir]')].map((e) => e.getAttribute('data-satir'));
    expect([...sira].sort()).toEqual(['k1', 'k3']);
    fireEvent.click(screen.getByText(sira[0] === 'k1' ? 'HM-ORN-1' : 'HM-ORN-3'));
    expect(await screen.findByText('1 / 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Önceki kart' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Dosyalar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki kart' }));
    expect(await screen.findByText('2 / 2')).toBeTruthy();
    expect([screen.getByTestId('adres').textContent, screen.getByTestId('arama').textContent]).toEqual([`/malzemeler/kart/${String(sira[1])}`, '?sekme=dosyalar']);
    fireEvent.click(screen.getByRole('button', { name: 'Önceki kart' }));
    expect(await screen.findByText('1 / 2')).toBeTruthy();
    adreseGit('/malzemeler');
    expect(((await screen.findByRole('searchbox', { name: 'Katalogda ara' })) as HTMLInputElement).value).toBe('HM-ORN');
  });

  test('karttan dönünce liste bir kez basılan kartın satırına iner; sonraki aramada sayfa kendiliğinden kaymaz', async () => {
    const inenler: (string | null)[] = [];
    Element.prototype.scrollIntoView = function in_(this: Element) { inenler.push(this.getAttribute('data-satir')); };
    try {
      sunucuKur(OKUYAN, UC);
      yeniEkranAc('/malzemeler');
      fireEvent.click(await screen.findByText('HM-ORN-3'));
      await screen.findByRole('region', { name: 'Malzeme sayfası' });
      adreseGit('/malzemeler');
      const arama = await screen.findByRole('searchbox', { name: 'Katalogda ara' });
      await waitFor(() => { expect(inenler).toEqual(['k3']); });
      for (const metin of ['SF-ORN', '']) {
        fireEvent.change(arama, { target: { value: metin } });
        await waitFor(() => { expect(screen.queryByText('HM-ORN-3') === null).toBe(metin !== ''); });
      }
      expect(inenler).toEqual(['k3']);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  test('okla geçilen kartta önceki kartın sayısı görünmez, önceki kartın geç gelen cevabı da yazılmaz', async () => {
    let birinci: (r: Response) => void = () => undefined;
    let ikinci: (r: Response) => void = () => undefined;
    const stok = (serbest: string) => json(200, { ...STOK, satir: { ...STOK.satir, serbest, toplam: serbest }, rezerveler: [] });
    sunucuKur(kisi('sayfa.stok'), {
      'GET /malzeme-katalogu-kartlari': kartlar(['k1', 1, 'HM-ORN-1', 'hammadde'], ['k2', 2, 'HM-ORN-2', 'hammadde']),
      // Sahte sunucu cevabı bekler; türü yalnız hazır cevabı tanıdığı için söz (Promise) dönüştürülür.
      'GET /stok/malzemeler/1': () => new Promise<Response>((r) => { birinci = r; }) as unknown as Response,
      'GET /stok/malzemeler/2': () => new Promise<Response>((r) => { ikinci = r; }) as unknown as Response,
    });
    yeniEkranAc('/malzemeler');
    fireEvent.click(await screen.findByText('HM-ORN-1'));
    await screen.findByRole('group', { name: 'Kısa durum' });
    fireEvent.click(screen.getByRole('button', { name: screen.queryByText('1 / 2') ? 'Sonraki kart' : 'Önceki kart' }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/k2'); });
    birinci(stok('111'));
    await new Promise((r) => { setTimeout(r, 60); });
    expect(document.body.textContent).not.toContain('111 kg');
    ikinci(stok('222'));
    await waitFor(() => { expect(sayilar()[0]?.[1]).toBe('222 kg'); });
  });
});
