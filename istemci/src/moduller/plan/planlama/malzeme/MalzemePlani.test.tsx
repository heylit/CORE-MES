import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MALIYETSIZ, YONETICI, sunucuKur } from '../test-ortak.tsx';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { MalzemePlaniGorunumu } from './MalzemePlani.tsx';
import { OneCekme, oneCekmeAdresi, SURUM_YOK } from './OneCekme.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Veri uydurmadır. Plan bugünden başlar; saatler bugünün 00:00'ından (UTC).
const bugun = new Date(SABIT_AN).toISOString().slice(0, 10);
const G = 24;

function calisma(plan: boolean, geriGun = 0) {
  return {
    surum: 2, dataVer: 1, down: [], ekMesai: [], locks: {}, pref: {}, kapali: [], olaylar: [], senaryolar: [], canli: null, iz: [],
    D: {
      meta: { baslangic: geriGun === 0 ? bugun : new Date(SABIT_AN - geriGun * 86400000).toISOString().slice(0, 10) },
      siparisler: [{ id: 'E-1', urun: 'U1', adet: 10, termin: null, malzeme: [{ kod: '11', miktar: 2 }] }],
      urunler: [{ id: 'U1' }], tezgahlar: [],
      malzemeler: [{ kod: '11', ad: 'Deneme cubuk', birim: 'kg', stok: 5, birimFiyat: 10, tedarikGun: 2, muayeneGun: 0 }],
      satinalma: [{ kod: '11', miktar: 3, gelis: '2099-01-01 08:00', tedarikci: 'T1' }],
      tedarikciler: [{ id: 'T1', ad: 'Deneme Tedarik' }],
    },
    plan: plan ? { dataVer: 1, ops: { 'E-1.10': { job: 'E-1', S: (geriGun + 5) * G, C: (geriGun + 6) * G, done: 0 } } } : null,
  };
}

// Görünüm Satın Alma'nın sayfasıdır; Malzeme ve fason da matrisini ve bütçesini pencerede açar. plan null: çalışma kaydı yok.
function ciz(plan: boolean | null = true, geriGun = 0, maliyetOku = true) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter>
      <MalzemePlaniGorunumu calisma={plan === null ? null : calisma(plan, geriGun) as unknown as PlanlamaCalismasi} emirler={null} maliyetOku={maliyetOku} calismaSurumu={4} terminYazar yenile={() => undefined} />
      <Adres />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const Adres = () => <output data-testid="adres">{useLocation().pathname}</output>;
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

// Stok uçları: malzeme 11 (stok kodu M-1; planda kodu malzeme numarasıdır), serbest 6; açık sipariş satırı 4 kg.
function stokSun(): void {
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol.startsWith('/stok/malzemeler?')) {
      return json(200, { satirlar: [{ malzemeId: 11, ad: 'Deneme cubuk', stokKodu: 'M-1', tur: null, birim: 'kg', toplam: '6', serbest: '6', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'yeterli', konumSayisi: 1, konumlar: [] }], toplam: 1, sayfa: 1, sayfaBoyu: 200 });
    }
    if (yol === '/stok/acik-siparis-satirlari') {
      return json(200, { satirlar: [{ id: 1, siparisNo: 'S-1', talepNo: 'T-1', tedarikciAdi: 'Deneme Tedarik', malzemeId: 11, malzemeTur: null, kalemAdi: 'Deneme', miktar: '4', kalanMiktar: '4', birim: 'kg', beklenenTeslim: '2099-01-02' }] });
    }
    return once(adres, istek);
  }));
}

// Açık talepler satın almanın termin takibinden okunur (3485 a); `talepte` verilirse 11 numaralı malzemede o kadar talep var.
function talepSun(talepte: number | null | 'bekle'): void {
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    if (adres.replace(/^\/api/, '') === '/satin-alma-tedarik-terminleri') {
      if (talepte === 'bekle') return new Promise<Response>(() => undefined);
      if (talepte === null) return json(403, { kod: 'YETKI', mesaj: 'yok' });
      return json(200, { takip: [{ tur: 'malzeme', malzemeNo: 11, birim: 'kg', karsilayanlar: [{ tur: 'talep', miktar: String(talepte), birim: 'kg' }] }] });
    }
    return once(adres, istek);
  }));
}
// Planda olmayan açık emirleri de sayan sunucu hesabı (3666): malzeme 11 için brüt 40, net 30.
function mrpSun(): void {
  const once = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    if (adres.replace(/^\/api/, '') === '/plan/mrp-ihtiyaci') {
      return json(200, {
        hesaplanan: '2099-01-01T00:00:00.000Z', stokGorunur: true, satinAlmaGorunur: true, urunsuzEmir: 0,
        satirlar: [{
          malzeme: { id: 11, kod: 'M-1', ad: 'Deneme cubuk', tur: null, birim: 'kg' }, brut: 40, serbest: 6, acikSiparis: 4, net: 30, emniyetPayi: null, fasondan: null,
          ihtiyacTarihi: null, eksikTarihi: null, emirler: ['E-1'], acilanlar: [], acildi: false,
        }],
      });
    }
    return once(adres, istek);
  }));
}
const TALEPCI: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'satin-alma.talep-ac'] };
const GORUNUM_ANAHTARI = 'tmi.malzplan.gorunum';

// Görünüm tercihi yokken sayfa Matris açılır (3666); Liste testleri tercihi kendisi koyar.
beforeEach(() => { localStorage.setItem(GORUNUM_ANAHTARI, 'liste'); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.removeItem(GORUNUM_ANAHTARI); });

describe('Malzeme satın alma planı: Liste (3537 a)', () => {
  it('malzeme başına tek satır, durum Kokpit dilinde; şeritte tek birincil talebi taslakla Taleplerim\'e götürür; ekran yazmaz', async () => {
    const istekler = sunucuKur(TALEPCI);
    stokSun();
    talepSun(0);
    ciz();
    const tablo = await screen.findByRole('table', { name: 'Malzemeler' }, { timeout: 10000 });
    // 20 kg gerekir: 6 stoktan, 4 açık siparişten (2099'da gelir, işi geciktirir), 10 yeni alım: durum Eksik.
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(1);
    expect(within(satirlar[0]!).getByText('Eksik')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('10 kg')).toBeTruthy();
    expect(within(satirlar[0]!).getByText(/^4 kg geliyor/)).toBeTruthy();
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toContain('Eksik (gelen düşülmüş)');
    // Bir ekranda tek birincil (Arayüz): satırdaki "Talep aç" ikincildir.
    const birincil = document.querySelectorAll('.tc-pyz .tc-dugme-birincil');
    expect(birincil).toHaveLength(1);
    expect(birincil[0]?.textContent).toBe('Talep aç: günü geçen ve eksik (1)');
    expect(within(screen.getByRole('group', { name: 'Durum süzgeci' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['1Eksik']);
    expect(screen.queryByText('Tüm satırlar')).toBeNull();
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
    fireEvent.click(birincil[0] as HTMLElement);
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/taleplerim'); }, { timeout: 10000 });
  }, 20000);

  it('satır açılınca neden, günlük tüketim, açık sipariş ve termin; kilit metni yok', async () => {
    sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    ciz();
    fireEvent.click(await screen.findByRole('button', { name: /^11 Deneme cubuk/ }, { timeout: 10000 }));
    const acilim = screen.getByRole('region', { name: '11 · Eksik' });
    expect(within(acilim).getByText(/Açık sipariş işin en geç başlayabileceği günden sonra geliyor/)).toBeTruthy();
    expect(within(acilim).getByRole('list', { name: '11 günlük tüketim' })).toBeTruthy();
    expect(within(acilim).getByText('S-1')).toBeTruthy();
    expect(within(acilim).getByLabelText('11 tedarik termini')).toBeTruthy();
    expect(within(acilim).queryByText(/yetkiniz yok/)).toBeNull();
    // Talep yetkisi yok: satırda Talep aç da şeritte birincil de yok.
    expect(screen.queryByRole('button', { name: /talep aç/i })).toBeNull();
  }, 20000);

  it('açık talep eksiği karşılıyorsa satır "Talepte" yazar, birincil gizlenir; talepler okunamazsa söylenir', async () => {
    sunucuKur(TALEPCI);
    stokSun();
    talepSun(10);
    ciz();
    expect(await screen.findByRole('link', { name: 'Talepte 10 kg' }, { timeout: 10000 })).toBeTruthy();
    expect(document.querySelectorAll('.tc-pyz .tc-dugme-birincil')).toHaveLength(0);
    cleanup();
    sunucuKur(TALEPCI);
    stokSun();
    talepSun(null);
    ciz();
    expect(await screen.findByText(/Açık talepler okunamadı/, {}, { timeout: 10000 })).toBeTruthy();
    // Açık talepler okunurken talep açılmaz: taslak düşülmeden dolardı (3537-2 Risk).
    cleanup();
    sunucuKur(TALEPCI);
    stokSun();
    talepSun('bekle');
    ciz();
    const d = await screen.findByRole('button', { name: 'Talep aç: günü geçen ve eksik (1)' }, { timeout: 10000 });
    expect((d as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '11 için talep aç' }) as HTMLButtonElement).disabled).toBe(true);
  }, 20000);

  it('arama ve süzgeç; uyan yoksa "Süzgeci temizle"', async () => {
    sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    ciz();
    const ara = await screen.findByRole('searchbox', { name: 'Ara' }, { timeout: 10000 });
    fireEvent.change(ara, { target: { value: 'boru' } });
    expect(screen.getByText(/Süzgece uyan malzeme yok/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(screen.getByRole('button', { name: /^11 Deneme cubuk/ })).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'E-1' } });
    expect(screen.getByRole('button', { name: /^11 Deneme cubuk/ })).toBeTruthy();
  }, 20000);

  it('plan yoksa ya da çalışma kaydı yoksa plan kurulmasını ister', async () => {
    sunucuKur(YONETICI, []);
    ciz(false);
    expect(await screen.findByText('Önce plan kurulmalı.', {}, { timeout: 10000 })).toBeTruthy();
    cleanup();
    ciz(null);
    expect(await screen.findByText('Önce plan kurulmalı.', {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);
});

describe('Malzeme ihtiyacı ve satın alma: Matris ve Bütçe', () => {
  it('Bütçe: stok ve açık sipariş stoktan okunur; tutar maliyet görene çıkar; kırılım ve dağılım düğmeleri; görünüm hatırlanır', async () => {
    sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    ciz();
    fireEvent.click(within(await screen.findByRole('group', { name: 'Görünüm' }, { timeout: 10000 })).getByRole('button', { name: 'Bütçe' }));
    expect(screen.getByText(/Stok ve açık satın alma siparişleri stoktan okundu\./)).toBeTruthy();
    expect(screen.getAllByText('100 TL').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'Hesapla' }) as HTMLButtonElement).disabled).toBe(false);
    const kirilim = screen.getByRole('group', { name: 'Kırılım' });
    fireEvent.click(within(kirilim).getByRole('button', { name: 'Hafta' }));
    expect(screen.getByText('Haftalık', { selector: 'b' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Dağılım' })).getByRole('button', { name: 'Tedarikçi' }));
    expect(within(screen.getByRole('table', { name: 'Malzeme dağılımı' })).getByText('Tedarikçi seçilmedi')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Günlük tüketim' })).toBeNull();
    cleanup();
    sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    ciz();
    expect(await screen.findByRole('table', { name: 'Malzeme dağılımı' }, { timeout: 10000 })).toBeTruthy();
  }, 20000);

  it('Bütçe: maliyet görmeyen kişide tutar yoktur, kalem sayısı vardır; stok okunamazsa planın kopyası kullanılır', async () => {
    localStorage.setItem(GORUNUM_ANAHTARI, 'butce');
    sunucuKur(MALIYETSIZ, [], { ret: (y) => y.startsWith('/stok/') });
    ciz(true, 0, false);
    expect(await screen.findByText(/planın kendi kopyası kullanılıyor/, {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.queryByText(/ TL$/)).toBeNull();
    expect(screen.getAllByText(/kalem$/).length).toBeGreaterThan(0);
  }, 20000);

  it('Matris: nabız, malzeme x gün tablosu ve Stok yeter; kayıt yazmaz; eski Takvim tercihi Matris açar; Ayrıntı Liste açılımına gider (3666)', async () => {
    localStorage.setItem(GORUNUM_ANAHTARI, 'takvim');
    const istekler = sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    mrpSun();
    ciz();
    const tablo = await screen.findByRole('table', { name: 'Günlük tüketim' }, { timeout: 10000 });
    expect(within(tablo).getByText('Deneme cubuk')).toBeTruthy();
    expect(within(tablo).getByText(/Stok yeter:/)).toBeTruthy();
    expect(screen.getByText(/1 malzemede stok plana yetmiyor, ilk eksik \d\d\.\d\d [A-ZÇĞİÖŞÜ][a-zçğıöşü]+\./)).toBeTruthy();
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
    fireEvent.click(within(tablo).getByRole('button', { name: 'Ayrıntı' }));
    expect(await screen.findByRole('region', { name: /^11 · / }, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Malzemeler' })).toBeTruthy();
    expect(await screen.findByText('Tüm açık emirler (sunucu)', {}, { timeout: 10000 })).toBeTruthy();
    expect(screen.getByText(/tüm açık emirlerin net ihtiyacı 30 kg/)).toBeTruthy();
  }, 20000);
});

describe('Matris bugünü gerçek saatten alır (3666 K1)', () => {
  it('plan başlangıcı geçmişte ve çalışmada şimdi yokken de bugünden başlar; matris boş kalmaz', async () => {
    localStorage.removeItem(GORUNUM_ANAHTARI);
    sunucuKur(YONETICI);
    stokSun();
    talepSun(0);
    mrpSun();
    ciz(true, 20);
    const tablo = await screen.findByRole('table', { name: 'Günlük tüketim' }, { timeout: 10000 });
    expect(within(tablo).getByText('Deneme cubuk')).toBeTruthy();
  }, 20000);
});

describe('Malzeme öne çekme', () => {
  it('uç açılınca sunucunun değerlendirmesini okur ve kazancı sıralar', async () => {
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istekler.push(adres);
      return json(200, {
        calismaSurumu: 4, dataVer: 1, baslangic: '2026-01-05', simdi: 10, maliyetGorunur: true,
        sonuc: {
          gunler: [1, 3, 5], taban: { tl: 1000, gecikmeSaat: 5, geciken: 1, yerlesmeyen: 0 },
          satirlar: [{ satinalmaSira: 0, kod: '11', tedarikci: 'Deneme Tedarik', soz: 48, isler: ['E-1'], kazanc: [
            { gun: 1, tl: 100, saat: 0, geciken: 0, kurtulan: [] }, { gun: 3, tl: 900, saat: 4, geciken: 1, kurtulan: ['E-1'] }, { gun: 5, tl: 900, saat: 4, geciken: 1, kurtulan: ['E-1'] },
          ] }],
        },
      });
    }));
    render(<OneCekme surum={4} acik malzemeAdi={() => 'Deneme cubuk'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hesapla' }));
    expect(await screen.findByText(/3 gün önce gelirse 900 TL kazanılır/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Malzeme öne çekme' })).toBeTruthy();
    expect(istekler).toEqual([`/api${oneCekmeAdresi(4)}`]);
    expect(screen.getAllByText('fark yok').length).toBe(1);
  });

  it('çalışma değiştiyse (409) yeniden hesaplamaya çağırır', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { kod: 'SURUM', mesaj: 'Eski sürüm.' })));
    render(<OneCekme surum={4} acik malzemeAdi={() => ''} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hesapla' }));
    expect(await screen.findByText(/Hesap tamamlanamadı: Çalışma değişti; sayfayı yenileyip yeniden hesaplayın\./)).toBeTruthy();
  });

  it('sürüm yokken (kayıtsız çalışma, Satın Alma görünümü) düğme yerinde pasif, uca gitmez', () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    render(<OneCekme surum={null} malzemeAdi={() => ''} />);
    expect(screen.getByText(SURUM_YOK)).toBeTruthy();
    const d = screen.getByRole('button', { name: 'Hesapla' }) as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    fireEvent.click(d);
    expect(f).not.toHaveBeenCalled();
  });
});
