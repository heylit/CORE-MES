import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Malzeme360Cevabi, MalzemeAramaCevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
import { Malzeme360, MalzemeSec } from './Malzeme360.tsx';

const ARAMA: MalzemeAramaCevabi = {
  satirlar: [{ id: 9, kod: 'HM-000009', ad: 'Deneme çubuk', tur: 'hammadde', birim: 'kg', stok: '1250.5' }, { id: 10, kod: 'HM-000010', ad: 'Deneme boru', tur: 'hammadde', birim: 'kg', stok: null }], toplam: 2, sayfa: 1, sayfaBoyu: 50,
};
const V360: Malzeme360Cevabi = {
  kart: { id: 9, kimlik: 'hm/9', kod: 'HM-000009', ad: 'Deneme çubuk', tur: 'hammadde', birim: 'kg', onayDurumu: 'aktif' },
  stok: { toplam: '880', serbest: '820', gruplar: [{ grup: 'kullanilabilir', miktar: '820' }, { grup: 'kalite', miktar: '60' }] },
  gelecek: [{ siparisNo: 'SA-000412', tarih: '2026-11-04', miktar: '700', birim: 'kg' }, { siparisNo: 'SA-000418', tarih: null, miktar: '500', birim: 'kg' }],
  partiler: [
    { partiId: 1, lotNo: 'LT-000001', tedarikciPartiNo: 'TP-1', kayitZamani: '2026-10-28T11:20:00.000Z', acikNcr: true },
    { partiId: 2, lotNo: 'LT-000002', tedarikciPartiNo: null, kayitZamani: '2026-10-20T08:00:00.000Z', acikNcr: false },
  ],
  paraGorunur: true,
  para: {
    ortalamaAlis: { tryBirimFiyat: '41.5', teslimSayisi: 3 },
    sonAlis: { birimFiyat: '1.2', paraBirimi: 'EUR', tryBirimFiyat: '43.2', zaman: '2026-10-28T11:20:00.000Z' },
    kg: null,
  },
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(v: Malzeme360Cevabi = V360, islemler: string[] = []) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return json(200, { kullanici: { id: 5, ad: 'Deneme', islemler } });
    if (yol.startsWith('/malzeme-izi/malzemeler?')) return json(200, ARAMA);
    if (yol === '/malzeme-izi/malzemeler/9') return json(200, v);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Malzeme kartı bulunamadı.' });
  }));
  return istekler;
}
function ac(adres: string) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes>
          <Route path="/malzeme-izi" element={<MalzemeSec />} />
          <Route path="/malzeme-izi/:id" element={<Malzeme360 />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Malzeme 360 (kart 1296)', () => {
  it('arama metni sunucuya gider; satır 360 bağlantısıdır', async () => {
    const istekler = sunucuKur();
    ac('/malzeme-izi');
    const kod = await screen.findByText('HM-000009');
    expect(kod.closest('a')?.getAttribute('href')).toBe('/malzeme-izi/9');
    // Stok sütunu: birim yanındaki sütundadır; bakiyesi olmayanda sıfır uydurulmaz.
    expect(within(kod.closest('tr')!).getByText('1.250,5')).toBeTruthy();
    expect(within(screen.getByText('HM-000010').closest('tr')!).getByText('—')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kod ya da ad ara'), { target: { value: 'çubuk' } });
    await vi.waitFor(() => expect(istekler.some((y) => y.includes('metin=%C3%A7ubuk'))).toBe(true));
  });

  it('arama adreste durur: adresle açılınca kutu ve istek aynı aramayla gelir', async () => {
    const istekler = sunucuKur();
    ac('/malzeme-izi?ara=%C3%A7ubuk&sayfa=2');
    await vi.waitFor(() => expect(istekler.some((y) => y.includes('metin=%C3%A7ubuk') && y.includes('sayfa=2'))).toBe(true));
    expect((screen.getByLabelText('Kod ya da ad ara') as HTMLInputElement).value).toBe('çubuk');
  });

  it('şerit stok grupları ve siparişte gelen toplamı; tarihsiz sipariş "Tarihsiz"; açık NCR partisi işaretli', async () => {
    sunucuKur(V360, ['sayfa.stok']);
    ac('/malzeme-izi/9');
    expect(await screen.findByRole('heading', { name: 'Deneme çubuk' })).toBeTruthy();
    const serit = screen.getByRole('list', { name: 'Malzemenin hâli' });
    expect(within(serit).getByText('Depoda').closest('li')?.textContent).toContain('820 kg');
    expect(within(serit).getByText('Kalite bekleyen / red').closest('li')?.textContent).toContain('60 kg');
    expect(within(serit).getByText('Siparişte (gelecek)').closest('li')?.textContent).toContain('1.200 kg');
    expect(screen.getByText('Tarihsiz')).toBeTruthy();
    expect(within(screen.getByText('LT-000001').closest('tr')!).getByText('Açık NCR')).toBeTruthy();
    expect((await screen.findByRole('link', { name: /Stok/ })).getAttribute('href')).toBe('/stok/malzemeler/9');
  });

  it('4927: lot Stok\'taki izine, düğme o malzemenin kartına götürür; yetkisi olmayanda ikisi de bağlantı değildir', async () => {
    sunucuKur(V360, ['sayfa.stok', 'sayfa.malzemeler']);
    ac('/malzeme-izi/9');
    expect((await screen.findByRole('link', { name: 'LT-000002' })).getAttribute('href')).toBe('/stok/malzemeler/9?bolum=partiler&iz=2');
    expect(document.querySelector('a[href^="/malzemeler"]')?.getAttribute('href')).toBe('/malzemeler/kart/hm%2F9');
    cleanup();
    sunucuKur(V360, ['sayfa.malzeme-izi']);
    ac('/malzeme-izi/9');
    expect(await screen.findByText('LT-000002')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'LT-000002' })).toBeNull();
    expect(document.querySelector('a[href^="/malzemeler"], a[href^="/stok"]')).toBeNull();
  });

  it('farklı birimdeki sipariş satırları toplanmaz: her birim ayrı kutu, kartın birimi önce', async () => {
    sunucuKur({ ...V360, gelecek: [
      { siparisNo: 'SA-000501', tarih: '2026-11-04', miktar: '3', birim: 'boy' },
      { siparisNo: 'SA-000502', tarih: null, miktar: '0.1', birim: 'kg' },
      { siparisNo: 'SA-000503', tarih: null, miktar: '0.2', birim: 'kg' },
      { siparisNo: 'SA-000504', tarih: null, miktar: '2', birim: 'boy' },
    ] });
    ac('/malzeme-izi/9');
    const serit = await screen.findByRole('list', { name: 'Malzemenin hâli' });
    const kutular = within(serit).getAllByText('Siparişte (gelecek)').map((r) => r.closest('li')?.querySelector('strong')?.textContent);
    expect(kutular).toEqual(['0,3 kg', '5 boy']);
  });

  it('teslim yoksa "0 teslimden" yazılmaz; hurda varsa toplam "(hurda dahil)" der; aynı satırlı siparişler ayrı satır', async () => {
    const satir = { siparisNo: 'SA-000600', tarih: null, miktar: '5', birim: 'kg' };
    sunucuKur({
      ...V360,
      stok: { toplam: '900', serbest: '820', gruplar: [{ grup: 'kullanilabilir', miktar: '820' }, { grup: 'hurda', miktar: '80' }] },
      gelecek: [satir, satir],
      para: { ortalamaAlis: { tryBirimFiyat: null, teslimSayisi: 0 }, sonAlis: null, kg: null },
    });
    ac('/malzeme-izi/9');
    expect(await screen.findByText(/Toplam 900 kg \(hurda dahil\)/)).toBeTruthy();
    expect(screen.queryByText(/teslimden/)).toBeNull();
    expect(screen.getAllByText('SA-000600')).toHaveLength(2);
  });

  it('hurda yoksa toplamda "(hurda dahil)" yazılmaz', async () => {
    sunucuKur();
    ac('/malzeme-izi/9');
    expect(await screen.findByText(/Toplam 880 kg ·/)).toBeTruthy();
    expect(screen.queryByText(/hurda dahil/)).toBeNull();
  });

  it('fiyat yoksa "—", sıfır yazılmaz; finans yetkisi yoksa fiyat bölümü yerine not', async () => {
    sunucuKur();
    ac('/malzeme-izi/9');
    const para = (await screen.findByText('kg fiyatı (referans)')).closest('div')!;
    expect(para.textContent).toContain('—');
    expect(screen.getByText('Ortalama alış').closest('div')!.textContent).toContain('41,50 TL/kg');
    cleanup();
    sunucuKur({ ...V360, paraGorunur: false, para: null, stok: null, gelecek: [] });
    ac('/malzeme-izi/9');
    expect(await screen.findByText('Fiyatlar finans yetkisiyle görünür.')).toBeTruthy();
    expect(screen.getByText('Stokta bakiye ve açık sipariş yok.')).toBeTruthy();
    expect(screen.getByText('Bu kartın stok bakiyesi yok.')).toBeTruthy();
  });

  it('olmayan ya da hizmet kartı (404) "bulunamadı" der, yeniden dene sunmaz', async () => {
    sunucuKur();
    ac('/malzeme-izi/77');
    expect(await screen.findByText('Malzeme bulunamadı.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden/ })).toBeNull();
  });

  it('sunucu hatası (5xx) genel kutu ve yeniden dene gösterir', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(500, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata' })));
    ac('/malzeme-izi/9');
    expect(await screen.findByRole('button', { name: /Yeniden/ })).toBeTruthy();
  });

  it('arama kutusu sözleşmedeki 60 sınırını taşır; 400 iletisi gösterilir, yeniden dene yok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(400, { kod: 'DOGRULAMA', mesaj: 'En çok 60 karakter olabilir.', alan: 'metin' })));
    ac('/malzeme-izi');
    expect(screen.getByLabelText('Kod ya da ad ara').getAttribute('maxlength')).toBe('60');
    expect(await screen.findByText('En çok 60 karakter olabilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Yeniden/ })).toBeNull();
  });
});
