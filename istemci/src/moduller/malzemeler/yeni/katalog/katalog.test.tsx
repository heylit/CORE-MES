import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { ORNEK_AYAR, ORNEK_KARTLAR, ornekKayit } from '../ornek-veri.ts';
import { OKUYAN, YAZAN, YONETICI, json, sunucuKur, yeniEkranAc, type Yanit } from '../test-ortak.tsx';
import { sahteHesap } from '../../../../ortak/veri/gorunum-test-ortak.ts';
import { tabloTercihleriniSifirla } from '../../../../ortak/veri/tablo-tercihi.ts';

// Çizim merkezinin parçaları kendi testlerinde sınanır; burada hangi kart no'larıyla ve nerede çağrıldıkları ölçülür.
const resimIstekleri = vi.hoisted(() => [] as number[][]);
// 4520 a: resmi olmayan kartlar (küçük resim cevabında yer almaz).
const resimsizler = vi.hoisted(() => new Set<number>());
vi.mock('../../../cizimler/disari.ts', async (asil) => ({
  ...(await asil<Record<string, unknown>>()),
  ResimPaneli: ({ malzemeNo }: { malzemeNo: number }) => <div data-testid="resim-paneli">{malzemeNo}</div>,
  useKucukResimler: (_m: string, idler: readonly number[]) => {
    resimIstekleri.push([...idler]);
    return new Map(idler.filter((id) => !resimsizler.has(id)).map((id) => [id, { hedefId: id, belgeId: 1, revizyonId: 2, harf: 'B', kareSayisi: 1, revUyumu: false }]));
  },
  KucukResimKutusu: ({ ad, resim }: { ad: string; resim: { revUyumu: boolean | null } }) => <span data-testid="kucuk-resim" data-uyum={String(resim.revUyumu)}>{ad}</span>,
}));

const KOK = '/malzemeler';
// Onay yetkisi olan ama Etiket Merkezi'ni açamayan kullanıcı (ana veri sorumlusu).
const SORUMLU: Kullanici = { id: 5, ad: 'Deneme Sorumlu', islemler: [YENI_EKRAN_ISLEMI, 'sayfa.malzemeler', 'malzemeler.yaz', 'malzemeler.onayla'] };

// Katalog rolü sunucudan (ayar cevabındaki `rol`) gelir; testte kullanıcının işlemleriyle uyumlu verilir.
const rolOf = (k: Kullanici) => (k.id === YONETICI.id ? 'yonetici' : k.islemler.includes('malzemeler.onayla') ? 'sorumlu' : k.islemler.includes('malzemeler.yaz') ? 'talep' : null);
const kur = (k: Kullanici, yollar: Record<string, Yanit> = {}) =>
  sunucuKur(k, { 'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, rol: rolOf(k) }), ...yollar });
const metni = (b: Blob) => new Promise<string>((tamam) => { const r = new FileReader(); r.onload = () => tamam(String(r.result)); r.readAsText(b); });

// 4715: görünümler, gruplama, birim, sütunlar ve aktarma "Diğer" düğmesinin panelindedir.
const digerAc = () => {
  const d = screen.getByRole('button', { name: 'Diğer' });
  if (d.getAttribute('aria-expanded') !== 'true') fireEvent.click(d);
  return screen.getByRole('dialog', { name: 'Liste ayarları' });
};

type Kayit = Record<string, unknown>;
const satir = (kimlik: string, no: number, kayit: Kayit, surum = 1) => ({ kimlik, no, kayit, surum });
function kartlar(...satirlar: ReturnType<typeof satir>[]): Record<string, Yanit> {
  return { 'GET /malzeme-katalogu-kartlari': () => json(200, { ...ORNEK_KARTLAR, satirlar, toplam: satirlar.length }) };
}
const kaydetYanit = (): Record<string, Yanit> => ({
  'POST /malzeme-katalogu-kartlari/mornek1/kaydet': () => json(200, { id: 'mornek1', stok_kodu: 'HM-MET-C45-0001', surum: 5 }),
});

const onayda = (kimlik: string, kod: string, by: number) => ({ ...ornekKayit(kimlik, kod, 'Bekleyen çubuk'), onay: { durum: 'onayda', talep: { by, byAd: 'Biri', t: 1 } } });
const taslak = (kimlik: string, kod: string) => ({ ...ornekKayit(kimlik, kod, 'Taslak çubuk'), onay: { durum: 'taslak' } });
const pasif = (kimlik: string, kod: string) => ({ ...ornekKayit(kimlik, kod, 'Pasif çubuk'), onay: { durum: 'pasif', pasif: { by: 3, byAd: 'Biri', t: 1 } } });
const talepli = (kimlik: string, kod: string, by: number) => ({
  ...ornekKayit(kimlik, kod, 'Talepli çubuk'),
  talep: { id: 't1', durum: 'beklemede', yeni: ornekKayit(kimlik, kod, 'Yeni ad'), farklar: [{ f: 'Ad', a: 'Talepli çubuk', b: 'Yeni ad' }], by, byAd: 'Talep eden', t: 1 },
});

// 3839 a: satır malzemenin kendi sayfasını açar; sayfanın kökü adlı bölgedir.
const sayfa = () => screen.findByRole('region', { name: 'Malzeme sayfası' });
async function kartiAc(kod: string) {
  fireEvent.click(await screen.findByText(kod));
  return sayfa();
}
// Başlıktaki ikincil eylemler "diğer işlemler" menüsündedir (Arayüz notu); menü açılıp öğe adları okunur, Esc ile kapanır.
function menudekiler(): string[] {
  const dugme = screen.queryByRole('button', { name: /diğer işlemler$/ });
  if (!dugme) return [];
  fireEvent.click(dugme);
  const adlar = screen.getAllByRole('menuitem').map((m) => m.textContent?.trim() ?? '');
  fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' });
  return adlar;
}
function menudenSec(ad: string) {
  fireEvent.click(screen.getByRole('button', { name: /diğer işlemler$/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: ad }));
}
// 3881: Excel, CSV ve JSON tek "Dışa aktar" menüsündedir.
function disaAktar(ad: string) {
  fireEvent.click(within(digerAc()).getByRole('button', { name: ad }));
}

let indirilen: Blob[] = [];
// 4520 a: bu bölümler kayıtlı kişisel tercihi (tür ve kategori gruplaması, eski sütunlar) olan kullanıcıyı sınar; tercih korunur.
function eskiTercihler() {
  localStorage.setItem('tmi-malzemeler-katalog-gruplama', JSON.stringify('tur-kategori'));
  localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['guncelleme', 'degisiklik', '+yerlilik']));
}
beforeEach(() => {
  indirilen = [];
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn((b: Blob) => { indirilen.push(b); return 'blob:deneme'; }),
    revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('M2 Katalog: liste ve arama', () => {
  // 4654: Logo araması kendiliğindendir (aşağıda); başlıkta ayrı "Logo'da da ara" düğmesi yoktur.
  test('4715, 5370: üstte yalnız arama, QR, Yeni malzeme ve Toplu ekle; birim ve aktarma "Diğer" içinde; açıklama, kayıt yeri notu ve Logo düğmesi yok', async () => {
    kur(YAZAN);
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    const ust = screen.getByRole('searchbox', { name: 'Katalogda ara' }).closest<HTMLElement>('.tc-mk-ust')!;
    expect(within(ust).getAllByRole('button').map((d) => d.getAttribute('aria-label') ?? d.textContent?.trim())).toEqual(['QR okut', 'Yeni malzeme', 'Toplu ekle']);
    expect(screen.getByText('2 kart', { selector: '.tc-mk-sayac' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Birim sistemi' })).toBeNull();
    const diger = digerAc();
    expect(within(diger).getByRole('group', { name: 'Birim sistemi' })).toBeTruthy();
    expect(within(diger).getByRole('button', { name: 'CSV dışa aktar' })).toBeTruthy();
    expect(screen.queryByText(/Her kayıt kodlu bir katalog kalemine dönüşür/)).toBeNull();
    expect(screen.queryByText('Kartlar CORE veritabanında')).toBeNull();
    expect(screen.queryByRole('button', { name: "Logo'da da ara" })).toBeNull();
    fireEvent.change(within(ust).getByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: 'C45' } });
    await waitFor(() => { expect(screen.getByText('1 / 2 kart')).toBeTruthy(); });
  });

  test('5370: telefonda "Toplu ekle" üst satırda değil "Diğer" panelindedir', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    try {
      kur(YAZAN);
      yeniEkranAc(KOK);
      await screen.findAllByText('HM-MET-C45-0001');
      expect(screen.queryByRole('button', { name: 'Toplu ekle' })).toBeNull();
      expect(within(digerAc()).getByRole('button', { name: 'Toplu ekle' })).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
  });

  test('kartlar listelenir, iptal kart listede yoktur; sayaç kart sayısını yazar', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    expect(await screen.findByText('HM-MET-C45-0001')).toBeTruthy();
    expect(screen.getByText('SF-GEN-00001')).toBeTruthy();
    expect(screen.getAllByText('2 kart').length).toBeGreaterThan(0);
  });

  test('süzgeçler üstte düğme (3840 a), "Diğer" içindeki birim düğmesi listeyi çevirir; liste 50 satırlık sayfalarla (465/3)', async () => {
    kur(YONETICI, kartlar(...Array.from({ length: 55 }, (_, i) => satir(`m${String(i)}`, i + 1, ornekKayit(`m${String(i)}`, `HM-T-${String(i)}`, `Çubuk ${String(i)}`)))));
    yeniEkranAc(KOK);
    expect(await screen.findAllByText(/^HM-T-\d+$/)).toHaveLength(50);
    expect(screen.getByRole('group', { name: 'Süzgeçler' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /süzgeci$/ })).toBeNull();
    digerAc();
    const imp = screen.getByRole('button', { name: 'in, lb' });
    fireEvent.click(imp);
    expect(imp.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText(/ lb$/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'mm, kg' }));
  });

  test('3840 a: Aile düğmesi paneli açar, seçim anında listeyi daraltır, çip çıkar; Esc paneli kapatır, sayı düğmede kalır', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    const grup = screen.getByRole('group', { name: 'Süzgeçler' });
    fireEvent.click(within(grup).getByRole('button', { name: /^Aile/ }));
    const panel = screen.getByRole('dialog', { name: 'Aile / kategori süzgeci' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: /Metal/ }));
    await waitFor(() => expect(screen.queryByText('SF-GEN-00001')).toBeNull());
    expect(screen.getByText('HM-MET-C45-0001')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Metal.*kaldır/ })).toBeTruthy();
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Aile / kategori süzgeci' })).toBeNull();
    expect(within(grup).getByRole('button', { name: /^Aile.*1 seçili/ })).toBeTruthy();
  });

  test('arama kod, ad ve tedarikçide arar; eşleşme yoksa ileti çıkar', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: 'sarf' } });
    expect(screen.queryByText('HM-MET-C45-0001')).toBeNull();
    expect(screen.getByText('SF-GEN-00001')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Katalogda ara' }), { target: { value: 'yok-boyle-bir-sey' } });
    // 4654: metne uyan kart yoksa ileti metni anar ("katalogda yok"); Logo sonucu şeritte ayrıca gelir.
    expect(screen.getByText('"yok-boyle-bir-sey" katalogda yok.')).toBeTruthy();
  });

  // Bölüm geçişi kabuğun şeridindedir (553 1 a); "Yeni kart" maddesinin görünürlüğü şeritte (malzemeler.yaz), burada adresi sınanır.
  test('yazan "Yeni kart" adresinde sihirbazı açar; okuyan açamaz (reddedilen)', async () => {
    kur(YAZAN);
    yeniEkranAc(`${KOK}/yeni`);
    expect(await screen.findByRole('heading', { name: 'Yeni malzeme', level: 1 })).toBeTruthy();
    expect(screen.queryByText('Bu bölümü görme yetkin yok.')).toBeNull();
    cleanup();
    kur(OKUYAN);
    yeniEkranAc(`${KOK}/yeni`);
    expect(await screen.findByText('Bu bölümü görme yetkin yok.')).toBeTruthy();
  });

  test('boş katalog "Katalog boş." der; yazana yeni malzeme düğmesi', async () => {
    kur(YAZAN, kartlar());
    yeniEkranAc(KOK);
    expect(await screen.findByText('Katalog boş.')).toBeTruthy();
    // Üst baştaki düğme (4520 a) ve boş durumun kendi düğmesi.
    expect(screen.getAllByRole('button', { name: 'Yeni malzeme' })).toHaveLength(2);
  });

  test('boş katalogda okuyan "Katalog boş." görür; ne üstte ne boş durumda Yeni malzeme düğmesi var', async () => {
    kur(OKUYAN, kartlar());
    yeniEkranAc(KOK);
    expect(await screen.findByText('Katalog boş.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni malzeme' })).toBeNull();
  });

  test('CSV ve JSON listede görünen kartları prototipin başlıklarıyla indirir', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    disaAktar('CSV dışa aktar');
    const csv = await metni(indirilen[0]!);
    expect(csv.split('\r\n')[0]).toMatch(/^﻿?Tür;Kod;Ad;Aile;Sınıf;Kalite;Standart/);
    expect(csv).toContain('HM-MET-C45-0001');
    expect(csv).not.toMatch(/Fiyat;|Para birimi/);
    disaAktar('JSON dışa aktar');
    // Hammadde `kod`, öteki türler `stok_kodu` taşır (prototipin JSON biçimi).
    const j = JSON.parse(await metni(indirilen[1]!)) as { kod?: string; stok_kodu?: string; onay_durumu: string }[];
    expect(j.map((x) => x.kod ?? x.stok_kodu).sort()).toEqual(['HM-MET-C45-0001', 'SF-GEN-00001']);
    expect(j.every((x) => typeof x.onay_durumu === 'string')).toBe(true);
  });
  test('sunucudan eksik alanla gelen hammadde kartı (opts, dims yok) tamamlanır: CSV iner, pencere açılır', async () => {
    const eksik = ornekKayit('m9', 'HM-EKSIK-1', 'Eksik alanlı çubuk');
    delete eksik['opts']; delete eksik['dims']; delete eksik['ov'];
    kur(YONETICI, kartlar(satir('m9', 1, eksik)));
    yeniEkranAc(KOK);
    await screen.findByText('HM-EKSIK-1');
    disaAktar('CSV dışa aktar');
    expect(await metni(indirilen[0]!)).toContain('HM-EKSIK-1');
    expect(await kartiAc('HM-EKSIK-1')).toBeTruthy();
  });
});

describe('M2 Katalog: malzeme sayfası ve yetki', () => {
  test('satıra dokununca malzeme sayfası açılır; yönetici bütün eylemleri görür (izinli)', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-MET-C45-0001'));
    expect(screen.getByTestId('adres').textContent).toMatch(/^\/malzemeler\/kart\/./);
    expect(p.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    // 4520 a: malzeme şablonu yok, "Şablon yap" kalktı. 5369: Kopyala ve Pasife al menüdedir.
    expect(p.queryByRole('button', { name: 'Kopyala' })).toBeNull();
    expect(menudekiler()).toEqual(['Kopyala', "Etiket Merkezi'nde bas", 'Saha görünümü', 'Pasife al', 'Sil']);
  });

  test('Sil yazana her durumdaki kartta görünür (2114-1 a); kullanımı ve kimin sileceğini sunucu denetler', async () => {
    const satirlar = [
      satir('m1', 1, taslak('m1', 'HM-T')), satir('m2', 2, ornekKayit('m2', 'HM-AK', 'Aktif çubuk')),
      satir('m3', 3, onayda('m3', 'HM-O', 3)), satir('m4', 4, pasif('m4', 'HM-P')),
    ];
    for (const [kimlik, gorunur] of [['m1', true], ['m2', true], ['m3', true], ['m4', true]] as const) {
      cleanup();
      kur(YONETICI, kartlar(...satirlar));
      yeniEkranAc(`${KOK}?kart=${kimlik}`);
      await sayfa();
      expect(menudekiler().includes('Sil'), kimlik).toBe(gorunur);
    }
  });

  test('e-postadaki Onayla kartı açıp düğmeyi gösterir, odak vermez (tek Enter onaylamasın); Reddet gerekçe düğmesine odaklanır; onay kendiliğinden verilmez (3431 a)', async () => {
    const kaydir = vi.fn();
    Element.prototype.scrollIntoView = kaydir;
    try {
      for (const [eylem, ad] of [['onayla', 'Onayla'], ['reddet', 'Reddet']] as const) {
        cleanup();
        const istekler = kur(YONETICI, kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))));
        yeniEkranAc(`${KOK}?kart=m1&eylem=${eylem}`);
        const dugme = within(await sayfa()).getByRole('button', { name: ad });
        if (eylem === 'onayla') {
          await waitFor(() => { expect(kaydir.mock.contexts).toContain(dugme); });
          expect(document.activeElement).not.toBe(dugme);
        } else await waitFor(() => { expect(document.activeElement).toBe(dugme); });
        await waitFor(() => { expect(screen.getByTestId('arama').textContent).toBe(''); });
        expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/m1');
        expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
      }
    } finally { Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); }
  });

  test('kart numarasıyla gelen bağlantı kartın sayfasını açar; numara tam eşleşir, bilinmeyen numarada katalog kalır ve söyler', async () => {
    kur(OKUYAN, kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3)), satir('m2', 12, onayda('m2', 'HM-B', 3))));
    yeniEkranAc(`${KOK}?no=12`);
    await sayfa();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/kart/m2');
    expect(screen.getByTestId('arama').textContent).toBe('');
    cleanup();
    yeniEkranAc(`${KOK}?no=12&sekme=dosyalar`);
    await sayfa();
    expect([screen.getByTestId('adres').textContent, screen.getByTestId('arama').textContent]).toEqual(['/malzemeler/kart/m2', '?sekme=dosyalar']);
    cleanup();
    kur(OKUYAN, kartlar(satir('m2', 12, onayda('m2', 'HM-B', 3))));
    yeniEkranAc(`${KOK}?no=1`);
    await screen.findByText('HM-B');
    expect(screen.getByText(/malzeme kartı bulunamadı/)).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/malzemeler');
  });

  test('okuyan yalnız görür: düzenleme, kopya, silme ve onay düğmesi yok (reddedilen)', async () => {
    kur(OKUYAN, kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))));
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-A'));
    for (const ad of ['Düzenle', 'Onayla', 'Kopyala']) expect(p.queryByRole('button', { name: ad })).toBeNull();
    expect(menudekiler()).toEqual(['Saha görünümü']);
    // 1288: yerel etiket baskısı yok; Etiket Merkezi'ni açamayan etiket basamaz.
    expect(p.queryByRole('button', { name: 'Etiket' })).toBeNull();
  });

  test('onay yetkisi olmayan yazan onay bekleyen kartta ileti görür; Sil görünür, sunucu yalnız kendi açtığını siler', async () => {
    kur(YAZAN, kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))));
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-A'));
    expect(p.getByText('Onay ana veri sorumlusu ya da yöneticidedir.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(menudekiler()).toContain('Sil');
  });

  test('MLZ-5 a: onaya gönderen yazan kartı onaydan geri çeker; başkasının kartında ve onaylanmış kartta düğme yok', async () => {
    const onaylanmis = { ...onayda('m3', 'HM-C', YAZAN.id), onay: { durum: 'onayda', talep: { by: YAZAN.id, byAd: 'Ben', t: 1 }, onay: { by: 3, byAd: 'Biri', t: 1 } } };
    for (const [kimlik, kayit] of [['m2', onayda('m2', 'HM-B', 3)], ['m3', onaylanmis]] as const) {
      cleanup();
      kur(YAZAN, kartlar(satir(kimlik, 1, kayit)));
      yeniEkranAc(`${KOK}?kart=${kimlik}`);
      expect(within(await sayfa()).queryByRole('button', { name: 'Onaydan geri çek' }), kimlik).toBeNull();
    }
    cleanup();
    const istekler = kur(YAZAN, {
      ...kartlar(satir('m1', 1, onayda('m1', 'HM-A', YAZAN.id))),
      'POST /malzeme-katalogu-kartlari/m1/kaydet': () => json(200, { id: 'm1', stok_kodu: 'HM-A', surum: 2 }),
    });
    yeniEkranAc(`${KOK}?kart=m1`);
    fireEvent.click(within(await sayfa()).getByRole('button', { name: 'Onaydan geri çek' }));
    await waitFor(() => expect(istekler.some((i) => i.yontem === 'POST')).toBe(true));
    const govde = istekler.find((i) => i.yontem === 'POST')!.govde as { kayit: { onay: { durum: string; red: { geri?: boolean } } }; ozet: { onay_durumu: string } };
    expect(govde.kayit.onay.durum).toBe('taslak');
    expect(govde.kayit.onay.red.geri).toBe(true);
    expect(govde.ozet.onay_durumu).toBe('taslak');
  });

  test('sorumlu onaylar: kart aktif durumla ve özetle kaydet ucuna gider', async () => {
    const istekler = kur(SORUMLU, {
      ...kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))),
      'POST /malzeme-katalogu-kartlari/m1/kaydet': () => json(200, { id: 'm1', stok_kodu: 'HM-A', surum: 2 }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-A'));
    fireEvent.click(p.getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-katalogu-kartlari/m1/kaydet')).toBe(true));
    const g = istekler.find((i) => i.yol === '/malzeme-katalogu-kartlari/m1/kaydet')!.govde as { kayit: Kayit; ozet: Kayit; surum: number };
    expect((g.kayit['onay'] as { durum: string }).durum).toBe('aktif');
    expect(g.ozet['onay_durumu']).toBe('aktif');
    expect(g.surum).toBe(1);
  });

  test('red nedeni zorunludur; nedenle reddedilen kart taslağa döner', async () => {
    const istekler = kur(SORUMLU, {
      ...kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))),
      'POST /malzeme-katalogu-kartlari/m1/kaydet': () => json(200, { id: 'm1', stok_kodu: 'HM-A', surum: 2 }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-A'));
    fireEvent.click(p.getByRole('button', { name: 'Reddet' }));
    fireEvent.click(p.getAllByRole('button', { name: 'Reddet' }).at(-1)!);
    expect(p.getByText('Red nedenini yaz.')).toBeTruthy();
    fireEvent.change(p.getByLabelText(/Red nedeni/), { target: { value: 'ölçü yanlış' } });
    fireEvent.click(p.getAllByRole('button', { name: 'Reddet' }).at(-1)!);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-katalogu-kartlari/m1/kaydet')).toBe(true));
    const g = istekler.find((i) => i.yol === '/malzeme-katalogu-kartlari/m1/kaydet')!.govde as { kayit: { onay: { durum: string; red: { neden: string } } } };
    expect(g.kayit.onay.durum).toBe('taslak');
    expect(g.kayit.onay.red.neden).toBe('ölçü yanlış');
  });

  test('dört göz: kartı gönderen sorumlu kendi kartını onaylayamaz', async () => {
    kur(SORUMLU, {
      ...kartlar(satir('m1', 1, onayda('m1', 'HM-A', SORUMLU.id))),
      'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, dortGoz: true, rol: 'sorumlu' }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-A'));
    expect(p.getByText('Kendi gönderdiğin kartı onaylayamazsın.')).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  test('291: pasif kart onay yetkisi olmayana Düzenle göstermez; onay yetkilisine gösterir', async () => {
    // Pasif kart listede varsayılan olarak gizlidir (prototip); sayfa derin bağlantıyla açılır.
    kur(YAZAN, kartlar(satir('m1', 1, pasif('m1', 'HM-P'))));
    yeniEkranAc(`${KOK}/kart/m1`);
    let p = within(await sayfa());
    expect(p.queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(menudekiler()).toContain('Kopyala');
    cleanup();
    kur(YONETICI, kartlar(satir('m1', 1, pasif('m1', 'HM-P'))));
    yeniEkranAc(`${KOK}/kart/m1`);
    p = within(await sayfa());
    expect(p.getByRole('button', { name: 'Düzenle' })).toBeTruthy();
    // Onay akışı açıkken (varsayılan) pasiften dönen kart onaya gider; düğme bunu söyler.
    expect(p.getByRole('button', { name: 'Yeniden onaya gönder' })).toBeTruthy();
    expect(p.queryByRole('button', { name: 'Yeniden aktifleştir' })).toBeNull();
  });

  test('talep farkı ham alan yolunu okunur adla gösterir; bayrak Evet/Hayır, bilinmeyen yol olduğu gibi kalır, satır atlanmaz', async () => {
    const x = talepli('m1', 'HM-T', YAZAN.id);
    x.talep.farklar = [
      { f: 'com.ad', a: 'Eski', b: 'Yeni' }, { f: 'com.ac1', a: 'a', b: 'b' }, { f: 'kodManual', a: 'false', b: 'true' },
      { f: 'grade', a: 'C45', b: 'S355' }, { f: 'bilinmeyen.yol', a: '1', b: '2' },
    ];
    kur(YONETICI, kartlar(satir('m1', 1, x)));
    yeniEkranAc(`${KOK}?kart=m1`);
    const tablo = within(within(await sayfa()).getByRole('region', { name: 'Değişiklik talebi' }));
    const satirlar = tablo.getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent));
    expect(satirlar).toEqual([
      ['Ad', 'Eski', 'Yeni'], ['Açıklama 1', 'a', 'b'], ['Kod elle girildi', 'Hayır', 'Evet'], ['Kalite', 'C45', 'S355'], ['bilinmeyen.yol', '1', '2'],
    ]);
  });

  test('290: "Talebi geri çek" talebin sahibine ve onay yetkilisine görünür, başka yazara görünmez', async () => {
    const kart = kartlar(satir('m1', 1, talepli('m1', 'HM-T', YAZAN.id)));
    kur(YAZAN, kart);
    yeniEkranAc(KOK);
    expect(within(await kartiAc('HM-T')).getByRole('button', { name: 'Talebi geri çek' })).toBeTruthy();
    cleanup();
    kur({ ...YAZAN, id: 99 }, kart);
    yeniEkranAc(KOK);
    expect(within(await kartiAc('HM-T')).queryByRole('button', { name: 'Talebi geri çek' })).toBeNull();
    cleanup();
    kur(SORUMLU, kart);
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-T'));
    expect(p.getByRole('button', { name: 'Talebi geri çek' })).toBeTruthy();
    expect(p.getByRole('button', { name: 'Değişikliği onayla' })).toBeTruthy();
  });


  test('Sil onay sorar; onaylanınca iptal ucuna gider ve kataloga dönülür', async () => {
    const istekler = kur(YONETICI, { ...kartlar(satir('m1', 1, taslak('m1', 'HM-T'))), 'POST /malzeme-katalogu-kartlari/m1/iptal': () => json(200, {}) });
    yeniEkranAc(KOK);
    await kartiAc('HM-T');
    menudenSec('Sil');
    const soru = await screen.findByRole('dialog', { name: /silinsin mi/ });
    // Kart 3084: Logo'da kullanım dışı bırakma kendi ayarına bağlı (3073); pencere ikisini de anar.
    expect(within(soru).getByText(/Logo bağlantısı ya da "Logo: silinen kartı Logo'da kullanım dışı bırakma" ayarı kapalıyken silinmez\./)).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/malzeme-katalogu-kartlari/m1/iptal')).toBe(true));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe(KOK); });
  });

  test('kullanılan kartın silme reddi bildirimde görünür; sayfa açık kalır', async () => {
    kur(YONETICI, {
      ...kartlar(satir('m1', 1, ornekKayit('m1', 'HM-AK', 'Aktif çubuk'))),
      'POST /malzeme-katalogu-kartlari/m1/iptal': () => json(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'Kart başka kayıtlarda kullanılıyor; silinemez, pasife alın.' }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-AK'));
    menudenSec('Sil');
    const soru = await screen.findByRole('dialog', { name: /silinsin mi/ });
    fireEvent.click(within(soru).getByRole('button', { name: 'Sil' }));
    expect(await screen.findByText('Kart başka kayıtlarda kullanılıyor; silinemez, pasife alın.')).toBeTruthy();
    expect(p.getByText('Aktif çubuk', { exact: false })).toBeTruthy();
  });

  test('4359: ret ayrıntısı varsa "silinemez" penceresi kullanıldığı yerleri bağlantıyla listeler; Tamam sayfaya döner', async () => {
    const mesaj = 'Kart başka kayıtlarda kullanılıyor. Kullanıldığı yerler: 1 rota (ORN-R-1), 2 üretim emri (yetkiniz dışında). Silinemez, pasife alın.';
    kur(YONETICI, {
      ...kartlar(satir('m1', 1, ornekKayit('m1', 'HM-AK', 'Aktif çubuk'))),
      'POST /malzeme-katalogu-kartlari/m1/iptal': () => json(409, { kod: 'BAGIMLI_KAYIT', mesaj, ayrinti: {
        kullanim: [{ tur: 'rota', adet: 1, yetkisiz: false, ornekler: [{ etiket: 'ORN-R-1', yol: '/rota/ORN-R-1' }] }, { tur: 'üretim emri', adet: 2, yetkisiz: true, ornekler: [] }],
        diger: null,
      } }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HM-AK'));
    menudenSec('Sil');
    fireEvent.click(within(await screen.findByRole('dialog', { name: /silinsin mi/ })).getByRole('button', { name: 'Sil' }));
    const pencere = await screen.findByRole('dialog', { name: 'HM-AK silinemez' });
    expect(within(pencere).getByRole('link', { name: 'ORN-R-1' }).getAttribute('href')).toBe('/rota/ORN-R-1');
    expect(within(pencere).getByText('(yetkiniz dışında)', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /silinsin mi/ })).toBeNull();
    expect(screen.queryByText(mesaj), 'pencere varken ileti bildirimde tekrarlanmaz').toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamam' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'HM-AK silinemez' })).toBeNull(); });
    expect(p.getByText('Aktif çubuk', { exact: false })).toBeTruthy();
  });

  test('sunucunun ret iletisi olduğu gibi gösterilir', async () => {
    kur(SORUMLU, {
      ...kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3))),
      'POST /malzeme-katalogu-kartlari/m1/kaydet': () => json(409, { kod: 'CAKISMA', mesaj: 'Kart arada değişti.' }),
    });
    yeniEkranAc(KOK);
    fireEvent.click(within(await kartiAc('HM-A')).getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText('Kart arada değişti.')).toBeTruthy();
  });
});

describe('M2 Katalog: etiket, saha ve seçim', () => {
  test('hizmet kartına etiket basılmaz: malzeme sayfasında ve saha görünümünde Etiket yok', async () => {
    kur(YONETICI, kartlar(satir('h1', 1, ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'))));
    yeniEkranAc(KOK);
    const p = within(await kartiAc('HZ-ISL-00001'));
    expect(p.queryByRole('button', { name: 'Etiket' })).toBeNull();
    expect(menudekiler()).not.toContain("Etiket Merkezi'nde bas");
    menudenSec('Saha görünümü');
    const s = within(await screen.findByRole('dialog'));
    expect(s.getByRole('button', { name: 'Tam föy' })).toBeTruthy();
    expect(s.queryByRole('button', { name: 'Etiket' })).toBeNull();
  });

  test('yalnız hizmet seçilip etiket istenince ileti çıkar, pencere açılmaz', async () => {
    kur(YONETICI, kartlar(satir('h1', 1, ornekKayit('h1', 'HZ-ISL-00001', 'Örnek hizmet', 'hizmet'))));
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HZ-ISL-00001 seç' }));
    fireEvent.click(screen.getByRole('button', { name: "Etiket Merkezi'nde bas" }));
    expect(await screen.findByText('Hizmet kartına etiket basılmaz.')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe(KOK);
  });

  test("1288: seçili kartların etiketi Etiket Merkezi'nde basılır; merkezi açamayana seçim düğmesi yok", async () => {
    kur(SORUMLU);
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-MET-C45-0001 seç' }));
    expect(screen.queryByRole('button', { name: "Etiket Merkezi'nde bas" })).toBeNull();
    cleanup();
    kur(YONETICI);
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-MET-C45-0001 seç' }));
    fireEvent.click(screen.getByRole('button', { name: "Etiket Merkezi'nde bas" }));
    expect(await screen.findByText('Başka sayfa')).toBeTruthy();
    expect(screen.getByTestId('adres').textContent).toBe('/etiket-merkezi');
  });

  test("Etiket Merkezi'nde bas yalnız merkezi açabilene; tıklanınca kartın no'suyla merkeze gider", async () => {
    kur(SORUMLU);
    yeniEkranAc(KOK);
    await kartiAc('HM-MET-C45-0001');
    expect(menudekiler()).not.toContain("Etiket Merkezi'nde bas");
    cleanup();
    kur(YONETICI);
    yeniEkranAc(KOK);
    await kartiAc('HM-MET-C45-0001');
    menudenSec("Etiket Merkezi'nde bas");
    expect(await screen.findByText('Başka sayfa')).toBeTruthy();
  });

  test('seçim: 2-4 kartta karşılaştırma açılır; toplu onay yalnız onaylanabilir kart sayısını yazar', async () => {
    kur(SORUMLU, kartlar(
      satir('m1', 1, onayda('m1', 'HM-A', 3)), satir('m2', 2, ornekKayit('m2', 'HM-B', 'Aktif çubuk')),
    ));
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-A seç' }));
    expect(screen.getByText('1 kayıt seçili')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Karşılaştır' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'HM-B seç' }));
    expect(screen.getByRole('button', { name: 'Seçilenleri onayla (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karşılaştır' }));
    expect(await screen.findByRole('dialog', { name: 'Karşılaştırma' })).toBeTruthy();
  });

  test('5370: seçimde yalnız taslaklar topluca onaya gider, gitmeyen seçili kalır; okuyanda ve onay akışı kapalıyken düğme yok; e-posta bağlantısı onay bekleyenleri açar', async () => {
    const taslak = (id: string, kod: string) => { const k = ornekKayit(id, kod, `Taslak ${id}`); return { ...k, onay: { durum: 'taslak' } }; };
    const liste = kartlar(satir('m1', 1, taslak('m1', 'HM-A')), satir('m2', 2, taslak('m2', 'HM-B')), satir('m3', 3, onayda('m3', 'HM-C', 3)));
    const gonderimler: { kimlik: string }[][] = [];
    kur(YAZAN, { ...liste, 'POST /malzeme-katalogu-kartlari/onaya-gonder': (g) => {
      gonderimler.push((g as { kartlar: { kimlik: string }[] }).kartlar);
      return json(200, { kartlar: [{ kimlik: 'm1', stok_kodu: 'HM-A', gonderildi: true, neden: null }, { kimlik: 'm2', stok_kodu: 'HM-B', gonderildi: false, neden: 'Kart zaten onaylı.' }] });
    } });
    yeniEkranAc(KOK);
    for (const kod of ['HM-A', 'HM-B', 'HM-C']) fireEvent.click(await screen.findByRole('checkbox', { name: `${kod} seç` }));
    fireEvent.click(screen.getByRole('button', { name: 'Onaya gönder (2)' }));
    expect(await screen.findByText('1 kart onaya gönderildi.')).toBeTruthy();
    expect(screen.getByText('1 kart gönderilemedi. HM-B: Kart zaten onaylı.')).toBeTruthy();
    expect(gonderimler.map((l) => l.map((k) => k.kimlik))).toEqual([['m1', 'm2']]);
    expect(screen.getByText('1 kayıt seçili')).toBeTruthy();
    cleanup();
    kur(OKUYAN, liste);
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-A seç' }));
    expect(screen.queryByRole('button', { name: /Onaya gönder/ })).toBeNull();
    cleanup();
    kur(YAZAN, { ...liste, 'GET /malzeme-katalogu-ayarlari': () => json(200, { ...ORNEK_AYAR, genel: { ...ORNEK_AYAR.genel, onayAkisi: false } }) });
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-A seç' }));
    expect(screen.queryByRole('button', { name: /Onaya gönder/ })).toBeNull();
    cleanup();
    kur(YONETICI, liste);
    yeniEkranAc(`${KOK}?onay=bekleyen`);
    expect(await screen.findByText('1 / 3 kart')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'HM-C seç' })).toBeTruthy();
  });

  test('4364: tek kart seçiliyken Kopyala kopya açılışına gider; iki seçimde ve okuyanda yok', async () => {
    const liste = kartlar(satir('m1', 1, onayda('m1', 'HM-A', 3)), satir('m2', 2, ornekKayit('m2', 'HM-B', 'Aktif çubuk')));
    kur(OKUYAN, liste);
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-A seç' }));
    expect(screen.queryByRole('button', { name: 'Kopyala' })).toBeNull();
    cleanup();
    kur(YAZAN, liste);
    yeniEkranAc(KOK);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'HM-A seç' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'HM-B seç' }));
    expect(screen.queryByRole('button', { name: 'Kopyala' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'HM-B seç' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala' }));
    // Kopya kimliği adresin sorgusundadır (test adresi yalnız yolu gösterir); kopya açılışı YeniKart testinde.
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/malzemeler/yeni'); });
  });

  test('QR okut: kodla aranan kart saha görünümünde açılır; eşleşmeyen kod ileti verir', async () => {
    kur(YONETICI);
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    fireEvent.click(screen.getByRole('button', { name: 'QR okut' }));
    const qr = within(await screen.findByRole('dialog', { name: 'QR okut' }));
    fireEvent.change(qr.getByLabelText('Kod'), { target: { value: 'YOK-000' } });
    fireEvent.click(qr.getByRole('button', { name: 'Bul' }));
    expect(await qr.findByText(/Bu QR bir kartla eşleşmedi/)).toBeTruthy();
    fireEvent.change(qr.getByLabelText('Kod'), { target: { value: 'HM-MET-C45-0001' } });
    fireEvent.click(qr.getByRole('button', { name: 'Bul' }));
    expect(await screen.findByRole('button', { name: 'Tam föy' })).toBeTruthy();
  });
});

describe('M2 Katalog: kayıt yanıtı', () => {
  test('kaydet yanıtı örnek kimlikle eşleşir (test ortamı)', () => {
    expect(Object.keys(kaydetYanit())).toEqual(['POST /malzeme-katalogu-kartlari/mornek1/kaydet']);
  });
});

describe('688: çizim merkezinin resmi katalogda', () => {
  // Sıralama tercihi başka testten kalırsa liste tür grubuyla dizilmez ve resim isteği sırası değişir (4185).
  beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); eskiTercihler(); });
  const ym = (kimlik: string, kod: string) => ({
    ...ornekKayit(kimlik, kod, 'Deneme braket', 'yarimamul'), fam: null, cls: null, grade: null, form: null, dims: {},
    g: { ad: 'Deneme braket', tip: 'Talaşlı işlenmiş parça', resim: 'TR-1', rev: 'A' },
  });

  test('liste küçük resmi görünen bütün kartlar için tek istekte ister (2872-1 a); hammaddede de küçük resim çizilir', async () => {
    resimIstekleri.length = 0;
    kur(OKUYAN, kartlar(satir('mym', 21, ym('mym', 'YM-DNM-00021')), satir('mhm', 22, ornekKayit('mhm', 'HM-DNM-00022', 'Çubuk'))));
    yeniEkranAc(KOK);
    await screen.findByText('YM-DNM-00021');
    // 3275 a: liste tür grubuyla dizilir; hammadde grubu yarı mamulden önce gelir.
    expect(resimIstekleri.at(-1)).toEqual([22, 21]);
    expect(screen.getAllByTestId('kucuk-resim').map((e) => [e.textContent, e.dataset['uyum']])).toEqual([['HM-DNM-00022 Çubuk', 'false'], ['YM-DNM-00021 Deneme braket', 'false']]);
  });

  // 4520 a: resim paneli malzeme sayfasının Dosyalar sekmesindedir.
  test('Dosyalar sekmesinde panel kart no ile açılır, hammaddede de (2872-1 a; okuyan da görür, yazmayı panel denetler)', async () => {
    kur(OKUYAN, kartlar(satir('mym', 21, ym('mym', 'YM-DNM-00021')), satir('mhm', 22, ornekKayit('mhm', 'HM-DNM-00022', 'Çubuk'))));
    yeniEkranAc(KOK);
    const pencere = await kartiAc('YM-DNM-00021');
    fireEvent.click(within(pencere).getByRole('tab', { name: 'Dosyalar' }));
    expect(within(pencere).getByTestId('resim-paneli').textContent).toBe('21');
    cleanup();
    vi.unstubAllGlobals();
    kur(OKUYAN, kartlar(satir('mym', 21, ym('mym', 'YM-DNM-00021')), satir('mhm', 22, ornekKayit('mhm', 'HM-DNM-00022', 'Çubuk'))));
    yeniEkranAc(KOK);
    const ikinci = await kartiAc('HM-DNM-00022');
    fireEvent.click(within(ikinci).getByRole('tab', { name: 'Dosyalar' }));
    expect(within(ikinci).getByTestId('resim-paneli').textContent).toBe('22');
  });
});

// 4520 a: tercihi olmayan kullanıcı düz listeyi ve altı sütunu görür; kod hücresinde tek tür rozeti, şerit ve tür simgesi yok.
describe('4520 a: sade katalog tablosu', () => {
  beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); });
  afterEach(() => { resimsizler.clear(); });
  const ym = (kimlik: string, kod: string) => ({ ...ornekKayit(kimlik, kod, 'Deneme braket', 'yarimamul'), g: { ad: 'Deneme braket', tip: 'Talaşlı işlenmiş parça', resim: 'TR-1', rev: 'A' } });
  const liste = () => kartlar(
    satir('m1', 1, ornekKayit('m1', 'HM-SDE-00001', 'Birinci çubuk')),
    satir('m2', 2, ornekKayit('m2', 'SF-SDE-00002', 'Birinci sarf', 'sarf')),
    satir('y1', 3, ym('y1', 'YM-SDE-00003')),
  );
  const tablo = () => screen.getByRole('table', { name: 'Malzeme kataloğu' });
  const GORUNEN = ['Malzeme kodu', 'Malzeme adı', 'Kalite', 'Ölçü', 'Onay'];
  // 4715: Form adda yazılıdır; stok sütununun yeri ondan gelir.
  const GIZLI = ['Form', 'Teknik resim', 'Revizyon', 'Müşteri parça no', 'Yerlilik', 'ERP kodu', 'Tür', 'Aile', 'Sınıf', 'Birim ağırlık', 'Metre / m² ağırlığı', 'Stok birimi', 'Tedarikçi', 'Logo'];

  test('tercih yoksa düz liste: grup başlığı yok, Grupla "Yok"; görünen sütunlar sırayla kod, ad, onay, kalite, ölçü', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-SDE-00001');
    expect((within(digerAc()).getByRole('combobox', { name: 'Grupla' }) as HTMLSelectElement).value).toBe('yok');
    expect(within(tablo()).queryByRole('button', { name: /Hammadde\s*\d/ })).toBeNull();
    expect(within(tablo()).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent?.trim()).filter((ad) => GORUNEN.includes(ad ?? ''))).toEqual(GORUNEN);
    for (const ad of GORUNEN) expect(within(tablo()).getByRole('columnheader', { name: ad })).toBeTruthy();
    for (const ad of GIZLI) expect(within(tablo()).queryByRole('columnheader', { name: ad })).toBeNull();
  });

  test('5047: açan ve düzenleyen varsayılan görünür, bilgi sütunlarının arkasındadır; başlıktan son dokunulana göre sıralanır', async () => {
    const izli = (kimlik: string, no: number, kod: string, acilis: string, duzenleme: string | null) => ({
      ...satir(kimlik, no, ornekKayit(kimlik, kod, `Deneme ${kimlik}`)),
      iz: { acan: { ad: 'ORN Açan', zaman: acilis }, duzenleyen: duzenleme === null ? null : { ad: 'ORN Düzenleyen', zaman: duzenleme } },
    });
    kur(OKUYAN, kartlar(izli('m1', 1, 'HM-IZ-00001', '2026-10-01T09:00:00+03:00', '2026-10-20T09:00:00+03:00'), izli('m2', 2, 'HM-IZ-00002', '2026-10-10T09:00:00+03:00', null)));
    yeniEkranAc(KOK);
    await screen.findByText('HM-IZ-00001');
    expect(within(tablo()).getByTitle('Düzenleyen: ORN Düzenleyen, 20.10.2026 09:00')).toBeTruthy();
    const adlar = within(tablo()).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent?.trim());
    expect(adlar.slice(-3)).toEqual(['Açan / düzenleyen', 'Onay', 'Onaylayan']);
    const kodlar = () => [...tablo().querySelectorAll('tbody .tc-tk-kod')].map((h) => h.textContent);
    fireEvent.click(within(tablo()).getByRole('button', { name: /^Açan \/ düzenleyen(?! sütunu)/ }));
    expect(kodlar()).toEqual(['HM-IZ-00002', 'HM-IZ-00001']);
  });

  test('5047: Onaylayan ada göre iki yönde sıralanır, onaysız kart hep sondadır', async () => {
    const onayli = (kimlik: string, no: number, kod: string, ad: string | null) => ({
      ...satir(kimlik, no, ornekKayit(kimlik, kod, `Deneme ${kimlik}`)), onaylar: ad === null ? [] : [{ ad, zaman: '2026-10-20T09:00:00+03:00', vekaleten: null, ne: null }],
    });
    kur(OKUYAN, kartlar(onayli('m1', 1, 'HM-ON-00001', null), onayli('m2', 2, 'HM-ON-00002', 'ORN Zeki'), onayli('m3', 3, 'HM-ON-00003', 'ORN Ali')));
    yeniEkranAc(KOK);
    await screen.findByText('HM-ON-00001');
    const kodlar = () => [...tablo().querySelectorAll('tbody .tc-tk-kod')].map((h) => h.textContent);
    const baslik = () => within(tablo()).getByRole('button', { name: /^Onaylayan(?! sütunu)/ });
    fireEvent.click(baslik());
    expect(kodlar()).toEqual(['HM-ON-00003', 'HM-ON-00002', 'HM-ON-00001']);
    fireEvent.click(baslik());
    expect(kodlar()).toEqual(['HM-ON-00002', 'HM-ON-00003', 'HM-ON-00001']);
    expect(within(tablo()).getByText('ORN Zeki')).toBeTruthy();
  });

  test('kayıtlı kişisel gruplama ve sütun tercihi korunur', async () => {
    eskiTercihler();
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-SDE-00001');
    expect(within(tablo()).getByRole('button', { name: /Hammadde\s*1/ })).toBeTruthy();
    expect(within(tablo()).getByRole('columnheader', { name: 'Logo' })).toBeTruthy();
    expect(within(tablo()).getByRole('columnheader', { name: 'Tür' })).toBeTruthy();
  });

  test('kod hücresinde tek tür rozeti; renk şeridi yok; resmi olmayan kartta tür simgesi yerine boşluk da yok', async () => {
    resimsizler.add(1).add(2);
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-SDE-00001');
    expect(tablo().querySelectorAll('.tc-mk-serit')).toHaveLength(0);
    for (const kod of ['HM-SDE-00001', 'SF-SDE-00002', 'YM-SDE-00003']) {
      const hucre = within(tablo()).getByText(kod).closest('td')!;
      expect(hucre.querySelectorAll('.tc-tk-kod')).toHaveLength(1);
    }
    for (const kod of ['HM-SDE-00001', 'SF-SDE-00002']) {
      const hucre = within(tablo()).getByText(kod).closest('td')!;
      expect(hucre.querySelector('.tc-mk-resim')).toBeNull();
      expect(hucre.querySelector('svg')).toBeNull();
    }
    expect(screen.getAllByTestId('kucuk-resim').map((e) => e.textContent)).toEqual(['YM-SDE-00003 Deneme braket']);
  });
});

describe('3275 a: katalog gruplu tablo', () => {
  beforeEach(() => { try { localStorage.clear(); eskiTercihler(); } catch { /* depo kapalı */ } });
  const dort = () => kartlar(
    satir('m1', 1, ornekKayit('m1', 'HM-DNM-00001', 'Birinci çubuk')),
    satir('m2', 2, ornekKayit('m2', 'SF-DNM-00002', 'Birinci sarf', 'sarf')),
    satir('m3', 3, { ...ornekKayit('m3', 'HM-DNM-00003', 'Plastik çubuk'), fam: 'plastik' }),
    satir('m4', 4, ornekKayit('m4', 'HM-DNM-00004', 'İkinci çubuk')),
  );

  test('tür ve kategori başlıkları süzülmüş toplamla görünür; başlık katlanır', async () => {
    kur(OKUYAN, dort());
    yeniEkranAc(KOK);
    await screen.findByText('HM-DNM-00001');
    const tablo = screen.getByRole('table', { name: 'Malzeme kataloğu' });
    const hm = within(tablo).getByRole('button', { name: /Hammadde\s*3/ });
    expect(within(tablo).getByRole('button', { name: /Metal\s*2/ })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Kalite' })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Sınıf' })).toBeTruthy();
    fireEvent.click(hm);
    expect(hm.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('HM-DNM-00001')).toBeNull();
    expect(screen.getByText('SF-DNM-00002')).toBeTruthy();
  });

  test('grup kutusu grubun bütün kartlarını seçer', async () => {
    kur(OKUYAN, dort());
    yeniEkranAc(KOK);
    await screen.findByText('HM-DNM-00001');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Grubu seç: Metal' }));
    expect(screen.getByText('2 kayıt seçili')).toBeTruthy();
  });

  test('gruplama kapatılınca başlık kalmaz, tür satırda yazılır; seçim kalıcıdır', async () => {
    kur(OKUYAN, dort());
    yeniEkranAc(KOK);
    await screen.findByText('HM-DNM-00001');
    digerAc();
    fireEvent.change(screen.getByRole('combobox', { name: 'Grupla' }), { target: { value: 'yok' } });
    expect(screen.queryByRole('button', { name: /Hammadde\s*3/ })).toBeNull();
    expect(screen.getAllByText('Hammadde').length).toBeGreaterThan(0);
    expect(localStorage.getItem('tmi-malzemeler-katalog-gruplama')).toBe('"yok"');
  });

  test('Sütunlar seçimi sütunu gizler; Güncelleme varsayılan gizli, Logo varsayılan açıktır (3344 b)', async () => {
    kur(OKUYAN, dort());
    yeniEkranAc(KOK);
    await screen.findByText('HM-DNM-00001');
    expect(within(screen.getByRole('table', { name: 'Malzeme kataloğu' })).getByRole('columnheader', { name: 'Logo' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Onay' })).toBeNull();
    expect(within(screen.getByRole('table', { name: 'Malzeme kataloğu' })).queryByRole('columnheader', { name: /Güncelleme/ })).toBeNull();
    digerAc();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Onay' }));
    expect(within(screen.getByRole('table', { name: 'Malzeme kataloğu' })).queryByRole('columnheader', { name: 'Onay' })).toBeNull();
  });
});

describe('3344 Katalog: Logo rozeti', () => {
  beforeEach(() => { localStorage.clear(); eskiTercihler(); });
  afterEach(() => { localStorage.clear(); });
  const rozet = (): Record<string, Yanit> => ({
    'GET /logo/belge-durumlari': () => json(200, { durumlar: [
      { id: 1, durum: 'logoda', kayitNo: '4211', neden: null },
      { id: 2, durum: 'durdu', kayitNo: null, neden: 'Birim Logo\'da yok' },
    ] }),
  });

  test('görünen sayfanın kartları tek istekle sorulur; sütun durumu ve nedeni yazar', async () => {
    const istekler = kur(YONETICI, rozet());
    yeniEkranAc(KOK);
    const tablo = within(await screen.findByRole('table', { name: 'Malzeme kataloğu' }));
    expect(await tablo.findByText('Logo\'da')).toBeTruthy();
    expect(tablo.getByText('Durdu')).toBeTruthy();
    // 4468: neden hücrede yazılmaz, rozete basınca açılır.
    expect(tablo.queryByText('Birim Logo\'da yok')).toBeNull();
    fireEvent.click(tablo.getByRole('button', { name: /Durdu\. .*ayrıntı/ }));
    expect((await screen.findByRole('dialog', { name: 'Logo durumu' })).textContent).toContain('Birim Logo\'da yok');
    const sorular = istekler.filter((i) => i.yol.startsWith('/logo/belge-durumlari'));
    expect(sorular.map((i) => i.yol)).toEqual(['/logo/belge-durumlari?tur=malzeme&id=1,2']);
  });

  test('Kart sekmesinin başında "Logo: Durdu" ve neden görünür; okunamazsa "Okunamadı"', async () => {
    kur(YONETICI, rozet());
    yeniEkranAc(KOK);
    const p = within(await kartiAc('SF-GEN-00001'));
    expect(await p.findByText('Logo: Durdu')).toBeTruthy();
    expect(p.getByText('Birim Logo\'da yok')).toBeTruthy();
    cleanup();
    kur(YONETICI, { 'GET /logo/belge-durumlari': () => json(500, { kod: 'HATA', mesaj: 'x' }) });
    yeniEkranAc(KOK);
    expect((await screen.findAllByText('Okunamadı')).length).toBeGreaterThan(0);
  });
  // 3632: Logo'ya bağlı kartta CORE açıklamalarını Logo'ya gönder (Logo geçişindeki pencere ve kuyrukla aynı).
  test('Kart sekmesinde Logo açıklama farkı ve "CORE\'dakini Logo\'ya gönder": yazan görür, pencere şimdi ve gidecek değeri yazar, gönderim kartın sürümüyle gider; okuyan ve bağsız kart görmez', async () => {
    const kart = (ek: Record<string, unknown> = {}) => ({
      logoyaGonderim: { acik: true, neden: null },
      satir: {
        logoKayitNo: 77, kod: 'ORN-LG-77', stokKodu: 'SF-GEN-00001', surum: 1,
        farklar: [{ alan: 'aciklama_1', logo: 'ORN Logo adi', tmi: 'ORN CORE adi' }, { alan: 'aciklama_2', logo: 'ORN Logo iki', tmi: null }],
        logoyaGonder: { gonderilebilir: true, durum: null, hata: null }, ...ek,
      },
    });
    const istekler = kur(YONETICI, {
      'GET /malzeme-logo-gecisi/kart/mornek2': () => json(200, kart()),
      'POST /malzeme-logo-gecisi/logoya-gonder': () => json(200, { kuyrugaAlinan: [{ logoKayitNo: 77, kod: 'ORN-LG-77', stokKodu: 'SF-GEN-00001' }], atlanan: [] }),
    });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('SF-GEN-00001'));
    expect(await p.findByText("Logo'da Açıklama 1: ORN Logo adi")).toBeTruthy();
    fireEvent.click(p.getByRole('button', { name: "CORE'dakini Logo'ya gönder" }));
    const g = within(await screen.findByRole('dialog', { name: /Logo'ya gönder/ }));
    expect(g.getByText('Logo\'da şimdi: ORN Logo adi')).toBeTruthy();
    expect(g.getByText('ORN CORE adi')).toBeTruthy();
    expect(g.getByText("Logo'daki Açıklama 2 kalır: ORN Logo iki")).toBeTruthy();
    fireEvent.click(g.getByRole('button', { name: "Logo'ya gönder" }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/malzeme-logo-gecisi/logoya-gonder')?.govde).toEqual({ kartlar: [{ logoKayitNo: 77, surum: 1 }] }));
    cleanup();
    kur(OKUYAN, { 'GET /malzeme-logo-gecisi/kart/mornek2': () => json(200, kart()) });
    yeniEkranAc(KOK);
    const o = within(await kartiAc('SF-GEN-00001'));
    expect(o.queryByRole('button', { name: "CORE'dakini Logo'ya gönder" })).toBeNull();
    cleanup();
    kur(YONETICI, { 'GET /malzeme-logo-gecisi/kart/mornek2': () => json(200, { logoyaGonderim: { acik: true, neden: null }, satir: null }) });
    yeniEkranAc(KOK);
    const b = within(await kartiAc('SF-GEN-00001'));
    expect(b.queryByText('Logo açıklamaları')).toBeNull();
  });

  test('4468: Logo açıklamaları bölümünde gönderim hatası kısa rozet; çevrilmiş neden rozete basınca balonda', async () => {
    kur(YONETICI, { 'GET /malzeme-logo-gecisi/kart/mornek2': () => json(200, {
      logoyaGonderim: { acik: true, neden: null },
      satir: { logoKayitNo: 77, kod: 'ORN-LG-77', stokKodu: 'SF-GEN-00001', surum: 1, farklar: [{ alan: 'aciklama_1', logo: 'ORN Logo adi', tmi: 'ORN CORE adi' }],
        logoyaGonder: { gonderilebilir: true, durum: 'hata', hata: 'Güncelleme: Card not found' } },
    }) });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('SF-GEN-00001'));
    const dugme = await p.findByRole('button', { name: /Logo'ya gönderilemedi\. Logo'ya gönderim: ayrıntı/ });
    expect(p.queryByText(/Kart Logo'da bulunamadı/)).toBeNull();
    fireEvent.click(dugme);
    expect((await screen.findByRole('dialog', { name: "Logo'ya gönderim" })).textContent).toContain("Kart Logo'da bulunamadı");
  });

  test('Kart sekmesinde ayar kapalıyken düğme pasif ve neden yazılı', async () => {
    kur(YONETICI, { 'GET /malzeme-logo-gecisi/kart/mornek2': () => json(200, {
      logoyaGonderim: { acik: false, neden: 'Sistem Ayarları\'nda "Logo bağlantısı" kapalı' },
      satir: { logoKayitNo: 77, kod: 'ORN-LG-77', stokKodu: 'SF-GEN-00001', surum: 1, farklar: [{ alan: 'aciklama_1', logo: 'ORN Logo adi', tmi: 'ORN CORE adi' }],
        logoyaGonder: { gonderilebilir: true, durum: null, hata: null } },
    }) });
    yeniEkranAc(KOK);
    const p = within(await kartiAc('SF-GEN-00001'));
    const d = await p.findByRole('button', { name: "CORE'dakini Logo'ya gönder" });
    expect((d as HTMLButtonElement).disabled).toBe(true);
    expect(p.getByText(/Logo bağlantısı" kapalı/)).toBeTruthy();
  });
});

describe('3881 b: katalog veri ızgarası', () => {
  beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); eskiTercihler(); });
  const liste = () => kartlar(
    satir('m1', 1, ornekKayit('m1', 'HM-IZG-00001', 'Birinci çubuk')),
    satir('m2', 2, onayda('m2', 'HM-IZG-00002', 3)),
    satir('m3', 3, { ...ornekKayit('m3', 'HM-IZG-00003', 'Plastik çubuk'), fam: 'plastik' }),
  );
  const tablo = () => screen.getByRole('table', { name: 'Malzeme kataloğu' });
  const kodlar = () => ['HM-IZG-00001', 'HM-IZG-00002', 'HM-IZG-00003'].filter((k) => within(tablo()).queryByText(k) !== null);

  test('başlık menüsündeki süzgeç sütun metniyle bütün listeyi süzer; Süzgeci temizle kaldırır; Logo sütunu süzülmez', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-IZG-00001');
    expect(screen.queryByRole('button', { name: 'Süzgeç satırı' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aile sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Aile süzgeci' }), { target: { value: 'plast' } });
    expect(kodlar()).toEqual(['HM-IZG-00003']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Süzgeci temizle' }));
    expect(kodlar()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Logo sütunu' }));
    expect(screen.queryByRole('searchbox', { name: 'Logo süzgeci' })).toBeNull();
  });

  test('hazır "Onay bekleyen" görünümü onaydaki kartları, "Tümü" hepsini gösterir; kayıtlı görünüm süzgeci geri kurar', async () => {
    kur(OKUYAN, liste());
    sahteHesap().kur(fetch);
    yeniEkranAc(KOK);
    await screen.findByText('HM-IZG-00001');
    const gorunumler = within(digerAc()).getByRole('group', { name: 'Kayıtlı görünümler' });
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Onay bekleyen' }));
    expect(kodlar()).toEqual(['HM-IZG-00002']);
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Tümü' }));
    expect(kodlar()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Aile sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Aile süzgeci' }), { target: { value: 'plast' } });
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Aile süzgeci' }), { key: 'Enter' });
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Görünümü kaydet' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Görünüm adı' }), { target: { value: 'Plastikler' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await within(gorunumler).findByRole('button', { name: 'Plastikler' });
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Tümü' }));
    expect(kodlar()).toHaveLength(3);
    fireEvent.click(within(gorunumler).getByRole('button', { name: 'Plastikler' }));
    expect(kodlar()).toEqual(['HM-IZG-00003']);
    fireEvent.click(screen.getByRole('button', { name: 'Aile sütunu' }));
    expect((screen.getByRole('searchbox', { name: 'Aile süzgeci' }) as HTMLInputElement).value).toBe('plast');
  });

  test('başlık menüsünden gruplama değişir ve sütun gizlenir; "Sütun düzenini sıfırla" geri getirir', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-IZG-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Tür sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Yalnız türe göre grupla' }));
    expect(localStorage.getItem('tmi-malzemeler-katalog-gruplama')).toBe('"tur"');
    fireEvent.click(screen.getByRole('button', { name: 'Ölçü sütunu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sütunu gizle' }));
    expect(within(tablo()).queryByRole('columnheader', { name: 'Ölçü' })).toBeNull();
    digerAc();
    fireEvent.click(screen.getByRole('button', { name: 'Sütun düzenini sıfırla' }));
    expect(within(tablo()).getByRole('columnheader', { name: 'Ölçü' })).toBeTruthy();
    expect(within(tablo()).queryByRole('columnheader', { name: 'Güncelleme' })).toBeNull();
    expect(within(tablo()).queryByRole('columnheader', { name: 'Değişiklik sayısı' })).toBeNull();
  });
});

// 4350: her malzeme tek satırda, her bilgi kendi sütununda; iki katlı hücre yok.
describe('4350: tek satırlı katalog', () => {
  beforeEach(() => { localStorage.clear(); tabloTercihleriniSifirla(); eskiTercihler(); });
  const UZUN = 'Uzun adlı deneme çubuğu ki sütuna sığmaz ve üç nokta ile biter ORN';
  const ym = (kimlik: string, kod: string, g: Kayit, erp?: string): Kayit => {
    const x = ornekKayit(kimlik, kod, `Parça ${kimlik}`, 'yarimamul');
    return { ...x, g: { ad: `Parça ${kimlik}`, tip: 'Montaj grubu', ...g }, com: { ...(x['com'] as Kayit), ...(erp ? { eskiKod: erp } : {}) } };
  };
  const liste = () => kartlar(
    satir('m1', 1, { ...ornekKayit('m1', 'HM-TEK-00001', UZUN), com: { ...(ornekKayit('m1', 'HM-TEK-00001', UZUN)['com'] as Kayit), ted: 'ORN Tedarikçi' } }),
    satir('y1', 2, ym('y1', 'YM-TEK-00001', { resim: 'ORN-TR-1', rev: 'B', musteri: 'ORN-MPN-1', yerlilik: 80 }, 'ORN-ERP-1')),
    satir('y2', 3, ym('y2', 'YM-TEK-00002', { resim: 'ORN-TR-2', rev: 'A', musteri: 'ORN-MPN-2' })),
    satir('t1', 4, talepli('t1', 'HM-TEK-00002', 3)),
  );
  const tablo = () => screen.getByRole('table', { name: 'Malzeme kataloğu' });
  const hucre = (kod: string, sutun: string) => {
    const tr = within(tablo()).getByText(kod).closest('tr')!;
    return tr.querySelector<HTMLElement>(`td[data-sutun="${sutun}"]`)!;
  };
  const kodlar = () => ['HM-TEK-00001', 'YM-TEK-00001', 'YM-TEK-00002', 'HM-TEK-00002'].filter((k) => within(tablo()).queryByText(k) !== null);

  test('ayrı sütunlar: kod, ad, teknik resim, revizyon, müşteri ve ERP kodu; boş değer "—"; iki katlı hücre yok', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('YM-TEK-00001');
    for (const ad of ['Malzeme kodu', 'Malzeme adı', 'Teknik resim', 'Revizyon', 'Müşteri parça no', 'Yerlilik', 'ERP kodu', 'Tür', 'Aile', 'Kalite', 'Sınıf', 'Form', 'Ölçü',
      'Birim ağırlık', 'Metre / m² ağırlığı', 'Stok birimi', 'Tedarikçi', 'Onay', 'Logo']) {
      expect(within(tablo()).getByRole('columnheader', { name: ad })).toBeTruthy();
    }
    expect(['resim', 'rev', 'musteri', 'erp'].map((a) => hucre('YM-TEK-00001', a).textContent)).toEqual(['ORN-TR-1', 'B', 'ORN-MPN-1', 'ORN-ERP-1']);
    expect(['resim', 'rev', 'musteri', 'erp'].map((a) => hucre('HM-TEK-00001', a).textContent)).toEqual(['—', '—', '—', '—']);
    expect(hucre('YM-TEK-00002', 'erp').textContent).toBe('—');
    expect(['YM-TEK-00001', 'YM-TEK-00002'].map((k) => hucre(k, 'yerlilik').textContent)).toEqual(['%80', '—']);
    expect(hucre('YM-TEK-00001', 'malzeme').querySelector('.tc-tk-kod')?.textContent).toBe('YM-TEK-00001');
    expect(hucre('YM-TEK-00001', 'ad').textContent).toBe('Parça y1');
    expect(hucre('HM-TEK-00001', 'tedarikci').textContent).toBe('ORN Tedarikçi');
    expect(hucre('HM-TEK-00001', 'birim').textContent).toBe('ADET');
    expect(hucre('HM-TEK-00001', 'kalite').textContent).not.toBe(hucre('HM-TEK-00001', 'sinif').textContent);
    expect(tablo().querySelector('tbody small')).toBeNull();
  });

  test('"Değişiklik talebi" rozeti Onay sütununda, kod hücresinde değil', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-TEK-00002');
    expect(within(hucre('HM-TEK-00002', 'onay')).getByText('Değişiklik talebi')).toBeTruthy();
    expect(within(hucre('HM-TEK-00002', 'malzeme')).queryByText('Değişiklik talebi')).toBeNull();
  });

  test('eskiden kaydedilmiş sütun sırasında Yerlilik, Müşteri parça no\'nun yanında açılır', async () => {
    localStorage.setItem('tmi:tablo:duzen:malzeme-katalogu', JSON.stringify({ sira: ['malzeme', 'musteri', 'ad', 'onay'], genislik: {}, sabit: {} }));
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('YM-TEK-00001');
    const l = within(tablo()).getAllByRole('columnheader').map((h) => h.textContent?.trim() ?? '');
    const yer = l.findIndex((x) => x.startsWith('Müşteri parça no'));
    expect([yer >= 0, l[yer + 1]?.startsWith('Yerlilik')]).toEqual([true, true]);
  });

  test('uzun ad tek satırda kesilir, tamamı ipucunda; kodlar kesilmez', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('HM-TEK-00001');
    const kes = hucre('HM-TEK-00001', 'ad').querySelector<HTMLElement>('.tc-tablo-kes');
    expect(kes?.getAttribute('title')).toBe(UZUN);
    expect(hucre('YM-TEK-00001', 'resim').querySelector('.tc-tablo-kes')).toBeNull();
  });

  test('Müşteri parça no sütun süzgeci listeyi süzer', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('YM-TEK-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Müşteri parça no sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Müşteri parça no süzgeci' }), { target: { value: 'MPN-2' } });
    expect(kodlar()).toEqual(['YM-TEK-00002']);
  });

  test('kod sütununun süzgeci adı da arar: adla kaydedilmiş görünümler boş dönmez', async () => {
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('YM-TEK-00001');
    fireEvent.click(screen.getByRole('button', { name: 'Malzeme kodu sütunu' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Malzeme kodu süzgeci' }), { target: { value: 'Parça y1' } });
    expect(kodlar()).toEqual(['YM-TEK-00001']);
  });

  test('kayıtlı eski gizli liste korunur: gizli Kalite gizli kalır, yeni sütunlar görünür; varsayılan gizli Değişiklik sayısı', async () => {
    localStorage.setItem('tmi-malzemeler-katalog-gizli-sutunlar', JSON.stringify(['kalite']));
    kur(OKUYAN, liste());
    yeniEkranAc(KOK);
    await screen.findByText('YM-TEK-00001');
    expect(within(tablo()).queryByRole('columnheader', { name: 'Kalite' })).toBeNull();
    expect(within(tablo()).getByRole('columnheader', { name: 'Sınıf' })).toBeTruthy();
    expect(within(tablo()).getByRole('columnheader', { name: 'Teknik resim' })).toBeTruthy();
    expect(within(tablo()).queryByRole('columnheader', { name: 'Yerlilik' })).toBeNull();
    // Eski listede yeni anahtar olmadığından Güncelleme ve Değişiklik sayısı görünür gelir; sıfırlama ikisini gizler.
    expect(within(tablo()).getByRole('columnheader', { name: 'Değişiklik sayısı' })).toBeTruthy();
    digerAc();
    fireEvent.click(screen.getByRole('button', { name: 'Sütun düzenini sıfırla' }));
    expect(within(tablo()).getByRole('columnheader', { name: 'Kalite' })).toBeTruthy();
    expect(within(tablo()).queryByRole('columnheader', { name: 'Değişiklik sayısı' })).toBeNull();
  });
});

// 4654: katalogda yazılan metin Logo'da da kendiliğinden aranır (yazma bitince, düğmesiz); katalog beklemez.
describe('4654 Katalog: Logo\'da kendiliğinden arama', () => {
  const LOGO_KARTLARI = [40, 41, 42, 43, 44, 45].map((no) => ({ logoKayitNo: no, kod: `ORN-LG-${String(no)}`, ad: `Deneme ${String(no)}` }));
  const logoSatiri = (no: number) => ({
    logoKayitNo: no, kod: `ORN-LG-${String(no)}`, ad: `Deneme ${String(no)}`, durum: 'yeni', aktif: true, tmi: null,
    birimSeti: 'ADET', kartTuru: '13', stok: null, sonHareket: null, kullanimNedenleri: null, farklar: [], kararNedeni: null,
    topluBaglanir: false, topluAlinir: false, koduUyar: true, logoyaGonder: { gonderilebilir: false, durum: null, hata: null },
  });
  const logoYollari = (ek: Record<string, Yanit> = {}): Record<string, Yanit> => ({
    'GET /logo-gecisi/malzeme-arama-durumu': () => json(200, { acik: true, neden: null }),
    'GET /logo-gecisi/malzeme-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: LOGO_KARTLARI.slice(0, 5) }),
    'POST /logo-gecisi/malzeme-ekle': () => json(200, { eklenen: 5 }),
    'GET /logo/hizmet-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: [] }),
    'GET /malzeme-logo-gecisi': () => json(200, {
      baglanti: true, okuma: { acik: false, suruyor: false, okunan: 5, sonTamam: null },
      sayilar: { toplam: 5, stoklu: 0, yeni: 5, bagsiz: 0, bagli: 0, kodCakismasi: 0, kullanimDisi: 0, kullanilan: null, kararBekleyen: 0 },
      suzgec: 'tumu', kullanim: false, canliArama: true, uyan: 5, kartlar: [40, 41, 42, 43, 44].map(logoSatiri), sayfa: 0, sonrakiSayfa: null,
      logoyaGonderim: { acik: true, neden: null },
    }),
    'GET /malzeme-logo-durumu': () => json(200, { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [], karsilikYazabilir: false }),
    ...ek,
  });
  const aramalar = (istekler: { yol: string }[]) => istekler.filter((i) => i.yol.startsWith('/logo-gecisi/malzeme-ara?')).map((i) => i.yol);
  const kutu = () => screen.getByRole('searchbox', { name: 'Katalogda ara' });
  const yaz = (metin: string) => fireEvent.change(kutu(), { target: { value: metin } });
  const bekle = (ms: number) => new Promise((c) => setTimeout(c, ms));

  test('katalogda eşleşen kart varken yazma bitince tek istek gider; şerit kapalı tek satırdır, liste yerinde kalır; Göster açar', async () => {
    const istekler = kur(YAZAN, logoYollari());
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    expect(screen.queryByRole('button', { name: "Logo'da da ara" })).toBeNull();
    yaz('C4');
    await bekle(1000);
    expect(aramalar(istekler), '2 karakterde gitmez').toEqual([]);
    yaz('C45');
    await bekle(300);
    yaz('C45 ');
    await bekle(300);
    expect(aramalar(istekler), 'yazarken her tuşta gitmez').toEqual([]);
    await waitFor(() => expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=C45']), { timeout: 2500 });
    const goster = await screen.findByRole('button', { name: "Logo'da bulunanları göster (5)" });
    expect(goster.closest('.tc-mk-logo-tek')?.textContent).toContain('Logo\'da 5 kart bulundu');
    expect(goster.closest('.tc-mk-logo-tek')?.textContent).toContain('"C45" için');
    expect(screen.queryByRole('region', { name: "Logo'da bulunanlar" })).toBeNull();
    expect(screen.getByText('HM-MET-C45-0001')).toBeTruthy();
    fireEvent.click(goster);
    const serit = await screen.findByRole('region', { name: "Logo'da bulunanlar" });
    expect(await within(serit).findByText('ORN-LG-40')).toBeTruthy();
    expect(within(serit).getByRole('button', { name: "ORN-LG-40 CORE'a al" })).toBeTruthy();
    // Gruplama ve birim değişince Logo'ya yeni istek gitmez.
    digerAc();
    fireEvent.change(screen.getByRole('combobox', { name: 'Grupla' }), { target: { value: 'tur' } });
    fireEvent.click(screen.getByRole('button', { name: 'in, lb' }));
    await bekle(1200);
    expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=C45']);
    // Metin 3 karakterin altına inince şerit kalkar.
    yaz('C4');
    await waitFor(() => expect(screen.queryByRole('region', { name: "Logo'da bulunanlar" })).toBeNull());
    expect(screen.queryByRole('button', { name: /Logo'da bulunanları göster/ })).toBeNull();
  });

  test('katalogda karşılığı olmayan metinde liste "katalogda yok" der ve Logo sonuçları açık gelir', async () => {
    const istekler = kur(YAZAN, logoYollari());
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('6061');
    expect(await screen.findByText('"6061" katalogda yok.')).toBeTruthy();
    const serit = await screen.findByRole('region', { name: "Logo'da bulunanlar" }, { timeout: 2500 });
    expect(await within(serit).findByText('ORN-LG-40')).toBeTruthy();
    expect(within(serit).getByText(/"6061" için/)).toBeTruthy();
    expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=6061']);
  });

  test('Logo hata verince katalog aramayı ve kartı açmayı sürdürür; şeritte "Aranamadı" ve "Tekrar dene"', async () => {
    const istekler = kur(YAZAN, logoYollari({ 'GET /logo-gecisi/malzeme-ara': () => json(200, { durum: 'hata', ileti: 'Logo yardımcısına ulaşılamadı.', kartlar: [] }) }));
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('C45');
    expect(await screen.findByText('Aranamadı', {}, { timeout: 2500 })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Logo yardımcısına ulaşılamadı.');
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=C45', '/logo-gecisi/malzeme-ara?q=C45']));
    expect(await kartiAc('HM-MET-C45-0001')).toBeTruthy();
  });

  test('CORE hizmet kartı katalog aramasında bulunur; katalogdaki kartın Logo karşılığı açılır (4701)', async () => {
    const h = ornekKayit('h1', 'HZ-ORN-00001', 'ORN kaplama', 'hizmet');
    kur(YAZAN, { ...kartlar(satir('h1', 1, { ...h, com: { ...(h['com'] as object), eskiKod: 'ORN-LGH-1' } })), ...logoYollari({
      'GET /logo-gecisi/malzeme-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: [] }),
      'GET /logo/hizmet-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: [{ logoKayitNo: 7, kod: 'ORN-LGH-1', ad: 'ORN kaplama', coreda: false }] }),
    }) });
    yeniEkranAc(KOK);
    await screen.findByText('HZ-ORN-00001');
    yaz('kaplama');
    fireEvent.click(await screen.findByRole('button', { name: "Logo'da bulunanları göster (1)" }, { timeout: 2500 }));
    expect(screen.getByText('HZ-ORN-00001'), 'listede kalır').toBeTruthy();
    expect(await screen.findByText("CORE'da: HZ-ORN-00001")).toBeTruthy();
  });

  test('metin silinip aynı metin yeniden yazılınca Logo\'da yeniden aranır', async () => {
    const istekler = kur(YAZAN, logoYollari());
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('C45');
    await waitFor(() => expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=C45']), { timeout: 2500 });
    await screen.findByRole('button', { name: "Logo'da bulunanları göster (5)" });
    yaz('');
    await waitFor(() => expect(screen.queryByRole('button', { name: /Logo'da bulunanları göster/ })).toBeNull());
    yaz('C45');
    await waitFor(() => expect(aramalar(istekler)).toEqual(['/logo-gecisi/malzeme-ara?q=C45', '/logo-gecisi/malzeme-ara?q=C45']), { timeout: 2500 });
    expect(await screen.findByRole('button', { name: "Logo'da bulunanları göster (5)" })).toBeTruthy();
  });

  test('katalogda kart varken Logo boş dönerse tek satır "için kart yok" yazar; liste yerinde kalır', async () => {
    kur(YAZAN, logoYollari({ 'GET /logo-gecisi/malzeme-ara': () => json(200, { durum: 'tamam', ileti: null, kartlar: [] }) }));
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('C45');
    const satirYok = await screen.findByText('Logo\'da "C45" için kart yok.', {}, { timeout: 2500 });
    expect(satirYok.closest('.tc-mk-logo-tek')).toBeTruthy();
    expect(screen.queryByRole('region', { name: "Logo'da bulunanlar" })).toBeNull();
    expect(screen.getByText('HM-MET-C45-0001')).toBeTruthy();
  });

  test('Logo araması kapalıyken istek gitmez, kısa neden yazar', async () => {
    const istekler = kur(YAZAN, logoYollari({ 'GET /logo-gecisi/malzeme-arama-durumu': () => json(200, { acik: false, neden: 'Logo bağlantısı kapalı (Sistem Ayarları).' }) }));
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('C45');
    expect(await screen.findByText("Logo'da aranmadı: Logo bağlantısı kapalı (Sistem Ayarları).")).toBeTruthy();
    await bekle(1200);
    expect(aramalar(istekler)).toEqual([]);
    expect(screen.getByText('HM-MET-C45-0001')).toBeTruthy();
  });

  test('malzemeler.yaz taşımayan kişide Logo\'ya istek gitmez, şerit yoktur', async () => {
    const istekler = kur(OKUYAN, logoYollari());
    yeniEkranAc(KOK);
    await screen.findByText('HM-MET-C45-0001');
    yaz('6061');
    await bekle(1200);
    expect(istekler.filter((i) => i.yol.startsWith('/logo-gecisi/'))).toEqual([]);
    expect(screen.queryByRole('region', { name: "Logo'da bulunanlar" })).toBeNull();
    expect(screen.queryByText(/Logo'da aranmadı/)).toBeNull();
  });
});
