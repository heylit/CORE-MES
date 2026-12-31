import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { GelecekSepetCevabi, IsMalzemeleriCevabi, IstasyonSepetiCevabi, IstekMalzemeleriCevabi, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { isleriAc, json, kartiBul, kartlari, kontrolKutusu, kontrolSatirlari, onayla, sec, secimDegeri, secimDugmesiBekle, secimMetinleri, secimSecenekleri, secimYok, sonDurak, sunucuKur } from './test-ortak.tsx';
import { MALZEME_TESLIM_AC, useTerminalIstasyonu } from './disari.ts';
import { ornekParca, ornekTakip } from './takip-ornek.ts';
import { rotadaGidenler } from './sepet-satirlari.tsx';
import { ustEylemler } from './ust-eylem.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { paneliAc } from './panel-olayi.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const uc = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const GELEN: Teslim = {
  id: 41, no: 'TS-000041', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '3.000', partiId: 4, statuId: 7,
  kaynak: uc(20, 'IST-1', 'Torna 1', 1), hedef: uc(21, 'IST-2', 'Freze 2', 2), uretimEmriId: null, istekId: null, aciklama: null,
  durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Deneme Kişi', kapatanAd: null, aliciAd: null, gonderim: '2026-10-14T08:00:00+03:00', kapanis: null, surum: 1,
};
const KUTU: TeslimKutusuCevabi = {
  gelenler: [GELEN], gonderdiklerim: [], isteklerim: [],
  istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }],
  hedefIstasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'F2', ad: 'Freze 2' }],
  depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul' }],
  araAlanlar: [],
  buradakiIstasyonId: null,
  harita: null,
  zemin: null,
};

const KISI_KODU = `KSI-9-TRO8W0-${'ab'.repeat(16)}`;

function ciz(yollar: Record<string, (govde: unknown) => Response>, kutu: TeslimKutusuCevabi = KUTU, kisi: Kullanici = OPERATOR) {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu/sayac': () => json(200, { gelen: 1 }),
    'GET /stok/teslim-kutusu': () => json(200, kutu),
    'GET /stok/teslim-kutusu/kisi-kodu': () => json(200, { kod: KISI_KODU, gecerlilikSonu: '2026-10-20T10:02:00+03:00' }),
    ...yollar,
  });
  const Dugme = ustEylemler[0]!.dugme;
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Dugme /></BildirimSaglayici></QueryClientProvider>);
  return istekler;
}

// Operatörde form kendi penceresinde açılır.
const baskaYereAc = async () => fireEvent.click(await screen.findByRole('button', { name: 'Başka yere teslim et' }));

describe('Malzeme · Teslim üst çubuk düğmesi', () => {
  it('yalniz stok.istek ile gorunur; gelen teslim sayisini rozetle gosterir', async () => {
    expect(ustEylemler.map((e) => [e.anahtar, e.islem])).toEqual([['malzeme-teslim', 'stok.istek'], ['tasima-sepeti', 'stok.istek']]);
    ciz({});
    expect(await screen.findByRole('button', { name: /1 gelen teslim/ })).toBeTruthy();
  });

  it('gelen teslimi alinan miktarla teslim alir; red nedensiz gonderilemez', async () => {
    const istekler = ciz({ 'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    const satir = kartiBul(await isleriAc('Bana gelenler'), 'Deneme mil');
    expect(within(satir).getByText(/Torna 1 \(IST-1\) → Freze 2 \(IST-2\)/)).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: 'Reddet' }));
    expect((within(satir).getByRole('button', { name: 'Reddi gönder' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(satir).queryByLabelText('Sayılan adet')).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'Sayıyı düzelt' }));
    fireEvent.change(within(satir).getByLabelText('Sayılan adet'), { target: { value: '2,5' } });
    fireEvent.click(within(satir).getByRole('button', { name: 'Bu adedi al' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Deneme mil', null, '2,5', 'Torna 1 → Freze 2']]);
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ surum: 1, alinan: '2.5' }));
  });

  it('545 T2 ve T4: kutucuk bekleyen sayisini tasir; gonderilen miktar kontrol kutusunda onaylanip alinir', async () => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }),
      'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bana gelen, 1' }));
    const satir = kartiBul(await isleriAc('Bana gelenler'), 'Deneme mil');
    fireEvent.click(within(satir).getByRole('button', { name: 'Teslim al, 3' }));
    await onayla('Teslim al');
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ surum: 1, alinan: '3.000' }));
  });

  it('545 T4: Hepsini al her gelen teslimi kendi miktariyla ayri alir; alinamayan soylenir', async () => {
    const ikinci = { ...GELEN, id: 42, no: 'TS-000042', miktar: '5.000', surum: 3, birAdet: 0.5 };
    const istekler = ciz({
      'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }),
      'POST /stok/teslimler/42/teslim-al': () => json(409, { kod: 'CAKISMA', mesaj: 'Teslim kapandı.' }),
    }, { ...KUTU, gelenler: [GELEN, ikinci] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    // 4698: ikinci teslimin parçası 0,5 kg; özet adet yazar, alınan stok miktarı aynen gider.
    expect(await screen.findByText(/· 10 adet/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hepsini al' }));
    await onayla('Hepsini al (2)');
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde])).toEqual([
      ['/stok/teslimler/41/teslim-al', { surum: 1, alinan: '3.000' }], ['/stok/teslimler/42/teslim-al', { surum: 3, alinan: '5.000' }],
    ]));
    expect(await screen.findByText('1 teslim alındı.')).toBeTruthy();
    // Alınamayan satır nedeniyle kutuda kalır; yeniden deneme yalnız onu, aynı kimlikle gönderir.
    const kutu = await kontrolKutusu();
    expect(within(kutu).getByRole('alert').textContent).toBe('Teslim kapandı.');
    await onayla('Yeniden dene (1)');
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual(['/stok/teslimler/41/teslim-al', '/stok/teslimler/42/teslim-al', '/stok/teslimler/42/teslim-al']));
  });

  // 4698: kartın sayısı ve kutusu aynı birimdedir; sayı kg, kutu adet kalırsa operatör yanlış adet alır.
  it('Bana gelen kartları: parçası 0,5 kg olan yoldaki ve bekleyen satır adet yazar', async () => {
    ciz({
      'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [{
        malzemeId: 902, kod: 'ORN-CUBUK', ad: 'Deneme çubuk', partiId: null, partiEtiketi: null, statuId: 8, miktar: '2.500', yolda: '0.000', uretimEmriId: 30, getiren: null, gelis: null,
        koken: 'uretim', sonraki: { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 }, sonrakiYok: null, birAdet: 0.5, kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' },
      }] }),
    }, { ...KUTU, buradakiIstasyonId: 2, gelenler: [{ ...GELEN, miktar: '1.500', birAdet: 0.5 }] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    const liste = await isleriAc('Bana gelenler');
    await waitFor(async () => expect(kartlari(await isleriAc('Bana gelenler'))).toHaveLength(2));
    expect([...liste.querySelectorAll('.tc-stok-kart-adet')].map((x) => x.textContent)).toEqual(['5 adet', '3 adet']);
  });

  it('545 T3 ve T5: gonderdigim Bana gelen ekraninda is degildir; istasyonuma elden gelen Teslim al da itiraz edilir', async () => {
    const elden: Teslim = { ...GELEN, id: 50, no: 'TS-000050', malzemeAd: 'Deneme burç', durum: 'teslim', okutarak: true, itirazSonu: '2026-10-14T16:00:00+03:00', itiraz: null, aliciAd: 'Deneme Operatör' };
    ciz({}, { ...KUTU, gelenler: [], gonderdiklerim: [{ ...GELEN, id: 60, no: 'TS-000060', malzemeAd: 'Deneme flanş' }], okutarakAlinanlar: [elden], bendenIstenenler: [] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    const liste = await screen.findByRole('list', { name: 'Elden alınanlar' });
    expect(within(liste).getByRole('button', { name: 'İtiraz et' })).toBeTruthy();
    // 5350: gönderilen burada iş değildir; Takip'te izlenir.
    expect(screen.queryByText(/Deneme flanş/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    expect(screen.queryByRole('list', { name: 'Okutarak alınanlar' })).toBeNull();
  });

  // 5350: torna operatörü frezeye gönderdi; "Teslim al" frezecinindir.
  const TORNACI: TeslimKutusuCevabi = {
    ...KUTU, istasyonlar: [{ id: 1, kod: 'T1', ad: 'Torna 1' }, { id: 2, kod: 'F2', ad: 'Freze 2' }], buradakiIstasyonId: 1,
    gelenler: [{ ...GELEN, baskasinin: true }], gonderdiklerim: [GELEN, { ...GELEN, id: 43, no: 'TS-000043', malzemeAd: 'Deneme alınan', durum: 'teslim' }],
  };
  const bos = { 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) };
  it('5350: başkasına giden teslim Bana gelen, ilk ekran kartı ve Hepsini al dışındadır', async () => {
    ciz({ ...bos, 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }) }, TORNACI);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const sekme = await screen.findByRole('button', { name: 'Bana gelen, 0' });
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    fireEvent.click(sekme);
    expect(await screen.findByText('Teslim almanızı bekleyen malzeme yok')).toBeTruthy();
    expect(screen.queryByText('Deneme mil')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Teslim al|Hepsini al)/ })).toBeNull();
  });
  it('5350: kişi konumunu hedef istasyona çevirince o istasyonun teslimini alır; iki istasyona atanan ikisini birden görür', async () => {
    ciz(bos, TORNACI);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    await screen.findByRole('button', { name: 'Bana gelen, 0' });
    fireEvent.click(await screen.findByRole('button', { name: 'Değiştir' }));
    await sec('Konum', '2');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Neredesiniz?' })).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Bana gelen, 1' }));
    expect(within(kartiBul(await isleriAc('Bana gelenler'), 'Deneme mil')).getByRole('button', { name: /^Teslim al/ })).toBeTruthy();
    cleanup();
    localStorage.removeItem('coremes.okut.konum');
    ciz(bos, { ...TORNACI, gelenler: [GELEN] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    expect(await screen.findByRole('region', { name: 'Sıradaki işler' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Bana gelen, 1' }));
    expect(kartlari(await isleriAc('Bana gelenler'))).toHaveLength(1);
    cleanup();
    ciz(bos, { ...TORNACI, gelenler: [GELEN] }, { ...OPERATOR, islemler: ['stok.istek', 'stok.transfer'] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bana gelen, 1' }));
    await isleriAc('Bana gelenler');
  });

  it('5768: ilk ekranda sıradaki işler sayısıyla durur ve kendi ekranını açar; işi olmayan satır yazılmaz, eksik sayısı Malzeme iste düğmesindedir', async () => {
    const isler: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: true, kalanAdet: 10,
      malzemeler: [902, 903].map((malzemeId) => ({ malzemeId, kod: `HM-${String(malzemeId)}`, ad: `Deneme ${String(malzemeId)}`, birim: 'adet', birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [], istek: null })),
    }] };
    ciz({ ...bos, 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler) }, { ...TORNACI, gelenler: [GELEN], gonderdiklerim: [] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const bolme = await screen.findByRole('region', { name: 'Sıradaki işler' });
    const eksik = await within(bolme).findByRole('button', { name: /^Eksik malzemeyi isteyin/ });
    expect(within(bolme).getAllByRole('button').map((x) => x.textContent)).toEqual(['Malzeme geldiDeneme mil · 31', 'Hepsini al (1)', 'Eksik malzemeyi isteyin2']);
    expect(screen.getByRole('button', { name: 'Malzeme iste, 2' })).toBeTruthy();
    fireEvent.click(eksik);
    expect(await screen.findByRole('region', { name: 'İşinizde eksik' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
  });

  it('5350: aynı işin aynı malzemesi başka istasyona yoldaysa buradaki eksik karttan düşmez; buraya yoldaysa düşer', async () => {
    const isler: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: true, kalanAdet: 10,
      malzemeler: [{ malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [], istek: null }],
    }] };
    const yoldaki: Teslim = { ...GELEN, malzemeId: 902, malzemeAd: 'Deneme cubuk', miktar: '10.000', uretimEmriId: 70 };
    const eksikGorunen = async (gelen: Teslim): Promise<boolean[]> => {
      cleanup();
      ciz({ ...bos, 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, isler) }, { ...TORNACI, gelenler: [gelen], gonderdiklerim: [] });
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
      await isleriAc('Bana gelenler');
      const gelende = screen.queryAllByText('Eksik').length > 0;
      fireEvent.click(await screen.findByRole('button', { name: /^Malzeme iste/ }));
      await screen.findByText('Malzeme ara');
      return [gelende, screen.queryByRole('region', { name: 'İşinizde eksik' }) !== null];
    };
    expect(await eksikGorunen({ ...yoldaki, baskasinin: true })).toEqual([true, true]);
    expect(await eksikGorunen({ ...yoldaki, hedef: { ...GELEN.hedef, istasyonId: 1, kod: 'T1', ad: 'Torna 1' } })).toEqual([false, false]);
  });

  it('teslim et: yerdeki stoktan secilen satir partisi ve statusuyla gonderilir', async () => {
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [{ malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4,
      partiEtiketi: 'TP-4', statuId: 7, miktar: '5', yolda: '0', uretimEmriId: null, getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' }] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    // Depo konumu yalnız stok.transfer olana kaynaktır; operatöre yalnız kendi istasyonu, tek kaynak sorulmaz.
    await secimDugmesiBekle('Malzeme');
    expect(secimYok('Nereden')).toBeNull();
    await sec('Malzeme', '0');
    expect(secimMetinleri('Nereye').join('|')).not.toMatch(/Freze 2/);
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await sec('Nereye', 'k:5');
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 901, miktar: '2', partiId: 4, statuId: 7, kaynak: { istasyonId: 2 }, hedef: { konumId: 5 }, not: null,
    }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Başka yere teslim et' })).toBeNull());
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/sepet?istasyonId=2')).toBe(true);
  });

  for (const kaliteDurumu of ['sartli', 'karar_bekliyor', 'red'] as const) it(`4762: Teslim et panelinde ${kaliteDurumu} satır serbest parçayı göndermez`, async () => {
    const satir = { malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'TP-4', statuId: 7, yolda: '0', uretimEmriId: null, getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' as const };
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [{ ...satir, miktar: '9' }, { ...satir, miktar: '2', kaliteDurumu }] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    await secimDugmesiBekle('Malzeme');
    if (kaliteDurumu !== 'sartli' && secimMetinleri('Malzeme').length === 1) return;
    await sec('Malzeme', '1');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await sec('Nereye', 'k:5');
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    if (kaliteDurumu === 'sartli') { await onayla(); await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ kaliteDurumu })); } else {
      await new Promise((r) => { setTimeout(r, 50); });
      expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde)).toEqual([]);
    }
  });

  it('4494 D1: emirli satir emir numarasiyla secenekte, gonderim satirin emriyle', async () => {
    const satir = { malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'TP-4', statuId: 7, miktar: '3', yolda: '0', getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' as const };
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [
      { ...satir, uretimEmriId: 70, emirNo: 'UE-ORN-070', rezervPayi: true }, { ...satir, miktar: '2', uretimEmriId: 71, emirNo: 'UE-ORN-071', rezervPayi: true },
    ] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    await secimDugmesiBekle('Malzeme');
    expect(secimMetinleri('Malzeme')[1]).toMatch(/Deneme mil.*UE-ORN-071.*2/);
    await sec('Malzeme', '1');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await sec('Nereye', 'k:5');
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, miktar: '2', partiId: 4, uretimEmriId: 71 }));
  });

  it('4494 D1: sunucu emir secimi isterse "Hangi emir icin?" yalniz o emirlerle; emir secilince miktar paya iner, emirsiz acik isaretle', async () => {
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [{ malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4,
      partiEtiketi: 'TP-4', statuId: 7, miktar: '8', yolda: '0', uretimEmriId: null, getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' }] };
    const secim = { emirSecimi: { secenekler: [{ uretimEmriId: 70, emirNo: 'UE-ORN-070', pay: '3.000' }, { uretimEmriId: 71, emirNo: 'UE-ORN-071', pay: '2.000' }], emirsizKalan: '3.000' } };
    let sira = 0;
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki),
      'POST /stok/teslimler/gonder': () => (sira++ % 2 === 0 ? json(400, { kod: 'DOGRULAMA', mesaj: 'Emir seçin', ayrinti: secim }) : json(200, { teslim: GELEN })),
    });
    const gonder = async () => {
      await sec('Malzeme', '0');
      fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '5' } });
      await sec('Nereye', 'k:5');
      fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
      return screen.findByRole('dialog', { name: 'Hangi emir için?' });
    };
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    let pencere = await gonder();
    const emir = within(pencere).getByRole('combobox', { name: /^Emir/ });
    expect(within(emir).getAllByRole('option').map((o) => o.textContent)).toEqual(['Emir seçin', 'UE-ORN-070 · ayrılan 3', 'UE-ORN-071 · ayrılan 2', 'Emirsiz gönder · ayrılmamış 3']);
    fireEvent.change(emir, { target: { value: '70' } });
    expect(within(pencere).getByText(/Emrin payı 3; 3 gönderilir/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    const [ilk, ikinci] = istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde as Record<string, unknown>);
    expect(ikinci).toMatchObject({ uretimEmriId: 70, miktar: '3.000', kaynakKimligi: ilk!.kaynakKimligi });
    expect(ilk!.uretimEmriId).toBeUndefined();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Başka yere teslim et' })).toBeNull());
    await baskaYereAc();
    pencere = await gonder();
    fireEvent.change(within(pencere).getByRole('combobox', { name: /^Emir/ }), { target: { value: 'emirsiz' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(4));
    const son = istekler.filter((i) => i.yontem === 'POST')[3]!.govde as Record<string, unknown>;
    expect(son).toMatchObject({ emirsiz: true, miktar: '5' });
    expect(son.uretimEmriId).toBeUndefined();
  });

  it('4475 D2: depo emre ve adima teslim eder; adim kart listesinden secilir, hedef adimin istasyonu olur, etiket ozeti SONRAKI OP yazar', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const emirler = { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] };
    const adimli = { emir: { emirNo: 'UE-000070', isEmirleri: [
      { id: 701, opNo: 10, ad: 'Torna', istasyon: { id: 1, ad: 'Torna 1' }, durum: 'tamam' },
      { id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'bekliyor' },
    ] } };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' }] }),
      'GET /uretim-emirleri': () => json(200, emirler),
      'GET /adimli-emirler/70': () => json(200, adimli),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    expect((await screen.findByRole('button', { name: 'Üretim emrine' })).getAttribute('aria-pressed')).toBe('true');
    await sec('Nereden', 'k:5');
    await sec('Malzeme', '0');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    const gonder = screen.getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('70'));
    await sec('Üretim emri', '70');
    // Bitmemiş ilk operasyon önerilir ve kendiliğinden seçilir; listeden değişir.
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    expect(secimMetinleri('Operasyon')).toEqual(['OP 10 Torna · Torna 1 · Bitti', 'OP 20 Freze · Freze 2 · Önerilen · Bekliyor']);
    expect(sonDurak()).toBe('Freze 2');
    expect(secimYok('Nereye')).toBeNull();
    const ozet = screen.getByLabelText('Basılacak etiket');
    expect(ozet.textContent).toContain('SONRAKİ →OP 20 · Freze 2');
    expect(ozet.textContent).toContain('UE-000070');
    expect(gonder.disabled).toBe(false);
    fireEvent.click(gonder);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 901, miktar: '2', partiId: 8, kaynak: { konumId: 5 }, hedef: { istasyonId: 2 }, uretimEmriId: 70, isEmriId: 702,
    }));
  });

  it('5430: çubuktan kesilmiş parça bu formda da parçayla sayılır; 1 yazınca bir parçanın stok miktarı gider', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme mil', partiId: 8, partiEtiketi: 'TP-8', statuId: 7, miktar: '1.750', birAdet: 0.0175, hatali: [{ istasyonId: 1, ad: 'Torna 1', miktar: '0.175' }] },
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme mil', partiId: 9, partiEtiketi: 'TP-9', statuId: null, miktar: '1.750' },
      ] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    paneliAc({ sekme: 'et', teslim: { konumId: 5, malzemeId: 901, partiId: 8, statuId: 7 } });
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('0'));
    fireEvent.click(screen.getByRole('button', { name: 'Başka yere' }));
    const kutu = screen.getByLabelText(/^Miktar \(adet\)/);
    const form = kutu.closest('form')!;
    expect(form.textContent).toContain('en çok 100 adet gönderilir');
    expect(form.textContent).toContain('10 adet hatalı: yalnız Torna 1');
    await sec('Nereye', 'i:2');
    fireEvent.change(kutu, { target: { value: '1' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Teslim et' }));
    expect(kontrolSatirlari(await kontrolKutusu())[0]![2]).toBe('1 adet');
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ statuId: 7, miktar: '0.018' }));
    // Çubuğun kendisi çubukla sayılır.
    await sec('Malzeme', '1');
    expect(form.textContent).toContain('Burada 1,75 var');
    expect(screen.queryByLabelText(/^Miktar \(adet\)/)).toBeNull();
  });

  it('4475 D3b: malzeme sayfasindan gelen istek Elimdekiler formunu o konum ve satirla acar; emir ve adim secilip gonderilir', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' },
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 9, partiEtiketi: 'TP-9', statuId: null, miktar: '6' },
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 10, partiEtiketi: 'TP-10', statuId: null, miktar: '4' },
      ] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [{ id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'bekliyor' }] } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    paneliAc({ sekme: 'et', teslim: { konumId: 5, malzemeId: 902, partiId: 10, statuId: null } });
    expect((await secimDugmesiBekle('Nereden')).getAttribute('data-deger')).toBe('k:5');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('2'));
    expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/yerdeki-stok') && i.yol.includes('konumId=5'))).toBe(true);
    // Panelin kaynakları arasında olmayan konum (ör. istasyon konumu) seçili gelmez, o yer okunmaz.
    cleanup();
    const disari = ciz({}, KUTU, DEPO);
    paneliAc({ sekme: 'et', teslim: { konumId: 99, malzemeId: 902, partiId: 10, statuId: null } });
    expect((await secimDugmesiBekle('Nereden')).getAttribute('data-deger')).toBe('');
    expect(secimYok('Malzeme')).toBeNull();
    expect(disari.some((i) => i.yol.includes('konumId=99'))).toBe(false);
    cleanup();
    const ikinci = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [
        { malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' },
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 9, partiEtiketi: 'TP-9', statuId: null, miktar: '6' },
        // Aynı malzeme ve partinin statülü satırı önce gelir: istekteki statü (null) eşleşmeli, ilk parti eşleşmesi değil.
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 10, partiEtiketi: 'TP-10', statuId: 7, miktar: '3' },
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 10, partiEtiketi: 'TP-10', statuId: null, miktar: '4' },
      ] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [{ id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'bekliyor' }] } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    paneliAc({ sekme: 'et', teslim: { konumId: 5, malzemeId: 902, partiId: 10, statuId: null } });
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('3'));
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '4' } });
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('70'));
    await sec('Üretim emri', '70');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    expect(sonDurak()).toBe('Freze 2');
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(ikinci.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 902, miktar: '4', partiId: 10, statuId: null, kaynak: { konumId: 5 }, hedef: { istasyonId: 2 }, uretimEmriId: 70, isEmriId: 702,
    }));
  });

  const ISIN_EKSISI = { sekme: 'et' as const, teslim: { konumId: 99, malzemeId: 902, partiId: 10, statuId: null, is: { uretimEmriId: 70, istasyonId: 2, konumKod: 'ORN-R1-04', miktar: '0.125' } } };
  const eksiyiAc = (satirlar: object[], cevap = (): Response => json(200, { teslim: GELEN })) => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar }),
      'GET /uretim-emirleri': () => json(200, { emirler: [] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [{ id: 701, opNo: 10, ad: 'Torna', istasyon: { id: 1, ad: 'Torna 1' }, durum: 'tamam' }, { id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'tamam' }] } }),
      'POST /stok/teslimler/gonder': cevap,
    }, KUTU, { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] });
    paneliAc(ISIN_EKSISI);
    return istekler;
  };
  const LOT = { malzemeId: 902, kod: 'HM-2', ad: 'Deneme mil', partiId: 10, partiEtiketi: 'TP-10', statuId: null, miktar: '4' };

  it('5812: bitmiş işin eksisinden gelince raf, lot, iş, operasyon ve miktar seçili açılır; Teslim et iş adına gönderir', async () => {
    const istekler = eksiyiAc([LOT, { ...LOT, miktar: '3', uretimEmriId: 69, emirNo: 'UE-000069', kapaliIs: 'bitti' }, { ...LOT, miktar: '3', uretimEmriId: 70, emirNo: 'UE-000070', kapaliIs: 'bitti' }]);
    expect((await secimDugmesiBekle('Nereden')).getAttribute('data-deger')).toBe('k:99');
    expect((await secimDugmesiBekle('Nereden')).textContent).toContain('ORN-R1-04');
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('2'));
    await waitFor(() => expect([secimDegeri('Üretim emri'), secimDegeri('Operasyon')]).toEqual(['70', '702']));
    expect((screen.getByLabelText(/^Miktar/) as HTMLInputElement).value).toBe('0,125');
    expect(screen.getByText(/Bu iş bitti ama eksiği kaldı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Etiket bas ve teslim et' }));
    expect(kontrolSatirlari(await kontrolKutusu())[0]![3]).toBe('ORN-R1-04 → Freze 2');
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 902, miktar: '0.125', partiId: 10, statuId: null, kaynak: { konumId: 99 }, hedef: { istasyonId: 2 }, uretimEmriId: 70, isEmriId: 702,
    }));
  });
  it('5812 K20: lot eksikten azsa miktar lot kadar gelir', async () => {
    eksiyiAc([LOT, { ...LOT, miktar: '0.100', uretimEmriId: 70, emirNo: 'UE-000070', kapaliIs: 'iptal' }]);
    await waitFor(() => expect(secimDegeri('Malzeme')).toBe('1'));
    expect((screen.getByLabelText(/Miktar/) as HTMLInputElement).value).toBe('0,1');
  });
  it('5812 K27: eksi bu arada kapandıysa başka satır seçilmez, nedeni yazar', async () => {
    eksiyiAc([LOT]);
    expect(await screen.findByText(/buradan kapatılacak eksiği kalmadı/)).toBeTruthy();
    expect([secimDegeri('Malzeme'), secimDegeri('Üretim emri'), screen.queryByLabelText(/^Miktar/)]).toEqual(['', '', null]);
    expect(screen.queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
  });
  it('5812 K27: sunucu reddederse nedeni görünür, Depo işleri listesi yeniden okunur', async () => {
    const tazelenen = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    eksiyiAc([{ ...LOT, uretimEmriId: 70, emirNo: 'UE-000070', kapaliIs: 'bitti' }], () => json(400, { kod: 'DOGRULAMA', mesaj: 'Bu iş bitti; seçilen istasyonda bu hammaddeden eksiği yok.' }));
    const dugme = await screen.findByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    await waitFor(() => expect(dugme.disabled).toBe(false));
    fireEvent.click(dugme);
    await onayla();
    expect(await screen.findByText(/seçilen istasyonda bu hammaddeden eksiği yok/)).toBeTruthy();
    expect(tazelenen).toHaveBeenCalledWith({ queryKey: anahtarlar.liste('isler', {}) });
    tazelenen.mockRestore();
  });

  it('5427: depoya girmiş hatalı yalnız ayrıldığı istasyona gönderilir; hepsi hatalı satır o istasyonu kendisi seçer', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const satir = (partiId: number, miktar: string) => ({ malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId, partiEtiketi: `ORN-L${String(partiId)}`, statuId: null, miktar, uretimEmriId: 70, emirNo: 'UE-000070', hatali: [{ istasyonId: 2, ad: 'Freze 2', miktar: '2.000' }] });
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [satir(8, '3.000'), satir(9, '0.000')] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [{ id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'bekliyor' }] } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    paneliAc({ sekme: 'et' });
    await secimDugmesiBekle('Nereden');
    await sec('Nereden', 'k:5');
    await sec('Malzeme', '0');
    await screen.findByText(/2 hatalı: yalnız Freze 2; kaliteye oradan teslim edilir/);
    fireEvent.click(screen.getByRole('button', { name: 'Başka yere' }));
    await sec('Nereye', secimSecenekleri('Nereye').find((x) => x !== 'i:2' && x !== '')!);
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    expect((await kontrolKutusu()).textContent).toContain('En çok 3 gönderilir. 2 hatalı: yalnız Freze 2.');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Hedef yap' }));
    expect([secimDegeri('Nereye'), screen.queryByText(/en çok 5 gönderilir/) !== null]).toEqual(['i:2', true]);
    await sec('Malzeme', '1');
    expect(secimDegeri('Nereye')).toBe('i:2');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, miktar: '2', partiId: 9, statuId: null, uretimEmriId: 70, kaynak: { konumId: 5 }, hedef: { istasyonId: 2 } }));
  });

  it('4475 D2: bitmis adim secilince uyari cikar, gonderim engellenmez', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' }] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [
        { id: 701, opNo: 10, ad: 'Torna', istasyon: { id: 1, ad: 'Torna 1' }, durum: 'tamam' },
        { id: 702, opNo: 20, ad: 'Freze', istasyon: { id: 2, ad: 'Freze 2' }, durum: 'bekliyor' },
      ] } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await sec('Nereden', 'k:5');
    await sec('Malzeme', '0');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('70'));
    await sec('Üretim emri', '70');
    await waitFor(() => expect(secimDegeri('Operasyon')).toBe('702'));
    expect(screen.queryByText(/bitmiş; teslim yine yapılır/)).toBeNull();
    await sec('Operasyon', '701');
    expect(screen.getByText('OP 10 bitmiş; teslim yine yapılır, operasyonun doğru olduğuna bakın.')).toBeTruthy();
    const gonder = screen.getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(false);
    fireEvent.click(gonder);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ uretimEmriId: 70, isEmriId: 701, hedef: { istasyonId: 1 } }));
  });

  it('4475 D2: rotasiz emirde "Emrin rotasi yok" der; yer elle secilince adimsiz gonderilir', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' }] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }] }),
      'GET /adimli-emirler/70': () => json(200, { emir: { emirNo: 'UE-000070', isEmirleri: [] } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await sec('Nereden', 'k:5');
    await sec('Malzeme', '0');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('70'));
    await sec('Üretim emri', '70');
    expect(await screen.findByText(/Emrin rotası yok/)).toBeTruthy();
    const gonder = screen.getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    await sec('Nereye', 'i:2');
    await waitFor(() => expect(gonder.disabled).toBe(false));
    fireEvent.click(gonder);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ uretimEmriId: 70, isEmriId: null, hedef: { istasyonId: 2 } }));
  });

  it('4475 D2: emirli satir secilince emre teslim o emirle acilir', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const emirler = { emirler: [{ id: 70, emirNo: 'UE-000070', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş', adet: 40, durum: 'basladi' }, { id: 71, emirNo: 'UE-000071', parcaNo: 'ORN-FL-02', parcaAd: 'Örnek kapak', adet: 10, durum: 'basladi' }] };
    ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28', uretimEmriId: 71, emirNo: 'UE-000071' }] }),
      'GET /uretim-emirleri': () => json(200, emirler),
      'GET /adimli-emirler/71': () => json(200, { emir: { emirNo: 'UE-000071', isEmirleri: [] } }),
    }, KUTU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await sec('Nereden', 'k:5');
    await waitFor(() => expect(secimSecenekleri('Üretim emri')).toContain('71'));
    await sec('Malzeme', '0');
    expect(secimDegeri('Üretim emri')).toBe('71');
  });

  it('4475 D2: "Başka yere" secilince emir ve adim sorulmaz, gonderim emirsiz gider', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/yerdeki-stok': () => json(200, { satirlar: [{ malzemeId: 901, kod: 'HM-1', ad: 'Deneme sac', partiId: 8, partiEtiketi: 'TP-8', statuId: null, miktar: '28' }] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [] }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Başka yere' }));
    expect(secimYok('Üretim emri')).toBeNull();
    expect(screen.queryByLabelText('Basılacak etiket')).toBeNull();
    await sec('Nereden', 'k:5');
    await sec('Malzeme', '0');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    await sec('Nereye', 'i:2');
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toBeTruthy());
    const govde = istekler.find((i) => i.yontem === 'POST')!.govde as Record<string, unknown>;
    expect(govde['uretimEmriId']).toBeUndefined();
    expect(govde['isEmriId']).toBeUndefined();
  });

  it('teslim et: taşıma yolu istasyonun karesinden hedef karesine çizilir; gönderilince etiket değişir (#1304)', async () => {
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [{ malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4,
      partiEtiketi: 'TP-4', statuId: 7, miktar: '5', yolda: '0', uretimEmriId: null, getiren: null, gelis: null, sonraki: null, sonrakiYok: 'rota-disi' }] };
    const zemin = {
      bolumler: [{ salonId: 1, kod: 'S1', sutunlar: ['A', 'B', 'C'], satirlar: ['1', '2', '3'] }],
      istasyonlar: [{ istasyonId: 2, salonId: 1, hucre: 'A1' }, { istasyonId: 1, salonId: 1, hucre: 'C3' }],
      konumlar: [{ konumId: 5, salonId: 9, hucre: 'B2' }],
    };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) }, { ...KUTU, buradakiIstasyonId: 2, zemin }, { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Başka yere' }));
    await sec('Malzeme', '0');
    // Başka bölümdeki konuma yol çizilmez.
    await sec('Nereye', 'k:5');
    expect(screen.queryByRole('img', { name: /taşıma yolu/ })).toBeNull();
    await sec('Nereye', 'i:1');
    const yol = await screen.findByRole('img', { name: 'S1 A1 karesinden C3 karesine taşıma yolu' });
    expect(yol.querySelector('path')?.getAttribute('d')).toBe('M 15 15 L 15 25 L 35 25 L 35 35');
    expect(screen.getByText(/Freze 2 \(A1\) → Torna 1 \(C3\) · taşıma yolu/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    expect(await screen.findByText(/Torna 1 \(C3\) · gönderildi; teslim alınınca sepette görünür/)).toBeTruthy();
  });

  it('teslim et: nereden bulunulan istasyonla kendiliginden dolar', async () => {
    const yerdeki: IstasyonSepetiCevabi = { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [] };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, yerdeki) }, { ...KUTU, istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'T3', ad: 'Torna 3' }], buradakiIstasyonId: 3 });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    expect((await secimDugmesiBekle('Nereden')).getAttribute('data-deger')).toBe('i:3');
  });

  const SEPET: IstasyonSepetiCevabi = {
    istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [{ id: 70, emirNo: 'UE-70' }],
    satirlar: [
      { malzemeId: 901, kod: 'YM-1', ad: 'Deneme mil', partiId: 4, partiEtiketi: 'TP-4', statuId: 7, miktar: '5.000', yolda: '0', uretimEmriId: 70,
        getiren: 'Deneme Usta', gelis: '2026-10-14T08:00:00+03:00', koken: 'uretim', sonraki: { istasyonId: 1, kod: 'T1', ad: 'Torna 1', opNo: 30 }, sonrakiYok: null },
      { malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', partiId: 8, partiEtiketi: 'LT-8', statuId: null, miktar: '6.000', yolda: '2.000', uretimEmriId: null,
        getiren: 'Deneme Depocu', gelis: '2026-10-14T07:00:00+03:00', sonraki: null, sonrakiYok: 'rota-disi' },
    ],
  };
  const KUTU_ISTASYONLU: TeslimKutusuCevabi = { ...KUTU, buradakiIstasyonId: 2 };

  it('545 T9: teslim et rotadaki sonraki istasyonu one cikarir; hedef degisince tek dokunusla geri alinir', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    await sec('Malzeme', '0');
    expect(secimDegeri('Nereye')).toBe('i:1');
    expect(screen.queryByText(/Rotada sonraki/)).toBeNull();
    await sec('Nereye', 'k:5');
    expect(screen.getByText('Rotada sonraki: Torna 1 (OP 30)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hedef yap' }));
    expect(secimDegeri('Nereye')).toBe('i:1');
  });

  it('sepet: istasyondaki malzeme getirenle gorunur; sonraki istasyona kontrol kutusundan onayla gider', async () => {
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    const liste = await isleriAc('Freze 2 sepeti');
    expect(within(liste).getByText(/Deneme Usta/)).toBeTruthy();
    expect(within(liste).getByText(/Deneme Depocu/)).toBeTruthy();
    expect(within(liste).getByText(/2 yolda/)).toBeTruthy();
    expect(within(liste).getAllByRole('button', { name: 'Etiket bas ve teslim et' })).toHaveLength(1);
    // 4489: teslim yeri ve adet katlıdır; kartta rotadaki sonraki yazar, düğme o yere tüm adedi sorar.
    expect(within(liste).getAllByText('Sonraki: Torna 1').length).toBeGreaterThan(0);
    expect(secimYok('Teslim yeri', within(liste))).toBeNull();
    fireEvent.click(within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      malzemeId: 901, miktar: '5.000', partiId: 4, statuId: 7, kaynak: { istasyonId: 2 }, hedef: { istasyonId: 1 },
    }));
  });

  // 4489: Elimdekiler sade düzen. Üç başlıklı bölüm, kartta ad, adet, durum ve tek eylem; ayrıntı katlı.
  const elimdekiler = async (yollar: Record<string, (govde: unknown) => Response> = {}, kutu: TeslimKutusuCevabi = KUTU_ISTASYONLU) => {
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET), ...yollar }, kutu);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    return { istekler, liste: await isleriAc('Freze 2 sepeti') };
  };
  const katliMi = (e: HTMLElement) => e.closest('details')?.open === false;

  it('4489 T1 ve 4843: süzgeçler sayılarıyla; gönderilecek satırlar iş iş; Başka yere teslim et ayrı pencerededir', async () => {
    await elimdekiler();
    expect(screen.getByRole('button', { name: 'Gönderilecek 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'İşlenecek 0' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Benden istenen/ })).toBeNull();
    expect(secimYok('Malzeme')).toBeNull();
    expect(screen.getByRole('button', { name: 'Başka yere teslim et' }).getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('4489 T1: depocuda Başka yere teslim et açık gelir (4475 emre/adıma teslim ana işidir)', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET) }, KUTU_ISTASYONLU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await isleriAc('Freze 2 sepeti');
    expect(katliMi(screen.getByLabelText(/Nereden/))).toBe(false);
  });

  it('4489 T2 ve T5: kartta ad, adet ve sonraki; statü, lot ve getiren katlı; rota dışı satırda düğme yok, neden yazılı', async () => {
    const { liste } = await elimdekiler();
    const kartlar = kartlari(liste);
    expect(within(kartlar[0]!).getByText('Deneme mil')).toBeTruthy();
    expect(within(kartlar[0]!).getByText('5')).toBeTruthy();
    expect(within(kartlar[0]!).getByText('Sonraki: Torna 1')).toBeTruthy();
    expect(katliMi(within(kartlar[0]!).getByText(/Deneme Usta/))).toBe(true);
    expect(katliMi(within(kartlar[0]!).getByText(/TP-4/))).toBe(true);
    expect(within(kartlar[1]!).queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
    expect(within(kartlar[1]!).getByText('Rota dışı: Başka yere teslim et ile gönderin.')).toBeTruthy();
    expect(katliMi(within(kartlar[1]!).getByText(/2 yolda/))).toBe(false);
  });

  it('4489 T4: Değiştir teslim yeri ve adedi açar, değişen adet ve yer gider; Vazgeç varsayılana döndürür', async () => {
    const { istekler, liste } = await elimdekiler({ 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    fireEvent.click(within(liste).getByRole('button', { name: 'Adet ya da yeri değiştir' }));
    const adet = within(liste).getByRole('textbox', { name: 'Teslim edilecek adet' });
    fireEvent.change(adet, { target: { value: '3' } });
    fireEvent.click(within(liste).getByRole('button', { name: 'Vazgeç' }));
    expect(within(liste).queryByRole('textbox', { name: 'Teslim edilecek adet' })).toBeNull();
    fireEvent.click(within(liste).getByRole('button', { name: 'Adet ya da yeri değiştir' }));
    expect((within(liste).getByRole('textbox', { name: 'Teslim edilecek adet' }) as HTMLInputElement).value).toBe('5');
    fireEvent.change(within(liste).getByRole('textbox', { name: 'Teslim edilecek adet' }), { target: { value: '3' } });
    fireEvent.click(within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ miktar: '3', hedef: { istasyonId: 1 } }));
  });

  it('4489 U1: Depo sepetim süzgeci sayı yazmaz ve istasyon sepetini göstermez', async () => {
    const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET), 'GET /stok/sepet': () => json(200, { satirlar: [] }) }, KUTU_ISTASYONLU, DEPO);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await isleriAc('Freze 2 sepeti');
    fireEvent.click(screen.getByRole('button', { name: 'Depo sepetim' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Freze 2 sepeti' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Depo sepetim' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('4489 S2: yer değiştirilip Vazgeç basılınca gönderim rotadaki sonraki yere gider', async () => {
    const { istekler, liste } = await elimdekiler({ 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    fireEvent.click(within(liste).getByRole('button', { name: 'Adet ya da yeri değiştir' }));
    await sec('Teslim yeri', 'k:5', within(liste));
    expect(secimDegeri('Teslim yeri', within(liste))).toBe('k:5');
    fireEvent.click(within(liste).getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ hedef: { istasyonId: 1 }, miktar: '5.000' }));
  });

  it('4489 S3 ve S9: üretim kökenli olmayan serbest satırda "burada işlenince gönderilir"; sonraki varken not Ayrıntı altında', async () => {
    const satir = SEPET.satirlar[0]!;
    const sepet: IstasyonSepetiCevabi = { ...SEPET, satirlar: [
      { ...satir, koken: 'teslim', malzemeId: 905, ad: 'Deneme girdi' },
      { ...satir, malzemeId: 906, ad: 'Deneme fasonlu', sonrakiYok: 'fason' },
    ] };
    const { liste } = await elimdekiler({ 'GET /stok/teslim-kutusu/sepet': () => json(200, sepet) });
    const fasonlu = kartiBul(liste, 'Deneme fasonlu');
    expect(within(liste).queryByText('Deneme girdi')).toBeNull();
    expect(within(fasonlu).getByText('Sonraki: Torna 1')).toBeTruthy();
    expect(katliMi(within(fasonlu).getByText('Sıradaki: fason. Parçayı istasyonun çıkış alanına bırakın; depo alacak.'))).toBe(true);
    // Depodan gelen girdi gönderilecekler arasında değil, işlenecekler arasındadır.
    fireEvent.click(screen.getByRole('button', { name: 'İşlenecek 1' }));
    const girdi = kartiBul(await isleriAc('Freze 2 sepeti'), 'Deneme girdi');
    expect(within(girdi).getByText('Sonraki: Torna 1 · burada işlenince gönderilir')).toBeTruthy();
    expect(within(girdi).queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
  });

  it('4489 ve 4475 D7: son adım kartında neden yazılı, depo seçimi baştan açık, Değiştir yok; seçilen depoya gider', async () => {
    const sonAdim = { ...SEPET.satirlar[0]!, sonraki: null, sonrakiYok: 'son-adim' as const };
    const kutu = { ...KUTU_ISTASYONLU, sonAdimYerleri: [{ konumId: 90, tur: 'sevkiyat' as const, kod: 'ORN-SVK', ad: 'Sevkiyat alanı', yer: 'ORN-B1 L2-M3' }, { konumId: 55, tur: 'zemin' as const, kod: 'ORN-ZEMIN-1', ad: 'Örnek zemin 1', yer: null }] };
    const { istekler, liste } = await elimdekiler({ 'GET /stok/teslim-kutusu/sepet': () => json(200, { ...SEPET, satirlar: [sonAdim] }), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) }, kutu);
    expect(within(liste).getByText('Rotanın son adımı: sevkiyat alanına ya da depoya teslim edin.')).toBeTruthy();
    expect(within(liste).queryByRole('button', { name: 'Adet ya da yeri değiştir' })).toBeNull();
    const dugme = within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    expect(dugme.disabled).toBe(true);
    await waitFor(() => expect(secimMetinleri('Teslim yeri', within(liste)).join('|')).toMatch(/ORN-ZEMIN-1/));
    await sec('Teslim yeri', 'k:55', within(liste));
    fireEvent.click(dugme);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yol === '/stok/teslimler/gonder')?.govde).toMatchObject({ hedef: { konumId: 55 } }));
  });

  it('4489 T10: kartta ve kontrol kutusunda çift dokunuş tek teslim yazar', async () => {
    const { istekler, liste } = await elimdekiler({ 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    const dugme = within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' });
    fireEvent.click(dugme);
    fireEvent.click(dugme);
    const onay = within(await kontrolKutusu()).getByRole('button', { name: 'Etiket bas ve teslim et' });
    fireEvent.click(onay);
    fireEvent.click(onay);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    expect(istekler.filter((i) => i.yol === '/stok/teslimler/gonder')).toHaveLength(1);
  });

  it('4489 T10: başarılı teslimden sonra aynı karttan ikinci teslim yeni kaynak kimliğiyle gider', async () => {
    const { istekler, liste } = await elimdekiler({ 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) });
    const gonderimler = () => istekler.filter((i) => i.yol === '/stok/teslimler/gonder').map((i) => (i.govde as { kaynakKimligi: string }).kaynakKimligi);
    const dugme = within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement;
    fireEvent.click(dugme);
    await onayla();
    await waitFor(() => expect(gonderimler()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    await waitFor(() => expect(dugme.disabled).toBe(false));
    fireEvent.click(dugme);
    await onayla();
    await waitFor(() => expect(gonderimler()).toHaveLength(2));
    expect(new Set(gonderimler()).size).toBe(2);
  });

  it('4489 T9 + 4562: konum değiştir yazısız simge; geri düğmesi yerine alt gezinme, seçili görünüm işaretli', async () => {
    await elimdekiler({}, { ...KUTU_ISTASYONLU, istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'T3', ad: 'Torna 3' }] });
    expect(screen.queryByRole('button', { name: 'Kameraya dön' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Değiştir' }).textContent).toBe('');
    const gezinme = screen.getByRole('navigation', { name: 'Okut görünümleri' });
    expect(within(gezinme).getByRole('button', { name: /^Elimdekiler/ }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(gezinme).getByRole('button', { name: 'Okut' }));
    expect(await screen.findByRole('textbox', { name: /Kod/ })).toBeTruthy();
  });

  it('sepet: gönderimin reçete dışı lotla açtığı refakat kaydı gönderene uyarıyla söylenir (4595 a)', async () => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN, acilanKartlar: [{ id: 82, etiket: 'UE-70-P2', uyari: 'Lot emrin reçetesinde yok.' }] }),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    const liste = await isleriAc('Freze 2 sepeti');
    fireEvent.click(within(liste).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    expect(await screen.findByText('Lot emrin reçetesinde yok. Refakat kaydı UE-70-P2 bu teslimle açıldı ve gidiyor.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('refakat-partileri'))).toBe(false);
  });

  // 2920 a: rotası belli satırlar tek dokunuşla sonraki istasyona; onay isteyen satır nedeniyle sepette kalır, rotasız satır gitmez.
  const ROTALI: IstasyonSepetiCevabi = {
    ...SEPET,
    satirlar: [
      { ...SEPET.satirlar[0]!, koken: 'uretim' },
      { ...SEPET.satirlar[0]!, koken: 'uretim', malzemeId: 903, kod: 'YM-3', ad: 'Deneme flans', partiId: 5, miktar: '2.000', sonraki: { istasyonId: 3, kod: 'T3', ad: 'Taşlama 3', opNo: 40 } },
      // Depodan gelen statüsüz girdi: sunucu sonraki istasyonu hesaplar ama toplu gönderime girmez.
      { ...SEPET.satirlar[0]!, koken: 'teslim', malzemeId: 904, kod: 'HM-4', ad: 'Deneme cubuk girdi', partiId: 6, statuId: null, sonraki: { istasyonId: 1, kod: 'T1', ad: 'Torna 1', opNo: 30 } },
      SEPET.satirlar[1]!,
    ],
  };

  // Satır düğmeleri aynı adı taşır; satır malzeme adından bulunur.
  const flansDugmesi = async () => within(kartiBul(await isleriAc('Freze 2 sepeti'), 'Deneme flans')).getByRole('button', { name: 'Etiket bas ve teslim et' });

  it('2920 a: rotaya gore gonder rotasi belli her satiri kendi sonraki istasyonuna ayri teslimle yollar; rotasiz satir gitmez', async () => {
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, ROTALI), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    await onayla();
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    const govdeler = istekler.filter((i) => i.yontem === 'POST').map((i) => i.govde as { malzemeId: number; hedef: unknown; kaynak: unknown; kaynakKimligi: string });
    expect(govdeler.map((g) => [g.malzemeId, g.hedef, g.kaynak])).toEqual([[901, { istasyonId: 1 }, { istasyonId: 2 }], [903, { istasyonId: 3 }, { istasyonId: 2 }]]);
    expect(new Set(govdeler.map((g) => g.kaynakKimligi)).size).toBe(2);
    expect(await screen.findByText(/2 satır rotadaki sonraki istasyona gönderildi/)).toBeTruthy();
  });

  it('4481 D2: rezerv payi satiri panelden de emriyle gider (tek ve rotaya gore); oteki satir emirsiz', async () => {
    const PAYLI: IstasyonSepetiCevabi = { ...ROTALI, satirlar: [{ ...ROTALI.satirlar[0]!, rezervPayi: true }, ROTALI.satirlar[1]!] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, PAYLI), 'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    const liste = await isleriAc('Freze 2 sepeti');
    const milSatiri = kartiBul(liste, 'Deneme mil');
    fireEvent.click(within(milSatiri).getByRole('button', { name: 'Etiket bas ve teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, uretimEmriId: 70 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    await onayla();
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(3));
    const toplu = istekler.filter((i) => i.yontem === 'POST').slice(1).map((i) => i.govde as { malzemeId: number; uretimEmriId?: number });
    expect(toplu.map((g) => [g.malzemeId, g.uretimEmriId])).toEqual([[901, 70], [903, undefined]]);
  });

  it('2920 a: onay isteyen satir sepette kalir ve nedeni kontrol kutusunda yazar; oteki satir gider (reddedilen)', async () => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, ROTALI),
      'POST /stok/teslimler/gonder': (g) => ((g as { malzemeId: number }).malzemeId === 903
        ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '1' } })
        : json(200, { teslim: GELEN })),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    await onayla();
    expect((await screen.findByRole('alert')).textContent).toBe('Onay istiyor; kendi kartından yapın.');
    expect(within(await kontrolKutusu()).getByRole('alert').closest('li')!.textContent).toContain('Deneme flans');
    expect(await screen.findByText(/1 satır rotadaki sonraki istasyona gönderildi/)).toBeTruthy();
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2);
  });

  it('2920 a: toplu gonderim surerken satir dugmeleri kapalidir; ayni satir ikinci kez gonderilemez (yasak)', async () => {
    let birak: (r: Response) => void = () => undefined;
    const bekleyen = new Promise<Response>((r) => { birak = r; });
    let ilk = true;
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, ROTALI),
      'POST /stok/teslimler/gonder': () => { if (!ilk) return json(200, { teslim: GELEN }); ilk = false; return bekleyen as unknown as Response; },
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    await onayla();
    const bolge = await isleriAc('Freze 2 sepeti');
    const satirDugmeleri = () => within(bolge).getAllByRole('button', { name: 'Etiket bas ve teslim et' }) as HTMLButtonElement[];
    await waitFor(() => expect(satirDugmeleri().every((d) => d.disabled)).toBe(true));
    fireEvent.click(await flansDugmesi());
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    birak(json(200, { teslim: GELEN }));
    await waitFor(() => expect(satirDugmeleri().some((d) => d.disabled)).toBe(false));
  });

  it('2920 a: kalan satir kendi kartindan onayla gonderilir ve sepetten duser', async () => {
    let sepet: IstasyonSepetiCevabi = ROTALI;
    ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, sepet),
      'POST /stok/teslimler/gonder': (g) => ((g as { malzemeId: number; eksiOnay?: boolean }).malzemeId === 903 && !(g as { eksiOnay?: boolean }).eksiOnay
        ? json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '1' } })
        : json(200, { teslim: GELEN })),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    sepet = { ...ROTALI, satirlar: ROTALI.satirlar.filter((x) => x.malzemeId !== 901) };
    fireEvent.click(await screen.findByRole('button', { name: 'Rotaya göre gönder (2 satır)' }));
    await onayla();
    expect((await screen.findByRole('alert')).textContent).toBe('Onay istiyor; kendi kartından yapın.');
    fireEvent.click(within(await kontrolKutusu()).getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    sepet = { ...ROTALI, satirlar: ROTALI.satirlar.filter((x) => x.malzemeId !== 901 && x.malzemeId !== 903) };
    fireEvent.click(await flansDugmesi());
    await onayla();
    fireEvent.click(await screen.findByRole('button', { name: 'Yine de yaz' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Freze 2 sepeti' })).queryByText('Deneme flans')).toBeNull());
  });

  it('2920 a: suzgec yalniz burada uretilen satiri alir; depodan gelen statusuz girdi, koken bilinmeyen ve teslimle gelen disarida (yasak)', () => {
    const uretim = { ...SEPET.satirlar[0]!, koken: 'uretim' as const };
    const statusuzUretim = { ...uretim, malzemeId: 905, statuId: null };
    const girdi = { ...uretim, malzemeId: 904, statuId: null, koken: 'teslim' as const };
    const kokensiz = { ...uretim, malzemeId: 906, koken: null };
    const eskiSurum = { ...uretim, malzemeId: 907, koken: undefined };
    const serbestYok = { ...uretim, malzemeId: 908, miktar: '0' };
    const rotasiz = { ...uretim, malzemeId: 909, sonraki: null, sonrakiYok: 'son-adim' as const };
    expect(rotadaGidenler([uretim, statusuzUretim, girdi, kokensiz, eskiSurum, serbestYok, rotasiz]).map((x) => x.malzemeId)).toEqual([901, 905]);
  });

  it('2920 a: gonderilecek satir yoksa (yalniz girdi ve rotasiz) toplu dugme cikmaz, istek gitmez', async () => {
    const istekler = ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, { ...ROTALI, satirlar: ROTALI.satirlar.slice(2) }) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await isleriAc('Freze 2 sepeti');
    expect(screen.queryByRole('button', { name: /Rotaya göre gönder/ })).toBeNull();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('2920 a: depodan gelen ya da kokeni bilinmeyen satirda tekli "Etiket bas ve teslim et" de cikmaz (yasak)', async () => {
    const bilinmeyen = { ...ROTALI.satirlar[0]!, koken: null, malzemeId: 905, kod: 'YM-5', ad: 'Deneme pul' };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, { ...ROTALI, satirlar: [...ROTALI.satirlar, bilinmeyen] }) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    const liste = await isleriAc('Freze 2 sepeti');
    const satir = (ad: string) => kartiBul(liste, ad);
    expect(within(satir('Deneme pul')).queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
    expect(within(satir('Deneme flans')).getByRole('button', { name: 'Etiket bas ve teslim et' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'İşlenecek 1' }));
    expect(within(kartiBul(await isleriAc('Freze 2 sepeti'), 'Deneme cubuk girdi')).queryByRole('button', { name: 'Etiket bas ve teslim et' })).toBeNull();
  });

  it('2920 a: rotasi belli tek satirda toplu dugme cikmaz, satir dugmesi yeter', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await isleriAc('Freze 2 sepeti');
    expect(screen.queryByRole('button', { name: /Rotaya göre gönder/ })).toBeNull();
  });

  it('2920 a: yoldaki teslimler Okut ilk ekraninda tek kartta; hepsini al gonderilen miktarla her birini ayri alir', async () => {
    const IKINCI: Teslim = { ...GELEN, id: 42, no: 'TS-000042', malzemeAd: 'Deneme flans', miktar: '1.000', surum: 2 };
    const istekler = ciz({ 'POST /stok/teslimler/41/teslim-al': () => json(200, { teslim: GELEN }), 'POST /stok/teslimler/42/teslim-al': () => json(200, { teslim: IKINCI }) },
      { ...KUTU, gelenler: [GELEN, IKINCI] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const kart = await screen.findByRole('region', { name: 'Sıradaki işler' });
    expect(within(kart).getByRole('button', { name: /^Malzeme geldi.*2$/ })).toBeTruthy();
    expect(within(kart).getByText(/Deneme mil · 3, Deneme flans · 1/)).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: 'Hepsini al (2)' }));
    await onayla('Hepsini al (2)');
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde])).toEqual([
      ['/stok/teslimler/41/teslim-al', { surum: 1, alinan: '3.000' }], ['/stok/teslimler/42/teslim-al', { surum: 2, alinan: '1.000' }],
    ]);
    expect(await screen.findByText('2 teslim alındı.')).toBeTruthy();
  });

  it('2920 a: ilk ekranda gorunmeyen teslimler de alinmadan once tek pencerede miktarlariyla gosterilir; vazgecilirse istek gitmez', async () => {
    const gelenler: Teslim[] = [1, 2, 3, 4, 5].map((n) => ({ ...GELEN, id: 40 + n, no: `TS-00004${String(n)}`, malzemeAd: `Deneme ${String(n)}`, miktar: `${String(n)}.000` }));
    const istekler = ciz({}, { ...KUTU, gelenler });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    const kart = await screen.findByRole('region', { name: 'Sıradaki işler' });
    expect(within(kart).getByText(/ve 3 teslim daha/)).toBeTruthy();
    fireEvent.click(within(kart).getByRole('button', { name: 'Hepsini al (5)' }));
    const pencere = await kontrolKutusu();
    expect(kontrolSatirlari(pencere)).toEqual([1, 2, 3, 4, 5].map((n) => [`Deneme ${String(n)}`, null, String(n), 'Torna 1 → Freze 2']));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('2920 a: yolda teslim yoksa kart cikmaz; satırın kendisi Bana gelen ekranini acar', async () => {
    ciz({}, { ...KUTU, gelenler: [] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    await screen.findByRole('navigation', { name: 'Okut görünümleri' });
    expect(screen.queryByRole('region', { name: 'Sıradaki işler' })).toBeNull();
    cleanup();
    ciz({});
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(within(await screen.findByRole('region', { name: 'Sıradaki işler' })).getByRole('button', { name: /^Malzeme geldi/ }));
    expect(await screen.findByRole('region', { name: 'Bana gelenler' })).toBeTruthy();
  });

  it('teslim al: onceki istasyonda bekleyen parca miktarla cekilir (kart #1289)', async () => {
    const gelecek: GelecekSepetCevabi = { satirlar: [{ ...SEPET.satirlar[0]!, sonraki: { istasyonId: 2, kod: 'F2', ad: 'Freze 2', opNo: 20 }, kaynak: { id: 1, kod: 'T1', ad: 'Torna 1' } }] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, gelecek),
      'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: { ...GELEN, durum: 'teslim' } }),
    }, { ...KUTU_ISTASYONLU, gelenler: [] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    const liste = await isleriAc('Bana gelenler');
    expect(within(liste).getByText(/← Torna 1/)).toBeTruthy();
    // 1338 a (madde 4): düğme tamamını sorar; eksik gelen "Eksik geldi" ile miktar girer.
    expect(within(liste).getByRole('button', { name: /^Teslim al, / })).toBeTruthy();
    fireEvent.click(within(liste).getByRole('button', { name: 'Eksik geldi' }));
    fireEvent.change(within(liste).getByLabelText('Alınan miktar'), { target: { value: '3' } });
    fireEvent.click(within(liste).getByRole('button', { name: 'Bu miktarı al' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({
      istasyonId: 2, kaynakIstasyonId: 1, malzemeId: 901, partiId: 4, statuId: 7, miktar: '3',
    }));
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/sepet/gelecek?istasyonId=2')).toBe(true);
  });

  it('5768: "Bu iş"in gelen kartında tek düğme durur; sayı düzeltme ve red ayrıntıdadır', async () => {
    const gelen: Teslim = { ...GELEN, id: 51, uretimEmriId: 70, takip: { t: ornekTakip({ no: null, istenen: null, bekleyen: '0', parcalar: [ornekParca({ id: 51 })] }) } };
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }) }, { ...KUTU_ISTASYONLU, gelenler: [gelen] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: null } }));
    const kart = within(await screen.findByRole('list', { name: 'Bu işe gelenler' })).getAllByRole('listitem').find((x) => x.classList.contains('tc-mty'))!;
    expect([...kart.querySelectorAll('.tc-mty-eylem button')].map((b) => b.textContent)).toEqual(['Teslim al']);
    fireEvent.click(within(kart).getByRole('button', { name: /ORN sac/ }));
    expect(await screen.findByRole('button', { name: 'Sayıyı düzelt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reddet' })).toBeTruthy();
  });

  it('5768: işin malzemesinin isteği kişinin takibindeyse yolu ve kimde olduğu yazar; takibinde değilse numarası ve durumu', async () => {
    const m = (malzemeId: number, no: string) => ({ malzemeId, kod: null, ad: `ORN malzeme ${no}`, birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [], istek: { id: malzemeId, no, durum: 'acik' as const } });
    const liste: IsMalzemeleriCevabi = { isler: [{ uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: false, kalanAdet: 10, malzemeler: [m(902, 'MI-1'), m(903, 'MI-2')] }] };
    ciz({
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste), 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }),
      'GET /stok/teslim-kutusu/takip': () => json(200, { satirlar: [{ ...ornekTakip({ no: 'MI-1', bekleyen: '0', parcalar: [ornekParca()] }), istasyonuma: true }], sinirda: false }),
    }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: null } }));
    const [izli, izsiz] = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem').filter((x) => x.classList.contains('tc-stok-is-kart'));
    const yol = await within(izli!).findByRole('list', { name: 'Nerede' });
    expect(within(yol).getAllByRole('listitem').find((x) => x.getAttribute('aria-current') === 'step')?.textContent).toContain('Yolda');
    expect(within(izli!).getByText(/ORN Depocu/)).toBeTruthy();
    expect(within(izli!).queryByText(/İstek MI-1/)).toBeNull();
    expect(within(izsiz!).queryByRole('list', { name: 'Nerede' })).toBeNull();
    expect(within(izsiz!).getByText('İstek MI-2 · Açık')).toBeTruthy();
  });

  it('teslim al: terminalden gelince isin malzemeleri "Bu is" bolumunde, eksik malzeme isaretlenir (kart #1289, 618)', async () => {
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: false, kalanAdet: 10,
      malzemeler: [
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: 'kg', birAdet: '2.500', gereken: '25.000', istasyonda: '0.000', eksik: true, tasinan: false,
          yerler: [{ konum: 'R-01', miktar: '40.000', konumId: 11, istasyonId: null, tur: 'raf_gozu', buEmrin: false }, { konum: 'T1', miktar: '5.000', konumId: 12, istasyonId: 1, tur: 'istasyon', buEmrin: false }], istek: { id: 3, no: 'IST-3', durum: 'acik' } },
        { malzemeId: 904, kod: 'HM-4', ad: 'Deneme boru', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [],
          istek: { id: 4, no: 'IST-4', durum: 'acik', yoldaTeslim: { id: 8, no: 'TS-000008' } } },
        { malzemeId: 903, kod: 'HM-3', ad: 'Deneme pul', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '12.000', eksik: false, tasinan: false, yerler: [], istek: null },
      ],
    }] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste), 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    const l = await screen.findByRole('list', { name: 'Bu işin malzemeleri' });
    expect(within(screen.getByRole('region', { name: 'Bu iş' })).getByText('Bu iş · UE-70')).toBeTruthy();
    // Aynı emir aşağıdaki listede yinelenmez.
    expect(await screen.findByText('Başka teslim almanızı bekleyen malzeme yok')).toBeTruthy();
    const [eksik, yolda, tamam] = within(l).getAllByRole('listitem');
    expect(eksik!.getAttribute('aria-current')).toBe('true');
    expect(within(eksik!).getByText(/UE-70 · OP 10/)).toBeTruthy();
    expect(within(eksik!).getByText(/R-01 · 40/)).toBeTruthy();
    expect(within(eksik!).getByLabelText('İstasyonda 0 kg, gereken 25 kg')).toBeTruthy();
    expect(within(tamam!).getByLabelText('İstasyonda 12, gereken 10')).toBeTruthy();
    expect(within(eksik!).getByText(/İstek IST-3 · Açık/)).toBeTruthy();
    // Akış A provası 2 Y2: depo "Yolda" gösterdiği isteği operatör de yolda görür.
    expect(within(yolda!).getByText('İstek IST-4 · Yolda · TS-000008')).toBeTruthy();
    expect(within(eksik!).queryByRole('button', { name: /Depodan iste/ })).toBeNull();
    expect(within(tamam!).queryByRole('group', { name: 'Malzemeyi iste' })).toBeNull();
    expect(within(eksik!).getByText('Eksik')).toBeTruthy();
    expect(tamam!.getAttribute('aria-current')).toBeNull();
    expect(within(tamam!).getByText('İstasyonda')).toBeTruthy();
    expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/is-malzemeleri?istasyonId=2')).toBe(true);
  });

  it('teslim al: emre elle verilen malzeme "Emre verildi" yazar, sayisi elde sayilir, yeniden istenmez; kismi verilende kalan istenir (4675)', async () => {
    const ortak = { birim: null, birAdet: '1.000', gereken: '104.000', istasyonda: '0.000', tasinan: false, yerler: [], istek: null };
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: false, kalanAdet: 104,
      malzemeler: [
        { ...ortak, malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', emreVerilen: '104.000', eksik: false },
        { ...ortak, malzemeId: 903, kod: 'HM-3', ad: 'Deneme pul', emreVerilen: '50.000', eksik: true },
      ],
    }] };
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    const [tam, kismi] = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem');
    expect(within(tam!).getByText('Emre verildi')).toBeTruthy();
    expect(within(tam!).queryByText('Eksik')).toBeNull();
    expect(within(tam!).queryByText('İstasyonda')).toBeNull();
    expect(within(tam!).getByLabelText('İstasyonda 0, emre verilen 104, gereken 104').textContent).toBe('104/104');
    expect(within(tam!).queryByRole('group', { name: 'Malzemeyi iste' })).toBeNull();
    expect(within(kismi!).getByText('Emre verilen 50')).toBeTruthy();
    expect(within(kismi!).getByText('Eksik')).toBeTruthy();
    expect(within(kismi!).getByRole('button', { name: 'Depodan iste' })).toBeTruthy();
  });

  it('4868: yolda gelen satirda yazar ve istenen sayidan duser; hepsi yoldaysa istenmez, baska istasyondan alinmaz', async () => {
    const ortak = { birim: 'adet', birAdet: '1.000', gereken: '40.000', istasyonda: '10.000', eksik: true, tasinan: false, istek: null,
      yerler: [{ konum: 'T1', miktar: '40.000', konumId: 12, istasyonId: 1, tur: 'istasyon' as const, buEmrin: true }] };
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: false, kalanAdet: 40,
      malzemeler: [{ ...ortak, malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', yolda: '15.000' }, { ...ortak, malzemeId: 903, kod: 'HM-3', ad: 'Deneme pul', yolda: '30.000' }],
    }] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste), 'POST /stok/teslim-kutusu/is-malzemeleri/iste': () => json(200, liste) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    const [kismi, tam] = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem');
    expect(within(tam!).getByText('Yolda 30 adet')).toBeTruthy();
    expect([within(tam!).queryByText('Yolda') !== null, within(tam!).queryByText('Eksik'), within(kismi!).queryByText('Eksik') !== null]).toEqual([true, null, true]);
    expect(within(tam!).queryByRole('group', { name: 'Malzemeyi iste' })).toBeNull();
    expect(within(kismi!).getByText('Yolda 15 adet')).toBeTruthy();
    fireEvent.click(within(kismi!).getByRole('button', { name: 'Depodan iste' }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Deneme cubuk', 'UE-70', '15 adet', 'Depo → Freze 2']]);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 902, beklenenMiktar: '15.000' }));
  });

  it('teslim al: onceki adimin parcasi hammadde kart adiyla degil "Onceki adimin parcasi" diye yazar (3987)', async () => {
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 20, adimAd: 'Son kontrol', calisiyor: false, kalanAdet: 10,
      malzemeler: [
        { malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: 'kg', birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: true,
          yerler: [{ konum: 'T1', miktar: '10.000', konumId: 12, istasyonId: 1, tur: 'istasyon', buEmrin: true }], istek: null },
        { malzemeId: 903, kod: 'HM-3', ad: 'Deneme pul', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '12.000', eksik: false, tasinan: false, yerler: [], istek: null },
      ],
    }] };
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    const [tasinan, girdi] = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem');
    expect(within(tasinan!).getByText('Önceki adımın parçası')).toBeTruthy();
    expect(within(tasinan!).getByText('Deneme cubuk')).toBeTruthy();
    expect(within(girdi!).getByText('Deneme pul')).toBeTruthy();
  });

  it('teslim al: eksik malzeme depodan istenir ya da rotadaki istasyondan alinir (kart #1418)', async () => {
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 20, adimAd: 'Frezeleme', calisiyor: false, kalanAdet: 10,
      malzemeler: [{ malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false,
        yerler: [{ konum: 'R-01', miktar: '40.000', konumId: 11, istasyonId: null, tur: 'raf_gozu', buEmrin: false }, { konum: 'T1', miktar: '5.000', konumId: 12, istasyonId: 1, tur: 'istasyon', buEmrin: true },
          { konum: 'T1', miktar: '2.000', konumId: 12, istasyonId: 1, tur: 'istasyon', buEmrin: false }], istek: null }],
    }] };
    const istekler = ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste), 'POST /stok/teslim-kutusu/is-malzemeleri/iste': () => json(200, { ...liste, acilanKartlar: [{ id: 81, etiket: 'UE-70-P1' }] }) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    const satir = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem')[0]!;
    expect(within(satir).getByText(/R-01 · 40.*T1 · 5.*T1 · 2/)).toBeTruthy();
    expect(within(satir).getByRole('button', { name: /T1 istasyonundan al · emirsiz/ })).toBeTruthy();
    fireEvent.click(within(satir).getByRole('button', { name: /T1 istasyonundan al · bu emrin/ }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Deneme cubuk', 'UE-70', '5', 'T1 → Freze 2']]);
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ istasyonId: 2, uretimEmriId: 70, opNo: 20, malzemeId: 902, kaynakKonumId: 12, buEmrin: true, beklenenMiktar: '5.000' }));
    // 4595 a: almayla açılan uyarısız kart söylenmez (kayıt arka plandadır); kart okuması yapılmaz.
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1));
    expect(screen.queryByText(/Refakat kayd/)).toBeNull();
    expect(istekler.some((i) => i.yol.includes('refakat-partileri'))).toBe(false);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    fireEvent.click(within(satir).getByRole('button', { name: /Depodan iste/ }));
    expect(kontrolSatirlari(await kontrolKutusu())).toEqual([['Deneme cubuk', 'UE-70', '10', 'Depo → Freze 2']]);
    await onayla();
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')[1]?.govde).toMatchObject({ malzemeId: 902, kaynakKonumId: 11, beklenenMiktar: '10.000' }));
    expect(await screen.findByText('Malzeme istendi.')).toBeTruthy();
  });

  it('teslim al: onceki adimin parcasi depodan istenmez; dugme yerine ne olacagi yazar (3059)', async () => {
    const satiri = (yerler: IsMalzemeleriCevabi['isler'][number]['malzemeler'][number]['yerler']): IsMalzemeleriCevabi => ({ isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 20, adimAd: 'Frezeleme', calisiyor: false, kalanAdet: 10,
      malzemeler: [{ malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: 'kg', birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: true, yerler, istek: null }],
    }] });
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, satiri([])) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    let satir = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem')[0]!;
    expect(within(satir).getByText("Önceki adımdan gelir; önceki istasyon bitirince Bana gelen'de görünür")).toBeTruthy();
    expect(within(satir).queryByText('Başka yerde yok')).toBeNull();
    expect(within(satir).queryByRole('button', { name: /Depodan iste/ })).toBeNull();
    cleanup();
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, satiri([{ konum: 'T1', miktar: '5.000', konumId: 12, istasyonId: 1, tur: 'istasyon', buEmrin: true }])) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    satir = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem')[0]!;
    expect(within(satir).getByRole('button', { name: /T1 istasyonundan al · bu emrin/ })).toBeTruthy();
    expect(within(satir).queryByRole('button', { name: /Depodan iste/ })).toBeNull();
    // 3919: fasondan dönen parça mal kabuldeyse oradan alınır; istek açılmaz, kaynak mal kabul yeridir.
    cleanup();
    const istekler = ciz({
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, satiri([{ konum: 'KABUL', miktar: '4.000', konumId: 15, istasyonId: null, tur: 'kabul', buEmrin: true }])),
      'POST /stok/teslim-kutusu/is-malzemeleri/iste': () => json(200, { ...satiri([]), acilanKartlar: [] }),
    }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    satir = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem')[0]!;
    expect(within(satir).queryByRole('button', { name: /Depodan iste/ })).toBeNull();
    fireEvent.click(within(satir).getByRole('button', { name: 'KABUL yerinden al' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 902, kaynakKonumId: 15, buEmrin: null }));
    expect(await screen.findByText('Malzeme teslim alındı.')).toBeTruthy();
    expect(screen.queryByText('Malzeme istendi.')).toBeNull();
    // 3941: raftaki önceki adım parçası için alma düğmesi yok (sunucu yalnız mal kabulden alır); yer metinde görünür.
    cleanup();
    ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, satiri([{ konum: 'R-01', miktar: '4.000', konumId: 11, istasyonId: null, tur: 'raf_gozu', buEmrin: true }])) }, { ...KUTU_ISTASYONLU, gelenler: [] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: 902 } }));
    satir = within(await screen.findByRole('list', { name: 'Bu işin malzemeleri' })).getAllByRole('listitem')[0]!;
    expect(within(satir).getByText(/R-01 · 4$/)).toBeTruthy();
    expect(within(satir).queryByRole('button', { name: /yerinden al|Depodan iste/ })).toBeNull();
  });

  it('sepet: elle sarf yok, sarf yalniz sayimdan duser (896 a)', async () => {
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET) }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    const satir = kartiBul(await isleriAc('Freze 2 sepeti'), 'Deneme cubuk');
    expect(within(satir).queryByRole('button', { name: 'Üretimde kullan' })).toBeNull();
    expect(within(satir).queryByLabelText('Kullanılan miktar')).toBeNull();
  });

  it('teslim et: satir secilince rotadaki sonraki istasyon hedefe yazilir; haritadan kare konumu secilir', async () => {
    const harita = { bina: { x0: 0, x1: 20, z0: 0, z1: 10 }, kareBoyu: 10 };
    ciz({ 'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET) }, { ...KUTU_ISTASYONLU, depoKonumlari: [{ id: 5, kod: 'KABUL', ad: 'Mal kabul' }, { id: 6, kod: 'D-B1', ad: null }], harita });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    await sec('Malzeme', '0');
    expect(secimDegeri('Nereye')).toBe('i:1');
    fireEvent.click(screen.getByRole('button', { name: 'Haritadan seç' }));
    expect((screen.getByRole('button', { name: /Kare A1, konum değil/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kare B1' }));
    expect(secimDegeri('Nereye')).toBe('k:6');
  });

  it('teslim et: nereye QR okutularak secilir; listede olmayan yer secilmez', async () => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, { tur: 'yer', yer: { konumId: 20, kod: 'IST-1', ad: 'Torna 1', tur: 'istasyon', istasyonId: 1 }, satirlar: [] }),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    const pencere = await screen.findByRole('dialog', { name: 'Başka yere teslim et' });
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'LOC-IST-1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bul' }));
    await waitFor(() => expect(secimDegeri('Nereye')).toBe('i:1'));
    expect(istekler.some((i) => i.yontem === 'GET' && i.yol === '/stok/teslim-kutusu/kod-coz?kod=LOC-IST-1')).toBe(true);
  });

  it('teslim et: okutulan yer gonderilebilecek hedeflerde yoksa soylenir, hedef degismez', async () => {
    ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, { tur: 'yer', yer: { konumId: 77, kod: 'R-9', ad: null, tur: 'raf_gozu', istasyonId: null }, satirlar: null }),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    const pencere = await screen.findByRole('dialog', { name: 'Başka yere teslim et' });
    await sec('Malzeme', '1');
    fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: 'LOC-R-9' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bul' }));
    expect(await within(pencere).findByText('R-9 buradan teslim edilebilecek yerlerde yok; listeden bir yer seçin.')).toBeTruthy();
    expect(secimDegeri('Nereye')).toBe('');
  });

  it('teslim al: istasyondaki kisinin imzali kodu QR olarak gorunur; kisiye gelen teslim aliciyla yazilir', async () => {
    ciz({}, { ...KUTU, istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }], buradakiIstasyonId: 2, gelenler: [{ ...GELEN, aliciAd: 'Deneme Operatör' }] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elden teslim için kodumu göster' }));
    expect(await screen.findByRole('img', { name: `QR: ${KISI_KODU}` })).toBeTruthy();
    expect(screen.getByText(/Teslim eden bu kodu okutunca malzeme hemen Freze 2 istasyonuna geçer/)).toBeTruthy();
    expect(screen.getByText('Alıcı: Deneme Operatör')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: /Kod \d+ saniye daha geçerli/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Büyük göster' }));
    const buyuk = await screen.findByRole('dialog', { name: 'Elden teslim için kodum' });
    expect(within(buyuk).getByRole('img', { name: `QR: ${KISI_KODU}` })).toBeTruthy();
  });

  it('618: kisi kodu kapali gelir, acilmadan istenmez; isin malzemeleri koddan once gelir', async () => {
    const istekler = ciz({ 'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, { isler: [] }), 'GET /stok/teslim-kutusu/sepet/gelecek': () => json(200, { satirlar: [] }) }, { ...KUTU, buradakiIstasyonId: 2, gelenler: [] });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    const ac = await screen.findByRole('button', { name: 'Elden teslim için kodumu göster' });
    const baslik = await screen.findByRole('region', { name: 'Bana gelenler' });
    expect(baslik.compareDocumentPosition(ac) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/kisi-kodu'))).toBe(false);
  });

  it('618: Bu is bolumu yalniz o emrin gelenini alir, durumu rozetle soyler; Parcayi gonder Elimdekiler ekranina gecer', async () => {
    const bununki: Teslim = { ...GELEN, id: 51, no: 'TS-000051', malzemeAd: 'Bu emrin cubugu', uretimEmriId: 70 };
    const liste: IsMalzemeleriCevabi = { isler: [{
      uretimEmriId: 70, emirNo: 'UE-70', opNo: 10, adimAd: 'Tornalama', calisiyor: true, kalanAdet: 10,
      malzemeler: [{ malzemeId: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: null, birAdet: '1.000', gereken: '10.000', istasyonda: '0.000', eksik: true, tasinan: false, yerler: [], istek: null }],
    }] };
    const istekler = ciz({
      'GET /stok/teslim-kutusu/is-malzemeleri': () => json(200, liste),
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'POST /stok/teslimler/51/teslim-al': () => json(200, { teslim: { ...bununki, durum: 'teslim' } }),
    }, { ...KUTU_ISTASYONLU, gelenler: [GELEN, bununki] });
    window.dispatchEvent(new CustomEvent(MALZEME_TESLIM_AC, { detail: { istasyonId: 2, uretimEmriId: 70, malzemeId: null } }));
    const buIs = await screen.findByRole('region', { name: 'Bu iş' });
    expect(await within(buIs).findByText('Gelen 1')).toBeTruthy();
    const gelenler = within(buIs).getByRole('list', { name: 'Bu işe gelenler' });
    expect(within(gelenler).getByText(/Bu emrin cubugu/)).toBeTruthy();
    expect(within(gelenler).queryByText(/Deneme mil/)).toBeNull();
    // Öteki gelen aşağıda kalır.
    expect(screen.getByText(/Deneme mil/)).toBeTruthy();
    fireEvent.click(within(gelenler).getByRole('button', { name: 'Teslim al, 3' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.yol).toBe('/stok/teslimler/51/teslim-al'));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull());
    fireEvent.click(within(buIs).getByRole('button', { name: 'Parçayı gönder' }));
    expect(await screen.findByRole('dialog', { name: /^Elimdekiler/ })).toBeTruthy();
  });

  describe('Elimdekiler paneldeki istasyonun sepeti (4481 D3)', () => {
    const IKI_ISTASYON: TeslimKutusuCevabi = { ...KUTU, gelenler: [], istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'T3', ad: 'Torna 3' }], buradakiIstasyonId: null };
    const TORNA_SEPETI: IstasyonSepetiCevabi = { ...SEPET, istasyon: { id: 3, kod: 'T3', ad: 'Torna 3' } };
    const yollar = {
      'GET /stok/teslim-kutusu/sepet?istasyonId=2': () => json(200, { istasyon: { id: 2, kod: 'F2', ad: 'Freze 2' }, emirler: [], satirlar: [] }),
      'GET /stok/teslim-kutusu/sepet?istasyonId=3': () => json(200, TORNA_SEPETI),
    };
    afterEach(() => { localStorage.clear(); });

    it('secim yoksa ilk istasyon sessizce secilmez; dolu oteki istasyon sayisiyla gosterilir, secilince baslik onun adini yazar', async () => {
      ciz(yollar, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByText('Önce konumu seçin.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Elimdekiler · İstasyon seçin' })).toBeTruthy();
      // Freze 2 boş, yalnız Torna 3 sayısıyla çıkar.
      fireEvent.click(await screen.findByRole('button', { name: 'Torna 3 (2)' }));
      expect(screen.queryByRole('button', { name: /^Freze 2 \(/ })).toBeNull();
      fireEvent.click(await screen.findByRole('button', { name: 'Elimdekiler · Torna 3, 2' }));
      expect(await screen.findByRole('dialog', { name: 'Elimdekiler · Torna 3' })).toBeTruthy();
      expect(JSON.parse(localStorage.getItem('coremes.okut.konum') ?? '{}')).toEqual({ 9: 3 });
    });

    it('kalabalik kapsamda (6dan cok istasyon) oteki sepetler okunmaz; yalniz secili istasyonun sepeti istenir', async () => {
      const yedi = Array.from({ length: 7 }, (_, n) => ({ id: n + 2, kod: `I${n + 2}`, ad: `Istasyon ${n + 2}` }));
      const istekler = ciz({ ...yollar, 'GET /stok/teslim-kutusu/sepet': () => json(200, TORNA_SEPETI) }, { ...IKI_ISTASYON, istasyonlar: yedi, buradakiIstasyonId: 3 });
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByRole('button', { name: /^Elimdekiler · Istasyon 3, 2$/ })).toBeTruthy();
      expect(screen.queryByText('Başka istasyonunuzda da malzeme var:')).toBeNull();
      expect([...new Set(istekler.filter((i) => i.yol.startsWith('/stok/teslim-kutusu/sepet?')).map((i) => i.yol))]).toEqual(['/stok/teslim-kutusu/sepet?istasyonId=3']);
    });

    // 4653: bulunduğum istasyon terminalden, sunucunun buradaki istasyonundan (açık iş, tek atama, tek istasyon) ya da son seçimden gelir.
    it('4653: terminalde istasyon açıkken Okut o istasyonla açılır, seçim sorulmaz; terminal kapanınca bilgi silinir', async () => {
      const { unmount } = renderHook(() => useTerminalIstasyonu('T3'));
      ciz(yollar, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByRole('button', { name: 'Elimdekiler · Torna 3, 2' })).toBeTruthy();
      expect(screen.queryByText('Önce konumu seçin.')).toBeNull();
      expect(screen.getByText('Torna 3', { selector: 'strong' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Değiştir' })).toBeTruthy();
      unmount();
      cleanup();
      ciz(yollar, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByText('Önce konumu seçin.')).toBeTruthy();
    });

    it('4653: terminalle açılan panelde Gelen ve Elimde seçili istasyonu sorar (sunucu istasyon bilmese de)', async () => {
      const { unmount } = renderHook(() => useTerminalIstasyonu('T3'));
      const istekler = ciz({ ...yollar, 'GET /stok/teslim-kutusu/sepet/gelecek?istasyonId=3': () => json(200, { satirlar: [] }) }, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByRole('button', { name: 'Elimdekiler · Torna 3, 2' })).toBeTruthy();
      await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/sepet/gelecek?istasyonId=3')).toBe(true));
      expect(istekler.some((i) => i.yol === '/stok/teslim-kutusu/sepet?istasyonId=3')).toBe(true);
      unmount();
    });

    it('4653: terminal istasyonu kişinin kapsamında değilse kullanılmaz; sunucunun bulduğu istasyon gelir', async () => {
      const { unmount } = renderHook(() => useTerminalIstasyonu('X9'));
      ciz(yollar, { ...IKI_ISTASYON, buradakiIstasyonId: 3 });
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByRole('button', { name: 'Elimdekiler · Torna 3, 2' })).toBeTruthy();
      unmount();
    });

    it('4653: atanmış istasyonlar seçim listesinde önce gelir; depocunun Depo seçimi atamayla ezilmez', async () => {
      const UC: TeslimKutusuCevabi = { ...IKI_ISTASYON, istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'T3', ad: 'Torna 3' }, { id: 4, kod: 'T4', ad: 'Torna 4' }], atananIstasyonIdler: [4, 3] };
      ciz({ ...yollar, 'GET /stok/teslim-kutusu/sepet?istasyonId=4': () => json(200, { istasyon: { id: 4, kod: 'T4', ad: 'Torna 4' }, emirler: [], satirlar: [] }) }, UC);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByText('Önce konumu seçin.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Konumu seçin' }));
      await secimDugmesiBekle('Konum');
      expect(secimSecenekleri('Konum')).toEqual(['3', '4', '2']);
      expect(secimMetinleri('Konum')[0]).toMatch(/^İstasyonlarım/);
      expect(secimMetinleri('Konum')[2]).toMatch(/^Öteki istasyonlar/);
      cleanup();
      const DEPO: Kullanici = { id: 11, ad: 'Deneme Depo', islemler: ['stok.istek', 'stok.transfer'] };
      localStorage.setItem('coremes.okut.konum', JSON.stringify({ 11: 0 }));
      ciz(yollar, { ...IKI_ISTASYON, buradakiIstasyonId: 3, atananIstasyonIdler: [3] }, DEPO);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByText('Depo', { selector: 'strong' })).toBeTruthy();
    });

    it('secim yoksa son calisilan istasyon acilir; oteki bos istasyon gosterilmez', async () => {
      localStorage.setItem('coremes.okut.konum', JSON.stringify({ 9: 3 }));
      ciz(yollar, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      expect(await screen.findByRole('button', { name: 'Elimdekiler · Torna 3, 2' })).toBeTruthy();
      expect(screen.queryByText('Önce konumu seçin.')).toBeNull();
      await waitFor(() => expect(screen.queryByText('Başka istasyonunuzda da malzeme var:')).toBeNull());
    });

    it('istasyon secilmeden acilan Elimdekiler bos sepet metnini verir, hicbir istasyonun sepetini gostermez', async () => {
      ciz(yollar, IKI_ISTASYON);
      fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Elimdekiler · İstasyon seçin' }));
      expect(await screen.findByRole('dialog', { name: 'Elimdekiler' })).toBeTruthy();
      expect(screen.getByText('İstasyon seçin: Elimdekiler seçili istasyonun sepetidir.')).toBeTruthy();
      expect(screen.queryByText(/Deneme mil/)).toBeNull();
    });
  });

  it('teslim al (537 a): istasyonda olmayan kisiye QR yerine etiket okutma yolu gosterilir, kod istenmez', async () => {
    const istekler = ciz({}, KUTU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Bana gelen/ }));
    expect(await screen.findByText(/İstasyonda açık oturumunuz yok/)).toBeTruthy();
    expect(screen.queryByRole('img', { name: /^QR:/ })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/stok/teslim-kutusu/kisi-kodu'))).toBe(false);
  });

  it('teslim et: kisinin kodu okutulunca hedef kisinin istasyonu olur, gonderim kodu tasir; hedef degisince kisi duser', async () => {
    const istekler = ciz({
      'GET /stok/teslim-kutusu/sepet': () => json(200, SEPET),
      'GET /stok/teslim-kutusu/kod-coz': () => json(200, { tur: 'kisi', kod: KISI_KODU, kisi: { id: 9, ad: 'Deneme Alıcı' }, istasyon: { id: 1, kod: 'T1', ad: 'Torna 1' } }),
      'POST /stok/teslimler/gonder': () => json(200, { teslim: GELEN }),
    }, KUTU_ISTASYONLU);
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Elimdekiler/ }));
    await baskaYereAc();
    await sec('Malzeme', '1');
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2' } });
    const pencere = screen.getByRole('dialog', { name: 'Başka yere teslim et' });
    const kisiOkut = () => { fireEvent.change(within(pencere).getByLabelText(/Kod/), { target: { value: KISI_KODU } }); fireEvent.click(within(pencere).getByRole('button', { name: 'Bul' })); };
    kisiOkut();
    await waitFor(() => expect(secimDegeri('Nereye')).toBe('i:1'));
    await sec('Nereye', 'k:5');
    expect(screen.queryByText(/Alıcı: Deneme Alıcı/)).toBeNull();
    kisiOkut();
    await waitFor(() => expect(secimDegeri('Nereye')).toBe('i:1'));
    expect(screen.getByText('Alıcı: Deneme Alıcı. Teslim edince hemen kapanır; alıcı vardiya sonuna kadar itiraz edebilir.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Teslim et' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ hedef: { istasyonId: 1 }, aliciKodu: KISI_KODU }));
  });

  it('malzeme iste: secilince liste kapanir, yalniz secilen kalir; Degistir listeyi geri acar', async () => {
    const malzemeler: IstekMalzemeleriCevabi = { malzemeler: [
      { id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg', kullanilabilir: '0', statuler: [] },
      { id: 902, kod: 'HM-2', ad: 'Deneme cubuk', birim: 'kg', kullanilabilir: '5', statuler: [] },
    ] };
    ciz({ 'GET /stok/istek-malzemeleri': () => json(200, malzemeler) });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Malzeme iste/ }));
    fireEvent.change(await screen.findByLabelText('Malzeme ara'), { target: { value: 'deneme' } });
    fireEvent.click(await screen.findByRole('button', { name: /Deneme sac/ }));
    expect(screen.queryByRole('button', { name: /Deneme cubuk/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Değiştir' }));
    expect(await screen.findByRole('button', { name: /Deneme cubuk/ })).toBeTruthy();
  });

  it('malzeme iste: katalogdan secilir, stokta yoksa soylenir, istasyonsuz istek kisiye acilir', async () => {
    const malzemeler: IstekMalzemeleriCevabi = {
      malzemeler: [{ id: 901, kod: 'HM-1', ad: 'Deneme sac', birim: 'kg', kullanilabilir: '0', statuler: [] }],
    };
    const istekler = ciz({
      'GET /stok/istek-malzemeleri': () => json(200, malzemeler),
      'POST /stok/malzeme-istekleri/ac': () => json(200, {}),
    // 1338 a: teslim yeri paneldeki istasyondur; istasyonu olmayan kişinin isteği kendisine açılır.
    }, { ...KUTU, istasyonlar: [], buradakiIstasyonId: null });
    fireEvent.click(await screen.findByRole('button', { name: /^Okut(,|$)/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Malzeme iste/ }));
    fireEvent.change(screen.getByLabelText('Malzeme ara'), { target: { value: 'sac' } });
    fireEvent.click(await screen.findByRole('button', { name: /Deneme sac/ }));
    expect(screen.getByRole('alert').textContent).toContain('Stokta yok');
    expect(screen.getByText('Teslim yeri: Bana (istasyonsuz)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'İste' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 901, miktar: '4', istasyonId: null, not: null }));
  });

  // 4646 D2 (kart a, madde 2-3): terminal rotasındaki adımdan açılınca girdi seçili, teslim yeri adımın istasyonu; adet parça sayısı,
  // miktar = adet x bir adetlik (görünür, elle değişir). Adet tutuyorsa nota "N adet için" yazılır; miktar elle değişince yazılmaz.
  it('4646: rotadan Malzeme iste adimin girdisi ve istasyonuyla, adet miktara cevrilir', async () => {
    const malzemeler: IstekMalzemeleriCevabi = { malzemeler: [{ id: 904, kod: 'HM-4', ad: 'Deneme cubuk', birim: 'kg', kullanilabilir: '50', statuler: [] }] };
    const istekler = ciz({
      'GET /stok/istek-malzemeleri': () => json(200, malzemeler),
      'POST /stok/malzeme-istekleri/ac': () => json(200, {}),
    }, { ...KUTU, istasyonlar: [{ id: 2, kod: 'F2', ad: 'Freze 2' }, { id: 3, kod: 'T3', ad: 'Torna 3' }] });
    paneliAc({ sekme: 'iste', iste: { malzemeId: 904, kod: 'HM-4', istasyonId: 3, birAdet: '0.500', birim: 'kg', adet: 7, etiket: 'ORN-UE-1 · OP 30' } });
    expect(await screen.findByLabelText('Adet')).toBeTruthy();
    expect((screen.getByLabelText('Adet') as HTMLInputElement).value).toBe('7');
    expect((screen.getByLabelText(/Miktar/) as HTMLInputElement).value).toBe('3,5');
    expect(screen.getByText('Teslim yeri: Torna 3')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Adet'), { target: { value: '12' } });
    expect((screen.getByLabelText(/Miktar/) as HTMLInputElement).value).toBe('6');
    fireEvent.click(screen.getByRole('button', { name: 'İste' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 904, miktar: '6', istasyonId: 3, not: '12 adet için (ORN-UE-1 · OP 30)' }));
  });

  it('4646: miktar elle degisince nota adet yazilmaz; baska malzeme secilince Adet alani yok', async () => {
    const malzemeler: IstekMalzemeleriCevabi = { malzemeler: [
      { id: 904, kod: 'HM-4', ad: 'Deneme cubuk', birim: 'kg', kullanilabilir: '50', statuler: [] },
      { id: 905, kod: 'HM-45', ad: 'Deneme boru', birim: 'm', kullanilabilir: '50', statuler: [] },
    ] };
    const istekler = ciz({
      'GET /stok/istek-malzemeleri': () => json(200, malzemeler),
      'POST /stok/malzeme-istekleri/ac': () => json(200, {}),
    });
    paneliAc({ sekme: 'iste', iste: { malzemeId: 904, kod: 'HM-4', istasyonId: 2, birAdet: '0.500', birim: 'kg', adet: null, etiket: 'ORN-UE-1 · OP 30' } });
    expect(((await screen.findByLabelText('Adet')) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Miktar/) as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Adet'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText(/Miktar/), { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'İste' }));
    await onayla();
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ malzemeId: 904, miktar: '2.5', istasyonId: 2, not: null }));
    // İstek gidince seçim ve arama boşalır; başka malzeme seçilince Adet yoktur (bir adetliği bilinmez).
    fireEvent.change(await screen.findByLabelText('Malzeme ara'), { target: { value: 'deneme' } });
    fireEvent.click(await screen.findByRole('button', { name: /Deneme boru/ }));
    expect(await screen.findByLabelText(/Miktar/)).toBeTruthy();
    expect(screen.queryByLabelText('Adet')).toBeNull();
  });
});
