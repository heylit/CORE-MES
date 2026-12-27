import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { GidecekCevabi, Malzeme360Cevabi, MalzemeAramaCevabi } from '#paylasilan/sozlesme/malzeme-izi.ts';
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
  tedarikciGorunur: false,
  paraGorunur: true,
  para: {
    ortalamaAlis: { tryBirimFiyat: '41.5', teslimSayisi: 3 },
    sonAlis: { birimFiyat: '1.2', paraBirimi: 'EUR', tryBirimFiyat: '43.2', zaman: '2026-10-28T11:20:00.000Z' },
    kg: null,
  },
};

const GIDECEK: GidecekCevabi = {
  ihtiyacDurumu: 'okundu', hesapsizIs: 0,
  ihtiyac: { verilecek: '1360', serbest: '820', siparis: '420', fasonda: '0', eksik: '120', kritikPayi: '0', eksikTarihi: '2027-01-14' },
  satirlar: [
    { emirId: 71, emirNo: 'UE-ORN-71', gun: '2027-01-04', verilecek: '400', ayrilan: '400', urunler: [] },
    { emirId: 75, emirNo: 'UE-ORN-75', gun: '2027-01-14', verilecek: '480', ayrilan: null, urunler: ['YM-ORN-33'] },
    { emirId: 78, emirNo: 'UE-ORN-78', gun: null, verilecek: '480', ayrilan: null, urunler: [] },
  ],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
function sunucuKur(v: Malzeme360Cevabi = V360, islemler: string[] = [], gidecek: GidecekCevabi | number = GIDECEK) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return json(200, { kullanici: { id: 5, ad: 'Deneme', islemler } });
    if (yol.startsWith('/malzeme-izi/malzemeler?')) return json(200, ARAMA);
    if (yol === '/malzeme-izi/malzemeler/9') return json(200, v);
    if (yol === '/malzeme-izi/malzemeler/9/gidecek') return typeof gidecek === 'number' ? json(gidecek, { kod: 'SUNUCU', mesaj: 'Beklenmeyen hata' }) : json(200, gidecek);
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

  it('tedarikçi adı siparişin altında; adı olmayanda boş; görmeyen kişide başlık da değişmez', async () => {
    const gelecek = [{ siparisNo: 'SA-1', tarih: null, miktar: '7', birim: 'kg', tedarikciAdi: 'ORN Çelik' }, { siparisNo: 'SA-2', tarih: null, miktar: '5', birim: 'kg', tedarikciAdi: null }];
    sunucuKur({ ...V360, tedarikciGorunur: true, gelecek });
    ac('/malzeme-izi/9');
    const tablo = await screen.findByRole('table', { name: 'Açık sipariş satırları' });
    expect(within(tablo).getByText('Sipariş ve tedarikçi')).toBeTruthy();
    expect(within(tablo).getByText('SA-1').closest('td')!.textContent).toBe('SA-1ORN Çelik');
    expect(within(tablo).getByText('SA-2').closest('td')!.textContent).toBe('SA-2');
    cleanup();
    sunucuKur();
    ac('/malzeme-izi/9');
    expect(within(await screen.findByRole('table', { name: 'Açık sipariş satırları' })).queryByText(/tedarikçi/i)).toBeNull();
  });

  describe('Gidecek (5314)', () => {
    const tablo = () => screen.findByRole('table', { name: 'Malzemenin gideceği işler' });
    const hucreler = async (no: string) => within((await screen.findByText(no)).closest('tr')!).getAllByRole('cell').map((h) => h.textContent);

    it('iş, gereken gün, verilecek, ayrılan ve toplam eksik; planda günü olmayan "Planda değil"', async () => {
      sunucuKur(V360, ['sayfa.uretim-emirleri']);
      ac('/malzeme-izi/9');
      await tablo();
      expect(await hucreler('UE-ORN-71')).toEqual(['UE-ORN-71', '04.01.2027', '400 kg', '400 kg']);
      expect(await hucreler('UE-ORN-75')).toEqual(['UE-ORN-75YM-ORN-33 için', '14.01.2027', '480 kg', '—']);
      expect(await hucreler('UE-ORN-78')).toEqual(['UE-ORN-78', 'Planda değil', '480 kg', '—']);
      expect((await screen.findByRole('link', { name: 'UE-ORN-71' })).getAttribute('href')).toBe('/uretim-emirleri/71');
      expect(screen.getByText('Eksik 120 kg')).toBeTruthy();
      expect(screen.getByText('Bütün açık işlere 1.360 kg verilecek. Serbest 820 kg, siparişte 420 kg. Malzeme 14.01.2027 gününde yetmiyor.')).toBeTruthy();
    });

    it('kritik seviye payı, fasondaki ve hesaba girmeyen iş yazılır; eksik bilinmiyorsa sıfır yazılmaz', async () => {
      sunucuKur(V360, [], { ...GIDECEK, hesapsizIs: 2, ihtiyac: { ...GIDECEK.ihtiyac!, fasonda: '30', kritikPayi: '120', eksikTarihi: null } });
      ac('/malzeme-izi/9');
      expect(await screen.findByText('Bütün açık işlere 1.360 kg verilecek. Serbest 820 kg, siparişte 420 kg, fasonda 30 kg. Eksiğin 120 kg kadarı kritik seviye için. Malzemesi tanımsız 2 açık iş hesapta yok.')).toBeTruthy();
      cleanup();
      sunucuKur(V360, [], { ...GIDECEK, ihtiyac: { ...GIDECEK.ihtiyac!, serbest: null, eksik: null, kritikPayi: null, eksikTarihi: null } });
      ac('/malzeme-izi/9');
      expect(await screen.findByText('Bütün açık işlere 1.360 kg verilecek. Serbest stok bilinmiyor, siparişte 420 kg. Eksik hesaplanamadı.')).toBeTruthy();
      expect(screen.queryByText(/^Eksik (\d|yok)/)).toBeNull();
    });

    it('ihtiyacı olmayan malzeme, planlama yetkisi olmayan kişi ve okunamayan hesap ayrı söylenir', async () => {
      sunucuKur(V360, [], { ihtiyacDurumu: 'okundu', hesapsizIs: 0, ihtiyac: null, satirlar: [] });
      ac('/malzeme-izi/9');
      expect(await screen.findByText('Bütün açık işlerde bu malzemeye ihtiyaç yok.')).toBeTruthy();
      cleanup();
      const ayrilan = [{ emirId: 71, emirNo: 'UE-ORN-71', gun: null, verilecek: null, ayrilan: '400', urunler: [] }];
      for (const [ihtiyacDurumu, metin] of [['yetki-yok', /Planlama yetkisiyle görünür/], ['okunamadi', /İhtiyaç okunamadı/]] as const) {
        sunucuKur(V360, [], { ihtiyacDurumu, hesapsizIs: null, ihtiyac: null, satirlar: ayrilan });
        ac('/malzeme-izi/9');
        expect(await screen.findByText(metin)).toBeTruthy();
        // Emir sayfasını açamayana iş no düz yazıdır; ihtiyaç sütunları hiç yoktur.
        expect(await hucreler('UE-ORN-71')).toEqual(['UE-ORN-71', '400 kg']);
        expect(screen.queryByRole('link', { name: 'UE-ORN-71' })).toBeNull();
        expect(screen.queryByText(/^Eksik/)).toBeNull();
        cleanup();
      }
    });

    it('hesap hata verirse sayfanın geri kalanı açık kalır, yalnız bölüm yeniden dener', async () => {
      sunucuKur(V360, [], 500);
      ac('/malzeme-izi/9');
      expect(await screen.findByRole('button', { name: /Yeniden/ })).toBeTruthy();
      expect(screen.getByText('LT-000001')).toBeTruthy();
    });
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
