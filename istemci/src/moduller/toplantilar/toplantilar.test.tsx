import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { GirdilerCevabi, Toplanti, ToplantiListesiCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { api } from '../../ortak/veri/api.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ToplantiGorunumu } from './ToplantiAyrinti.tsx';
import { ToplantiFormu } from './ToplantiFormu.tsx';
import { IlgiliKayitSecici } from './IlgiliKayitSecici.tsx';
import { Toplantilar } from './Toplantilar.tsx';
import { anOlustur, bitisiKaydir, rfqSecenegi, zamanMetni } from './gosterim.ts';
import { rotalar } from './rotalar.tsx';
import { ustEylemler } from './ust-eylem.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// Çizim bölümü (4129-2) kendi dosyasında sınanır; buradaki sahte sunucular onun ucunu tanımaz.
vi.mock('./Cizimler.tsx', () => ({ ToplantiCizimleri: () => null, CizimEklePenceresi: () => null, useToplantiCizimleri: () => ({ data: undefined }) }));

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const SAAT = 3_600_000;
// Kaydeden form testleri saate bağlı olmasın: "şimdi + 1 saat" tesis saatinde gece yarısını aşınca bitiş başlangıçtan önce görünür.
const SABIT_SAAT = { baslangic: '2030-01-15T06:00:00Z', bitis: '2030-01-15T07:00:00Z' } as const;

const maddeleri = (gundem: readonly string[]): Toplanti['gundemMaddeleri'] => gundem.map((metin, i) => ({ sira: i + 1, metin, rfqMadde: null, rfq: null, yazabilir: false }));

function toplanti(t: Partial<Toplanti> = {}): Toplanti {
  return {
    gundemMaddeleri: maddeleri(t.gundem ?? ['Açık aksiyonlar']),
    id: 7, baslik: 'ORN-Haftalık termin', tur: 'proje', sablon: null, baslangic: new Date(Date.now() + SAAT).toISOString(), bitis: new Date(Date.now() + 2 * SAAT).toISOString(),
    yer: 'ORN-Salon 1', durum: 'planlandi', iptalNedeni: null, duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' },
    konuTuru: 'proje', konu: { tur: 'proje', id: 3, no: 'ORN-PRJ-0042', ad: 'ORN-Proje', durum: 'aktif', tarih: null },
    ilgililer: [{ tur: 'proje', id: 3, no: 'ORN-PRJ-0042', ad: 'ORN-Proje', durum: 'aktif', tarih: null, ana: true }],
    katilimcilar: [{ kisiId: 2, ad: 'ORN-Şef', zorunlu: true, katilim: null }, { kisiId: 4, ad: 'ORN-Uzman', zorunlu: false, katilim: null }],
    gundem: ['Açık aksiyonlar'], kararlar: [], notlar: [],
    aksiyonlar: [{ id: 11, metin: 'Planı yayınla', sorumlu: { id: 2, ad: 'ORN-Şef' }, sonTarih: '2026-11-22', gundemSira: null, durum: 'acik', gorev: null, bitirebilir: true, surum: 1 }],
    izinler: { yaz: true, gorevAc: true }, surum: 1, ...t,
  };
}

function ac(icerik: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}

// Testler saate bağlı olmasın: "şimdi" tesis saatiyle öğlendir (gece yarısını aşan toplantı kurulmaz). Yalnız Date sahte; zamanlayıcılar gerçek.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2030-01-15T09:00:00Z')); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Toplantılar (3448)', () => {
  it('katılımcı ekranı Profilim altındadır ve Hesap menüsünden açılır; rol matrisi değişmez', () => {
    expect(ustEylemler.map((e) => [e.anahtar, e.islem, e.yer])).toEqual([['toplantilarim', 'oturum', 'hesap']]);
    expect(rotalar.map((r) => r.yol)).toContain('/profil/toplantilarim/:id');
  });

  it('zaman tesis saatiyle yazılır; formun günü ve saati aynı ana döner', () => {
    const b = anOlustur('2026-11-21', '09:30');
    expect(b).toBe('2026-11-21T06:30:00.000Z');
    expect(zamanMetni(b, anOlustur('2026-11-21', '10:15'))).toBe('21.11.2026 Cumartesi 09:30-10:15');
  });

  it('liste satırı toplantıyı açar; yazma izni yoksa "Toplantı ekle" yoktur', async () => {
    const cevap: ToplantiListesiCevabi = {
      toplantilar: [{ id: 7, baslik: 'ORN-Haftalık termin', tur: 'uretim', sablon: null, baslangic: '2026-11-21T06:30:00Z', bitis: '2026-11-21T07:15:00Z', yer: null,
        durum: 'planlandi', duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest', ilgililer: [], katilimciSayisi: 3, acikAksiyon: 0,
        iz: { acan: { ad: 'ORN-Düzenleyen', zaman: '2026-11-20T06:30:00Z' }, duzenleyen: { ad: 'ORN-Değiştiren', zaman: '2026-11-20T07:30:00Z' } } }],
      izinler: { yaz: false, eposta: false },
    };
    vi.stubGlobal('fetch', vi.fn(async () => json(200, cevap)));
    ac(<Toplantilar kok="/profil/toplantilarim" />);
    expect((await screen.findAllByText('ORN-Haftalık termin')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Toplantı ekle' })).toBeNull();
    // 5047: ayrı "Düzenleyen" sütunu yok; düzenleyen, toplantıyı açandır.
    const basliklar = screen.getAllByRole('columnheader').map((b) => b.textContent ?? '');
    expect(basliklar.filter((b) => /düzenleyen/i.test(b))).toHaveLength(1);
    expect(screen.getByText('ORN-Düzenleyen')).toBeTruthy();
    expect(screen.getByText('ORN-Değiştiren')).toBeTruthy();
  });

  it('ana sayfa ilgili kayıt sütununu bağlantıyla, gizli kaydı "Kayıt gizli" diye gösterir; tür çipi o türde kaydı olanları bırakır (4142-3)', async () => {
    const ozet = (id: number, baslik: string, ilgililer: ToplantiListesiCevabi['toplantilar'][number]['ilgililer']): ToplantiListesiCevabi['toplantilar'][number] => ({
      id, baslik, tur: 'musteri', sablon: null, baslangic: '2026-11-21T06:30:00Z', bitis: '2026-11-21T07:15:00Z', yer: null, durum: 'planlandi',
      duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: ilgililer[0]?.tur ?? 'serbest', ilgililer, katilimciSayisi: 2, acikAksiyon: 0,
    });
    const cevap: ToplantiListesiCevabi = {
      toplantilar: [
        ozet(1, 'ORN-Sipariş gözden geçirme', [
          { tur: 'siparis', id: 5, no: 'ORN-SP-0005', ad: 'ORN-Müşteri', durum: 'Onaylı', tarih: null, ana: true },
          { tur: 'malzeme', id: 9, no: 'ORN-MLZ-0009', ad: 'ORN-Mil', durum: null, tarih: null, ana: false },
        ]),
        ozet(2, 'ORN-Teklif toplantısı', [{ tur: 'rfq', id: null, no: null, ad: null, durum: null, tarih: null, ana: true }]),
        ozet(3, 'ORN-Serbest sohbet', []),
      ],
      izinler: { yaz: false, eposta: false },
    };
    vi.stubGlobal('fetch', vi.fn(async () => json(200, cevap)));
    ac(<Toplantilar kok="/profil/toplantilarim" />);
    const cipler = await screen.findByRole('group', { name: 'İlgili kayıt türü' });
    expect(within(cipler).getAllByRole('button').map((d) => d.textContent)).toEqual(['Tümü (3)', 'RFQ (1)', 'Sipariş (1)', 'Malzeme (1)', 'Serbest (1)']);
    expect(screen.getAllByRole('link', { name: 'ORN-SP-0005' })[0]!.getAttribute('href')).toBe('/siparisler/5');
    expect(screen.getAllByText('Kayıt gizli').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ORN-Teklif toplantısı').length).toBeGreaterThan(0);

    fireEvent.click(within(cipler).getByRole('button', { name: 'Malzeme (1)' }));
    expect(within(cipler).getByRole('button', { name: 'Malzeme (1)' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByText('ORN-Sipariş gözden geçirme').length).toBeGreaterThan(0);
    expect(screen.queryByText('ORN-Teklif toplantısı')).toBeNull();
    expect(screen.queryByText('ORN-Serbest sohbet')).toBeNull();

    fireEvent.click(within(cipler).getByRole('button', { name: 'Serbest (1)' }));
    expect(screen.getAllByText('ORN-Serbest sohbet').length).toBeGreaterThan(0);
    expect(screen.queryByText('ORN-Sipariş gözden geçirme')).toBeNull();
  });

  it('projeli toplantıda aksiyon göreve çevrilir; başlamadan "Yapıldı işaretle" yoktur', async () => {
    const gonderilen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      const yol = new URL(adres, 'http://yerel').pathname.replace('/api', '');
      if (init?.method === 'POST') gonderilen.push(`${yol} ${String(init.body)}`);
      return json(200, toplanti({ aksiyonlar: [{ ...toplanti().aksiyonlar[0]!, gorev: { id: 68, durum: 'yapilacak', toplantidanAcilir: false }, surum: 2 }] }));
    }));
    ac(<ToplantiGorunumu t={toplanti()} eposta={false} />);
    expect(screen.queryByRole('button', { name: /Yapıldı işaretle/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Göreve çevir/ }));
    await waitFor(() => expect(gonderilen).toEqual(['/toplantilar/7/aksiyonlar/11/gorev {"surum":1}']));
  });

  it('TOP-29: biten aksiyon "Yeniden aç" ile açılır; görevi yalnız projeden açılan aksiyonda düğme yoktur', async () => {
    const gonderilen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      if (init?.method === 'POST') gonderilen.push(`${new URL(adres, 'http://yerel').pathname.replace('/api', '')} ${String(init.body)}`);
      return json(200, toplanti());
    }));
    const biten = (gorev: Toplanti['aksiyonlar'][number]['gorev']) => toplanti({ aksiyonlar: [{ ...toplanti().aksiyonlar[0]!, durum: 'bitti', gorev }] });
    ac(<ToplantiGorunumu t={biten({ id: 68, durum: 'bitti', toplantidanAcilir: false })} eposta={false} />);
    expect(screen.queryByRole('button', { name: 'Yeniden aç' })).toBeNull();
    cleanup();
    ac(<ToplantiGorunumu t={{ ...biten(null), izinler: { yaz: false, gorevAc: false } }} eposta={false} />);
    expect(screen.queryByRole('button', { name: 'Yeniden aç' }), 'yazamayan açamaz').toBeNull();
    cleanup();
    ac(<ToplantiGorunumu t={biten({ id: 68, durum: 'bitti', toplantidanAcilir: true })} eposta={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yeniden aç' }));
    await waitFor(() => expect(gonderilen).toEqual(['/toplantilar/7/aksiyonlar/11/durum {"durum":"acik","surum":1}']));
  });

  it('TOP-32: katılımcı başlığı düzenleyeni sayar; iptal edilen toplantı yaklaşan sayısına girmez', async () => {
    ac(<ToplantiGorunumu t={toplanti()} eposta={false} />);
    expect(screen.getByText('Katılımcılar (3)')).toBeTruthy();
    cleanup();
    const satir = (id: number, durum: 'planlandi' | 'iptal') => ({
      id, baslik: `ORN-${String(id)}`, tur: 'uretim' as const, sablon: null, baslangic: '2030-01-16T06:30:00Z', bitis: '2030-01-16T07:15:00Z', yer: null, durum,
      duzenleyen: { id: 1, ad: 'ORN-Düzenleyen' }, konuTuru: 'serbest' as const, ilgililer: [], katilimciSayisi: 1, acikAksiyon: 0,
    });
    const cevap: ToplantiListesiCevabi = { toplantilar: [satir(1, 'planlandi'), satir(2, 'iptal')], izinler: { yaz: false, eposta: false } };
    vi.stubGlobal('fetch', vi.fn(async () => json(200, cevap)));
    ac(<Toplantilar kok="/profil/toplantilarim" />);
    const cipler = await screen.findByRole('group', { name: 'İlgili kayıt türü' });
    expect(within(cipler).getAllByRole('button').map((d) => d.textContent)).toEqual(['Tümü (1)', 'Serbest (1)']);
    expect(screen.getAllByText('ORN-2').length).toBeGreaterThan(0);
  });

  it('TOP-30, TOP-31: aynı saatteki toplantı ve geçmiş tarih uyarır, Kaydet açık kalır', async () => {
    const sorulan: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const u = new URL(adres, 'http://yerel');
      if (u.pathname.endsWith('/toplantilar/cakismalar')) {
        sorulan.push(u.search);
        return json(200, { cakismalar: [{ tur: 'kisi', ad: 'ORN-Şef', ...SABIT_SAAT }, { tur: 'yer', ad: 'ORN-Salon 1', ...SABIT_SAAT },
          ...['ORN-A', 'ORN-B', 'ORN-C'].map((ad) => ({ tur: 'kisi', ad, ...SABIT_SAAT }))] });
      }
      return json(200, {});
    }));
    ac(<ToplantiFormu toplanti={toplanti({ ...SABIT_SAAT })} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    expect(await screen.findByText('ORN-Şef, 09:00-10:00')).toBeTruthy();
    expect(screen.getByText('Yer: ORN-Salon 1, 09:00-10:00')).toBeTruthy();
    expect(screen.getByText('3 çakışma daha')).toBeTruthy();
    expect(screen.queryByText(/ORN-A/)).toBeNull();
    expect(sorulan[0]).toContain('toplanti=7');
    expect(sorulan[0]).toContain('kisi=2&kisi=4');
    expect(screen.queryByText(/Tarih geçmişte/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Tarih/), { target: { value: '2029-01-15' } });
    expect(await screen.findByText(/Tarih geçmişte/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('projeler.gorev-yaz yoksa (gorevAc false) "Göreve çevir" görünmez; Bitti ve İptal kalır', () => {
    ac(<ToplantiGorunumu t={toplanti({ izinler: { yaz: true, gorevAc: false } })} eposta={false} />);
    expect(screen.queryByRole('button', { name: /Göreve çevir/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Bitti/ })).toBeTruthy();
  });

  it('serbest konuda da aksiyon göreve çevrilir (3842-1 b); başlamış toplantıda "Yapıldı işaretle" çıkar', () => {
    ac(<ToplantiGorunumu t={toplanti({ konuTuru: 'serbest', konu: null, baslangic: new Date(Date.now() - SAAT).toISOString() })} eposta={false} />);
    expect(screen.getByRole('button', { name: /Göreve çevir/ })).toBeTruthy();
    expect(screen.getByText(/Görevlerim listesinde/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Yapıldı işaretle/ })).toBeTruthy();
  });

  it('TOP-33: yazma izni olmayan sorumlu kendi aksiyonunda yalnız "Bitti" düğmesini görür ve bitirir', async () => {
    const gonderilen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      if (init?.method === 'POST') gonderilen.push(`${new URL(adres, 'http://yerel').pathname.replace('/api', '')} ${String(init.body)}`);
      return json(200, toplanti());
    }));
    ac(<ToplantiGorunumu t={toplanti({ izinler: { yaz: false, gorevAc: false } })} eposta={false} />);
    expect(screen.queryByRole('button', { name: /^İptal$|Göreve çevir|Yeniden aç|Aksiyon ekle/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bitti' }));
    await waitFor(() => expect(gonderilen).toEqual(['/toplantilar/7/aksiyonlar/11/durum {"durum":"bitti","surum":1}']));
  });

  it('yazma izni olmayan katılımcı düğme görmez', () => {
    ac(<ToplantiGorunumu t={toplanti({ izinler: { yaz: false, gorevAc: false }, aksiyonlar: [{ ...toplanti().aksiyonlar[0]!, bitirebilir: false }] })} eposta={false} />);
    expect(screen.queryByRole('button', { name: /Değiştir|Karar ekle|Aksiyon ekle|Göreve çevir|Bitti/ })).toBeNull();
    expect(screen.getByText('Zorunlu')).toBeTruthy();
    expect(screen.getByText('Bilgi için')).toBeTruthy();
  });
});

describe('Şablonlu toplantı (3842 a)', () => {
  const sablonlu = (t: Partial<Toplanti> = {}): Toplanti => toplanti({
    baslik: 'ORN-Üretim GG', tur: 'uretim', sablon: 'uretim-gg', konuTuru: 'serbest', konu: null,
    baslangic: new Date(Date.now() - SAAT).toISOString(), bitis: new Date(Date.now() - SAAT / 2).toISOString(),
    gundem: ['Güvenlik', 'Kalite', 'Teslim', 'Verim', 'İnsan'],
    notlar: [{ id: 5, metin: 'ORN-hurda T-104', gundemSira: 2, yazan: { id: 1, ad: 'ORN-Düzenleyen' }, yazildi: '2026-11-29T05:10:00Z', degistirebilir: true, surum: 1 }],
    kararlar: [{ id: 3, metin: 'ORN-takım ömrü düşürülür', gundemSira: 2, yazan: { id: 1, ad: 'ORN-Düzenleyen' }, yazildi: '2026-11-29T05:11:00Z' }],
    aksiyonlar: [{ ...toplanti().aksiyonlar[0]!, gundemSira: 9 }], ...t,
  });
  const girdiler: GirdilerCevabi = {
    kaynak: 'canli', alindi: '2026-11-29T05:00:00Z', gun: '2026-11-28',
    bloklar: [
      { kod: 'oee', durum: 'tamam', ozet: 'en düşük %58', ton: 'kotu', satirlar: [{ etiket: 'ORN-T1 · Torna', deger: '%58', ton: 'kotu' }] },
      { kod: 'kalite', durum: 'yetkisiz', ozet: null, ton: 'notr', satirlar: [] },
      { kod: 'duran-tezgahlar', durum: 'tamam', ozet: '0', ton: 'iyi', satirlar: [{ etiket: 'Duran tezgah yok', deger: null, ton: 'notr', mesaj: true }] },
    ],
  };
  function sunucu(gonderilen: string[], islemler: string[] = ['sayfa.toplantilar', 'toplantilar.yaz'], girdiIstekleri: string[] = [], girdiCevabi: GirdilerCevabi = girdiler) {
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      const yol = new URL(adres, 'http://yerel').pathname.replace('/api', '');
      if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'ORN-Düzenleyen', islemler } });
      if (yol.endsWith('/girdiler')) { girdiIstekleri.push(yol); return json(200, girdiCevabi); }
      if (init?.method === 'POST') gonderilen.push(`${yol} ${String(init.body)}`);
      return json(200, sablonlu());
    }));
  }

  it('tutanak gündem maddesine göre: not ve karar maddesinde, sırası olmayan aksiyon Genel altında; boş madde yazılır', async () => {
    sunucu([]);
    ac(<ToplantiGorunumu t={sablonlu()} eposta={false} />);
    const kalite = screen.getByRole('heading', { name: '2. Kalite' }).closest('li')!;
    expect(kalite.textContent).toContain('ORN-hurda T-104');
    expect(kalite.textContent).toContain('ORN-takım ömrü düşürülür');
    expect(screen.getByRole('heading', { name: 'Genel' }).closest('li')!.textContent).toContain('Planı yayınla');
    expect(screen.getByRole('heading', { name: '1. Güvenlik' }).closest('li')!.textContent).toContain('Bu maddede kayıt yok.');
    expect(screen.getByRole('button', { name: /Tutanağı kapat/ })).toBeTruthy();
    expect(await screen.findByText('en düşük %58')).toBeTruthy();
    expect(screen.getByText('Bu bilgiyi görme yetkin yok.')).toBeTruthy();
  });

  it('maddeden açılan not o maddeye yazılır; katılım işareti gönderilir, aynı düğme kaldırır', async () => {
    const gonderilen: string[] = [];
    sunucu(gonderilen);
    ac(<ToplantiGorunumu t={sablonlu({ katilimcilar: [{ kisiId: 2, ad: 'ORN-Şef', zorunlu: true, katilim: 'geldi' }] })} eposta={false} />);
    const teslim = screen.getByRole('heading', { name: '3. Teslim' }).closest('li')!;
    fireEvent.click(within(teslim).getByRole('button', { name: /Not/ }));
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), { target: { value: 'ORN-termin riski' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(gonderilen).toContain('/toplantilar/7/notlar {"metin":"ORN-termin riski","gundemSira":3}'));
    fireEvent.click(within(screen.getByRole('group', { name: 'ORN-Şef katılım' })).getByRole('button', { name: 'Geldi' }));
    await waitFor(() => expect(gonderilen).toContain('/toplantilar/7/katilim {"kisiId":2,"katilim":null}'));
  });

  it('tutanağı kapatma ve not silme onayla olur', async () => {
    const gonderilen: string[] = [];
    sunucu(gonderilen);
    ac(<ToplantiGorunumu t={sablonlu()} eposta={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Tutanağı kapat/ }));
    expect(gonderilen).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tutanağı kapat' }));
    await waitFor(() => expect(gonderilen).toEqual(['/toplantilar/7/yapildi {"surum":1}']));
    fireEvent.click(screen.getByRole('button', { name: 'Notu sil' }));
    expect(gonderilen).toHaveLength(1);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sil' }));
    await waitFor(() => expect(gonderilen).toContain('/toplantilar/7/notlar/5/sil {"surum":1}'));
  });

  it('girdi işlemi olmayan katılımcı girdiler panelini görmez, istek atılmaz; kaynak işlemi yeter', async () => {
    const girdiIstekleri: string[] = [];
    sunucu([], [], girdiIstekleri);
    ac(<ToplantiGorunumu t={sablonlu()} eposta={false} />);
    await waitFor(() => expect(screen.getByRole('heading', { name: '2. Kalite' })).toBeTruthy());
    await new Promise((r) => setTimeout(r, 40));
    expect(screen.queryByText('Sistemden girdiler')).toBeNull();
    expect(girdiIstekleri).toEqual([]);
    cleanup();
    sunucu([], ['oee.oku']);
    ac(<ToplantiGorunumu t={sablonlu()} eposta={false} />);
    expect(await screen.findByText('en düşük %58')).toBeTruthy();
  });

  it('kapanmışta canlı okunan RFQ blokları "Güncel" taşır, saklananlar taşımaz; uzun değer tam satırda sarılır (3904-1)', async () => {
    sunucu([], undefined, [], {
      kaynak: 'goruntu', alindi: '2026-11-29T05:00:00Z', gun: null,
      bloklar: [
        { kod: 'onceki-aksiyonlar', durum: 'tamam', ozet: '0', ton: 'iyi', satirlar: [{ etiket: 'Açık aksiyon yok', deger: null, ton: 'notr', mesaj: true }] },
        { kod: 'rfq-ozet', durum: 'tamam', ozet: 'ORN-RFQ-1', ton: 'notr', satirlar: [
          { etiket: 'Konu', deger: 'ORN Uzun konu metni flanş ve mil', ton: 'notr' }, { etiket: 'Durum', deger: 'Taslak', ton: 'notr' },
        ] },
      ],
    });
    ac(<ToplantiGorunumu t={sablonlu({ durum: 'yapildi', sablon: 'uretilebilirlik-gg' })} eposta={false} />);
    const ozet = (await screen.findByText('RFQ özeti')).closest('li')!;
    expect(within(ozet).getByText('Güncel')).toBeTruthy();
    expect(within(screen.getByText('Önceki toplantılardan açık aksiyonlar').closest('li')!).queryByText('Güncel')).toBeNull();
    expect(within(ozet).getByText('ORN Uzun konu metni flanş ve mil').parentElement!.hasAttribute('data-uzun')).toBe(true);
    expect(within(ozet).getByText('Taslak').parentElement!.hasAttribute('data-uzun')).toBe(false);
  });

  it('kapanmış tutanakta not eklenmez, not değiştirilmez', () => {
    sunucu([]);
    ac(<ToplantiGorunumu t={sablonlu({ durum: 'yapildi', notlar: [{ ...sablonlu().notlar[0]!, degistirebilir: false }] })} eposta={false} />);
    expect(screen.queryByRole('button', { name: /^Not$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Notu değiştir' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Karar/ }).length).toBeGreaterThan(0);
  });
  it('şablon seçilince tür, bitiş, boş başlık ve gündem dolar; gövdede şablon gider', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, init?: RequestInit) => {
      if (init?.method === 'POST') gonderilen.push(JSON.parse(String(init.body)));
      return json(200, sablonlu());
    }));
    ac(<ToplantiFormu toplanti={null} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    fireEvent.change(screen.getByLabelText(/^Tür/), { target: { value: 'kalite' } });
    fireEvent.change(screen.getByLabelText(/^Başlangıç/), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText(/^Şablon/), { target: { value: 'uretim-gg' } });
    expect((screen.getByLabelText(/^Tür/) as HTMLSelectElement).value).toBe('uretim');
    expect((screen.getByLabelText(/^Bitiş/) as HTMLInputElement).value).toBe('10:15');
    expect((screen.getByLabelText(/^Başlık/) as HTMLInputElement).value).toBe('Günlük Üretim Gözden Geçirme');
    // 3863: başlangıç değişince süre korunur, bitiş kayar.
    fireEvent.change(screen.getByLabelText(/^Başlangıç/), { target: { value: '16:00' } });
    expect((screen.getByLabelText(/^Bitiş/) as HTMLInputElement).value).toBe('16:15');
    fireEvent.change(screen.getByLabelText(/^Başlangıç/), { target: { value: '10:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve davet et' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ sablon: 'uretim-gg', tur: 'uretim', baslik: 'Günlük Üretim Gözden Geçirme', gundem: ['Güvenlik', 'Kalite', 'Teslim', 'Verim', 'İnsan'] });
  });

  it('şablon dolu başlığı ve gündemi ezmez', () => {
    sunucu([]);
    ac(<ToplantiFormu toplanti={null} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    fireEvent.change(screen.getByLabelText(/^Başlık/), { target: { value: 'ORN-Sabah toplantısı' } });
    fireEvent.change(screen.getByLabelText(/^Şablon/), { target: { value: 'uretim-gg' } });
    expect((screen.getByLabelText(/^Başlık/) as HTMLInputElement).value).toBe('ORN-Sabah toplantısı');
  });

  it('devreye alma şablonu konuyu Proje yapar; konusuz şablon konuyu değiştirmez (3904-2)', () => {
    sunucu([]);
    ac(<ToplantiFormu toplanti={null} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    const konu = () => (screen.getByLabelText(/^Konu$/) as HTMLSelectElement).value;
    expect(konu()).toBe('serbest');
    fireEvent.change(screen.getByLabelText(/^Şablon/), { target: { value: 'devreye-alma' } });
    expect(konu()).toBe('proje');
    expect((screen.getByLabelText(/^Tür/) as HTMLSelectElement).value).toBe('proje');
    // 3904-1: üretilebilirlik GG konuyu RFQ, türü Mühendislik yapar.
    fireEvent.change(screen.getByLabelText(/^Şablon/), { target: { value: 'uretilebilirlik-gg' } });
    expect(konu()).toBe('rfq');
    expect((screen.getByLabelText(/^Tür/) as HTMLSelectElement).value).toBe('muhendislik');
    fireEvent.change(screen.getByLabelText(/^Konu$/), { target: { value: 'firma' } });
    fireEvent.change(screen.getByLabelText(/^Şablon/), { target: { value: 'uretim-gg' } });
    expect(konu()).toBe('firma');
  });

  it('ilgili kayıt seçici (4142-1): verilen türleri sırasıyla sunar, türün kaydını konu aramasından arar; kayıtsız türde açıklama', async () => {
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn((adres: string) => {
      const yol = new URL(adres, 'http://x');
      istekler.push(yol.pathname + yol.search);
      return Promise.resolve(json(200, { sonuclar: [{ id: 5, kod: 'ORN-SP-0005', ad: 'ORN Müşteri · Taslak', aktif: true, ust: null }], dahaVar: false }));
    }));
    const secilen = vi.fn();
    const turler = ['siparis', 'malzeme', 'yok'] as const;
    const adlar = { siparis: 'Sipariş', malzeme: 'Malzeme', yok: 'Kayıtsız' } as const;
    const Sarmal = ({ tur }: { tur: (typeof turler)[number] }) => (
      <IlgiliKayitSecici etiket="Kayıttan veri ekle" turler={turler} turAdi={(t) => adlar[t]} tur={tur} deger={null} turSec={() => undefined} sec={secilen}
        kayitsiz={<p>ORN kayıtsız açıklama</p>} />
    );
    ac(<Sarmal tur="siparis" />);
    const secim = screen.getByLabelText('Kayıttan veri ekle') as HTMLSelectElement;
    expect(Array.from(secim.options).map((o) => o.textContent)).toEqual(['Sipariş', 'Malzeme', 'Kayıtsız']);
    fireEvent.click(screen.getByRole('button', { name: /Sipariş/ }));
    fireEvent.click(await screen.findByText('ORN-SP-0005'));
    await waitFor(() => { expect(secilen).toHaveBeenCalledWith(expect.objectContaining({ id: 5, kod: 'ORN-SP-0005' })); });
    expect(istekler.some((i) => i.startsWith('/api/toplantilar/konu-ara?') && i.includes('tur=siparis'))).toBe(true);
    cleanup();
    ac(<Sarmal tur="yok" />);
    expect(screen.getByText('ORN kayıtsız açıklama')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sipariş|Malzeme/ })).toBeNull();
  });

  it('çoklu ilgili kayıt (4142-2): ana kayıt seçilince öteki kayıtlar eklenir, kaldırılır ve sırasıyla gider; serbest konuda bölüm yok', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      const yol = new URL(adres, 'http://x');
      if (init?.method === 'PUT') { gonderilen.push(JSON.parse(String(init.body))); return json(200, toplanti()); }
      const tur = yol.searchParams.get('tur');
      const sonuc = tur === 'malzeme' ? { id: 21, kod: 'ORN-MLZ-21', ad: 'ORN Pens' } : { id: 5, kod: 'ORN-SP-0005', ad: 'ORN Müşteri' };
      return json(200, { sonuclar: [{ ...sonuc, aktif: true, ust: null }], dahaVar: false });
    }));
    ac(<ToplantiFormu toplanti={toplanti(SABIT_SAAT)} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    expect(screen.getByText('Diğer ilgili kayıtlar (0)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Sipariş/ }));
    fireEvent.click(await screen.findByText('ORN-SP-0005'));
    await screen.findByText('Diğer ilgili kayıtlar (1)');
    fireEvent.change(screen.getByLabelText('Eklenecek kayıt türü'), { target: { value: 'malzeme' } });
    fireEvent.click(screen.getByRole('button', { name: /^Malzeme/ }));
    fireEvent.click(await screen.findByText('ORN-MLZ-21'));
    await screen.findByText('Diğer ilgili kayıtlar (2)');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ konu: { tur: 'proje', id: 3 }, ilgililer: [{ tur: 'siparis', id: 5 }, { tur: 'malzeme', id: 21 }] });
    fireEvent.click(screen.getByRole('button', { name: 'ORN-SP-0005 kaldır' }));
    expect(screen.getByText('Diğer ilgili kayıtlar (1)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Konu$/), { target: { value: 'serbest' } });
    expect(screen.queryByText(/Diğer ilgili kayıtlar/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(2));
    expect(gonderilen[1]).toMatchObject({ konu: { tur: 'serbest' }, ilgililer: [] });
  });

  it('göremediği ana kayıt formda değişmez: konu seçici yok, "gizli" gider, öteki kayıtlar eklenebilir (4142-2)', async () => {
    const gonderilen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { gonderilen.push(JSON.parse(String(init.body))); return gonderilen.length === 1 ? json(200, toplanti()) : json(400, { kod: 'DOGRULAMA', mesaj: 'ORN konu reddi.', alan: 'konu.tur' }); }
      return json(200, { sonuclar: [], dahaVar: false });
    }));
    ac(<ToplantiFormu toplanti={toplanti({
      ...SABIT_SAAT, konuTuru: 'siparis', konu: null,
      ilgililer: [
        { tur: 'siparis', id: null, no: null, ad: null, durum: null, tarih: null, ana: true },
        { tur: 'firma', id: 8, no: 'ORN-F-8', ad: 'ORN Firma', durum: 'aktif', tarih: null, ana: false },
      ],
    })} eposta={false} kapat={() => {}} kaydedildi={() => {}} />);
    expect(screen.getByText(/Sipariş · Kayıt gizli\. Göremediğiniz ana kayıt değiştirilemez/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Konu$/)).toBeNull();
    expect(screen.getByText('Diğer ilgili kayıtlar (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({ konu: { tur: 'gizli' }, ilgililer: [{ tur: 'firma', id: 8 }] });
    // Kutusu olmayan konunun reddi kaybolmaz, genel iletide yazar.
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText(/ORN konu reddi\./)).toBeTruthy();
  });

  it('ayrıntıda öteki ilgili kayıtlar bağlantıyla, okuyamadığı kayıt "Kayıt gizli" diye görünür (4142-2)', () => {
    sunucu([]);
    ac(<ToplantiGorunumu eposta={false} t={toplanti({
      ilgililer: [
        { tur: 'proje', id: 3, no: 'ORN-PRJ-0042', ad: 'ORN-Proje', durum: 'aktif', tarih: null, ana: true },
        { tur: 'siparis', id: 5, no: 'ORN-SP-0005', ad: 'ORN Müşteri', durum: 'Taslak', tarih: null, ana: false },
        { tur: 'rfq', id: null, no: null, ad: null, durum: null, tarih: null, ana: false },
      ],
    })} />);
    expect(screen.getByText('Diğer ilgili kayıtlar')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-SP-0005' }).getAttribute('href')).toBe('/siparisler/5');
    expect(screen.getByText('Kayıt gizli')).toBeTruthy();
  });

  it('RFQ sayfasından açılan form (3904-3): şablon üretilebilirlik GG, Konu=RFQ ve RFQ seçili; bulunamazsa konu boş ve ileti', async () => {
    const istekler: string[] = [];
    const rfqCevabi = (sonuclar: unknown[]) => vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = new URL(adres, 'http://yerel');
      if (yol.pathname.endsWith('/konu-ara')) { istekler.push(yol.search); return json(200, { sonuclar, dahaVar: false }); }
      return json(200, {});
    }));
    rfqCevabi([{ id: 12, kod: 'ORN-RFQ-12', ad: 'ORN Flanş · ORN Müşteri', aktif: true, ust: null }]);
    ac(<ToplantiFormu toplanti={null} eposta={false} rfqId={12} kapat={() => {}} kaydedildi={() => {}} />);
    expect((screen.getByLabelText(/^Şablon/) as HTMLSelectElement).value).toBe('uretilebilirlik-gg');
    expect((screen.getByLabelText(/^Konu$/) as HTMLSelectElement).value).toBe('rfq');
    expect((screen.getByLabelText(/^Tür/) as HTMLSelectElement).value).toBe('muhendislik');
    expect(await screen.findByText(/ORN-RFQ-12 ORN Flanş/)).toBeTruthy();
    expect(istekler).toEqual(['?tur=rfq&id=12']);
    cleanup();
    rfqCevabi([]);
    ac(<ToplantiFormu toplanti={null} eposta={false} rfqId={99} kapat={() => {}} kaydedildi={() => {}} />);
    expect(await screen.findByText('RFQ bulunamadı ya da görme yetkin yok.')).toBeTruthy();
    expect((screen.getByLabelText(/^Konu$/) as HTMLSelectElement).value).toBe('rfq');
  });

  it('RFQ maddelerinden toplantı (4057 a): seçilen maddeler gündemin kendisi olur ve bağıyla gider; konu değişince bağ düşer', async () => {
    const gonderilen: unknown[] = [];
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, init?: RequestInit) => {
      const yol = new URL(adres, 'http://yerel');
      if (yol.pathname.endsWith('/konu-ara')) return json(200, { sonuclar: [{ id: 12, kod: 'ORN-RFQ-12', ad: 'ORN Flanş', aktif: true, ust: null }], dahaVar: false });
      if (yol.pathname.endsWith('/rfq-maddeleri')) {
        istekler.push(yol.search);
        return json(200, { maddeler: [
          { anahtar: 'baslik:tezgah', etiket: 'Tezgah ve kapasite', bolum: null, tip: 'baslik', secenekler: [], deger: 'engel', not: null, yazilir: true },
          { anahtar: 'rfq:odeme', etiket: 'Ödeme şartı', bolum: 'ticari', tip: 'metin', secenekler: [], deger: null, not: null, yazilir: true },
        ] });
      }
      if (init?.method === 'POST') gonderilen.push(JSON.parse(String(init.body)));
      return json(200, sablonlu());
    }));
    ac(<ToplantiFormu toplanti={null} eposta={false} rfqId={12} rfqMaddeleri={['baslik:tezgah', 'rfq:odeme', 'rfq:yok']} kapat={() => {}} kaydedildi={() => {}} />);
    expect(await screen.findByText('Tezgah ve kapasite')).toBeTruthy();
    expect(istekler).toEqual(['?rfq=12&madde=baslik%3Atezgah&madde=rfq%3Aodeme&madde=rfq%3Ayok']);
    expect(screen.getAllByText('RFQ', { selector: '.tc-rozet' })).toHaveLength(2);
    expect(screen.getByText('RFQ\'dan seçilen maddelerin bir kısmı bulunamadı ya da görme yetkin yok.')).toBeTruthy();
    // Elle eklenen madde bağsız gider.
    fireEvent.change(screen.getByLabelText(/^Yeni madde/), { target: { value: 'ORN-Genel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Madde ekle' }));
    await screen.findByText(/ORN-RFQ-12 ORN Flanş/);
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet ve davet et' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toMatchObject({
      konu: { tur: 'rfq', id: 12 },
      gundem: [{ metin: 'Tezgah ve kapasite', rfqMadde: 'baslik:tezgah' }, { metin: 'Ödeme şartı', rfqMadde: 'rfq:odeme' }, 'ORN-Genel'],
    });
    fireEvent.change(screen.getByLabelText(/^Konu$/), { target: { value: 'serbest' } });
    expect(screen.queryAllByText('RFQ', { selector: '.tc-rozet' })).toHaveLength(0);
    expect(screen.getByText('Tezgah ve kapasite')).toBeTruthy();
  });

  it('RFQ bağlı maddede "Formda aç" alanı yerinde açar, RFQ\'ya yazar ve "Kaydedildi" der; yetkisi olmayan düğme görmez (4057 a)', async () => {
    const gonderilen: string[] = [];
    sunucu(gonderilen);
    const rfq = { anahtar: 'baslik:tezgah', etiket: 'Tezgah ve kapasite', bolum: null, tip: 'baslik' as const, deger: 'engel', not: 'ORN-5 eksen boşluğu yok', yazilir: true, islem: 'siparisler.rfq-degerlendir', surum: 3,
      secenekler: [{ deger: 'uygun', ad: 'Uygun' }, { deger: 'risk', ad: 'Risk' }, { deger: 'engel', ad: 'Engel' }] };
    const t = sablonlu({ gundem: ['Tezgah ve kapasite', 'Genel konu'] });
    const bagli = { ...t, gundemMaddeleri: [{ sira: 1, metin: 'Tezgah ve kapasite', rfqMadde: 'baslik:tezgah', rfq, yazabilir: true }, t.gundemMaddeleri[1]!] };
    ac(<ToplantiGorunumu t={bagli} eposta={false} />);
    const madde = screen.getByRole('heading', { name: '1. Tezgah ve kapasite' }).closest('li')!;
    expect(within(madde).getByText('Engel')).toBeTruthy();
    expect(within(madde).getByText('ORN-5 eksen boşluğu yok')).toBeTruthy();
    expect(within(screen.getByRole('heading', { name: '2. Genel konu' }).closest('li')!).queryByRole('button', { name: /formda aç/ })).toBeNull();
    fireEvent.click(within(madde).getByRole('button', { name: 'Tezgah ve kapasite: formda aç' }));
    fireEvent.change(within(madde).getByLabelText(/Tezgah ve kapasite · RFQ'ya yazılır/), { target: { value: 'risk' } });
    fireEvent.change(within(madde).getByLabelText(/^Not/), { target: { value: 'ORN-DMU vardiya 2' } });
    fireEvent.click(within(madde).getByRole('button', { name: "RFQ'ya kaydet" }));
    await waitFor(() => expect(gonderilen).toContain('/toplantilar/7/gundem/1/rfq-yaz {"deger":"risk","not":"ORN-DMU vardiya 2","beklenen":{"deger":"engel","not":"ORN-5 eksen boşluğu yok"}}'));
    expect(await screen.findByText('Kaydedildi · RFQ güncel')).toBeTruthy();
    cleanup();
    ac(<ToplantiGorunumu t={{ ...bagli, gundemMaddeleri: [{ ...bagli.gundemMaddeleri[0]!, yazabilir: false, rfq: { ...rfq, yazilir: false } }, bagli.gundemMaddeleri[1]!] }} eposta={false} />);
    expect(screen.queryByRole('button', { name: /formda aç/ })).toBeNull();
    expect(screen.getByText('RFQ bu aşamada bu alanın değişmesine izin vermiyor.')).toBeTruthy();
    cleanup();
    ac(<ToplantiGorunumu t={{ ...bagli, gundemMaddeleri: [{ ...bagli.gundemMaddeleri[0]!, yazabilir: false, rfq: null }, bagli.gundemMaddeleri[1]!] }} eposta={false} />);
    expect(screen.getByText(/RFQ alanı görünmüyor/)).toBeTruthy();
  });

  it('form açıkken ayrıntı yenilense de RFQ yazımı formun açıldığı andaki değeri bekler (4057-2)', async () => {
    const gonderilen: string[] = [];
    sunucu(gonderilen);
    const rfq = { anahtar: 'rfq:odeme', etiket: 'Ödeme şartı', bolum: null, tip: 'metin' as const, deger: '30 gün', not: null, yazilir: true, islem: 'siparisler.rfq-degerlendir', surum: 1, secenekler: [] };
    const t = sablonlu({ gundem: ['Ödeme şartı'] });
    const gorunum = (deger: string) => ({ ...t, gundemMaddeleri: [{ sira: 1, metin: 'Ödeme şartı', rfqMadde: 'rfq:odeme', rfq: { ...rfq, deger }, yazabilir: true }] });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sar = (deger: string) => <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><ToplantiGorunumu t={gorunum(deger)} eposta={false} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>;
    const { rerender } = render(sar('30 gün'));
    fireEvent.click(screen.getByRole('button', { name: 'Ödeme şartı: formda aç' }));
    rerender(sar('45 gün'));
    fireEvent.change(screen.getByLabelText(/Ödeme şartı · RFQ'ya yazılır/), { target: { value: '60 gün' } });
    fireEvent.click(screen.getByRole('button', { name: "RFQ'ya kaydet" }));
    await waitFor(() => expect(gonderilen).toContain('/toplantilar/7/gundem/1/rfq-yaz {"deger":"60 gün","not":"","beklenen":{"deger":"30 gün","not":null}}'));
  });

  it('RFQ seçeneğinin adı değiştiyse eski kısa cevap yeni seçeneğe eşlenir (4055)', () => {
    const secenekler = [{ deger: 'Muayene belgesi (3.1)', ad: 'Muayene belgesi (3.1)' }, { deger: 'Uygunluk belgesi (2.2)', ad: 'Uygunluk belgesi (2.2)' }];
    expect(rfqSecenegi({ deger: '3.1', secenekler })?.deger).toBe('Muayene belgesi (3.1)');
    expect(rfqSecenegi({ deger: 'Uygunluk belgesi (2.2)', secenekler })?.ad).toBe('Uygunluk belgesi (2.2)');
    expect(rfqSecenegi({ deger: 'ORN-eski', secenekler })).toBeUndefined();
    expect(rfqSecenegi({ deger: null, secenekler })).toBeUndefined();
  });

  it('iptal toplantıda tutanak düğmeleri ve kapatma yoktur', () => {
    sunucu([]);
    // Notun değiştirilebilirliği sunucudan gelir (notDegistirirMi, iptalde false).
    ac(<ToplantiGorunumu t={sablonlu({ durum: 'iptal', iptalNedeni: 'ORN-vardiya değişti', notlar: [{ ...sablonlu().notlar[0]!, degistirebilir: false }] })} eposta={false} />);
    expect(screen.queryByRole('button', { name: /^Not$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Karar$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aksiyon$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Tutanağı kapat/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'ORN-Şef katılım' })).toBeNull();
    expect(screen.getByText('İptal nedeni: ORN-vardiya değişti')).toBeTruthy();
  });
});

describe('bitisiKaydir (3863)', () => {
  it('süre korunur; bitiş başlangıçtan önce ya da saat eksikse bitiş değişmez; gün aşarsa 23:59', () => {
    expect(bitisiKaydir('09:00', '09:30', '16:00')).toBe('16:30');
    expect(bitisiKaydir('09:00', '08:00', '16:00')).toBe('08:00');
    expect(bitisiKaydir('09:00', '09:30', '')).toBe('09:30');
    expect(bitisiKaydir('09:00', '10:00', '23:30')).toBe('23:59');
  });
});

acikFormSinavi('Toplantı formu', {
  ac: async () => {
    const t = toplanti({ ...SABIT_SAAT, surum: 1, konuTuru: 'serbest', konu: null, ilgililer: [] });
    const oku = (y: string) => y === '/toplantilar/7';
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => (oku(adres.replace('/api', '')) ? json(200, { toplanti: t, izinler: { yaz: true, eposta: false } }) : json(200, { cakismalar: [] }))));
    const d = cakismaSunucusu({ oku, yeni: { toplanti: { ...t, yer: 'ORN-Salon 9', surum: 2 }, izinler: { yaz: true, eposta: false } }, yaz: /toplantilar\/7$/, yeniSurum: 2 });
    const Canli = () => {
      const s = useQuery({ queryKey: ['toplantilar', 'ayrinti', 7], queryFn: () => api.get<{ toplanti: Toplanti }>('/toplantilar/7') });
      return s.data === undefined ? null : <ToplantiFormu toplanti={s.data.toplanti} eposta={false} kapat={vi.fn()} kaydedildi={vi.fn()} />;
    };
    ac(<Canli />);
    await screen.findByLabelText(/^Başlık/);
    return d;
  },
  yaz: () => { fireEvent.change(screen.getByLabelText(/^Başlık/), { target: { value: 'ORN-Yeni başlık' } }); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(screen.getByLabelText<HTMLInputElement>('Yer').value).toBe('ORN-Salon 9'); },
});
