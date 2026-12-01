import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { KayitCevabi, KayitListesiCevabi, SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { FormListesi, KayitListesi } from './Formlar.tsx';
import { BolumAyarlari } from './BolumAyarlari.tsx';
import { FormTasarlayici } from './FormTasarlayici.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';
import { KaydaBagliFormlar } from './disari.ts';
import { kayitBelgesi } from './form-pdf.ts';
import { bagliAdresi, bagliSecenekleri } from './gorunum.ts';

// Yalnız Formlar bölümü yetkiye bakar; işlem listesi testte verilir (asıl denetim sunucudadır).
const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const LISTE = {
  sablonlar: [{ id: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', kategoriId: 1, durum: 'yayinda', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', guncelleme: null, surum: 4 }],
} satisfies SablonListesiCevabi;

const TASARIM = {
  id: 3,
  bilgi: { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [2] },
  durum: 'yayinda',
  icerik: { ogeler: [
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', ipucu: null, tur: 'bagli-alan', kaynak: 'firma', zorunlu: true },
    { anahtar: 'kontrol', baslik: 'Kontrol maddeleri', ipucu: null, tur: 'kontrol-maddeleri', maddeler: ['ORN-Ambalaj hasarsız'], udVar: true },
  ] },
  revizyonlar: [{ id: 9, revNo: '03', revTarihi: '2026-09-12', yayinlayan: 'ORN-Yönetici', zaman: '2026-09-12T08:00:00Z' }],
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
  cevaplar: {}, olcumSonuclari: {},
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
      ['sirket-formlari', 'form', 'formlar.sablon-yaz'], ['form-bolumleri', 'form', 'formlar.sablon-yaz'],
    ]);
  });

  it('liste yayındaki formu kategorisiyle, doküman no ve revizyonuyla gösterir', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, LISTE)));
    ac(<FormListesi />);
    const bag = await screen.findByRole('link', { name: /ORN-Giriş Kontrol Formu/ });
    expect(bag.getAttribute('href')).toBe('/formlar/3');
    expect(within(bag).getByText('ORN-FR-021 · Rev 03 · 12.09.2026')).toBeTruthy();
  });

  it('öğe eklenir ve taslak kaydı son okunan sürümle gider; başlık doküman no ve revizyonu taşır', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/tasarim')) return json(200, LISTE);
      if (adres.endsWith('/formlar/tasarim/3')) return json(200, TASARIM);
      if (adres.endsWith('/roller')) return json(200, { roller: [{ id: 2, ad: 'ORN-Kalite', yonetici: false }] });
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      if (adres.endsWith('/formlar/kategoriler')) return json(200, BOLUMLER);
      if (adres.endsWith('/formlar/tasarim/3/kaydet')) { gonderilen.push(JSON.parse(String(secenek?.body))); return json(200, { ...TASARIM, surum: 5 }); }
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<FormTasarlayici />);
    const baslik = await screen.findByRole('group', { name: 'Form başlığı' });
    expect(within(baslik).getByText('ORN-FR-021')).toBeTruthy();
    expect(within(baslik).getByText('12.09.2026')).toBeTruthy();
    const kaydet = screen.getByRole('button', { name: 'Taslağı kaydet' });
    expect((kaydet as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Tablo \/ ölçüm tablosu/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ölçüm tablosu yap' }));
    fireEvent.click(kaydet);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    const govde = gonderilen[0] as { surum: number; icerik: { ogeler: { tur: string; sutunlar?: { tur: string }[] }[] } };
    expect(govde.surum).toBe(4);
    expect(govde.icerik.ogeler.map((o) => o.tur)).toEqual(['bagli-alan', 'kontrol-maddeleri', 'tablo']);
    expect(govde.icerik.ogeler[2]?.sutunlar?.map((s) => s.tur)).toEqual(['metin', 'nominal', 'alt-tolerans', 'ust-tolerans', 'olculen']);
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
    const gonderilen: { adres: string; govde: unknown }[] = [];
    const istenen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      istenen.push(adres);
      if (adres.startsWith('/api/formlar/kayitlar?')) return json(200, { kayitlar: [], dahaVar: false } satisfies KayitListesiCevabi);
      if (adres.endsWith('/formlar/sablonlar')) return json(200, LISTE);
      if (adres.endsWith('/kayit-ac')) { gonderilen.push({ adres, govde: JSON.parse(String(secenek?.body)) }); return json(200, { ...KAYIT, id: 8 }); }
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
    await screen.findByRole('option', { name: 'ORN-FR-021 · ORN-Giriş Kontrol Formu' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Doldurulacak form' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Formu doldur' }));
    expect(await screen.findByText('kayıt sayfası')).toBeTruthy();
    expect(gonderilen).toEqual([{ adres: '/api/formlar/sablonlar/3/kayit-ac', govde: { baglam } }]);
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
    expect(screen.queryByRole('button', { name: 'Formu doldur' })).toBeNull();
  });
});

describe('Form bölümleri ve numara (4102)', () => {
  it('yeni form bölüm ister; doküman no boşsa sıradaki numara gösterilir ve boş gider, form taslak açılır', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
      if (adres.endsWith('/formlar/tasarim')) return json(200, gonderilen.length === 0 ? { sablonlar: [] } : { sablonlar: [{ ...LISTE.sablonlar[0], id: 9, durum: 'taslak' }] });
      if (adres.endsWith('/formlar/kategoriler')) return json(200, BOLUMLER);
      if (adres.includes('/formlar/tasarim/siradaki-no?kategoriId=2')) return json(200, { numara: 'ORN.İKY.FR.050' });
      if (adres.endsWith('/roller')) return json(200, { roller: [] });
      if (adres.endsWith('/kurum-logosu')) return json(200, { logo: null });
      if (adres.endsWith('/formlar/tasarim/ekle')) {
        gonderilen.push(JSON.parse(String(secenek?.body)));
        return json(200, { ...TASARIM, id: 9, bilgi: { ...TASARIM.bilgi, kod: 'ORN.İKY.FR.050', kategoriId: 2 }, durum: 'taslak', revizyonlar: [] });
      }
      if (adres.endsWith('/formlar/tasarim/9')) return json(200, { ...TASARIM, id: 9, durum: 'taslak', revizyonlar: [] });
      return json(404, { kod: 'BULUNAMADI', mesaj: 'yok' });
    }));
    ac(<FormTasarlayici />);
    const ac_ = await screen.findByRole('button', { name: 'Taslak aç' });
    fireEvent.change(screen.getByRole('textbox', { name: /^Form adı/ }), { target: { value: 'ORN-İzin Formu' } });
    expect((ac_ as HTMLButtonElement).disabled).toBe(true);
    const bolum = await screen.findByRole('combobox', { name: /^Bölüm/ });
    await screen.findByRole('option', { name: 'İKY · ORN-İnsan Kaynakları' });
    fireEvent.change(bolum, { target: { value: '2' } });
    expect(await screen.findByText('Boş bırakılırsa ORN.İKY.FR.050 verilir.')).toBeTruthy();
    fireEvent.click(ac_);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { bilgi: { kod: string; kategoriId: number } }).bilgi).toMatchObject({ kod: '', kategoriId: 2 });
    expect(await screen.findByText('Taslak', { selector: '.tc-frm-durum' })).toBeTruthy();
  });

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
});
