import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IstasyonSepetiSatiri, IstasyonSepetleriCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { json, onayla, sec, secimDegeri, secimDugmesiBekle, secimMetinleri, sunucuKur } from './test-ortak.tsx';
import { CikanSepet, IstasyonSepetleri } from './disari.ts';
import { useIslem } from './ortak.tsx';
import { OkutPenceresiniKapat } from './panelden-git.ts';
import { basilanTeslimleriSifirla, useMalzemeKartiBasimi } from './teslim-etiketi.tsx';

// 4404 (kart a, 15:18Z): "Etiket bas ve teslim et" teslimi açar ve teslimin malzeme etiketini bu cihazın varsayılan yazıcısına bir kez
// basar; yazıcı ya da izin yoksa teslim yine açılır, etiket Basılacaklar'da bekler. Adet bölünebilir, teslim yeri değiştirilebilir.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); basilanTeslimleriSifirla(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const BASAN: Kullanici = { ...OPERATOR, islemler: [...OPERATOR.islemler, 'etiket-merkezi.bas'] };
const BAS = 'POST /etiket-merkezi/sablonlar/teslim-100x50/bas';
const uc = (konumId: number, kod: string, ad: string, istasyonId: number) => ({ konumId, kod, ad, istasyonId });
const TESLIM: Teslim = {
  id: 124, no: 'TS-000124', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '40.000', partiId: 4, statuId: 7,
  kaynak: uc(21, 'IST-2', 'Freze 2', 2), hedef: uc(22, 'IST-3', 'Taşlama 3', 3), uretimEmriId: 30, istekId: null, aciklama: null,
  durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Operatör', kapatanAd: null, aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: null, surum: 1,
};
const SATIR: IstasyonSepetiSatiri = {
  malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'EM-30', statuId: 7, miktar: '40.000', yolda: '0.000', uretimEmriId: 30,
  getiren: null, gelis: null, koken: 'uretim', sonraki: { istasyonId: 3, kod: 'TS3', ad: 'Taşlama 3', opNo: 30 }, sonrakiYok: null,
};
const SEPET: IstasyonSepetleriCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, gelen: { bekleyen: [], yolda: [] }, cikan: [SATIR], edilen: [] };
const KUTU: TeslimKutusuCevabi = {
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }],
  hedefIstasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'TS3', ad: 'Taşlama 3' }, { id: 5, kod: 'KAL', ad: 'Kalite alanı' }],
  depoKonumlari: [{ id: 70, kod: 'D-ZEMIN', ad: 'Depo zemini' }], araAlanlar: [], buradakiIstasyonId: 2, harita: null, zemin: null,
};
const yazicisiVar = () => cihazYazicisiKaydet('teslim', { yaziciId: 3, yaziciAd: 'Freze yazıcısı', sablonAnahtar: 'teslim-100x50', sablonAd: 'Malzeme etiketi · teslim 100x50' });

function ac(kullanici: Kullanici, cevap: () => Response = () => json(200, { teslim: TESLIM }), sar: (icerik: ReactElement) => ReactElement = (i) => i, basim: () => Response | Promise<Response> = () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null })) {
  const istekler = sunucuKur(kullanici, {
    'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, SEPET),
    'GET /stok/teslim-kutusu': () => json(200, KUTU),
    'GET /stok/statuler': () => json(200, { statuler: [] }),
    'POST /stok/teslimler/gonder': cevap,
    [BAS]: basim,
  });
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici>{sar(<CikanSepet istasyonId={2} uretimEmriId={30} />)}</BildirimSaglayici></QueryClientProvider>);
  return istekler;
}
const MERKEZLI: Kullanici = { ...OPERATOR, islemler: [...OPERATOR.islemler, 'sayfa.etiket-merkezi'] };
// Teslim yeri seçenekleri oturum okunduktan sonra gelir (stok.istek); basma izni de oturumdan okunur.
const dugme = async () => {
  await secimDugmesiBekle('Teslim yeri');
  await waitFor(() => expect(secimMetinleri('Teslim yeri')).toHaveLength(3));
  return screen.getByRole('button', { name: 'Etiket bas ve teslim et' });
};
const basimlar = (istekler: ReturnType<typeof ac>) => istekler.filter((i) => `${i.yontem} ${i.yol}` === BAS);

describe('4404 Etiket bas ve teslim et', () => {
  it('yazıcısız cihazda bildirimdeki "Etiketlere git" Etiket Merkezi\'ni açar ve içinde durduğu Okut penceresini kapatır', async () => {
    const kapat = vi.fn();
    ac(MERKEZLI, undefined, (icerik) => (
      <OkutPenceresiniKapat.Provider value={kapat}><MemoryRouter><Routes>
        <Route path="/" element={icerik} /><Route path="/etiket-merkezi" element={<p>Etiket Merkezi açıldı</p>} />
      </Routes></MemoryRouter></OkutPenceresiniKapat.Provider>
    ));
    fireEvent.click(await dugme());
    await onayla();
    const git = await screen.findByRole('button', { name: 'Etiketlere git' });
    expect(kapat).not.toHaveBeenCalled();
    fireEvent.click(git);
    expect(await screen.findByText('Etiket Merkezi açıldı')).toBeTruthy();
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it('hazırlık bitince basılacak malzeme kartının "Etiketlere git" düğmesi de Okut penceresini kapatır', async () => {
    const kapat = vi.fn();
    sunucuKur(MERKEZLI, {});
    const Bitir = () => {
      const bas = useMalzemeKartiBasimi();
      // İzin oturumdan okunur; okunana kadar bildirimde düğme çıkmaz.
      if (!useIslem('sayfa.etiket-merkezi')) return null;
      return <button type="button" onClick={() => bas([{ id: 80, etiket: 'UL-2600001', uretimLotu: true }] as Parameters<typeof bas>[0], 'Hazırlık bitti.')}>bitir</button>;
    };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici>
        <OkutPenceresiniKapat.Provider value={kapat}><MemoryRouter><Routes>
          <Route path="/" element={<Bitir />} /><Route path="/etiket-merkezi" element={<p>Etiket Merkezi açıldı</p>} />
        </Routes></MemoryRouter></OkutPenceresiniKapat.Provider>
      </BildirimSaglayici></QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'bitir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Etiketlere git' }));
    expect(await screen.findByText('Etiket Merkezi açıldı')).toBeTruthy();
    expect(kapat).toHaveBeenCalledTimes(1);
  });

  it('4891: hazırlık sonunda malzeme kartı basılmazsa ileti "basıldı" demez, nedeni yazar', async () => {
    yazicisiVar();
    sunucuKur(BASAN, { [BAS]: () => json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıya ulaşılamadı.' }) });
    const Bitir = () => {
      const bas = useMalzemeKartiBasimi();
      if (!useIslem('etiket-merkezi.bas')) return null;
      return <button type="button" onClick={() => bas([{ id: 80, etiket: 'UL-2600001', uretimLotu: true }] as Parameters<typeof bas>[0], 'Hazırlık bitti.')}>bitir</button>;
    };
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><Bitir /></BildirimSaglayici></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'bitir' }));
    expect(await screen.findByText("Hazırlık bitti. Malzeme kartı (UL-2600001) basılmadı: Yazıcıya ulaşılamadı. Basılacaklar'da bekliyor.")).toBeTruthy();
    expect(screen.queryByText(/basıldı/)).toBeNull();
  });

  it('onaylanan gönderim teslimi açar ve teslimin etiketini bu cihazın yazıcısına bir kez basar; bildirim kısa', async () => {
    yazicisiVar();
    const istekler = ac(BASAN);
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basıldı · TS-000124')).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(1));
    expect(basimlar(istekler)[0]!.govde).toMatchObject({ yaziciId: 3, adet: 1, kayit: { tur: 'teslim', idler: [124] } });
    expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ miktar: '40.000', hedef: { istasyonId: 3 }, kaynak: { istasyonId: 2 }, uretimEmriId: 30 });
  });

  // 4891: "basıldı" yazıcı cevap verince çıkar; ret ve kopukluk ayrı söylenir.
  it('yazıcı cevap verene kadar "basıldı" demez; hata verirse basılmadı der ve yeniden denemede basar', async () => {
    yazicisiVar();
    let cevapla: (r: Response) => void = () => undefined;
    const istekler = ac(BASAN, undefined, undefined, () => new Promise<Response>((coz) => { cevapla = coz; }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124; etiket yazıcıya gönderiliyor.')).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(1));
    expect(screen.queryByText(/Etiket basıldı/)).toBeNull();
    cevapla(json(200, { baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıya ulaşılamadı.' }));
    expect(await screen.findByText("Etiket basılmadı: Yazıcıya ulaşılamadı. Basılacaklar'da bekliyor. Teslim açıldı · TS-000124.")).toBeTruthy();
    expect(screen.queryByText(/gönderiliyor/)).toBeNull();
    fireEvent.click(await dugme());
    await onayla();
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(2));
  });

  it('depoya giden teslim basılmazsa Basılacaklar\'da denmez; bağlantı koparsa sonuç bilinmiyor denir ve yinelemede ikinci kâğıt gitmez', async () => {
    yazicisiVar();
    const depoya = { ...TESLIM, hedef: { konumId: 70, kod: 'D-ZEMIN', ad: 'Depo zemini', istasyonId: null } } as Teslim;
    ac(BASAN, () => json(200, { teslim: depoya }), undefined, () => json(200, { baskiId: 1, sonuc: 'hata', ileti: null }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basılmadı. Teslim açıldı · TS-000124.')).toBeTruthy();
    cleanup();
    basilanTeslimleriSifirla();
    const istekler = ac(BASAN, undefined, undefined, () => { throw new TypeError('kopuk'); });
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket çıktı mı bilinmiyor, yazıcıya bakın. Teslim açıldı · TS-000124.')).toBeTruthy();
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124')).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(1);
  });

  it('4570: tamamı teslimsiz üretim etiketiyle etiketli teslim basılmaz, ileti var olan etiketi söyler; kısmen etiketli basılır', async () => {
    yazicisiVar();
    const istekler = ac(BASAN, () => json(200, { teslim: { ...TESLIM, uretimEtiketleri: [{ no: 'ET-000001', miktar: '30.000' }, { no: 'ET-000002', miktar: '10.000' }] } }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124; etiketi basılı (ET-000001, ET-000002), yeni etiket gerekmez.')).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
    cleanup();
    basilanTeslimleriSifirla();
    const kismi = ac(BASAN, () => json(200, { teslim: { ...TESLIM, uretimEtiketleri: [{ no: 'ET-000001', miktar: '30.000' }] } }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basıldı · TS-000124')).toBeTruthy();
    await waitFor(() => expect(basimlar(kismi)).toHaveLength(1));
  });

  it('aynı teslim yeniden dönerse (yineleme) ikinci baskı gitmez', async () => {
    yazicisiVar();
    const istekler = ac(BASAN);
    fireEvent.click(await dugme());
    await onayla();
    await screen.findByText('Etiket basıldı · TS-000124');
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/teslimler/gonder')).toHaveLength(2));
    expect(basimlar(istekler)).toHaveLength(1);
  });

  it('parti parti bölünen teslimin her parçası ayrı etikettir, tek baskıda', async () => {
    yazicisiVar();
    const istekler = ac(BASAN, () => json(200, { teslim: TESLIM, ekTeslimler: [{ ...TESLIM, id: 125, no: 'TS-000125', partiId: 5 }] }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basıldı · TS-000124, TS-000125')).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(1));
    expect(basimlar(istekler)[0]!.govde).toMatchObject({ kayit: { tur: 'teslim', idler: [124, 125] } });
  });

  // 4706: üretim lotunun ilk çıkışında kâğıt lotun malzeme kartıdır; bir hareketten iki kâğıt çıkmaz.
  const LOTLU = (basili: boolean): Teslim => ({ ...TESLIM, malzemeKarti: { id: 80, lotNo: 'UL-2600001', basili } });
  it('4706: lotun kartıyla giden teslimde teslim etiketi değil malzeme kartı basılır, yinelemede bir kez', async () => {
    yazicisiVar();
    const istekler = ac(BASAN, () => json(200, { teslim: LOTLU(false), ekTeslimler: [{ ...TESLIM, id: 125, no: 'TS-000125' }] }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basıldı · TS-000124, TS-000125 · malzeme kartı UL-2600001')).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler)).toHaveLength(2));
    expect(basimlar(istekler).map((i) => (i.govde as { kayit: unknown }).kayit)).toEqual([{ tur: 'teslim', idler: [125] }, { tur: 'malzeme-karti', idler: [80] }]);
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124, TS-000125')).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(2);
  });

  it('4891: lotun kartı basılmazsa ileti "basıldı" demez, nedeni yazar; yinelemede kart yeniden gönderilir', async () => {
    yazicisiVar();
    let sira = 0;
    const istekler = ac(BASAN, () => json(200, { teslim: LOTLU(false) }), undefined, () => json(200, sira++ === 0 ? { baskiId: 1, sonuc: 'hata', ileti: 'Yazıcıya ulaşılamadı.' } : { baskiId: 2, sonuc: 'gonderildi', ileti: null }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText("Malzeme kartı (UL-2600001) basılmadı: Yazıcıya ulaşılamadı. Basılacaklar'da bekliyor. Teslim açıldı · TS-000124.")).toBeTruthy();
    expect(screen.queryByText(/Etiket basıldı/)).toBeNull();
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Etiket basıldı · TS-000124 · malzeme kartı UL-2600001')).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(2);
  });

  it('4706: kartı hazırlıkta basılmış lot giderken kâğıt çıkmaz, ileti kartı söyler', async () => {
    yazicisiVar();
    const istekler = ac(BASAN, () => json(200, { teslim: LOTLU(true) }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText('Teslim açıldı · TS-000124; malzeme kartı basılı (UL-2600001), yeni etiket gerekmez.')).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('4706: yazıcı yoksa lotun kartı Basılacaklar\'da bekler', async () => {
    const istekler = ac(BASAN, () => json(200, { teslim: LOTLU(false) }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText("Teslim açıldı · TS-000124; malzeme kartı (UL-2600001) Basılacaklar'da (bu cihazda yazıcı seçili değil).")).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('yazıcı seçili değilse teslim yine açılır, baskı gitmez, etiket Basılacaklar\'da bekler', async () => {
    const istekler = ac(BASAN);
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText("Teslim açıldı · TS-000124; etiket Basılacaklar'da (bu cihazda yazıcı seçili değil).")).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/teslimler/gonder')).toBe(true);
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('basma izni yoksa (yasak) teslim açılır, baskı gitmez ve nedeni söylenir', async () => {
    yazicisiVar();
    const istekler = ac(OPERATOR);
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText("Teslim açıldı · TS-000124; etiket Basılacaklar'da (basma izni yok).")).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('teslim reddedilirse baskı gitmez (bozuk yol)', async () => {
    yazicisiVar();
    const istekler = ac(BASAN, () => json(409, { kod: 'CAKISMA', mesaj: 'Kaynakta yeterli parça yok.' }));
    fireEvent.click(await dugme());
    await onayla();
    expect(await screen.findByText(/Kaynakta yeterli parça yok/)).toBeTruthy();
    expect(basimlar(istekler)).toHaveLength(0);
  });

  it('kasa kasa: adet değişince yalnız o adet gider; boş adette düğme kapalı', async () => {
    const istekler = ac(BASAN);
    const adet = await screen.findByRole('textbox', { name: 'Teslim edilecek adet' });
    expect((adet as HTMLInputElement).value).toBe('40');
    fireEvent.change(adet, { target: { value: '' } });
    expect(((await dugme()) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(adet, { target: { value: '20' } });
    fireEvent.click(await dugme());
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ miktar: '20' }));
  });

  it('teslim yeri rotadaki sonrakiyle gelir; başka yer seçilince uyarıyla geçer ve teslim oraya açılır', async () => {
    const istekler = ac(BASAN);
    await secimDugmesiBekle('Teslim yeri');
    await waitFor(() => expect(secimMetinleri('Teslim yeri')).toEqual(['Rotada sonraki · Taşlama 3 · OP 30', 'İstasyon · Kalite alanı · KAL', 'Depo · Depo zemini · D-ZEMIN']));
    expect(secimDegeri('Teslim yeri')).toBe('i:3');
    expect(screen.queryByText(/Rota dışı yer/)).toBeNull();
    await sec('Teslim yeri', 'i:5');
    expect(screen.getByText('Rota dışı yer: rotada sonraki OP 30 Taşlama 3. Teslim yine açılır; etikete seçtiğiniz yer basılır.')).toBeTruthy();
    fireEvent.click(await dugme());
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ hedef: { istasyonId: 5 } }));
    await sec('Teslim yeri', 'k:70');
    expect(screen.getByText(/Rota dışı yer/)).toBeTruthy();
  });
});

// 4404 (plan 8 "Çekme"): teslim edilmeden önceki istasyondan çekilen parçanın etiketi alanın cihazında basılır; yazıcı yoksa çekmenin
// kendi iletisi kalır (kapanan teslim Basılacaklar'a düşmez).
describe('4404 çekmede malzeme etiketi', () => {
  const ONCEKI = { ...SATIR, miktar: '5.000', kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' }, sonraki: { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 } };
  const CEKILEN: Teslim = { ...TESLIM, id: 130, no: 'TS-000130', durum: 'teslim', alinan: '5.000', kaynak: uc(20, 'IST-1', 'Torna 1', 1), hedef: uc(21, 'IST-2', 'Freze 2', 2) };
  function cek(kullanici: Kullanici) {
    const istekler = sunucuKur(kullanici, {
      'GET /stok/teslim-kutusu/istasyon-sepetleri': () => json(200, { ...SEPET, gelen: { bekleyen: [ONCEKI], yolda: [] }, cikan: [] }),
      'GET /stok/statuler': () => json(200, { statuler: [] }),
      'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: CEKILEN }),
      [BAS]: () => json(200, { baskiId: 2, sonuc: 'gonderildi', ileti: null }),
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><IstasyonSepetleri istasyonId={2} uretimEmriId={30} /></BildirimSaglayici></QueryClientProvider>);
    return istekler;
  }

  it('yazıcı varsa çekilen teslimin etiketi alanın cihazında bir kez basılır', async () => {
    yazicisiVar();
    const istekler = cek(BASAN);
    await waitFor(() => expect(istekler.some((i) => i.yol === '/oturum')).toBe(true));
    fireEvent.click(await within(await screen.findByRole('list', { name: 'Gelen' })).findByRole('button', { name: 'Teslim al, 5' }));
    await onayla();
    expect(await screen.findByText('Teslim alındı; malzeme istasyonunuza geçti. Etiket basıldı · TS-000130')).toBeTruthy();
    await waitFor(() => expect(basimlar(istekler).map((i) => i.govde)).toMatchObject([{ kayit: { tur: 'teslim', idler: [130] } }]));
  });

  it('yazıcı yoksa çekme yine yazılır, baskı gitmez, Basılacaklar denmez', async () => {
    const istekler = cek(BASAN);
    fireEvent.click(await within(await screen.findByRole('list', { name: 'Gelen' })).findByRole('button', { name: 'Teslim al, 5' }));
    await onayla();
    expect(await screen.findByText('Teslim alındı; malzeme istasyonunuza geçti.')).toBeTruthy();
    expect(screen.queryByText(/Basılacaklar/)).toBeNull();
    expect(basimlar(istekler)).toHaveLength(0);
  });
});
