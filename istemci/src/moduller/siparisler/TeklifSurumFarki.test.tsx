import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { TeklifSurumFarki } from './TeklifSurumFarki.tsx';
import { TeklifSurumu } from './TeklifSurumu.tsx';

// Cevaplar uydurmadır (ORN-).
const SURUM1 = {
  surumNo: 1, iskontoOrani: '0.00', teslimGun: 30, terminTarihi: null, odemeKosulu: '30 gün', gecerlilik: '2026-11-20', aciklama: null, olusturma: '2026-11-12T10:20:00+03:00',
  fiyatlar: [{ satirId: 11, birimFiyat: '120.0000', iskontoluFiyat: '120.0000', tutar: '24000.00', birimFiyati: null }], toplam: '24000.00',
  kdvOrani: '20.00', kdvTutari: '4800.00', genelToplam: '28800.00', iskontoOnaylayan: null, iskontoOnayAni: null, onay: { gerekir: false, indirim: null, tutar: null },
} satisfies TeklifAyrintiCevabi['surumler'][number];
const SURUM2 = {
  ...SURUM1, surumNo: 2, iskontoOrani: '5.00', teslimGun: 25,
  fiyatlar: [{ satirId: 11, birimFiyat: '118.0000', iskontoluFiyat: '112.1000', tutar: '22420.00', birimFiyati: null }], toplam: '22420.00', kdvTutari: '4484.00', genelToplam: '26904.00',
} satisfies TeklifAyrintiCevabi['surumler'][number];
const TEKLIF = {
  id: 21, no: 'TK-2026-0021', durum: 'verildi', firmaId: 7, firmaAd: 'ORN-Firma A', firmaKodu: null, baslik: 'ORN-Teklif', paraBirimi: 'TRY', istenenTarih: null, aciklama: null, not: null,
  kabulSurumu: null, siparisId: null, siparisteSurumNo: null, sonSurumNo: 2, olusturma: '2026-11-11T09:00:00+03:00', guncelleme: null, surum: 4, olusturanId: 3, arsiv: null, rfqId: null, rfqNo: null,
  satirlar: [{ id: 11, sira: 1, malzemeNo: null, malzemeKodu: null, malzemeAdi: null, aciklamalar: [], tanim: 'ORN-Mil 40', birim: 'adet', miktar: '200.000', yerlilikOrani: null, siparisBirimi: null }],
  surumler: [SURUM1, SURUM2], kdvSecenekleri: { oranlar: ['20.00'], genel: '20.00' },
} satisfies TeklifAyrintiCevabi;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function ciz(islemler: string[], surum = SURUM2, onceki: typeof SURUM1 | null = SURUM1, teklif: TeklifAyrintiCevabi = TEKLIF) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    istekler.push(adres.replace('/api', ''));
    if (adres.endsWith('/oturum')) return new Response(JSON.stringify({ kullanici: { id: 7, ad: 'ORN-Kullanici', islemler } }), { status: 200 });
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'yok' }), { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TeklifSurumFarki teklif={teklif} surum={surum} onceki={onceki} />
    </QueryClientProvider>,
  );
  return istekler;
}

describe('Teklif sürüm geçmişinde fark (3635)', () => {
  it('fiyatı görende satırda özet çıkar; düğme farkı pencerede açar (eski → yeni, yüzde, genel toplam)', async () => {
    const istekler = ciz(['siparisler.oku', 'siparisler.fiyat-oku']);
    expect(await screen.findByText('1 kalemde fiyat')).toBeTruthy();
    expect(screen.getByText('İskonto')).toBeTruthy();
    expect(screen.getByText('Teslim süresi')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 1 ile farkı göster' }));
    const pencere = await screen.findByRole('dialog');
    expect(within(pencere).getByText('ORN-Mil 40')).toBeTruthy();
    expect(pencere.textContent).toMatch(/120,00 TRY → 118,00 TRY/);
    expect(pencere.textContent).toMatch(/30 gün → 25 gün/);
    expect(pencere.textContent).toMatch(/%0 → %5/);
    expect(pencere.textContent).toMatch(/28\.800,00 TRY → 26\.904,00 TRY/);
    expect(istekler.filter((i) => i !== '/oturum')).toEqual([]);
  });

  it('fiyatı görmeyende fiyat, iskonto ve toplam farkı ne özette ne pencerede çıkar; KDV oranı ve koşul farkı çıkar; ek istek yok', async () => {
    const istekler = ciz(['siparisler.oku'], { ...SURUM2, kdvOrani: '10.00' });
    await waitFor(() => expect(istekler).toContain('/oturum'));
    await new Promise((coz) => setTimeout(coz, 30));
    expect(screen.getByText('Teslim süresi')).toBeTruthy();
    expect(screen.getByText('KDV oranı')).toBeTruthy();
    expect(screen.queryByText('İskonto')).toBeNull();
    expect(screen.queryByText(/kalemde fiyat/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sürüm 1 ile farkı göster' }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere.textContent).toMatch(/30 gün → 25 gün/);
    expect(pencere.textContent).toMatch(/%20 → %10/);
    expect(pencere.textContent).not.toMatch(/TRY|118|120|%5|ORN-Mil|Kalem birim|Genel toplam/);
    expect(istekler.filter((i) => i !== '/oturum')).toEqual([]);
  });

  it('ilk sürümde "İlk sürüm", fark yoksa "ile aynı" yazar; düğme çizilmez', async () => {
    ciz(['siparisler.fiyat-oku'], SURUM1, null);
    expect(await screen.findByText('İlk sürüm')).toBeTruthy();
    cleanup();
    ciz(['siparisler.fiyat-oku'], { ...SURUM1, surumNo: 2 }, SURUM1);
    expect(await screen.findByText('Sürüm 1 ile aynı')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('fiyat görmeyende yalnız fiyat ya da iskonto değiştiyse "Koşullarda fark yok" yazar', async () => {
    const istekler = ciz(['siparisler.oku'], { ...SURUM1, surumNo: 2, iskontoOrani: '5.00', fiyatlar: [{ satirId: 11, birimFiyat: '118.0000', iskontoluFiyat: '112.1000', tutar: '22420.00', birimFiyati: null }] }, SURUM1);
    await waitFor(() => expect(istekler).toContain('/oturum'));
    await new Promise((coz) => setTimeout(coz, 30));
    expect(screen.getByText('Koşullarda fark yok')).toBeTruthy();
    expect(screen.queryByText(/ile aynı/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('teklif föyünde KDV oranı fiyat görmeyene de görünür; KDV tutarı ve toplam görünmez', async () => {
    const istekler: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      istekler.push(adres);
      return new Response(JSON.stringify({ kullanici: { id: 7, ad: 'ORN-Kullanici', islemler: ['siparisler.oku'] } }), { status: 200 });
    }));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeklifSurumu teklif={TEKLIF} surum={{ ...SURUM2, iskontoOrani: null, toplam: null, kdvTutari: null, genelToplam: null }} kabul={false} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(istekler.length).toBeGreaterThan(0));
    await new Promise((coz) => setTimeout(coz, 30));
    expect(screen.getByText('KDV oranı')).toBeTruthy();
    expect(screen.getByText('%20')).toBeTruthy();
    expect(screen.queryByText(/Genel toplam|Toplam \(KDV hariç\)/)).toBeNull();
  });

  // 4687: sürüm 2'nin kalemleri ayrı satırlardır; sürüm 1'inkiler `eskiSatirlar`da gelir.
  const KALEM = TEKLIF.satirlar[0]!;
  const KUMELI = {
    ...TEKLIF, satirlar: [{ ...KALEM, id: 21, miktar: '300.000' }, { ...KALEM, id: 22, sira: 2, tanim: 'ORN-Pul', miktar: '4.000' }],
    eskiSatirlar: [KALEM, { ...KALEM, id: 12, sira: 2, tanim: 'ORN-Burc', miktar: '6.000' }],
  } satisfies TeklifAyrintiCevabi;
  const fiyat = (satirId: number, f: string, tutar: string) => ({ satirId, birimFiyat: f, iskontoluFiyat: f, tutar, birimFiyati: null });
  const K1 = { ...SURUM1, fiyatlar: [fiyat(11, '120.0000', '24000.00'), fiyat(12, '50.0000', '300.00')] };
  const K2 = { ...SURUM1, surumNo: 2, fiyatlar: [fiyat(21, '120.0000', '36000.00'), fiyat(22, '30.0000', '120.00')] };

  it('T37: eklenen ve çıkan kalem fiyatıyla, miktarı değişen kalem eski ve yeni miktarıyla yazılır; fiyatı görmeyende yalnız miktar', async () => {
    for (const [islemler, pul, burc] of [[['siparisler.oku', 'siparisler.fiyat-oku'], '4 adet × 30,00 TRY', '6 adet × 50,00 TRY'], [['siparisler.oku'], '4 adet', '6 adet']] as const) {
      const gizle = (s: typeof K1) => (islemler.length === 2 ? s : { ...s, fiyatlar: s.fiyatlar.map((f) => ({ ...f, birimFiyat: null, iskontoluFiyat: null, tutar: null })) }) as typeof K1;
      ciz([...islemler], gizle(K2), gizle(K1), KUMELI);
      expect(await screen.findByText('3 kalem değişti')).toBeTruthy();
      if (islemler.length === 2) await waitFor(() => expect(screen.queryByText('İskonto')).toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'Sürüm 1 ile farkı göster' }));
      const satirlar = within(await screen.findByRole('region', { name: 'Kalemler' })).getAllByRole('listitem').map((x) => x.textContent);
      expect(satirlar).toEqual(['ORN-Mil 40200 adet → 300 adet', `ORN-PulEklendi ${pul}`, `ORN-BurcÇıkarıldı ${burc}`]);
      cleanup();
    }
  });

  it('T38: eski sürümün föyü kendi kalemlerini ve tutarını yazar', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kullanici: { id: 7, ad: 'ORN-Kullanici', islemler: ['siparisler.oku'] } }), { status: 200 })));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeklifSurumu teklif={KUMELI} surum={K1} kabul={false} />
      </QueryClientProvider>,
    );
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([expect.stringMatching(/ORN-Mil 40.*200 adet/), expect.stringMatching(/ORN-Burc.*6 adet/)]);
  });

  it('5044: müşteri kodu ve açıklama farkta eski ve yeni hâliyle, föyde tanımın altında yazılır', async () => {
    const satirlar = [{ ...KALEM, id: 21, musteriKodu: 'ORN-MK-2', aciklama: 'ORN eloksal' }];
    const teklif = { ...TEKLIF, satirlar, eskiSatirlar: [{ ...KALEM, musteriKodu: 'ORN-MK-1' }] } satisfies TeklifAyrintiCevabi;
    const yeni = { ...SURUM1, surumNo: 2, fiyatlar: [fiyat(21, '120.0000', '24000.00')] };
    ciz(['siparisler.oku'], yeni, SURUM1, teklif);
    fireEvent.click(await screen.findByRole('button', { name: 'Sürüm 1 ile farkı göster' }));
    expect(within(await screen.findByRole('region', { name: 'Kalemler' })).getByRole('listitem').textContent)
      .toBe('ORN-Mil 40Açıklama: — → ORN eloksalMüşteri kodu: ORN-MK-1 → ORN-MK-2');
    cleanup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeklifSurumu teklif={teklif} surum={yeni} kabul={false} />
      </QueryClientProvider>,
    );
    expect(within(screen.getByRole('table')).getByText('Müşteri kodu: ORN-MK-2 · ORN eloksal')).toBeTruthy();
  });
});
