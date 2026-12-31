import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { MalKabulTaslagiCevabi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import type { AcikSiparisSatiri, AcikSiparisSatirlariCevabi, DepoSevkCevabi, EmirTamamlamaCevabi, FasonIsleriCevabi, KonumlarCevabi, MalKabullerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { sorguIstemcisi } from '../../ortak/veri/sorgu-istemcisi.ts';
import { MalKabul, bosSatir, doldurulanlariEkle } from './MalKabul.tsx';
import { DEPOCU, json, sunucuKur, type Istek } from './test-ortak.tsx';

// 4820 D1: İşler'den, sevkten, fasondan ya da emirden gelen kalem forma bir kez dolar. Veriler uydurmadır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const siparis = (d: Partial<AcikSiparisSatiri> = {}): AcikSiparisSatiri => ({
  id: 41, siparisNo: 'ORN-SIP-41', talepNo: 'ORN-TLP-41', tedarikciAdi: 'Örnek Tedarikçi', malzemeId: null, malzemeTur: 'hammadde', kalemAdi: 'Deneme sac', miktar: '7', kalanMiktar: '7', birim: 'adet',
  beklenenTeslim: null, isEmriId: null, uygulananMalzeme: null, ...d,
} as AcikSiparisSatiri);
const HIZMET = siparis({ id: 51, siparisNo: 'ORN-SIP-51', malzemeId: 800, malzemeTur: 'hizmet', kalemAdi: 'Deneme kaplama', isEmriId: 70, uygulananMalzeme: { no: 933, kod: 'YM-933', ad: 'Deneme flanş' } } as Partial<AcikSiparisSatiri>);
const SEVK: DepoSevkCevabi = { satirlar: [{ kalemId: 32, is: 'kabul', kaynak: 'alim', uretimEmriId: null, emirNo: null, isEmriId: null, opNo: null, malzemeId: null, malzemeAd: 'Deneme sac', adet: '7', kabulAdet: null,
  firmaId: 9, firmaAd: 'Örnek Tedarikçi', tasima: 'firma', tetiklendi: '2026-12-22T09:00:00+03:00', erken: false, siparisSatirId: 41 }] };
const FASON: FasonIsleriCevabi = { isler: [{ isEmriId: 70, emirNo: 'ORN-UE-12', opNo: 40, adim: 'Kaplama', gonderilen: 9, donen: 2, hurda: 0, donenKart: { malzemeId: 933, kod: 'YM-933', ad: 'Deneme flanş', birim: 'adet' }, statulu: false, donusYolu: 'gkk' }] };
const TAMAMLAMA = { emir: { id: 12, emirNo: 'ORN-UE-12' }, bilesenler: [{ malzemeId: 901, hizmet: false, eksik: '3' }] } as unknown as EmirTamamlamaCevabi;

const gecik = (ms: number, cevap: () => Response) => async () => { await new Promise((r) => { setTimeout(r, ms); }); return cevap(); };
function kur(d: { sevk?: DepoSevkCevabi; taslak?: MalKabulTaslagiCevabi; siparisler?: AcikSiparisSatiri[]; siparisGecikmesi?: number; sevkGecikmesi?: number; kabul?: () => Response } = {}): Istek[] {
  const bos = { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 50 };
  return sunucuKur(DEPOCU, {
    'GET /stok/konumlar': () => json(200, bos satisfies KonumlarCevabi),
    'GET /stok/mal-kabuller': () => json(200, bos satisfies MalKabullerCevabi),
    'GET /stok/acik-siparis-satirlari': gecik(d.siparisGecikmesi ?? 0, () => json(200, { satirlar: d.siparisler ?? [siparis()] } satisfies AcikSiparisSatirlariCevabi)),
    'GET /stok/depo-sevk': gecik(d.sevkGecikmesi ?? 0, () => json(200, d.sevk ?? SEVK)),
    'GET /stok/fason-isleri': () => json(200, FASON),
    'GET /stok/uretim-emirleri/12/tamamlama': () => json(200, TAMAMLAMA),
    'GET /stok/mal-kabul-taslagi': () => json(200, d.taslak ?? { taslak: null }),
    'POST /stok/mal-kabul-taslagi/kaydet': () => json(200, { surum: 9, guncellendi: '2026-12-23T09:45:00+03:00' }),
    'POST /stok/mal-kabul': d.kabul ?? (() => json(400, { kod: 'DOGRULAMA', mesaj: 'Deneme reddi.' })),
  });
}
const pencereAc = (siparisSatirId?: number, adres = '/stok', istemci = sorguIstemcisi()) => render(
  <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><MalKabul gomulu {...(siparisSatirId === undefined ? {} : { siparisSatirId })} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>,
);
const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
const kalemler = () => screen.queryAllByRole('group', { name: /^Kalem \d+$/ });
const sekmeyeGit = (ad: string) => { fireEvent.click(screen.getByRole('tab', { name: ad })); };
const gidipDon = async () => {
  sekmeyeGit('Mal kabulü yapılanlar');
  expect(kalemler()).toHaveLength(0);
  sekmeyeGit('Mal kabul');
  await screen.findByLabelText('İrsaliye no');
  await bekle(150);
};

const YOLLAR: [string, number | undefined, string, AcikSiparisSatiri[]][] = [
  ['sipariş satırı', 41, '/stok', [siparis()]],
  ['sevk kalemi', undefined, '/stok?sevkKalemi=32', [siparis()]],
  ['fason siparişi', undefined, '/stok?fasonIsEmri=70&siparisSatiri=51', [HIZMET]],
  ['yalnız fason işi', undefined, '/stok?fasonIsEmri=70', []],
  ['emir eksikleri', undefined, '/stok?emir=12', []],
];

describe('4820 kendiliğinden doldurma form başına bir kez', () => {
  it.each(YOLLAR)('sekme değişip dönünce tek satır kalır: %s', async (_ad, siparisSatirId, adres, siparisler) => {
    kur({ siparisler });
    pencereAc(siparisSatirId, adres);
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    await gidipDon();
    expect(kalemler()).toHaveLength(1);
    await gidipDon();
    expect(kalemler()).toHaveLength(1);
    expect(screen.queryByText(/açık siparişlerde yok|kabul beklemiyor|Fason işi açık değil/)).toBeNull();
  });

  it.each(YOLLAR)('kişinin sildiği satır sekme dönüşünde geri gelmez: %s', async (_ad, siparisSatirId, adres, siparisler) => {
    kur({ siparisler });
    pencereAc(siparisSatirId, adres);
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Kalem 1: kaldır' }));
    expect(kalemler()).toHaveLength(0);
    await gidipDon();
    expect(kalemler()).toHaveLength(0);
    expect(screen.queryByText(/açık siparişlerde yok|kabul beklemiyor|Fason işi açık değil/)).toBeNull();
  });

  it.each(YOLLAR)('etki iki kez koşsa da (StrictMode) ve sorgu yenilense de tek satır: %s', async (_ad, siparisSatirId, adres, siparisler) => {
    kur({ siparisler });
    const istemci = sorguIstemcisi();
    const ac = () => render(<StrictMode><QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={[adres]}><MalKabul gomulu {...(siparisSatirId === undefined ? {} : { siparisSatirId })} /></MemoryRouter></BildirimSaglayici></QueryClientProvider></StrictMode>);
    const ilk = ac();
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    ilk.unmount();
    // Cevap artık önbellekte: etki ilk çizimde veriyle iki kez koşar.
    ac();
    await waitFor(() => expect(kalemler().length).toBeGreaterThan(0));
    await istemci.invalidateQueries();
    await bekle(150);
    expect(kalemler()).toHaveLength(1);
  });

  it('kabulden sonra form boş kalır, sekme dönüşünde kalem geri gelmez, uyarı çıkmaz; pencere yeniden açılınca güncel kalanla dolar', async () => {
    const acik = [siparis({ malzemeId: 901 })];
    kur({ siparisler: acik, kabul: () => { acik[0] = siparis({ malzemeId: 901, kalanMiktar: '3' }); return json(200, { belge: { id: 5, no: 'ORN-MK-5' }, hareketIdler: [] }); } });
    const istemci = sorguIstemcisi();
    const ilk = pencereAc(41, '/stok', istemci);
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await screen.findByText('ORN-MK-5 kaydedildi.');
    await waitFor(() => expect(kalemler()).toHaveLength(0));
    await gidipDon();
    expect(kalemler()).toHaveLength(0);
    expect(screen.queryByText(/açık siparişlerde yok/)).toBeNull();
    ilk.unmount();
    pencereAc(41, '/stok', istemci);
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('3');
  });

  // 5588: "Kalem" adresinden açılan alım siparişsiz değil, beklediği sipariş satırlarıyla dolar.
  const ALIM: DepoSevkCevabi = { satirlar: [{ ...SEVK.satirlar[0]!, siparisSatirId: null, malzemeId: null, malzemeAd: null, adet: null, siparisSatirIdleri: [41, 42] }] };
  const IKI = [siparis({ malzemeId: 901 }), siparis({ id: 42, malzemeId: 902, kalemAdi: 'Deneme pul', kalanMiktar: '3' }), siparis({ id: 43, malzemeId: 903 })];
  const gonderilen = (istekler: Istek[]) => istekler.filter((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul').map((i) => i.govde as { tur: string; satirlar: { siparisSatirId?: number; sevkKalemiId?: number; miktar: string; parti?: { dokumNo?: string } }[] });
  it('alım kalemi bekleyen bütün sipariş satırları ve kalan miktarlarıyla dolar, tür Satın alma olur', async () => {
    const istekler = kur({ sevk: ALIM, siparisler: IKI });
    pencereAc(undefined, '/stok?sevkKalemi=32');
    await waitFor(() => expect(kalemler()).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(1));
    const g = gonderilen(istekler)[0]!;
    expect([g.tur, g.satirlar.map((s) => [s.siparisSatirId, s.sevkKalemiId, Number(s.miktar)])]).toEqual(['satin_alma', [[41, 32, 7], [42, 32, 3]]]);
  });
  it('sipariş satırları açık listede yoksa kalem siparişsiz dolmaz, nedeni yazar', async () => {
    const istekler = kur({ sevk: ALIM, siparisler: [] });
    pencereAc(undefined, '/stok?sevkKalemi=32');
    await screen.findByText(/açık siparişlerde yok/);
    expect(kalemler()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et (1 eksik)' }));
    expect(gonderilen(istekler)).toHaveLength(0);
  });
  const RED = (): Response => json(400, { kod: 'DOGRULAMA', mesaj: 'Bu mal ORN-SIP-41 siparişiyle bekleniyor. Sipariş satırından kabul edin.', ayrinti: { alan: 'satirlar.0.sevkKalemiId', siparisSatirIdleri: [41, 42] } });
  // Siparişsiz açılmış eski form: kart 901, 47 sayıldı, döküm no yazıldı; kabul reddedildi.
  async function reddet(siparisler: AcikSiparisSatiri[]): Promise<Istek[]> {
    const istekler = kur({ sevk: { satirlar: [{ ...SEVK.satirlar[0]!, siparisSatirId: null, malzemeId: 901 }] }, siparisler, kabul: RED });
    pencereAc(undefined, '/stok?sevkKalemi=32');
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '47' } });
    fireEvent.change(screen.getByLabelText('Döküm no'), { target: { value: 'ORN-D-7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    return istekler;
  }
  it('siparişsiz gönderilip reddedilen alım düğmeyle siparişine bağlanır; sayılan miktar ve yazılan döküm no kalır', async () => {
    const istekler = await reddet(IKI);
    const dugme = await screen.findByRole('button', { name: 'Sipariş satırlarını doldur' });
    expect(document.activeElement).toBe(dugme);
    expect(screen.getAllByText(/Sipariş satırından kabul edin/)).toHaveLength(1);
    fireEvent.click(dugme);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sipariş satırlarını doldur' })).toBeNull());
    expect(kalemler()).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByLabelText(/Sayılan miktar/));
    expect(screen.queryByText(/Saydığınız/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(gonderilen(istekler)).toHaveLength(2));
    expect(gonderilen(istekler).map((g) => [g.tur, g.satirlar.map((s) => [s.siparisSatirId, s.sevkKalemiId, s.miktar, s.parti?.dokumNo])])).toEqual([
      ['diger', [[undefined, 32, '47', 'ORN-D-7']]], ['satin_alma', [[41, 32, '47', 'ORN-D-7']]]]);
  });
  it('kart siparişin iki satırındaysa sayım bölünmez: miktarlar boş gelir, sayılan adet söylenir', async () => {
    await reddet(IKI.map((x) => ({ ...x, malzemeId: 901 })));
    fireEvent.click(await screen.findByRole('button', { name: 'Sipariş satırlarını doldur' }));
    await waitFor(() => expect(kalemler()).toHaveLength(2));
    expect(screen.getAllByLabelText<HTMLInputElement>(/Sayılan miktar/).map((x) => x.value)).toEqual(['', '']);
    expect(screen.getByText('Saydığınız miktar 47; satırlara bölerek yazın.')).toBeTruthy();
  });
  it('sipariş satırları açık listede yoksa kutu düğmesiz çıkar ve nedenini söyler', async () => {
    await reddet([]);
    expect(await screen.findByText(/Sipariş satırından kabul edin\. Sipariş satırı açık siparişlerde yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sipariş satırlarını doldur' })).toBeNull();
  });

  it('siparişin tamamı kabul edilip açık listeden düşünce sekme dönüşünde "açık siparişlerde yok" uyarısı çıkmaz', async () => {
    const acik = [siparis({ malzemeId: 901 })];
    kur({ siparisler: acik, kabul: () => { acik.length = 0; return json(200, { belge: { id: 6, no: 'ORN-MK-6' }, hareketIdler: [] }); } });
    pencereAc(41);
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await screen.findByText('ORN-MK-6 kaydedildi.');
    await waitFor(() => expect(kalemler()).toHaveLength(0));
    await gidipDon();
    expect(screen.queryByText(/açık siparişlerde yok/)).toBeNull();
    expect(kalemler()).toHaveLength(0);
  });

  it('taslaktan devam edilince satırlar taslağınkidir; sonradan gelen doldurma ve sekme dönüşü satır eklemez', async () => {
    const taslak = { taslak: { govde: { tur: 'satin_alma', irsaliye: 'ORN-IRS-1', satirlar: [{ ...bosSatir(), miktar: '5', siparisSatirId: '77', siparisEtiketi: 'ORN-SIP-77 · Deneme mil' }] }, surum: 3, guncellendi: '2026-12-23T09:41:00+03:00' } } as unknown as MalKabulTaslagiCevabi;
    kur({ taslak, siparisGecikmesi: 500 });
    pencereAc(41);
    fireEvent.click(await screen.findByRole('button', { name: 'Devam et' }));
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    await bekle(700);
    expect(kalemler()).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>(/Sayılan miktar/).value).toBe('5');
    await gidipDon();
    expect(kalemler()).toHaveLength(1);
  });

  it('aynı açık formda başka kaynak seçilince o da bir kez dolar', async () => {
    kur({ siparisler: [siparis(), siparis({ id: 42, siparisNo: 'ORN-SIP-42' })] });
    const agac = (id: number) => <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter initialEntries={['/stok']}><MalKabul gomulu siparisSatirId={id} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>;
    const istemci = sorguIstemcisi();
    const e = render(agac(41));
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    e.rerender(agac(42));
    await waitFor(() => expect(kalemler()).toHaveLength(2));
    e.rerender(agac(41));
    await bekle(150);
    await gidipDon();
    expect(kalemler()).toHaveLength(2);
  });

  it('kişi sevk cevabından önce siparişi elle eklediyse ikinci satır açılmaz; satır sevk kalemine bağlanır, yazılan miktar kalır', async () => {
    const istekler = kur({ sevkGecikmesi: 500, siparisler: [siparis({ malzemeId: 901 })] });
    pencereAc(undefined, '/stok?sevkKalemi=32');
    fireEvent.click(await screen.findByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(kalemler()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText(/Sayılan miktar/), { target: { value: '6' } });
    await screen.findByText(/Sevkiyat kalemi:/, undefined, { timeout: 2000 });
    expect(kalemler()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Kabul et' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/stok/mal-kabul')?.govde).toMatchObject({ satirlar: [{ miktar: '6', siparisSatirId: 41, sevkKalemiId: 32 }] }));
  });

  it.each([['siparişi olan alım', 41, 'satin_alma'], ['siparişi olmayan', null, 'diger']] as const)('belge türü gelinen sevk kaleminden ayarlanır: %s', async (_ad, siparisSatirId, tur) => {
    kur({ sevk: { satirlar: [{ ...SEVK.satirlar[0]!, siparisSatirId }] } });
    pencereAc(undefined, '/stok?sevkKalemi=32');
    await screen.findByText(/Sevkiyat kalemi:/);
    expect(screen.getByLabelText<HTMLSelectElement>('Tür').value).toBe(tur);
  });

  it('kural: aynı fason işi siparişten ve sevkten tek satırdır, satır sevk kalemine etiketiyle bağlanır; iş ve sipariş numarası karışmaz', () => {
    const s = (d: Partial<ReturnType<typeof bosSatir>>) => ({ ...bosSatir(), ...d });
    const siparisli = s({ siparisSatirId: '51', fasonIsEmriId: '70', miktar: '6' });
    expect(doldurulanlariEkle([siparisli], [s({ fasonIsEmriId: '70', miktar: '7', sevkKalemiId: '32', sevkEtiketi: 'ORN sevk' })])).toEqual([{ ...siparisli, sevkKalemiId: '32', sevkEtiketi: 'ORN sevk' }]);
    expect(doldurulanlariEkle([s({ siparisSatirId: '70' })], [s({ fasonIsEmriId: '70' })])).toHaveLength(2);
  });

  it('kural: aynı kaynak eklenmez, boş satır yerini bırakır, aynı siparişin başka sevk kalemi ayrı satırdır', () => {
    const s = (d: Partial<ReturnType<typeof bosSatir>>) => ({ ...bosSatir(), ...d });
    const ekle = (var_: ReturnType<typeof bosSatir>[], yeni: ReturnType<typeof bosSatir>[]) => doldurulanlariEkle(var_, yeni).map((x) => [x.siparisSatirId, x.sevkKalemiId, x.fasonIsEmriId]);
    expect(ekle([bosSatir()], [s({ siparisSatirId: '1' })])).toEqual([['1', '', '']]);
    expect(ekle([s({ siparisSatirId: '1' })], [s({ siparisSatirId: '1' })])).toEqual([['1', '', '']]);
    expect(ekle([s({ siparisSatirId: '1' })], [s({ siparisSatirId: '2' })])).toEqual([['1', '', ''], ['2', '', '']]);
    expect(ekle([s({ siparisSatirId: '1', sevkKalemiId: '8' })], [s({ siparisSatirId: '1', sevkKalemiId: '8' })])).toEqual([['1', '8', '']]);
    expect(ekle([s({ siparisSatirId: '1', sevkKalemiId: '8' })], [s({ siparisSatirId: '1', sevkKalemiId: '9' })])).toEqual([['1', '8', ''], ['1', '9', '']]);
    expect(ekle([s({ siparisSatirId: '1' })], [s({ siparisSatirId: '1', sevkKalemiId: '9' })])).toEqual([['1', '9', '']]);
    expect(ekle([s({ fasonIsEmriId: '70' })], [s({ fasonIsEmriId: '70' })])).toEqual([['', '', '70']]);
    expect(ekle([s({ kart: '901', miktar: '1' })], [s({ kart: '902', miktar: '3' })])).toHaveLength(2);
  });
});
