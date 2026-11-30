import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { KayitCevabi, KayitListesiCevabi, SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { KayitSayfasi } from './FormDoldur.tsx';
import { FormListesi, KayitListesi } from './Formlar.tsx';
import { FormTasarlayici } from './FormTasarlayici.tsx';
import { ayarEkranlari } from './ayar-ekranlari.tsx';
import { KaydaBagliFormlar } from './disari.ts';
import { bagliSecim } from './gorunum.ts';

// Yalnız Formlar bölümü yetkiye bakar; işlem listesi testte verilir (asıl denetim sunucudadır).
const yetki = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => yetki.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => yetki.liste.includes(i)) }),
}));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const LISTE = {
  sablonlar: [{ id: 3, kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', durum: 'yayinda', yon: 'dikey', revNo: '03', revTarihi: '2026-09-12', guncelleme: null, surum: 4 }],
} satisfies SablonListesiCevabi;

const TASARIM = {
  id: 3,
  bilgi: { kod: 'ORN-FR-021', ad: 'ORN-Giriş Kontrol Formu', kategori: 'Kalite', yon: 'dikey', dolduranRoller: [], onaylayanRoller: [2] },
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
  yazabilir: true, baglam: null, surum: 1,
} satisfies KayitCevabi;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ortak Formlar (4016)', () => {
  it('tasarlayıcı Sistem Ayarları > Formlar altında ve yalnız şablon yazma işlemiyle görünür', () => {
    expect(ayarEkranlari.map((e) => [e.anahtar, e.bolum, e.islem])).toEqual([['sirket-formlari', 'form', 'formlar.sablon-yaz']]);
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

  it('arama satırından yalnız o türün kaydı seçilir; istasyonda makine, ölçü aletinde eylem satırı seçilmez', () => {
    const satir = (tur: 'firma' | 'istasyon' | 'olcuAleti' | 'malzeme', anahtar: string, baslik: string, aciklama: string | null = null) => ({ tur, anahtar, baslik, aciklama });
    expect(bagliSecim('firma', satir('firma', 'firma#9', 'ORN-TED-01', 'Ornek Tedarikci A · Tedarikçi'))).toEqual({ id: 9, ad: 'ORN-TED-01 Ornek Tedarikci A' });
    expect(bagliSecim('firma', satir('firma', 'firma#10', 'Ornek Kodsuz', 'Müşteri · Pasif'))).toEqual({ id: 10, ad: 'Ornek Kodsuz' });
    expect(bagliSecim('malzeme', satir('malzeme', 'malzeme#4', 'ORN-MLZ-04', 'ORN-Flanş · Yarı mamul'))).toEqual({ id: 4, ad: 'ORN-MLZ-04 ORN-Flanş' });
    expect(bagliSecim('istasyon', satir('istasyon', 'istasyon#istasyon-3', 'ORN-IST-3 Torna'))).toEqual({ id: 3, ad: 'ORN-IST-3 Torna' });
    expect(bagliSecim('istasyon', satir('istasyon', 'istasyon#makine-3', 'ORN-M-3 Tezgah'))).toBeNull();
    expect(bagliSecim('olcu-aleti', satir('olcuAleti', 'olcuAleti#alet-8', 'ORN-KMP-8'))).toEqual({ id: 8, ad: 'ORN-KMP-8' });
    expect(bagliSecim('olcu-aleti', satir('olcuAleti', 'olcuAleti#kalibrasyon-kaydet-8', 'ORN-KMP-8'))).toBeNull();
    expect(bagliSecim('firma', satir('malzeme', 'malzeme#4', 'ORN-MLZ-04'))).toBeNull();
    // Satırın türü ve anahtarın öneki birlikte denetlenir: başka türün anahtarı kimlik sayılmaz.
    expect(bagliSecim('kisi', { tur: 'kisi', anahtar: 'emir#5', baslik: 'ORN-E-5', aciklama: null })).toBeNull();
    expect(bagliSecim('kisi', { tur: 'emir', anahtar: 'kisi#5', baslik: 'ORN-Kişi', aciklama: null })).toBeNull();
  });

  it('bağlı alan ve faaliyet sorumlusu genel aramanın türüyle seçilir, adıyla kaydedilir; kayda bağlı form bağlı kaydı gösterir', async () => {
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
      if (adres.startsWith('/api/arama?')) {
        aranan.push(decodeURIComponent(adres.slice('/api/arama?q='.length)));
        const kisi = adres.includes('k%3A');
        return json(200, { eksik: [], sonuclar: kisi
          ? [{ tur: 'kisi', anahtar: 'kisi#3', baslik: 'ORN-Kalite Teknikeri', aciklama: 'S-003', yol: '/kisiler?kisi=3' }]
          : [{ tur: 'firma', anahtar: 'firma#9', baslik: 'ORN-TED-01', aciklama: 'Ornek Tedarikci A · Tedarikçi', yol: '/musteri-tedarikci?firma=9' }] });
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
    expect(aranan).toEqual(['f:ORN', 'k:kal']);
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
