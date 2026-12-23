import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri, IstasyonSepetleriCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { IstasyonSepetleri } from './disari.ts';
import { teslimEdilir } from './IstasyonSepetleri.tsx';
import { useKartGonder } from './kart-gonder.ts';
import { satirAnahtari } from './sepet-kalitesi.ts';
import { RotayaGoreGonder } from './sepet-satirlari.tsx';
import { kontrolKutusu, kontrolSatirlari, json, onayla, sunucuKur } from './test-ortak.tsx';
import { teslimsizEtiketlenir } from './uretim-etiketi.tsx';

// 4762: aynı lotun serbest ve şartlı kabul edilmiş parçası iki ayrı satırdır; her satır kendi kalitesiyle gider. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const SERBEST: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'ORN-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'LT-000004', statuId: 7, miktar: '9.000', yolda: '0.000', uretimEmriId: 30, rezervPayi: true,
  getiren: 'Deneme Kişi', gelis: '2026-10-14T07:00:00+03:00', koken: 'uretim', sonraki: { istasyonId: 3, kod: 'TS3', ad: 'Taşlama 3', opNo: 30 }, sonrakiYok: null,
};
const SARTLI: IstasyonSepetiSatiri = { ...SERBEST, miktar: '1.000', kaliteDurumu: 'sartli' };
const BEKLEYEN: IstasyonSepetiSatiri = { ...SERBEST, miktar: '2.000', kaliteDurumu: 'karar_bekliyor' };
const ONCEKI = { kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' }, sonraki: { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 } };
const uc = (konumId: number, istasyonId: number) => ({ konumId, kod: `IST-${String(istasyonId)}`, ad: `İstasyon ${String(istasyonId)}`, istasyonId });
const TESLIM: Teslim = {
  id: 41, no: 'TS-000041', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '1.000', partiId: 4, statuId: 7, kaliteDurumu: 'sartli', kaynak: uc(20, 1), hedef: uc(21, 2), uretimEmriId: 30, istekId: null,
  aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: null, surum: 1,
};
const CEVAP: IstasyonSepetleriCevabi = {
  istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, edilen: [], cikan: [SERBEST, SARTLI, BEKLEYEN],
  gelen: { bekleyen: [{ ...SERBEST, ...ONCEKI }, { ...SARTLI, ...ONCEKI }], yolda: [] },
};
const kur = () => sunucuKur(OPERATOR, {
  'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, CEVAP),
  'GET /stok/statuler': () => json(200, { statuler: [] }),
  'POST /stok/teslimler/gonder': () => json(200, { teslim: TESLIM }),
  'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: { ...TESLIM, durum: 'teslim' } }),
});
const ac = (icerik: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><BildirimSaglayici>{icerik}</BildirimSaglayici></QueryClientProvider>);
const govdeler = (istekler: ReturnType<typeof kur>, yol: string) => istekler.filter((i) => i.yol === yol).map((i) => i.govde as { miktar: string; kaliteDurumu?: string });

describe('sepette şartlı parça', () => {
  it('aynı lotun üç kalitesi üç ayrı anahtardır: birine yazılan adet ya da açılan pencere ötekine geçmez', () => {
    expect(new Set(CEVAP.cikan.map(satirAnahtari)).size).toBe(3);
  });

  it('serbest ve şartlı satır ayrı ayrı görünür; şartlı satır rozetini taşır, serbest satırda rozet yoktur', async () => {
    kur();
    ac(<IstasyonSepetleri istasyonId={2} uretimEmriId={30} />);
    for (const ad of ['Gelen', 'Çıkan']) {
      const satirlar = within(await screen.findByRole('list', { name: ad })).getAllByRole('listitem');
      expect(satirlar.slice(0, 2).map((s) => within(s).queryByText('Şartlı') !== null)).toEqual([false, true]);
    }
  });

  it('teslim al ve teslim et basılan satırın kalitesini yazar; serbest satırın gövdesinde kalite yoktur', async () => {
    const istekler = kur();
    ac(<IstasyonSepetleri istasyonId={2} uretimEmriId={30} />);
    const gelen = await screen.findByRole('list', { name: 'Gelen' });
    fireEvent.click(within(gelen).getByRole('button', { name: 'Teslim al, 1' }));
    expect(kontrolSatirlari(await kontrolKutusu())[0]!.slice(0, 1)).toEqual(['Deneme mil · Şartlı']);
    await onayla();
    await waitFor(() => expect(govdeler(istekler, '/stok/teslim-kutusu/sepet/cek')).toHaveLength(1));
    fireEvent.click(within(gelen).getByRole('button', { name: 'Teslim al, 9' }));
    await onayla();
    await waitFor(() => expect(govdeler(istekler, '/stok/teslim-kutusu/sepet/cek').map((g) => [g.miktar, g.kaliteDurumu])).toEqual([['1.000', 'sartli'], ['9.000', undefined]]));
    const cikan = within(screen.getByRole('list', { name: 'Çıkan' })).getAllByRole('listitem');
    for (const i of [1, 0]) {
      fireEvent.click(within(cikan[i]!).getByRole('button', { name: 'Etiket bas ve teslim et' }));
      await onayla();
      await waitFor(() => expect(govdeler(istekler, '/stok/teslimler/gonder')).toHaveLength(2 - i));
    }
    expect(govdeler(istekler, '/stok/teslimler/gonder').map((g) => [g.miktar, g.kaliteDurumu])).toEqual([['1.000', 'sartli'], ['9.000', undefined]]);
  });

  it('kalite kararı bekleyen satır rozetiyle görünür ama teslim edilmez', async () => {
    kur();
    ac(<IstasyonSepetleri istasyonId={2} uretimEmriId={30} />);
    const satir = within(await screen.findByRole('list', { name: 'Çıkan' })).getAllByRole('listitem')[2]!;
    expect(within(satir).getByText('Karar bekliyor')).toBeTruthy();
    expect(within(satir).queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
    expect([SERBEST, SARTLI, BEKLEYEN, { ...SARTLI, kaliteDurumu: 'red' as const }].map(teslimEdilir)).toEqual([true, true, false, false]);
  });

  it('toplu gönderim her satırı kendi kalitesiyle yazar, karar bekleyeni atlar', async () => {
    const istekler = kur();
    ac(<RotayaGoreGonder istasyonId={2} satirlar={CEVAP.cikan} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    expect(kontrolSatirlari(await kontrolKutusu()).map((x) => x[0])).toEqual(['Deneme mil', 'Deneme mil · Şartlı']);
    await onayla();
    await waitFor(() => expect(govdeler(istekler, '/stok/teslimler/gonder').map((g) => [g.miktar, g.kaliteDurumu])).toEqual([['9.000', undefined], ['1.000', 'sartli']]));
  });

  it('kart okutunca gönderim satırın kalitesiyle yazılır', async () => {
    const istekler = kur();
    function Gonder() {
      const { gonder } = useKartGonder(30);
      return <button type="button" onClick={() => gonder(SARTLI, 2, { istasyonId: 3 })}>gönder</button>;
    }
    ac(<Gonder />);
    fireEvent.click(await screen.findByRole('button', { name: 'gönder' }));
    await waitFor(() => expect(govdeler(istekler, '/stok/teslimler/gonder').map((g) => g.kaliteDurumu)).toEqual(['sartli']));
  });

  it('üretim etiketi yalnız serbest satırda basılır', () => {
    const ayni = { sonraki: null, sonrakiYok: 'ayni-istasyon' as const };
    expect([{ ...SERBEST, ...ayni }, { ...SARTLI, ...ayni }].map(teslimsizEtiketlenir)).toEqual([true, false]);
  });
});
