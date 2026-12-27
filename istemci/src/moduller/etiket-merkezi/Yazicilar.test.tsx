import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ISTEK_KIMLIGI_BASLIGI, istekKimligiMi } from '#paylasilan/istek-kimligi.ts';
import type { CiktiCevabi, OnizlemeOgesi, SablonListesiOgesi, SablonlarCevabi, YazicilarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { olcuYazicilari, olcuYazicisiKaydet } from './cihaz-yazicisi.ts';
import { YaziciSayfasi } from './Yazicilar.tsx';

// Bu cihazın yazıcıları (4871), yazıcı tanımları, USB (2954), Windows yazdırma (2904) ve varsayılan ölçü (3306 a). Veriler uydurmadır.
const YAZICILAR: YazicilarCevabi = {
  yazicilar: [
    { id: 1, ad: 'Zebra depo', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: '10.0.5.20', sade: false, aktif: true, surum: 1 },
    { id: 2, ad: 'Argox masa', dil: 'pplb', dpi: 203, baglanti: 'dosya', adres: null, sade: true, aktif: true, surum: 3 },
  ],
  dogrudanBaski: { acik: true, neden: null }, usbBaski: false,
};
const sablon = (anahtar: string, ad: string, genislik: number, yukseklik: number, ek: Partial<SablonListesiOgesi> = {}): SablonListesiOgesi =>
  ({ anahtar, ad, tur: 'lot', genislik, yukseklik, ogeler: [], tasarim: { genislik, yukseklik }, degisiklik: null, yerlesim: 'serit', taban: anahtar, varsayilan: false, ...ek });
const SABLONLAR = [sablon('malzeme-etiketi-100x50', 'Malzeme 100x50', 100, 50), sablon('lot-100x50', 'Kalkan yerleşim', 100, 50)];
const OGELER: OnizlemeOgesi[] = [
  { tur: 'metin', x: 1, y: 1, genislik: 40, yaziMm: 4, kalin: true, satirlar: ['LT-000123'] },
  { tur: 'kod', x: 50, y: 1, boyut: 20, veri: 'LOT:LT-000123', simge: 'dm', kareler: [[true, false], [false, true]] },
  { tur: 'metin', x: 2, y: 31, genislik: 56, yaziMm: 5, kalin: true, satirlar: ['ÖRNEK BAŞLIK'], ters: true },
  { tur: 'simge', x: 80, y: 1, boyut: 12, ad: 'lot', karo: 'cizgili' },
];
const json = (v: unknown, durum = 200) => new Response(JSON.stringify(v), { status: durum });
const TEMEL = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'];
const BAS = [...TEMEL, 'etiket-merkezi.bas'];
const PPLB = '\nN\nP1\nI8,E,001\nA0,0,0,1,1,1,N,"\u00de"\nP1\n';

function kur({ islemler = BAS, yazicilar = YAZICILAR, sablonlar = SABLONLAR }: { islemler?: string[]; yazicilar?: YazicilarCevabi; sablonlar?: SablonListesiOgesi[] } = {}) {
  const postlar: { yol: string; govde: Record<string, unknown>; kimlik: string | null }[] = [];
  const okunan: string[] = [];
  vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => {
    const url = new URL(String(a), 'http://x');
    const yol = url.pathname.replace(/^\/api/, '');
    if (i?.method === 'POST') {
      const govde = JSON.parse(String(i.body)) as Record<string, unknown>;
      postlar.push({ yol, govde, kimlik: new Headers(i.headers).get(ISTEK_KIMLIGI_BASLIGI) });
      if (yol.endsWith('/olcu')) { const o = (govde.olcu ?? { genislik: 100, yukseklik: 50 }) as { genislik: number; yukseklik: number }; return json({ ...SABLONLAR[0], ...o, ad: `Malzeme ${String(o.genislik)}x${String(o.yukseklik)}` }); }
      if (yol.endsWith('/bas')) return json({ baskiId: 9, sonuc: 'gonderildi', ileti: null });
      if (yol.endsWith('/indir')) return json({ baskiId: 10, dosyaAdi: 'deneme.prn', komut: PPLB });
      if (yol.endsWith('/yazdir')) return json({ baskiId: 11, sablon: { anahtar: 'deneme-100x100', ad: 'Deneme', genislik: 100, yukseklik: 98 }, adet: 1, sayfalar: [OGELER, OGELER], kayitlar: null, eksikler: [] });
      if (yol.endsWith('/cikmadi')) return json({ baskiId: 10, dusum: 'usb-hatasi', kayitSayisi: 0 });
      return json({ ...YAZICILAR.yazicilar[0], id: 3, ad: 'Yeni' });
    }
    okunan.push(yol);
    if (yol === '/oturum') return json({ kullanici: { id: 1, ad: 'Örnek', islemler } });
    if (yol === '/etiket-merkezi/yazicilar') return json(yazicilar);
    if (yol === '/etiket-merkezi/sablonlar') return json({ sablonlar, alanlar: {}, secenekler: { diller: [{ deger: 'zpl', ad: 'Zebra (ZPL)' }, { deger: 'pplb', ad: 'Argox (PPLB)' }], cozunurlukler: [203, 300], enCokAdet: 500, turAdlari: {} } } satisfies SablonlarCevabi);
    if (yol.endsWith('/cikti')) {
      const en = Number(url.searchParams.get('en') ?? 100), boy = Number(url.searchParams.get('boy') ?? 50);
      if (en < 54) return json({ kod: 'DOGRULAMA', mesaj: 'Bu etiket için en küçük ölçü 54x27 mm.', alan: 'en' }, 400);
      const c: CiktiCevabi = { sablon: { anahtar: 'x', ad: 'Malzeme', genislik: en, yukseklik: boy }, dil: 'zpl', dpi: 203, adet: 1, dosyaAdi: 'x', komut: '', onizleme: OGELER, ozelOlcu: { tasarim: { genislik: 100, yukseklik: 50 }, olcek: 1, uyarilar: [], enKucuk: { genislik: 54, yukseklik: 27 } } };
      return json(c);
    }
    return json({ kod: 'BULUNAMADI', mesaj: yol }, 404);
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><YaziciSayfasi /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { postlar, okunan };
}
const dugme = (ad: string | RegExp) => screen.findByRole('button', { name: ad });
const tikla = async (ad: string | RegExp) => fireEvent.click(await dugme(ad));
const pencere = () => screen.findByRole('dialog');
const yaziciSec = async (deger: string) => fireEvent.change(await within(await pencere()).findByLabelText('Yazıcı'), { target: { value: deger } });
const kaydetDugmesi = async () => within(await pencere()).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); Reflect.deleteProperty(navigator, 'usb'); });

describe('bu cihaz', () => {
  it('ölçüye yazıcı seçilir, "Deneme bas" o ölçünün deneme etiketini o yazıcıya gönderir', async () => {
    const { postlar } = kur();
    expect(await screen.findAllByText('Yazıcı seçilmedi')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /deneme bas/ })).toBeNull();
    await tikla('100x50 yazıcısını seç');
    await yaziciSec('ag:1');
    fireEvent.click(await kaydetDugmesi());
    await tikla('100x50 deneme bas');
    expect(await screen.findByText(/100x50 deneme etiketi Zebra depo yazıcısına gönderildi/)).toBeTruthy();
    expect(postlar).toMatchObject([{ yol: '/etiket-merkezi/sablonlar/deneme-100x50/bas', govde: { yaziciId: 1, adet: 1 } }]);
    expect(postlar[0]?.govde).not.toHaveProperty('kayit');
  });

  it('takılı rulo ölçüsü yazılır ve denemeyle gider; geçersiz ölçü kaydedilmez', async () => {
    olcuYazicisiKaydet('100x100', { yaziciId: 1, yaziciAd: 'Zebra depo', baglanti: 'ag' });
    const { postlar } = kur();
    await tikla('100x100 yazıcısını değiştir');
    await within(await pencere()).findByLabelText('Yazıcı');
    fireEvent.click(screen.getByLabelText('Rulonun ölçüsü farklı'));
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '98' } });
    expect((await kaydetDugmesi()).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '100' } });
    fireEvent.click(await kaydetDugmesi());
    await tikla('100x100 deneme bas');
    await waitFor(() => expect(postlar[0]?.govde).toMatchObject({ olcu: { genislik: 100, yukseklik: 98 } }));
  });

  it('doğrudan baskı kapalıysa ağ yazıcısı sunulmaz ve nedeni yazar', async () => {
    kur({ yazicilar: { ...YAZICILAR, dogrudanBaski: { acik: false, neden: 'Sistem Ayarları kapalı.' } } });
    await tikla('100x100 yazıcısını seç');
    const p = await pencere();
    expect(await within(p).findByText('Sistem Ayarları kapalı.')).toBeTruthy();
    expect(within(p).queryByRole('option', { name: /Zebra/ })).toBeNull();
  });

  it('eski seçimden geçişte bırakılan yazıcı söylenir, "Tamam" deyince bir daha çıkmaz', async () => {
    const e = (id: number, ad: string, s: string) => ({ yaziciId: id, yaziciAd: ad, sablonAnahtar: s, sablonAd: s });
    localStorage.setItem('coremes.etiket-merkezi.cihaz-yazicisi', JSON.stringify({ teslim: e(1, 'Zebra depo', 'teslim-100x100'), lot: e(7, 'ORN Eski', 'lot-100x100') }));
    kur();
    expect(await screen.findByText(/Eskiden seçili ORN Eski bırakıldı/)).toBeTruthy();
    await tikla('Tamam');
    cleanup();
    kur();
    await dugme('100x100 deneme bas');
    expect(screen.queryByText(/bırakıldı/)).toBeNull();
  });

  it('basma yetkisi olmayan bu cihazın yazıcısını seçemez', async () => {
    kur({ islemler: TEMEL });
    await screen.findByText('Zebra depo');
    expect(screen.queryByRole('list', { name: 'Etiket ölçüleri' })).toBeNull();
  });
});

describe('Windows yazdırma (2904)', () => {
  it('her etiket mm ölçülü vektör sayfadır; yazdırma bitince sayfa, sınıf ve stil kalkar', async () => {
    olcuYazicisiKaydet('100x100', { yaziciId: null, yaziciAd: 'Bu bilgisayar (Windows)', baglanti: 'tarayici' });
    const baskida: { sinif: boolean; stil: string | null | undefined; svg: Element[] }[] = [];
    vi.stubGlobal('print', () => { baskida.push({ sinif: document.body.classList.contains('tc-etk-baskida'), stil: document.getElementById('tc-etk-sayfa')?.textContent, svg: [...document.querySelectorAll('body > .tc-etk-baski > .tc-etk-baski-sayfa > svg')] }); });
    const { postlar } = kur();
    await tikla('100x100 deneme bas');
    await waitFor(() => expect(baskida).toHaveLength(1));
    expect(postlar[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/deneme-100x100/yazdir', govde: { adet: 1 } });
    expect(istekKimligiMi(postlar[0]?.kimlik)).toBe(true);
    expect(baskida[0]).toMatchObject({ sinif: true, stil: '@page { size: 100mm 98mm; margin: 0; }' });
    expect(baskida[0]?.svg.map((s) => [s.getAttribute('width'), s.getAttribute('height'), s.getAttribute('viewBox')])).toEqual([['100mm', '98mm', '0 0 100 98'], ['100mm', '98mm', '0 0 100 98']]);
    expect(baskida[0]?.svg[0]?.querySelector('path[aria-label="Kod: LOT:LT-000123"]')?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+h/);
    fireEvent(window, new Event('afterprint'));
    await waitFor(() => expect(document.querySelector('.tc-etk-baski')).toBeNull());
    expect(document.body.classList.contains('tc-etk-baskida')).toBe(false);
    expect(document.getElementById('tc-etk-sayfa')).toBeNull();
  });

  it('A4 kâğıt seçilir; etiketler gerçek ölçüsünde aynı sayfaya dizilir, rulo ölçüsü sorulmaz', async () => {
    const baskida: { stil: string | null | undefined; sayfalar: number[]; en: (string | null)[] }[] = [];
    vi.stubGlobal('print', () => { baskida.push({ stil: document.getElementById('tc-etk-sayfa')?.textContent, sayfalar: [...document.querySelectorAll('body > .tc-etk-baski > .tc-etk-a4')].map((s) => s.querySelectorAll('svg').length), en: [...document.querySelectorAll('.tc-etk-a4 svg')].map((s) => s.getAttribute('width')) }); });
    kur();
    await tikla('100x100 yazıcısını seç');
    const p = await pencere();
    const windows = await within(p).findByRole('option', { name: /Windows/ }) as HTMLOptionElement;
    fireEvent.change(within(p).getByLabelText('Yazıcı'), { target: { value: windows.value } });
    fireEvent.change(await within(p).findByLabelText('Kâğıt'), { target: { value: 'a4' } });
    expect(within(p).queryByLabelText('Rulonun ölçüsü farklı')).toBeNull();
    expect(within(p).getByText(/ölçek %100 olsun/)).toBeTruthy();
    fireEvent.click(await kaydetDugmesi());
    expect(await screen.findByText(/Windows yazdırma · A4 kâğıt/)).toBeTruthy();
    await tikla('100x100 deneme bas');
    await waitFor(() => expect(baskida).toHaveLength(1));
    expect(baskida[0]?.stil).toBe('@page { size: 210mm 297mm; margin: 0; } .tc-etk-a4 { grid-template-columns: repeat(2, 100mm); grid-auto-rows: 98mm; }');
    expect(baskida[0]?.sayfalar).toEqual([2]);
    expect(baskida[0]?.en).toEqual(['100mm', '100mm']);
  });

  it('refakat kartının ölçüsünde kâğıt sorulmaz', async () => {
    kur();
    await tikla('100x150 yazıcısını seç');
    const p = await pencere();
    const windows = await within(p).findByRole('option', { name: /Windows/ }) as HTMLOptionElement;
    fireEvent.change(within(p).getByLabelText('Yazıcı'), { target: { value: windows.value } });
    expect(await within(p).findByText(/Windows yazdırma penceresi açılır/)).toBeTruthy();
    expect(within(p).queryByLabelText('Kâğıt')).toBeNull();
  });
});

describe('USB yazıcı (2954)', () => {
  it('5047: yazıcı listesinde açan ve son düzenleyen görünür', async () => {
    const iz = { acan: { ad: 'Örnek Açan', zaman: '2026-10-01T08:00:00Z' }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: '2026-10-02T08:00:00Z' } };
    kur({ yazicilar: { ...YAZICILAR, yazicilar: YAZICILAR.yazicilar.map((y) => ({ ...y, iz })) } });
    const tablo = await screen.findByRole('table', { name: 'Yazıcılar' });
    expect(within(tablo).getAllByText(/Örnek Açan/).length).toBeGreaterThan(0);
    expect(within(tablo).getAllByText(/Örnek Düzenleyen/).length).toBeGreaterThan(0);
  });

  const ACIK = { ...YAZICILAR, usbBaski: true };
  const aygit = (ad = 'Deneme yazıcısı', ek: object = {}) => {
    const giden: number[][] = [];
    return {
      giden, productName: ad, opened: false, forget: vi.fn(async () => undefined),
      configuration: { interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 7, endpoints: [{ endpointNumber: 1, direction: 'out' as const, type: 'bulk' as const }] } }] },
      open: async () => undefined, close: async () => undefined, selectConfiguration: async () => undefined, claimInterface: async () => undefined, releaseInterface: async () => undefined,
      transferOut: async (_uc: number, veri: Uint8Array) => { giden.push([...veri]); return { status: 'ok' }; }, ...ek,
    };
  };
  const usbKur = (eslesmis: unknown[], secilecek: unknown = aygit()) => {
    vi.stubGlobal('isSecureContext', true);
    const usb = { getDevices: vi.fn(async () => eslesmis), requestDevice: vi.fn(async () => { eslesmis.splice(0, 1, secilecek); return secilecek; }) };
    Object.defineProperty(navigator, 'usb', { value: usb, configurable: true });
    return usb;
  };

  it('eşleşmeden kaydedilmez; eşleşince komut indirme ucundan alınır, yazıcının baytlarıyla aktarılır', async () => {
    const a = aygit();
    const usb = usbKur([], a);
    const { postlar } = kur({ yazicilar: ACIK });
    await tikla('100x100 yazıcısını seç');
    await yaziciSec('usb:2');
    expect((await kaydetDugmesi()).disabled).toBe(true);
    await tikla('USB yazıcıyı bu bilgisayara bağla');
    await screen.findByText('USB: Deneme yazıcısı bu bilgisayarda bağlı.');
    expect(usb.requestDevice).toHaveBeenCalledWith({ filters: [{ classCode: 7 }] });
    fireEvent.click(await kaydetDugmesi());
    expect(olcuYazicilari()['100x100']).toEqual({ yaziciId: 2, yaziciAd: 'Argox masa', baglanti: 'usb' });
    await tikla('100x100 deneme bas');
    await screen.findByText(/deneme etiketi Argox masa yazıcısına gönderildi/);
    expect(postlar.map((p) => p.yol)).toEqual(['/etiket-merkezi/sablonlar/deneme-100x100/indir']);
    // 3074 a: Türkçe harf tek bayt gider (Ş = 0xDE).
    expect(a.giden.flat()).toEqual(Array.from(PPLB, (h) => h.charCodeAt(0)));
  });

  it('başka yazıcı seçilince eskisinin izni kalkar; eşleşme kaldırılınca bağlama düğmesine dönülür', async () => {
    const eski = aygit('Eski'), yeni = aygit('Yeni');
    usbKur([eski], yeni);
    kur({ yazicilar: ACIK });
    await tikla('100x100 yazıcısını seç');
    await yaziciSec('usb:2');
    await screen.findByText('USB: Eski bu bilgisayarda bağlı.');
    await tikla('Başka USB yazıcı seç');
    await screen.findByText('USB: Yeni bu bilgisayarda bağlı.');
    expect(eski.forget).toHaveBeenCalledTimes(1);
    await tikla('Eşleşmeyi kaldır');
    expect(await dugme('USB yazıcıyı bu bilgisayara bağla')).toBeTruthy();
    expect((await kaydetDugmesi()).disabled).toBe(true);
  });

  it('ayar kapalıysa ya da tarayıcıda USB yoksa dosya yazıcısı komut dosyası yolunda kalır', async () => {
    usbKur([aygit()]);
    kur();
    await tikla('100x100 yazıcısını seç');
    expect(await screen.findByRole('option', { name: 'Argox masa · komut dosyası' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /USB/ })).toBeNull();
    cleanup();
    Reflect.deleteProperty(navigator, 'usb');
    kur({ yazicilar: ACIK });
    await tikla('100x100 yazıcısını seç');
    expect(await screen.findByRole('option', { name: 'Argox masa · komut dosyası' })).toBeTruthy();
  });

  it('aktarılamazsa Türkçe neden yazar ve baskı "Çıkmadı" olur; aygıt yoksa deftere hiç yazılmaz', async () => {
    olcuYazicisiKaydet('100x100', { yaziciId: 2, yaziciAd: 'Argox masa', baglanti: 'usb' });
    usbKur([aygit('x', { open: async () => { throw new DOMException('Access denied.', 'SecurityError'); } })]);
    const { postlar } = kur({ yazicilar: ACIK });
    await tikla('100x100 deneme bas');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Deneme etiketi basılmadı\. Yazıcıya erişilemedi/);
    expect(screen.queryByText(/Access denied/)).toBeNull();
    expect(postlar.at(-1)).toMatchObject({ yol: '/etiket-merkezi/baskilar/10/cikmadi', govde: { neden: 'usb-hatasi' } });
    cleanup();
    usbKur([]);
    const ikinci = kur({ yazicilar: ACIK });
    await tikla('100x100 deneme bas');
    expect(await screen.findByText(/eşleşmiş USB yazıcı yok/)).toBeTruthy();
    expect(ikinci.postlar).toEqual([]);
  });
});

describe('yazıcı tanımları', () => {
  it('okuyan düzenleyemez; yazabilen ağ yazıcısını adresiyle ekler, dosya yazıcısını adressiz ve sürümle günceller', async () => {
    kur({ islemler: TEMEL });
    expect(await screen.findByText('10.0.5.20')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yazıcı ekle|düzenle/ })).toBeNull();
    cleanup();
    const { postlar } = kur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.yazici-yaz'] });
    await tikla('Yazıcı ekle');
    fireEvent.change(screen.getByLabelText(/^Ad/), { target: { value: 'Zebra sevkiyat' } });
    fireEvent.change(screen.getByLabelText(/IP adresi/), { target: { value: '10.0.5.21' } });
    await tikla('Kaydet');
    await waitFor(() => expect(postlar).toHaveLength(1));
    expect(postlar[0]).toMatchObject({ yol: '/etiket-merkezi/yazicilar/ac', govde: { ad: 'Zebra sevkiyat', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: '10.0.5.21', sade: false } });
    await tikla('Argox masa düzenle');
    expect(screen.queryByLabelText(/IP adresi/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Kullanımda'));
    await tikla('Kaydet');
    await waitFor(() => expect(postlar).toHaveLength(2));
    expect(postlar[1]).toMatchObject({ yol: '/etiket-merkezi/yazicilar/2/guncelle', govde: { baglanti: 'dosya', adres: null, sade: true, aktif: false, surum: 3 } });
  });
});

describe('varsayılan ölçü (3306 a)', () => {
  const YAZAR = [...TEMEL, 'etiket-merkezi.sablon-yaz'];
  const etiketSec = async () => { await screen.findByRole('option', { name: 'Malzeme 100x50' }); fireEvent.change(screen.getByLabelText('Etiket'), { target: { value: 'malzeme-etiketi-100x50' } }); };

  it('yalnız kullanılan tasarımlar sunulur; ölçü denenip kaydedilir, liste yeniden okunur; okunmayan ölçü kaydedilmez', async () => {
    const { postlar, okunan } = kur({ islemler: YAZAR });
    await etiketSec();
    expect(screen.queryByRole('option', { name: 'Kalkan yerleşim' })).toBeNull();
    // Önizleme yazıcıya gidenle aynı çizimdir: ters yazı, kod ve kırpılmış karo.
    expect((await screen.findByText('ÖRNEK BAŞLIK')).getAttribute('class')).toContain('tc-etk-ters');
    expect(screen.getByLabelText('Kod: LOT:LT-000123')).toBeTruthy();
    expect(document.querySelector('.tc-etk-onizleme g[transform="translate(80 1) scale(0.25)"] clipPath')).toBeTruthy();
    const kaydet = () => screen.getByRole('button', { name: 'Ölçüyü kaydet' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '60' } });
    await waitFor(() => expect(kaydet().disabled).toBe(false));
    const once = okunan.filter((y) => y === '/etiket-merkezi/sablonlar').length;
    fireEvent.click(kaydet());
    await waitFor(() => expect(okunan.filter((y) => y === '/etiket-merkezi/sablonlar').length).toBeGreaterThan(once));
    expect(postlar).toMatchObject([{ yol: '/etiket-merkezi/sablonlar/malzeme-etiketi-100x50/olcu', govde: { olcu: { genislik: 100, yukseklik: 60 } } }]);
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '20' } });
    expect(await screen.findByText(/en küçük ölçü 54x27 mm/)).toBeTruthy();
    expect(kaydet().disabled).toBe(true);
  });

  it('değişmiş ölçü tasarım ölçüsüne döndürülür; işlemi olmayan bölümü görmez', async () => {
    const degismis = [sablon('malzeme-etiketi-100x50', 'Malzeme 100x50', 100, 60, { tasarim: { genislik: 100, yukseklik: 50 }, degisiklik: { kisi: 'Örnek', zaman: '2026-11-16T05:40:00Z' } })];
    const { postlar } = kur({ islemler: YAZAR, sablonlar: degismis });
    await etiketSec();
    await tikla('Tasarım ölçüsüne dön (100x50 mm)');
    await waitFor(() => expect(postlar[0]?.govde).toEqual({ olcu: null }));
    cleanup();
    kur({ islemler: TEMEL });
    await screen.findByText('Zebra depo');
    expect(screen.queryByText('Etiketin varsayılan ölçüsünü değiştir')).toBeNull();
  });
});
