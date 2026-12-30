import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalzemeIstegi, SepetSatiri, TeslimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici, Dugme } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { useKontrol } from './kontrol.tsx';
import type { OkutHedefi } from './okut-akisi.ts';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { DepoSepeti } from './Sepet.tsx';
import { Birakma } from './TasimaSepeti.tsx';
import { TeslimPenceresi } from './TeslimPenceresi.tsx';
import { DEPOCU, json, sunucuKur, type Istek } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const GONDER = '/stok/teslimler/gonder', SEPET = '/stok/sepet/gonder';
const pay = (miktar: string, uretimEmriId = 71) => ({ uretimEmriId, emirNo: `UE-ORN-${String(uretimEmriId)}`, miktar, birim: 'adet' });
const metni = (miktar: string, sonu = 'Gönderirseniz') => `Bu malzemenin ${miktar}'ü UE-ORN-71 için getirildi. ${sonu} o iş eksik kalır.`;
const sorar = (miktar: string, eylem: 'gonder' | 'al' = 'gonder') =>
  json(409, { kod: 'ONAY_GEREKLI', mesaj: metni(miktar, eylem === 'al' ? 'Alırsanız' : 'Gönderirseniz'), ayrinti: { eylem, baskaIs: [pay(miktar)] } });
const gidenler = (l: Istek[], yol: string) => l.filter((i) => i.yontem === 'POST' && i.yol === yol).map((i) => i.govde);
const soru = () => screen.findByRole('dialog', { name: 'Başka işin malzemesi' });
const bas = (kap: HTMLElement, ad: string) => fireEvent.click(within(kap).getByRole('button', { name: ad }));
function ciz(ekran: ReactElement) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { kullanici: DEPOCU });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{ekran}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
function Gonder() {
  const g = useStokKomutu((x: { miktar: string }) => korumaliPost(GONDER, x), 'Teslim gönderildi.');
  return <><Dugme onClick={() => g.komut.mutate({ miktar: '4' })}>Gönder</Dugme>{g.onayPenceresi}</>;
}

describe('başka iş için getirilen hammadde (5279)', () => {
  it('sunucunun iletisiyle sorar; onaylanınca aynı gövde görülen iş ve miktarla gider; o arada arttıysa yeni sayıyla yeniden sorar', async () => {
    const cevaplar = [sorar('4'), sorar('6'), json(200, {})];
    const istekler = sunucuKur(DEPOCU, { [`POST ${GONDER}`]: () => cevaplar.shift()! });
    ciz(<Gonder />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    expect(within(await soru()).getByText(metni('4'))).toBeTruthy();
    bas(await soru(), 'Yine de gönder');
    await waitFor(async () => expect(within(await soru()).getByText(metni('6'))).toBeTruthy());
    bas(await soru(), 'Yine de gönder');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Teslim gönderildi.')).toBeTruthy();
    expect(gidenler(istekler, GONDER)).toEqual([
      { miktar: '4' }, { miktar: '4', baskaIsOnayi: [{ uretimEmriId: 71, miktar: '4' }] }, { miktar: '4', baskaIsOnayi: [{ uretimEmriId: 71, miktar: '6' }] },
    ]);
  });

  it('stoktan düşerken düğme "Yine de ver"; iki malzemede onay malzemesiyle gider (5594)', async () => {
    const baskaIs = [{ ...pay('20'), malzemeId: 901, malzemeAd: 'ORN çelik' }, { ...pay('10'), malzemeId: 902, malzemeAd: 'ORN pirinç' }];
    const mesaj = "ORN çelik: 20'si UE-ORN-71 için depoda duruyor. ORN pirinç: 10'u UE-ORN-71 için depoda duruyor. Verirseniz o iş eksik kalır.";
    const cevaplar = [json(409, { kod: 'ONAY_GEREKLI', mesaj, ayrinti: { eylem: 'ver', baskaIs } }), json(200, {})];
    const istekler = sunucuKur(DEPOCU, { [`POST ${GONDER}`]: () => cevaplar.shift()! });
    ciz(<Gonder />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    expect(within(await soru()).getByText(mesaj)).toBeTruthy();
    bas(await soru(), 'Yine de ver');
    await waitFor(() => expect(gidenler(istekler, GONDER)[1]).toEqual({ miktar: '4', baskaIsOnayi: [{ uretimEmriId: 71, miktar: '20', malzemeId: 901 }, { uretimEmriId: 71, miktar: '10', malzemeId: 902 }] }));
  });

  it('okutarak almada düğme "Yine de al"; vazgeçince yeniden gönderilmez', async () => {
    const istekler = sunucuKur(DEPOCU, { [`POST ${GONDER}`]: () => sorar('4', 'al') });
    ciz(<Gonder />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    expect(within(await soru()).getByRole('button', { name: 'Yine de al' })).toBeTruthy();
    bas(await soru(), 'Vazgeç');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gidenler(istekler, GONDER)).toHaveLength(1);
  });

  it('refakat kartı onayından sonra sorulursa ikisi birlikte gider', async () => {
    const kart = { tur: 'lot', emirNo: 'UE-ORN-72', lotNo: 'ORN-L-1', malzeme: 'ORN çubuk', miktar: '4', kart: null };
    const cevaplar = [json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Kart', ayrinti: { kartOnayi: kart } }), sorar('4'), json(200, {})];
    const istekler = sunucuKur(DEPOCU, { [`POST ${GONDER}`]: () => cevaplar.shift()! });
    ciz(<Gonder />);
    fireEvent.click(screen.getByRole('button', { name: 'Gönder' }));
    bas(await screen.findByRole('dialog', { name: 'Refakat kartıyla gönder' }), 'Refakat kartı aç ve gönder');
    bas(await soru(), 'Yine de gönder');
    await waitFor(() => expect(gidenler(istekler, GONDER)[2]).toEqual({ miktar: '4', kartOnayi: true, baskaIsOnayi: [{ uretimEmriId: 71, miktar: '4' }] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('birden çok satır birlikte gönderilirken satır hangi iş için getirildiğini yazar', async () => {
    sunucuKur(DEPOCU, { [`POST ${GONDER}`]: (g) => ((g as { miktar: string }).miktar === '4' ? sorar('4') : json(200, {})) });
    const is = (anahtar: string, miktar: string) => ({ anahtar, ad: `ORN ${anahtar}`, is: null, miktar, nereden: 'ORN 1', nereye: 'ORN 2', yaz: () => korumaliPost(GONDER, { miktar }) });
    const isler = [is('a', '4'), is('b', '2')];
    const Kutu = () => { const k = useKontrol({ baslik: 'Gönderiyor musun?', dugme: 'Gönder', isler }); return <><Dugme onClick={() => k.sor()}>Sor</Dugme>{k.pencere}</>; };
    ciz(<Kutu />);
    fireEvent.click(screen.getByRole('button', { name: 'Sor' }));
    bas(await screen.findByRole('dialog', { name: 'Gönderiyor musun?' }), 'Gönder (2)');
    expect((await screen.findByRole('alert')).textContent).toBe(`${metni('4')} Onay istiyor; kendi kartından yapın.`);
  });

  it('isteğe lotlarla gönderme: aynı parçalar onayla yeniden gider', async () => {
    const ISTEK: MalzemeIstegi = {
      id: 31, no: 'MI-ORN-0031', kaynakKimligi: 'k', malzemeId: 12, malzemeAd: 'ORN çubuk', miktar: '4.000', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN torna',
      uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-11-13T08:00:00Z', guncelleme: '2026-11-13T08:00:00Z', kisiAd: 'ORN kişi', kapatanKisiAd: null, surum: 1,
      toplamaId: null, toplamaNo: null, yoldaTeslim: null,
    };
    const LOTLAR: TeslimLotlariCevabi = { veriYetersiz: false, yeterli: true, mevcut: '4.000', lotlar: [
      { bakiyeId: 1, konumId: 101, konumKod: 'ORN-A01', partiId: 501, partiEtiketi: 'ORN-L-0001', miktar: '4.000', ilkGiris: '2026-09-11T08:00:00Z', sonKullanma: null, onerilen: '4.000' },
    ] };
    const cevaplar = [sorar('4'), json(200, { teslim: { id: 1, no: 'TS-ORN-1' } })];
    const LOTLARLA = '/stok/malzeme-istekleri/31/lotlarla-gonder';
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/malzemeler/12/teslim-lotlari': () => json(200, LOTLAR),
      'GET /stok/malzemeler/12/ozet': () => json(200, { ozet: { id: 12, tur: 'hammadde', kod: 'ORN-HM-0012', ad: 'ORN çubuk', onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet' } }),
      [`POST ${LOTLARLA}`]: () => cevaplar.shift()!,
    });
    ciz(<TeslimPenceresi istek={ISTEK} kapat={() => undefined} elle={() => undefined} />);
    await within(await screen.findByRole('list', { name: 'Teslim önerisi' })).findAllByRole('listitem');
    // Satırları gören çizimin efektleri bitmeden basılan düğme boş plana bakar (TeslimPenceresi.test.tsx efektleriBekle).
    await new Promise<void>((coz) => { setImmediate(coz); });
    fireEvent.click(screen.getByRole('button', { name: /Teslim et/ }));
    expect(within(await soru()).getByText(metni('4'))).toBeTruthy();
    bas(await soru(), 'Yine de gönder');
    await waitFor(() => expect(gidenler(istekler, LOTLARLA)).toHaveLength(2));
    const [ilk, ikinci] = gidenler(istekler, LOTLARLA);
    expect(ikinci).toEqual({ ...(ilk as object), baskaIsOnayi: [{ uretimEmriId: 71, miktar: '4' }] });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Başka işin malzemesi' })).toBeNull());
  });
});

const satir = (id: number, miktar = '4.000'): SepetSatiri => ({
  id, malzemeId: 900 + id, malzemeAd: `ORN malzeme ${String(id)}`, malzemeKod: `ORN-HM-${String(id)}`, kaynakKonumId: 5, kaynakKonumKod: 'IST-1',
  partiId: null, partiEtiketi: null, miktar, mevcut: miktar, eklenme: '2026-10-30T10:00:00+03:00', hedef: { konumId: 21, kod: 'IST-2', ad: 'ORN torna', istasyonId: 2 },
});
const TORNA: OkutHedefi = { konumId: 21, kod: 'IST-2', ad: 'ORN torna', tur: 'istasyon', istasyonId: 2 };
// Onaysız 2. satır sorulur, ötekiler gider.
const sepetUcu = (g: unknown) => {
  const l = (g as { satirlar: { satirId: number; baskaIsOnayi?: unknown }[] }).satirlar;
  const giden = l.filter((x) => x.satirId !== 2 || x.baskaIsOnayi !== undefined);
  return json(200, {
    teslimler: giden.map((x) => ({ satirId: x.satirId, teslimNo: `TS-ORN-${String(x.satirId)}` })),
    kalanlar: l.filter((x) => !giden.includes(x)).map((x) => ({ satirId: x.satirId, neden: metni('4'), baskaIs: [pay('4')] })),
  });
};

describe('sepette başka iş için getirilen satır (5279)', () => {
  const birakma = (satirlar: SepetSatiri[]) => {
    const istekler = sunucuKur(DEPOCU, { [`POST ${SEPET}`]: sepetUcu });
    const bitti = vi.fn();
    ciz(<Birakma hedef={TORNA} satirlar={satirlar} bitti={bitti} vazgec={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /buraya bırak|kalemi bırak/ }));
    return { istekler, bitti };
  };

  it('üç satırdan ortadaki sorulur: ötekiler gitmiştir, onaylanınca yalnız o satır yeniden gider; sonuç üçünü birden söyler', async () => {
    const { istekler, bitti } = birakma([satir(1), satir(2), satir(3)]);
    const p = await soru();
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual([`ORN malzeme 2${metni('4')}`]);
    expect(bitti).not.toHaveBeenCalled();
    bas(p, 'Yine de gönder');
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
    const [ilk, ikinci] = gidenler(istekler, SEPET) as { satirlar: unknown[]; kaynakKimligi: string }[];
    expect(ikinci!.satirlar).toEqual([{ satirId: 2, hedef: { istasyonId: 2 }, baskaIsOnayi: [{ uretimEmriId: 71, miktar: '4' }] }]);
    expect(ikinci!.kaynakKimligi).not.toBe(ilk!.kaynakKimligi);
    expect(bitti.mock.calls[0]![0]).toMatchObject({
      ton: 'yolda', satirlar: ['ORN malzeme 1 · TS-ORN-1', 'ORN malzeme 3 · TS-ORN-3', 'ORN malzeme 2 · TS-ORN-2'], teslimNolari: ['TS-ORN-1', 'TS-ORN-3', 'TS-ORN-2'],
    });
  });

  it('vazgeçilirse gidenler söylenir, sorulan satır nedeniyle kalır', async () => {
    const { istekler, bitti } = birakma([satir(1), satir(2)]);
    bas(await soru(), 'Vazgeç');
    await waitFor(() => expect(bitti).toHaveBeenCalledTimes(1));
    expect(bitti.mock.calls[0]![0]).toMatchObject({ satirlar: ['ORN malzeme 1 · TS-ORN-1', `Bırakılamadı: ORN malzeme 2: ${metni('4')}`] });
    expect(gidenler(istekler, SEPET)).toHaveLength(1);
  });

  it('tek satır sorulup vazgeçilirse form açık kalır, hata söylenmez', async () => {
    const { bitti } = birakma([satir(2)]);
    bas(await soru(), 'Vazgeç');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bitti).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '1 kalemi bırak' })).toBeTruthy();
  });

  it('depo sepeti: yalnız sorulan satır varken "Teslim edildi" denmez; onaylanınca denir', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/sepet': () => json(200, { satirlar: [satir(2)] }), [`POST ${SEPET}`]: sepetUcu });
    ciz(<DepoSepeti />);
    fireEvent.click(await screen.findByRole('button', { name: 'Teslim et' }));
    const p = await soru();
    expect(within(p).getByText('ORN malzeme 2')).toBeTruthy();
    expect(screen.queryByText('Teslim edildi; satırlar yolda.')).toBeNull();
    bas(p, 'Yine de gönder');
    expect(await screen.findByText('Teslim edildi; satırlar yolda.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gidenler(istekler, SEPET)[1]).toMatchObject({ satirlar: [{ satirId: 2, baskaIsOnayi: [{ uretimEmriId: 71, miktar: '4' }] }] });
  });
});
