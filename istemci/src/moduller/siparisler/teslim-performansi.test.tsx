import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/Bildirim.tsx';
import { TeslimPerformansi } from './TeslimPerformansi.tsx';

// 4324 D1: Siparişler > Teslim performansı. Dönem ve firma adresten uca gider; satır siparişi açar. Cevap uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const CEVAP: TeslimPerformansiCevabi = {
  rapor: '2026-12-10',
  satirlar: [{
    anahtar: 's1', belgeId: 41, belgeNo: 'ORN-SIP-41', kalemSira: 1, takvimSira: null, firma: { id: 4, ad: 'ORN-Müşteri A' },
    malzeme: { no: 3, kod: 'ORN-GOVDE', ad: null }, miktar: '10', termin: '2026-11-20', fiiliGun: '2026-11-22', teslimEdilen: '10',
    sapmaGun: 2, otd: 'hayir', inFull: 'evet', otif: 'hayir', suruyor: false, kokNeden: null,
  }],
  ozet: { otd: { evet: 0, payda: 1, oran: 0 }, inFull: { evet: 1, payda: 1, oran: 1 }, otif: { evet: 0, payda: 1, oran: 0 }, degerlendirilen: 1, beklemede: 0 }, pareto: { nedenler: [], secilmedi: 0 },
};

function Adres() { const l = useLocation(); return <output aria-label="adres">{l.pathname + l.search}</output>; }

// islemler verilirse oturum o işlemlerle döner; verilmezse oturum okunamaz (işlem yok, yalnız okuma). Yazmalar gövdesiyle yazilanlar'a düşer.
function ciz(adres: string, islemler?: Islem[], cevap: TeslimPerformansiCevabi = CEVAP) {
  const istekler: string[] = [];
  const yazilanlar: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string, i?: RequestInit) => {
    const yol = a.replace('/api', '');
    if (yol === '/oturum') {
      return islemler === undefined ? new Response('{}', { status: 404 }) : new Response(JSON.stringify({ kullanici: { id: 1, ad: 'ORN-Planlamaci', islemler } }), { status: 200 });
    }
    if (yol === '/siparisler/teslim-performansi/kok-neden') {
      yazilanlar.push(JSON.parse(String(i?.body)));
      return new Response(JSON.stringify({ kokNeden: { kod: 'diger', aciklama: 'ORN-açıklama', terminDegisti: false } }), { status: 200 });
    }
    istekler.push(yol);
    return yol.startsWith('/siparisler/teslim-performansi') ? new Response(JSON.stringify(cevap), { status: 200 }) : new Response('{}', { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>
            <Route path="/siparisler/teslim-performansi" element={<><TeslimPerformansi /><Adres /></>} />
            <Route path="/siparisler/:id" element={<Adres />} />
          </Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return { istekler, yazilanlar };
}

const IKI_HAYIR: TeslimPerformansiCevabi = {
  ...CEVAP,
  satirlar: [
    CEVAP.satirlar[0]!,
    { ...CEVAP.satirlar[0]!, anahtar: 's2', belgeNo: 'ORN-SIP-42', kokNeden: { kod: 'malzeme', aciklama: null, terminDegisti: true } },
  ],
  pareto: { nedenler: [{ kod: 'malzeme', sayi: 1 }], secilmedi: 1 },
};
const ADRES = '/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-01&bitis=2026-11-30';

describe('Siparişler > Teslim performansı (4324 D1)', () => {
  it('aralık ve firma adresten uca gider; satıra basınca sipariş açılır', async () => {
    const { istekler } = ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-01&bitis=2026-11-30&firmaId=4');
    expect((await screen.findAllByText('OTIF: Hayır')).length).toBeGreaterThan(0);
    expect(istekler).toEqual(['/siparisler/teslim-performansi?baslangic=2026-11-01&bitis=2026-11-30&firmaId=4']);
    expect(screen.getByRole('button', { name: 'Aralık' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getAllByText('ORN-SIP-41 / 1')[0]!);
    expect(screen.getByLabelText('adres').textContent).toBe('/siparisler/41');
  });

  it('ters aralıkta uç çağrılmaz, alan uyarır; düzeltilince istek gider', async () => {
    const { istekler } = ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-30&bitis=2026-11-01');
    expect(await screen.findByText('Bitiş başlangıçtan önce olamaz.')).toBeTruthy();
    expect(istekler).toEqual([]);
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-12-15' } });
    expect((await screen.findAllByText('OTIF: Hayır')).length).toBeGreaterThan(0);
    expect(istekler).toEqual(['/siparisler/teslim-performansi?baslangic=2026-11-30&bitis=2026-12-15']);
  });

  it('aralıktan aya dönünce elle günler adresten silinir', async () => {
    ciz('/siparisler/teslim-performansi?donem=aralik&baslangic=2026-11-01&bitis=2026-11-30');
    await screen.findAllByText('OTIF: Hayır');
    fireEvent.click(screen.getByRole('button', { name: 'Geçen ay' }));
    expect(screen.getByLabelText('adres').textContent).toBe('/siparisler/teslim-performansi?donem=gecen-ay');
    expect(screen.queryByLabelText('Bitiş')).toBeNull();
  });
});

describe('Siparişler > Teslim performansı: kök neden (4324 D4, kural 4)', () => {
  it('Pareto Hayır satırlarını nedene göre sayar; seçilmeyenler ayrı satırdır', async () => {
    ciz(ADRES, undefined, IKI_HAYIR);
    const kart = await screen.findByRole('list', { name: 'Kök nedenler, çoktan aza' });
    const maddeler = within(kart).getAllByRole('listitem').map((m) => m.textContent);
    expect(maddeler).toEqual(['Malzeme tedariği1 satır · %50', 'Seçilmedi1 satır · %50']);
  });

  it('Hayır satırı yoksa Pareto kartı çizilmez', async () => {
    ciz(ADRES);
    await screen.findAllByText('OTIF: Hayır');
    expect(screen.queryByText('Kök nedenler (OTIF Hayır)')).toBeNull();
  });

  it('yazma yetkisi yoksa kök neden yalnız okunur: düğme yok, termin değiştiyse rozet görünür', async () => {
    ciz(ADRES, ['siparisler.oku'], IKI_HAYIR);
    expect((await screen.findAllByText('Termin değişti')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Seçilmedi').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Kök neden:/ })).toBeNull();
  });

  it('yazabilen düğmeyle pencereyi açar, satır açılmaz; "Diğer" açıklamasız gitmez; kayıt sonrası liste yenilenir', async () => {
    const { istekler, yazilanlar } = ciz(ADRES, ['siparisler.oku', 'siparisler.yaz'], IKI_HAYIR);
    const dugmeler = await screen.findAllByRole('button', { name: 'Kök neden: seçilmedi, değiştir' });
    fireEvent.click(dugmeler[0]!);
    expect(screen.getByLabelText('adres').textContent).toBe(ADRES);
    const pencere = await screen.findByRole('dialog', { name: 'Kök neden: ORN-SIP-41 / 1' });
    expect(within(pencere).queryByRole('button', { name: 'Kaldır' })).toBeNull();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(within(pencere).getByText('Kök neden seçin.')).toBeTruthy();
    fireEvent.change(within(pencere).getByLabelText(/^Kök neden/), { target: { value: 'diger' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(within(pencere).getByText('Açıklama yazın.')).toBeTruthy();
    expect(yazilanlar).toEqual([]);
    fireEvent.change(within(pencere).getByLabelText(/^Açıklama/), { target: { value: '  ORN-açıklama ' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(yazilanlar).toEqual([{ anahtar: 's1', kod: 'diger', aciklama: 'ORN-açıklama' }]); });
    await waitFor(() => { expect(istekler.length).toBe(2); });
    expect(await screen.findByText('Kök neden kaydedildi.')).toBeTruthy();
  });

  it('kayıtlı nedende Kaldır kod boş gönderir', async () => {
    const { yazilanlar } = ciz(ADRES, ['siparisler.yaz'], IKI_HAYIR);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Kök neden: Malzeme tedariği, değiştir' }))[0]!);
    const pencere = await screen.findByRole('dialog', { name: 'Kök neden: ORN-SIP-42 / 1' });
    expect(within(pencere).getByText(/yeniden kaydedin/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaldır' }));
    await waitFor(() => { expect(yazilanlar).toEqual([{ anahtar: 's2', kod: null }]); });
  });
});
