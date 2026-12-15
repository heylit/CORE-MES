import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AcikSiparisSatiri, HareketlerCevabi, IsKutusuCevabi, MalzemeIstegi } from '#paylasilan/sozlesme/stok.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EYLEM, inceleHedefi } from './Isler.tsx';
import { ISLER_BOS, islerCevabi, isSatiri } from './isler-ornek.ts';
import { DEPOCU, OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const BOS_KUTU = { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0 } satisfies IsKutusuCevabi;
const KABUL = isSatiri({ anahtar: 'siparis:7', tur: 'mal_kabul', no: 'SA-000007', ozet: 'ORN sac kabul', eylemler: [{ anahtar: 'kabul-et', kayitId: 7 }] });
const ISTEK = isSatiri({ anahtar: 'istek:5', tur: 'istek', no: 'MI-000005', ozet: 'ORN mil isteği', eylemler: [{ anahtar: 'teslim-et', kayitId: 5 }, { anahtar: 'incele', kayitId: 5 }] });
const tablo = () => screen.getByRole('table', { name: 'Bekleyen depo işleri' });

describe('Depo işleri tablosu (4470 D3, T9)', () => {
  it('tür çipi satırları süzer; çip yalnız işi olan türde çıkar', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL, ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const cipler = screen.getByRole('group', { name: 'İş türü' });
    expect(within(cipler).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tümü (2)', 'Mal kabul (1)', 'Malzeme isteği (1)']);
    fireEvent.click(within(cipler).getByRole('button', { name: /Malzeme isteği/ }));
    await waitFor(() => expect(within(tablo()).queryByText('ORN sac kabul')).toBeNull());
    expect(within(tablo()).getByText('ORN mil isteği')).toBeTruthy();
  });
  it('eylem düğmesi metinlidir; satırda sunucunun verdiği eylemler durur, hedefi olmayan eylem düğme çizmez', async () => {
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL, ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('ORN sac kabul');
    const t = tablo();
    expect(within(t).getAllByRole('button').map((b) => b.textContent)).toEqual(['Kabul et', 'Teslim et']);
  });
  it('Kabul et mal kabul penceresini bu sayfada açar; kapatınca pencere gider ve liste tazelenir (409 sonrası bayat kalmaz)', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Kabul et' }));
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mal kabul' })).toBeNull());
    expect(screen.getByText('ORN sac kabul')).toBeTruthy();
    await waitFor(() => expect(istekler.filter((i) => i.yol === '/stok/isler')).toHaveLength(2));
  });
  it('S13: pencere kapanınca satırın seçimi adreste kalmaz; üstteki Mal kabul boş açılır', async () => {
    const SATIR7: AcikSiparisSatiri = { id: 7, siparisNo: 'ORN-SA-7', talepNo: 'ORN-ST-7', tedarikciAdi: 'Deneme Tedarik', malzemeId: 901, malzemeTur: null, kalemAdi: 'Deneme kalem 7',
      miktar: '10', kalanMiktar: '10', birim: 'adet', beklenenTeslim: null, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([KABUL])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/acik-siparis-satirlari': () => json(200, { satirlar: [SATIR7] }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Kabul et' }));
    const p = await screen.findByRole('dialog', { name: 'Mal kabul' });
    // Sipariş satırına bağlı kalem "Bağı kaldır" taşır; boş mal kabulde yoktur.
    expect(await within(p).findByRole('button', { name: 'Bağı kaldır' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Mal kabul' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /^Mal kabul$/ }));
    const bos = await screen.findByRole('dialog', { name: 'Mal kabul' });
    // Açık sipariş satırları yüklendikten sonra (boş pencere de listeler) bağlı kalem çıkmamalı.
    await within(bos).findAllByText(/ORN-SA-7/);
    expect(within(bos).queryByRole('button', { name: 'Bağı kaldır' })).toBeNull();
  });
  it('S20: istasyonsuz (kişiye) istekte Teslim et kişiye teslim penceresini açar', async () => {
    const KISIYE: MalzemeIstegi = { id: 5, no: 'MI-000005', kaynakKimligi: 'k', malzemeId: 901, malzemeAd: 'Deneme sac', miktar: '3.000', karsilanan: null, istasyonId: null, istasyonAd: null,
      uretimEmriId: null, aciklama: null, durum: 'acik', acilis: '2026-10-14T08:00:00+03:00', guncelleme: '2026-10-14T08:00:00+03:00', kisiAd: 'Deneme Operatör', kapatanKisiAd: null, surum: 2,
      toplamaId: null, toplamaNo: null };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/malzeme-istekleri/5': () => json(200, { istek: KISIYE }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('dialog', { name: 'MI-000005 · kişiye teslim' })).toBeTruthy();
  });
  it('Teslim et isteği okuyup teslim penceresini açar', async () => {
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([ISTEK])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU),
      'GET /stok/malzeme-istekleri/5': () => json(404, { kod: 'BULUNAMADI', mesaj: 'İstek bulunamadı.' }) });
    ac('/stok');
    fireEvent.click(await within(await screen.findByRole('table', { name: 'Bekleyen depo işleri' })).findByRole('button', { name: 'Teslim et' }));
    expect(await screen.findByRole('dialog', { name: 'Malzeme isteği' })).toBeTruthy();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/malzeme-istekleri/5')).toBe(true));
  });
  it('bir kaynak okunamazsa söylenir, kalan işler gösterilir; hiç iş yoksa boş durum', async () => {
    sunucuKur(OKUYUCU, { 'GET /stok/isler': () => json(200, islerCevabi([], ['sevk'])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    expect((await screen.findByRole('alert')).textContent).toContain('Okunamadı: Sevk');
    expect(screen.getByText('Bekleyen depo işi yok.')).toBeTruthy();
  });
  it('özet satırında sayı belge no gibi yazılmaz, zamansız satırda "bekliyor" yok', async () => {
    const ozet = isSatiri({ anahtar: 'pano:kritik', tur: 'uyari', no: '4', ozet: '4 malzeme kritik seviyede', zaman: null, eylemler: [{ anahtar: 'incele', kayitId: null }] });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    const zamanli = { ...ISTEK, zaman: '2026-12-14T08:00:00Z' };
    sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, islerCevabi([zamanli, ozet])), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU) });
    ac('/stok');
    await screen.findByText('4 malzeme kritik seviyede');
    expect(within(tablo()).queryByText('4', { exact: true })).toBeNull();
    expect(within(tablo()).getByText('MI-000005')).toBeTruthy();
    expect(within(tablo()).getAllByText(/bekliyor$/).map((e) => e.textContent)).toEqual(['2 sa bekliyor']);
    expect(within(tablo()).getByRole('button', { name: 'Aç' })).toBeTruthy();
  });
  it('yazma komutları stok anahtarlarını tazeler: iş listesi o anahtarın altındadır', () => {
    expect(anahtarlar.liste('isler', {}).slice(0, 1)).toEqual([...anahtarlar.hepsi]);
  });
  it('eylem hedefleri: satır eylemi var olan pencereye ya da kaydın sayfasına götürür', () => {
    const s = (anahtar: string) => isSatiri({ anahtar });
    expect(EYLEM['kabul-et'].hedef(s('siparis:7'), 7)).toEqual({ pencere: 'mal-kabul', ek: { kabulSatiri: '7' } });
    expect(EYLEM['kabul-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'mal-kabul', ek: { sevkKalemi: '41' } });
    expect(EYLEM['sevk-et'].hedef(s('sevk:41'), null)).toEqual({ pencere: 'sevk' });
    expect(EYLEM['transfer-et'].hedef(s('toplama:3'), 3)).toEqual({ pencere: 'transfer' });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), 5)).toEqual({ pencere: 'teslim', ek: { istek: '5' } });
    expect(EYLEM['teslim-et'].hedef(s('istek:5'), null)).toBeNull();
    expect(EYLEM.say.hedef(s('sayim:2'), 2)).toEqual({ yol: '/stok/okut?kip=say' });
    expect([
      inceleHedefi(s('toplama:3'), 3), inceleHedefi(s('teslim:9'), 9), inceleHedefi(s('sayim-farki:1'), 1), inceleHedefi(s('defter:1'), 1),
      inceleHedefi(s('pano:eksi'), null), inceleHedefi(s('pano:logo-farki'), null), inceleHedefi(s('pano:logo-hatasi'), null), inceleHedefi(s('pano:fasonda-eksik'), null),
      inceleHedefi(s('siparis:7'), 7),
    ]).toEqual([
      { yol: '/stok/hazirlik/3' }, { panel: { sekme: 'al' } }, { pencere: 'sayim', ek: { sekme: 'onay' } }, { yol: '/stok/malzemeler?gorunum=defter' },
      { yol: '/stok/malzemeler?durum=eksi' }, { pencere: 'mal-kabul', ek: { sekme: 'yapilanlar', logoDurumu: 'fark_var' } }, { yol: '/stok/malzeme-fisleri?logoDurumu=hata' }, { yol: '/stok/depo?bolum=fason' },
      null,
    ]);
  });
});

describe('Yapılanlar (4470 D3, T10)', () => {
  it('hareket türü çipi sunucuda süzer; boşsa söyler', async () => {
    const bos: HareketlerCevabi = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
    const istekler = sunucuKur(DEPOCU, { 'GET /stok/isler': () => json(200, ISLER_BOS), 'GET /stok/is-kutusu': () => json(200, BOS_KUTU), 'GET /stok/hareketler': () => json(200, bos) });
    ac('/stok?bolum=yapilanlar');
    expect(await screen.findByText('Bu türde hareket yok.')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Hareket türü' })).getByRole('button', { name: 'Taşıma' }));
    await waitFor(() => expect(istekler.map((i) => i.yol)).toContain('/stok/hareketler?sayfaBoyu=50&tur=transfer'));
    expect(istekler.filter((i) => i.yol.startsWith('/stok/hareketler')).map((i) => i.yol)[0]).toBe('/stok/hareketler?sayfaBoyu=50');
  });
});
