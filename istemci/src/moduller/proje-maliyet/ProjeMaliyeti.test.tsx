import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { HataGovdesi } from '#paylasilan/hata.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { MaliyetOzeti, MasrafSecenekleriCevabi, ProjeMaliyetCevabi } from '#paylasilan/sozlesme/proje-maliyet.ts';
import type { LogoSonAlisCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { ProjeMaliyeti } from './disari.ts';

const BOS_OZET: MaliyetOzeti = { taban: null, tabanGecmisi: [], masraflar: [], masrafToplami: 0, sonGerceklesen: 500, tahminiSon: 1100, fark: null };
const TABANLI: MaliyetOzeti = {
  taban: {
    sira: 2, plan: 900, kalemler: [{ kalem: 'isleme', plan: 900 }], eksikKalemler: ['fason'], isEmriSayisi: 1, gerekce: 'Adet arttı',
    kisiAd: 'Deneme Planlamacı', an: '2026-10-18T09:00:00.000Z', genelGiderGizli: false,
  },
  tabanGecmisi: [{ sira: 1, plan: 800, kalemler: [], eksikKalemler: [], isEmriSayisi: 1, gerekce: null, kisiAd: 'Deneme Planlamacı', an: '2026-10-10T09:00:00.000Z', genelGiderGizli: false }],
  masraflar: [
    { id: 4, belgeId: 41, belgeNo: 'GDR-41', belgeTarihi: '2026-10-15', kategori: 'lojistik', aciklama: 'Numune kargo', tutarTl: 150, iptal: false, sayilmaz: false, gorevId: null, kisiAd: 'Deneme', an: '2026-10-16T09:00:00.000Z' },
    { id: 5, belgeId: 42, belgeNo: 'GDR-42', belgeTarihi: '2026-10-15', kategori: 'personel', aciklama: null, tutarTl: 70, iptal: true, sayilmaz: true, gorevId: null, kisiAd: 'Deneme', an: '2026-10-16T09:00:00.000Z' },
  ],
  masrafToplami: 150, sonGerceklesen: 650, tahminiSon: 1250, fark: 350,
};

// Biçim sunucunun cevabından (proje-maliyet.test.ts); iş emri kayıtlı hâl kurallar.test.ts örneklerinden.
const cevap = (fiyatGorunur: boolean, o: Partial<ProjeMaliyetCevabi> = {}): ProjeMaliyetCevabi => ({
  proje: { id: 7, kod: 'PM.1', ad: 'Maliyetli' },
  siparis: { id: 3, no: 'SIP-0003', termin: '2026-11-15', paraBirimi: 'TRY', tutar: fiyatGorunur ? 2000 : null },
  fiyatGorunur,
  bugun: '2026-10-19',
  gelir: fiyatGorunur ? 2000 : null,
  kurFarki: fiyatGorunur ? 0 : null,
  faturalanan: null,
  faturalananBilinmiyor: false,
  iade: null,
  fazlaAdet: null,
  butce: null,
  hedef: 1000,
  plan: 1000,
  gerceklesen: 500,
  bugunePlan: 400,
  kalanPlan: 600,
  sapma: fiyatGorunur ? 100 : null,
  katkiPayi: fiyatGorunur ? 900 : null,
  iscilikHaricKatki: null,
  katkiOrani: fiyatGorunur ? 0.45 : null,
  planlananKatkiOrani: fiyatGorunur ? 0.5 : null,
  karRiski: { gecikmeGunu: 5, gunlukOran: 0.3, tutar: fiyatGorunur ? 13.5 : null, ceza: null },
  kalemler: [
    { kalem: 'malzeme', plan: 0, gerceklesen: 0, sapmaOrani: null },
    { kalem: 'isleme', plan: 1000, gerceklesen: 500, sapmaOrani: 0.25 },
    { kalem: 'ayar', plan: 0, gerceklesen: 0, sapmaOrani: null },
    { kalem: 'fason', plan: null, gerceklesen: 30, sapmaOrani: null },
    { kalem: 'iscilik', plan: 0, gerceklesen: 0, sapmaOrani: null },
  ],
  haftalar: [
    { hafta: '2026-10-05', planBirikimli: 400, gerceklesenBirikimli: 500 },
    { hafta: '2026-10-12', planBirikimli: 1000, gerceklesenBirikimli: 500 },
  ],
  sapanIsEmirleri: fiyatGorunur ? [{ isEmriId: 1, emirNo: 'UE-1', opNo: 10, istasyonAd: 'Torna', plan: 400, gerceklesen: 500, sapma: 100, neden: 'isleme' }] : [],
  eksikKalemler: ['fason'],
  eksikler: [],
  genelGiderGizli: false,
  telafi: null,
  ozet: BOS_OZET,
  ...o,
});

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const SECENEKLER: MasrafSecenekleriCevabi = { belgeler: [{ id: 43, belgeNo: 'GDR-43', belgeTarihi: '2026-10-20', kategori: 'lojistik', aciklama: 'Kurye', tutarTl: 90 }] };

const SON_ALIS: LogoSonAlisCevabi = {
  okuma: 'acik',
  kayitlar: [{ stokKodu: 'ORN-HM-1', tarih: '2026-11-04', cariKodu: 'ORN-C-1', faturaNo: 'ORN-F-1', miktar: '50', birim: 'KG', fiyat: '186.4', dovizTuru: 20, dovizFiyati: '5.21', dovizKodu: 'EUR' }],
};
let sonAlisYaniti = (): Response => json(200, SON_ALIS);
const FIYATSIZ = [
  { malzemeNo: 7, stokKodu: 'ORN-HM-1', ad: 'ORN Mil', miktar: 20, birim: 'kg' },
  { malzemeNo: 8, stokKodu: 'ORN-HM-2', ad: 'ORN Levha', miktar: 3, birim: 'adet' },
];

interface Cagri { yontem: string; yol: string; govde: unknown; kimlik: string | undefined }
const cagrilar: Cagri[] = [];

function sunucuKur(yanit: () => Response, kullanici: Kullanici | null = null) {
  const yollar: string[] = [];
  cagrilar.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(`${secenek?.method ?? 'GET'} ${yol}`);
    const basliklar = (secenek?.headers ?? {}) as Record<string, string>;
    cagrilar.push({ yontem: secenek?.method ?? 'GET', yol, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined, kimlik: basliklar['istek-kimligi'] });
    if (yol === '/oturum' && kullanici !== null) return json(200, { kullanici } satisfies OturumCevabi);
    if (yol === '/proje-maliyet/7') return yanit();
    if (yol.startsWith('/proje-maliyet/masraf-secenekleri')) return json(200, SECENEKLER);
    if (yol.startsWith('/logo/son-alislar?')) return sonAlisYaniti();
    if (yol === '/projeler/7/yonetim') return json(200, { gorevler: [{ id: 9, ad: 'Numune ölçümü' }] });
    if (secenek?.method === 'POST') return json(200, { tamam: true });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' } satisfies HataGovdesi);
  }));
  return yollar;
}

function cizdir() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={istemci}><MemoryRouter><ProjeMaliyeti projeId={7} /></MemoryRouter></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sonAlisYaniti = () => json(200, SON_ALIS); });

describe('Proje maliyet sekmesi', () => {
  it('fiyat yetkilisine dört göstergeyi, kâr riskini, grafikleri ve sapan iş emirlerini gösterir', async () => {
    const yollar = sunucuKur(() => json(200, cevap(true)), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku', 'sayfa.plan'] });
    cizdir();
    expect(await screen.findByText('Tahmini katkı payı')).toBeTruthy();
    // 236 a: ekran yalnız okur, deftere yazmaz.
    expect(yollar.filter((y) => y.includes('/proje-maliyet/7'))).toEqual(['GET /proje-maliyet/7']);
    expect(screen.getByText('Proje geliri')).toBeTruthy();
    expect(screen.getByText('Bugüne kadarki sapma')).toBeTruthy();
    expect(screen.getByText('5 gün')).toBeTruthy();
    expect((await screen.findByRole('link', { name: /Plana git/ })).getAttribute('href')).toBe('/plan');
    expect(screen.getByRole('table', { name: 'En çok sapan iş emirleri' })).toBeTruthy();
    expect(screen.getByText(/Toplamlara girmeyen kalemler.*Fason/)).toBeTruthy();
  });

  it('plan sayfasını görmeyene "Plana git" bağlantısı çizilmez (yetkisiz sayfaya götürürdü)', async () => {
    sunucuKur(() => json(200, cevap(true)), { id: 2, ad: 'Deneme Muhasebe', islemler: ['finans.maliyet-oku'] });
    cizdir();
    expect(await screen.findByText('Gecikme kâr riski')).toBeTruthy();
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/oturum')).toBe(true); });
    expect(screen.queryByRole('link', { name: /Plana git/ })).toBeNull();
  });

  it('1398 a: döviz siparişinde kur farkı ayrı kartta, işaretiyle; TL siparişinde kart yok', async () => {
    sunucuKur(() => json(200, cevap(true, { siparis: { id: 3, no: 'SIP-0003', termin: '2026-11-15', paraBirimi: 'EUR', tutar: 50 }, kurFarki: 120 })));
    cizdir();
    expect(await screen.findByText('Kur farkı')).toBeTruthy();
    expect(screen.getByText(/^\+120\sTL$/)).toBeTruthy();
    cleanup();
    sunucuKur(() => json(200, cevap(true)));
    cizdir();
    expect(await screen.findByText('Proje geliri')).toBeTruthy();
    expect(screen.queryByText('Kur farkı')).toBeNull();
  });

  it('4897: faturalanan ve düşülen iade ayrı kartta; belge yoksa ve fiyat yetkisi yoksa kart yok', async () => {
    sunucuKur(() => json(200, cevap(true, { faturalanan: 4000, iade: 700 })));
    cizdir();
    const kart = (await screen.findByText('Faturalanan')).parentElement!.parentElement!;
    expect(kart.textContent).toMatch(/4\.000\sTL.*700\sTL iade düşüldü · KDV hariç/);
    cleanup();
    // Tamamı iade: sıfır gösterilir, kart kaybolmaz.
    sunucuKur(() => json(200, cevap(true, { faturalanan: 0, iade: 700 })));
    cizdir();
    expect(await screen.findByText('Faturalanan')).toBeTruthy();
    cleanup();
    sunucuKur(() => json(200, cevap(true, { faturalanan: 500 })));
    cizdir();
    expect(await screen.findByText('İade yok · KDV hariç')).toBeTruthy();
    cleanup();
    // 4947: fatura var ama payı hesaplanamıyor; kart kaybolmaz, nedenini yazar.
    sunucuKur(() => json(200, cevap(true, { faturalananBilinmiyor: true })));
    cizdir();
    expect((await screen.findByText('Faturalanan')).parentElement!.parentElement!.textContent).toMatch(/—.*Fatura var; fiyatı ya da adedi eksik kalem/);
    cleanup();
    sunucuKur(() => json(200, cevap(false)));
    cizdir();
    expect(await screen.findByText(/Toplamlara girmeyen kalemler/)).toBeTruthy();
    expect(screen.queryByText('Faturalanan')).toBeNull();
  });

  it('4897: siparişi açılmamış fason nedeniyle yazılır', async () => {
    sunucuKur(() => json(200, cevap(true, { eksikler: ['fason_siparisi_yok'], katkiPayi: null, katkiOrani: null })));
    cizdir();
    expect(await screen.findByText(/Bazı fason işlerin siparişi açılmamış/)).toBeTruthy();
  });

  it('4763: terminsiz siparişte "termin yok" yazar', async () => {
    sunucuKur(() => json(200, cevap(true, { siparis: { id: 3, no: 'SIP-0003', termin: null, paraBirimi: 'TRY', tutar: 50 } })));
    cizdir();
    expect(await screen.findByText('SIP-0003 · termin yok')).toBeTruthy();
  });

  it('4370: kalemden fazla adet ayrı satırda (fiyat yetkisi olmayanda da); fazla yoksa satır yok', async () => {
    sunucuKur(() => json(200, cevap(false, { fazlaAdet: 200 })));
    cizdir();
    expect(await screen.findByText('Kalemden fazla üretilen: 200 adet (gelire girmez, stokta)')).toBeTruthy();
    cleanup();
    sunucuKur(() => json(200, cevap(true)));
    cizdir();
    expect(await screen.findByText('Proje geliri')).toBeTruthy();
    expect(screen.queryByText(/Kalemden fazla üretilen/)).toBeNull();
  });

  it('2661 a: gizli oranlı ayda toplamlar, katkı, sapma, kâr riski ve genel gider satırı "Gizli"; öteki kalemler ve bütçe görünür', async () => {
    const gizli = cevap(true, {
      genelGiderGizli: true, butce: 1200, hedef: 1200, plan: null, gerceklesen: null, bugunePlan: null, kalanPlan: null, sapma: null,
      katkiPayi: null, katkiOrani: null, planlananKatkiOrani: 0.4, karRiski: { gecikmeGunu: 5, gunlukOran: 0.3, tutar: null, ceza: null },
      kalemler: [
        { kalem: 'isleme', plan: 1000, gerceklesen: 500, sapmaOrani: 0.25 },
        { kalem: 'genel_gider', plan: null, gerceklesen: null, sapmaOrani: null },
      ],
      haftalar: [], sapanIsEmirleri: [],
      ozet: { ...TABANLI, taban: { ...TABANLI.taban!, genelGiderGizli: true, plan: null, kalemler: [{ kalem: 'genel_gider', plan: null }] }, sonGerceklesen: null, tahminiSon: null, fark: null },
    });
    sunucuKur(() => json(200, gizli), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    expect(await screen.findByText(/az kişili personel bileşeni/)).toBeTruthy();
    const kalemler = screen.getByRole('table', { name: 'Maliyet kalemleri' });
    const gg = within(kalemler).getByText('Genel gider').closest('tr')!;
    expect(within(gg).getAllByText('Gizli')).toHaveLength(3);
    const isleme = within(kalemler).getByText('İşleme').closest('tr')!;
    expect(within(isleme).queryByText('Gizli')).toBeNull();
    // Bilinmeyen (—) ile gizli karışmaz: gizli alan "—" yazmaz.
    expect(screen.getByText('Gerçekleşen maliyet').closest('div')?.textContent).toContain('Gizli');
    expect(screen.getByText(/Bütçe 1\.200 TL/)).toBeTruthy();
    expect(screen.getByText('Genel gider oranı gizli; birikim gösterilmez.')).toBeTruthy();
    expect(screen.getByText('Genel gider oranı gizli; iş emri sapmaları gösterilmez.')).toBeTruthy();
    const taban = screen.getByRole('table', { name: 'Taban ve güncel plan' });
    expect(within(within(taban).getByText('Genel gider').closest('tr')!).getAllByText('Gizli')).toHaveLength(3);
  });

  it('fiyat yetkisi yoksa tutar, katkı, sapma ve kâr riski görünmez; maliyet görünür', async () => {
    sunucuKur(() => json(200, cevap(false)));
    cizdir();
    expect(await screen.findByText('Gerçekleşen maliyet')).toBeTruthy();
    expect(screen.queryByText('Proje geliri')).toBeNull();
    expect(screen.queryByText('Tahmini katkı payı')).toBeNull();
    expect(screen.queryByText('Bugüne kadarki sapma')).toBeNull();
    expect(screen.queryByText(/Kâr riski/)).toBeNull();
    expect(screen.queryByRole('table', { name: 'En çok sapan iş emirleri' })).toBeNull();
  });

  it('bağlanmamış kaynak uyarı satırı olarak çıkar; maliyet boş gösterilir, sıfır yazılmaz', async () => {
    sunucuKur(() => json(200, cevap(true, {
      plan: null, gerceklesen: null, bugunePlan: null, kalanPlan: null, sapma: null, katkiPayi: null, haftalar: [], sapanIsEmirleri: [],
      kalemler: (['malzeme', 'isleme', 'ayar', 'fason', 'iscilik', 'genel_gider'] as const).map((kalem) => ({ kalem, plan: null, gerceklesen: null, sapmaOrani: null })),
      eksikKalemler: [], eksikler: ['is_emirleri_bagli_degil'],
    })));
    cizdir();
    expect(await screen.findByText(/Üretim emirlerinin süreleri henüz bağlanmadı/)).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText('0 TL')).toBeNull();
  });

  it('taban, son gerçekleşen ve fark gösterilir; okuyan taban alamaz ve masraf bağlayamaz', async () => {
    sunucuKur(() => json(200, cevap(true, { ozet: TABANLI })));
    cizdir();
    expect(await screen.findByText('+350 TL')).toBeTruthy();
    expect(screen.getByText(/2\. taban · .*Deneme Planlamacı/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Taban ve güncel plan' })).toBeTruthy();
    expect(screen.getByText(/1\. taban 800 TL/)).toBeTruthy();
    expect(screen.getByText('İptal edildi')).toBeTruthy();
    expect(screen.queryByText('Sayılmıyor')).toBeNull();
    expect(screen.queryByRole('button', { name: /Taban al|Tabanı yenile/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Masraf bağla/ })).toBeNull();
  });

  it('PM-49 (2599 a): sayılmayan türdeki eski bağ "Sayılmıyor" işaretiyle listelenir, açıklaması görünür', async () => {
    const eski = { id: 6, belgeId: 43, belgeNo: 'GDR-43', belgeTarihi: '2026-10-15', kategori: 'mal_alimi', aciklama: null, tutarTl: 900, iptal: false, sayilmaz: true, gorevId: null, kisiAd: 'Deneme', an: '2026-10-16T09:00:00.000Z' };
    sunucuKur(() => json(200, cevap(true, { ozet: { ...TABANLI, masraflar: [...TABANLI.masraflar, eski] } })));
    cizdir();
    expect(await screen.findByText('Sayılmıyor')).toBeTruthy();
    const tablo = screen.getByRole('table', { name: 'Projeye bağlı masraf belgeleri' });
    expect(within(tablo).getByRole('columnheader', { name: 'Sayılıyor' })).toBeTruthy();
    expect(within(tablo).getAllByText('Hayır')).toHaveLength(2);
    expect(within(tablo).getAllByText('Evet')).toHaveLength(1);
    expect(screen.getByText(/artık proje masrafı sayılmayan türdedir/)).toBeTruthy();
    expect(screen.getByText(/sonradan satın alma siparişine bağlanmıştır/)).toBeTruthy();
  });

  it('proje yazan tabanı gerekçeyle yeniler ve masraf belgesini görevine bağlar; komutlar istek kimliğiyle gider', async () => {
    sunucuKur(() => json(200, cevap(true, { ozet: TABANLI })), { id: 3, ad: 'Deneme Planlamacı', islemler: ['projeler.yaz', 'finans.maliyet-oku'] });
    cizdir();
    fireEvent.click(await screen.findByRole('button', { name: /Tabanı yenile/ }));
    let pencere = await screen.findByRole('dialog');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yenile' }));
    expect(await within(pencere).findByText('Taban yenileniyor: gerekçe zorunlu.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/Gerekçe/), { target: { value: 'Rota değişti' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Yenile' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yontem === 'POST')).toBe(true); });
    expect(cagrilar.find((c) => c.yontem === 'POST')).toMatchObject({ yol: '/proje-maliyet/7/taban', govde: { gerekce: 'Rota değişti' } });
    expect(cagrilar.find((c) => c.yontem === 'POST')?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });

    fireEvent.click(screen.getByRole('button', { name: /Masraf bağla/ }));
    pencere = await screen.findByRole('dialog');
    await within(pencere).findByRole('option', { name: /GDR-43.*90 TL/ });
    fireEvent.change(within(pencere).getByLabelText(/Gider belgesi/), { target: { value: '43' } });
    await within(pencere).findByRole('option', { name: 'Numune ölçümü' });
    fireEvent.change(within(pencere).getByLabelText(/^Görev/), { target: { value: '9' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağla' }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/proje-maliyet/7/masraflar')).toBe(true); });
    expect(cagrilar.find((c) => c.yol === '/proje-maliyet/7/masraflar')?.govde).toEqual({ belgeId: 43, gorevId: 9 });

    fireEvent.click(screen.getByRole('button', { name: /GDR-41.*bağı kaldır/ }));
    await waitFor(() => { expect(cagrilar.some((c) => c.yol === '/proje-maliyet/masraflar/4/kaldir')).toBe(true); });
  });

  it('emirsiz projede asıl eksik iş emri olarak yazılır; masraf varken bilinmeyen gerçekleşen "dahil" diye gösterilmez', async () => {
    sunucuKur(() => json(200, cevap(true, {
      plan: null, gerceklesen: null, bugunePlan: null, kalanPlan: null, sapma: null, katkiPayi: null, haftalar: [], sapanIsEmirleri: [], eksikKalemler: [],
      eksikler: ['is_emri_yok'], ozet: { ...BOS_OZET, masraflar: TABANLI.masraflar, masrafToplami: 150, sonGerceklesen: null, tahminiSon: null },
    })));
    cizdir();
    expect(await screen.findByText(/Projenin üretim emri yok/)).toBeTruthy();
    expect(screen.getByText(/Üretim dışı masraf 150 TL; üretim gerçekleşeni bilinmiyor/)).toBeTruthy();
    expect(screen.queryByText(/masraf dahil/)).toBeNull();
  });

  it('PM-1 a: işçilik planı yokken katkı payı ve kâr riski sayı yerine "İşçilik planı yok" yazar', async () => {
    sunucuKur(() => json(200, cevap(true, {
      katkiPayi: null, katkiOrani: null, karRiski: { gecikmeGunu: 5, gunlukOran: 0.3, tutar: null, ceza: null }, eksikler: ['iscilik_plani_yok'],
    })));
    cizdir();
    expect(await screen.findByText(/Rotada işçilik \(kişi\) süresi planlanmamış/)).toBeTruthy();
    expect(screen.getAllByText('İşçilik planı yok')).toHaveLength(2);
  });

  it('4947 madde 24: işçilik planı yokken işçilik hariç sayı kendi adıyla yazılır, gerçek katkı ve oranı yazılmaz; eksi sonuç eksi görünür', async () => {
    const eksik = { katkiPayi: null, katkiOrani: null, karRiski: { gecikmeGunu: 5, gunlukOran: 0.3, tutar: null, ceza: null }, eksikler: ['iscilik_plani_yok'] } satisfies Partial<ProjeMaliyetCevabi>;
    sunucuKur(() => json(200, cevap(true, { ...eksik, iscilikHaricKatki: -450 })));
    cizdir();
    const kart = (await screen.findByText('Katkı payı (işçilik hariç)')).closest('.tc-sayi-govde') as HTMLElement;
    expect(kart.textContent).toContain('-450 TL');
    expect(kart.textContent).toContain('İşçilik planı yok; gerçek katkı bundan düşüktür');
    expect(screen.queryByText('Tahmini katkı payı')).toBeNull();
    // Kâr riski bu sayıdan beslenmez, nedeni yazar.
    expect(screen.getAllByText('İşçilik planı yok')).toHaveLength(1);
  });

  it('4947 madde 24: gerçek katkı varsa yalnız o yazılır; gizli ayda ikisi de yazılmaz', async () => {
    sunucuKur(() => json(200, cevap(true, { iscilikHaricKatki: 1200 })));
    const { unmount } = cizdir();
    expect(await screen.findByText('Tahmini katkı payı')).toBeTruthy();
    expect(screen.queryByText(/işçilik hariç/)).toBeNull();
    expect(screen.queryByText('1.200 TL')).toBeNull();
    unmount();
    sunucuKur(() => json(200, cevap(true, { genelGiderGizli: true, katkiPayi: null, iscilikHaricKatki: null, eksikler: ['iscilik_plani_yok'] })));
    cizdir();
    expect(await screen.findByText('Tahmini katkı payı')).toBeTruthy();
    expect(screen.queryByText(/işçilik hariç/)).toBeNull();
  });

  it('4947: eksikler kartların altında kapalı gelir, sayısı yazar; toplamlara girmeyen kalem listenin dışındadır; eksik yoksa satır yoktur', async () => {
    sunucuKur(() => json(200, cevap(true, { eksikler: ['iscilik_plani_yok', 'fason_siparisi_yok'], eksikKalemler: ['fason'], katkiPayi: null, katkiOrani: null })));
    cizdir();
    const ozet = (await screen.findByText('2 eksik bilgi')).closest('details')!;
    expect(ozet.open).toBe(false);
    expect(within(ozet).getAllByRole('listitem', { hidden: true })).toHaveLength(2);
    const kalem = screen.getByText(/Toplamlara girmeyen kalemler/);
    expect(ozet.contains(kalem)).toBe(false);
    const gelir = screen.getByText('Proje geliri');
    for (const x of [ozet, kalem]) expect(gelir.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText('İşçilik planı ve fason siparişi yok').length).toBeGreaterThan(0);
    cleanup();
    sunucuKur(() => json(200, cevap(true, { eksikler: [], eksikKalemler: [] })));
    cizdir();
    await screen.findByText('Proje geliri');
    expect(screen.queryByText(/eksik bilgi/)).toBeNull();
  });

  it('4947: hesaplanamayan kart nedenini kendi yazar', async () => {
    sunucuKur(() => json(200, cevap(true, { eksikler: ['kur_yok', 'is_emri_yok'], gelir: null, gerceklesen: null, katkiPayi: null, katkiOrani: null })));
    cizdir();
    const kart = async (ad: string) => (await screen.findByText(ad, { selector: '.tc-sayi-baslik' })).parentElement!.textContent;
    expect(await kart('Proje geliri')).toContain('Kur girilmemiş');
    expect(await kart('Gerçekleşen maliyet')).toContain('Üretim emri yok');
    cleanup();
    sunucuKur(() => json(200, cevap(true, { eksikler: ['is_emirleri_bagli_degil'], gerceklesen: null })));
    cizdir();
    expect(await kart('Gerçekleşen maliyet')).toContain('Emir süreleri yok');
    cleanup();
    sunucuKur(() => json(200, cevap(true, { eksikler: ['kur_yok'], gelir: 1234 })));
    cizdir();
    expect(await kart('Proje geliri')).toContain('1.234 TL');
  });

  it('3384-c a: fiyatı bilinmeyen malzemeler Logo son alış önerisiyle listelenir; öneri toplamlara girmez', async () => {
    const yollar = sunucuKur(() => json(200, cevap(true, { fiyatsizMalzemeler: FIYATSIZ })), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Fiyatı bilinmeyen malzemeler' });
    const mil = within(tablo).getByText('ORN Mil').closest('tr')!;
    expect(await within(mil).findByText('186,40 TL / kg')).toBeTruthy();
    expect(within(mil).getByText('faturada 5,21 EUR')).toBeTruthy();
    expect(within(mil).getByText('04.11.2026 · ORN-C-1 · ORN-F-1')).toBeTruthy();
    expect(within(within(tablo).getByText('ORN Levha').closest('tr')!).getByText("Logo'da faturalı alış yok")).toBeTruthy();
    expect(screen.getByText('Fiyatı bilinmeyen').closest('div')?.textContent).toContain('2');
    expect(yollar).toContain(`GET /logo/son-alislar?malzemeler=${encodeURIComponent('ORN-HM-1,ORN-HM-2')}`);
  });

  it('3384-c a: birim tutmayan alış karşılaştırılmaz; okuma kapalıysa ya da öneri alınamazsa hücre "Okuma kapalı" yazar, fiyat yazmaz', async () => {
    sonAlisYaniti = () => json(200, { okuma: 'acik', kayitlar: [{ ...SON_ALIS.kayitlar[0]!, birim: 'ADET', fiyat: '3.2', dovizTuru: null, dovizFiyati: null, dovizKodu: null }] } satisfies LogoSonAlisCevabi);
    sunucuKur(() => json(200, cevap(true, { fiyatsizMalzemeler: FIYATSIZ })), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Fiyatı bilinmeyen malzemeler' });
    expect(await within(tablo).findByText('3,20 TL / adet; birim tutmuyor (kg), karşılaştırılmaz')).toBeTruthy();
    cleanup();
    for (const yanit of [() => json(200, { okuma: 'kapali', kayitlar: SON_ALIS.kayitlar } satisfies LogoSonAlisCevabi), () => json(500, { kod: 'SUNUCU', mesaj: 'Hata' } satisfies HataGovdesi)]) {
      sonAlisYaniti = yanit;
      sunucuKur(() => json(200, cevap(true, { fiyatsizMalzemeler: FIYATSIZ })), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
      cizdir();
      const t2 = await screen.findByRole('table', { name: 'Fiyatı bilinmeyen malzemeler' });
      expect(await within(t2).findAllByText('Okuma kapalı')).toHaveLength(2);
      expect(within(t2).queryByText(/186,40/)).toBeNull();
      cleanup();
    }
  });

  it('3384-c a: genel gider gizli ayda fiyatı bilinmeyen malzeme kartı ve öneri isteği yok', async () => {
    const yollar = sunucuKur(() => json(200, cevap(true, { genelGiderGizli: true, fiyatsizMalzemeler: FIYATSIZ })), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    expect(await screen.findByText('Gerçekleşen maliyet')).toBeTruthy();
    expect(screen.queryByText('Fiyatı bilinmeyen malzemeler')).toBeNull();
    expect(yollar.some((y) => y.includes('/logo/son-alislar'))).toBe(false);
  });

  it('4322 D3: telafi emirlerinin maliyeti ayrı kartta, toplamlara dahil yazısıyla; telafi yoksa kart yok, gizli ayda tutar "Gizli"', async () => {
    sunucuKur(() => json(200, cevap(false, { telafi: { emirSayisi: 2, plan: 300, gerceklesen: 450 } })), { id: 1, ad: 'Deneme Planlamacı', islemler: ['finans.maliyet-oku'] });
    cizdir();
    const kart = (await screen.findByText('Telafi maliyeti')).closest('div')!;
    expect(kart.textContent).toContain('450 TL');
    expect(kart.textContent).toContain('2 emir · plan 300 TL · toplamlara dahil');
    cleanup();
    sunucuKur(() => json(200, cevap(true)), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    expect(await screen.findByText('Gerçekleşen maliyet')).toBeTruthy();
    expect(screen.queryByText('Telafi maliyeti')).toBeNull();
    cleanup();
    sunucuKur(() => json(200, cevap(true, { genelGiderGizli: true, telafi: { emirSayisi: 1, plan: null, gerceklesen: null } })), { id: 1, ad: 'Deneme Müdür', islemler: ['finans.maliyet-oku'] });
    cizdir();
    const gizli = (await screen.findByText('Telafi maliyeti')).closest('div')!;
    expect(gizli.textContent).toContain('Gizli');
    expect(gizli.textContent).toContain('1 emir · plan Gizli · toplamlara dahil');
  });

  it('sunucu hatasında iletiyi gösterir', async () => {
    sunucuKur(() => json(403, { kod: 'YETKI_YOK', mesaj: 'Bu işlem için yetkiniz yok.' } satisfies HataGovdesi));
    cizdir();
    expect(await screen.findByText(/yetkiniz yok/)).toBeTruthy();
  });
});
