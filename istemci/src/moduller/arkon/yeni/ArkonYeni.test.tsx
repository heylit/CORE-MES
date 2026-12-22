import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { rotalariTopla } from '../../../ortak/rota/kesif.ts';
import { YENI_EKRAN_ILETISI } from '../../../ortak/rota/yeni-ekran.tsx';
import { eskiAdresinYenisi, rotalar } from '../rotalar.tsx';
import { baglantiOzeti } from './ortak/BaglantiDurumu.tsx';
import { sayfaAcilabilir, yalnizMalKabul, yalnizYukle } from './ArkonYeni.tsx';
import { SAYFALAR, arkonGirisSayfasi, sekmeMaddeleri } from './sayfalar.ts';
import { ornekCevap } from './takip/test-ortak.ts';
import { arkonAc, KAPISIZ, OPERATOR, sunucuKur, YONETICI, type Deneme } from './test-ortak.tsx';
import { YENI_EKRAN_ISLEMI } from '../../../ortak/rota/yeni-ekran.tsx';
import { vardiyaOzetiAcilabilirMi } from './operator/vardiya-ozeti-istegi.ts';

// İskeletin sözleşmesi: yol, giriş sayfası, bölüm. Bölümlerin içine bakılmaz (parçalar doldurur); bölüm adıyla (aria-label) ve
// data-sayfa ile bulunur. Sayfalar arası geçiş kabuğun şeridindedir (553 1 a); testte test-ortak'ın yalın bağlantıları.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const adres = () => screen.getByTestId('adres').textContent;
const bolum = async (ad: string) => screen.findByRole('region', { name: ad }, { timeout: 10000 });
const sorgu = () => screen.getByTestId('adres-sorgu').textContent;
// Sekmeli sayfada (4487) açık sekme: sayfa bölümünün içindeki merkezin data-bolum'u.
const sekmesi = async (b: HTMLElement) => (await waitFor(() => { const m = b.querySelector('[data-bolum]'); expect(m).not.toBeNull(); return m!; }, { timeout: 10000 })).getAttribute('data-bolum');
const seritte = (ad: RegExp) => { fireEvent.click(within(screen.getByRole('navigation', { name: 'Deneme şeridi' })).getByRole('link', { name: ad })); };

const PANOLU = { uclar: { 'GET /arkon/is-takibi': ornekCevap([]) } };

describe('Yeni Arkon ekranı (iskelet)', () => {
  it('yollar eski Arkon yollarıyla çakışmaz; her sayfanın bir ekranı vardır', () => {
    expect(() => rotalariTopla({ 'arkon/rotalar.tsx': { rotalar } })).not.toThrow();
    for (const m of sekmeMaddeleri()) {
      expect(Object.hasOwn(SAYFALAR, m.anahtar)).toBe(true);
    }
  });

  it('eski adresinde (541): yeni ekran kapısı olmayan, sayfayı gören kişi de açar', async () => {
    sunucuKur(KAPISIZ);
    arkonAc('/arkon/pano');
    const b = await bolum('Üretim');
    expect(b.getAttribute('data-sayfa')).toBe('uretim');
    expect(await sekmesi(b)).toBe('pano');
    expect(screen.queryByText(YENI_EKRAN_ILETISI, { exact: false })).toBeNull();
  }, 20000);

  it('yöneticide kök adres Hazırlık\'a gider (4487); Pano Üretim\'in sekmesidir, menü şeridini çizmez (553 1 a)', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon');
    expect((await bolum('Hazırlık')).getAttribute('data-sayfa')).toBe('hazirlik');
    expect(adres()).toBe('/arkon/hazirlik');
    cleanup();
    sunucuKur(YONETICI);
    arkonAc('/arkon/uretim');
    const pano = await bolum('Üretim');
    expect(await sekmesi(pano)).toBe('pano');
    // Menü adı da "Üretim"dir: tek "Üretim" sekme şeridi sayfanın bölüm sekmeleridir, menünün kopyası çizilmez.
    const seritler = screen.getAllByRole('tablist', { name: 'Üretim' });
    expect(seritler).toHaveLength(1);
    expect(within(seritler[0]!).getByRole('tab', { name: /Pano/ })).toBeTruthy();
    // Testte cihaz ortak diye kayıtlı değildir: kişisel cihaz bilerek bellekte çalışır (karar 738 a); ortak şeritte saatin yanındaki
    // durum (soru 488 a) bunu kayıt riski saymaz.
    const durum = await within(pano).findByRole('status', { name: /Sunucuya bağlı/ }, { timeout: 10000 });
    expect(durum.textContent).toContain('Bağlı');
    expect(durum.closest('.tc-uh-merkez-saat')).not.toBeNull();
  }, 20000);

  it('adres değişince sayfa değişir; CORE ekranı olan madde kendi adresine gider', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/uretim');
    await bolum('Üretim');
    seritte(/^Hazırlık/);
    expect((await bolum('Hazırlık')).getAttribute('data-sayfa')).toBe('hazirlik');
    expect(adres()).toBe('/arkon/hazirlik');
    seritte(/^Raporlar/);
    const r = await bolum('Raporlar');
    expect(adres()).toBe('/arkon/raporlar');
    // CORE'a yazılamayanlar (TMI ekranı) Raporlar'ın sekmesidir (4487).
    fireEvent.click(await within(r).findByRole('tab', { name: /CORE'a yazılamayanlar/ }, { timeout: 10000 }));
    await waitFor(() => { expect(sorgu()).toBe('?bolum=aktarim'); });
    expect(await sekmesi(r)).toBe('aktarim');
  }, 20000);

  it('operatör rolünde kök adres Üretim Terminali\'ne gider; ayrı sayfadır; göremediği Pano yerine terminale geçer (eski firstPage)', async () => {
    sunucuKur(OPERATOR);
    arkonAc('/arkon');
    expect((await bolum('Üretim Terminali')).getAttribute('data-sayfa')).toBe('operator');
    expect(adres()).toBe('/uretim-terminali');
    expect(screen.queryByRole('tablist', { name: 'Üretim' })).toBeNull();
    cleanup();
    sunucuKur(OPERATOR);
    arkonAc('/arkon/pano');
    expect((await bolum('Üretim Terminali')).getAttribute('data-sayfa')).toBe('operator');
    expect(adres()).toBe('/uretim-terminali');
  }, 20000);

  it('Üretim Terminali eski adresinde (/uretim-terminali) yeni ekranla, yönetici kapısı olmadan açılır (541)', async () => {
    sunucuKur(OPERATOR);
    arkonAc('/uretim-terminali');
    expect((await bolum('Üretim Terminali')).getAttribute('data-sayfa')).toBe('operator');
    expect(adres()).toBe('/uretim-terminali');
  }, 20000);

  it('Üretim Terminali adresteki iş emri seçimini (?emir=&is=&kart=) operatör ekranına bırakır ve adresten siler (çerçevedeki gibi)', async () => {
    sunucuKur(OPERATOR);
    // Operatör ekranı seçimi okuyunca pencereden siler; erken kurulursa test okumadan silinir. Seçim gönderildiği anda dinlenir.
    const w = window as unknown as { __tmiEmirSec?: number; __tmiKartSec?: number; __tmiIsSec?: number };
    const secilen: (number | undefined)[][] = [];
    const dinle = () => { secilen.push([w.__tmiEmirSec, w.__tmiKartSec, w.__tmiIsSec]); };
    window.addEventListener('tmi-emir-sec', dinle);
    try {
      arkonAc('/uretim-terminali?emir=42&is=9&kart=7');
      await bolum('Üretim Terminali');
      await waitFor(() => { expect(secilen).toEqual([[42, 7, 9]]); });
    } finally {
      window.removeEventListener('tmi-emir-sec', dinle);
      delete w.__tmiEmirSec; delete w.__tmiKartSec; delete w.__tmiIsSec;
    }
  }, 20000);

  it('gizli kurulu Üretim Terminali başka sayfanın ?emir= seçimini almaz ve adresten silmez (Adım Durumu)', async () => {
    sunucuKur(OPERATOR);
    const w = window as unknown as { __tmiEmirSec?: number };
    const secilen: (number | undefined)[] = [];
    const dinle = () => { secilen.push(w.__tmiEmirSec); };
    window.addEventListener('tmi-emir-sec', dinle);
    try {
      arkonAc('/uretim-terminali', { kabuktaki: true });
      await bolum('Üretim Terminali');
      fireEvent.click(screen.getByRole('link', { name: 'Başka sayfada emir seç' }));
      await screen.findByText('Başka sayfa');
      await new Promise((r) => { setTimeout(r, 50); });
      expect(screen.getByTestId('adres-sorgu').textContent).toBe('?emir=42');
      expect(secilen).toEqual([]);
    } finally {
      window.removeEventListener('tmi-emir-sec', dinle);
      delete w.__tmiEmirSec;
    }
  }, 20000);

  // 3298: Hesap menüsündeki Vardiya özeti yalnız görünen gerçek terminale bağlanır; gizli kurulu terminal ve önizleme bağlanmaz.
  it('3298: gizli kurulu terminal Vardiya özeti açıcısını bırakır, dönünce yeniden bağlar', async () => {
    sunucuKur(OPERATOR);
    arkonAc('/uretim-terminali', { kabuktaki: true });
    await bolum('Üretim Terminali');
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); }, { timeout: 10000 });
    fireEvent.click(screen.getByRole('link', { name: 'Başka sayfaya git' }));
    await screen.findByText('Başka sayfa');
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(false); }, { timeout: 10000 });
    fireEvent.click(screen.getByRole('link', { name: 'Terminale dön' }));
    await waitFor(() => { expect(vardiyaOzetiAcilabilirMi()).toBe(true); }, { timeout: 10000 });
  }, 20000);

  it('3298: istasyon önizlemesi Vardiya özeti açıcısı kaydetmez (reddedilen)', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/onizle/IST-1');
    expect(await screen.findByText('Önizleme · kayıt yapılmaz', {}, { timeout: 10000 })).toBeTruthy();
    await new Promise((r) => { setTimeout(r, 100); });
    expect(vardiyaOzetiAcilabilirMi()).toBe(false);
  }, 20000);

  // 4071: ayrı Kuyruk sayfası kalktı; /kuyruk yer imi Üretim Hazırlık > Plan Kuyruğu'na gider.
  it('/kuyruk yer imi Plan Kuyruğu\'na gider; yöneticide düzenlenebilir', async () => {
    sunucuKur(YONETICI);
    arkonAc('/kuyruk');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('kuyruk');
    expect(adres()).toBe('/arkon/uretim');
    expect(sorgu()).toBe('?bolum=kuyruk');
    expect(within(b).queryByRole('region', { name: 'İş panosu' })).toBeNull();
  }, 20000);

  it('Üretim sayfası olup Plan Kuyruğu sayfa yetkisi olmayan operatör, Kuyruk yetkisiyle iş panosunu görür (4705)', async () => {
    sunucuKur({ ...OPERATOR, kullanici: { ...OPERATOR.kullanici, islemler: [...OPERATOR.kullanici.islemler, 'sayfa.kuyruk'] } }, PANOLU);
    arkonAc('/kuyruk');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('kuyruk');
    expect(adres()).toBe('/arkon/uretim');
    expect(await within(b).findByRole('region', { name: 'İş panosu' }, { timeout: 10000 })).toBeTruthy();
  }, 20000);

  it('Kuyruk işlemi olmayan kişide /kuyruk Plan Kuyruğu açmaz', async () => {
    sunucuKur(OPERATOR);
    arkonAc('/kuyruk');
    await waitFor(() => { expect(adres()).not.toBe('/arkon/uretim'); }, { timeout: 10000 });
    expect(document.querySelector('[data-bolum="kuyruk"]')).toBeNull();
  }, 20000);

  it('bilinmeyen sayfa bölüm açmaz', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/olmayan');
    expect(await screen.findByText('Bu sayfa bulunamadı ya da size açık değil.', {}, { timeout: 10000 })).toBeTruthy();
    expect(document.querySelector('[data-sayfa]')).toBeNull();
  }, 20000);

  it('önizleme Hazırlık bölümünün adıyla ve salt okunur açılır', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/onizle/IST-1');
    const b = await bolum('Hazırlık');
    expect(b.getAttribute('data-sayfa')).toBe('onizle');
    expect(await screen.findByText('Önizleme · kayıt yapılmaz', {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);
});

// Rolün giriş sayfası Arkon rolündendir; operatöre ek verilen planlama işlemi açılan ekranı değiştirmez (soru 38/49 A).
describe('Arkon giriş sayfası', () => {
  it('hazırlık, planlama ve yönetici Hazırlık\'tan; amir, bakım, kalite Üretim\'den; operatör ve Üretim\'i görmeyen operatör ekranından girer (4487)', () => {
    expect(arkonGirisSayfasi('admin', ['sayfa.arkon', 'arkon.yonetici'])).toBe('hazirlik');
    expect(arkonGirisSayfasi('prep', ['sayfa.arkon', 'arkon.hazirlik'])).toBe('hazirlik');
    expect(arkonGirisSayfasi('plan', ['sayfa.arkon', 'arkon.planlama'])).toBe('hazirlik');
    expect(arkonGirisSayfasi('lead', ['sayfa.arkon', 'arkon.amir'])).toBe('uretim');
    expect(arkonGirisSayfasi('maint', ['sayfa.arkon', 'arkon.bakim'])).toBe('uretim');
    expect(arkonGirisSayfasi('quality', ['sayfa.arkon', 'arkon.kalite'])).toBe('uretim');
    expect(arkonGirisSayfasi('operator', ['sayfa.arkon', 'arkon.operator'])).toBe('operator');
    expect(arkonGirisSayfasi('operator', ['sayfa.arkon', 'arkon.operator', 'arkon.planlama'])).toBe('operator');
    expect(arkonGirisSayfasi('lead', ['sayfa.arkon'])).toBe('operator');
  });
});

// 2039 a, 2026: Arkon rolü olmayan depo kullanıcısı terminalde yalnız mal kabulü görür; Arkon kişi kaydı istenmez.
describe('Arkon rolü olmayan depo kullanıcısı', () => {
  const DEPO = { rol: 'operator', kullanici: { id: 9, ad: 'Deneme Depocu', islemler: ['sayfa.uretim-terminali', 'stok.giris'] } } as Parameters<typeof sunucuKur>[0];
  it('yalnız mal kabul kuralı: stok girişi var, Arkon rol işlemi yok', () => {
    expect(yalnizMalKabul(['sayfa.uretim-terminali', 'stok.giris'])).toBe(true);
    expect(yalnizMalKabul(['sayfa.uretim-terminali', 'stok.giris', 'arkon.operator'])).toBe(false);
    expect(yalnizMalKabul(['sayfa.uretim-terminali'])).toBe(false);
  });
  it('/uretim-terminali mal kabul bölümünü açar; /arkon/ben istenmez', async () => {
    const istekler = sunucuKur(DEPO);
    arkonAc('/uretim-terminali');
    expect((await bolum('Mal kabul')).getAttribute('data-sayfa')).toBe('mal-kabul');
    expect(istekler.some((i) => i.yol === '/arkon/ben')).toBe(false);
  }, 20000);
});

// 22.11.2026: sevkiyat çalışanı terminalde yalnız yüklemeyi görür; Arkon kişi kaydı istenmez.
describe('Arkon rolü olmayan sevkiyat kullanıcısı', () => {
  const SEVKIYAT = { rol: 'operator', kullanici: { id: 10, ad: 'Deneme Sevkiyatçı', islemler: ['sayfa.uretim-terminali', 'stok.cikis', 'sevkiyat.oku', 'sevkiyat.is-yaz'] } } as Parameters<typeof sunucuKur>[0];
  it('yalnız yükle kuralı: stok çıkışı var; Arkon rol işlemi ve stok girişi yok', () => {
    expect(yalnizYukle(['sayfa.uretim-terminali', 'stok.cikis'])).toBe(true);
    expect(yalnizYukle(['sayfa.uretim-terminali', 'stok.cikis', 'arkon.operator'])).toBe(false);
    expect(yalnizYukle(['sayfa.uretim-terminali', 'stok.cikis', 'stok.giris'])).toBe(false);
    expect(yalnizYukle(['sayfa.uretim-terminali'])).toBe(false);
  });
  it('/uretim-terminali yükleme bölümünü açar; /arkon/ben istenmez', async () => {
    const istekler = sunucuKur(SEVKIYAT);
    arkonAc('/uretim-terminali');
    expect((await bolum('Yükleme')).getAttribute('data-sayfa')).toBe('yukle');
    expect(istekler.some((i) => i.yol === '/arkon/ben')).toBe(false);
  }, 20000);
});

// Eski çerçeve kalktı (1418, karar 1392 a): `/eski` adresleri yer imi için aynı yolun yeni adresine gider.
describe('Eski görünüm adresleri', () => {
  it('eski adres aynı yolun yenisine çevrilir; başka adres değişmez', () => {
    expect(eskiAdresinYenisi('/arkon/eski')).toBe('/arkon');
    expect(eskiAdresinYenisi('/arkon/eski/pano')).toBe('/arkon/pano');
    expect(eskiAdresinYenisi('/arkon/eski/onizle/IST-1')).toBe('/arkon/onizle/IST-1');
    expect(eskiAdresinYenisi('/kuyruk/eski')).toBe('/kuyruk');
    expect(eskiAdresinYenisi('/uretim-terminali/eski')).toBe('/uretim-terminali');
    expect(eskiAdresinYenisi('/arkon/eskiler')).toBe('/arkon/eskiler');
    expect(eskiAdresinYenisi('/arkon/pano')).toBe('/arkon/pano');
  });

  it('eski Pano adresi yeni Pano\'yu açar, adres geçmişe eklenmeden değişir', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/eski/pano');
    expect(await sekmesi(await bolum('Üretim'))).toBe('pano');
    expect(adres()).toBe('/arkon/uretim');
    expect(sorgu()).toBe('?bolum=pano');
  }, 20000);

  it('eski Kuyruk ve eski terminal adresi yeni ekranı açar; terminalde iş emri seçimi korunur', async () => {
    sunucuKur(YONETICI);
    arkonAc('/kuyruk/eski');
    expect(await sekmesi(await bolum('Üretim'))).toBe('kuyruk');
    expect(adres()).toBe('/arkon/uretim');
    cleanup();
    const w = window as unknown as { __tmiEmirSec?: number };
    const secilen: (number | undefined)[] = [];
    const dinle = () => { secilen.push(w.__tmiEmirSec); };
    window.addEventListener('tmi-emir-sec', dinle);
    sunucuKur(OPERATOR);
    arkonAc('/uretim-terminali/eski?emir=42');
    expect((await bolum('Üretim Terminali')).getAttribute('data-sayfa')).toBe('operator');
    expect(adres()).toBe('/uretim-terminali');
    await waitFor(() => { expect(secilen).toEqual([42]); });
    window.removeEventListener('tmi-emir-sec', dinle);
    delete w.__tmiEmirSec;
  }, 20000);
});

describe('Yeni Arkon ekranı (eski düzen)', () => {
  it('Hazırlık maddesi kalite onayı bekleyen paket sayısını kabuğun şeridine verir (3815, 4487)', async () => {
    const paket = (id: string, ek: object) => ({ kimlik: id, surum: 1, govde: { id, no: id, status: 'draft', plan: [], steps: [], files: [], ...ek } });
    sunucuKur(YONETICI, { belgeler: { pkgs: [paket('p1', { apReq: { at: 5, by: 'x' } }), paket('p2', { apReq: { at: 5, by: 'x' } }), paket('p3', { apReq: { at: 5, by: 'x' }, approval: { ok: true, at: 9, by: 'y' } })] } });
    const yazilan: { kok: string; sayaclar: unknown }[] = [];
    arkonAc('/arkon/uretim', { sayacYaz: (kok, sayaclar) => { yazilan.push({ kok, sayaclar }); } });
    await bolum('Üretim');
    await waitFor(() => { expect(yazilan.at(-1)).toEqual({ kok: '/arkon', sayaclar: { hazirlik: 2 } }); }, { timeout: 10000 });
  }, 20000);

  it('4214: onay sayısı süreyle okunmaz; başka cihazın paket kaydı iletisiyle yeniden sayılır', async () => {
    const aralik = vi.spyOn(globalThis, 'setInterval');
    const paket = (id: string, ek: object) => ({ kimlik: id, surum: 1, govde: { id, no: id, status: 'draft', plan: [], steps: [], files: [], ...ek } });
    const pkgs = [paket('p1', {})];
    sunucuKur(YONETICI, { belgeler: { pkgs } });
    const yazilan: unknown[] = [];
    arkonAc('/arkon/hazirlik', { sayacYaz: (_kok, sayaclar) => { yazilan.push(sayaclar); } });
    await waitFor(() => { expect(yazilan.at(-1)).toEqual({ hazirlik: null }); }, { timeout: 10000 });
    pkgs.push(paket('p2', { apReq: { at: 5, by: 'x' } }));
    const kanal = new BroadcastChannel('arkon-mes');
    try {
      kanal.postMessage({ type: '$db', store: 'results', id: 'p2', mid: 'onay-1' });
      await new Promise((r) => setTimeout(r, 700));
      expect(yazilan.at(-1)).toEqual({ hazirlik: null });
      kanal.postMessage({ type: '$db', store: 'pkgs', id: 'p2', mid: 'onay-2' });
      await waitFor(() => { expect(yazilan.at(-1)).toEqual({ hazirlik: 1 }); }, { timeout: 5000 });
    } finally {
      kanal.close();
    }
    expect(aralik.mock.calls.filter((c) => c[1] === 20000)).toEqual([]);
    aralik.mockRestore();
  }, 20000);

  it('kök ölçeklenmez (3934 b); dar ekranda mobil işareti', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/pano');
    await bolum('Üretim');
    const kok = document.querySelector<HTMLElement>('.tc-ay');
    await waitFor(() => { expect(kok?.style.getPropertyValue('--tc-ay-vh')).not.toBe(''); });
    // jsdom'da alan genişliği 0'dır: dar ekran sayılır.
    expect(kok?.style.getPropertyValue('--tc-ay-olcek')).toBe('');
    expect(getComputedStyle(kok!).getPropertyValue('zoom')).not.toMatch(/0\./);
    expect(kok?.hasAttribute('data-mobil')).toBe(true);
  }, 20000);

  it('kalıcı rota sarmalayıcısında ölçüyü kutusu olan atadan alır', async () => {
    const genislik = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-deneme-alan') ? 1280 : 0; });
    const yukseklik = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(720);
    const kural = document.head.appendChild(document.createElement('style'));
    kural.textContent = '.tc-kalici-ekran { display: contents; }';
    try {
      sunucuKur(YONETICI);
      arkonAc('/arkon/pano', { kalici: true });
      await bolum('Üretim');
      const kok = document.querySelector<HTMLElement>('.tc-ay');
      await waitFor(() => { expect(kok?.style.getPropertyValue('--tc-ay-vh')).toBe('720px'); });
      expect(kok?.style.getPropertyValue('--tc-ay-olcek')).toBe('');
      expect(kok?.hasAttribute('data-mobil')).toBe(false);
    } finally {
      genislik.mockRestore();
      yukseklik.mockRestore();
      kural.remove();
    }
  }, 20000);
});

describe('Ölçek ve kaydırma çubuğu', () => {
  it('alanın dikey kaydırma çubuğu mobil kararını değiştirmez', async () => {
    const olc = async (client: number) => {
      const genislik = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-deneme-alan') ? client : 0; });
      const tam = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
        .mockImplementation(function (this: HTMLElement) { return this.hasAttribute('data-deneme-alan') ? 905 : 0; });
      const yukseklik = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(720);
      const kural = document.head.appendChild(document.createElement('style'));
      kural.textContent = '.tc-kalici-ekran { display: contents; }';
      try {
        sunucuKur(YONETICI);
        arkonAc('/arkon/pano', { kalici: true });
        await bolum('Üretim');
        const kok = document.querySelector<HTMLElement>('.tc-ay');
        await waitFor(() => { expect(kok?.style.getPropertyValue('--tc-ay-vh')).not.toBe(''); });
        return { mobil: kok?.hasAttribute('data-mobil') };
      } finally { genislik.mockRestore(); tam.mockRestore(); yukseklik.mockRestore(); kural.remove(); cleanup(); }
    };
    // 905 genişlikte çubuk yokken ve 890 (905 - 15 px çubuk) görünürken aynı sonuç: eşik 900'de gidip gelmez.
    expect(await olc(890)).toEqual(await olc(905));
  }, 30000);
});

describe('Bağlantı özeti', () => {
  const temel = { memory: false, mode: 'server' as const, online: true, pending: 0, base: 'x' };
  it('durum metinle söylenir, renk tek başına değildir', () => {
    expect(baglantiOzeti(temel)).toMatchObject({ ton: 'tamam', metin: 'Bağlı' });
    expect(baglantiOzeti({ ...temel, pending: 3 })).toMatchObject({ ton: 'uyari', metin: '3 gönderiliyor' });
    expect(baglantiOzeti({ ...temel, online: false, pending: 2 }).aciklama).toContain('2 kayıt bekliyor');
    expect(baglantiOzeti({ ...temel, mode: 'local' })).toMatchObject({ ton: 'pasif', metin: 'Yerel' });
    expect(baglantiOzeti({ ...temel, memory: true })).toMatchObject({ ton: 'hata', metin: 'Kayıt riski' });
  });

  it('kişisel cihazın bellek kipi bağlıyken risk sayılmaz; kopukken bekleyen kaydın kaybolabileceğini söyler (738 a)', () => {
    const kisisel = { ...temel, memory: true, kip: 'kisisel' as const };
    expect(baglantiOzeti(kisisel)).toMatchObject({ ton: 'tamam', metin: 'Bağlı' });
    expect(baglantiOzeti({ ...kisisel, online: false, pending: 2 })).toMatchObject({ ton: 'hata', metin: 'Kopuk' });
    expect(baglantiOzeti({ ...kisisel, online: false, pending: 2 }).aciklama).toContain('sekme kapanırsa kaybolur');
    expect(baglantiOzeti({ ...temel, memory: true, kip: 'ortak' })).toMatchObject({ ton: 'hata', metin: 'Kayıt riski' });
  });
});

// 4082: Kuyruk yetkisi Üretim Hazırlık'ı da açar; Üretim Hazırlık sayfası (sayfa.arkon) olmayan yalnız iş panosunu görür.
describe('4082: Kuyruk yetkisiyle Üretim', () => {
  const KUYRUKCU: Deneme = {
    rol: 'operator', kullanici: { id: 4, ad: 'Deneme Kuyrukcu', islemler: ['sayfa.uretim-terminali', 'sayfa.kuyruk', 'arkon.operator', YENI_EKRAN_ISLEMI] },
  };
  // Telefon profilinde sayfa.arkon düşer, arkon.amir kalır.
  const TELEFONDAKI_AMIR: Deneme = {
    rol: 'lead', kullanici: { id: 5, ad: 'Deneme Amir', islemler: ['sayfa.uretim-terminali', 'sayfa.kuyruk', 'arkon.amir', YENI_EKRAN_ISLEMI] },
  };
  const PLANLAMACI: Deneme = {
    rol: 'plan', kullanici: { id: 6, ad: 'Deneme Planlamaci', islemler: ['sayfa.arkon', 'sayfa.kuyruk', 'arkon.planlama', 'arkon.kuyruk-sirala', 'arkon.kuyruk-ata', YENI_EKRAN_ISLEMI] },
  };

  it('giriş sayfası: yalnız Kuyruk yetkisi olan Plan Kuyruğu\'ndan girer, terminale yönlenmez', () => {
    expect(arkonGirisSayfasi('operator', KUYRUKCU.kullanici.islemler)).toBe('uretim');
    expect(arkonGirisSayfasi('operator', OPERATOR.kullanici.islemler)).toBe('operator');
  });

  it('sayfa içi bağlantı kuralı (sayfaAcilabilir): Plan Kuyruğu Kuyruk yetkisiyle Arkon sayfa yetkisi olmadan açılır, öteki sayfalar açılmaz', () => {
    const arkonGormez = () => false;
    expect(sayfaAcilabilir('planlama', sekmeMaddeleri(), ['sayfa.kuyruk'], arkonGormez)).toBe(true);
    expect(sayfaAcilabilir('pano', sekmeMaddeleri(), ['sayfa.kuyruk', 'arkon.amir'], () => true)).toBe(false);
    expect(sayfaAcilabilir('planlama', sekmeMaddeleri(), ['sayfa.arkon', 'arkon.operator'], arkonGormez)).toBe(false);
  });

  it('operatör kök adreste iş panosunu açar (4705)', async () => {
    sunucuKur(KUYRUKCU, PANOLU);
    arkonAc('/arkon');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('kuyruk');
    expect(adres()).toBe('/arkon/uretim');
    // Tek sekmesi açık kişiye sekme şeridi çizilmez.
    expect(within(b).queryByRole('tablist')).toBeNull();
    expect(await within(b).findByRole('region', { name: 'İş panosu' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByText('Planlı duruşlar')).toBeNull();
  }, 20000);

  it('operatör Ayarlar\'ı adresle de açamaz; Plan Kuyruğu\'na döner', async () => {
    sunucuKur(KUYRUKCU);
    arkonAc('/arkon/ayarlar');
    expect(await sekmesi(await bolum('Üretim'))).toBe('kuyruk');
    expect(adres()).toBe('/arkon/uretim');
  }, 20000);

  it('sayfa.arkon\'u düşen amir Pano\'yu açamaz, iş panosunu görür (4705)', async () => {
    sunucuKur(TELEFONDAKI_AMIR, PANOLU);
    arkonAc('/arkon/pano');
    const b = await bolum('Üretim');
    // Eski Pano adresi Üretim > Pano'ya yönlenir; Pano'yu göremeyen ilk açık sekmeye (Kuyruk) düşer.
    expect(await sekmesi(b)).toBe('kuyruk');
    expect(within(b).queryByRole('tab', { name: /Pano/ })).toBeNull();
    expect(await within(b).findByRole('region', { name: 'İş panosu' }, { timeout: 10000 })).toBeTruthy();
  }, 20000);

  it('Üretim sayfası ve sıra yetkisi olan planlamacı düzenlenebilir Plan Kuyruğu\'nu görür', async () => {
    sunucuKur(PLANLAMACI);
    arkonAc('/arkon/planlama');
    const b = await bolum('Üretim');
    expect(await within(b).findByText('Planlı duruşlar', {}, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByText('Salt okunur')).toBeNull();
  }, 20000);
});
