import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BenzerOperasyon, BenzerParca, BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { BenzerParcalarPenceresi } from './BenzerParcalarPenceresi.tsx';

// Biçim sunucunun cevabından (benzer.test.ts); örnek veri uydurmadır.
const cevap = (durum: BenzerParcalarCevabi['durum'], ek: Partial<BenzerParcalarCevabi> = {}): BenzerParcalarCevabi => ({
  durum, rotaGorunur: true, kaynak: { malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, olcu: null }, adaylar: [], ...ek,
});
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const op = (opNo: number, kod: string, ek: Partial<BenzerOperasyon> = {}): BenzerOperasyon => ({
  opNo, operasyonTipi: { id: opNo, kod, ad: null, grup: 'TAL', aktif: true }, tanim: `ORN ${kod}`, disarida: false, istasyonId: 3, makineIdleri: [5],
  dusenMakine: 0, olculenBirimDk: null, ...ek,
});
const aday = (id: number, ek: Partial<BenzerParca> = {}): BenzerParca => ({
  malzeme: { id, kod: `ORN-PRC-${String(id)}`, ad: `ORN parça ${String(id)}` }, benzerlik: 0.87, ayniModel: false, kaba: false, nedenler: ['ölçü farkı %4'],
  olcu: { aMm: 120, bMm: 40, cMm: 40, donel: true }, rota: { harf: 'B', adimSayisi: 2 }, olculenBirimDk: 6.25, operasyonlar: [op(10, 'TRN'), op(20, 'FRZ')], ...ek,
});

function kur(durum: BenzerParcalarCevabi['durum'], ek: Partial<BenzerParcalarCevabi> = {}, mevcutOperasyon = 0) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres.replace('/api', '')); return json(200, cevap(durum, ek)); }));
  const kapat = vi.fn();
  const al = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BenzerParcalarPenceresi malzeme={{ id: 7, kod: 'ORN-PRC-1001' }} mevcutOperasyon={mevcutOperasyon} al={al} kapat={kapat} />
    </QueryClientProvider>,
  );
  return { istekler, kapat, al };
}

describe('Benzer parçalar penceresi (4405)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('kartın numarasıyla sorar; imza bekliyorsa "hesaplanıyor" ve Yenile yeniden sorar', async () => {
    const { istekler } = kur('imza-bekliyor');
    expect(await screen.findByText(/Benzerlik hesaplanıyor/)).toBeTruthy();
    expect(istekler).toEqual(['/proses/benzer-parcalar?malzemeNo=7']);
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    await vi.waitFor(() => { expect(istekler).toHaveLength(2); });
  });

  it.each([
    ['model-yok', /3B model yok/, false],
    ['analiz-bekliyor', /henüz incelenmedi/, true],
    ['analiz-hatali', /Model okunamadı/, false],
    ['tamam', /Rotası yürürlükte benzer parça bulunamadı/, false],
  ] as const)('%s: iletisi görünür, Yenile yalnız bekleyen durumda', async (durum, ileti, yenile) => {
    kur(durum);
    expect(await screen.findByText(ileti)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yenile' }) !== null).toBe(yenile);
  });

  it('Kapat düğmesi pencereyi kapatır', async () => {
    const { kapat } = kur('model-yok');
    await screen.findByText(/3B model yok/);
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(kapat).toHaveBeenCalled();
  });
  it('satır: kart, benzerlik, etiketler, neden, rota zinciri, ölçülen süre; pasif makine ve kalkmış tip uyarısı', async () => {
    kur('tamam', {
      kaynak: { malzeme: { id: 7, kod: 'ORN-PRC-1001', ad: null }, olcu: { aMm: 118, bMm: 40, cMm: 40, donel: true } },
      adaylar: [
        aday(11, { benzerlik: 1, ayniModel: true }),
        aday(12, { kaba: true, olculenBirimDk: null, operasyonlar: [op(10, 'TRN', { dusenMakine: 2 }), op(20, 'BM', { operasyonTipi: { id: 20, kod: 'BM', ad: null, grup: 'KAP', aktif: false } })] }),
      ],
    });
    expect(await screen.findByText('ORN-PRC-11')).toBeTruthy();
    expect(screen.getByText('118 × 40 × 40 mm · dönel')).toBeTruthy();
    expect(screen.getByText('%100')).toBeTruthy();
    expect(screen.getByText('Aynı model')).toBeTruthy();
    expect(screen.getByText('Kaba')).toBeTruthy();
    expect(screen.getAllByText('Rev B · 2 adım')).toHaveLength(2);
    expect(screen.getByText('10 TRN · 20 FRZ')).toBeTruthy();
    expect(screen.getByText('6,3 dk/adet')).toBeTruthy();
    expect(screen.getByText('Ölçüm yok')).toBeTruthy();
    expect(screen.getByText('2 pasif makine alınmaz · 1 operasyon tipi kullanımdan kalkmış')).toBeTruthy();
  });

  it('boş listede Operasyonları al seçilen adayla çağrılır, onaysız kapanır', async () => {
    const { al, kapat } = kur('tamam', { adaylar: [aday(11), aday(12)] });
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-12 operasyonlarını al' }));
    expect(al).toHaveBeenCalledTimes(1);
    expect(al.mock.calls[0]![0].malzeme.id).toBe(12);
    expect(kapat).toHaveBeenCalled();
  });

  it('listede operasyon varken önce onay: Vazgeç değiştirmez, Değiştir alır ve kapatır', async () => {
    const { al, kapat } = kur('tamam', { adaylar: [aday(11)] }, 3);
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' }));
    expect(await screen.findByText(/Mevcut 3 operasyon, ORN-PRC-11 rotasının 2 adımıyla değişir/)).toBeTruthy();
    expect(screen.getByText(/eşleşmeyen madde operasyonsuz kalır/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(al).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    expect(al).toHaveBeenCalledTimes(1);
    expect(kapat).toHaveBeenCalled();
  });

  it('rota yetkisi yok (Risk k3): aday ve benzerlik görünür, ileti çıkar, Operasyonları al pasif', async () => {
    const { al } = kur('tamam', { rotaGorunur: false, adaylar: [aday(11, { rota: null, olculenBirimDk: null, operasyonlar: [] })] });
    expect(await screen.findByText(/Rota bilgisini görme yetkiniz yok/)).toBeTruthy();
    expect(screen.getByText('%87')).toBeTruthy();
    expect(screen.getByText('Yetki yok')).toBeTruthy();
    const d = screen.getByRole('button', { name: 'ORN-PRC-11 operasyonlarını al' });
    expect((d as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(d);
    expect(al).not.toHaveBeenCalled();
  });
});
