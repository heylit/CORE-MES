import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { KayitCevabi, KayitListesiCevabi, SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { KayitListesi } from './Formlar.tsx';
import { BolumAyarlari } from './BolumAyarlari.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';
import { KaydaBagliFormlar } from './disari.ts';
import { BOS_SATIR, kayitBelgesi, sablonBelgesi } from './form-pdf.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { bagliAdresi, bagliSecenekleri, ogeNumaralari, revizyonFarki, siradakiRevNo } from './gorunum.ts';

// Yalnız Formlar bölümü yetkiye bakar; işlem listesi testte verilir (asıl denetim sunucudadır).
const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
// Boş kâğıt PDF'i yazı tipi yüklemeden sahte baytla döner; model ayrı testte (sablonBelgesi) denetlenir.
const pdfCagrilari = vi.hoisted(() => [] as unknown[]);
vi.mock('./form-pdf.ts', async (asil) => ({
  ...await asil<object>(),
  sablonPdf: async (kagit: unknown) => { pdfCagrilari.push(kagit); return new Uint8Array([37, 80, 68, 70]); },
}));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const LISTE = {
  sablonlar: [{ id: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', guncelleme: null, surum: 4, doldurulur: true }],
} satisfies SablonListesiCevabi;

const TASARIM = {
  id: 3,
  bilgi: { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [2], herkesGorur: false, gorenRoller: [] },
  durum: 'yayinda',
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: true },
  ] },
  revizyonlar: [{ id: 9, revNo: '03', revTarihi: '2026-09-12', yayinlayan: 'ORN-Yönetici', zaman: '2026-09-12T08:00:00Z', ozet: 'ORN-Ölçüm tablosu eklendi' }],
  surum: 4,
} satisfies SablonTasarimCevabi;

function ac(icerik: ReactNode, adres = '/') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

const KAYIT = {
  id: 7, no: 'FK-2026-0007', durum: 'taslak',
  sablon: {
    sablonId: 3, surumId: 9, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12',
    icerik: { ogeler: [
      { anahtar: 'miktar', baslik: 'Miktar', ipucu: null, tur: 'alan', tip: 'sayi', zorunlu: true, birim: 'adet', secenekler: [] },
      { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
      { anahtar: 'olcum', baslik: 'Ölçüm sonuçları', ipucu: null, tur: 'tablo', satirEnCok: 50, sutunlar: [
        { ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Alt', tur: 'alt-tolerans' }, { ad: 'Üst', tur: 'ust-tolerans' }, { ad: 'Ölçülen', tur: 'olculen' },
      ] },
    ] },
  },
  cevaplar: {}, olcumSonuclari: {}, ekler: {}, ekGecmisi: [],
  hazirlayan: { id: 4, ad: 'ORN-Kalite Teknikeri' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, onaylayan: null, onayZamani: null,
  yazabilir: true, onaylayabilir: false, geriGonderme: null, baglam: null, surum: 1,
} satisfies KayitCevabi;

const BOLUMLER = { kategoriler: [
  { id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 1, surum: 1 }, { id: 2, kod: 'İKY', ad: 'ORN-İnsan Kaynakları', sablonSayisi: 0, surum: 3 },
] };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ortak Formlar (4016)', () => {
  it('tasarlayıcı Sistem Ayarları > Formlar altında ve yalnız şablon yazma işlemiyle görünür', () => {
    expect(ayarEkranlari.map((e) => [e.anahtar, e.bolum, e.islem])).toEqual([
      ['sirket-formlari', 'form', 'formlar.sablon-yaz'], ['form-bolumleri', 'form', 'formlar.ayar-yaz'],
    ]);
  });

  it('kayıt kâğıt düzeninde doldurulur: ölçüm yazarken RED görünür, uygun değil açıklama ister, taslak sürümle kaydedilir', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, KAYIT);
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      if (adres.endsWith('/formlar/kayitlar/7/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...KAYIT, surum: 2 }); }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    expect(await screen.findByText('Kayıt no FK-2026-0007')).toBeTruthy();
    expect(screen.getByText('ORN-Kalite Teknikeri · 30.11.2026 09:15')).toBeTruthy();
    // UD seçeneği şablonda kapalıysa sütun yok.
    expect(screen.queryByRole('radio', { name: 'ORN-Ambalaj hasarsız: UD' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: /^Miktar/ }), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('radio', { name: 'ORN-Ambalaj hasarsız: Uygun değil' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-Ambalaj hasarsız: açıklama' }), { target: { value: 'ORN-Ezik koli' } });
    const hucre = (ad: string) => screen.getByRole('textbox', { name: `1. satır ${ad}` });
    fireEvent.change(hucre('Ölçü'), { target: { value: 'Çap' } });
    fireEvent.change(hucre('Nominal'), { target: { value: '40' } });
    fireEvent.change(hucre('Alt'), { target: { value: '-0,1' } });
    fireEvent.change(hucre('Üst'), { target: { value: '+0,1' } });
    fireEvent.change(hucre('Ölçülen'), { target: { value: '40,2' } });
    expect(screen.getByText('RED')).toBeTruthy();
    fireEvent.change(hucre('Ölçülen'), { target: { value: '40,05' } });
    expect(screen.getByText('KABUL')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({
      surum: 1,
      cevaplar: {
        miktar: { deger: '12' },
        kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: 'ORN-Ezik koli' }] },
        olcum: { satirlar: [['Çap', '40', '-0,1', '+0,1', '40,05']] },
      },
    });
  });

  it('başkasının ya da onaydaki kaydı salt okunur açılır; kaydet düğmesi yoktur', async () => {
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, { ...KAYIT, yazabilir: false, durum: 'onay-bekliyor', cevaplar: { miktar: { deger: '5' } } });
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    const miktar = await screen.findByRole('textbox', { name: /^Miktar/ });
    expect((miktar as HTMLInputElement).disabled).toBe(true);
    expect((miktar as HTMLInputElement).value).toBe('5');
    expect(screen.getByText('Onay bekliyor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Taslağı kaydet' })).toBeNull();
  });

  // 4016-4: hazırlayan onaya gönderir (son cevaplarla); onaylayan onaylar ya da nedenle geri gönderir.
  it('hazırlayan formu son cevaplarla onaya gönderir', async () => {
    const gonderilen: [string, unknown][] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, KAYIT);
      if (adres.endsWith('/onaya-gonder')) { gonderilen.push([adres, JSON.parse(String(secenek?.body))]); return json(200, { ...KAYIT, durum: 'onay-bekliyor', yazabilir: false, surum: 2 }); }
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    fireEvent.change(await screen.findByRole('textbox', { name: /^Miktar/ }), { target: { value: '3' } });
    // Hazırlayanın taslağında onay düğmeleri yok (Test1 4016-4 N2).
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Geri gönder' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Onaya gönder' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual(['/api/formlar/kayitlar/7/onaya-gonder', { surum: 1, cevaplar: { miktar: { deger: '3' } } }]);
    expect(await screen.findByText('Onay bekliyor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onaya gönder' })).toBeNull();
  });

  it('onaylayan onaylar; geri göndermek neden ister ve nedenle gider', async () => {
    const gonderilen: [string, unknown][] = [];
    const bekleyen = { ...KAYIT, durum: 'onay-bekliyor', yazabilir: false, onaylayabilir: true, surum: 3 } satisfies KayitCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, bekleyen);
      if (adres.endsWith('/geri-gonder') || adres.endsWith('/onayla')) {
        gonderilen.push([adres.split('/').at(-1) ?? '', JSON.parse(String(secenek?.body))]);
        return json(200, { ...bekleyen, onaylayabilir: false, surum: 4 });
      }
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    expect(screen.queryByRole('button', { name: 'Taslağı kaydet' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Geri gönder' }));
    const kutu = screen.getByRole('textbox', { name: /Hazırlayan neyi düzeltmeli/ });
    const gonder = () => screen.getAllByRole('button', { name: 'Geri gönder' }).at(-1) as HTMLButtonElement;
    expect(gonder().disabled).toBe(true);
    fireEvent.change(kutu, { target: { value: 'ORN-Ölçüm eksik' } });
    fireEvent.click(gonder());
    await waitFor(() => expect(gonderilen).toEqual([['geri-gonder', { neden: 'ORN-Ölçüm eksik', surum: 3 }]]));
    cleanup();
    gonderilen.length = 0;
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(gonderilen).toEqual([['onayla', { surum: 3 }]]));
  });

  it('geri gönderilen formda neden, gönderen ve zaman formun üstünde görünür', async () => {
    const geri = { ...KAYIT, durum: 'geri-gonderildi', geriGonderme: { neden: 'ORN-Fotoğraf ekleyin', kisi: { id: 2, ad: 'ORN-Kalite Müdürü' }, zaman: '2026-12-01T10:05:00+03:00' } } satisfies KayitCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (adres.endsWith('/formlar/kayitlar/7') ? json(200, geri) : json(200, { logo: null }))));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    const not = await screen.findByRole('note');
    expect(not.textContent).toContain('Geri gönderildi · ORN-Kalite Müdürü · 01.12.2026 10:05');
    expect(not.textContent).toContain('ORN-Fotoğraf ekleyin');
    expect(screen.getByRole('button', { name: 'PDF indir' })).toBeTruthy();
  });

  it('PDF kâğıdı: başlık tablosu doküman no ve revizyonla, tek satırlık öğeler tek listede, kontrol ve ölçüm tabloları, imzalarda adlar', () => {
    const k = {
      ...KAYIT, durum: 'onaylandi',
      sablon: { ...KAYIT.sablon, yon: 'yatay', icerik: { ogeler: [
        { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
        ...KAYIT.sablon.icerik.ogeler,
      ] } },
      cevaplar: {
        tedarikci: { bagli: { id: 9, ad: 'ORN-TED-01' } }, miktar: { deger: '12' },
        kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: 'ORN-Ezik' }] }, olcum: { satirlar: [['Çap', '40', '-0,1', '+0,1', '40,2']] },
      },
      olcumSonuclari: { olcum: ['RED'] },
      onaylayan: { id: 2, ad: 'ORN-Kalite Müdürü' }, onayZamani: '2026-12-01T10:05:00+03:00',
    } satisfies KayitCevabi;
    const m = kayitBelgesi(k, null);
    expect(m.yon).toBe('yatay');
    expect(m.kagitBasligi).toEqual({ logo: null, ad: 'ORN-Giriş Kontrol Formu', kimlik: [
      { etiket: 'Doküman no', deger: 'ORN-FR-021' }, { etiket: 'Rev no', deger: '03' }, { etiket: 'Rev tarihi', deger: '12.09.2026' },
      { etiket: 'Bölüm', deger: 'Kalite' },
    ] });
    expect(m.bilgiler).toEqual([{ etiket: 'Kayıt no', deger: 'FK-2026-0007' }, { etiket: 'Durum', deger: 'Onaylandı' }]);
    expect(m.bolumler).toEqual([
      { tur: 'liste', satirlar: [{ etiket: '1. Tedarikçi', deger: 'ORN-TED-01' }, { etiket: '2. Miktar', deger: '12 adet' }] },
      { tur: 'baslik', metin: '3. Kontrol maddeleri' },
      { tur: 'tablo', sutunlar: expect.any(Array) as unknown, satirlar: [['ORN-Ambalaj hasarsız', 'Uygun değil', 'ORN-Ezik']] },
      { tur: 'baslik', metin: '4. Ölçüm sonuçları' },
      { tur: 'tablo', sutunlar: ['Ölçü', 'Nominal', 'Alt', 'Üst', 'Ölçülen', 'Sonuç'].map((baslik) => ({ baslik })), satirlar: [['Çap', '40', '-0,1', '+0,1', '40,2', 'RED']] },
    ]);
    expect(m.imzalar).toEqual(['Hazırlayan\nORN-Kalite Teknikeri\n30.11.2026 09:15', 'Onaylayan\nORN-Kalite Müdürü\n01.12.2026 10:05']);
  });

  it('kayıt listesi adresteki süzgeçle ister ve kayda bağlanır', async () => {
    const istenen: string[] = [];
    const LISTE_K = { kayitlar: [{ id: 7, no: 'FK-2026-0007', sablonId: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', revNo: '03', durum: 'taslak',
      hazirlayan: { id: 4, ad: 'ORN-Kalite Teknikeri' }, olusturma: '2026-11-30T09:15:00+03:00', guncelleme: null, baglam: null }], dahaVar: false } satisfies KayitListesiCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istenen.push(adres);
      if (adres.includes('/formlar/kayitlar')) return json(200, LISTE_K);
      return json(200, LISTE);
    }));
    ac(<KayitListesi />, '/formlar/kayitlar?sablon=3');
    const bag = await screen.findByRole('link', { name: /FK-2026-0007/ });
    expect(bag.getAttribute('href')).toBe('/formlar/kayitlar/7');
    expect(istenen.some((a) => a.endsWith('/formlar/kayitlar?sablonId=3'))).toBe(true);
  });
  it('uygun değilden uyguna dönünce açıklama silinir', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, KAYIT);
      if (adres.endsWith('/formlar/kayitlar/7/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...KAYIT, surum: 2 }); }
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    fireEvent.click(await screen.findByRole('radio', { name: 'ORN-Ambalaj hasarsız: Uygun değil' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'ORN-Ambalaj hasarsız: açıklama' }), { target: { value: 'ORN-Ezik koli' } });
    fireEvent.click(screen.getByRole('radio', { name: 'ORN-Ambalaj hasarsız: Uygun' }));
    expect(screen.queryByRole('textbox', { name: 'ORN-Ambalaj hasarsız: açıklama' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'ORN-Ambalaj hasarsız: Uygun değil' }));
    expect((screen.getByRole('textbox', { name: 'ORN-Ambalaj hasarsız: açıklama' }) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { cevaplar: unknown }).cevaplar).toEqual({ kontrol: { maddeler: [{ cevap: 'uygun-degil', aciklama: null }] } });
  });

  it('bağlı alan formun seçim ucundan; malzeme ve iş emri sahibinin seçim ucundan yalnız kod ve adla seçilir', () => {
    expect(bagliAdresi('firma', 7, 'tedarikci', ' ORN ')).toBe('/formlar/kayitlar/7/secim-ara?oge=tedarikci&q=ORN');
    expect(bagliAdresi('kisi', 7, 'dof', 'kal')).toBe('/formlar/kayitlar/7/secim-ara?oge=dof&q=kal');
    expect(bagliAdresi('malzeme', 7, 'parca', 'ORN-MLZ')).toBe('/malzemeler/secim-ara?q=ORN-MLZ');
    expect(bagliAdresi('is-emri', 7, 'emir', 'E 1&')).toBe('/uretim-emirleri/secim-ara?q=E%201%26');
    const formun = { sonuclar: [{ id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A', aciklama: null }] };
    expect(bagliSecenekleri('firma', formun)).toEqual(formun.sonuclar);
    const sahip = (aktif: boolean, ad: string) => ({ sonuclar: [{ id: 4, kod: 'ORN-04', ad, aktif, ust: null }], dahaVar: false });
    expect(bagliSecenekleri('malzeme', sahip(true, 'ORN-Flanş'))).toEqual([{ id: 4, ad: 'ORN-04 ORN-Flanş', aciklama: null }]);
    expect(bagliSecenekleri('malzeme', sahip(false, 'ORN-Flanş'))).toEqual([{ id: 4, ad: 'ORN-04 ORN-Flanş', aciklama: 'Pasif' }]);
    // İş emrinde kayda emir no yazılır; parça ve kapalılık yalnız seçenekte görünür.
    expect(bagliSecenekleri('is-emri', sahip(true, 'ORN-P-1 ORN-Mil'))).toEqual([{ id: 4, ad: 'ORN-04', aciklama: 'ORN-P-1 ORN-Mil' }]);
    expect(bagliSecenekleri('is-emri', sahip(false, ''))).toEqual([{ id: 4, ad: 'ORN-04', aciklama: 'Kapalı' }]);
  });

  it('bağlı alan ve faaliyet sorumlusu formun seçim ucundan seçilir, adıyla kaydedilir; kayda bağlı form bağlı kaydı gösterir', async () => {
    const gonderilen: unknown[] = [];
    const aranan: string[] = [];
    const kayit = {
      ...KAYIT,
      baglam: { tur: 'emir', id: 55, ad: 'ORN-E-0055' },
      sablon: { ...KAYIT.sablon, icerik: { ogeler: [
        { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
        { anahtar: 'dof', baslik: 'Faaliyetler', ipucu: null, tur: 'faaliyet-tablosu' },
      ] } },
    } satisfies KayitCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.startsWith('/api/formlar/kayitlar/7/secim-ara?')) {
        aranan.push(adres.slice('/api/formlar/kayitlar/7/secim-ara?'.length));
        return json(200, { sonuclar: adres.includes('oge=dof')
          ? [{ id: 3, ad: 'ORN-Kalite Teknikeri', aciklama: null }]
          : [{ id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A', aciklama: null }] });
      }
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, kayit);
      if (adres.endsWith('/formlar/kayitlar/7/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...kayit, surum: 2 }); }
      return json(200, { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    expect(await screen.findByText('Üretim emri: ORN-E-0055')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tedarikçi: seç' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Tedarikçi ara' }), { target: { value: 'ORN' } });
    fireEvent.click(await screen.findByRole('option', { name: /ORN-TED-01/ }));
    expect(screen.getByRole('group', { name: 'Tedarikçi' }).textContent).toContain('ORN-TED-01 Ornek Tedarikci A');
    fireEvent.change(screen.getByRole('textbox', { name: '1. faaliyet' }), { target: { value: 'ORN-Talimat güncellenecek' } });
    fireEvent.click(screen.getByRole('button', { name: '1. faaliyet sorumlusu: seç' }));
    fireEvent.change(screen.getByRole('combobox', { name: '1. faaliyet sorumlusu ara' }), { target: { value: 'kal' } });
    fireEvent.keyDown(await screen.findByRole('option', { name: /ORN-Kalite Teknikeri/ }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: '1. faaliyet sorumlusu ara' }), { key: 'Enter' });
    expect(aranan).toEqual(['oge=tedarikci&q=ORN', 'oge=dof&q=kal']);
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { cevaplar: unknown }).cevaplar).toEqual({
      tedarikci: { bagli: { id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A' } },
      dof: { faaliyetler: [{ faaliyet: 'ORN-Talimat güncellenecek', sorumluId: 3, sorumluAd: 'ORN-Kalite Teknikeri', termin: null, durum: 'acik' }] },
    });
  });

  it('kaydın sayfasındaki Formlar bölümü o kayda bağlı formları listeler ve yeni formu bağlamıyla açar', async () => {
    const gonderilen: { adres: string; govde: unknown; kimlik: string | undefined }[] = [];
    const istenen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      istenen.push(adres);
      if (adres.startsWith('/api/formlar/kayitlar?')) return json(200, { kayitlar: [], dahaVar: false } satisfies KayitListesiCevabi);
      if (adres.endsWith('/formlar/sablonlar')) return json(200, { sablonlar: [...LISTE.sablonlar, { ...LISTE.sablonlar[0], id: 4, ad: 'ORN-Yalnız kalite', doldurulur: false }] });
      if (adres.endsWith('/kayit-ac')) {
        gonderilen.push({ adres, govde: JSON.parse(String(secenek?.body)), kimlik: (secenek?.headers as Record<string, string> | undefined)?.[ISTEK_KIMLIGI_BASLIGI] });
        if (gonderilen.length === 1) throw new TypeError('kesildi');
         return json(200, { ...KAYIT, id: 8 }); }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    const baglam = { tur: 'emir' as const, id: 55, ad: 'ORN-E-0055' };
    yetki.liste = ['formlar.oku', 'formlar.doldur'];
    ac(
      <Routes>
        <Route path="/" element={<KaydaBagliFormlar baglam={baglam} />} />
        <Route path="/formlar/kayitlar/:id" element={<p>kayıt sayfası</p>} />
      </Routes>,
    );
    expect(await screen.findByText('Bu kayda bağlı form yok.')).toBeTruthy();
    expect(istenen).toContain('/api/formlar/kayitlar?baglamTur=emir&baglamId=55');
    fireEvent.click(screen.getByRole('button', { name: 'Form ekle' }));
    await screen.findByRole('list', { name: 'Doldurulabilen formlar' });
    // Kişinin dolduramadığı form listede yoktur.
    expect(screen.queryByText('ORN-Yalnız kalite')).toBeNull();
    const ara = screen.getByRole('searchbox', { name: 'Form ara' });
    fireEvent.change(ara, { target: { value: 'orn-yok' } });
    expect(screen.getByText('Bu aramada form yok.')).toBeTruthy();
    fireEvent.change(ara, { target: { value: 'GİRİŞ' } });
    fireEvent.click(screen.getByRole('button', { name: /^ORN-Giriş Kontrol Formu/ }));
    expect((await screen.findByRole('alert')).textContent).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^ORN-Giriş Kontrol Formu/ }));
    expect(await screen.findByText('kayıt sayfası')).toBeTruthy();
    expect(gonderilen.map((g) => [g.adres, g.govde])).toEqual([['/api/formlar/sablonlar/3/kayit-ac', { baglam }], ['/api/formlar/sablonlar/3/kayit-ac', { baglam }]]);
    // Cevabı kaybolan istek aynı kimlikle yinelenir: ikinci kayıt açılmaz.
    expect(gonderilen[1]?.kimlik).toBe(gonderilen[0]?.kimlik);
  });

  it('düzenleme penceresindeki bölüm sayfadan ayrılmaz: form eklenir, yeni sekmede açılır', async () => {
    const pencere = vi.fn();
    let eklendi = false;
    vi.stubGlobal('open', pencere);
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => json(200, adres.includes('/formlar/kayitlar') ? { kayitlar: eklendi ? [{ id: 8, no: 'FK-2026-0007', sablonId: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', revNo: '03', durum: 'taslak', hazirlayan: null, olusturma: '2026-12-24T08:00:00.000Z', guncelleme: null, baglam: null }] : [], dahaVar: false } : adres.endsWith('/kayit-ac') ? (eklendi = true, { ...KAYIT, id: 8 }) : LISTE)));
    yetki.liste = ['formlar.oku', 'formlar.doldur'];
    ac(<Routes><Route path="/" element={<KaydaBagliFormlar sayfadaKal baglam={{ tur: 'istasyon', id: 5, ad: 'ORN-T5' }} />} /></Routes>);
    expect(await screen.findByText('İstasyonun formları: ORN-T5. Yeni sekmede açılır.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Form ekle' }));
    fireEvent.click(await screen.findByRole('button', { name: /^ORN-Giriş Kontrol Formu/ }));
    expect(await screen.findByText('FK-2026-0007 eklendi.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Doldur' }));
    expect(pencere).toHaveBeenCalledWith('/formlar/kayitlar/8', '_blank', 'noopener');
    // Eklenen form listede hemen görünür ve o da yeni sekmede açılır.
    expect((await screen.findByRole('link', { name: /FK-2026-0007/ })).getAttribute('target')).toBe('_blank');
  });

  it('Formlar bölümü okuma yetkisi yoksa çizilmez ve istek atmaz; yalnız okuyana form açma yoktur', async () => {
    const istenen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istenen.push(adres); return json(200, adres.includes('/formlar/kayitlar') ? { kayitlar: [], dahaVar: false } : LISTE); }));
    const baglam = { tur: 'emir' as const, id: 55, ad: 'ORN-E-0055' };
    yetki.liste = [];
    ac(<KaydaBagliFormlar baglam={baglam} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Formlar')).toBeNull();
    expect(istenen.filter((a) => a.includes('/formlar/'))).toEqual([]);
    cleanup();
    yetki.liste = ['formlar.oku'];
    ac(<KaydaBagliFormlar baglam={baglam} />);
    expect(await screen.findByText('Bu kayda bağlı form yok.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Form ekle' })).toBeNull();
  });
});

describe('Form bölümleri ve numara (4102)', () => {
  it('bölüm ayarı kod ve adı sürümle kaydeder; önek yeni numaranın örneğini gösterir', async () => {
    const gonderilen: { adres: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (secenek?.method === 'POST') gonderilen.push({ adres, govde: JSON.parse(String(secenek.body)) });
      if (adres.endsWith('/formlar/kategoriler')) return json(200, BOLUMLER);
      if (adres.endsWith('/formlar/tasarim/ayar') && secenek?.method === 'POST') return json(200, { numaraOneki: 'ORN', surum: 2 });
      if (adres.endsWith('/formlar/tasarim/ayar')) return json(200, { numaraOneki: null, surum: 1 });
      if (adres.endsWith('/formlar/tasarim/kategoriler/2/kaydet')) return json(200, BOLUMLER);
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<BolumAyarlari />);
    const satir = await screen.findByRole('form', { name: 'Bölüm ORN-İnsan Kaynakları' });
    expect(within(satir).getByText('0 form')).toBeTruthy();
    fireEvent.change(within(satir).getByRole('textbox', { name: /^Ad/ }), { target: { value: 'ORN-İK' } });
    fireEvent.click(within(satir).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({ adres: '/api/formlar/tasarim/kategoriler/2/kaydet', govde: { kod: 'İKY', ad: 'ORN-İK', surum: 3 } });

    const onek = screen.getByRole('textbox', { name: /^Önek/ });
    fireEvent.change(onek, { target: { value: 'orn' } });
    expect(screen.getByText('Yeni numara: ORN.KOD.FR.001')).toBeTruthy();
    fireEvent.submit(onek.closest('form') as HTMLFormElement);
    await waitFor(() => expect(gonderilen).toHaveLength(2));
    expect(gonderilen[1]).toEqual({ adres: '/api/formlar/tasarim/ayar', govde: { numaraOneki: 'orn', surum: 1 } });
  });

  it('boş kâğıt PDF modeli: bölüm başlık tablosunda, TASLAK bilgide, tabloda boş satırlar, kontrol maddelerinde açıklama sütunu, imza kutuları', () => {
    const m = sablonBelgesi({
      ad: 'ORN-Giriş Kontrol Formu', kod: 'ORN.KAL.FR.003', yon: 'dikey', revNo: null, revTarihi: null, bolum: 'ORN-Kalite', taslak: true,
      icerik: { ogeler: [
        ...TASARIM.icerik.ogeler,
        { anahtar: 'olcum', baslik: 'Ölçüm', ipucu: null, tur: 'tablo', satirEnCok: 50, sutunlar: [{ ad: 'Ölçü', tur: 'metin' }, { ad: 'Nominal', tur: 'nominal' }, { ad: 'Ölçülen', tur: 'olculen' }] },
        { anahtar: 'not', baslik: 'Not', ipucu: null, tur: 'sabit-metin', metin: 'ORN-Bilgi' },
        { anahtar: 'kisa', baslik: 'Kısa tablo', ipucu: null, tur: 'tablo', satirEnCok: 2, sutunlar: [{ ad: 'Açıklama', tur: 'metin' }] },
        { anahtar: 'udsuz', baslik: 'UD yok', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Madde A'], udVar: false },
        { anahtar: 'puan', baslik: 'Puan', ipucu: null, tur: 'puan-tablosu', olcutler: [{ ad: 'ORN-Teslim', agirlik: 2 }], olcek: 4, esik: null },
        { anahtar: 'faaliyet', baslik: 'Faaliyetler', ipucu: null, tur: 'faaliyet-tablosu' },
      ] },
    }, null);
    expect(m.kagitBasligi?.kimlik.map((k) => k.deger)).toEqual(['ORN.KAL.FR.003', '—', '—', 'ORN-Kalite']);
    expect(m.bilgiler).toEqual([{ etiket: 'Durum', deger: 'TASLAK (yayınlanmadı)' }]);
    const tablolar = m.bolumler.filter((b) => b.tur === 'tablo');
    expect(tablolar[0]?.sutunlar.map((s) => s.baslik)).toEqual(['Madde', 'Uygun', 'Uygun değil', 'UD', 'Açıklama']);
    expect(tablolar[1]?.sutunlar.map((s) => s.baslik)).toEqual(['Ölçü', 'Nominal', 'Ölçülen', 'Sonuç']);
    expect(tablolar[0]?.satirlar).toEqual([['ORN-Ambalaj hasarsız', '', '', '', '']]);
    expect(tablolar[1]?.satirlar).toHaveLength(BOS_SATIR);
    expect(tablolar[2]?.satirlar).toHaveLength(2);
    expect(tablolar[3]?.sutunlar.map((s) => s.baslik)).toEqual(['Madde', 'Uygun', 'Uygun değil', 'Açıklama']);
    expect(tablolar[4]?.sutunlar.map((s) => s.baslik)).toEqual(['Ölçüt', 'Ağırlık', 'Puan (1-4)']);
    expect(tablolar[4]?.satirlar).toEqual([['ORN-Teslim', '2', '']]);
    expect(tablolar[5]?.satirlar).toHaveLength(3);
    // Sabit metin numara almaz: ondan sonraki tablo 4. öğedir.
    expect(m.bolumler.filter((b) => b.tur === 'baslik').map((b) => b.metin)).toEqual([
      '2. Kontrol maddeleri', '3. Ölçüm', '4. Kısa tablo', '5. UD yok', '6. Puan', '7. Faaliyetler',
    ]);
    expect(m.imzalar).toEqual(['Hazırlayan', 'Onaylayan']);
    const yayinda = sablonBelgesi({ ad: 'x', kod: 'y', yon: 'dikey', revNo: '01', revTarihi: '2026-11-01', bolum: null, taslak: false, icerik: { ogeler: [] } }, null);
    expect(yayinda.bilgiler).toEqual([]);
  });
});

// 4102-2b: bölüm başlığı, imza kutuları, yarım genişlikli alan ve başlıkta gizlilik derecesi.
const YENI_OGELER = [
  { anahtar: 'tarih', baslik: 'Tarih', ipucu: null, tur: 'alan', tip: 'tarih', zorunlu: true, birim: null, secenekler: [], yarim: true },
  { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: 'ORN-Faturadaki ad', tur: 'bagli-alan', kaynak: 'firma', zorunlu: true, yarim: true },
  { anahtar: 'giris', baslik: 'Giriş kontrolü', ipucu: null, tur: 'bolum-basligi' },
  { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: false },
  { anahtar: 'not', baslik: 'Not', ipucu: null, tur: 'sabit-metin', metin: 'ORN-Bilgi' },
  { anahtar: 'miktar', baslik: 'Miktar', ipucu: null, tur: 'alan', tip: 'sayi', zorunlu: false, birim: 'adet', secenekler: [] },
  { anahtar: 'imzalar', baslik: 'İmzalar', ipucu: null, tur: 'imza-kutulari', roller: ['ORN-Hazırlayan', 'ORN-Kontrol eden', 'ORN-Onaylayan'] },
] satisfies SablonTasarimCevabi['icerik']['ogeler'];

describe('Yeni öğe türleri ve başlıkta gizlilik (4102-2b)', () => {
  it('numara: bölüm başlığı üst numara, içindekiler alt numara; önceki öğeler tekrarlanmaz; sabit metin ve imza numarasız', () => {
    expect(ogeNumaralari(YENI_OGELER)).toEqual(['1', '2', '3', '3.1', null, '3.2', null]);
    expect(ogeNumaralari([...YENI_OGELER, { anahtar: 'b2', baslik: 'Sonuç', ipucu: null, tur: 'bolum-basligi' }, ...YENI_OGELER.slice(5, 6)])).toEqual(['1', '2', '3', '3.1', null, '3.2', null, '4', '4.1']);
    expect(ogeNumaralari(YENI_OGELER.filter((o) => o.tur !== 'bolum-basligi'))).toEqual(['1', '2', '3', null, '4', null]);
  });

  it('doldurma kâğıdı aynı numarayı, yarım alanı, imza kutularını ve başlıkta gizlilik ile bölümü gösterir', async () => {
    const kayit = { ...KAYIT, sablon: { ...KAYIT.sablon, icerik: { ogeler: YENI_OGELER, gizlilik: 'hizmete-ozel' } } } satisfies KayitCevabi;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      if (adres.endsWith('/formlar/kayitlar/7')) return json(200, kayit);
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    const baslik = await screen.findByRole('group', { name: 'Form başlığı' });
    expect(within(baslik).getByText('HİZMETE ÖZEL')).toBeTruthy();
    expect(within(baslik).getByText('Kalite')).toBeTruthy();
    const bolum = screen.getByRole('heading', { name: /Giriş kontrolü/ });
    expect(bolum.textContent).toMatch(/^3Giriş/);
    expect(bolum.closest('li')?.className).toContain('tc-frm-bolum-basligi');
    expect(screen.getByRole('heading', { name: /Miktar/ }).textContent).toMatch(/^3\.2Miktar/);
    expect(screen.getByRole('heading', { name: /^\d*Tarih/ }).closest('li')?.className).toContain('tc-frm-yarim');
    expect(screen.getByText('ORN-Kontrol eden')).toBeTruthy();
  });

  it('PDF: gizlilik başlığın en üstünde, bölüm sayfanın üstünde; bölüm numarası, imza kutuları tablosu, alanın ipucu boş satırın notunda', () => {
    const m = sablonBelgesi({
      ad: 'ORN-Giriş Kontrol Formu', kod: 'ORN.KAL.FR.003', yon: 'dikey', revNo: '01', revTarihi: '2026-11-01', bolum: 'ORN-Kalite', taslak: false,
      icerik: { ogeler: YENI_OGELER, gizlilik: 'hizmete-ozel' },
    }, null);
    expect(m.kagitBasligi?.kimlik.map((k) => k.etiket)).toEqual(['Gizlilik', 'Doküman no', 'Rev no', 'Rev tarihi', 'Bölüm']);
    expect(m.kagitBasligi?.kimlik[0]?.deger).toBe('HİZMETE ÖZEL');
    expect(m.bolumler[0]).toEqual({ tur: 'liste', satirlar: [
      { etiket: '1. Tarih', deger: '', not: null }, { etiket: '2. Tedarikçi', deger: '', not: 'ORN-Faturadaki ad' },
    ] });
    expect(m.bolumler.filter((b) => b.tur === 'baslik').map((b) => b.metin)).toEqual(['3. Giriş kontrolü', '3.1. Kontrol maddeleri', 'İmzalar']);
    const imza = m.bolumler.at(-1);
    expect(imza?.tur === 'tablo' && imza.sutunlar.map((s) => s.baslik)).toEqual(['ORN-Hazırlayan', 'ORN-Kontrol eden', 'ORN-Onaylayan']);
    const gizlisiz = sablonBelgesi({ ad: 'x', kod: 'y', yon: 'dikey', revNo: null, revTarihi: null, bolum: null, taslak: false, icerik: { ogeler: [] } }, null);
    expect(gizlisiz.kagitBasligi?.kimlik.map((k) => k.etiket)).toEqual(['Doküman no', 'Rev no', 'Rev tarihi']);
  });
});

describe('Revizyon geçmişi (4102-3)', () => {
  it('sonraki rev no son revizyonun bir fazlası, en az iki hane; ilk yayın 00; sayı olmayan rev no öneri vermez', () => {
    expect(siradakiRevNo([])).toBe('00');
    expect(siradakiRevNo([{ revNo: '01' }, { revNo: '00' }])).toBe('02');
    expect(siradakiRevNo([{ revNo: '09' }])).toBe('10');
    expect(siradakiRevNo([{ revNo: '1' }])).toBe('02');
    expect(siradakiRevNo([{ revNo: '099' }])).toBe('100');
    expect(siradakiRevNo([{ revNo: '009' }])).toBe('010');
    expect(siradakiRevNo([{ revNo: 'A' }])).toBe('');
  });

  it('fark: eklenen, çıkarılan, değişen öğe, gizlilik ve sıra ayrı satır; aynı içerikte fark yok', () => {
    const [a, b, c] = YENI_OGELER;
    if (!a || !b || !c) throw new Error('örnek eksik');
    const eski = { ogeler: [a, b], gizlilik: null };
    expect(revizyonFarki(eski, eski)).toEqual([]);
    expect(revizyonFarki(eski, { ogeler: [{ ...a, baslik: 'Tarih (gün)' }, c], gizlilik: 'tasnif-disi' })).toEqual([
      { tur: 'degisti', baslik: 'Gizlilik derecesi' }, { tur: 'degisti', baslik: 'Tarih (gün)' }, { tur: 'eklendi', baslik: 'Giriş kontrolü' }, { tur: 'cikti', baslik: 'Tedarikçi' },
    ]);
    expect(revizyonFarki(eski, { ogeler: [b, a], gizlilik: null })).toEqual([{ tur: 'degisti', baslik: 'Öğe sırası' }]);
  });

});

describe('Izgara ve basılı satır (4886)', () => {
  const OGELER = [
    { anahtar: 'b', baslik: 'ORN-Kontrol', ipucu: null, tur: 'bolum-basligi' },
    { anahtar: 'g', baslik: 'ORN-Kontrol', ipucu: null, tur: 'izgara', satir: 3, sutun: 2, hucreler: [
      { s: 0, k: 0, ss: 1, ks: 2, rol: 'baslik', metin: 'ORN-Ölçü' }, { s: 1, k: 0, ss: 2, ks: 1, rol: 'baslik', metin: 'ORN-Delik' },
    ] },
    { anahtar: 't', baslik: 'ORN-Liste', ipucu: null, tur: 'tablo', satirEnCok: 50, bosSatir: 1, sabitSatirlar: [['ORN-Vida', '']], sutunlar: [{ ad: 'Kalem', tur: 'metin' }, { ad: 'Adet', tur: 'sayi' }] },
  ] satisfies KayitCevabi['sablon']['icerik']['ogeler'];
  const kayit = (ek: Partial<KayitCevabi> = {}): KayitCevabi => ({ ...KAYIT, sablon: { ...KAYIT.sablon, icerik: { ogeler: OGELER, kagit: 'A3' } }, ...ek });
  const sayfa = async (k: KayitCevabi) => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...k, surum: 2 }); }
      return json(200, adres.endsWith('/formlar/kayitlar/7') ? k : { logo: null });
    }));
    ac(<Routes><Route path="/formlar/kayitlar/:id" element={<KayitSayfasi />} /></Routes>, '/formlar/kayitlar/7');
    await screen.findByText('Kayıt no FK-2026-0007');
    return gonderilen;
  };

  it('hücreler başlığıyla okunur, ok tuşu alt hücreye geçer; silinen hücre ve basılı yazı gönderilende doğru durur', async () => {
    const gonderilen = await sayfa(kayit());
    const birinci = screen.getByRole('textbox', { name: 'ORN-Delik, ORN-Ölçü, 2. satır 2. sütun' });
    const ikinci = screen.getByRole('textbox', { name: 'ORN-Delik, ORN-Ölçü, 3. satır 2. sütun' });
    fireEvent.change(birinci, { target: { value: '12,5' } });
    fireEvent.change(ikinci, { target: { value: '9' } });
    fireEvent.change(ikinci, { target: { value: '' } });
    birinci.focus();
    fireEvent.keyDown(birinci, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(ikinci);
    // Basılı yazı kutu değildir, satırı silinmez; boş satır silinir.
    expect(screen.queryByRole('textbox', { name: '1. satır Kalem' })).toBeNull();
    expect(screen.queryByRole('button', { name: '1. satırı sil' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2. satırı sil' }));
    fireEvent.change(screen.getByRole('textbox', { name: '1. satır Adet' }), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taslağı kaydet' }));
    await waitFor(() => expect(gonderilen).toEqual([{ surum: 1, cevaplar: { g: { hucreler: { '1-1': '12,5' } }, t: { satirlar: [['ORN-Vida', '4']] } } }]));
  });

  it('kapalı kayıtta hücreler düz yazıdır; bölüm adı ızgarada yinelenmez', async () => {
    await sayfa(kayit({ yazabilir: false, durum: 'onaylandi', cevaplar: { g: { hucreler: { '1-1': '12,5' } } } }));
    const tablo = screen.getByRole('table', { name: 'ORN-Kontrol' });
    expect(within(tablo).queryByRole('textbox')).toBeNull();
    expect(within(tablo).getByText('12,5')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'ORN-Kontrol' }).map((h) => h.className)).toEqual(['tc-frm-oge-baslik', 'tc-gizli-etiket']);
  });

  it('kâğıt modeli: hücre değeri yerinde, basılı satır doldurulmasa da basılır, A3', () => {
    const m = kayitBelgesi(kayit({ cevaplar: { g: { hucreler: { '1-1': '12,5' } } } }), null);
    expect(m.kagit).toBe('A3');
    expect(m.bolumler.filter((b) => b.tur === 'baslik').map((b) => b.metin)).toEqual(['1. ORN-Kontrol', '1.1. ORN-Liste']);
    const g = m.bolumler.find((b) => b.tur === 'izgara');
    expect(g?.satirlar.flat().find((h) => h.s === 1 && h.k === 1)?.metin).toBe('12,5');
    expect(m.bolumler.find((b) => b.tur === 'tablo')?.satirlar).toEqual([['ORN-Vida', '']]);
    const bos = sablonBelgesi({ ad: 'ORN', kod: 'ORN-1', yon: 'dikey', revNo: null, revTarihi: null, bolum: null, taslak: true, icerik: { ogeler: OGELER } }, null);
    expect(bos.bolumler.find((b) => b.tur === 'tablo')?.satirlar).toEqual([['ORN-Vida', ''], ['', '']]);
  });
});
