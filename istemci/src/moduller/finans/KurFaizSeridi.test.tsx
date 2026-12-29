import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OranOzeti } from '#paylasilan/sozlesme/finans.ts';
import { BildirimSaglayici, YENILE_ILETISI } from '../../ortak/arayuz/index.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { ESKI_SURUM_ILETISI } from '#paylasilan/hata.ts';
import { CAKISMA_YOLLARI, baskasiYazarkenKaydet, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { KurFaizSeridi, oranEskiMi } from './KurFaizSeridi.tsx';
import { ustSeritler } from './ust-serit.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
// Kişi, kur ve oranlar uydurmadır.
const OZET: OranOzeti = {
  bugun: '2026-10-13',
  kurlar: [
    { paraBirimi: 'USD', tarih: '2026-10-13', alis: '41.500000', satis: '41.600000', oncekiAlis: '41.200000', oncekiSatis: '41.300000', girenAd: 'Deneme Satinalma', giris: '2026-10-13T06:44:00.000Z', surum: 2 },
    { paraBirimi: 'EUR', tarih: '2026-10-10', alis: '45.100000', satis: '45.200000', oncekiAlis: '45.300000', oncekiSatis: '45.400000', girenAd: 'Deneme Muhasebe', giris: '2026-10-10T06:00:00.000Z', surum: 1 },
  ],
  faizler: [
    { tur: 'kredi', paraBirimi: 'TRY', gecerlilikBaslangic: '2026-10-01', yillikYuzde: '42.0000', oncekiYillikYuzde: '40.0000', not: null, girenAd: 'Deneme Muhasebe', giris: '2026-10-01T07:00:00.000Z' },
    { tur: 'mevduat', paraBirimi: 'TRY', gecerlilikBaslangic: '2026-08-01', yillikYuzde: '35.0000', oncekiYillikYuzde: null, not: null, girenAd: 'Deneme Muhasebe', giris: '2026-08-01T07:00:00.000Z' },
  ],
  sonGiris: { tur: 'kur', giris: '2026-10-13T06:44:00.000Z', girenAd: 'Deneme Satinalma' },
  gecmis: [
    { tur: 'kur', paraBirimi: 'USD', deger: '41.500000', ikinciDeger: '41.600000', tarih: '2026-10-13', duzeltme: true, girenAd: 'Deneme Satinalma', giris: '2026-10-13T06:44:00.000Z' },
    { tur: 'kredi', paraBirimi: 'TRY', deger: '42.0000', ikinciDeger: null, tarih: '2026-10-01', duzeltme: false, girenAd: 'Deneme Muhasebe', giris: '2026-10-01T07:00:00.000Z' },
  ],
};

type Istek = { yontem: string; yol: string; govde: unknown; kimlik: string | null };
function sunucuKur(islemler: string[], faizYanit?: () => Response | Promise<Response>, ozet: OranOzeti = OZET) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    istekler.push({ yontem: secenek?.method ?? 'GET', yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined, kimlik: new Headers(secenek?.headers).get(ISTEK_KIMLIGI_BASLIGI) });
    if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler } });
    if (yol === '/finans/oran-ozeti') return json(200, ozet);
    if (yol.startsWith('/finans/oran-araligi')) {
      return json(200, { kurlar: [{ paraBirimi: 'USD', tarih: '2026-10-10', alis: '41.200000', satis: '41.300000' }, { paraBirimi: 'USD', tarih: '2026-10-13', alis: '41.500000', satis: '41.600000' }], faizler: [] });
    }
    if (yol === '/finans/kur-ciftleri/ekle' || yol === '/finans/kur-ciftleri/guncelle') return json(200, {});
    if (yol === '/finans/oranlar/ekle') return faizYanit ? faizYanit() : json(200, { id: 1 });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}
function ac(adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MemoryRouter initialEntries={[adres]}><BildirimSaglayici><KurFaizSeridi /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
}
// Ekran genişliği: yalnız max-width sorgusu yanıtlanır (şeridin baktığı telefon sınırı).
function genislik(px: number) {
  vi.stubGlobal('matchMedia', (sorgu: string) => {
    const sinir = /max-width:\s*(\d+)px/.exec(sorgu);
    return { matches: sinir ? px <= Number(sinir[1]) : false, media: sorgu, addEventListener: () => undefined, removeEventListener: () => undefined };
  });
}
const yazmalar = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ortak kur ve faiz şeridi (939, 952 a, 953 a; 2238)', () => {
  it('giriş yapan herkese bildirilir: modül şeridi oturum işlemiyle', () => {
    expect(ustSeritler.map((s) => [s.anahtar, s.islem])).toEqual([['kur-faiz', 'oturum']]);
  });

  it('1089 a: panelde herkes grafiği görür, son 90 gün okunur; toplu yükleme yalnız finans.kur-yaz olana', async () => {
    const istekler = sunucuKur(['musteri-tedarikci.oku']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    expect(screen.getByText('Kur ve faiz grafiği')).toBeTruthy();
    await waitFor(() => expect(document.querySelector('.tc-kfg-ozet')?.textContent).toBe('41,5 13.10.2026en düşük 41,2 · en yüksek 41,5'));
    expect(istekler.some((i) => i.yol === '/finans/oran-araligi?baslangic=2026-07-15&bitis=2026-10-13')).toBe(true);
    expect(screen.queryByText('Toplu yükleme')).toBeNull();
    cleanup();
    sunucuKur(['finans.kur-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    expect(screen.getByText('Toplu yükleme')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Şablonu indir' })).toBeTruthy();
  });

  it('herkes alış / satış kurunu ve TRY yıllık faizlerini görür; eski kurun ve 30 günden eski oranın günü yazılır; finans işlemi yoksa form yok', async () => {
    const istekler = sunucuKur(['musteri-tedarikci.oku']);
    ac();
    expect((await screen.findByRole('button', { name: /^USD/ })).getAttribute('title')).toBe('Son kur girişi: bugün 09:44, Deneme Satinalma');
    expect(screen.queryByText(/Son kur girişi/)).toBeNull();
    expect(document.querySelector('[data-kfs="kur-USD"]')?.textContent).toBe('USD41,5 / 41,6arttı, önceki 41,2');
    expect(document.querySelector('[data-kfs="kur-EUR"]')?.textContent).toBe('EUR45,1 / 45,2azaldı, önceki 45,310.10');
    expect(document.querySelector('[data-kfs="kur-GBP"]')?.textContent).toBe('GBPyok');
    expect(document.querySelector('[data-kfs="faiz-kredi"]')?.textContent).toBe('Kredi%42arttı, önceki 40');
    expect(document.querySelector('[data-kfs="faiz-mevduat"]')?.textContent).toBe('Mevduat%3501.08');
    expect(document.querySelector('[data-kfs="faiz-politika"]')?.textContent).toBe('Politikayok');
    expect(document.querySelector('[data-kfs="son-giris"]')?.textContent).toBe('Son giriş bugün 09:44');
    expect(screen.queryByText('Güncelle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^USD/ }));
    expect(screen.getByText('Kur ve faiz girişi finans ve satın almadadır.')).toBeTruthy();
    expect(screen.getByText('Kredi: TRY %42 · USD yok · EUR yok')).toBeTruthy();
    expect(screen.getByText('USD 41,5 / 41,6')).toBeTruthy();
    expect(screen.getByText('TRY yıllık %42')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kurları kaydet' })).toBeNull();
    expect(screen.getByText('düzeltme')).toBeTruthy();
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('eskime sınırı 30 gündür', () => {
    expect(oranEskiMi('2026-09-13', '2026-10-13')).toBe(false);
    expect(oranEskiMi('2026-09-12', '2026-10-13')).toBe(true);
  });

  it('finans.kur-yaz bugünün alış ve satışını birlikte yazar: bugün girilmiş olan sürümüyle düzeltilir, girilmemiş olana satır açılır, değişmeyen gitmez', async () => {
    const istekler = sunucuKur(['finans.kur-yaz']);
    ac();
    // EUR eski, GBP hiç girilmemişken bile şerit "girilmedi" demez; son girişin günü ve saati yazar.
    expect(await screen.findByText('Son giriş bugün 09:44')).toBeTruthy();
    expect(screen.queryByText(/girilmedi/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^USD/ }));
    expect((screen.getByLabelText('USD alış') as HTMLInputElement).value).toBe('41,5');
    expect((screen.getByLabelText('USD satış') as HTMLInputElement).value).toBe('41,6');
    fireEvent.change(screen.getByLabelText('USD satış'), { target: { value: '41,75' } });
    fireEvent.change(screen.getByLabelText('EUR alış'), { target: { value: '45,2' } });
    fireEvent.change(screen.getByLabelText('EUR satış'), { target: { value: '45,3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kurları kaydet' }));
    await vi.waitFor(() => expect(yazmalar(istekler)).toHaveLength(2));
    expect(yazmalar(istekler).map((i) => [i.yol, i.govde])).toEqual([
      ['/finans/kur-ciftleri/guncelle', { paraBirimi: 'USD', alis: 41.5, satis: 41.75, tarih: '2026-10-13', surum: 2 }],
      ['/finans/kur-ciftleri/ekle', { paraBirimi: 'EUR', alis: 45.2, satis: 45.3, tarih: '2026-10-13' }],
    ]);
    // Kur çifti uçları tekrar korumalıdır: her yazma kendi istek kimliğiyle gider.
    const kimlikler = yazmalar(istekler).map((i) => i.kimlik);
    expect(kimlikler.every((k) => /^[0-9a-f-]{36}$/.test(k ?? ''))).toBe(true);
    expect(new Set(kimlikler).size).toBe(2);
  });

  it('eksik ya da ters kur çifti gönderilmez ve neden söylenir', async () => {
    const istekler = sunucuKur(['finans.kur-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    fireEvent.change(screen.getByLabelText('GBP alış'), { target: { value: '55' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kurları kaydet' }));
    expect(screen.getByRole('alert').textContent).toBe('GBP için alış ve satış ikisi de sıfırdan büyük olmalı.');
    fireEvent.change(screen.getByLabelText('GBP satış'), { target: { value: '54' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kurları kaydet' }));
    expect(screen.getByRole('alert').textContent).toBe('GBP satış kuru alıştan küçük olamaz.');
    expect(yazmalar(istekler)).toEqual([]);
  });

  it('yıllık faiz tür ve para birimi başına bugünden geçerli yazılır; yalnız değişen gider', async () => {
    const istekler = sunucuKur(['finans.kur-yaz']);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    expect((screen.getByLabelText('TRY kredi %') as HTMLInputElement).value).toBe('42');
    fireEvent.change(screen.getByLabelText('USD politika %'), { target: { value: '4,25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Faizi kaydet' }));
    await vi.waitFor(() => expect(yazmalar(istekler)).toHaveLength(1));
    expect(yazmalar(istekler)[0]?.govde).toEqual({ tur: 'politika', paraBirimi: 'USD', yillikYuzde: 4.25, gecerlilikBaslangic: '2026-10-13', not: null });
  });

  it('FNS-40: cevabı gelmeyen faiz gönderimi aynı istek kimliğiyle yinelenir', async () => {
    let kopar = true;
    const istekler = sunucuKur(['finans.kur-yaz'], () => { if (kopar) { kopar = false; throw new TypeError('ağ koptu'); } return json(200, { id: 1 }); });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    fireEvent.change(screen.getByLabelText('TRY mevduat %'), { target: { value: '36' } });
    fireEvent.click(screen.getByRole('button', { name: 'Faizi kaydet' }));
    await vi.waitFor(() => expect(yazmalar(istekler)).toHaveLength(2), { timeout: 4000 });
    const [ilk, yineleme] = yazmalar(istekler).map((i) => i.kimlik);
    expect(ilk).toMatch(/^[0-9a-f-]{36}$/);
    expect(yineleme).toBe(ilk);
  });

  it('2996 a: hiç kur ve faiz yokken tek satır; "Kur gir" yalnız finans.kur-yaz olana, tıklayınca giriş formu açılır', async () => {
    const BOS: OranOzeti = { ...OZET, kurlar: [], faizler: [], sonGiris: null, gecmis: [] };
    sunucuKur([], undefined, BOS);
    ac();
    const serit = await screen.findByRole('region', { name: 'Kur ve faiz' });
    expect(await within(serit).findByText('Bugünün kuru girilmedi')).toBeTruthy();
    expect(within(serit).queryByText('yok')).toBeNull();
    expect(within(serit).queryByText('Kur gir')).toBeNull();
    cleanup();
    sunucuKur(['finans.kur-yaz'], undefined, BOS);
    ac();
    fireEvent.click(await screen.findByText('Kur gir'));
    expect(await screen.findByRole('form', { name: 'Bugünün kuru' })).toBeTruthy();
  });

  it('özet okunamazsa şerit çizilmez', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/oturum')
      ? json(200, { kullanici: { id: 9, ad: 'Deneme', islemler: [] } })
      : json(500, { kod: 'SUNUCU', mesaj: 'Hata' }))));
    ac();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector('.tc-kfs')).toBeNull();
  });
});

describe('2667 b: telefonda şerit yalnız ana sayfa ve Finans sayfalarında', () => {
  it('360: öteki sayfada şerit yok, özet de okunmaz (boş satır kalmaz)', async () => {
    genislik(360);
    const istekler = sunucuKur(['musteri-tedarikci.oku']);
    ac('/uretim-emirleri');
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('region', { name: 'Kur ve faiz' })).toBeNull();
    expect(document.body.textContent).toBe('');
    expect(istekler.some((i) => i.yol === '/finans/oran-ozeti')).toBe(false);
  });

  it('360: ana sayfada ve Finans sayfalarında şerit görünür', async () => {
    genislik(360);
    for (const adres of ['/', '/finans', '/finans/kayitlar']) {
      sunucuKur(['musteri-tedarikci.oku']);
      ac(adres);
      expect(await screen.findByRole('region', { name: 'Kur ve faiz' })).toBeTruthy();
      cleanup();
    }
  });

  it('768 ve 1280: her sayfada şerit kalır (952 a)', async () => {
    for (const px of [768, 1280]) {
      genislik(px);
      sunucuKur(['musteri-tedarikci.oku']);
      ac('/uretim-emirleri');
      expect(await screen.findByRole('region', { name: 'Kur ve faiz' })).toBeTruthy();
      cleanup();
    }
  });
});

describe('Kur formu açıkken kuru başkası düzeltir', () => {
  const YENI: OranOzeti = { ...OZET, kurlar: OZET.kurlar.map((k) => (k.paraBirimi === 'USD' ? { ...k, alis: '42.000000', satis: '42.100000', surum: 3 } : k)) };
  const ac2 = async () => {
    sunucuKur(['finans.kur-yaz']);
    const d = cakismaSunucusu({ oku: (y) => y === '/finans/oran-ozeti', yeni: YENI, yaz: /kur-ciftleri\/guncelle$/, yeniSurum: 3 });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    fireEvent.change(screen.getByLabelText('USD satış'), { target: { value: '41,9' } });
    return d;
  };
  const kaydet = () => { fireEvent.click(screen.getByRole('button', { name: 'Kurları kaydet' })); };

  it.each(CAKISMA_YOLLARI)('%s: onun kuru silinmez', async (yol) => {
    const d = await ac2();
    expect(new Set(await baskasiYazarkenKaydet(yol, d, kaydet))).toEqual(new Set([409]));
  });

  it('"Kaydı yenile" onun kurunu forma getirir; üstüne yazılan kur kaydedilir', async () => {
    const d = await ac2();
    await baskasiYazarkenKaydet('arkada yenilendi', d, kaydet);
    expect(await screen.findAllByText(YENILE_ILETISI)).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    expect(screen.getByLabelText<HTMLInputElement>('USD satış').value).toBe('42,1');
    fireEvent.change(screen.getByLabelText('USD satış'), { target: { value: '42,3' } });
    kaydet();
    await waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
  });

  it('dokunulmayan para birimini başkası düzelttiyse o para birimi gönderilmez', async () => {
    sunucuKur(['finans.kur-yaz']);
    const d = cakismaSunucusu({ oku: (y) => y === '/finans/oran-ozeti', yeni: YENI, yaz: /kur-ciftleri\/(guncelle|ekle)$/, yeniSurum: 3, surumu: (g: { paraBirimi: string }) => (g.paraBirimi === 'EUR' ? 3 : null) });
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    fireEvent.change(screen.getByLabelText('EUR alış'), { target: { value: '45,5' } });
    fireEvent.change(screen.getByLabelText('EUR satış'), { target: { value: '45,6' } });
    expect(await baskasiYazarkenKaydet('arkada yenilendi', d, kaydet)).toEqual([200]);
    expect(d.istekler.map((x) => (x.govde as { paraBirimi: string }).paraBirimi)).toEqual(['EUR']);
  });

  it('kurlardan biri yazılıp sonraki reddedilirse yeniden kaydetmek kendi yazdığını çakışma saymaz', async () => {
    let ozet: OranOzeti = OZET;
    let eurHatali = true;
    const istekler: { yol: string; govde: { paraBirimi: string; satis: number; surum?: number } }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler: ['finans.kur-yaz'] } });
      if (yol === '/finans/oran-ozeti') return json(200, ozet);
      if (secenek?.method !== 'POST') return json(200, { kurlar: [], faizler: [] });
      const govde = JSON.parse(String(secenek.body)) as { paraBirimi: string; alis: number; satis: number; surum?: number };
      istekler.push({ yol, govde });
      if (govde.paraBirimi === 'EUR' && eurHatali) return json(400, { kod: 'DOGRULAMA', mesaj: 'Kur reddedildi.' });
      const usd = ozet.kurlar.find((k) => k.paraBirimi === 'USD')!;
      if (govde.paraBirimi === 'USD' && govde.surum !== usd.surum) return json(409, { kod: 'CAKISMA', mesaj: 'Eski sürüm' });
      if (govde.paraBirimi === 'USD') ozet = { ...ozet, kurlar: ozet.kurlar.map((k) => (k === usd ? { ...k, alis: govde.alis.toFixed(6), satis: govde.satis.toFixed(6), surum: k.surum + 1 } : k)) };
      return json(200, {});
    }));
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    fireEvent.change(screen.getByLabelText('USD satış'), { target: { value: '41,9' } });
    fireEvent.change(screen.getByLabelText('EUR alış'), { target: { value: '45,5' } });
    fireEvent.change(screen.getByLabelText('EUR satış'), { target: { value: '45,6' } });
    kaydet();
    await waitFor(() => { expect(document.querySelector('[data-kfs="kur-USD"]')?.textContent).toContain('41,9'); });
    eurHatali = false;
    kaydet();
    expect(await screen.findByText('Kurlar kaydedildi.')).toBeTruthy();
    expect(istekler.map((x) => x.govde.paraBirimi)).toEqual(['USD', 'EUR', 'EUR']);
  });
});

describe('Kurlardan biri yazılıp öteki kalınca aynı formda sürdürülür (5378)', () => {
  type Gonderilen = { paraBirimi: string; alis: number; satis: number; surum?: number };
  // Sunucu gibi: bugünün kuru varsa sürüm tutmalıdır, ikinci kez eklenmez. `reddet`: kuralla reddedilen para birimi.
  const canliSunucu = () => {
    const d = { ozet: OZET, istek: 0, reddet: 'EUR' };
    const koy = (p: string, alis: number, satis: number) => {
      d.ozet = { ...d.ozet, kurlar: d.ozet.kurlar.map((k) => (k.paraBirimi !== p ? k
        : { ...k, tarih: d.ozet.bugun, alis: alis.toFixed(6), satis: satis.toFixed(6), surum: k.tarih === d.ozet.bugun ? k.surum + 1 : 1 })) };
    };
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      const yol = adres.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 9, ad: 'Deneme', islemler: ['finans.kur-yaz'] } });
      if (yol === '/finans/oran-ozeti') return json(200, d.ozet);
      if (secenek?.method !== 'POST') return json(200, { kurlar: [], faizler: [] });
      const g = JSON.parse(String(secenek.body)) as Gonderilen;
      const k = d.ozet.kurlar.find((x) => x.paraBirimi === g.paraBirimi)!;
      const bugunku = k.tarih === d.ozet.bugun;
      d.istek += 1;
      if (d.reddet === g.paraBirimi) return json(400, { kod: 'DOGRULAMA', mesaj: 'Kur reddedildi.' });
      if (yol.endsWith('/ekle') ? bugunku : !bugunku || g.surum !== k.surum) return json(409, { kod: 'CAKISMA', mesaj: ESKI_SURUM_ILETISI });
      koy(g.paraBirimi, g.alis, g.satis);
      return json(200, {});
    }));
    return { d, koy, satis: (p: string) => Number(d.ozet.kurlar.find((k) => k.paraBirimi === p)?.satis) };
  };
  const yazKur = (ad: string, deger: string) => { fireEvent.change(screen.getByLabelText(ad), { target: { value: deger } }); };
  const kaydet = async (d: { istek: number }, beklenen: number) => {
    fireEvent.click(screen.getByRole('button', { name: 'Kurları kaydet' }));
    await waitFor(() => { expect(d.istek).toBe(beklenen); });
    await waitFor(() => { expect(screen.queryByRole('button', { name: 'Kurları kaydet' })?.hasAttribute('disabled') ?? false).toBe(false); });
  };
  // USD yazılır, EUR reddedilir; form açık kalır.
  const yarimYaz = async () => {
    const s = canliSunucu();
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^USD/ }));
    yazKur('USD satış', '41,9'); yazKur('EUR alış', '45,5'); yazKur('EUR satış', '45,6');
    await kaydet(s.d, 2);
    await waitFor(() => { expect(document.querySelector('[data-kfs="kur-USD"]')?.textContent).toContain('41,9'); });
    s.d.reddet = '';
    return s;
  };

  it('yazılan kur aynı formda bir daha düzeltilebilir; kendi yazdığı çakışma sayılmaz', async () => {
    const { d, satis } = await yarimYaz();
    yazKur('USD satış', '41,95');
    await kaydet(d, 4);
    expect([satis('USD'), satis('EUR')]).toEqual([41.95, 45.6]);
  });

  it('yazılan kuru sonra başkası düzelttiyse yeniden yazmak onunkini silmez', async () => {
    const { d, koy, satis } = await yarimYaz();
    koy('USD', 42, 42.5);
    yazKur('USD satış', '41,95');
    await kaydet(d, 3);
    await kaydet(d, 4);
    expect(satis('USD')).toBe(42.5);
    expect(screen.getByRole('button', { name: 'Kaydı yenile' })).toBeTruthy();
  });
});
