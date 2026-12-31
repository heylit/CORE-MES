import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OkutCozCevabi, SepetEkleGovdesi, SepetSatiri, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { DEPOCU, json, ornekTeslim, secimDegeri, sunucuKur } from './test-ortak.tsx';
import { ustEylemler } from './ust-eylem.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const KODLAR: Record<string, OkutCozCevabi> = {
  'MLZ:901': { tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg' }, parti: null,
    yerler: [{ konumId: 20, kod: 'T1', ad: 'Torna 1', tur: 'istasyon', istasyonId: 1, partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '2.000' }] },
  // 3339: ikinci ayrı kalem (başka malzeme, başka yer).
  'MLZ:902': { tur: 'malzeme', malzeme: { id: 902, kod: 'HM-2', ad: 'Başka', birim: 'adet' }, parti: null,
    yerler: [{ konumId: 40, kod: 'T3', ad: 'Torna 3', tur: 'istasyon', istasyonId: 3, partiId: null, partiEtiketi: null, statuId: null, miktar: '5.000' }] },
  T2: { tur: 'yer', yer: { konumId: 21, kod: 'T2', ad: 'Torna 2', tur: 'istasyon', istasyonId: 2 }, satirlar: null },
  KABUL: { tur: 'yer', yer: { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', tur: 'kabul', istasyonId: null }, satirlar: [
    { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '6.000' },
    { malzemeId: 902, kod: 'HM-2', ad: 'Başka', partiId: null, partiEtiketi: null, statuId: null, miktar: '1.000' },
  ] },
  // İki rafta duran lot: "Hangi raftan aldınız?" sorusu.
  'LOT:4': { tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg' }, parti: { id: 4, etiket: 'TP-4' }, yerler: [
    { konumId: 5, kod: 'KABUL', ad: 'Mal kabul', tur: 'kabul', istasyonId: null, partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '6.000' },
    { konumId: 31, kod: 'A-01-02', ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '1.000' },
  ] },
  'LOC:A-02-01': { tur: 'yer', yer: { konumId: 32, kod: 'A-02-01', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: [
    { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '3.000' },
  ] },
  'LOC:A-02-02': { tur: 'yer', yer: { konumId: 33, kod: 'A-02-02', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: [
    { malzemeId: 903, kod: 'YM-1', ad: 'Statülü parça', partiId: 6, partiEtiketi: 'TP-6', statuId: 2, miktar: '4.000' },
  ] },
  // Aynı lotun üç kalitesi; biri statülü.
  'LOC:A-03-01': { tur: 'yer', yer: { konumId: 34, kod: 'A-03-01', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: (['serbest', 'sartli', 'karar_bekliyor', 'red'] as const).map((kaliteDurumu, i) => (
    { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 4, partiEtiketi: 'TP-4', statuId: null, kaliteDurumu, miktar: `${String(5 - i)}.000` })) },
  'LOT:5': { tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg' }, parti: { id: 4, etiket: 'TP-4' }, yerler: (['serbest', 'sartli', 'red'] as const).map((kaliteDurumu, i) => (
    { konumId: 34, kod: 'A-03-01', ad: null, tur: 'raf_gozu', istasyonId: null, partiId: 4, partiEtiketi: 'TP-4', statuId: null, kaliteDurumu, miktar: `${String(5 - i)}.000` })) },
  'LOC:A-01-01': { tur: 'yer', yer: { konumId: 30, kod: 'A-01-01', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: [] },
  // Katalog etiketi (DEP-64) sunucuda karta çevrilir; ekran için malzeme cevabıdır.
  'MK:HM-1': { tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg' }, parti: null,
    yerler: [{ konumId: 20, kod: 'T1', ad: 'Torna 1', tur: 'istasyon', istasyonId: 1, partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '2.000' }] },
  'KSI-7': { tur: 'kisi', kod: 'KSI-7', kisi: { id: 7, ad: 'Deneme Alıcı' }, istasyon: { id: 2, kod: 'T2', ad: 'Torna 2' } },
  'KSI-8': { tur: 'kisi', kod: 'KSI-8', kisi: { id: 8, ad: 'Uzak Alıcı' }, istasyon: { id: 99, kod: 'X9', ad: 'Uzak tezgah' } },
};
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [],
  istasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }],
  hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'T2', ad: 'Torna 2' }],
  depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: 1, harita: null, zemin: null,
};

function ciz(kullanici: Kullanici, yollar: Record<string, (govde: unknown) => Response> = {}, sepetDugmesi = false) {
  // Taşıma sepeti (1338 a) sunucudadır: eklenen satır sonraki okumada gelir.
  const sepet: SepetSatiri[] = [];
  const tum: Record<string, (govde: unknown) => Response> = {
    'GET /stok/sepet': () => json(200, { satirlar: sepet }),
    'POST /stok/sepet/satir-ekle': (g) => {
      const x = g as SepetEkleGovdesi;
      sepet.push({ id: sepet.length + 1, malzemeId: x.malzemeId, malzemeAd: 'Deneme sac', malzemeKod: 'HM-1', kaynakKonumId: x.kaynakKonumId ?? null, kaynakKonumKod: 'K',
        partiId: x.partiId ?? null, partiEtiketi: 'TP-4', miktar: x.miktar, mevcut: x.miktar, eklenme: '2026-10-30T10:00:00+03:00' });
      return json(200, { satirlar: sepet });
    },
    'POST /stok/sepet/satirlar/1/sil': () => { sepet.splice(0); return json(200, { satirlar: sepet }); },
    'GET /stok/teslim-kutusu/kod-coz': () => json(404, {}),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 0 }),
    'GET /stok/teslim-kutusu/kisi-kodu': () => json(200, { kod: 'KSI-9-x', gecerlilikSonu: '2026-10-20T10:02:00+03:00' }),
    'GET /stok/teslim-kutusu/sepet': () => json(200, { istasyon: { id: 1, kod: 'T1', ad: 'Torna 1' }, emirler: [], satirlar: [] }),
    'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }),
    'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }),
    ...yollar,
  };
  const istekler = sunucuKur(kullanici, tum);
  vi.mocked(fetch).mockImplementation(async (adres, secenek) => {
    const yol = String(adres).replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    istekler.push({ yontem, yol, govde: secenek?.body ? JSON.parse(String(secenek.body)) : undefined });
    if (yol === '/oturum') return json(200, { kullanici });
    if (yol.startsWith('/stok/teslim-kutusu/kod-coz?')) {
      const kod = new URLSearchParams(yol.split('?')[1]).get('kod')!;
      return json(200, KODLAR[kod] ?? { tur: 'bilinmiyor', kod });
    }
    const isle = tum[`${yontem} ${yol.split('?')[0]}`];
    return isle ? isle(secenek?.body ? JSON.parse(String(secenek.body)) : undefined) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  });
  const eylem = ustEylemler.find((e) => e.anahtar === 'malzeme-teslim')!;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const sepetEylemi = ustEylemler.find((e) => e.anahtar === 'tasima-sepeti')!;
  render(<QueryClientProvider client={istemci}><MemoryRouter><BildirimSaglayici>{sepetDugmesi && <sepetEylemi.dugme />}<eylem.dugme /></BildirimSaglayici></MemoryRouter></QueryClientProvider>);
  return istekler;
}
async function okut(pencere: HTMLElement, kod: string) {
  fireEvent.change(within(pencere).getByRole('textbox', { name: /Kod/ }), { target: { value: kod } });
  fireEvent.click(within(pencere).getByRole('button', { name: 'Bul' }));
}

async function pencereAc(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
  return screen.findByRole('dialog');
}

// 5768: okutulan malzeme doğrudan Sepetim'in satırıdır (ad, miktar, çıkar); bırakmanın sonucu kalıcı sonuç kartıyla görünür.
const sepetSatirlari = (pencere: HTMLElement): HTMLElement[] => {
  const liste = within(pencere).queryByRole('list', { name: 'Sepetteki kalemler' });
  return liste ? within(liste).getAllByRole('listitem') : [];
};
const sepette = (pencere: HTMLElement, sayi: number) => waitFor(() => expect(sepetSatirlari(pencere)).toHaveLength(sayi));
async function sepeteEklendi(pencere: HTMLElement, ad: RegExp, adet?: string): Promise<void> {
  await waitFor(() => expect(sepetSatirlari(pencere).length).toBeGreaterThan(0));
  const satir = sepetSatirlari(pencere).at(-1)!;
  expect(satir.textContent).toMatch(ad);
  if (adet !== undefined) expect(within(satir).getByText(adet)).toBeTruthy();
}
const birakDugmesi = (pencere: HTMLElement) => within(pencere).findByRole('button', { name: /: bırak$/ });
const birakmaFormu = (pencere: HTMLElement) => within(pencere).findByRole('form', { name: /^Buraya bırak: / });
async function sonucKarti(pencere: HTMLElement): Promise<string> {
  return (await within(pencere).findByRole('status', { name: 'İşlem sonucu' })).textContent ?? '';
}

describe('Malzeme penceresinin okuyucusu (372 a)', () => {
  it('3339 a: sepet okuyucudan ayrı bölmedir; okutulan satır vurgulanır, bırakma sepet bölmesinde açılır', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    const bolme = await within(pencere).findByRole('region', { name: 'Sepetim' });
    expect(within(bolme).queryByRole('list')).toBeNull();
    expect(within(bolme).queryByRole('textbox')).toBeNull();
    await okut(pencere, 'MLZ:901');
    expect(await within(bolme).findByText('Az önce eklendi')).toBeTruthy();
    expect(within(bolme).getByRole('heading', { level: 3 }).textContent).toBe('Sepetim1');
    await okut(pencere, 'T2');
    expect(await within(bolme).findByRole('form', { name: /^Buraya bırak: Torna 2/ })).toBeTruthy();
    expect(within(pencere).getByRole('textbox', { name: /Kod/ })).toBeTruthy();
  });

  it('3339 a: dolu sepetle açılışta vurgu yok; panel açıkken eklenen satır "Az önce eklendi" ile vurgulanır', async () => {
    ciz(OPERATOR);
    let pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepette(pencere, 1);
    fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    pencere = await pencereAc();
    const bolme = await within(pencere).findByRole('region', { name: 'Sepetim' });
    await sepette(pencere, 1);
    expect(within(bolme).queryByText('Az önce eklendi')).toBeNull();
    await okut(pencere, 'MLZ:902');
    await sepette(pencere, 2);
    const satirlar = within(within(bolme).getByRole('list', { name: 'Sepetteki kalemler' })).getAllByRole('listitem');
    expect(within(satirlar[0]!).queryByText('Az önce eklendi')).toBeNull();
    expect(await within(satirlar[1]!).findByText('Az önce eklendi')).toBeTruthy();
    // 4595 a: kayıt teslimle açılır; kartsız lotlu satırda "Kartsız" rozeti yoktur.
    expect(within(satirlar[0]!).queryByText('Kartsız')).toBeNull();
    expect(within(satirlar[1]!).queryByText('Kartsız')).toBeNull();
  });

  it('3339 a: üst çubuktaki sepet ikonu boş sepette görünmez; doluyken kalem sayısıyla durur ve paneli açar', async () => {
    ciz(OPERATOR, {}, true);
    const pencere = await pencereAc();
    expect(screen.queryByRole('button', { name: /^Sepetim,/ })).toBeNull();
    await okut(pencere, 'MLZ:901');
    await sepette(pencere, 1);
    fireEvent.click(within(pencere).getByRole('button', { name: /Kapat/ }));
    const dugme = await screen.findByRole('button', { name: 'Sepetim, 1 kalem' });
    fireEvent.click(dugme);
    const yeni = await screen.findByRole('dialog');
    expect(await within(yeni).findByRole('list', { name: 'Sepetteki kalemler' })).toBeTruthy();
  });

  it('ayrı QR tuşu yok; okuyucu pencere açılınca kutucukların üstünde hazır', async () => {
    expect(ustEylemler.some((e) => e.anahtar === 'qr-okut')).toBe(false);
    ciz(OPERATOR);
    expect(screen.queryByRole('button', { name: 'QR okut' })).toBeNull();
    const pencere = await pencereAc();
    const kod = within(pencere).getByRole('textbox', { name: /Kod/ });
    const serit = await within(pencere).findByRole('button', { name: /^Bana gelen/ });
    expect(kod.compareDocumentPosition(serit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('operatör: malzemeyi okutur, sepete düşer; istasyonu okutunca bırakır; reddedilen bırakma aynı kaynak kimliğiyle yeniden gönderilir (1338 a)', async () => {
    let sayi = 0;
    const istekler = ciz(OPERATOR, {
      'POST /stok/sepet/gonder': () => (++sayi === 1 ? json(422, { kod: 'DOGRULAMA', mesaj: 'Kaynakta yetmez.' }) : json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000001' }], kalanlar: [] })),
    });
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    expect(istekler.find((i) => i.yol === '/stok/sepet/satir-ekle')?.govde).toEqual({ malzemeId: 901, miktar: '2.000', kaynakKonumId: 20, partiId: 4 });
    expect(await within(pencere).findByRole('region', { name: 'Sepetim' })).toBeTruthy();
    await okut(pencere, 'T1');
    expect(await within(pencere).findByText('Kod tanınmadı: T1')).toBeTruthy();
    await okut(pencere, 'T2');
    const birak = await birakDugmesi(pencere);
    expect((within(pencere).getByRole('textbox', { name: 'Deneme sac miktarı' }) as HTMLInputElement).value).toBe('2');
    fireEvent.click(birak);
    expect((await screen.findAllByText('Kaynakta yetmez.')).length).toBeGreaterThan(0);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Torna 2: bırak' }));
    expect(await sonucKarti(pencere)).toMatch(/^Yolda.*Teslim edildi: Torna 2 · /);
    const postlar = istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/sepet/gonder').map((i) => i.govde as { kaynakKimligi: string });
    expect(postlar).toHaveLength(2);
    expect(postlar[0]).toMatchObject({ satirlar: [{ satirId: 1, hedef: { istasyonId: 2 } }], aliciKodu: null });
    expect(postlar[1]!.kaynakKimligi).toBe(postlar[0]!.kaynakKimligi);
    expect(await within(pencere).findByRole('button', { name: /^Bana gelen/ })).toBeTruthy();
  });

  it('bırakma ekranı okuyucunun altında açılır, kutucuklar yerinde kalır (3085 düzeni); Başka yer seç bırakmayı kapatır', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepette(pencere, 1);
    await within(pencere).findByRole('region', { name: 'Sepetim' });
    await okut(pencere, 'T2');
    await birakmaFormu(pencere);
    expect(within(pencere).getByRole('button', { name: /^Bana gelen/ })).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Başka yer seç' }));
    await waitFor(() => expect(within(pencere).queryByRole('form', { name: /^Buraya bırak/ })).toBeNull());
    expect(within(pencere).getByRole('button', { name: /^Bana gelen/ })).toBeTruthy();
  });

  it('DEP-64: katalog etiketi (MK) okutulunca malzeme sepete düşer', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MK:HM-1');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/kod-coz?kod=MK%3AHM-1')).toBe(true);
  });

  it('sepet doluyken kişi kodu: bırakma kişinin istasyonuna, alıcı koduyla elden gider (Bıraktım yok)', async () => {
    const istekler = ciz(OPERATOR, { 'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000002' }], kalanlar: [] }) });
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepette(pencere, 1);
    await within(pencere).findByRole('region', { name: 'Sepetim' });
    await okut(pencere, 'KSI-7');
    expect((await birakmaFormu(pencere)).getAttribute('aria-label')).toBe('Buraya bırak: Deneme Alıcı · Torna 2');
    expect(within(pencere).getByText('Alıcı: Deneme Alıcı. Teslim edince hemen kapanır; alıcı vardiya sonuna kadar itiraz edebilir.')).toBeTruthy();
    expect(within(pencere).queryByRole('button', { name: 'Bıraktım' })).toBeNull();
    fireEvent.click(await birakDugmesi(pencere));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/gonder')?.govde).toMatchObject({ satirlar: [{ satirId: 1, hedef: { istasyonId: 2 } }], aliciKodu: 'KSI-7' }));
    expect(await sonucKarti(pencere)).toMatch(/^Yapıldı.*Elden teslim edildi: Deneme Alıcı · Torna 2/);
  });

  it('ilk okutulan kişi kodu Elimdekiler\'i o kişiye hedefli açar; gönderilemeyecek istasyondaki kişi hedef olmaz', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'KSI-7');
    const form = await screen.findByRole('dialog', { name: 'Başka yere teslim et' });
    expect(await within(form).findByText('Alıcı: Deneme Alıcı. Teslim edince hemen kapanır; alıcı vardiya sonuna kadar itiraz edebilir.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: /^Elimdekiler/ })).toBeTruthy();
    expect(secimDegeri('Nereye', within(form))).toBe('i:2');
    fireEvent.click(within(form).getByRole('button', { name: 'Kapat' }));
    fireEvent.click(within(within(pencere).getByRole('navigation', { name: 'Okut görünümleri' })).getByRole('button', { name: 'Okut' }));
    await okut(pencere, 'KSI-8');
    const uzak = await screen.findByRole('dialog', { name: 'Başka yere teslim et' });
    expect(await within(uzak).findByText(/Uzak Alıcı buradan teslim edilebilecek bir istasyonda değil/)).toBeTruthy();
    expect(within(uzak).queryByText(/Teslim edince hemen kapanır/)).toBeNull();
    expect(within(uzak).queryByRole('button', { name: 'Teslim et' })).toBeNull();
  });

  it('3085: aynı kod 2 sn içinde ikinci kez gelirse yok sayılır; sonra sepetteki kalem yeniden okutulunca "Zaten sepette" yazar, yeniden eklenmez', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    await okut(pencere, 'MLZ:901');
    expect(istekler.filter((i) => i.yol.startsWith('/stok/teslim-kutusu/kod-coz?kod=MLZ')).length).toBe(1);
    const simdi = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(simdi + 3000);
    try {
      await okut(pencere, 'MLZ:901');
      expect(await within(pencere).findByText('Zaten sepette: Deneme sac, 2. Yeniden eklenmedi.')).toBeTruthy();
      expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle')).toHaveLength(1);
    } finally { saat.mockRestore(); }
  });

  it('4873: lotun hemen ardından okutulan yer kaybolmaz: lot sepete girer, sonra bırakma açılır', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await okut(pencere, 'T2');
    expect(await birakmaFormu(pencere)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle')).toHaveLength(1);
    expect(within(pencere).getByRole('button', { name: 'Torna 2: bırak' })).toBeTruthy();
  });

  it('4873: aradaki okutma hata alsa da sıradakiler işlenir', async () => {
    const istekler = ciz(OPERATOR);
    const asil = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (adres, secenek) => (String(adres).includes('kod=BOZUK') ? Promise.reject(new TypeError('ağ')) : asil(adres, secenek)));
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await okut(pencere, 'BOZUK');
    await okut(pencere, 'T2');
    expect(await birakmaFormu(pencere)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle')).toHaveLength(1);
  });

  it('4873: lot, yer ve KAYDET kartı art arda okutulunca kayıt bir kez oluşur', async () => {
    const istekler = ciz(OPERATOR, { 'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000001' }], kalanlar: [] }) });
    const pencere = await pencereAc();
    for (const k of ['MLZ:901', 'T2', 'CMD:KAYDET']) await okut(pencere, k);
    expect(await sonucKarti(pencere)).toMatch(/^Yolda.*Teslim edildi: Torna 2 · /);
    expect(istekler.filter((i) => i.yol === '/stok/sepet/gonder')).toHaveLength(1);
    expect(istekler.filter((i) => i.yol.endsWith('kod-coz?kod=T2'))).toHaveLength(1);
  });

  // Yüklü cihaz: istek biter ama ekrana haberi geç gelir. Sıra React durumunda tutulsa aynı yer yeniden çözülür, arkasındaki KAYDET düşerdi.
  it('5335: istek sonucu ekrana geç yansısa da her kod bir kez işlenir, KAYDET düşmez', async () => {
    notifyManager.setScheduler((bildir) => { setTimeout(bildir, 15); });
    try {
      const istekler = ciz(OPERATOR, { 'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000001' }], kalanlar: [] }) });
      const pencere = await pencereAc();
      for (const k of ['MLZ:901', 'T2', 'CMD:KAYDET']) await okut(pencere, k);
      expect(await sonucKarti(pencere)).toMatch(/^Yolda.*Teslim edildi: Torna 2 · /);
      for (const k of ['MLZ%3A901', 'T2']) expect(istekler.filter((i) => i.yol.endsWith(`kod-coz?kod=${k}`))).toHaveLength(1);
      expect(istekler.filter((i) => i.yol === '/stok/sepet/gonder')).toHaveLength(1);
    } finally { notifyManager.setScheduler((bildir) => { setTimeout(bildir, 0); }); }
  });

  it('4873: sepete ekleme reddedilirse sıradaki yer kalem sepetteymiş gibi bırakma açmaz', async () => {
    const istekler = ciz(OPERATOR, { 'POST /stok/sepet/satir-ekle': () => json(422, { kod: 'DOGRULAMA', mesaj: 'Kaynakta yetmez.' }) });
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await okut(pencere, 'T2');
    await waitFor(() => expect(istekler.some((i) => i.yol.endsWith('kod-coz?kod=T2'))).toBe(true));
    expect((await screen.findAllByText('Kaynakta yetmez.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(within(pencere).queryByText(/okutma sırada/)).toBeNull());
    expect(within(pencere).queryByRole('form', { name: /^Buraya bırak/ })).toBeNull();
  });

  it('4873: bekleyen okutma ekranda sayılır; panel kapanırsa işlenmediği söylenir ve yeniden açılınca işlenmez', async () => {
    const istekler = ciz(OPERATOR);
    const asil = vi.mocked(fetch).getMockImplementation()!;
    let birak = () => undefined as void;
    vi.mocked(fetch).mockImplementation(async (adres, secenek) => {
      if (String(adres).includes('kod=MLZ')) await new Promise<void>((c) => { birak = c; });
      return asil(adres, secenek);
    });
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    expect(await within(pencere).findByText('Okunuyor')).toBeTruthy();
    await okut(pencere, 'T2');
    expect(await within(pencere).findByText('Okunuyor · 1 okutma sırada')).toBeTruthy();
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Kapat' })[0]!);
    expect(await screen.findByText('1 okutma işlenmedi, yeniden okut: T2')).toBeTruthy();
    await act(async () => { birak(); await Promise.resolve(); });
    await pencereAc();
    expect(istekler.some((i) => i.yol.endsWith('kod-coz?kod=T2'))).toBe(false);
  });

  it('3085: Son yaptıklarım bugünkü işlemi durumuyla gösterir; yoldaki teslimde Geri çek var', async () => {
    ciz(OPERATOR, { 'GET /stok/teslim-kutusu/son-islemlerim': () => json(200, { islemler: [
      { tur: 'teslim', id: 7, no: 'TS-000007', malzemeAd: 'Deneme sac', partiEtiketi: 'TP-4', miktar: '2.000', nereye: { kod: 'T2', ad: 'Torna 2' }, aliciAd: null,
        durum: 'yolda', redNedeni: null, zaman: '2026-10-30T10:05:00+03:00', surum: 1 },
      { tur: 'tasima', id: 3, no: null, malzemeAd: 'Deneme sac', partiEtiketi: null, miktar: '1.000', nereye: { kod: 'A-01-01', ad: null }, aliciAd: null,
        durum: 'yapildi', redNedeni: null, zaman: '2026-10-30T09:00:00+03:00', surum: null },
    ] }) });
    const pencere = await pencereAc();
    const liste = await within(pencere).findByRole('region', { name: 'Son yaptıklarım' });
    const satirlar = await within(liste).findAllByRole('listitem');
    expect(satirlar).toHaveLength(2);
    expect(satirlar[0]!.textContent).toMatch(/Teslim: Torna 2 · TS-000007/);
    expect(within(satirlar[0]!).getByText('Yolda')).toBeTruthy();
    expect(within(satirlar[0]!).getByRole('button', { name: 'Geri çek' })).toBeTruthy();
    expect(satirlar[1]!.textContent).toMatch(/Taşıma: A-01-01/);
    expect(within(satirlar[1]!).queryByRole('button', { name: 'Geri çek' })).toBeNull();
  });

  it('3085: göz seçimi açıkken başka kod okutulursa seçim bırakılır, yeni kod işlenir', async () => {
    const istekler = ciz(DEPOCU);
    const pencere = await pencereAc();
    await okut(pencere, 'LOT:4');
    expect(await within(pencere).findByRole('region', { name: 'Hangi raftan aldınız?' })).toBeTruthy();
    await okut(pencere, 'MLZ:901');
    await waitFor(() => expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/kod-coz?kod=MLZ'))).toBe(true));
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    expect(within(pencere).queryByRole('region', { name: 'Hangi raftan aldınız?' })).toBeNull();
  });

  it('4345: göz seçimi açıkken yer etiketi okutulursa yeni okutmadır; kaynak sessizce o yerin içeriğine dönmez', async () => {
    const istekler = ciz(DEPOCU);
    const pencere = await pencereAc();
    await okut(pencere, 'LOT:4');
    expect(await within(pencere).findByRole('region', { name: 'Hangi raftan aldınız?' })).toBeTruthy();
    await okut(pencere, 'LOC:A-02-02');
    const goz = await within(pencere).findByRole('generic', { name: 'Göz A-02-02 içeriği' });
    expect(goz.textContent).toMatch(/Statülü parça/);
    expect(within(pencere).queryByRole('region', { name: 'Hangi raftan aldınız?' })).toBeNull();
    expect(within(pencere).queryByText('Alınan')).toBeNull();
    expect(istekler.some((i) => i.yol === '/stok/sepet/satir-ekle')).toBe(false);
  });

  it('3119: yer etiketi okutulunca gözün içi görünür; tek kalem olsa da sepete kendiliğinden girmez, "Al" ile girer', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'LOC:A-02-01');
    const goz = await within(pencere).findByRole('generic', { name: 'Göz A-02-01 içeriği' });
    expect(goz.textContent).toMatch(/Deneme sac.*TP-4.*3/);
    expect(istekler.some((i) => i.yol === '/stok/sepet/satir-ekle')).toBe(false);
    fireEvent.click(within(goz).getByRole('button', { name: 'Al' }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/satir-ekle')).toMatchObject({ govde: { malzemeId: 901, kaynakKonumId: 32, partiId: 4, miktar: '3.000' } }));
  });

  it('4593: sepet doluyken üç hedef; Depoya raf arar ve seçilen rafa bırakır, İstasyona yalnız istasyonları listeler', async () => {
    const istekler = ciz(OPERATOR, {
      'GET /stok/konumlar': () => json(200, { satirlar: [{ id: 34, kod: 'A-03-01', ad: null, tur: 'raf_gozu', depoId: 1, depoKod: 'D1' }], toplam: 1 }),
      'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000001' }], kalanlar: [] }),
    });
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    const nereye = within(pencere).getByRole('group', { name: 'Nereye' });
    fireEvent.click(within(nereye).getByRole('button', { name: 'İstasyona' }));
    let liste = await within(pencere).findByRole('region', { name: 'Bırakılacak yeri seç' });
    expect(within(liste).queryByRole('searchbox', { name: /Raf gözü ara/ })).toBeNull();
    expect(within(liste).getByRole('button', { name: /Torna 2/ })).toBeTruthy();
    fireEvent.click(within(nereye).getByRole('button', { name: 'Depoya' }));
    liste = await within(pencere).findByRole('region', { name: 'Bırakılacak yeri seç' });
    expect(within(liste).queryByRole('button', { name: /Torna 2/ })).toBeNull();
    fireEvent.change(within(liste).getByRole('searchbox', { name: /Raf gözü ara/ }), { target: { value: 'A-03' } });
    fireEvent.click(await within(liste).findByRole('button', { name: /A-03-01/ }));
    expect(istekler.some((i) => i.yol.startsWith('/stok/konumlar?tur=raf_gozu') && i.yol.includes('metin=A-03'))).toBe(true);
    fireEvent.click(await birakDugmesi(pencere));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/gonder')?.govde).toMatchObject({ satirlar: [{ satirId: 1, hedef: { konumId: 34 } }] }));
  });

  it('4593: Kişiye seçili kalır (kişi kodu beklenir); başka hedef ya da yeni okutma seçimi bırakır', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    const nereye = within(pencere).getByRole('group', { name: 'Nereye' });
    const kisi = within(nereye).getByRole('button', { name: 'Kişiye' });
    fireEvent.click(kisi);
    expect(kisi.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(nereye).getByRole('button', { name: 'İstasyona' }));
    expect(kisi.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(kisi);
    await okut(pencere, 'T1');
    await within(pencere).findByText('Kod tanınmadı: T1');
    expect(within(within(pencere).getByRole('group', { name: 'Nereye' })).getByRole('button', { name: 'Kişiye' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('4593: alt çubukla gezince okutmanın bağlamı taşınmaz (İste boş açılır); Sepetim yalnız Okut görünümünde durur', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    expect(within(pencere).getByRole('region', { name: 'Sepetim' })).toBeTruthy();
    const nav = within(pencere).getByRole('navigation', { name: 'Okut görünümleri' });
    fireEvent.click(within(nav).getByRole('button', { name: /Malzeme iste/ }));
    expect((await within(pencere).findByRole('searchbox', { name: 'Malzeme ara' }) as HTMLInputElement).value).toBe('');
    expect(within(pencere).queryByRole('region', { name: 'Sepetim' })).toBeNull();
    fireEvent.click(within(nav).getByRole('button', { name: 'Okut · sepette, 1' }));
    expect(await within(pencere).findByRole('region', { name: 'Sepetim' })).toBeTruthy();
  });

  it('3119: gözdeki statülü parça sepete girmez; "Teslim et" bugünkü gibi nereye adımına gider', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'LOC:A-02-02');
    const goz = await within(pencere).findByRole('generic', { name: 'Göz A-02-02 içeriği' });
    expect(within(goz).queryByRole('button', { name: 'Al' })).toBeNull();
    fireEvent.click(within(goz).getByRole('button', { name: 'Teslim et' }));
    const nereye = await within(pencere).findByRole('group', { name: 'Nereye' });
    expect(within(nereye).getAllByRole('button').map((b) => b.querySelector('strong')?.textContent)).toEqual(['Depoya', 'İstasyona', 'Kişiye']);
  });

  it('4845: gözde aynı lotun kaliteleri ayrı satırdır; şartlı kendi kalitesiyle teslim edilir, karar bekleyen ve redde düğme yok', async () => {
    const istekler = ciz(DEPOCU, { 'POST /stok/teslimler/gonder': () => json(200, { teslim: ornekTeslim() }) });
    const pencere = await pencereAc();
    await okut(pencere, 'LOC:A-03-01');
    const goz = await within(pencere).findByRole('generic', { name: 'Göz A-03-01 içeriği' });
    const satirlar = within(goz).getAllByRole('listitem');
    expect(satirlar.map((x) => [x.querySelector('.tc-rozet')?.textContent ?? null, within(x).queryByRole('button')?.textContent ?? null])).toEqual([
      [null, 'Al'], ['Şartlı', 'Teslim et'], ['Karar bekliyor', null], ['Red', null],
    ]);
    expect(satirlar.map((x) => x.textContent?.includes('Serbest'))).toEqual([true, false, false, false]);
    fireEvent.click(within(satirlar[1]!).getByRole('button', { name: 'Teslim et' }));
    await within(pencere).findByRole('group', { name: 'Nereye' });
    await okut(pencere, 'LOC:A-01-01');
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Teslim et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')).toMatchObject({
      yol: '/stok/teslimler/gonder', govde: { malzemeId: 901, partiId: 4, kaliteDurumu: 'sartli', miktar: '4', kaynak: { konumId: 34 }, hedef: { konumId: 30 } },
    }));
    expect(istekler.some((i) => i.yol === '/stok/tasima')).toBe(false);
  });
  it('4845: lot okutulunca serbest ve şartlı satır ayrı seçilir; red görünür ama seçilemez', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'LOT:5');
    const liste = await within(pencere).findByRole('list', { name: 'Nereden alınacak' });
    const satirlar = within(liste).getAllByRole('listitem');
    expect(satirlar.map((x) => [x.querySelector('.tc-rozet')?.textContent ?? null, within(x).queryByRole('button')?.textContent ?? null])).toEqual([[null, 'Sepete at'], ['Şartlı', 'Bunu al'], ['Red', null]]);
    expect(satirlar.map((x) => x.textContent?.includes('Serbest'))).toEqual([true, false, false]);
    fireEvent.click(within(satirlar[1]!).getByRole('button', { name: 'Bunu al' }));
    expect(await within(pencere).findByRole('group', { name: 'Nereye' })).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/sepet/satir-ekle')).toBe(false);
  });

  it('5768: sepetteki satırın "çıkar" düğmesi satırı siler', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/, '2');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Deneme sac sepetten çıkar' }));
    await waitFor(() => expect(istekler.some((i) => /^\/stok\/sepet\/satirlar\/\d+\/sil$/.test(i.yol))).toBe(true));
  });

  it('depocu: kabul alanını okutur, malzemeyi sepete atar, rafa bırakır (taşıma, sepet satırı düşer)', async () => {
    const istekler = ciz(DEPOCU, { 'POST /stok/tasima': () => json(200, { hareketIdler: [3] }) });
    const pencere = await pencereAc();
    await okut(pencere, 'KABUL');
    const goz = await within(pencere).findByRole('generic', { name: 'Göz KABUL içeriği' });
    expect(istekler.some((i) => i.yol === '/stok/sepet/satir-ekle')).toBe(false);
    fireEvent.click(within(goz).getAllByRole('button', { name: 'Al' })[0]!);
    await within(pencere).findByRole('region', { name: 'Sepetim' });
    await okut(pencere, 'LOC:A-01-01');
    fireEvent.click(await birakDugmesi(pencere));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/tasima')).toMatchObject({
      govde: { malzemeId: 901, kaynakKonumId: 5, partiId: 4, hedefKonumId: 30, miktar: '6' },
    }));
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/sepet/satirlar/1/sil')).toBe(true));
    expect(await sonucKarti(pencere)).toMatch(/^Yapıldı.*Bırakıldı: A-01-01 · /);
  });
});

// 4345 (D1): okuttuktan sonra kamera ince şerit, Büyüt ile tam boy; odak fareli cihazda kod alanında, dokunmatikte hiçbir düğmede değil.
describe('Okut paneli yerleşimi (4345)', () => {
  const kutusu = (p: HTMLElement) => p.querySelector<HTMLElement>('.tc-stok-okuyucu-kutusu')!;
  const isaretci = (ince: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: ince && q === '(pointer: fine)' }));
  let atama = 0;
  function sahteKamera(izin = true) {
    const durdur = vi.fn();
    const akis = { getTracks: () => [{ stop: durdur }] } as unknown as MediaStream;
    const getUserMedia = vi.fn(() => (izin ? Promise.resolve(akis) : Promise.reject(new Error('izin yok'))));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    atama = 0;
    const alanlar = new WeakMap<HTMLMediaElement, MediaStream | null>();
    Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
      configurable: true,
      get(this: HTMLMediaElement) { return alanlar.get(this) ?? null; },
      set(this: HTMLMediaElement, a: MediaStream | null) { atama += 1; alanlar.set(this, a); },
    });
    return { getUserMedia, durdur };
  }
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    Reflect.deleteProperty(HTMLMediaElement.prototype, 'srcObject');
  });

  it('okuttuktan sonra kamera şerittir; Büyüt tam boy yapar, sonraki okutma şeride döndürür', async () => {
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    expect(kutusu(pencere).hasAttribute('data-okuttu')).toBe(false);
    expect(within(pencere).queryByRole('button', { name: 'Kamerayı büyüt' })).toBeNull();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    expect(kutusu(pencere).hasAttribute('data-okuttu')).toBe(true);
    expect(kutusu(pencere).hasAttribute('data-buyuk')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayı büyüt' }));
    expect(kutusu(pencere).hasAttribute('data-buyuk')).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayı küçült' }));
    expect(kutusu(pencere).hasAttribute('data-buyuk')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayı büyüt' }));
    await okut(pencere, 'MLZ:902');
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle').length).toBe(2));
    expect(kutusu(pencere).hasAttribute('data-buyuk')).toBe(false);
    expect(within(pencere).getByRole('button', { name: 'Kamerayı büyüt' })).toBeTruthy();
  });

  it('şeritteyken kamera açık kalır: ikinci okutma işlenir, akış durmaz ve videoya yeniden atanmaz', async () => {
    const k = sahteKamera();
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    // 5768: kamera kendiliğinden açılmaz, kişi açar.
    expect(k.getUserMedia).not.toHaveBeenCalled();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayı aç' }));
    await waitFor(() => expect(atama).toBe(1));
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    await waitFor(() => expect(within(pencere).getByRole('button', { name: 'Kamerayı kapat' })).toBeTruthy());
    const sonra = atama;
    expect(sonra).toBe(1);
    expect(pencere.querySelector('.tc-kod-okuyucu-kamera')?.hasAttribute('data-acik')).toBe(true);
    await okut(pencere, 'MLZ:902');
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle').length).toBe(2));
    expect(atama).toBe(sonra);
    expect(k.durdur).not.toHaveBeenCalled();
    expect(k.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('kamera izni yoksa bugünkü ileti görünür, kamera görüntüsü çıkmaz, elle okutma çalışır', async () => {
    sahteKamera(false);
    ciz(OPERATOR);
    const pencere = await pencereAc();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kamerayı aç' }));
    expect(await within(pencere).findByText(/Kamera açılamadı/)).toBeTruthy();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    expect(pencere.querySelector('.tc-kod-okuyucu-kamera')?.hasAttribute('data-acik')).toBe(false);
    expect(pencere.querySelector('.tc-kod-okuyucu-kamera')?.hasAttribute('hidden')).toBe(true);
  });

  it('fareli cihazda okuttuktan sonra odak kod alanındadır', async () => {
    isaretci(true);
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    await waitFor(() => expect(document.activeElement).toBe(within(pencere).getByRole('textbox', { name: /Kod/ })));
  });

  it('dokunmatikte okuttuktan sonra odak hiçbir düğmede durmaz; el okuyucunun tuşları yine okutmadır', async () => {
    isaretci(false);
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    await waitFor(() => expect(document.activeElement?.tagName).not.toBe('BUTTON'));
    expect(document.activeElement).not.toBe(within(pencere).getByRole('textbox', { name: /Kod/ }));
    for (const tus of [...'LOC:A-02-01', 'Enter']) fireEvent.keyDown(window, { key: tus });
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/kod-coz?kod=LOC%3AA-02-01')).toBe(true));
  });

  it('göz seçimi açıkken kişi kodu yeni okutmadır: sepet boşken Elimdekiler o kişiye hedefli açılır (K1 varsayım 1)', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'LOT:4');
    expect(await within(pencere).findByRole('region', { name: 'Hangi raftan aldınız?' })).toBeTruthy();
    await okut(pencere, 'KSI-7');
    const form = await screen.findByRole('dialog', { name: 'Başka yere teslim et' });
    expect(await within(form).findByText(/Alıcı: Deneme Alıcı\./)).toBeTruthy();
    expect(secimDegeri('Nereye', within(form))).toBe('i:2');
    expect(within(pencere).queryByRole('region', { name: 'Hangi raftan aldınız?' })).toBeNull();
  });
});

// 4345 (D2): her okutmada 1,5 sn büyük renkli ışık; yeşil doğru, turuncu uyarı, kırmızı yanlış.
describe('Okutma ışığı (4345)', () => {
  const isik = (p: HTMLElement) => p.querySelector<HTMLElement>('.tc-stok-okut-isik');
  afterEach(() => { vi.useRealTimers(); });

  it('sepete eklenen lot yeşil ışık ve malzeme adı; okutma yokken ışık yok', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    expect(isik(pencere)).toBeNull();
    await okut(pencere, 'MLZ:901');
    await waitFor(() => expect(isik(pencere)?.dataset['ton']).toBe('tamam'));
    expect(isik(pencere)?.textContent).toBe('Sepete eklendi');
    expect(isik(pencere)?.getAttribute('role')).toBe('status');
  });

  it('sepetteki kalem yeniden okutulunca turuncu "zaten sepette"', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await sepeteEklendi(pencere, /Deneme sac/);
    const simdi = Date.now();
    const saat = vi.spyOn(Date, 'now').mockReturnValue(simdi + 3000);
    try {
      await okut(pencere, 'MLZ:901');
      await waitFor(() => expect(isik(pencere)?.dataset['ton']).toBe('uyari'));
      expect(isik(pencere)?.textContent).toMatch(/zaten sepette/);
    } finally { saat.mockRestore(); }
  });

  it('tanınmayan kod kırmızı "Kod tanınmadı"', async () => {
    ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'ZZZ-4345');
    await waitFor(() => expect(isik(pencere)?.dataset['ton']).toBe('hata'));
    expect(isik(pencere)?.textContent).toMatch(/Kod tanınmadı/);
  });

  it('ışık 1,5 sn sonra söner; sepetten çıkarmak yeni ışık yakmaz', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    const istekler = ciz(OPERATOR);
    const pencere = await pencereAc();
    await okut(pencere, 'MLZ:901');
    await waitFor(() => expect(isik(pencere)).not.toBeNull());
    act(() => { vi.advanceTimersByTime(1300); });
    expect(isik(pencere)).not.toBeNull();
    act(() => { vi.advanceTimersByTime(250); });
    expect(isik(pencere)).toBeNull();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Deneme sac sepetten çıkar' }));
    await waitFor(() => expect(istekler.some((i) => /^\/stok\/sepet\/satirlar\/\d+\/sil$/.test(i.yol))).toBe(true));
    await waitFor(() => expect(within(pencere).queryByRole('button', { name: 'Deneme sac sepetten çıkar' })).toBeNull());
    expect(isik(pencere)).toBeNull();
  });
});

// 4817: aynı lottan ikinci kart sepete kendi satırıyla girer; panel satırları kartla ayırır.
describe('Aynı lotun iki kartı (4817)', () => {
  const kartKodu = (id: number, miktar: string): OkutCozCevabi => {
    const c = KODLAR['LOC:A-02-01'] as Extract<OkutCozCevabi, { tur: 'yer' }>;
    return {
      tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'adet' }, parti: { id: 4, etiket: 'TP-4' },
      refakat: { id, etiket: `UE-${id}-P1` } as NonNullable<Extract<OkutCozCevabi, { tur: 'malzeme' }>['refakat']>,
      yerler: [{ ...c.yer, partiId: 4, partiEtiketi: 'TP-4', statuId: null, miktar: '100' }], kartKalani: { ihtiyac: miktar, kalan: miktar },
    };
  };
  // Sunucunun sepeti: satır karta göredir, miktar lotun kalanıyla sınırlanır, kalan yoksa 400.
  const kur = (lot: number) => {
    KODLAR['RP:11'] = kartKodu(11, '60');
    KODLAR['RP:12'] = kartKodu(12, '60');
    const sepet: SepetSatiri[] = [];
    const sil = (id: number) => () => { sepet.splice(sepet.findIndex((s) => s.id === id), 1); return json(200, { satirlar: sepet }); };
    return ciz(OPERATOR, {
      'GET /stok/sepet': () => json(200, { satirlar: sepet }),
      'POST /stok/sepet/satir-ekle': (g) => {
        const x = g as SepetEkleGovdesi;
        const kalan = lot - sepet.reduce((t, s) => t + Number(s.miktar), 0);
        if (kalan <= 0) return json(400, { kod: 'GECERSIZ_ISTEK', mesaj: 'Bu lotun gözdeki tamamı sepetinizde.' });
        const kart = x.refakatPartisiId!;
        sepet.push({ id: kart, malzemeId: 901, malzemeAd: 'Deneme sac', malzemeKod: 'HM-1', kaynakKonumId: 32, kaynakKonumKod: 'A-02-01', partiId: 4, partiEtiketi: 'TP-4',
          miktar: String(Math.min(Number(x.miktar), kalan)), mevcut: String(lot), eklenme: '2026-10-30T10:00:00+03:00', refakat: { id: kart, etiket: `UE-${kart}-P1` } } as SepetSatiri);
        return json(200, { satirlar: sepet });
      },
      'POST /stok/sepet/satirlar/11/sil': sil(11),
      'POST /stok/sepet/satirlar/12/sil': sil(12),
    });
  };
  afterEach(() => { delete KODLAR['RP:11']; delete KODLAR['RP:12']; });
  const eklemeler = (istekler: ReturnType<typeof ciz>) => istekler.filter((i) => i.yol === '/stok/sepet/satir-ekle').map((i) => (i.govde as SepetEkleGovdesi).refakatPartisiId);

  it('ikinci kart da sepete girer, sepete alınan miktar lotun kalanıdır; çıkar yalnız o kartın satırını siler', async () => {
    const istekler = kur(100);
    const pencere = await pencereAc();
    await okut(pencere, 'RP:11');
    await sepeteEklendi(pencere, /Deneme sac/, '60');
    await sepette(pencere, 1);
    await okut(pencere, 'RP:12');
    await sepette(pencere, 2);
    await sepeteEklendi(pencere, /Deneme sac.*UE-12-P1/, '40');
    expect(eklemeler(istekler)).toEqual([11, 12]);
    expect(within(pencere).queryByText(/zaten sepette/i)).toBeNull();
    fireEvent.click(within(sepetSatirlari(pencere)[1]!).getByRole('button', { name: 'Deneme sac sepetten çıkar' }));
    await sepette(pencere, 1);
    expect(istekler.filter((i) => i.yol.endsWith('/sil')).map((i) => i.yol)).toEqual(['/stok/sepet/satirlar/12/sil']);
  });

  it('lotun tamamı sepetteyken ikinci kart eklenmez: neden söylenir, satır eklenmez', async () => {
    const istekler = kur(60);
    const pencere = await pencereAc();
    await okut(pencere, 'RP:11');
    await sepette(pencere, 1);
    await okut(pencere, 'RP:12');
    expect(await screen.findByText('Bu lotun gözdeki tamamı sepetinizde.')).toBeTruthy();
    expect(eklemeler(istekler)).toEqual([11, 12]);
    expect(sepetSatirlari(pencere)).toHaveLength(1);
  });
});

// 5768: gideceği yer sepete girerken belli olan malzeme okutmadan bırakılır; başka yere giden yanlış yere karışmaz.
describe('Sepetten bırakma (5768)', () => {
  const satir = (id: number, ek: Partial<SepetSatiri> = {}): SepetSatiri => ({ id, malzemeId: 900 + id, malzemeAd: `ORN malzeme ${String(id)}`, malzemeKod: `ORN-${String(id)}`, kaynakKonumId: 32, kaynakKonumKod: 'A-02-01',
    partiId: null, partiEtiketi: null, miktar: '3.000', mevcut: '3.000', birim: 'adet', eklenme: '2026-10-30T10:00:00+03:00', ...ek });
  const FREZE = { konumId: 25, kod: 'F2', ad: 'ORN Freze', istasyonId: 5 };
  const gonderilen = (istekler: ReturnType<typeof ciz>) => istekler.filter((i) => i.yol === '/stok/sepet/gonder').map((i) => (i.govde as { satirlar: unknown[] }).satirlar);
  const kur = (satirlar: SepetSatiri[], cevap: () => Response) => ciz(OPERATOR, { 'GET /stok/sepet': () => json(200, { satirlar }), 'POST /stok/sepet/gonder': cevap });

  it('gideceği yer belli olan kalem tek dokunuşla ve yalnız o kalem olarak gider; miktar birimiyle yazar', async () => {
    const istekler = kur([satir(1, { hedef: FREZE }), satir(2)], () => json(200, { teslimler: [{ satirId: 1, teslimNo: 'TS-000001' }], kalanlar: [] }));
    const pencere = await pencereAc();
    await sepette(pencere, 2);
    expect(within(sepetSatirlari(pencere)[0]!).getByText('3 adet')).toBeTruthy();
    expect(sepetSatirlari(pencere).map((x) => x.textContent?.includes('ORN Freze'))).toEqual([true, false]);
    fireEvent.click(await within(pencere).findByRole('button', { name: 'ORN Freze: bırak (1)' }));
    expect(await sonucKarti(pencere)).toMatch(/^Yolda.*Teslim edildi: ORN Freze · /);
    expect(gonderilen(istekler)).toEqual([[{ satirId: 1, hedef: { istasyonId: 5 } }]]);
  });

  it('tek dokunuşla bırakma reddedilirse form nedeniyle açık kalır; kendiliğinden yeniden gönderilmez', async () => {
    const istekler = kur([satir(1, { hedef: FREZE })], () => json(200, { teslimler: [], kalanlar: [{ satirId: 1, neden: 'Kaynakta yetmez.' }] }));
    const pencere = await pencereAc();
    fireEvent.click(await within(pencere).findByRole('button', { name: 'ORN Freze: bırak' }));
    expect(await within(pencere).findByText('ORN malzeme 1: Kaynakta yetmez.')).toBeTruthy();
    // Neden listenin üstündedir: uzun sepette bırak satırının arkasında kalıyordu.
    const form = within(pencere).getByRole('form', { name: /^Buraya bırak: ORN Freze/ });
    expect(form.firstElementChild).toBe(within(form).getByRole('alert'));
    expect(gonderilen(istekler)).toHaveLength(1);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Başka yer seç' }));
    await sepette(pencere, 1);
    expect(gonderilen(istekler)).toHaveLength(1);
  });

  it('okutulan yere gitmeyen kalem işaretsiz gelir, işaretlenmedikçe gönderilmez', async () => {
    const istekler = kur([satir(1, { hedef: FREZE }), satir(2)], () => json(200, { teslimler: [{ satirId: 2, teslimNo: 'TS-000002' }], kalanlar: [] }));
    const pencere = await pencereAc();
    await sepette(pencere, 2);
    await okut(pencere, 'T2');
    const form = await birakmaFormu(pencere);
    expect(within(form).getAllByRole('checkbox').map((x) => (x as HTMLInputElement).checked)).toEqual([false, true]);
    expect(within(form).getByText('İşaretsiz olanın gideceği yer başka; buraya bırakacaksanız işaretleyin.')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Torna 2: bırak (1)' }));
    await waitFor(() => expect(gonderilen(istekler)).toEqual([[{ satirId: 2, hedef: { istasyonId: 2 } }]]));
  });

  it.each([1, 2])('başka yere gidecek kalem bırakılacaksa gideceği yer satırında yazar (sepette %i kalem)', async (kac) => {
    kur([satir(1, { hedef: FREZE }), satir(2)].slice(0, kac), () => json(200, { teslimler: [], kalanlar: [] }));
    const pencere = await pencereAc();
    await sepette(pencere, kac);
    await okut(pencere, 'T2');
    const form = await birakmaFormu(pencere), uyari = () => within(form).queryAllByText('Bu malzemenin gideceği yer ORN Freze.').length;
    if (kac === 2) { expect(uyari()).toBe(0); fireEvent.click(within(form).getByRole('checkbox', { name: 'ORN malzeme 1 bırakılsın' })); }
    expect(uyari()).toBe(1);
  });

  it.each([true, false])('silme sürerken okutulan Kaydet bekler; satır çıkınca yalnız kalanı gönderir, çıkmazsa hiçbir şey göndermez (çıktı: %s)', async (ciktiMi) => {
    let silme: (() => void) | null = null, kalan = [satir(1), satir(2)];
    const istekler = ciz(OPERATOR, {
      'GET /stok/sepet': () => json(200, { satirlar: kalan }),
      'POST /stok/sepet/satirlar/1/sil': () => new Promise<Response>((r) => { silme = () => { if (ciktiMi) kalan = [satir(2)]; r(ciktiMi ? json(200, { satirlar: kalan }) : json(409, { hata: 'ORN silinemedi' })); }; }) as unknown as Response,
      'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 2, teslimNo: 'TS-000002' }], kalanlar: [] }),
    });
    const pencere = await pencereAc();
    await sepette(pencere, 2);
    fireEvent.click(within(pencere).getByRole('button', { name: 'ORN malzeme 1 sepetten çıkar' }));
    await waitFor(() => expect(silme).not.toBeNull());
    await okut(pencere, 'T2');
    const form = await birakmaFormu(pencere);
    await okut(pencere, 'CMD:KAYDET');
    expect(gonderilen(istekler)).toEqual([]);
    await act(async () => { silme!(); await new Promise((r) => { setTimeout(r, 50); }); });
    if (ciktiMi) await waitFor(() => expect(gonderilen(istekler)).toEqual([[{ satirId: 2, hedef: { istasyonId: 2 } }]]));
    else { expect(gonderilen(istekler)).toEqual([]); expect(within(form).getByRole<HTMLButtonElement>('button', { name: /^Torna 2: bırak/ }).disabled).toBe(false); }
  });

  it('iki kalem art arda çıkarılırken ilki çıkmaz, sonraki çıkarsa bekleyen Kaydet hiçbir şey göndermez', async () => {
    let kalan = [satir(1), satir(2), satir(3)];
    const coz: Record<number, () => void> = {};
    const sil = (id: number, ciktiMi: boolean) => () => new Promise<Response>((r) => {
      coz[id] = () => { if (ciktiMi) kalan = kalan.filter((x) => x.id !== id); r(ciktiMi ? json(200, { satirlar: kalan }) : json(409, { hata: 'ORN silinemedi' })); };
    }) as unknown as Response;
    const istekler = ciz(OPERATOR, {
      'GET /stok/sepet': () => json(200, { satirlar: kalan }),
      'POST /stok/sepet/satirlar/1/sil': sil(1, false), 'POST /stok/sepet/satirlar/2/sil': sil(2, true),
      'POST /stok/sepet/gonder': () => json(200, { teslimler: [{ satirId: 3, teslimNo: 'TS-000003' }], kalanlar: [] }),
    });
    const pencere = await pencereAc();
    await sepette(pencere, 3);
    for (const id of [1, 2]) fireEvent.click(within(pencere).getByRole('button', { name: `ORN malzeme ${String(id)} sepetten çıkar` }));
    await waitFor(() => expect(Object.keys(coz)).toHaveLength(2));
    await okut(pencere, 'T2');
    await birakmaFormu(pencere);
    await okut(pencere, 'CMD:KAYDET');
    for (const id of [1, 2]) await act(async () => { coz[id]!(); await new Promise((r) => { setTimeout(r, 50); }); });
    expect(gonderilen(istekler)).toEqual([]);
  });

  it('çarpıyla çıkarılan kalem silinirken bırakılamaz; silinince liste yenilenmesini beklemeden sepetten ve düğmelerden düşer', async () => {
    let silindi = false, silme: (() => void) | null = null;
    const RAF = { konumId: 32, kod: 'A-02-01', ad: null, istasyonId: null };
    const bekleyen = (cevap: () => Response, al: (coz: () => void) => void) => new Promise<Response>((r) => { al(() => r(cevap())); }) as unknown as Response;
    const istekler = ciz(DEPOCU, {
      // Silmeden sonraki okuma hiç dönmez: satırın düşmesi silme cevabındandır.
      'GET /stok/sepet': () => (silindi ? bekleyen(() => json(200, { satirlar: [] }), () => undefined) : json(200, { satirlar: [satir(1, { hedef: RAF, kaynakKonumId: 30 }), satir(2)] })),
      'POST /stok/sepet/satirlar/1/sil': () => bekleyen(() => { silindi = true; return json(200, { satirlar: [satir(2)] }); }, (c) => { silme = c; }),
      'POST /stok/tasima': () => json(200, {}),
    });
    const pencere = await pencereAc();
    await sepette(pencere, 2);
    const birakRafa = () => within(pencere).queryByRole<HTMLButtonElement>('button', { name: 'A-02-01: bırak (1)' });
    expect(birakRafa()!.disabled).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'ORN malzeme 1 sepetten çıkar' }));
    await waitFor(() => expect(birakRafa()!.disabled).toBe(true));
    // Silme sürerken okutulan yerin formu da göndermez.
    await okut(pencere, 'T2');
    const form = await birakmaFormu(pencere);
    expect(within(form).getByRole<HTMLButtonElement>('button', { name: /^Torna 2: bırak/ }).disabled).toBe(true);
    fireEvent.submit(form);
    fireEvent.click(within(form).getByRole('button', { name: 'Başka yer seç' }));
    await waitFor(() => expect(silme).not.toBeNull());
    silme!();
    await sepette(pencere, 1);
    expect(birakRafa()).toBeNull();
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/sepet/satirlar/1/sil']);
  });

  it('iki rafta duran malzemede raf sorulur; seçilen raftan sepete girer, vazgeçince sepete bir şey girmez', async () => {
    const istekler = ciz(DEPOCU);
    const pencere = await pencereAc();
    await okut(pencere, 'LOT:4');
    let soru = await within(pencere).findByRole('region', { name: 'Hangi raftan aldınız?' });
    fireEvent.click(within(soru).getByRole('button', { name: 'Deneme sac, çıkar' }));
    await waitFor(() => expect(within(pencere).queryByRole('region', { name: 'Hangi raftan aldınız?' })).toBeNull());
    expect(istekler.some((i) => i.yol === '/stok/sepet/satir-ekle')).toBe(false);
    await okut(pencere, 'LOC:A-01-01');
    await okut(pencere, 'LOT:4');
    soru = await within(pencere).findByRole('region', { name: 'Hangi raftan aldınız?' });
    fireEvent.click(within(soru).getByRole('button', { name: /A-01-02/ }));
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/sepet/satir-ekle')?.govde).toMatchObject({ malzemeId: 901, kaynakKonumId: 31, partiId: 4, miktar: '1.000' }));
    await sepette(pencere, 1);
  });
});
