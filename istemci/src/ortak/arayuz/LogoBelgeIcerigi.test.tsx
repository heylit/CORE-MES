import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { LogoBelgeAramaCevabi, LogoBelgeBulgusu } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBelgeIcerigiCevabi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { LogoBelgeAramasi } from './LogoBelgeAramasi.tsx';
import { LogoBelgeIcerigi } from './LogoBelgeIcerigi.tsx';

// 4172-6 (madde 1 B, madde 2 a): "İçeriği gör" pencerede ayrıntıya geçer, "Sonuçlara dön" listeyi aramayı tekrarlamadan getirir. Veri uydurmadır (ORN-).
const BELGE: LogoBelgeBulgusu = {
  logoKayitNo: 41, no: 'ORN-SS-141', belgeNo: null, tarih: '2026-11-12', cariKodu: 'ORN-C-1001', cariAdi: 'ORN Deneme Makina', projeKodu: null, projeAdi: null,
  aciklama: null, tutar: '48000', dovizTuru: null, iptal: false, satirSayisi: 1,
  satirlar: [{ kod: 'ORN-MLZ-0042', ad: 'ORNEK Mil', miktar: '120', birim: 'ADET', aciklama: null }], core: null, bagla: null,
};
const ARAMA: LogoBelgeAramaCevabi = { durum: 'tamam', ileti: null, fiyatGorunur: true, belgeler: [BELGE], baglanacak: null };
const icerik = (fiyat: boolean): LogoBelgeIcerigiCevabi => ({
  durum: 'tamam', ileti: null, fiyatGorunur: fiyat,
  belge: {
    tur: 'satis-siparisi', logoKayitNo: 41, no: 'ORN-SS-141', belgeNo: null, tarih: '2026-11-12', iptal: false, cariKodu: 'ORN-C-1001', cariAdi: 'ORN Deneme Makina',
    odemePlani: 'ORN-30G', projeKodu: 'ORN-PRJ-7', dovizTuru: 0, kur: fiyat ? '1' : null,
    brut: fiyat ? '48000' : null, iskonto: fiyat ? '0' : null, kdv: fiyat ? '9600' : null, net: fiyat ? '57600' : null,
    satirlar: [{ logoKayitNo: 42, kod: 'ORN-MLZ-0042', ad: 'ORNEK Mil', miktar: '120', birim: 'ADET', fiyat: fiyat ? '400' : null, tutar: fiyat ? '48000' : null, kdvOrani: '20', karsilanan: '40', siparisNo: null }],
  },
});
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
function sunucuKur(icerikAcik: boolean, fiyat = true) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = adres.replace('/api', '');
    istekler.push(yol);
    if (yol === '/logo/belge-arama-durumu') return json({ acik: true, neden: null });
    if (yol === '/logo/belge-icerigi-durumu') return json({ acik: icerikAcik });
    if (yol.startsWith('/logo/belge-icerigi/')) return json(icerik(fiyat));
    return json(ARAMA);
  }));
  return istekler;
}
async function ara(tur: 'satis-siparisi' | 'proje' = 'satis-siparisi') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><MemoryRouter><LogoBelgeAramasi tur={tur} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: "Logo'da ara" }));
  const pencere = await screen.findByRole('dialog');
  fireEvent.change(within(pencere).getByLabelText(/Aranan/), { target: { value: 'ORN-MLZ' } });
  fireEvent.click(within(pencere).getByRole('button', { name: 'Ara' }));
  await within(pencere).findAllByText('ORN-SS-141');
  return pencere;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Logo belge içeriği (4172-6)', () => {
  it('"İçeriği gör" ayrıntıya geçer: başlık, satır, sevk edilen ve toplamlar; "Sonuçlara dön" aramayı tekrarlamaz', async () => {
    const istekler = sunucuKur(true);
    const pencere = await ara();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'İçeriği gör' }));
    const ayrinti = await within(pencere).findByRole('region', { name: 'Logo belge içeriği' });
    expect(await within(ayrinti).findByText('ORN-30G')).toBeTruthy();
    expect(within(ayrinti).getByText('ORN-PRJ-7')).toBeTruthy();
    expect(within(ayrinti).getByText('Sevk edilen')).toBeTruthy();
    expect(within(ayrinti).getByText('57.600,00 TL')).toBeTruthy();
    expect(istekler).toContain('/logo/belge-icerigi/satis-siparisi/41');
    expect(within(pencere).queryByRole('button', { name: 'Ara' })).toBeNull();
    const aramaSayisi = istekler.filter((y) => y.startsWith('/logo/belge-ara?')).length;
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Sonuçlara dön' }));
    await waitFor(() => { expect(within(pencere).getByRole('button', { name: 'Ara' })).toBeTruthy(); });
    expect(within(pencere).getByText('ORN-SS-141')).toBeTruthy();
    expect(istekler.filter((y) => y.startsWith('/logo/belge-ara?')).length).toBe(aramaSayisi);
  });

  it('fiyat görünmezse tutar sütunu ve toplamlar çizilmez, miktar kalır', async () => {
    sunucuKur(true, false);
    const pencere = await ara();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'İçeriği gör' }));
    const ayrinti = await within(pencere).findByRole('region', { name: 'Logo belge içeriği' });
    expect(await within(ayrinti).findByText('120 ADET')).toBeTruthy();
    expect(within(ayrinti).queryByText('Birim fiyat')).toBeNull();
    expect(within(ayrinti).queryByText('Net')).toBeNull();
  });

  it('içerik okuması kapalıyken ve projede düğme yok', async () => {
    sunucuKur(false);
    const pencere = await ara();
    expect(within(pencere).queryByRole('button', { name: 'İçeriği gör' })).toBeNull();
    cleanup();
    const istekler = sunucuKur(true);
    const proje = await ara('proje');
    expect(within(proje).queryByRole('button', { name: 'İçeriği gör' })).toBeNull();
    expect(istekler).not.toContain('/logo/belge-icerigi-durumu');
  });

  // 4667: talep satırında hizmet "Hizmet" rozetiyle, malzeme ya da hizmet olmayan satır tür numarasıyla; malzeme ve türü okunmamış satır rozetsiz.
  it('talep satırı türü: hizmet rozeti, başka tür numarası, malzemede rozet yok', async () => {
    const satir = (ref: number, kod: string | null, satirTuru: number | null) => ({
      logoKayitNo: ref, kod, ad: kod === null ? null : `ORN ${kod}`, miktar: '1', birim: 'ADET', fiyat: null, tutar: null, kdvOrani: null, karsilanan: '0', siparisNo: null, satirTuru,
    });
    const cevap: LogoBelgeIcerigiCevabi = {
      durum: 'tamam', ileti: null, fiyatGorunur: false,
      belge: {
        tur: 'talep', logoKayitNo: 51, no: 'ORN-TF-51', belgeNo: null, tarih: '2026-12-04', iptal: false, cariKodu: null, cariAdi: null, odemePlani: null,
        projeKodu: null, dovizTuru: null, kur: null, brut: null, iskonto: null, kdv: null, net: null,
        satirlar: [satir(511, 'ORN-MLZ-1', 0), satir(512, 'ORN-HZM-1', 4), satir(513, null, 3), satir(514, 'ORN-MLZ-2', null)],
      },
    };
    vi.stubGlobal('fetch', vi.fn(async () => json(cevap)));
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={istemci}><LogoBelgeIcerigi tur="talep" logoKayitNo={51} don={() => undefined} /></QueryClientProvider>);
    const tablo = await screen.findByRole('table', { name: 'Belge satırları' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar.map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual(['ORN-MLZ-1ORN ORN-MLZ-1', 'ORN-HZM-1HizmetORN ORN-HZM-1', '—Tür 3', 'ORN-MLZ-2ORN ORN-MLZ-2']);
  });
});
