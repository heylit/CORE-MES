import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { ISTEK_KIMLIGI_BASLIGI, istekKimligiMi } from '#paylasilan/istek-kimligi.ts';
import type { BaskilarCevabi, BekleyenlerCevabi, CiktiCevabi, EtiketlerCevabi, KayitCiktiCevabi, SablonlarCevabi, YazdirCevabi, YazicilarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { Baskilar } from './Baskilar.tsx';
import { cihazYazicilari, cihazYazicisiKaydet } from './cihaz-yazicisi.ts';
import { OtomatikBaskilar } from './Otomatik.tsx';
import { OTOMATIK_ISLER } from './otomatik-isler.ts';
import { Pano } from './Pano.tsx';
import { Etiketler, TurListesi, yerGrubu } from './Etiketler.tsx';
import { KAYIT_BASLIKLARI } from './kayit-secimi.ts';
import { EskiBasAdresi, HazirSablonlar, SablonKatalogu, YaziciDenemesi } from './EtiketMerkezi.tsx';
import { Yazicilar } from './Yazicilar.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const SABLONLAR: SablonlarCevabi = {
  sablonlar: [
    { anahtar: 'lot-100x50', ad: 'Lot 100x50', tur: 'lot', genislik: 100, yukseklik: 50, ogeler: [], tasarim: { genislik: 100, yukseklik: 50 }, degisiklik: null, yerlesim: 'serit', taban: 'lot-100x50', varsayilan: false },
    { anahtar: 'konum-50x25', ad: 'Konum 50x25', tur: 'konum', genislik: 50, yukseklik: 25, ogeler: [], tasarim: { genislik: 50, yukseklik: 25 }, degisiklik: null, yerlesim: 'serit', taban: 'konum-50x25', varsayilan: false },
    { anahtar: 'deneme-50x25', ad: 'Yazıcı denemesi 50x25', tur: 'deneme', genislik: 50, yukseklik: 25, ogeler: [], tasarim: { genislik: 50, yukseklik: 25 }, degisiklik: null, yerlesim: 'serit', taban: 'deneme-50x25', varsayilan: false },
    { anahtar: 'refakat-100x150', ad: 'Refakat kartı 100x150', tur: 'refakat', genislik: 100, yukseklik: 150, ogeler: [], tasarim: { genislik: 100, yukseklik: 150 }, degisiklik: null, yerlesim: 'serit', taban: 'refakat-100x150', varsayilan: false },
    { anahtar: 'sevk-koli-100x75', ad: 'Sevk kolisi 100x75', tur: 'sevk-koli', genislik: 100, yukseklik: 75, ogeler: [], tasarim: { genislik: 100, yukseklik: 75 }, degisiklik: null, yerlesim: 'serit', taban: 'sevk-koli-100x75', varsayilan: false },
  ],
  alanlar: {},
  secenekler: {
    diller: [{ deger: 'zpl', ad: 'Zebra (ZPL)' }, { deger: 'pplb', ad: 'Argox (PPLB)' }],
    cozunurlukler: [203, 300],
    enCokAdet: 500,
    turAdlari: { lot: 'Lot', konum: 'Konum ve harita kutusu', deneme: 'Yazıcı denemesi' },
  },
};

// Yerleşim testleri: kodda sığmayan alan (Z2).
let kodEksikOrnegi: string | null = null;
const cikti = (anahtar: string, sorgu: URLSearchParams): CiktiCevabi => {
  const dil = sorgu.get('dil') === 'pplb' ? 'pplb' : 'zpl';
  const s = SABLONLAR.sablonlar.find((x) => x.anahtar === anahtar) ?? SABLONLAR.sablonlar[0]!;
  const en = sorgu.get('en') === null ? null : Number(sorgu.get('en'));
  const boy = Number(sorgu.get('boy'));
  return {
    sablon: { anahtar: s.anahtar, ad: s.ad, genislik: en ?? s.genislik, yukseklik: en === null ? s.yukseklik : boy },
    dil, dpi: Number(sorgu.get('dpi')), adet: Number(sorgu.get('adet')),
    dosyaAdi: `${s.anahtar}-${sorgu.get('dpi')}.${dil === 'zpl' ? 'zpl' : 'prn'}`,
    komut: dil === 'zpl' ? '^XA\n^XZ\n' : '\nN\nP1\n',
    ozelOlcu: en === null ? null : {
      tasarim: { genislik: s.genislik, yukseklik: s.yukseklik }, olcek: Math.min(en / s.genislik, boy / s.yukseklik),
      uyarilar: en < 50 ? ['En küçük yazı 1,2 mm: yakından okunur.'] : [], enKucuk: { genislik: 54, yukseklik: 27 },
    },
    kodEksik: kodEksikOrnegi,
    onizleme: [
      { tur: 'metin', x: 1, y: 1, genislik: 40, yaziMm: 4, kalin: true, satirlar: ['LT-000123'] },
      { tur: 'kod', x: 50, y: 1, boyut: 20, veri: 'LOT:LT-000123', simge: 'dm', kareler: [[true, false], [false, true]] },
      { tur: 'kutu', x: 0, y: 30, genislik: 60, yukseklik: 8, kalinlik: 8 },
      { tur: 'metin', x: 2, y: 31, genislik: 56, yaziMm: 5, kalin: true, satirlar: ['ÖRNEK BAŞLIK'], ters: true },
      { tur: 'simge', x: 80, y: 1, boyut: 12, ad: 'lot', karo: 'cizgili' },
    ],
  };
};

const YAZICILAR: YazicilarCevabi = {
  yazicilar: [
    { id: 1, ad: 'Zebra depo', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: '10.0.5.20', sade: false, aktif: true, surum: 1 },
    { id: 2, ad: 'Argox masa', dil: 'pplb', dpi: 203, baglanti: 'dosya', adres: null, sade: true, aktif: true, surum: 3 },
  ],
  dogrudanBaski: { acik: true, neden: null },
  usbBaski: false,
};

const BASKILAR: BaskilarCevabi = {
  baskilar: [
    { id: 7, zaman: '2026-10-18T17:30:00.000Z', yazici: 'Zebra depo', sablonAnahtar: 'deneme-50x25', adet: 2, kisi: 'Örnek Kişi', sonuc: 'gonderildi', hata: null, kayitSayisi: 3, dusum: null, kayitTuru: 'konum', kayitIdler: [11, 12, 13], isaretlenebilir: true },
    { id: 8, zaman: '2026-10-18T17:40:00.000Z', yazici: 'Argox masa', sablonAnahtar: 'deneme-50x25', adet: 1, kisi: 'Örnek Kişi', sonuc: 'indirildi', hata: null, kayitSayisi: 0, dusum: null, kayitTuru: null, kayitIdler: [], isaretlenebilir: false },
    { id: 5, zaman: '2026-10-18T17:10:00.000Z', yazici: null, sablonAnahtar: 'konum-50x25', adet: 1, kisi: 'Örnek Kişi', sonuc: 'yazdirildi', hata: null, kayitSayisi: 1, dusum: null, kayitTuru: 'konum', kayitIdler: [11], isaretlenebilir: true },
    { id: 6, zaman: '2026-10-18T17:20:00.000Z', yazici: 'Zebra depo', sablonAnahtar: 'deneme-50x25', adet: 1, kisi: null, sonuc: 'hata', hata: 'Yazıcıya ulaşılamadı.', kayitSayisi: 0, dusum: null, kayitTuru: null, kayitIdler: [], isaretlenebilir: false },
  ],
};

const ETIKETLER: EtiketlerCevabi = {
  etiketler: [
    {
      kod: 'lot', ad: 'Lot etiketi', sahipModul: 'stok', tetik: 'Mal kabulde lot açılınca', alanlar: 'QR (LOT), lot no', sablonTuru: 'lot',
      kayitTurleri: ['lot', 'mal-kabul'], durum: 'hazir', disaridakiYol: 'Stok Merkezi · Lot etiketi penceresi', sablonlar: [{ anahtar: 'lot-100x50', ad: 'Lot 100x50' }],
    },
    {
      kod: 'sevk-koli', ad: 'Sevk koli etiketi', sahipModul: 'sevkiyat', tetik: 'Ürün sevke hazırlanınca', alanlar: 'QR, müşteri, adet', sablonTuru: null,
      kayitTurleri: [], durum: 'ilk-tur', disaridakiYol: null, sablonlar: [],
    },
  ],
};

const BEKLEYENLER: BekleyenlerCevabi = {
  gun: 30,
  bekleyenler: [
    { tur: 'kalite-durum', id: 41, baslik: 'LT-000041 KAR', ayrinti: 'RED · Örnek mil', zaman: '2026-11-07T09:00:00.000Z', etiketSayisi: 1 },
    { tur: 'mal-kabul', id: 12, baslik: 'MK-000012', ayrinti: '2/2 lot etiketi basılmadı', zaman: '2026-11-07T08:00:00.000Z', etiketSayisi: 2 },
    { tur: 'kalite-durum', id: 40, baslik: 'LT-000040 KAR', ayrinti: 'ŞARTLI KABUL', zaman: '2026-11-06T08:00:00.000Z', etiketSayisi: 1 },
    { tur: 'refakat-partisi', id: 7, baslik: 'UE-000120-P1', ayrinti: 'Lot LT-000009', zaman: '2026-11-05T08:00:00.000Z', etiketSayisi: 1 },
    { tur: 'hatali-parca', id: 3, baslik: 'UE-000121 OP 20', ayrinti: 'RED · 1 adet · Çapak', zaman: '2026-11-04T08:00:00.000Z', etiketSayisi: 1 },
  ],
};

const KONUMLAR: Record<number, string> = { 11: 'R1-01-1-1', 12: 'R1-01-1-2' };

interface Gonderilen { yol: string; govde: unknown; kimlik: string | null }

// 3074 a: kod sayfası seçen PPLB deneme komutu; ana etiket UTF-8, I8 sonrası tek bayt iner.
const INDIRILEN_KOMUT = '\nN\nA0,0,0,1,1,1,N,"Ş"\nP1\nI8,E,001\nA0,0,0,1,1,1,N,"\u00de"\nP1\nI8,0,001\n';
const INDIRILEN_BAYTLAR = [...new TextEncoder().encode('\nN\nA0,0,0,1,1,1,N,"Ş"\nP1\n'), ...Array.from('I8,E,001\nA0,0,0,1,1,1,N,"\u00de"\nP1\nI8,0,001\n', (h) => h.charCodeAt(0))];

function sunucuKur(secenek: { islemler?: Islem[]; yazicilar?: YazicilarCevabi; bekleyenler?: BekleyenlerCevabi; etiketler?: EtiketlerCevabi; sablonlar?: SablonlarCevabi; baskilar?: BaskilarCevabi } = {}) {
  const istekler: string[] = [];
  const gonderilenler: Gonderilen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
    const url = new URL(adres, 'http://yerel');
    const yol = url.pathname.replace('/api', '');
    istekler.push(`${yol}?${url.searchParams.toString()}`);
    if (init?.method === 'POST') {
      const basliklar = (init.headers ?? {}) as Record<string, string>;
      gonderilenler.push({ yol, govde: JSON.parse(String(init.body)), kimlik: basliklar[ISTEK_KIMLIGI_BASLIGI] ?? null });
      if (yol.endsWith('/atla')) return json(200, { atlanan: 1 });
      const cikmadiEslesme = /^\/etiket-merkezi\/baskilar\/(\d+)\/cikmadi$/.exec(yol);
      if (cikmadiEslesme?.[1]) return json(200, { baskiId: Number(cikmadiEslesme[1]), dusum: (JSON.parse(String(init.body)) as { neden: string }).neden, kayitSayisi: 3 });
      const olcuEslesme = /^\/etiket-merkezi\/sablonlar\/([a-z0-9-]+)\/olcu$/.exec(yol);
      if (olcuEslesme?.[1]) {
        const s = (secenek.sablonlar ?? SABLONLAR).sablonlar.find((x) => x.anahtar === olcuEslesme[1])!;
        const o = (JSON.parse(String(init.body)) as { olcu: { genislik: number; yukseklik: number } | null }).olcu ?? s.tasarim;
        return json(200, { ...s, ...o, ad: `Lot ${String(o.genislik)}x${String(o.yukseklik)}`, degisiklik: { kisi: 'Örnek', zaman: '2026-11-16T05:40:00Z' } });
      }
      if (yol.endsWith('/bas')) return json(200, { baskiId: 9, sonuc: 'gonderildi', ileti: null });
      const yazdirEslesme = /^\/etiket-merkezi\/sablonlar\/([a-z0-9-]+)\/yazdir$/.exec(yol);
      if (yazdirEslesme?.[1]) {
        const g = JSON.parse(String(init.body)) as { adet: number; kayit?: { idler: number[] } };
        const o = (JSON.parse(String(init.body)) as { olcu?: { genislik: number; yukseklik: number } }).olcu;
        const c = cikti(yazdirEslesme[1], new URLSearchParams(o ? { en: String(o.genislik), boy: String(o.yukseklik) } : {}));
        const bulunan = g.kayit ? g.kayit.idler.filter((id) => KONUMLAR[id]) : [0];
        const cevap: YazdirCevabi = {
          baskiId: 11, sablon: c.sablon, adet: g.adet, sayfalar: bulunan.map(() => c.onizleme),
          kayitlar: g.kayit ? bulunan.map((id) => ({ id, baslik: KONUMLAR[id]! })) : null, eksikler: [],
        };
        return json(200, cevap);
      }
      if (yol.endsWith('/indir')) return json(200, { baskiId: 10, dosyaAdi: 'deneme-50x25-203.prn', komut: INDIRILEN_KOMUT });
      return json(200, { ...YAZICILAR.yazicilar[0], id: 3, ad: 'Yeni', surum: 1 });
    }
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Örnek', islemler: secenek.islemler ?? [] } });
    if (yol === '/etiket-merkezi/sablonlar') return json(200, secenek.sablonlar ?? SABLONLAR);
    if (yol === '/etiket-merkezi/yazicilar') return json(200, secenek.yazicilar ?? YAZICILAR);
    if (yol === '/etiket-merkezi/baskilar') return json(200, secenek.baskilar ?? BASKILAR);
    if (yol === '/etiket-merkezi/etiketler') return json(200, secenek.etiketler ?? ETIKETLER);
    if (yol === '/etiket-merkezi/bekleyenler') return json(200, secenek.bekleyenler ?? BEKLEYENLER);
    if (yol === '/etiket-merkezi/raflar') {
      return json(200, { raflar: [{ id: 21, kod: 'A1', ad: 'Palet rafı', salonKodu: 'DEPO' }, { id: 22, kod: 'A2', ad: 'A2', salonKodu: 'DEPO' }, { id: 23, kod: 'B1', ad: 'Konsol', salonKodu: 'URETIM' }] });
    }
    if (yol === '/stok/konumlar') {
      return json(200, { satirlar: [{ id: 11, kod: 'R1-01-1-1', ad: null, depoKod: 'ANA' }, { id: 12, kod: 'KABUL', ad: 'Mal kabul', depoKod: 'ANA' }], toplam: 2, sayfa: 1, sayfaBoyu: 500 });
    }
    const kayitEslesme = /^\/etiket-merkezi\/sablonlar\/([a-z0-9-]+)\/kayit-cikti$/.exec(yol);
    if (kayitEslesme?.[1]) {
      const idler = (url.searchParams.get('id') ?? '').split(',').map(Number);
      // Mal kabul kimliği değil, ondan açılan lotlar döner.
      const malKabul = url.searchParams.get('tur') === 'mal-kabul';
      // Sunucu sınırı basılacak lot sayısıyla (burada 5) denetler; ekran yalnız kabul sayısını bilir.
      if (malKabul && Number(url.searchParams.get('adet')) * 5 > 500) {
        return json(400, { kod: 'DOGRULAMA', mesaj: 'Bir baskıda en çok 500 etiket basılır (5 kayıt x 120 adet).', alan: 'adet' } satisfies HataGovdesi);
      }
      const govde: KayitCiktiCevabi = {
        ...cikti(kayitEslesme[1], url.searchParams),
        kayitlar: malKabul ? [{ id: 501, baslik: 'LT-000501' }, { id: 502, baslik: 'LT-000502' }] : idler.filter((id) => KONUMLAR[id]).map((id) => ({ id, baslik: KONUMLAR[id]! })),
        eksikler: malKabul ? [] : idler.filter((id) => !KONUMLAR[id]),
      };
      return json(200, govde);
    }
    if (Number(url.searchParams.get('en') ?? 100) < 30) {
      return json(400, { kod: 'DOGRULAMA', mesaj: 'Bu ölçüde yazı okunmaz (0,4 mm, en az 1 mm). Bu etiket için en küçük ölçü 54x27 mm.', alan: 'en' } satisfies HataGovdesi);
    }
    const eslesme = /^\/etiket-merkezi\/sablonlar\/([a-z0-9-]+)\/cikti$/.exec(yol);
    if (eslesme?.[1]) return json(200, cikti(eslesme[1], url.searchParams));
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return Object.assign(istekler, { gonderilenler });
}

// "Adet" ve "Yazıcı" aynı zamanda bölüm adıdır; alanlar rolüyle bulunur.
const adetAlani = (ad = 'Adet') => screen.getByRole('textbox', { name: ad });
const yaziciAlani = () => screen.findByRole('combobox', { name: 'Yazıcı' });
const basDugmesi = () => screen.getByRole('button', { name: /^Bas · \d+ etiket$/ }) as HTMLButtonElement;

function AdresGoster() {
  return <output data-testid="adres">{useLocation().search}</output>;
}

function ac(ekran: JSX.Element, adres = '/etiket-merkezi') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>{ekran}<AdresGoster /></BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}

// Ekran son seçilen yazıcıyı ve ölçeği tarayıcıda hatırlar; bir testin seçimi rastgele sırada sonrakinin ilk açılışına taşınmasın (4173).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

describe('EtiketMerkezi', () => {
  it('2223: gerçek boyut açılınca etiket mm ölçüsüyle çizilir; ekran ayarı ölçeği çarpar ve tarayıcıda kalır', async () => {
    localStorage.clear();
    sunucuKur();
    ac(<SablonKatalogu />);
    const svg = await screen.findByRole('img', { name: 'Lot 100x50 önizleme' });
    expect(svg.getAttribute('width')).toBeNull();
    fireEvent.click(screen.getByLabelText('Gerçek boyut (1:1)'));
    const gercek = screen.getByRole('img', { name: 'Lot 100x50 önizleme' });
    expect(gercek.getAttribute('width')).toBe('100mm');
    expect(gercek.getAttribute('height')).toBe('50mm');
    expect(screen.getByText('Ekran ayarlanmadı; ölçü yaklaşık')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ekranı ayarla' }));
    fireEvent.change(screen.getByLabelText(/Ölçek/), { target: { value: '112.5' } });
    expect(screen.getByRole('img', { name: 'Kart ölçüsü' }).getAttribute('width')).toBe('96.3mm');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(screen.getByRole('img', { name: 'Lot 100x50 önizleme' }).getAttribute('width')).toBe('112.5mm');
    expect(screen.getByText('Ekran ayarlı (%113)')).toBeTruthy();
    cleanup();
    sunucuKur();
    ac(<SablonKatalogu />);
    expect((await screen.findByRole('img', { name: 'Lot 100x50 önizleme' })).getAttribute('height')).toBe('56.25mm');
    localStorage.clear();
  });

  it('şablon kataloğunda deneme etiketi yoktur; ilk şablonun önizlemesi ve QR içeriği görünür', async () => {
    sunucuKur();
    ac(<SablonKatalogu />);
    expect(await screen.findByText('LT-000123')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Lot 100x50 önizleme' })).toBeTruthy();
    expect(screen.getByLabelText('Kod: LOT:LT-000123')).toBeTruthy();
    // EM-25, EM-26: ters yazı kâğıt rengiyle, piktogram sunucunun verdiği yer ve boyutta, çizgili karo kırpılmış şeritle çizilir.
    expect(screen.getByText('ÖRNEK BAŞLIK').getAttribute('class')).toContain('tc-etk-ters');
    const simge = document.querySelector('.tc-etk-onizleme g[transform="translate(80 1) scale(0.25)"]');
    expect(simge?.querySelector('clipPath')).toBeTruthy();
    expect(simge?.querySelectorAll('polygon').length).toBeGreaterThan(3);
    expect(screen.queryByText('Yazıcı denemesi 50x25')).toBeNull();
    expect(screen.getByRole('button', { name: 'Önizleme için indir (lot-100x50-203.zpl, deftere yazılmaz)' })).toBeTruthy();
  });

  it('dil, çözünürlük, adet ve sadeleştirme çıktı isteğine gider', async () => {
    const istekler = sunucuKur();
    ac(<SablonKatalogu />);
    await screen.findByText('LT-000123');
    fireEvent.click(screen.getByRole('button', { name: /Konum 50x25/ }));
    fireEvent.change(screen.getByLabelText('Yazıcı dili'), { target: { value: 'pplb' } });
    fireEvent.change(screen.getByLabelText('Çözünürlük'), { target: { value: '300' } });
    fireEvent.change(adetAlani(), { target: { value: '4' } });
    fireEvent.click(screen.getByLabelText('Türkçe harfleri sadeleştir (ş -> s)'));
    await waitFor(() => expect(istekler).toContain('/etiket-merkezi/sablonlar/konum-50x25/cikti?dil=pplb&dpi=300&adet=4&sade=true'));
    expect(await screen.findByRole('button', { name: /konum-50x25-300\.prn/ })).toBeTruthy();
  });

  it('sınır dışı adette uyarı görünür ve indirme kapanır', async () => {
    sunucuKur();
    ac(<SablonKatalogu />);
    await screen.findByText('LT-000123');
    fireEvent.change(adetAlani(), { target: { value: '501' } });
    expect(screen.getByText('Adet 1 ile 500 arasında olur.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Önizleme için indir \(.*, deftere yazılmaz\)$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('3306 a: şablon düzenleyen varsayılan ölçüyü dener ve kaydeder; okunmayan ölçü alanın altında söylenir ve kaydedilmez', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.sablon-yaz'] });
    ac(<SablonKatalogu />);
    const kaydet = await screen.findByRole('button', { name: 'Ölçüyü kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '60' } });
    expect(await screen.findByText(/Ölçek %100/)).toBeTruthy();
    expect(istekler.gonderilenler).toHaveLength(0);
    await waitFor(() => expect((screen.getByRole('button', { name: 'Ölçüyü kaydet' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Ölçüyü kaydet' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/lot-100x50/olcu', govde: { olcu: { genislik: 100, yukseklik: 60 } } });
    expect(await screen.findByText('Lot 100x60 artık 100x60 mm basılır.')).toBeTruthy();
    // Okunmayan ölçü: sunucunun iletisi alanın altında, kaydet kapalı.
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '20' } });
    expect(await screen.findByText(/Bu etiket için en küçük ölçü 54x27 mm/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Ölçüyü kaydet' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // 3306 a: Lot'un varsayılan ölçüsü 100x60'a değişmiş (tasarım 100x50).
  const DEGISMIS: SablonlarCevabi = {
    ...SABLONLAR,
    sablonlar: SABLONLAR.sablonlar.map((x) => (x.anahtar === 'lot-100x50'
      ? { ...x, ad: 'Lot 100x60', yukseklik: 60, degisiklik: { kisi: 'Örnek', zaman: '2026-11-16T05:40:00Z' } } : x)),
  };

  it('3306 a (Test T1): kayıttan sonra şablon listesi sunucudan yeniden okunur', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.sablon-yaz'] });
    ac(<SablonKatalogu />);
    fireEvent.change(await screen.findByLabelText('Etiket boyu (mm)'), { target: { value: '60' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Ölçüyü kaydet' }) as HTMLButtonElement).disabled).toBe(false));
    const once = istekler.filter((i) => i === '/etiket-merkezi/sablonlar?').length;
    fireEvent.click(screen.getByRole('button', { name: 'Ölçüyü kaydet' }));
    await waitFor(() => expect(istekler.filter((i) => i === '/etiket-merkezi/sablonlar?').length).toBeGreaterThan(once));
  });

  it('3306 a (Test T2): değişmiş şablon listede ve okuyanda rozetle görünür; yazan tasarım ölçüsüne döndürür', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'], sablonlar: DEGISMIS });
    ac(<SablonKatalogu />);
    expect(await screen.findByText('Değişti · tasarım 100x50 mm')).toBeTruthy();
    expect(screen.getByText('Varsayılan ölçü 100x60 mm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tasarım ölçüsüne dön/ })).toBeNull();
    cleanup();
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.sablon-yaz'], sablonlar: DEGISMIS });
    ac(<SablonKatalogu />);
    expect(await screen.findByText('Son değişiklik')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tasarım ölçüsüne dön (100x50 mm)' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/lot-100x50/olcu', govde: { olcu: null } });
  });

  it('3306 a: şablon düzenleme işlemi olmayan varsayılan ölçüyü değiştiremez', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<SablonKatalogu />);
    await screen.findByText('LT-000123');
    expect(screen.queryByRole('button', { name: 'Ölçüyü kaydet' })).toBeNull();
    expect(screen.queryByLabelText('Etiket boyu (mm)')).toBeNull();
  });

  it('yazıcı denemesi yalnız deneme şablonlarını gösterir', async () => {
    sunucuKur();
    ac(<YaziciDenemesi />);
    expect(await screen.findByText('Yazıcı denemesi 50x25')).toBeTruthy();
    expect(screen.queryByText('Lot 100x50')).toBeNull();
  });

  it('basma yetkisi olan, deneme etiketini seçtiği ağ yazıcısına tekrar kimliğiyle gönderir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<YaziciDenemesi />);
    // Tek yazıcı listesi: ilk açılışta ilk ağ yazıcısı seçilidir.
    expect(((await yaziciAlani()) as HTMLSelectElement).value).toBe('ag:1');
    fireEvent.change(adetAlani(), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bas · 2 etiket' }));
    const gonderildi = await screen.findByText(/Gönderildi\. Etiketin çıktığını/);
    // Z1 (Arayüz): sonuç iletisi yapışık Bas şeridinin içindedir; şerit "ne basılacak" özetini taşır.
    const serit = gonderildi.closest('.tc-etk-bas-cubuk');
    expect(serit).not.toBeNull();
    expect(within(serit as HTMLElement).getByLabelText('Basılacak ölçü ve yerleşim').textContent).toMatch(/mm · Şerit/);
    const [g] = istekler.gonderilenler;
    expect(g?.yol).toBe('/etiket-merkezi/sablonlar/deneme-50x25/bas');
    expect(g?.govde).toEqual({ yaziciId: 1, adet: 2 });
    expect(istekKimligiMi(g?.kimlik)).toBe(true);
  });

  it('dosya yazıcısı seçilince komut dosyası yazıcının ayarıyla iner ve deftere yazılır', async () => {
    const indirilen = vi.fn();
    let dosya: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { dosya = b; return 'blob:yerel'; }, revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { indirilen(this.download); });
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<YaziciDenemesi />);
    fireEvent.change(await yaziciAlani(), { target: { value: 'dosya:2' } });
    expect(screen.queryByRole('button', { name: /^Bas · / })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'İndir · 1 etiket' }));
    expect(await screen.findByText(/İndirildi ve deftere yazıldı/)).toBeTruthy();
    const [g] = istekler.gonderilenler;
    expect(g?.yol).toBe('/etiket-merkezi/sablonlar/deneme-50x25/indir');
    expect(g?.govde).toEqual({ yaziciId: 2, adet: 1 });
    expect(istekKimligiMi(g?.kimlik)).toBe(true);
    expect(indirilen).toHaveBeenCalledWith('deneme-50x25-203.prn');
    expect(dosya).not.toBeNull();
    const okunan = await new Promise<ArrayBuffer>((coz) => { const r = new FileReader(); r.onload = () => coz(r.result as ArrayBuffer); r.readAsArrayBuffer(dosya as unknown as Blob); });
    expect([...new Uint8Array(okunan)]).toEqual(INDIRILEN_BAYTLAR);
  });

  it('doğrudan baskı kapalıysa nedeni yazar ve ağ yazıcısı listede yoktur; dosya yazıcısı kalır; yetkisiz kullanıcıda bölüm hiç yoktur', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'], yazicilar: { ...YAZICILAR, dogrudanBaski: { acik: false, neden: 'Ayar kapalı.' } } });
    ac(<YaziciDenemesi />);
    expect(await screen.findByText('Ayar kapalı.')).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Zebra depo/ })).toBeNull();
    expect(screen.getByRole('option', { name: 'Argox masa · komut dosyası' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Bu bilgisayar · Windows yazdırma' })).toBeTruthy();
    cleanup();
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi'] });
    ac(<YaziciDenemesi />);
    await screen.findByText('Yazıcı denemesi 50x25');
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
    expect(istekler.some((i) => i.startsWith('/etiket-merkezi/yazicilar'))).toBe(false);
  });

  it('yazıcılar listesi okuyana düzenleme düğmesi göstermez; yazabilen yeni ağ yazıcısını adresiyle ekler', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<Yazicilar />);
    expect(await screen.findByText('Zebra depo')).toBeTruthy();
    expect(screen.getByText('10.0.5.20')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yazıcı ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    cleanup();
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.yazici-yaz'] });
    ac(<Yazicilar />);
    fireEvent.click(await screen.findByRole('button', { name: 'Yazıcı ekle' }));
    fireEvent.change(screen.getByLabelText(/^Ad/), { target: { value: 'Zebra sevkiyat' } });
    fireEvent.change(screen.getByLabelText(/IP adresi/), { target: { value: '10.0.5.21' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({
      yol: '/etiket-merkezi/yazicilar/ac',
      govde: { ad: 'Zebra sevkiyat', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: '10.0.5.21', sade: false },
    });
  });

  it('dosya yazıcısı düzenlenirken adres alanı yoktur ve sürümle gönderilir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.yazici-yaz'] });
    ac(<Yazicilar />);
    await screen.findByText('Argox masa');
    fireEvent.click(screen.getAllByRole('button', { name: 'Düzenle' })[1]!);
    expect(screen.queryByLabelText(/IP adresi/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Kullanımda'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({
      yol: '/etiket-merkezi/yazicilar/2/guncelle',
      govde: { ad: 'Argox masa', baglanti: 'dosya', adres: null, sade: true, aktif: false, surum: 3 },
    });
  });

  it('baskı geçmişi tesis saatini, basanı, hatayı ve indirilen dosyayı gösterir', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<Baskilar />);
    expect(await screen.findByText('2026-10-18 20:30')).toBeTruthy();
    expect(screen.getAllByText('Örnek Kişi')).toHaveLength(3);
    expect(screen.getByText(/Yazıcıya ulaşılamadı/)).toBeTruthy();
    expect(screen.getByText('İndirildi')).toBeTruthy();
    // Kart 2904: tarayıcıdan yazdırmada yazıcı tanımı yoktur; rozet basıldı demez, pencerenin açıldığını söyler.
    expect(screen.getByText('Yazdırma açıldı')).toBeTruthy();
    expect(screen.getByText('Bu bilgisayar (Windows)')).toBeTruthy();
  });

  it('oku yetkisi olmayan etiket listesinde yalnız türleri görür: sahip modülün menü adı, durum ve ölçüler', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi'] });
    ac(<Etiketler />);
    expect(await screen.findByText('Lot etiketi')).toBeTruthy();
    expect(screen.getByText('Stok Merkezi')).toBeTruthy();
    expect(screen.getByText('Sevkiyat')).toBeTruthy();
    expect(screen.getByText('Basılıyor')).toBeTruthy();
    expect(screen.getByText('Yapılacak')).toBeTruthy();
    expect(screen.getByText('Lot 100x50')).toBeTruthy();
    expect(screen.queryByText('Stok Merkezi · Lot etiketi penceresi')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Basılacaklar' })).toBeNull();
    // Her satırda türün piktogramı görünür; ekran okuyucuya yalnız ad gider.
    expect(document.querySelectorAll('svg.tc-etk-tur-simge[aria-hidden="true"]')).toHaveLength(2);
  });

  it('2223: Basılacaklar bekleyen etiketleri türe göre gruplar; Bas ve hepsini bas seçili kayıtlarla Etiket bas sayfasına gider', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    expect(await screen.findByText('MK-000012')).toBeTruthy();
    expect(istekler.some((i) => i.startsWith('/etiket-merkezi/bekleyenler'))).toBe(true);
    expect(screen.getByText('2/2 lot etiketi basılmadı')).toBeTruthy();
    expect(screen.getByText('RED · Örnek mil')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MK-000012 bas' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=mal-kabul&id=12');
    expect(screen.getByRole('link', { name: 'Kalite durum etiketleri: hepsini bas (2)' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=kalite-durum&id=41%2C40');
    // 2223-2 a: depodan emre veriliş refakat kartıyla, hatalı parça kendi etiketiyle basılır.
    expect(screen.getByRole('link', { name: 'UE-000120-P1 bas' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=refakat-partisi&id=7');
    expect(screen.getByRole('link', { name: 'UE-000121 OP 20 bas' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=hatali-parca&id=3');
    // Her tür kendi bölümündedir; başlıkta etiket sayısı yazar (kalite iki kayıt, iki etiket).
    const kalite = screen.getByRole('region', { name: 'Kalite durum etiketleri' });
    expect(kalite.textContent).toContain('2 etiket');
    expect(kalite.textContent).toContain('LT-000041 KAR');
    expect(kalite.textContent).not.toContain('MK-000012');
    expect(document.querySelectorAll('section.tc-etk-grup')).toHaveLength(4);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('2223-4: basılmayacak düğmesi yalnız basma yetkisinde çıkar; satırın türü ve kimliği istek kimliğiyle gider, liste yenilenir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    fireEvent.click(await screen.findByRole('button', { name: 'MK-000012 basılmayacak' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    const g = istekler.gonderilenler[0]!;
    expect(g.yol).toBe('/etiket-merkezi/bekleyenler/atla');
    expect(g.govde).toEqual({ tur: 'mal-kabul', idler: [12] });
    expect(g.kimlik).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.startsWith('/etiket-merkezi/bekleyenler?')).length).toBeGreaterThan(1));
  });

  it('2223-4: yalnız okuyan basılmayacak düğmesini görmez', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    expect(await screen.findByText('MK-000012')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /basılmayacak$/ })).toBeNull();
  });

  it('stoktan gelen adres seçili konumları açar: yalnız konum şablonları, kayıtlardan çıktı, bulunamayan uyarısı', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12,99');
    expect(await screen.findByText('R1-01-1-1')).toBeTruthy();
    expect(screen.getByText('Yer etiketleri')).toBeTruthy();
    expect(screen.getByText('R1-01-1-2')).toBeTruthy();
    expect(screen.getByText('1 kayıt bulunamadı')).toBeTruthy();
    expect(screen.queryByText('Lot 100x50')).toBeNull();
    expect(istekler).toContain('/etiket-merkezi/sablonlar/konum-50x25/kayit-cikti?dil=zpl&dpi=203&adet=1&sade=false&tur=konum&id=11%2C12%2C99');
    // Basma yetkisi olmayana gönderme bölümü çıkmaz, yazıcı listesi de istenmez.
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
    expect(istekler.some((i) => i.startsWith('/etiket-merkezi/yazicilar'))).toBe(false);
  });

  it('seçimden çıkarılan konum adresten de düşer; seçim kaldırılınca tür kalır ve kayıt seçimi açılır', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    fireEvent.click(await screen.findByRole('button', { name: 'R1-01-1-1 çıkar' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('?tur=konum&id=12'));
    // Tek kayıt kalınca çıkarma düğmesi yoktur: boş seçim adresi bozmasın.
    expect(await screen.findByText('R1-01-1-2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /çıkar$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Seçimi kaldır' }));
    // 2223-3 a: tür seçili kalır, kayıt seçimi yeniden açılır.
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('?tur=konum'));
    expect(await screen.findByText('Konum ve raf etiketleri')).toBeTruthy();
  });

  it('kayıt sayısı x adet sınırı aşınca uyarı çıkar ve indirme kapanır', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    await screen.findByText('R1-01-1-1');
    fireEvent.change(adetAlani('Kayıt başına adet'), { target: { value: '251' } });
    expect(screen.getByText('Bir baskıda en çok 500 etiket (2 kayıt x 251).')).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Önizleme için indir \(.*, deftere yazılmaz\)$/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('basma yetkisi olan seçili konumları ağ yazıcısına kayıt seçimiyle gönderir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 2 etiket' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({
      yol: '/etiket-merkezi/sablonlar/konum-50x25/bas',
      govde: { yaziciId: 1, adet: 1, kayit: { tur: 'konum', idler: [11, 12] } },
    });
  });

  it('lot adresi yalnız lot şablonlarını ve lot notunu gösterir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot&id=11');
    expect(await screen.findByText('Lot etiketleri')).toBeTruthy();
    expect(await screen.findByText(/stoktaki lot bilgisi basılır/)).toBeTruthy();
    expect(screen.queryByText('Konum 50x25')).toBeNull();
    await waitFor(() => expect(istekler).toContain('/etiket-merkezi/sablonlar/lot-100x50/kayit-cikti?dil=zpl&dpi=203&adet=1&sade=false&tur=lot&id=11'));
  });

  it('refakat kartı adresi yalnız refakat kartı şablonunu ve notunu gösterir, iki kopyayla açılır', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=refakat-partisi&id=12');
    expect(await screen.findByText('Refakat kartları')).toBeTruthy();
    expect(await screen.findByText(/depodan verilen lot basılır/)).toBeTruthy();
    expect(screen.queryByText('Lot 100x50')).toBeNull();
    await waitFor(() => expect(istekler).toContain('/etiket-merkezi/sablonlar/refakat-100x150/kayit-cikti?dil=zpl&dpi=203&adet=2&sade=false&tur=refakat-partisi&id=12'));
    // Kartta büyük basılan miktar (ADET) ile karışmasın diye alan "Kopya sayısı" adını taşır.
    expect((adetAlani('Kopya sayısı') as HTMLInputElement).value).toBe('2');
    expect(screen.queryByLabelText('Kayıt başına adet')).toBeNull();
  });

  it('mal kabul adresi lot şablonlarını açar, kabulün lotlarını çip olarak gösterir ve tek lot çıkarılamaz', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=mal-kabul&id=7');
    expect(await screen.findByText('Mal kabul lot etiketleri')).toBeTruthy();
    expect(screen.queryByText('Konum 50x25')).toBeNull();
    expect(await screen.findByText('LT-000502')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /çıkar/ })).toBeNull();
    expect(istekler).toContain('/etiket-merkezi/sablonlar/lot-100x50/kayit-cikti?dil=zpl&dpi=203&adet=1&sade=false&tur=mal-kabul&id=7');
  });

  it('EM-2: önizleme 400 dönünce sunucu iletisi görünür, yeniden deneme sunulmaz ve basma kapanır', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=mal-kabul&id=1,2');
    await screen.findByText('LT-000501');
    fireEvent.change(adetAlani('Kayıt başına adet'), { target: { value: '120' } });
    expect(await screen.findByText('Bir baskıda en çok 500 etiket basılır (5 kayıt x 120 adet).')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeniden dene' })).toBeNull();
    expect(basDugmesi().disabled).toBe(true);
    fireEvent.change(await yaziciAlani(), { target: { value: 'dosya:2' } });
    expect((screen.getByRole('button', { name: /^İndir · / }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sevk koli adresinde koli sayısı ve koli içi adet çıktı isteğine ve baskı gövdesine gider; koli sayısı sınırı denetlenir', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=sevk-koli&id=11');
    expect(await screen.findByText('Sevk koli etiketleri')).toBeTruthy();
    expect(screen.queryByText('Lot 100x50')).toBeNull();
    fireEvent.change(await screen.findByLabelText('Koli sayısı'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/^Koli içi adet/), { target: { value: '12,5' } });
    await waitFor(() => expect(istekler).toContain('/etiket-merkezi/sablonlar/sevk-koli-100x75/kayit-cikti?dil=zpl&dpi=203&adet=1&sade=false&tur=sevk-koli&id=11&koliSayisi=4&koliIci=12.5'));
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    await waitFor(() => expect(basDugmesi().disabled).toBe(false));
    fireEvent.click(basDugmesi());
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ govde: { yaziciId: 1, adet: 1, kayit: { tur: 'sevk-koli', idler: [11], koli: { sayi: 4, ici: 12.5 } } } });
    fireEvent.change(screen.getByLabelText('Koli sayısı'), { target: { value: '0' } });
    expect(screen.getByText('Koli sayısı 1 ile 500 arasında olur.')).toBeTruthy();
    expect(basDugmesi().disabled).toBe(true);
  });

  it('bozuk adres seçim sayılmaz: tür seçili, ölçü örnek değerlerle açılır', async () => {
    const istekler = sunucuKur();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,abc');
    expect(await screen.findByRole('heading', { name: '3. Önizleme' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yer etiketleri' }).getAttribute('aria-pressed')).toBe('true');
    await screen.findByText('LT-000123');
    expect(istekler.some((i) => i.includes('kayit-cikti'))).toBe(false);
  });
  it('konum ve raf seçimi (#116): bölümün rafları toplu seçilir, seçim adrese raf türüyle yazılır', async () => {
    const istekler = sunucuKur({ islemler: ['etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=raf');
    expect(await screen.findByLabelText('A1 · Palet rafı · DEPO')).toBeTruthy();
    expect(screen.getByLabelText('A2 · DEPO')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'DEPO' } });
    expect(screen.queryByLabelText('B1 · Konsol · URETIM')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Görünenleri seç (2)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Etiketleri hazırla (2)' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('?tur=raf&id=21%2C22'));
    expect(await screen.findByText('Raf etiketleri')).toBeTruthy();
    expect(istekler.some((i) => i.startsWith('/stok/'))).toBe(false);
  });

  it('konum listesi stok okuması ister; okuyan tek konumu seçip hazırlar, okumayan stoğa istek atmaz', async () => {
    const istekler = sunucuKur({ islemler: ['etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=raf');
    fireEvent.click(await screen.findByRole('tab', { name: 'Konumlar' }));
    expect(await screen.findByText(/Konum listesi stok okuması ister/)).toBeTruthy();
    expect(istekler.some((i) => i.startsWith('/stok/'))).toBe(false);
    cleanup();
    // EM-1: stok.istek (malzeme isteme) stok okuması açmaz; vardiya sorumlusu hata kutusu değil açıklamayı görür.
    const istekci = sunucuKur({ islemler: ['etiket-merkezi.oku', 'stok.istek'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=raf');
    fireEvent.click(await screen.findByRole('tab', { name: 'Konumlar' }));
    expect(await screen.findByText(/Konum listesi stok okuması ister/)).toBeTruthy();
    expect(istekci.some((i) => i.startsWith('/stok/'))).toBe(false);
    cleanup();
    sunucuKur({ islemler: ['etiket-merkezi.oku', 'stok.giris'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=raf');
    fireEvent.click(await screen.findByRole('tab', { name: 'Konumlar' }));
    fireEvent.click(await screen.findByLabelText('KABUL · Mal kabul · ANA'));
    fireEvent.click(screen.getByRole('button', { name: 'Etiketleri hazırla (1)' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('?tur=konum&id=12'));
  });

  it('kayıt okuması olmayan seçim kartını görmez', async () => {
    sunucuKur({ islemler: [] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum');
    await screen.findByText('LT-000123');
    expect(screen.queryByText('Konum ve raf etiketleri')).toBeNull();
  });

  it('2223-3 a: Etiket bas üç adımlıdır; tür seçilmeden önizleme yoktur; tür seçimi adrese yazılır; kaydı başka ekrandan gelen türde sahip ekran bağlantısı; ölçü seçilir, dil ve dpi Gelişmiş altında', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />);
    expect(await screen.findByRole('heading', { name: '1. Ne basılacak' })).toBeTruthy();
    expect(screen.getByText('Soldan etiket türünü seçin.')).toBeTruthy();
    expect(screen.getAllByRole('button', { pressed: false }).length).toBeGreaterThanOrEqual(10);
    fireEvent.click(screen.getByRole('button', { name: 'Lot etiketleri' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe('?tur=lot'));
    expect(await screen.findByText('LT-000123')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2. Hangi kayıtlar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Stok Merkezi' }).getAttribute('href')).toBe('/stok');
    expect(screen.getByRole('radio', { name: '100x50 mm' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Gelişmiş').closest('details')?.contains(screen.getByLabelText('Yazıcı dili'))).toBe(true);
    // Kayıt seçilmeden basılmaz.
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lot etiketleri' }));
    await waitFor(() => expect(screen.getByTestId('adres').textContent).toBe(''));
  });

  it('şablon kataloğu bütün ölçüleri örnek değerle gösterir, basma bölümü yoktur', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<SablonKatalogu />);
    expect(await screen.findByText('Konum 50x25')).toBeTruthy();
    expect(screen.getByText('Sevk kolisi 100x75')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
  });
});

// Kart 2904: tarayıcıdan vektörel yazdırma. Baskı sayfası gövdenin doğrudan çocuğudur; yazdırma süresince gövde sınıfı ve şablon ölçülü
// @page stili takılır, pencere kapanınca kalkar.
describe('EtiketMerkezi vektörel yazdırma', () => {
  const BAS = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] satisfies Islem[];

  it('yazıcı tanımı yokken de düğme vardır; seçili kayıtlar adet kadar mm ölçülü, vektör sayfa olarak basılır ve deftere yazılır', async () => {
    let baskida: { sinif: boolean; stil: string | null; sayfalar: Element[] } | null = null;
    const yazdir = vi.fn(() => {
      baskida = {
        sinif: document.body.classList.contains('tc-etk-baskida'),
        stil: document.getElementById('tc-etk-sayfa')?.textContent ?? null,
        sayfalar: [...document.querySelectorAll('body > .tc-etk-baski > .tc-etk-baski-sayfa')],
      };
    });
    vi.stubGlobal('print', yazdir);
    const istekler = sunucuKur({ islemler: BAS, yazicilar: { yazicilar: [], dogrudanBaski: { acik: false, neden: 'Kapalı.' }, usbBaski: false } });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    await screen.findByText('R1-01-1-1');
    // Yazıcı tanımı yokken listede yalnız Windows yazdırma vardır.
    expect(((await yaziciAlani()) as HTMLSelectElement).value).toBe('tarayici');
    fireEvent.change(adetAlani('Kayıt başına adet'), { target: { value: '3' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 6 etiket' }));
    expect(await screen.findByText(/Yazdırma penceresi açıldı ve deftere yazıldı/)).toBeTruthy();
    await waitFor(() => expect(yazdir).toHaveBeenCalledTimes(1));
    const g = istekler.gonderilenler.find((x) => x.yol.endsWith('/yazdir'));
    expect(g?.yol).toBe('/etiket-merkezi/sablonlar/konum-50x25/yazdir');
    expect(g?.govde).toEqual({ adet: 3, kayit: { tur: 'konum', idler: [11, 12] } });
    expect(istekKimligiMi(g?.kimlik)).toBe(true);
    const b = baskida as { sinif: boolean; stil: string | null; sayfalar: Element[] } | null;
    expect(b?.sinif).toBe(true);
    expect(b?.stil).toBe('@page { size: 50mm 25mm; margin: 0; }');
    expect(b?.sayfalar).toHaveLength(6);
    for (const sayfa of b?.sayfalar ?? []) {
      const svg = sayfa.querySelector('svg');
      expect(svg?.getAttribute('width')).toBe('50mm');
      expect(svg?.getAttribute('height')).toBe('25mm');
      expect(svg?.getAttribute('viewBox')).toBe('0 0 50 25');
      // QR kareleri yol olarak çizilir; görüntü ya da tuval yoktur.
      expect(svg?.querySelector('path[aria-label="Kod: LOT:LT-000123"]')?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+h/);
      expect(sayfa.querySelector('image, canvas, img')).toBeNull();
    }
    fireEvent(window, new Event('afterprint'));
    await waitFor(() => expect(document.querySelector('.tc-etk-baski')).toBeNull());
    expect(document.body.classList.contains('tc-etk-baskida')).toBe(false);
    expect(document.getElementById('tc-etk-sayfa')).toBeNull();
  });

  it('ekran ölçeği baskıya uygulanmaz; deneme etiketi yazıcısız basılır', async () => {
    localStorage.setItem('tc-etk-mm-olcek', '1.5');
    const sayfa: { genislik: string | null }[] = [];
    vi.stubGlobal('print', vi.fn(() => { sayfa.push({ genislik: document.querySelector('.tc-etk-baski svg')?.getAttribute('width') ?? null }); }));
    const istekler = sunucuKur({ islemler: BAS });
    ac(<YaziciDenemesi />);
    fireEvent.change(await yaziciAlani(), { target: { value: 'tarayici' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    await waitFor(() => expect(sayfa).toHaveLength(1));
    expect(sayfa[0]?.genislik).toBe('50mm');
    expect(istekler.gonderilenler.find((x) => x.yol.endsWith('/yazdir'))?.govde).toEqual({ adet: 1 });
    localStorage.removeItem('tc-etk-mm-olcek');
  });

  it('basma yetkisi olmayan düğmeyi görmez', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    expect(await screen.findByText(/2 etiket, önizleme ilk kayıt/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Bas · / })).toBeNull();
  });
});

// 2916 a: olay ekranındaki etiket düğmesi bu cihazın varsayılan yazıcısına basar; varsayılan Etiket bas'ta seçilir, bekleyenlerde
// türün hepsi Etiket Merkezi'ne gitmeden oraya gider.
describe('EtiketMerkezi cihaz varsayılanı', () => {
  afterEach(() => { localStorage.clear(); });
  const BASAN: Islem[] = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'];
  const TEK_DOKUNUS = 'Bu cihazda bu tür için tek dokunuşla bas';

  it('ağ yazıcısı seçilince bu cihazda varsayılan yapılır; sonraki açılışta seçili gelir; kaldırılınca düşer', async () => {
    sunucuKur({ islemler: BASAN });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: TEK_DOKUNUS }));
    expect(cihazYazicilari().konum).toEqual({ yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'konum-50x25', sablonAd: 'Konum 50x25', baglanti: 'ag' });
    expect(screen.getByText('Bu cihazdaki etiket düğmeleri bu türü doğrudan şu yazıcıya basar: Zebra depo, Konum 50x25.')).toBeTruthy();
    cleanup();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    expect(((await yaziciAlani()) as HTMLSelectElement).value).toBe('ag:1');
    const kutu = (await screen.findByRole('checkbox', { name: TEK_DOKUNUS })) as HTMLInputElement;
    expect(kutu.checked).toBe(true);
    fireEvent.click(kutu);
    expect(cihazYazicilari().konum).toBeUndefined();
  });

  it('dosya yazıcısında ve kayıtsız yazıcı denemesinde varsayılan seçeneği yoktur (yasak)', async () => {
    sunucuKur({ islemler: BASAN });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.change(await yaziciAlani(), { target: { value: 'dosya:2' } });
    expect(screen.queryByRole('checkbox', { name: TEK_DOKUNUS })).toBeNull();
    expect(screen.getByText('Tek dokunuş ağ ya da USB yazıcıyla kurulur.')).toBeTruthy();
    // Windows yazdırma da tek dokunuş olamaz: pencere her seferinde açılır.
    fireEvent.change(await yaziciAlani(), { target: { value: 'tarayici' } });
    expect(screen.queryByRole('checkbox', { name: TEK_DOKUNUS })).toBeNull();
    cleanup();
    ac(<YaziciDenemesi />, '/etiket-merkezi/yazici-denemesi');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    expect(screen.queryByRole('checkbox', { name: TEK_DOKUNUS })).toBeNull();
  });

  it('bekleyenlerde varsayılanı olan türün hepsi o yazıcıya kayıtlarla basılır; varsayılanı olmayan tür Etiket bas sayfasını açar', async () => {
    cihazYazicisiKaydet('lot', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'lot-100x50', sablonAd: 'Lot 100x50' });
    const istekler = sunucuKur({ islemler: BASAN });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    fireEvent.click(await screen.findByRole('button', { name: /hepsini bas \(1\) · Zebra depo$/ }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/lot-100x50/bas', govde: { yaziciId: 1, adet: 1, kayit: { tur: 'mal-kabul', idler: [12] } } });
    expect(istekler.gonderilenler[0]!.kimlik).not.toBeNull();
    expect(await screen.findByText('Etiketler gönderildi: Zebra depo.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Kalite durum etiketleri: hepsini bas (2)' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=kalite-durum&id=41%2C40');
  });

  it('başka ölçüde kayıtlı varsayılan bu şablonda işaretli görünmez; şu anki varsayılan yazılır', async () => {
    cihazYazicisiKaydet('konum', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'konum-100x50', sablonAd: 'Konum 100x50' });
    sunucuKur({ islemler: BASAN });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    expect(((await screen.findByRole('checkbox', { name: TEK_DOKUNUS })) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('Bu cihazda şu an tek dokunuş: Zebra depo · Konum 100x50.')).toBeTruthy();
  });

  it('yazıcı adı düğmede görünür; 10 etiketten çoğu tek onayla basılır, vazgeçilirse istek gitmez; tek basım en çok 200 kayıttır', async () => {
    cihazYazicisiKaydet('lot', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'lot-100x50', sablonAd: 'Lot 100x50' });
    const cok: BekleyenlerCevabi = {
      gun: 30,
      bekleyenler: Array.from({ length: 205 }, (_, i) => ({ tur: 'mal-kabul' as const, id: i + 1, baslik: `MK-${String(i + 1)}`, ayrinti: '', zaman: '2026-11-07T08:00:00.000Z', etiketSayisi: 1 })),
    };
    const istekler = sunucuKur({ islemler: BASAN, bekleyenler: cok });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    const dugme = await screen.findByRole('button', { name: /hepsini bas \(200\) · Zebra depo$/ });
    expect(dugme.textContent).toContain('· Zebra depo');
    fireEvent.click(dugme);
    expect(await screen.findByText('200 etiket Zebra depo yazıcısına basılsın mı?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(istekler.gonderilenler).toHaveLength(0);
    fireEvent.click(dugme);
    fireEvent.click(await screen.findByRole('button', { name: 'Evet, bas' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    const govde = istekler.gonderilenler[0]!.govde as { kayit: { idler: number[] } };
    expect(govde.kayit.idler).toHaveLength(200);
  });

  it('refakat kartı iki kopya sayılır: 5 kart (10 etiket) onaysız, 6 kart (12 etiket) onayla basılır; her kart iki kopya gider', async () => {
    cihazYazicisiKaydet('refakat', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'refakat-100x150', sablonAd: 'Refakat kartı 100x150' });
    const kartlar = (n: number): BekleyenlerCevabi => ({
      gun: 30,
      bekleyenler: Array.from({ length: n }, (_, i) => ({ tur: 'refakat-partisi' as const, id: i + 1, baslik: `UE-DENEME-P${String(i + 1)}`, ayrinti: '', zaman: '2026-11-07T08:00:00.000Z', etiketSayisi: 2 })),
    });
    const bes = sunucuKur({ islemler: BASAN, bekleyenler: kartlar(5) });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    fireEvent.click(await screen.findByRole('button', { name: /hepsini bas \(5\) · Zebra depo$/ }));
    await waitFor(() => expect(bes.gonderilenler).toHaveLength(1));
    expect(bes.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/refakat-100x150/bas', govde: { adet: 2, kayit: { tur: 'refakat-partisi' } } });
    cleanup();
    const alti = sunucuKur({ islemler: BASAN, bekleyenler: kartlar(6) });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    fireEvent.click(await screen.findByRole('button', { name: /hepsini bas \(6\) · Zebra depo$/ }));
    expect(await screen.findByText('12 etiket Zebra depo yazıcısına basılsın mı?')).toBeTruthy();
    expect(alti.gonderilenler).toHaveLength(0);
  });

  it('basma yetkisi olmayan varsayılan olsa da hepsini bas ile Etiket bas sayfasına gider, baskı isteği gitmez (yasak)', async () => {
    cihazYazicisiKaydet('lot', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'lot-100x50', sablonAd: 'Lot 100x50' });
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'] });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    expect(await screen.findByText('MK-000012')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /· Zebra depo$/ })).toBeNull();
    expect(istekler.gonderilenler).toHaveLength(0);
  });
});

// 2922 a: konum ve istasyon etiketi tek "Yer etiketi"; istasyon onun teslim yeri boyu. Katalog satırları değişmez.
describe('Yer etiketi grubu', () => {
  const satir = (kod: string, ad: string, sablon: { anahtar: string; ad: string }): EtiketlerCevabi['etiketler'][number] => ({
    kod, ad, sahipModul: 'stok', tetik: `${ad} açılınca`, alanlar: 'QR (LOC)', sablonTuru: kod === 'istasyon' ? 'istasyon' : 'konum',
    kayitTurleri: [kod === 'istasyon' ? 'istasyon' : 'konum'], durum: 'hazir', disaridakiYol: null, sablonlar: [sablon],
  });
  const KONUM = satir('konum', 'Konum etiketi', { anahtar: 'konum-50x25', ad: 'Yer 50x25' });
  const ISTASYON = satir('istasyon', 'İstasyon etiketi', { anahtar: 'istasyon-100x50', ad: 'Yer 100x50 · Teslim yeri' });
  const LOT = ETIKETLER.etiketler[0]!;

  it('konum ve istasyon tek satırdır; istasyon ölçüsü yer etiketinin boyudur, öteki türler aynen kalır', () => {
    const g = yerGrubu([LOT, KONUM, ISTASYON]);
    expect(g.map((e) => e.kod)).toEqual(['lot', 'konum']);
    expect(g[1]).toMatchObject({ ad: 'Yer etiketi', kayitTurleri: ['konum', 'istasyon'] });
    expect(g[1]!.sablonlar.map((s) => s.ad)).toEqual(['Yer 50x25', 'Yer 100x50 · Teslim yeri']);
    expect(g[1]!.tetik).toContain('teslim yeri boyu');
  });

  it('kayıt seçiminde iki tür de yer etiketi başlığıyla görünür', () => {
    expect([KAYIT_BASLIKLARI.konum, KAYIT_BASLIKLARI.istasyon]).toEqual(['Yer etiketleri', 'Yer etiketleri · teslim yeri']);
  });

  it('ikisinden biri yoksa liste değişmez', () => {
    expect(yerGrubu([LOT, KONUM])).toEqual([LOT, KONUM]);
    expect(yerGrubu([ISTASYON])).toEqual([ISTASYON]);
  });

  it('Etiket türleri listesinde tek "Yer etiketi" satırı görünür', async () => {
    sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'], etiketler: { etiketler: [LOT, KONUM, ISTASYON] } });
    ac(<TurListesi />, '/etiket-merkezi/otomatik?sekme=turler');
    expect(await screen.findByText('Yer etiketi')).toBeTruthy();
    expect(screen.queryByText('İstasyon etiketi')).toBeNull();
    expect(screen.getByText('Yer 50x25, Yer 100x50 · Teslim yeri')).toBeTruthy();
  });
});

describe('USB yazıcıya basım (2954)', () => {
  const BAS = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] satisfies Islem[];
  const USB_ACIK = { ...YAZICILAR, usbBaski: true };
  const aygit = (durum: 'ok' | 'stall' = 'ok') => {
    const giden: string[] = [];
    return {
      giden,
      productName: 'Deneme yazıcısı', opened: false,
      configuration: { interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 7, endpoints: [{ endpointNumber: 1, direction: 'out' as const, type: 'bulk' as const }] } }] },
      open: async () => undefined, close: async () => undefined, selectConfiguration: async () => undefined,
      claimInterface: async () => undefined, releaseInterface: async () => undefined,
      transferOut: async (_uc: number, veri: BufferSource) => { giden.push(new TextDecoder().decode(veri)); return { status: durum }; },
    };
  };
  const usbKur = (eslesmis: ReturnType<typeof aygit>[], secilecek = aygit()) => {
    vi.stubGlobal('isSecureContext', true);
    const usb = { getDevices: vi.fn(async () => eslesmis), requestDevice: vi.fn(async () => secilecek) };
    Object.defineProperty(navigator, 'usb', { value: usb, configurable: true });
    return usb;
  };
  // USB açık ve tarayıcı destekliyse dosya yazıcısı "USB, bu bilgisayar" olarak listelenir; değilse komut dosyasıdır.
  const argoxSec = async (deger = 'usb:2') => fireEvent.change(await yaziciAlani(), { target: { value: deger } });
  const BAGLA = 'USB yazıcıyı bu bilgisayara bağla';
  afterEach(() => { Reflect.deleteProperty(navigator, 'usb'); });

  it('eşleşme yokken yalnız bağlama düğmesi çıkar; eşleşince komut indirme ucundan alınıp USB yazıcıya aktarılır ve deftere yazılır', async () => {
    const secilen = aygit();
    const usb = usbKur([], secilen);
    const istekler = sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    expect(screen.queryByRole('button', { name: /^Bas · / })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: BAGLA }));
    await waitFor(() => expect(usb.requestDevice).toHaveBeenCalledWith({ filters: [{ classCode: 7 }] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    expect(await screen.findByText(/USB yazıcıya aktarıldı ve deftere yazıldı/)).toBeTruthy();
    const [g] = istekler.gonderilenler;
    expect(g?.yol).toBe('/etiket-merkezi/sablonlar/deneme-50x25/indir');
    expect(g?.govde).toEqual({ yaziciId: 2, adet: 1 });
    expect(istekKimligiMi(g?.kimlik)).toBe(true);
    expect(secilen.giden).toEqual([new TextDecoder().decode(new Uint8Array(INDIRILEN_BAYTLAR))]);
  });

  it('cihaz başına kapalı: sistem ayarı kapalıyken eşleşmiş aygıt olsa da USB düğmesi yoktur; ayar açık ama eşleşme yoksa basılmaz', async () => {
    const eslesmis = aygit();
    usbKur([eslesmis]);
    sunucuKur({ islemler: BAS });
    ac(<YaziciDenemesi />);
    await argoxSec('dosya:2');
    expect(screen.getByRole('button', { name: 'İndir · 1 etiket' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /USB/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /USB/ })).toBeNull();
    cleanup();
    usbKur([]);
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    expect(await screen.findByRole('button', { name: BAGLA })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Bas · / })).toBeNull();
  });

  it('HTTPS değilse ya da tarayıcıda USB yoksa ekran bugünkü indirme yolunda kalır', async () => {
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec('dosya:2');
    expect(screen.getByRole('button', { name: 'İndir · 1 etiket' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /USB/ })).toBeNull();
  });

  it.each([
    ['claimInterface', 'Unable to claim interface.'],
    ['open', 'Access denied.'],
  ] as const)('E1: %s reddinde ham İngilizce metin değil Türkçe ve eylemli metin görünür; komut dosyası iner', async (adim, ham) => {
    const indirilen = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:yerel', revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { indirilen(this.download); });
    const tutulan = { ...aygit(), [adim]: async () => { throw new DOMException(ham, 'SecurityError'); } };
    usbKur([tutulan]);
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    expect(await screen.findByText(/USB yazıcıya aktarılamadı: Yazıcıya erişilemedi\. Yazıcıyı kullanan başka bir program varsa kapatın; Sorun sürerse bu bilgisayarın yazıcı sürücüsü tarayıcıdan basıma ayarlanmamıştır; sistem yöneticisine haber verin/)).toBeTruthy();
    expect(screen.queryByText(new RegExp(ham))).toBeNull();
    expect(indirilen).toHaveBeenCalledWith('deneme-50x25-203.prn');
  });

  it('ek (Arayüz N1): eşleşmiş yazıcı değiştirilir ve eşleşme kaldırılınca bağlama düğmesine dönülür', async () => {
    const eski = Object.assign(aygit(), { productName: 'Eski yazıcı', forget: vi.fn(async () => undefined) });
    const yeni = Object.assign(aygit(), { productName: 'Yeni yazıcı', forget: vi.fn(async () => undefined) });
    usbKur([eski], yeni);
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    expect(await screen.findByText('USB: Eski yazıcı bu bilgisayarda bağlı.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Başka USB yazıcı seç' }));
    expect(await screen.findByText('USB: Yeni yazıcı bu bilgisayarda bağlı.')).toBeTruthy();
    expect(eski.forget).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Eşleşmeyi kaldır' }));
    expect(await screen.findByText('USB yazıcı eşleşmesi bu bilgisayarda kaldırıldı.')).toBeTruthy();
    expect(yeni.forget).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: BAGLA })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Bas · / })).toBeNull();
  });

  it('ek: tarayıcı izni kaldırmayı desteklemiyorsa "Eşleşmeyi kaldır" görünmez', async () => {
    usbKur([aygit()]);
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    expect(await screen.findByRole('button', { name: 'Başka USB yazıcı seç' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Eşleşmeyi kaldır' })).toBeNull();
  });

  it('USB aktarımı başarısızsa komut dosyası iner ve neden yazılır', async () => {
    const indirilen = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:yerel', revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { indirilen(this.download); });
    usbKur([aygit('stall')]);
    sunucuKur({ islemler: BAS, yazicilar: USB_ACIK });
    ac(<YaziciDenemesi />);
    await argoxSec();
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    expect(await screen.findByText(/USB yazıcıya aktarılamadı: Yazıcı veriyi kabul etmedi\. Komut dosyası indirildi/)).toBeTruthy();
    expect(indirilen).toHaveBeenCalledWith('deneme-50x25-203.prn');
  });
});

// Kart 3025: Etiket Merkezi Pano ile açılır; olaydan doğan etiketler ve bu cihazdaki tek dokunuş "Otomatik baskılar"da görünür.
describe('Etiket Merkezi yeni düzen (3025)', () => {
  const OKUR: Islem[] = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku'];
  const BASAN: Islem[] = [...OKUR, 'etiket-merkezi.bas'];
  const ZEBRA_LOT = { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'lot-100x50', sablonAd: 'Lot 100x50', baglanti: 'ag' as const };
  afterEach(() => { localStorage.clear(); vi.useRealTimers(); });

  it('Pano bugünün sayılarını var olan uçlardan hesaplar; kartlar ilgili sayfaya gider; tek dokunuşlu türler işaretlidir', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-18T18:00:00.000Z'));
    cihazYazicisiKaydet('lot', ZEBRA_LOT);
    sunucuKur({ islemler: OKUR });
    ac(<Pano />);
    const bekleyen = await screen.findByRole('link', { name: /^Basılacak etiket/ });
    expect(bekleyen.getAttribute('href')).toBe('/etiket-merkezi/etiketler');
    await waitFor(() => expect(bekleyen.textContent).toContain('6'));
    expect(bekleyen.textContent).toContain('5 kayıt');
    // Hatasız baskılar: 3 kayıt x 2 + deneme 1 + 1 kayıt x 1 = 8 etiket; hatalı tek baskı.
    const bugun = screen.getByRole('link', { name: /^Bugün basılan/ });
    await waitFor(() => expect(bugun.textContent).toContain('8'));
    expect(bugun.textContent).toContain('4 baskı');
    const hatali = screen.getByRole('link', { name: /^Hatalı baskı/ });
    expect(hatali.getAttribute('href')).toBe('/etiket-merkezi/baskilar?sonuc=hata');
    expect(hatali.textContent).toContain('1');
    // Lot varsayılanı mal kabul, tek lot ve açılış sayımı paleti işlerini tek dokunuşa çevirir (4596: palet lot şablonuyla basılır).
    const tek = screen.getByRole('link', { name: /^Tek dokunuşla basan iş/ });
    expect(tek.textContent).toContain('3');
    expect(tek.textContent).toContain('bu cihazda · Zebra depo');
    expect(screen.getAllByLabelText('Tek dokunuş açık')).toHaveLength(3);
    expect(screen.getByRole('link', { name: /^Lot etiketleri/ }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=lot');
    expect(screen.getByRole('link', { name: 'MK-000012 bas' }).getAttribute('href')).toBe('/etiket-merkezi/bas?tur=mal-kabul&id=12');
  });

  it('okuması olmayan Pano\'da yalnız hızlı basışı görür; bekleyen ve geçmiş istenmez', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi'] });
    ac(<Pano />);
    expect(await screen.findByRole('link', { name: /^Tek dokunuşla basan iş/ })).toBeTruthy();
    expect(screen.getByText('bu cihazda yazıcı atanmadı')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Basılacak etiket/ })).toBeNull();
    expect(istekler.some((i) => i.startsWith('/etiket-merkezi/bekleyenler') || i.startsWith('/etiket-merkezi/baskilar'))).toBe(false);
  });

  it('eski adres (diğer modüllerin düğmeleri) seçimi bozmadan Etiket bas\'a gider; seçimsiz adres Pano\'yu açar', () => {
    const kur = (adres: string) => ac((
      <Routes>
        <Route path="/etiket-merkezi" element={<EskiBasAdresi pano={() => <p>Pano açık</p>} />} />
        <Route path="/etiket-merkezi/bas" element={<p>Etiket bas açık</p>} />
      </Routes>
    ), adres);
    kur('/etiket-merkezi?tur=konum&id=11,12');
    expect(screen.getByText('Etiket bas açık')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('?tur=konum&id=11,12');
    cleanup();
    kur('/etiket-merkezi');
    expect(screen.getByText('Pano açık')).toBeTruthy();
  });

  it('Otomatik baskılar her olayı, düğmenin ekranını ve tek dokunuş durumunu gösterir; etiketlerin kendiliğinden basılmadığını, istisnanın malzeme etiketi olduğunu, refakat kartının basılmadığını söyler (4404 D7)', async () => {
    sunucuKur({ islemler: OKUR });
    ac(<OtomatikBaskilar />, '/etiket-merkezi/otomatik');
    expect(await screen.findByText(/Malzeme etiketi dışında etiket kendiliğinden basılmaz: teslim açılınca malzeme etiketi bu cihazın yazıcısına gider.*Refakat kartı açılınca basılmaz/)).toBeTruthy();
    for (const is of OTOMATIK_ISLER) expect(screen.getByText(is.olay)).toBeTruthy();
    expect(screen.getAllByText('Etiket Merkezi\'ni açar')).toHaveLength(OTOMATIK_ISLER.filter((i) => i.tekDokunus === 'hayir').length);
    expect(screen.getAllByText('Yazıcı atanmadı')).toHaveLength(OTOMATIK_ISLER.filter((i) => i.tekDokunus !== 'hayir').length);
    expect(screen.getByText('Kalibrasyon etiketi')).toBeTruthy();
    // 3306 a: satırlar kapalı açılır; olay sayısı listeden gelir. Yalnız okuyan yazıcı atayamaz.
    expect(screen.getByText(`${String(OTOMATIK_ISLER.length)} olay · ayrıntı için satıra dokunun`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini aç' }));
    expect(screen.getByRole('button', { name: 'Hepsini kapat' })).toBeTruthy();
    // 4404 D7: Hazırlık teslimi yalnız malzeme etiketini basar; refakat kartı satırında Hazırlık yok.
    expect(screen.getAllByRole('link', { name: 'Stok · Hazırlık (teslim)' }).map((a) => a.getAttribute('href'))).toEqual(['/stok/hazirlik']);
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Etiket türleri' }));
    expect(await screen.findByText('Lot etiketi')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('?sekme=turler');
  });

  it('basabilen türe bu cihazda yazıcı atar: yalnız ağ yazıcısı sunulur (dosya ve Windows yazdırma tek dokunuş olmaz); seçim kendiliğinden kaydedilir', async () => {
    sunucuKur({ islemler: BASAN });
    ac(<OtomatikBaskilar />, '/etiket-merkezi/otomatik');
    fireEvent.click(await screen.findByText('Mal kabul kaydedilince'));
    const secim = (await screen.findAllByRole('combobox', { name: 'Yazıcı' }))[0]!;
    await waitFor(() => expect(screen.getByRole('option', { name: 'Zebra depo · ağ' })).toBeTruthy());
    expect(screen.queryByRole('option', { name: /Argox masa/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Windows/ })).toBeNull();
    fireEvent.change(secim, { target: { value: 'ag:1' } });
    expect(cihazYazicilari().lot).toEqual(ZEBRA_LOT);
    expect(screen.getByText('Kaydedildi')).toBeTruthy();
    // Lot şablonunu kullanan üç iş (mal kabul, tek lot, açılış sayımı paleti) birlikte tek dokunuşa geçer.
    expect(await screen.findAllByText('Tek dokunuş · Zebra depo')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Yazıcı atamasını kaldır' }));
    expect(cihazYazicilari().lot).toBeUndefined();
  });

  it('3306 a (Test T3): açılan satırda türün ölçüsü seçilir ve bu cihazda kendiliğinden kaydedilir', async () => {
    const IKI_OLCU: SablonlarCevabi = {
      ...SABLONLAR,
      sablonlar: [...SABLONLAR.sablonlar, { anahtar: 'malzeme-etiketi-100x50', ad: 'Lot etiketi 100x50', tur: 'lot', genislik: 100, yukseklik: 50, ogeler: [], tasarim: { genislik: 100, yukseklik: 50 }, degisiklik: null, yerlesim: 'serit', taban: 'malzeme-etiketi-100x50', varsayilan: false }],
    };
    cihazYazicisiKaydet('lot', ZEBRA_LOT);
    const IKI_AG: YazicilarCevabi = { ...YAZICILAR, yazicilar: [...YAZICILAR.yazicilar, { id: 3, ad: 'Zebra kabul', dil: 'zpl', dpi: 203, baglanti: 'ag', adres: '10.0.5.21', sade: false, aktif: true, surum: 1 }] };
    sunucuKur({ islemler: BASAN, sablonlar: IKI_OLCU, yazicilar: IKI_AG });
    ac(<OtomatikBaskilar />, '/etiket-merkezi/otomatik');
    fireEvent.click(await screen.findByText('Mal kabul kaydedilince'));
    const olcu = await screen.findByRole('combobox', { name: 'Ölçü' });
    await waitFor(() => expect(screen.getByRole('option', { name: '100x50 mm · Lot etiketi 100x50' })).toBeTruthy());
    fireEvent.change(olcu, { target: { value: 'malzeme-etiketi-100x50' } });
    expect(cihazYazicilari().lot).toMatchObject({ yaziciId: 1, sablonAnahtar: 'malzeme-etiketi-100x50', sablonAd: 'Lot etiketi 100x50' });
    expect(screen.getByText('Kaydedildi')).toBeTruthy();
    // Yazıcı değişince seçilen ölçü korunur.
    fireEvent.change(screen.getByRole('combobox', { name: 'Yazıcı' }), { target: { value: 'ag:3' } });
    expect(cihazYazicilari().lot).toMatchObject({ yaziciId: 3, sablonAnahtar: 'malzeme-etiketi-100x50' });
    // Atama kalkınca ölçü seçilemez.
    fireEvent.change(screen.getByRole('combobox', { name: 'Yazıcı' }), { target: { value: '' } });
    expect(cihazYazicilari().lot).toBeUndefined();
    expect((screen.getByRole('combobox', { name: 'Ölçü' }) as HTMLSelectElement).disabled).toBe(true);
  });

  it('3306 a (Test T4): yalnız okuyan açılan satırda yazıcı seçemez ve atamayı kaldıramaz; atanmış yazıcıyı görür', async () => {
    cihazYazicisiKaydet('lot', ZEBRA_LOT);
    sunucuKur({ islemler: OKUR });
    ac(<OtomatikBaskilar />, '/etiket-merkezi/otomatik');
    fireEvent.click(await screen.findByText('Mal kabul kaydedilince'));
    expect(await screen.findByText('Zebra depo · Lot 100x50')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Yazıcı' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Ölçü' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yazıcı atamasını kaldır' })).toBeNull();
    expect(cihazYazicilari().lot).toEqual(ZEBRA_LOT);
  });

  it('USB açık ve tarayıcı destekliyken dosya yazıcısı USB olarak atanır ve öyle kaydedilir', async () => {
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(navigator, 'usb', { value: { getDevices: async () => [], requestDevice: async () => null }, configurable: true });
    sunucuKur({ islemler: BASAN, yazicilar: { ...YAZICILAR, usbBaski: true } });
    ac(<OtomatikBaskilar />, '/etiket-merkezi/otomatik');
    fireEvent.click(await screen.findByText('Mal kabul kaydedilince'));
    const secim = (await screen.findAllByRole('combobox', { name: 'Yazıcı' }))[0]!;
    await waitFor(() => expect(screen.getByRole('option', { name: 'Argox masa · USB, bu bilgisayar' })).toBeTruthy());
    fireEvent.change(secim, { target: { value: 'usb:2' } });
    expect(cihazYazicilari().lot).toMatchObject({ yaziciId: 2, yaziciAd: 'Argox masa', baglanti: 'usb' });
    Reflect.deleteProperty(navigator, 'usb');
  });

  it('Basılacaklar satırındaki Bas, türün tek dokunuşu varsa Etiket bas\'ı açmadan o yazıcıya basar', async () => {
    cihazYazicisiKaydet('lot', ZEBRA_LOT);
    const istekler = sunucuKur({ islemler: BASAN });
    ac(<Etiketler />, '/etiket-merkezi/etiketler');
    fireEvent.click(await screen.findByRole('button', { name: 'MK-000012 bas' }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/sablonlar/lot-100x50/bas', govde: { yaziciId: 1, adet: 1, kayit: { tur: 'mal-kabul', idler: [12] } } });
    // Tek dokunuşu olmayan tür bağlantı olarak kalır.
    expect(screen.getByRole('link', { name: 'UE-000121 OP 20 bas' })).toBeTruthy();
  });

  it('Baskı geçmişinde "Hatalı" yalnız yazıcıya ulaşmayan baskıları gösterir ve adreste kalır', async () => {
    sunucuKur({ islemler: OKUR });
    ac(<Baskilar />, '/etiket-merkezi/baskilar?sonuc=hata');
    expect(await screen.findByText(/Yazıcıya ulaşılamadı/)).toBeTruthy();
    expect(screen.queryByText('İndirildi')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Hatalı (1)' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Tümü (4)' }));
    expect(await screen.findByText('İndirildi')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('');
  });

  it('3598: baskı geçmişinde basma yetkisi olan her satırdan yeniden basar ve "Çıkmadı" işaretler; deneme ve eski satırın nedeni görünür; işaret işlemi yalnız bir kez gider', async () => {
    const istekler = sunucuKur({ islemler: [...OKUR, 'etiket-merkezi.bas'] });
    ac(<Baskilar />);
    const baglantilar = await screen.findAllByRole('link', { name: /Yeniden bas$/ });
    expect(baglantilar).toHaveLength(2);
    expect(baglantilar[0]?.getAttribute('href')).toBe('/etiket-merkezi/bas?tur=konum&id=11%2C12%2C13&adet=2');
    // Deneme satırı (kayıt yok): düğme pasif ve nedeni görünür metindir.
    expect(screen.getAllByText('Deneme etiketi: yeniden basılamaz').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Çıkmadı: 3 kayıt/ }));
    await waitFor(() => expect(istekler.gonderilenler).toHaveLength(1));
    expect(istekler.gonderilenler[0]).toMatchObject({ yol: '/etiket-merkezi/baskilar/7/cikmadi', govde: { neden: 'cikmadi' } });
    expect(istekKimligiMi(istekler.gonderilenler[0]?.kimlik)).toBe(true);
  });

  it('3598: "Çıkmadı" işaretli satır rozetle görünür ve Hatalı sekmesinde sayılır; kayıtsız eski satırda yeniden basma yoktur', async () => {
    const baskilar: BaskilarCevabi = { baskilar: [
      { id: 21, zaman: '2026-11-22T08:00:00.000Z', yazici: 'USB yazıcı', sablonAnahtar: 'lot-100x50', adet: 1, kisi: 'Örnek Kişi', sonuc: 'indirildi', hata: null, kayitSayisi: 2, dusum: 'usb-hatasi', kayitTuru: 'lot', kayitIdler: [5, 6], isaretlenebilir: false },
      { id: 22, zaman: '2026-11-22T07:00:00.000Z', yazici: 'Zebra depo', sablonAnahtar: 'refakat-100x150', adet: 1, kisi: 'Örnek Kişi', sonuc: 'gonderildi', hata: null, kayitSayisi: 1, dusum: null, kayitTuru: null, kayitIdler: [9], isaretlenebilir: true },
      { id: 23, zaman: '2026-11-22T06:00:00.000Z', yazici: 'Zebra depo', sablonAnahtar: 'lot-100x50', adet: 1, kisi: null, sonuc: 'gonderildi', hata: null, kayitSayisi: 1, dusum: null, kayitTuru: 'lot', kayitIdler: [4], isaretlenebilir: false },
    ] };
    sunucuKur({ islemler: [...OKUR, 'etiket-merkezi.bas'], baskilar });
    ac(<Baskilar />);
    expect(await screen.findByText('Çıkmadı (USB hatası)')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Hatalı (1)' })).toBeTruthy();
    expect(screen.getByText('Eski kayıt (emir düzeyi): yeniden basılamaz')).toBeTruthy();
    expect(screen.getByText(/Basılacaklar penceresinden eski/)).toBeTruthy();
    // İşaretli ve pencere dışı satırda "Çıkmadı" düğmesi yoktur; yalnız işaretlenebilir satırda vardır.
    expect(screen.queryAllByRole('button', { name: /Çıkmadı: / })).toHaveLength(1);
  });

  it('3598: basma yetkisi olmayan geçmişte düğme yoktur ve neden yazılıdır', async () => {
    sunucuKur({ islemler: OKUR });
    ac(<Baskilar />);
    expect(await screen.findByText(/İşaretlemek ve yeniden basmak için basma yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Yeniden bas$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Çıkmadı/ })).toBeNull();
  });

  it('3598: ağ yazıcısından sonra sonuç iletisinde "Çıkmadı" kayıt sayısıyla işaretler; "Basıldı" iletiyi kapatır; deneme baskısında düğme çıkmaz', async () => {
    const istekler = sunucuKur({ islemler: ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11,12');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 2 etiket' }));
    await screen.findByText(/Gönderildi\. Etiketin çıktığını/);
    fireEvent.click(await screen.findByRole('button', { name: /^Çıkmadı: 2 kayıt/ }));
    expect(await screen.findByText(/olarak işaretlendi\. 2 kayıt Basılacaklar listesine döndü/)).toBeTruthy();
    const cikmadi = istekler.gonderilenler.find((g) => g.yol.endsWith('/cikmadi'));
    expect(cikmadi).toMatchObject({ yol: '/etiket-merkezi/baskilar/9/cikmadi', govde: { neden: 'cikmadi' } });
  });

  it('Yazıcılar notu USB açıkken takılı yazıcının USB ile basıp tek dokunuşa atanabildiğini, kapalıyken Windows yazdırmanın atanamadığını söyler', async () => {
    sunucuKur({ islemler: OKUR, yazicilar: { ...YAZICILAR, usbBaski: true } });
    ac(<Yazicilar />);
    expect(await screen.findByText(/USB ile takılı yazıcı Etiket bas'ta "USB, bu bilgisayar" ile basar ve tek dokunuşa atanabilir/)).toBeTruthy();
    expect(screen.getByText('Dosya · USB ile basar')).toBeTruthy();
    cleanup();
    sunucuKur({ islemler: OKUR });
    ac(<Yazicilar />);
    expect(await screen.findByText(/"Windows yazdırma" ile basılır; bu tek dokunuşa atanamaz/)).toBeTruthy();
    expect(screen.getByText('Dosya')).toBeTruthy();
  });

  it('Etiket bas son seçilen yazıcıyı bu cihazda tür başına hatırlar', async () => {
    sunucuKur({ islemler: BASAN });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.change(await yaziciAlani(), { target: { value: 'tarayici' } });
    cleanup();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    expect(((await yaziciAlani()) as HTMLSelectElement).value).toBe('tarayici');
    cleanup();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot&id=11');
    expect(((await yaziciAlani()) as HTMLSelectElement).value).toBe('ag:1');
  });
});

describe('Standart dışı ölçü (3011)', () => {
  const BAS = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'] satisfies Islem[];
  afterEach(() => { localStorage.clear(); });

  it('EM-U27: kutu açılınca şablonun ölçüsüyle başlar; girilen ölçü sorguya gider, oran ve uyarı görünür, cihazda şablon başına kalır', async () => {
    localStorage.clear();
    const istekler = sunucuKur();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot');
    await screen.findByText('LT-000123');
    expect(screen.queryByLabelText('Etiket eni (mm)')).toBeNull();
    fireEvent.click(screen.getByLabelText('Standart dışı etikete bas'));
    expect((screen.getByLabelText('Etiket eni (mm)') as HTMLInputElement).value).toBe('100');
    expect((screen.getByLabelText('Etiket boyu (mm)') as HTMLInputElement).value).toBe('50');
    expect(istekler.some((i) => i.includes('en='))).toBe(false);
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '30' } });
    await waitFor(() => expect(istekler).toContain('/etiket-merkezi/sablonlar/lot-100x50/cikti?dil=zpl&dpi=203&adet=1&sade=false&en=40&boy=30'));
    expect(await screen.findByText('%40')).toBeTruthy();
    expect(screen.getByText('%40').closest('p')?.textContent).toContain('100x50 mm tasarım 40x30 mm etikete orantılı küçültülür ve ortalanır. Bu tasarımın en küçük ölçüsü 54x27 mm.');
    expect(screen.getByText('En küçük yazı 1,2 mm: yakından okunur.')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('coremes.etiket-merkezi.ozel-olcu') ?? '{}')).toEqual({ 'lot-100x50': { genislik: 40, yukseklik: 30 } });
    cleanup();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot');
    expect(((await screen.findByLabelText('Standart dışı etikete bas')) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Etiket eni (mm)') as HTMLInputElement).value).toBe('40');
  });

  it('EM-U28: virgüllü ölçü kabul edilir; Standart ölçüye dön ölçüyü ve cihaz kaydını kaldırır', async () => {
    const istekler = sunucuKur();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot');
    await screen.findByText('LT-000123');
    fireEvent.click(screen.getByLabelText('Standart dışı etikete bas'));
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '62,5' } });
    await waitFor(() => expect(istekler.some((i) => i.endsWith('&en=62.5&boy=50'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Standart ölçüye dön (100x50 mm)' }));
    expect(screen.queryByLabelText('Etiket eni (mm)')).toBeNull();
    expect((screen.getByLabelText('Standart dışı etikete bas') as HTMLInputElement).checked).toBe(false);
    expect(localStorage.getItem('coremes.etiket-merkezi.ozel-olcu')).toBe('{}');
  });

  it('EM-U29: sınır dışı ya da iki ondalıklı ölçü sorguya gitmez, hata yazar ve indirmeyi kapatır', async () => {
    const istekler = sunucuKur();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot');
    await screen.findByText('LT-000123');
    fireEvent.click(screen.getByLabelText('Standart dışı etikete bas'));
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '30,25' } });
    expect(screen.getByText('En 10 ile 110 mm arasında olur.')).toBeTruthy();
    expect(screen.getByText('Boy en çok bir ondalıkla yazılır.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /^Önizleme için indir/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(istekler.some((i) => i.includes('en=5') || i.includes('boy=30.25'))).toBe(false);
  });

  it('EM-U30: okunmayan ölçüde sunucu iletisi görünür, yeniden deneme sunulmaz', async () => {
    sunucuKur();
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=lot');
    await screen.findByText('LT-000123');
    fireEvent.click(screen.getByLabelText('Standart dışı etikete bas'));
    fireEvent.change(screen.getByLabelText('Etiket eni (mm)'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Etiket boyu (mm)'), { target: { value: '10' } });
    expect(await screen.findByText('Bu ölçüde yazı okunmaz (0,4 mm, en az 1 mm). Bu etiket için en küçük ölçü 54x27 mm.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden dene/ })).toBeNull();
  });

  it('EM-U31: seçili kayıtlar vektörel yazdırılırken ölçü gövdeye gider ve sayfa girilen ölçüdedir', async () => {
    let stil: string | null = null;
    vi.stubGlobal('print', vi.fn(() => { stil = document.getElementById('tc-etk-sayfa')?.textContent ?? null; }));
    const istekler = sunucuKur({ islemler: BAS, yazicilar: { yazicilar: [], dogrudanBaski: { acik: false, neden: 'Kapalı.' }, usbBaski: false } });
    localStorage.setItem('coremes.etiket-merkezi.ozel-olcu', JSON.stringify({ 'konum-50x25': { genislik: 40, yukseklik: 20 } }));
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    await waitFor(() => expect(istekler.some((i) => i.includes('/konum-50x25/kayit-cikti?') && i.includes('en=40&boy=20'))).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    await waitFor(() => expect(istekler.gonderilenler.find((x) => x.yol.endsWith('/yazdir'))?.govde).toEqual({ adet: 1, kayit: { tur: 'konum', idler: [11] }, olcu: { genislik: 40, yukseklik: 20 } }));
    await waitFor(() => expect(stil).toBe('@page { size: 40mm 20mm; margin: 0; }'));
    fireEvent(window, new Event('afterprint'));
  });

  it('EM-U32: ağ yazıcısına gönderilen baskıda ölçü gövdeye gider', async () => {
    const istekler = sunucuKur({ islemler: BAS });
    localStorage.setItem('coremes.etiket-merkezi.ozel-olcu', JSON.stringify({ 'konum-50x25': { genislik: 40, yukseklik: 20 } }));
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.change(await yaziciAlani(), { target: { value: 'ag:1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bas · 1 etiket' }));
    await waitFor(() => expect(istekler.gonderilenler.find((x) => x.yol.endsWith('/bas'))?.govde).toMatchObject({ yaziciId: 1, olcu: { genislik: 40, yukseklik: 20 } }));
  });
});

describe('Yerleşim seçimi ve varsayılan (3544)', () => {
  const OKUR: Islem[] = ['sayfa.etiket-merkezi', 'etiket-merkezi.oku', 'etiket-merkezi.bas'];
  const ogeSablon = (anahtar: string, ad: string, g: number, y: number, yerlesim: 'serit' | 'tam' | 'buyuk' | 'kod-seridi', taban: string, ek: { uyari?: string; varsayilan?: boolean; tur?: 'raf' } = {}) =>
    ({ anahtar, ad, tur: ek.tur ?? ('konum' as const), genislik: g, yukseklik: y, ogeler: [], tasarim: { genislik: g, yukseklik: y }, degisiklik: null, yerlesim, taban, varsayilan: ek.varsayilan ?? false, ...(ek.uyari ? { uyari: ek.uyari } : {}) });
  const LISTE: SablonlarCevabi = {
    ...SABLONLAR,
    sablonlar: [
      ogeSablon('konum-50x25', 'Yer 50x25', 50, 25, 'serit', 'konum-50x25', { varsayilan: true }),
      ogeSablon('konum-50x25-buyuk', 'Yer 50x25 · Büyük kod + az yazı', 50, 25, 'buyuk', 'konum-50x25', { uyari: 'Satır düşer: YER' }),
      ogeSablon('konum-100x50', 'Yer 100x50', 100, 50, 'serit', 'konum-100x50'),
      ogeSablon('konum-100x50-tam', 'Yer 100x50 · Tam bilgi', 100, 50, 'tam', 'konum-100x50'),
    ],
  };
  afterEach(() => { kodEksikOrnegi = null; localStorage.clear(); });

  it('Z1: her yerleşim durum rozetiyle gelir; kırpılan "Satır düşer" der, sığmayan başka ölçüde sunulur diye pasif görünür', async () => {
    sunucuKur({ islemler: OKUR, sablonlar: LISTE });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    const grup = await screen.findByRole('group', { name: 'Yerleşim' });
    expect(within(grup).getByRole('radio', { name: /^Şerit/ })).toHaveProperty('checked', true);
    expect(within(grup).getByText('Satır düşer: YER')).toBeTruthy();
    const tam = within(grup).getByRole('radio', { name: /^Tam bilgi/ }) as HTMLInputElement;
    expect(tam.disabled).toBe(true);
    expect(within(grup).getByText('Sunulmaz')).toBeTruthy();
    expect(within(grup).getByText(/sığmaz; başka ölçüde sunulur/)).toBeTruthy();
  });

  it('Raf 100x100: büyük kodlu taban "Raf no + büyük kod" adıyla gelir, "Şerit" adı çıkmaz; kod şeridi ayrı seçenektir', async () => {
    sunucuKur({ islemler: OKUR, sablonlar: {
      ...SABLONLAR,
      sablonlar: [
        ogeSablon('raf-100x100', 'Raf 100x100', 100, 100, 'serit', 'raf-100x100', { varsayilan: true, tur: 'raf' }),
        ogeSablon('raf-100x100-kod-seridi', 'Raf 100x100 · Kod şeridi', 100, 100, 'kod-seridi', 'raf-100x100', { tur: 'raf' }),
      ],
    } });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=raf&id=11');
    const grup = await screen.findByRole('group', { name: 'Yerleşim' });
    expect((within(grup).getByRole('radio', { name: /^Raf no \+ büyük kod/ }) as HTMLInputElement).checked).toBe(true);
    expect(within(grup).getByRole('radio', { name: /^Kod şeridi/ })).toBeTruthy();
    expect(within(grup).queryByRole('radio', { name: /^Şerit/ })).toBeNull();
  });

  it('Z2: kodda alan düşerse kırmızı bant veri kaybını adıyla söyler; düşmezse çıkmaz', async () => {
    kodEksikOrnegi = 'YER KPY';
    sunucuKur({ islemler: OKUR, sablonlar: LISTE });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    expect(await screen.findByText('Kod alanı düşer')).toBeTruthy();
    expect(screen.getByText(/veri kaybı\): YER KPY/)).toBeTruthy();
  });

  it('Z3: ölçü değişince yerleşim yoksa Şerit seçilir ve bu bir durum satırıyla söylenir', async () => {
    sunucuKur({ islemler: OKUR, sablonlar: LISTE });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    fireEvent.click(await screen.findByRole('radio', { name: '100x50 mm' }));
    const tam = (await screen.findByRole('radio', { name: /^Tam bilgi/ })) as HTMLInputElement;
    fireEvent.click(tam);
    expect(tam.checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '50x25 mm' }));
    expect(await screen.findByText(/Tam bilgi 50x25 mm etikette yok; Şerit seçildi/)).toBeTruthy();
    expect((screen.getByRole('radio', { name: /^Şerit/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('Z5: türün varsayılanı cihazdaki eski eşlemeden önce gelir', async () => {
    cihazYazicisiKaydet('konum', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'konum-100x50', sablonAd: 'Yer 100x50', baglanti: 'ag' });
    sunucuKur({ islemler: OKUR, sablonlar: LISTE });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    expect(((await screen.findByRole('radio', { name: /^Şerit/ })) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('radio', { name: '50x25 mm' }).getAttribute('aria-checked')).toBe('true');
  });
  it('Z7 (3): varsayılan olan yerleşim baskı ekranını o şablonla açar; Varsayılan rozeti oradadır', async () => {
    const YENI: SablonlarCevabi = { ...LISTE, sablonlar: LISTE.sablonlar.map((x) => ({ ...x, varsayilan: x.anahtar === 'konum-50x25-buyuk' || x.anahtar === 'konum-100x50' })) };
    sunucuKur({ islemler: OKUR, sablonlar: YENI });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    const buyuk = (await screen.findByRole('radio', { name: /^Büyük kod/ })) as HTMLInputElement;
    expect(buyuk.checked).toBe(true);
    expect(within(buyuk.closest('label')!).getByText('Varsayılan')).toBeTruthy();
  });
  it('R1: cihaz 100x50 eşlemişse 50x25 için başka yerleşim varsayılan olsa da 100x50 (kendi varsayılanı) açılır', async () => {
    const YALNIZ_KUCUK: SablonlarCevabi = { ...LISTE, sablonlar: LISTE.sablonlar.map((x) => ({ ...x, varsayilan: x.anahtar === 'konum-50x25-buyuk' || x.anahtar === 'konum-100x50' })) };
    cihazYazicisiKaydet('konum', { yaziciId: 1, yaziciAd: 'Zebra depo', sablonAnahtar: 'konum-100x50', sablonAd: 'Yer 100x50', baglanti: 'ag' });
    sunucuKur({ islemler: OKUR, sablonlar: YALNIZ_KUCUK });
    ac(<HazirSablonlar />, '/etiket-merkezi?tur=konum&id=11');
    expect((await screen.findByRole('radio', { name: '100x50 mm' })).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('radio', { name: /^Şerit/ }) as HTMLInputElement).checked).toBe(true);
  });
});
