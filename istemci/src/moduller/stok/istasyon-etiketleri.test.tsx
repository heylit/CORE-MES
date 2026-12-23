import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonEtiketleriCevabi, IstasyonSepetiSatiri, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { json, sunucuKur } from './test-ortak.tsx';
import { EtiketSatiri, PENCEREDE_BASILAMADI, YENIDEN_BASILAMADI } from './IstasyonEtiketleri.tsx';

// 4569 a (B): terminalde etiket satırı ve Etiketler penceresi. Sayılar emrin bu istasyondan teslim edileni ve çıkan sepetidir; basılacak satırlar
// sepetin etiketsiz satırları (sepet kartıyla basılır), basılan liste yeni uçtan; Yeniden bas aynı kaydı Etiket Merkezi'nden basar. Veriler ORN-.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'etiket-merkezi.bas'] };
const SALT_OKUR: Kullanici = { id: 10, ad: 'Deneme Okur', islemler: ['stok.istek'] };
const satir = (ek: Partial<IstasyonSepetiSatiri>): IstasyonSepetiSatiri => ({
  malzemeId: 901, kod: 'ORN-PRC-1', ad: 'ORN gövde', partiId: 4, partiEtiketi: 'ORN-LT-1', statuId: 7, miktar: '40.000', yolda: '0.000', uretimEmriId: 30,
  getiren: null, gelis: null, koken: 'uretim', sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 30, ad: 'ORN Taşlama' }, ...ek,
});
const sepetler = (cikan: IstasyonSepetiSatiri[], edilen: string | null): IstasyonSepetleriCevabi => ({
  istasyon: { id: 2, kod: 'ORN-TORNA-1', ad: 'ORN Torna' } as IstasyonSepetleriCevabi['istasyon'],
  gelen: { bekleyen: [], yolda: [] }, cikan, edilen: edilen === null ? [] : [{ malzemeId: 901, kod: 'ORN-PRC-1', miktar: edilen }],
});
const ETIKETLER: IstasyonEtiketleriCevabi = { etiketler: [
  { tur: 'uretim-etiketi', id: 11, no: 'ET-000011', miktar: '10.000', zaman: '2026-12-17T09:40:00+03:00', kisiAd: 'ORN Operatör', hedef: 'OP 30 · ORN Taşlama', durum: 'sepette' },
  { tur: 'teslim', id: 21, no: 'TS-000021', miktar: '40.000', birAdet: 0.5, zaman: '2026-12-17T08:10:00+03:00', kisiAd: 'ORN Operatör', hedef: 'ORN-TAS-1', durum: 'teslim' },
] };

function kur(kullanici: Kullanici, d: IstasyonSepetleriCevabi, ek: Record<string, (g: unknown) => Response> = {}) {
  const istekler = sunucuKur(kullanici, {
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, d),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, ETIKETLER),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu': () => json(404, {}),
    ...ek,
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><EtiketSatiri istasyonId={2} uretimEmriId={30} urunKodu="ORN-PRC-1" /></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
const satirDugmesi = () => screen.findByRole('button', { name: /^Etiketler: / });

describe('4569 terminal etiket satırı', () => {
  it('sayılar: toplam teslim edilen + çıkan, etiketli teslim edilen + sepetin etiketli payı; basılacak farkı', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' })], '80.000'));
    const d = await satirDugmesi();
    await waitFor(() => expect(d.getAttribute('aria-label')).toBe('Etiketler: 90 / 120 etiketli, 30 basılacak'));
    expect(d.dataset['durum']).toBe('bekliyor');
  });

  it('hepsi etiketli: Tamam; üretim yoksa "üretim yok"; basma izni yoksa yalnız görüntü', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '40.000' })], '80.000'));
    expect((await satirDugmesi()).dataset['durum']).toBe('tamam');
    expect(screen.getByText('Tamam')).toBeTruthy();
    cleanup();
    kur(OPERATOR, sepetler([], null));
    await waitFor(async () => expect((await satirDugmesi()).getAttribute('aria-label')).toBe('Etiketler: 0 / 0 etiketli, henüz üretim yok'));
    cleanup();
    kur(SALT_OKUR, sepetler([satir({})], null));
    await waitFor(async () => expect((await satirDugmesi()).dataset['durum']).toBe('yetkisiz'));
    expect(screen.getByText('yalnız görüntü')).toBeTruthy();
  });

  it('pencere: basılacak sepetin etiketsiz satırları kartıyla, basılan liste durum rozetiyle; Yeniden bas aynı kaydı türüyle basar', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    const istekler = kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' }), satir({ partiId: 5, etiketlenen: '40.000' })], '80.000'), {
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
    });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    const basilacak = within(pencere).getByRole('region', { name: 'Basılacak' });
    expect(within(basilacak).getAllByRole('listitem')).toHaveLength(1);
    expect(await within(basilacak).findByRole('button', { name: 'Etiket bas' })).toBeTruthy();
    const basilan = within(pencere).getByRole('region', { name: 'Basılan' });
    const satirlar = await within(basilan).findAllByRole('listitem');
    expect(satirlar.map((l) => l.textContent)).toEqual([expect.stringMatching(/^ET-00001110 adet · OP 30 · ORN Taşlama · .* · ORN OperatörSepetteYeniden bas$/), expect.stringMatching(/^TS-00002180 adet · ORN-TAS-1 · .*Teslim edildiYeniden bas$/)]);
    fireEvent.click(within(satirlar[1]!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(pencere).findByText('Etiket yeniden basıldı · TS-000021')).toBeTruthy();
    fireEvent.click(within(satirlar[0]!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(pencere).findByText('Etiket yeniden basıldı · ET-000011')).toBeTruthy();
    const baskilar = istekler.filter((i) => i.yol === '/etiket-merkezi/sablonlar/teslim-100x50/bas').map((i) => (i.govde as { kayit: unknown }).kayit);
    expect(baskilar).toEqual([{ tur: 'teslim', idler: [21] }, { tur: 'uretim-etiketi', idler: [11] }]);
    expect(istekler.some((i) => i.yontem === 'POST' && i.yol.startsWith('/stok/'))).toBe(false);
  });

  it('4698: teslim alınmış, işlenmemiş girdi Basılacak listesinde ve sayılarda yoktur', async () => {
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' }), satir({ malzemeId: 902, kod: 'ORN-GIRDI-1', ad: 'ORN girdi', partiId: 6, koken: 'teslim', miktar: '8.000' })], null));
    const d = await satirDugmesi();
    await waitFor(() => expect(d.getAttribute('aria-label')).toBe('Etiketler: 10 / 40 etiketli, 30 basılacak'));
    fireEvent.click(d);
    const basilacak = within(within(await screen.findByRole('dialog', { name: 'Etiketler' })).getByRole('region', { name: 'Basılacak' }));
    expect(basilacak.getAllByRole('listitem')).toHaveLength(1);
    expect(basilacak.queryByText(/ORN girdi/)).toBeNull();
  });

  it('pencere yetkisiz: ileti var, Yeniden bas yok, sepet kartının bas düğmesi kapalı; boş listeler kendi metniyle', async () => {
    kur(SALT_OKUR, sepetler([satir({ etiketlenen: '0' })], null), { 'GET /stok/teslim-kutusu/istasyon-etiketleri': () => json(200, { etiketler: [] }) });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    expect(within(pencere).getByText(/Etiket basma yetkin yok/)).toBeTruthy();
    expect(await within(pencere).findByText('Henüz etiket basılmadı.')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Yeniden bas' })).toBeNull();
    expect((within(pencere).getByRole('button', { name: 'Etiket bas' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('baskı düşerse ileti pencerenin içinde, Basılan listesinden yeniden basmayı söyler; kapatılınca gider (360 ve 768de köşe bildirimi pencerenin arkasında kalırdı)', async () => {
    cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'ORN yazıcı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi' });
    kur(OPERATOR, sepetler([satir({ etiketlenen: '10.000' })], '80.000'), {
      'POST /stok/uretim-etiketleri': () => json(200, { etiket: { id: 61, no: 'ET-000061', miktar: '30.000' } }),
      'POST /etiket-merkezi/sablonlar/teslim-100x50/bas': () => json(502, { kod: 'YAZICI_YOK', mesaj: 'Yazıcıya ulaşılamadı.' }),
    });
    fireEvent.click(await satirDugmesi());
    const pencere = await screen.findByRole('dialog', { name: 'Etiketler' });
    fireEvent.click(await within(within(pencere).getByRole('region', { name: 'Basılacak' })).findByRole('button', { name: 'Etiket bas' }));
    const iletiler = await within(pencere).findByRole('list', { name: 'Baskı iletileri' });
    expect(await within(iletiler).findByText(`ET-000061: ${PENCEREDE_BASILAMADI}`)).toBeTruthy();
    const basilan = await within(within(pencere).getByRole('region', { name: 'Basılan' })).findAllByRole('listitem');
    fireEvent.click(within(basilan[1]!).getByRole('button', { name: 'Yeniden bas' }));
    expect(await within(iletiler).findByText(`TS-000021: ${YENIDEN_BASILAMADI}`)).toBeTruthy();
    const kapat = within(iletiler).getAllByRole('button', { name: 'İletiyi kapat' });
    for (const d of kapat) fireEvent.click(d);
    await waitFor(() => expect(within(pencere).queryByRole('list', { name: 'Baskı iletileri' })).toBeNull());
  });
});
