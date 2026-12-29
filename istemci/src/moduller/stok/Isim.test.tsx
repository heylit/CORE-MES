import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { BekleyenHatali, SonAdimYeri, IsMalzemeleriCevabi, IstasyonSepetiSatiri, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { OTURUM_BITTI } from '../../ortak/veri/api.ts';
import { useIsim } from './Isim.tsx';
import { acEkran, json, kontrolKutusu, onayla, ornekTeslim, sec, sunucuKur, type Istek } from './test-ortak.tsx';
import type { TeslimSonucu } from './teslim-onayi-kurallar.ts';

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
type Is = IsMalzemeleriCevabi['isler'][number];
type M = Is['malzemeler'][number];
const uc = (id: number) => ({ konumId: 20 + id, kod: `IST-${String(id)}`, ad: `Freze ${String(id)}`, istasyonId: id });
const m = (ek: Partial<M> = {}): M => ({ malzemeId: 7, kod: 'ORN-7', ad: 'Örnek çubuk', birim: 'adet', birAdet: '1.000', gereken: '40.000', istasyonda: '10.000', eksik: true, tasinan: false, yerler: [], istek: null, ...ek });
const is = (malzemeler: M[], ek: Partial<Is> = {}): Is => ({ uretimEmriId: 1, emirNo: 'ORN-UE-1', opNo: 20, adimAd: 'Frezeleme', calisiyor: true, kalanAdet: 40, malzemeler, ...ek });
const t = (id: number, ek: Partial<Teslim> = {}): Teslim => ornekTeslim({ id, no: `TS-${String(id)}`, malzemeId: 7, malzemeAd: 'Örnek çubuk', miktar: '15.000', kaynak: uc(2), hedef: uc(3), uretimEmriId: 1, statuId: null, surum: 3, ...ek });
const s = (ek: Partial<IstasyonSepetiSatiri> = {}): IstasyonSepetiSatiri => ({
  malzemeId: 9, kod: 'ORN-9', ad: 'Örnek mil', partiId: 5, partiEtiketi: 'ORN-L', statuId: 2, miktar: '12.000', yolda: '0.000', uretimEmriId: 1, emirNo: 'ORN-UE-1', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 4, kod: 'IST-4', ad: 'Taşlama', opNo: 30 }, sonrakiYok: null, ...ek,
});
const ONCEKI = { ...s({ malzemeId: 7, ad: 'Örnek çubuk', statuId: 1, miktar: '20.000' }), kaynak: { id: 2, kod: 'IST-2', ad: 'Torna' } };

let isler: Is[] = [], gelenler: Teslim[] = [], gonderdiklerim: Teslim[] = [], sepet: IstasyonSepetiSatiri[] = [], gelecek: (typeof ONCEKI)[] = [], depolar: { id: number; kod: string; ad: string }[] = [], hatalilar: BekleyenHatali[] = [], sonAdimYerleri: SonAdimYeri[] = [];
const SEVKIYAT: SonAdimYeri = { konumId: 90, tur: 'sevkiyat', kod: 'ORN-SVK', ad: 'Sevkiyat alanı', yer: 'ORN-B1 L2-M3' }, RAF: SonAdimYeri = { konumId: 900, tur: 'raf', kod: 'KABUL', ad: 'Mal kabul alanı', yer: null };
let ekran: ReturnType<typeof useIsim> | null = null;
let isSec: (id: number) => void = () => undefined;
const bitti = vi.fn<(x: TeslimSonucu) => void>();
beforeEach(() => { isler = [is([m()])]; gelenler = []; gonderdiklerim = []; sepet = []; gelecek = []; hatalilar = []; sonAdimYerleri = [SEVKIYAT, RAF]; depolar = [{ id: 900, kod: 'ORN-DEPO', ad: 'Depo' }]; ekran = null; bitti.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Terminal() {
  const [emir, setEmir] = useState(1);
  isSec = setEmir;
  const x = useIsim({ istasyonKodu: 'IST-3', uretimEmriId: emir, opNo: 20, bitti });
  ekran = x;
  return <><section aria-label="Malzeme">{x.malzeme}</section><section aria-label="Teslim et">{x.gonder}</section><section aria-label="Diğer"><section aria-label="Gelen">{x.digerGelen}</section><section aria-label="Giden">{x.digerGiden}</section></section>{x.pencere}</>;
}
type Yollar = Parameters<typeof sunucuKur>[1];
async function kur(ek: Yollar = {}, kisi = OPERATOR, bekle = 'İşin malzemesi'): Promise<Istek[]> {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu': () => json(200, { gelenler, gonderdiklerim, istasyonlar: [{ id: 3, kod: 'IST-3', ad: 'Freze 3' }], hedefIstasyonlar: [{ id: 4, kod: 'IST-4', ad: 'Taşlama' }, { id: 5, kod: 'IST-5', ad: 'Montaj' }], depoKonumlari: depolar, araAlanlar: [], sonAdimYerleri }),
    'GET /stok/teslim-kutusu/is-malzemeleri?istasyonId=3': () => json(200, { isler }),
    'GET /stok/teslim-kutusu/sepet?istasyonId=3': () => json(200, { istasyon: { id: 3, kod: 'IST-3', ad: 'Freze 3' }, emirler: [], satirlar: sepet }),
    'GET /stok/teslim-kutusu/sepet/gelecek?istasyonId=3': () => json(200, { satirlar: gelecek }),
    'GET /stok/hatali-parcalar/teslim-bekleyenler?istasyonId=3&hepsi=1': () => json(200, { hataliParcalar: hatalilar }),
    'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => json(200, { tur: 'teslim', kod: 'TS:1', teslim: gelenler[0], eylem: 'teslim-al', guncel: null, adim: null }),
    'POST /stok/teslim-kutusu/is-malzemeleri/iste': () => json(200, { isler }),
    'POST /stok/teslim-kutusu/sepet/cek': () => json(200, { teslim: t(50, { durum: 'teslim' }) }),
    'POST /stok/teslimler/gonder': () => json(200, { teslim: t(51) }),
    ...Object.fromEntries([1, 2, 4].flatMap((id) => [[`POST /stok/teslimler/${String(id)}/teslim-al`, () => json(200, { teslim: t(id) })], [`POST /stok/teslimler/${String(id)}/iptal-et`, () => json(200, { teslim: t(id) })]])),
    ...ek,
  });
  acEkran(<Terminal />);
  if (bekle !== '') await screen.findByRole('list', { name: bekle });
  return istekler;
}
const yazilan = (i: Istek[]) => i.filter((x) => x.yontem === 'POST').map((x) => { const { kaynakKimligi: _k, ...g } = x.govde as Record<string, unknown>; return [x.yol, g]; });
const bolge = (ad: string) => screen.getByRole('region', { name: ad });
const dugme = (ad: string | RegExp, yer?: string) => (yer ? within(bolge(yer)) : screen).getByRole('button', { name: ad });
const bas = (ad: string | RegExp, yer?: string) => { fireEvent.click(dugme(ad, yer)); };
const kapandi = () => waitFor(() => { expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull(); });

describe('4868 İşim ekranı', () => {
  it('kısmi gelen: burada 10 / 40, Teslim al 15 ve İste 15 yan yana; dokunmak yazmaz, istek 15 yazar', async () => {
    isler = [is([m({ yolda: '15.000' })])]; gelenler = [t(1)];
    const i = await kur();
    expect(bolge('Malzeme').textContent).toContain('burada 10 / 40 adet');
    dugme('Teslim al: Örnek çubuk, 15 adet', 'Malzeme');
    bas('İste: Örnek çubuk, 15 adet', 'Malzeme');
    expect((await kontrolKutusu()).textContent).toContain('15 adet');
    expect(yazilan(i)).toEqual([]);
    await onayla('İste');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: 3, uretimEmriId: 1, opNo: 20, malzemeId: 7, kaynakKonumId: null, buEmrin: null, beklenenMiktar: '15.000' }]]);
    await screen.findByText('Malzeme istendi.');
  });

  it('gelen satırın düğmesi okutmayla aynı kutuyu açar, azaltılan sayı yazılır, terminal iş değiştirmez', async () => {
    isler = [is([m({ yolda: '15.000' })])]; gelenler = [t(1)];
    const i = await kur();
    bas(/^Teslim al/, 'Malzeme');
    const kutu = await kontrolKutusu();
    expect(ekran!.acik).toBe(true);
    within(kutu).getByRole('button', { name: /Almıyorum$/ });
    fireEvent.click(within(kutu).getByRole('button', { name: 'Azalt' }));
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '14' }]]);
    await screen.findByText('14 teslim alındı.');
    expect(bitti).not.toHaveBeenCalled();
  });

  it('okutulan teslim alınınca sonucu terminale bir kez verir', async () => {
    gelenler = [t(1)];
    await kur();
    await act(async () => { await ekran!.okut('TS:1'); });
    await onayla('Teslim al');
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toMatchObject({ alinanTeslimIdler: [1], tamam: true });
  });

  it('biten parça emriyle sonraki istasyona gider; sayı azalır, fazlası engellenir', async () => {
    sepet = [s({ kaliteDurumu: 'sartli' })];
    const i = await kur();
    bas(/^Teslim et/, 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).toContain('Taşlama');
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '13' } });
    expect(kutu.textContent).toContain('Burada 12 var, fazlası taşınamaz.');
    fireEvent.click(within(kutu).getByRole('button', { name: 'Önce satırı tamamla' }));
    expect(yazilan(i)).toEqual([]);
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '5' } });
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/gonder', { malzemeId: 9, miktar: '5', partiId: 5, statuId: 2, kaynak: { istasyonId: 3 }, hedef: { istasyonId: 4 }, not: null, uretimEmriId: 1, kaliteDurumu: 'sartli' }]]);
  });

  it('5440: son adımda yer birden çoksa seçilmeden gönderilmez; liste mal kabul alanını yazmaz', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'son-adim' })];
    const i = await kur();
    bas(/^Teslim et/, 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).toContain('Nereye gideceğini seç.');
    expect(kutu.textContent).not.toContain('Mal kabul');
    await sec('Teslim yeri', 'k:90', within(kutu));
    expect(kutu.textContent).toContain('Sevkiyat alanı');
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ hedef: { konumId: 90 }, uretimEmriId: 1, birak: true });
  });
  it('5440: tek yer seçili gelir, "Depo rafa koysun" bırakmadır; yer yoksa ne yapılacağı yazar, gönderilmez', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'son-adim' })]; sonAdimYerleri = [RAF];
    const i = await kur();
    bas(/^Teslim et/, 'Teslim et');
    expect((await kontrolKutusu()).textContent).toContain('Depo rafa koysun');
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ hedef: { konumId: 900 }, birak: true });
    cleanup();
    sonAdimYerleri = [];
    await kur();
    bas(/^Teslim et/, 'Teslim et');
    expect((await kontrolKutusu()).textContent).toContain('Bırakılacak yer tanımlı değil');
  });
  it('5440: depo istasyonunda parça "Depoda"dır, teslim işi yoktur; istenirse sevkiyat alanına taşınır', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'son-adim', depoda: { sevkiyatAlani: true } })];
    const i = await kur();
    expect(bolge('Teslim et').textContent).toContain('Depoda');
    expect(within(bolge('Teslim et')).queryByRole('button', { name: /^Teslim et/ })).toBeNull();
    bas(/^Sevkiyat alanına taşı/, 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).not.toContain('Depo rafa koysun');
    await onayla('Taşı ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ hedef: { konumId: 90 }, uretimEmriId: 1, birak: true });
  });
  it('5440: bıraktığını süresi içinde geri alır', async () => {
    gonderdiklerim = [t(77, { durum: 'teslim', okutarak: true, itiraz: null, itirazSonu: '2099-01-01T00:00:00Z', kaynak: { konumId: 21, kod: 'IST-3', ad: 'Freze 3', istasyonId: 3 }, hedef: { konumId: 900, kod: 'KABUL', ad: 'Depo', istasyonId: null } })];
    const i = await kur({ 'POST /stok/teslimler/77/geri-al': () => json(200, {}) });
    expect(within(bolge('Diğer')).getAllByRole('group').map((g) => g.querySelector('summary')?.textContent)).toEqual(['Bıraktım1']);
    expect(bolge('Diğer').textContent).toContain('Yeri: Depo');
    expect(bolge('Diğer').textContent).not.toContain('henüz almadı');
    bas(/^Geri al/, 'Diğer');
    await onayla('Geri al');
    await kapandi();
    expect(i.find((x) => x.yol === '/stok/teslimler/77/geri-al')?.govde).toEqual({ surum: 3 });
  });

  it('karar bekleyen, red ve fason satırında düğme yok, nedeni yazar', async () => {
    sepet = [s({ kaliteDurumu: 'karar_bekliyor' }), s({ kaliteDurumu: 'red' }), s({ statuId: 3, sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'Kaplama' } })];
    await kur();
    const b = bolge('Teslim et');
    expect(within(b).queryAllByRole('button')).toEqual([]);
    for (const x of ['Kalite karar verince teslim edilir', 'Kalite ayırdı, teslim edilmez', 'OP 30 Kaplama']) expect(b.textContent).toContain(x);
  });

  it('5031, 5415: fasona gidecek parça çıkış alanına bırakılır ya da sevkiyat alanına götürülür; "Sıradaki"ye girmez, pencere açıkken okutulan etiket işlenmez', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'Kaplama', fason: { isEmriId: 70, cikisAlani: true, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }] } } })];
    const i = await kur({
      'GET /stok/fason-adimlari/70/tasima': () => json(200, {
        isEmriId: 70, uretimEmriId: 1, birakmalar: [], teslimAlir: false, emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAd: null, alanda: 0, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }],
        kaynaklar: [{ konumId: 21, istasyonId: 1, ad: 'Freze 1', malzemeId: 9, statuId: 2, dallar: [], kalan: 5, birakilabilir: 5, alinir: true }, { konumId: 23, istasyonId: 3, ad: 'Freze 3', malzemeId: 9, statuId: 2, dallar: [], kalan: 12, birakilabilir: 12, alinir: true }],
      }),
      'POST /stok/fason-adimlari/70/alana-tasi': () => json(200, { teslimler: [], birakmaId: 301, etiketler: [], uyari: null }),
    });
    for (const x of ['Sıradaki: OP 30 Kaplama, fason.', 'İstasyonun çıkış alanına bırakın; depo alacak.', 'Sevkiyat alanı, ORN-B1 L2-M3']) expect(bolge('Teslim et').textContent).toContain(x);
    expect(ekran!.siradaki).toMatchObject({ hal: 'var' });
    expect(ekran!.siradaki.hal === 'var' && ekran!.siradaki.isler.some((x) => x.eylem === 'gonder')).toBe(false);
    expect(dugme(/^Çıkış alanına bırak/, 'Teslim et')).toBeTruthy();
    bas(/^Sevkiyat alanına götür/, 'Teslim et');
    const p = within(await screen.findByRole('dialog'));
    const adet = await p.findByLabelText<HTMLInputElement>('Adet');
    expect(ekran!.acik).toBe(true);
    // Adet kutusu odaktayken okuyucunun yazdığı etiket sayıya girmez, nedeni söylenir.
    adet.focus();
    for (const key of [...'TS:1', 'Enter']) fireEvent.keyDown(adet, { key });
    expect(await screen.findByText('Etiket işlenmedi: önce açık pencereyi bitir ya da kapat.')).toBeTruthy();
    expect(adet.value).toBe('12');
    await act(async () => { expect(await ekran!.okut('TS:1')).toMatchObject({ hal: 'once-malzeme' }); });
    expect(yazilan(i)).toEqual([]);
    fireEvent.click(p.getByRole('button', { name: 'Sevkiyat alanına götür' }));
    await waitFor(() => { expect(ekran!.acik).toBe(false); });
    expect(yazilan(i)).toMatchObject([['/stok/fason-adimlari/70/alana-tasi', { kaynakKonumId: 23, hedefKonumId: 90, adet: 12, gorulenKalan: 12, birakilmislar: false }]]);
    expect(await screen.findByText('Parça sevkiyat alanına götürüldü; depo teslim alacak.')).toBeTruthy();
  });

  it('5031: iş değişince sevkiyat alanı penceresi kapanır', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'Kaplama', fason: { isEmriId: 70, cikisAlani: false, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }] } } })];
    await kur({ 'GET /stok/fason-adimlari/70/tasima': () => json(200, { isEmriId: 70, uretimEmriId: 1, birakmalar: [], teslimAlir: false, emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAd: null, alanda: 0, alanlar: [], kaynaklar: [] }) });
    bas(/^Sevkiyat alanına götür/, 'Teslim et');
    expect((await screen.findByRole('alert')).textContent).toContain('çizili sevkiyat alanı yok');
    act(() => { isSec(2); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(ekran!.acik).toBe(false);
  });

  it('artan hammadde yalnız depoya geri verilir ve emirsiz gider', async () => {
    sepet = [s({ koken: 'teslim', uretimEmriId: 8, statuId: null })];
    const i = await kur();
    expect(within(bolge('Diğer')).queryByRole('button', { name: /^Teslim et/ })).toBeNull();
    bas(/^Geri ver/, 'Diğer');
    expect((await kontrolKutusu()).textContent).toContain('Depo');
    await onayla('Geri ver ve etiket bas');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/gonder', { malzemeId: 9, miktar: '12.000', partiId: 5, statuId: null, kaynak: { istasyonId: 3 }, hedef: { konumId: 900 }, not: null }]]);
  });

  it('önceki istasyonda duran sayısı düzeltilerek çekilir; mal kabuldeki oradan alınır', async () => {
    isler = [is([m({ tasinan: true, yerler: [{ konum: 'Mal kabul', miktar: '10.000', konumId: 70, istasyonId: null, tur: 'kabul', buEmrin: true }] })])]; gelecek = [ONCEKI];
    const i = await kur();
    bas('Teslim al: Örnek çubuk, 20 adet', 'Malzeme');
    fireEvent.click(within(await kontrolKutusu()).getByRole('button', { name: 'Azalt' }));
    await onayla('Teslim al');
    await kapandi();
    bas('Teslim al: Örnek çubuk, 10 adet', 'Malzeme');
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toMatchObject([
      ['/stok/teslim-kutusu/sepet/cek', { istasyonId: 3, kaynakIstasyonId: 2, malzemeId: 7, statuId: 1, miktar: '19', uretimEmriId: 1 }],
      ['/stok/teslim-kutusu/is-malzemeleri/iste', { kaynakKonumId: 70, buEmrin: null, beklenenMiktar: '10.000' }],
    ]);
  });

  it('artan parça Planlamaya bir kez bildirilir; kutu açmaz, bildirilince düğme gider (4985)', async () => {
    const artan = (bildirildi: string | null) => [is([m({ tasinan: true, artan: { miktar: '3.000', statuId: 1, bildirildi } })])];
    isler = artan(null);
    const i = await kur({ 'POST /stok/artan-parcalar/onay-iste': () => { isler = artan('2026-12-24T09:00:00Z'); return json(200, { isler }); } });
    bas('Planlamaya bildir: Örnek çubuk, 3 adet', 'Malzeme');
    await screen.findByText('Planlamaya bildirildi.');
    await screen.findByText('Bitmiş işten arttı; onaylanınca bu işe geçer');
    expect(screen.queryByRole('button', { name: /Planlamaya bildir/u })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    expect(yazilan(i)).toEqual([['/stok/artan-parcalar/onay-iste', { istasyonId: 3, uretimEmriId: 1, opNo: 20, malzemeId: 7 }]]);
  });
  it('önceki istasyonda olandan fazlası çekilemez', async () => {
    isler = [is([m({ tasinan: true })])]; gelecek = [ONCEKI];
    const i = await kur();
    bas('Teslim al: Örnek çubuk, 20 adet', 'Malzeme');
    const kutu = await kontrolKutusu();
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Alınan adet' }), { target: { value: '21' } });
    expect(kutu.textContent).toContain('Orada 20 var, fazlası taşınamaz.');
    fireEvent.click(within(kutu).getByRole('button', { name: 'Önce satırı tamamla' }));
    expect(yazilan(i)).toEqual([]);
  });

  it('vazgeçilen kutunun sayısı ve yeri sonraki kutuya kalmaz', async () => {
    sepet = [s()];
    const i = await kur();
    bas(/^Teslim et/, 'Teslim et');
    let kutu = await kontrolKutusu();
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '5' } });
    await sec('Teslim yeri', 'i:5', within(kutu));
    fireEvent.click(within(kutu).getByRole('button', { name: 'Vazgeç' }));
    await kapandi();
    bas(/^Teslim et/, 'Teslim et');
    kutu = await kontrolKutusu();
    expect((within(kutu).getByRole('textbox', { name: 'Giden adet' }) as HTMLInputElement).value).toBe('12');
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ miktar: '12.000', hedef: { istasyonId: 4 } });
  });

  it('gönderilen teslimin etiketi istenir: tek satırda kendi iletisi, toplu gönderimde hepsi tek iletide', async () => {
    let no = 60;
    const gonder = { 'POST /stok/teslimler/gonder': () => { no += 1; return json(200, { teslim: t(no) }); } };
    sepet = [s(), s({ partiId: 6 })];
    await kur(gonder);
    bas('Sonraki istasyona teslim et (2)', 'Teslim et');
    await onayla('Teslim et ve etiket bas (2)');
    await kapandi();
    expect(await screen.findByText(/2 satır teslim edildi\. Teslim açıldı · TS-61, TS-62;/)).toBeTruthy();
    cleanup();
    sepet = [s()];
    await kur(gonder);
    bas(/^Teslim et/, 'Teslim et');
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(await screen.findByText(/^Teslim açıldı · TS-63;/)).toBeTruthy();
  });

  it('kişi değişince ve terminal kapat deyince kutu kayıtsız kapanır', async () => {
    sepet = [s()];
    const kisi = { ...OPERATOR };
    const i = await kur({}, kisi);
    bas(/^Teslim et/, 'Teslim et');
    await kontrolKutusu();
    act(() => { ekran!.kapat(); });
    await kapandi();
    bas(/^Teslim et/, 'Teslim et');
    await kontrolKutusu();
    kisi.id = 10;
    act(() => { window.dispatchEvent(new Event(OTURUM_BITTI)); });
    await kapandi();
    expect(yazilan(i)).toEqual([]);
  });

  it('işi belli olmayan gelen, öteki iş ve alınmayan gönderim sayısıyla görünür; geri çekilir', async () => {
    isler = [is([m()]), is([m()], { uretimEmriId: 2, emirNo: 'ORN-UE-2' })];
    gelenler = [t(1, { uretimEmriId: null }), t(2, { uretimEmriId: 2, emirNo: 'ORN-UE-2' })]; gonderdiklerim = [t(4, { kaynak: uc(3), hedef: uc(4) })];
    const i = await kur();
    expect(within(bolge('Diğer')).getAllByRole('heading').map((h) => h.textContent)).toEqual(['İşi belli olmayan gelen 1']);
    // İşin olmayan parça kapalı satırda, sayısıyla durur; gelen Teslim al'ın, giden Teslim et'in altındadır.
    expect(within(bolge('Diğer')).getAllByRole('group').map((g) => [g.querySelector('summary')?.textContent, (g as HTMLDetailsElement).open])).toEqual([['Öteki işler1', false], ['Gönderdim, alınmadı1', false]]);
    expect(screen.getByRole('list', { name: 'Öteki işler', hidden: true }).textContent).toContain('ORN-UE-2');
    bas(/^Geri çek/, 'Diğer');
    await onayla('Geri çek');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/4/iptal-et', { surum: 3 }]]);
  });

  it('5341: öteki işin burada duran parçası Teslim et sayfasındadır, Teslim al sayfasına yazılmaz', async () => {
    isler = [is([m()]), is([m()], { uretimEmriId: 2, emirNo: 'ORN-UE-2' })];
    sepet = [s(), s({ partiId: 6, uretimEmriId: 2, emirNo: 'ORN-UE-2' })];
    await kur();
    expect(bolge('Gelen').textContent).not.toContain('Öteki işler');
    expect(within(bolge('Giden')).getByRole('list', { name: 'Öteki işler', hidden: true }).textContent).toContain('ORN-UE-2');
    expect(dugme(/^Teslim et/, 'Teslim et').closest('li')!.hasAttribute('data-uzun')).toBe(false);
  });

  it('eksiklerin hepsi tek kutuda istenir ve tek ileti verir', async () => {
    isler = [is([m(), m({ malzemeId: 8, ad: 'Örnek levha', istasyonda: '0.000' })])];
    const i = await kur();
    bas('Eksiklerin hepsini iste (2)', 'Malzeme');
    await onayla('İste (2)');
    await kapandi();
    expect(yazilan(i).map((x) => x[1])).toMatchObject([{ malzemeId: 7, beklenenMiktar: '30.000' }, { malzemeId: 8, beklenenMiktar: '40.000' }]);
    await screen.findByText('2 malzeme istendi.');
    expect(screen.queryByText('Malzeme istendi.')).toBeNull();
  });

  it('çok satırlı kutuda istenmeyen satır listeden çıkar ve yazılmaz; tek satırda düğme yok', async () => {
    sepet = [s(), s({ partiId: 6 }), s({ partiId: 7, sonraki: null, sonrakiYok: 'son-adim' })];
    const i = await kur();
    bas('Sonraki istasyona teslim et (2)', 'Teslim et');
    const kutu = await kontrolKutusu();
    fireEvent.click(within(kutu).getAllByRole('button', { name: 'Örnek mil: Listeden çıkar' })[0]!);
    expect(within(kutu).queryByRole('button', { name: /Listeden çıkar/ })).toBeNull();
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i).map((x) => (x[1] as { partiId: number }).partiId)).toEqual([6]);
    cleanup();
    isler = [is([m(), m({ malzemeId: 8, ad: 'Örnek levha' })])];
    const j = await kur();
    bas('Eksiklerin hepsini iste (2)', 'Malzeme');
    fireEvent.click(within(await kontrolKutusu()).getByRole('button', { name: 'Örnek çubuk: Listeden çıkar' }));
    await onayla('İste');
    await kapandi();
    expect(yazilan(j).map((x) => x[1])).toMatchObject([{ malzemeId: 8 }]);
    await screen.findByText('Malzeme istendi.');
  });

  const YER = (id: number, ad: string) => ({ [`GET /stok/teslim-kutusu/kod-coz?kod=LOC%3AIST-${String(id)}`]: () => json(200, { tur: 'yer', yer: { ...uc(id), ad, tur: 'istasyon' }, satirlar: null }) });
  const MALZEME = (kod: string, id: number, partiId: number | null) => ({ [`GET /stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`]: () => json(200, { tur: 'malzeme', malzeme: { id, kod: null, ad: 'Örnek', birim: 'adet' }, parti: partiId === null ? null : { id: partiId, etiket: kod }, yerler: [] }) });
  const okutTon = async (kod: string) => { let c: unknown; await act(async () => { c = await ekran!.okut(kod); }); return (c as { ton?: string }).ton; };

  it('gönderirken hedef istasyonun etiketi yalnız oraya gideni kaydeder, kalan kutuda durur; EVET başka yere gideni onaylamaz', async () => {
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6, sonraki: { istasyonId: 5, kod: 'IST-5', ad: 'Montaj', opNo: 30 } })];
    const i = await kur({ ...YER(4, 'Taşlama'), ...YER(3, 'Freze 3') });
    bas('Sonraki istasyona teslim et (2)', 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(await okutTon('CMD:EVET')).toBe('hata');
    expect(kutu.textContent).toContain('EVET kartı yeri göstermez. Taşlama, Montaj etiketini okut');
    expect(await okutTon('LOC:IST-3')).toBe('hata');
    expect(kutu.textContent).toContain('Freze 3 yanlış yer. Gideceği yer: Taşlama, Montaj.');
    expect(yazilan(i)).toEqual([]);
    expect(await okutTon('LOC:IST-4')).toBe('tamam');
    expect(yazilan(i).map((x) => x[1])).toMatchObject([{ malzemeId: 9, hedef: { istasyonId: 4 } }]);
    expect(within(await kontrolKutusu()).getAllByRole('listitem')[1]!.textContent).toContain('Örnek kapak');
    expect(ekran!.acik).toBe(true);
  });

  it('kutu açıkken okutulan parça aynı yere gidiyorsa listeye girer, başka yere giden ve bu işin olmayan girmez', async () => {
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6 }), s({ malzemeId: 11, ad: 'Örnek pim', partiId: 7, sonraki: { istasyonId: 5, kod: 'IST-5', ad: 'Montaj', opNo: 30 } })];
    const i = await kur({ ...YER(4, 'Taşlama'), ...MALZEME('LOT:ORN-6', 10, 6), ...MALZEME('LOT:ORN-7', 11, 7), ...MALZEME('MLZ:99', 99, null) });
    bas('Teslim et: Örnek mil, 12 adet', 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(await okutTon('LOT:ORN-7')).toBe('hata');
    expect(kutu.textContent).toContain('Örnek pim listeye girmedi: Montaj yerine gidiyor.');
    expect(await okutTon('MLZ:99')).toBe('hata');
    expect(await okutTon('LOT:ORN-6')).toBe('tamam');
    expect(await okutTon('LOT:ORN-6')).toBe('uyari');
    expect(within(kutu).getAllByRole('listitem')).toHaveLength(2);
    expect(await okutTon('LOC:IST-4')).toBe('tamam');
    await kapandi();
    expect(yazilan(i).map((x) => x[1])).toMatchObject([{ malzemeId: 9 }, { malzemeId: 10 }]);
    await screen.findByText(/2 satır teslim edildi/);
  });

  it('okutulan parça iki satırda duruyorsa (kalitesi ayrı) biri seçilmez, satırdan seçilmesi istenir', async () => {
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6 }), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6, kaliteDurumu: 'sartli' })];
    await kur(MALZEME('LOT:ORN-6', 10, 6));
    bas('Teslim et: Örnek mil, 12 adet', 'Teslim et');
    const kutu = await kontrolKutusu();
    expect(await okutTon('LOT:ORN-6')).toBe('uyari');
    expect([within(kutu).getAllByRole('listitem').length, kutu.textContent]).toEqual([1, expect.stringContaining('birden çok satırda duruyor')]);
  });

  it('yer etiketi okunurken kutu kapanıp yenisi açılırsa yeni kutuyu onaylamaz', async () => {
    let coz: () => void = () => undefined;
    sepet = [s()];
    const i = await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=LOC%3AIST-4': () => new Promise((r) => { coz = () => { r(json(200, { tur: 'yer', yer: { ...uc(4), tur: 'istasyon' }, satirlar: null })); }; }) });
    bas(/^Teslim et/, 'Teslim et');
    await kontrolKutusu();
    let c: Promise<unknown> = Promise.resolve();
    await act(async () => { c = ekran!.okut('LOC:IST-4'); await new Promise((r) => { setTimeout(r, 5); }); });
    await onayla('Vazgeç');
    await kapandi();
    bas(/^Teslim et/, 'Teslim et');
    await kontrolKutusu();
    await act(async () => { coz(); await c; });
    expect([yazilan(i), ekran!.acik]).toEqual([[], true]);
  });

  it('sayı kutusu ya da neden alanı seçiliyken okutulan yer etiketi alana yazılmaz, kutuya gider', async () => {
    gelenler = [t(1)]; isler = [is([m({ yolda: '15.000' })])];
    const i = await kur(YER(3, 'Freze 3'));
    const elOkut = async (alan: HTMLElement, kod: string) => {
      const once = (alan as HTMLInputElement).value;
      let saat = performance.now() + 1000;
      await act(async () => {
        for (const key of [...kod, 'Enter']) {
          const o = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
          Object.defineProperty(o, 'timeStamp', { value: (saat += 5) });
          alan.dispatchEvent(o);
          expect(o.defaultPrevented, key).toBe(true);
        }
        await new Promise((r) => { setTimeout(r, 20); });
      });
      return [once, (alan as HTMLInputElement).value];
    };
    bas(/^Teslim al/, 'Malzeme');
    const kutu = await kontrolKutusu();
    fireEvent.click(within(kutu).getByRole('button', { name: /Almıyorum$/ }));
    expect(await elOkut(within(kutu).getByRole('textbox', { name: 'Neden almıyorsun' }), 'LOC:IST-3')).toEqual(['', '']);
    expect(kutu.textContent).toContain('önce satırı tamamla');
    expect(yazilan(i)).toEqual([]);
    fireEvent.click(within(kutu).getByRole('button', { name: 'Alıyorum' }));
    expect(await elOkut(within(kutu).getByRole('textbox', { name: 'Gelen adet' }), 'LOC:IST-3')).toEqual(['15', '15']);
    await kapandi();
    expect(yazilan(i)).toHaveLength(1);
  });

  it('kutu açıkken okutulan etiket yeni kutu açmaz; iş değişince kutu kayıtsız kapanır', async () => {
    gelenler = [t(1)]; sepet = [s()];
    const i = await kur();
    bas(/^Teslim et/, 'Teslim et');
    await kontrolKutusu();
    let c: unknown;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await act(async () => { c = await ekran!.okut('TS:1'); });
    expect(c).toEqual({ hal: 'kutu', ton: 'hata' });
    const YANLIS = 'Kaydedilmedi: bu etiket bu kutuya ait değil';
    expect((await kontrolKutusu()).textContent).toContain(YANLIS);
    // Kırmızı satır süreyle kalkmaz; dokunuş kaldırır.
    act(() => { vi.advanceTimersByTime(60_000); });
    vi.useRealTimers();
    expect((await kontrolKutusu()).textContent).toContain(YANLIS);
    fireEvent.pointerDown(await kontrolKutusu());
    expect((await kontrolKutusu()).textContent).not.toContain(YANLIS);
    act(() => { isSec(2); });
    await kapandi();
    expect([yazilan(i), ekran!.acik]).toEqual([[], false]);
  });

  it('okunamayınca satır ve sayı yazılmaz, sıradaki iş "okunamadı"; yetkisizde ve kapsam dışında nedeni yazar', async () => {
    sepet = [s()];
    await kur({ 'GET /stok/teslim-kutusu/is-malzemeleri?istasyonId=3': () => json(500, { kod: 'HATA', mesaj: 'x' }) }, OPERATOR, '');
    await waitFor(() => { expect(bolge('Teslim et').textContent).toContain('Malzeme okunamadı'); });
    expect([ekran!.siradaki, screen.queryByText('Örnek mil')]).toEqual([{ hal: 'okunamadi' }, null]);
    cleanup();
    await kur({}, { ...OPERATOR, islemler: [] }, '');
    await waitFor(() => { expect(bolge('Malzeme').textContent).toContain('yetkin yok'); });
    expect(ekran!.siradaki).toEqual({ hal: 'yetki-yok' });
    cleanup();
    await kur({ 'GET /stok/teslim-kutusu': () => json(200, { gelenler, gonderdiklerim, istasyonlar: [], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] }) }, OPERATOR, '');
    await waitFor(() => { expect(bolge('Malzeme').textContent).toContain('senin istasyonların arasında değil'); });
  });

  it('okunmuş ekran sonradan okunamazsa sıradaki iş eski listeden önerilmez', async () => {
    gelenler = [t(1)];
    let bozuk = false;
    await kur({ 'GET /stok/teslim-kutusu/sepet?istasyonId=3': () => (bozuk ? json(500, { kod: 'HATA', mesaj: 'x' }) : json(200, { istasyon: { id: 3, kod: 'IST-3', ad: 'Freze 3' }, emirler: [], satirlar: [] })) });
    expect(ekran!.siradaki.hal).toBe('var');
    bozuk = true;
    act(() => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
    await waitFor(() => { expect(ekran!.siradaki).toEqual({ hal: 'okunamadi' }); });
  });

  it('malzeme işleri terminale cümlesi ve sayısıyla gider; görev düğmesi satırın kutusunu açar (4870 M9)', async () => {
    gelenler = [t(1)]; isler = [is([m({ yolda: '15.000' })])]; sepet = [s(), s({ partiId: 6 })];
    const i = await kur();
    expect(ekran!.siradaki).toEqual({ hal: 'var', isler: [
      { eylem: 'al', n: 1, metin: 'Örnek çubuk, 15 adet' }, { eylem: 'iste', n: 1, metin: 'Örnek çubuk, 15 adet' }, { eylem: 'gonder', n: 2, metin: 'Örnek mil, 12 adet ve 1 satır daha' },
    ] });
    act(() => { ekran!.yap('gonder'); });
    expect(within(await kontrolKutusu()).getAllByRole('listitem')).toHaveLength(2);
    act(() => { ekran!.yap('iste'); });
    expect(within(await kontrolKutusu()).getAllByRole('listitem'), 'açık kutunun üstüne ikincisi açılmaz').toHaveLength(2);
    await onayla(/^Teslim et ve etiket bas/);
    await kapandi();
    expect(yazilan(i)).toHaveLength(2);
  });

  it('yazma sürerken iş değişirse kalan satır gönderilmez ve kaçının yazıldığı söylenir; cevabı gelmeyen "yazılmadı" sayılmaz (4870 M4)', async () => {
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6 }), s({ malzemeId: 11, ad: 'Örnek pim', partiId: 7 })];
    for (const [cevap, soz] of [
      [() => json(200, { teslim: t(51) }), 'Kutu kapandı: 1 yazıldı, 2 yazılmadı.'], [() => Promise.reject(new TypeError('ağ')), 'Kutu kapandı: 0 yazıldı, 2 yazılmadı, 1 satırın sonucu bilinmiyor.'],
    ] as const) {
      let birak: () => void = () => undefined;
      const bekle = new Promise<void>((r) => { birak = r; });
      const i = await kur({ 'POST /stok/teslimler/gonder': () => bekle.then(cevap) });
      act(() => { ekran!.yap('gonder'); });
      await onayla(/^Teslim et ve etiket bas/);
      await waitFor(() => { expect(yazilan(i)).toHaveLength(1); });
      act(() => { isSec(2); });
      await act(async () => { birak(); await Promise.resolve(); });
      // Bağlantı hatası aynı kimlikle kısa aralarla yeniden denenir; sonucu ondan sonra belli olur.
      await screen.findByText(soz, undefined, { timeout: 15_000 });
      await kapandi();
      expect(new Set(yazilan(i).map((x) => (x[1] as { malzemeId: number }).malzemeId)), 'yalnız ilk satır gitti').toEqual(new Set([9]));
      cleanup();
    }
  }, 40_000);

  it('kayıt listeye yansımadan görev söylenmez, satırın düğmesi basılmaz; yansıyınca kalan miktar sorulur (4870 M10)', async () => {
    sepet = [s({ miktar: '10.000' })]; gelenler = [t(1)];
    let gitti = false, birak: () => void = () => undefined;
    await kur({
      'POST /stok/teslimler/1/teslim-al': () => { gitti = true; sepet = [s({ miktar: '6.000' })]; return json(200, { teslim: t(1) }); },
      'GET /stok/teslim-kutusu/sepet?istasyonId=3': async () => {
        if (gitti) await new Promise<void>((r) => { birak = r; });
        return json(200, { istasyon: { id: 3, kod: 'IST-3', ad: 'Freze 3' }, emirler: [], satirlar: sepet });
      },
    });
    act(() => { ekran!.yap('al'); });
    await onayla('Teslim al');
    await kapandi();
    expect(ekran!.siradaki).toEqual({ hal: 'bekliyor' });
    expect((dugme(/^Teslim et: Örnek mil, 10 adet/, 'Teslim et') as HTMLButtonElement).disabled).toBe(true);
    act(() => { ekran!.yap('gonder'); });
    expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull();
    await act(async () => { birak(); await Promise.resolve(); });
    await waitFor(() => { expect((dugme(/^Teslim et: Örnek mil, 6 adet/, 'Teslim et') as HTMLButtonElement).disabled).toBe(false); });
  });

  it('görevden açılan kutu eski sayıyla göndermez: sayı yeniden okunur, değiştiyse kutu söyler (4698)', async () => {
    sepet = [s({ miktar: '3.000' })];
    const i = await kur();
    sepet = [s({ miktar: '18.000' })];
    act(() => { ekran!.yap('gonder'); });
    await screen.findByText(/Sayı değişti: şimdi 18\b/);
    await onayla('Yeni hâlini göster');
    await onayla('Teslim et ve etiket bas');
    await kapandi();
    expect(yazilan(i).map((x) => (x[1] as { miktar: string }).miktar)).toEqual(['18.000']);
  });

  it('üç satırın biri kendi yer etiketiyle gidince kalan ikisi öteki etiketle birlikte gider', async () => {
    const MONTAJ = { istasyonId: 5, kod: 'IST-5', ad: 'Montaj', opNo: 30 };
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6, sonraki: MONTAJ }), s({ malzemeId: 11, ad: 'Örnek pim', partiId: 7, sonraki: MONTAJ })];
    const i = await kur({ ...YER(4, 'Taşlama'), ...YER(5, 'Montaj') });
    bas('Sonraki istasyona teslim et (3)', 'Teslim et');
    expect((await kontrolKutusu()).closest('[role=dialog]')!.textContent).toContain('yalnız oraya gidenler kaydedilir');
    expect(await okutTon('LOC:IST-4')).toBe('tamam');
    expect(await okutTon('LOC:IST-5')).toBe('tamam');
    await kapandi();
    expect(yazilan(i).map((x) => (x[1] as { malzemeId: number }).malzemeId)).toEqual([9, 10, 11]);
    expect(await screen.findByText(/2 satır teslim edildi/), 'kalan ikisi tek iletiyle').toBeTruthy();
  });

  it('madde 18: cevabı kaybolan gönderim başka kutuya okutularak eklenince de eski kimliğiyle gider', async () => {
    let kopuk = true;
    sepet = [s(), s({ malzemeId: 10, ad: 'Örnek kapak', partiId: 6 })];
    const i = await kur({ ...YER(4, 'Taşlama'), ...MALZEME('LOT:ORN-6', 10, 6), 'POST /stok/teslimler/gonder': () => (kopuk ? Promise.reject(new TypeError('ağ')) : json(200, { teslim: t(51) })) });
    bas(/^Teslim et: Örnek kapak/, 'Teslim et');
    await kontrolKutusu();
    expect(await okutTon('LOC:IST-4')).toBe('hata');
    fireEvent.click(within(await kontrolKutusu()).getByText('Kapat'));
    await kapandi();
    kopuk = false;
    bas(/^Teslim et: Örnek mil/, 'Teslim et');
    await kontrolKutusu();
    expect(await okutTon('LOT:ORN-6')).toBe('tamam');
    expect(await okutTon('LOC:IST-4')).toBe('tamam');
    const kimlikler = i.filter((x) => x.yontem === 'POST').map((x) => x.govde as { malzemeId: number; kaynakKimligi: string }).filter((g) => g.malzemeId === 10).map((g) => g.kaynakKimligi);
    // İstek katmanı kopan isteği kendisi de yineler; hepsi aynı kimliktir.
    expect([kimlikler.length > 1, new Set(kimlikler).size]).toEqual([true, 1]);
  });
});

describe('5427 Hatalı, kalite bekliyor', () => {
  const YER = { ad: 'Freze 3', hedef: null, teslimNo: null, zaman: null, teslim: null };
  const h = (id: number, ek: Partial<BekleyenHatali> = {}): BekleyenHatali => ({
    id, lotNo: `ORN-L-H0${String(id)}`, opNo: 50, adet: 1, neden: 'ORN çizik', karar: null, zaman: '2026-12-28T10:00:00+03:00', etiket: 'basildi', uretimEmri: { id: 1, emirNo: 'ORN-UE-1' },
    yer: { ...YER, durum: 'ayrilmadi' }, sonraki: null, adimAd: 'Görsel muayene', urunAd: 'Örnek mil', ...ek,
  });
  const yolda = (id: number) => h(id, { yer: { ...YER, durum: 'yolda', hedef: 'Kalite', teslimNo: 'TS-77', teslim: { id: 77, surum: 4 } } });
  const BOLUM = 'Hatalı, kalite bekliyor';
  const cevap = { yer: { ...YER, durum: 'yolda', hedef: 'Kalite', teslimNo: 'TS-77', teslim: { id: 77, surum: 1 } }, uyari: null };
  const teslimUclari = (govde: () => Response = () => json(200, cevap)): Yollar => Object.fromEntries([5, 6].map((id) => [`POST /stok/hatali-parcalar/${String(id)}/kaliteye-teslim`, govde]));

  it('iki hatalı tek satırdır: adet, numara, operasyon yazar; geri verilmez; ikisi birlikte kaliteye teslim edilir', async () => {
    hatalilar = [h(5), h(6)];
    const i = await kur(teslimUclari());
    const satir = await screen.findByRole('region', { name: BOLUM });
    for (const metin of ['2 adet', 'H05, H06', 'OP 50 Görsel muayene', 'Kaliteye teslim edilmedi', 'ORN-L-H05, H06', 'Örnek mil · ORN-UE-1']) expect(satir.textContent).toContain(metin);
    expect(within(bolge('Diğer')).queryByRole('button', { name: /^Geri ver/ })).toBeNull();
    expect(ekran!.digerSayisi).toBe(1);
    bas('Kaliteye teslim et: H05, H06, 2 adet', 'Diğer');
    expect(within(await kontrolKutusu()).getAllByText(/^ORN-L-H0/)).toHaveLength(2);
    expect(yazilan(i)).toEqual([]);
    hatalilar = [yolda(5), yolda(6)];
    await onayla(/^Teslim et/);
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/hatali-parcalar/5/kaliteye-teslim', {}], ['/stok/hatali-parcalar/6/kaliteye-teslim', {}]]);
    await waitFor(() => { expect(bolge(BOLUM).textContent).toContain('Kaliteye yolda'); });
    expect(ekran!.digerSayisi).toBe(0);
  });

  it('birden çok kalite istasyonu varsa bir kez sorulur, seçim kutudaki bütün parçalara gider', async () => {
    hatalilar = [h(5), h(6)];
    const yollar: Yollar = Object.fromEntries([5, 6].map((id) => [`POST /stok/hatali-parcalar/${String(id)}/kaliteye-teslim`, (g: unknown) => (g as { hedefIstasyonId?: number }).hedefIstasyonId === undefined
      ? json(400, { kod: 'IS_KURALI', mesaj: 'Kalite istasyonunu seç.', ayrinti: { neden: 'kalite-istasyonu-secilmeli', istasyonlar: [{ id: 40, ad: 'Kalite 1' }, { id: 41, ad: 'Kalite 2' }] } }) : json(200, cevap)]));
    const i = await kur(yollar);
    await screen.findByRole('region', { name: BOLUM });
    bas(/^Kaliteye teslim et/, 'Diğer');
    await onayla(/^Teslim et/);
    fireEvent.click(await screen.findByRole('button', { name: 'Kalite 2' }));
    await onayla(/^Teslim et/);
    await kapandi();
    expect(yazilan(i).filter(([, g]) => (g as { hedefIstasyonId?: number }).hedefIstasyonId !== undefined)).toEqual([
      ['/stok/hatali-parcalar/5/kaliteye-teslim', { hedefIstasyonId: 41 }], ['/stok/hatali-parcalar/6/kaliteye-teslim', { hedefIstasyonId: 41 }],
    ]);
  });

  it('yoldaki geri çekilir; karantinadaki düğmesiz durur', async () => {
    hatalilar = [yolda(5), h(6, { yer: { ...YER, durum: 'karantinada', ad: 'Karantina 1' } })];
    const i = await kur({ 'POST /stok/teslimler/77/iptal-et': () => json(200, { teslim: t(77) }) });
    const liste = await screen.findByRole('list', { name: BOLUM });
    expect(within(liste).getAllByRole('listitem').map((x) => /Kaliteye yolda|Karantinada/.exec(x.textContent)?.[0])).toEqual(['Kaliteye yolda', 'Karantinada']);
    expect(within(liste).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(within(liste).getByRole('button', { name: 'ORN-L-H05: geri çek' }));
    await waitFor(() => { expect(yazilan(i)).toEqual([['/stok/teslimler/77/iptal-et', { surum: 4 }]]); });
  });

  it('liste okunamazsa neden yazar, malzeme satırları durur; hatalı yoksa başlık çıkmaz', async () => {
    await kur({ 'GET /stok/hatali-parcalar/teslim-bekleyenler?istasyonId=3&hepsi=1': () => json(500, { kod: 'BEKLENMEYEN', mesaj: 'Deneme hatası' }) });
    await screen.findByText(/Hatalı parçalar okunamadı/);
    expect(bolge('Malzeme').textContent).toContain('burada 10 / 40 adet');
    cleanup();
    await kur();
    expect(screen.queryByRole('region', { name: BOLUM })).toBeNull();
  });

  it('teslim kutusu açıkken okutulan etiket işlenmez, nedeni söylenir; istasyon işi değişince kutu kapanır', async () => {
    hatalilar = [h(5)]; gelenler = [t(1)];
    const i = await kur(teslimUclari());
    await screen.findByRole('region', { name: BOLUM });
    bas(/^Kaliteye teslim et/, 'Diğer');
    await kontrolKutusu();
    await act(async () => { expect(await ekran!.okut('TS:1')).toEqual({ hal: 'once-malzeme', ileti: 'Etiket işlenmedi: önce hatalı parça teslimi penceresini bitir ya da kapat.' }); });
    act(() => { isSec(2); });
    await kapandi();
    expect(yazilan(i)).toEqual([]);
  });

  const fasonSepeti = () => [s({ sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'Kaplama', fason: { isEmriId: 70, cikisAlani: true, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }] } } })];
  const tasima: Yollar = { 'GET /stok/fason-adimlari/70/tasima': () => json(200, {
    isEmriId: 70, uretimEmriId: 1, birakmalar: [], teslimAlir: false, emirNo: 'ORN-UE-1', opNo: 30, adim: 'Kaplama', firmaAd: null, alanda: 0, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }],
    kaynaklar: [{ konumId: 23, istasyonId: 3, ad: 'Freze 3', malzemeId: 9, statuId: 2, dallar: [], kalan: 12, birakilabilir: 12, alinir: true }] }) };
  for (const once of ['fason', 'hatali'] as const) it(`${once} penceresi açıkken görev ve okutma yeni pencere açmaz, kapat kapatır`, async () => {
    hatalilar = [h(5)]; gelenler = [t(1)]; sepet = fasonSepeti(); isler = [is([m({ yolda: '15.000' })])];
    const i = await kur({ ...teslimUclari(), ...tasima });
    await screen.findByRole('region', { name: BOLUM });
    const g = ekran!.siradaki;
    const e = g.hal === 'var' ? g.isler[0]!.eylem : null;
    expect(e).not.toBeNull();
    if (once === 'fason') bas(/^Çıkış alanına bırak/, 'Teslim et'); else bas(/^Kaliteye teslim et/, 'Diğer');
    await waitFor(() => { expect(ekran!.acik).toBe(true); });
    await waitFor(() => { expect(screen.getAllByRole('dialog')).toHaveLength(1); });
    act(() => { ekran!.yap(e!); });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    await act(async () => { expect(await ekran!.okut('TS:1')).toMatchObject({ hal: 'once-malzeme' }); });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(ekran!.digerSayisi).toBe(1);
    act(() => { ekran!.kapat(); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(ekran!.acik).toBe(false);
    expect(yazilan(i)).toEqual([]);
    act(() => { ekran!.yap(e!); });
    await screen.findAllByRole('dialog');
  });
});
