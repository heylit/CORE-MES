import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IsMalzemeleriCevabi, IstasyonSepetiSatiri, Teslim } from '#paylasilan/sozlesme/stok.ts';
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

let isler: Is[] = [], gelenler: Teslim[] = [], gonderdiklerim: Teslim[] = [], sepet: IstasyonSepetiSatiri[] = [], gelecek: (typeof ONCEKI)[] = [], depolar: { id: number; kod: string; ad: string }[] = [];
let ekran: ReturnType<typeof useIsim> | null = null;
let isSec: (id: number) => void = () => undefined;
const bitti = vi.fn<(x: TeslimSonucu) => void>();
beforeEach(() => { isler = [is([m()])]; gelenler = []; gonderdiklerim = []; sepet = []; gelecek = []; depolar = [{ id: 900, kod: 'ORN-DEPO', ad: 'Depo' }]; ekran = null; bitti.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Terminal() {
  const [emir, setEmir] = useState(1);
  isSec = setEmir;
  const x = useIsim({ istasyonKodu: 'IST-3', uretimEmriId: emir, opNo: 20, bitti });
  ekran = x;
  return <><section aria-label="Malzeme">{x.malzeme}</section><section aria-label="Gönder">{x.gonder}</section><section aria-label="Diğer">{x.diger}</section>{x.pencere}</>;
}
type Yollar = Parameters<typeof sunucuKur>[1];
async function kur(ek: Yollar = {}, kisi = OPERATOR, bekle = 'İşin malzemesi'): Promise<Istek[]> {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu': () => json(200, { gelenler, gonderdiklerim, istasyonlar: [{ id: 3, kod: 'IST-3', ad: 'Freze 3' }], hedefIstasyonlar: [{ id: 4, kod: 'IST-4', ad: 'Taşlama' }, { id: 5, kod: 'IST-5', ad: 'Montaj' }], depoKonumlari: depolar, araAlanlar: [] }),
    'GET /stok/teslim-kutusu/is-malzemeleri?istasyonId=3': () => json(200, { isler }),
    'GET /stok/teslim-kutusu/sepet?istasyonId=3': () => json(200, { istasyon: { id: 3, kod: 'IST-3', ad: 'Freze 3' }, emirler: [], satirlar: sepet }),
    'GET /stok/teslim-kutusu/sepet/gelecek?istasyonId=3': () => json(200, { satirlar: gelecek }),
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
    bas(/^Gönder/, 'Gönder');
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).toContain('Taşlama');
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '13' } });
    expect(kutu.textContent).toContain('Burada 12 var, fazlası taşınamaz.');
    fireEvent.click(within(kutu).getByRole('button', { name: 'Önce satırı tamamla' }));
    expect(yazilan(i)).toEqual([]);
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '5' } });
    await onayla('Gönder ve etiket bas');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/gonder', { malzemeId: 9, miktar: '5', partiId: 5, statuId: 2, kaynak: { istasyonId: 3 }, hedef: { istasyonId: 4 }, not: null, uretimEmriId: 1, kaliteDurumu: 'sartli' }]]);
  });

  it('son adımda depo birden çoksa yer seçilmeden gönderilmez', async () => {
    sepet = [s({ sonraki: null, sonrakiYok: 'son-adim' })]; depolar = [...depolar, { id: 901, kod: 'ORN-DEPO-2', ad: 'Depo 2' }];
    const i = await kur();
    bas(/^Gönder/, 'Gönder');
    const kutu = await kontrolKutusu();
    expect(kutu.textContent).toContain('Nereye gideceğini seç.');
    await sec('Teslim yeri', 'k:901', within(kutu));
    await onayla('Gönder ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ hedef: { konumId: 901 }, uretimEmriId: 1 });
  });

  it('karar bekleyen, red ve fason satırında düğme yok, nedeni yazar', async () => {
    sepet = [s({ kaliteDurumu: 'karar_bekliyor' }), s({ kaliteDurumu: 'red' }), s({ statuId: 3, sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'Kaplama' } })];
    await kur();
    const b = bolge('Gönder');
    expect(within(b).queryAllByRole('button')).toEqual([]);
    for (const x of ['Kalite karar verince gönderilir', 'Kalite ayırdı, gönderilmez', 'OP 30 Kaplama']) expect(b.textContent).toContain(x);
  });

  it('artan hammadde yalnız depoya geri verilir ve emirsiz gider', async () => {
    sepet = [s({ koken: 'teslim', uretimEmriId: 8, statuId: null })];
    const i = await kur();
    expect(within(bolge('Diğer')).queryByRole('button', { name: /^Gönder/ })).toBeNull();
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
    bas(/^Gönder/, 'Gönder');
    let kutu = await kontrolKutusu();
    fireEvent.change(within(kutu).getByRole('textbox', { name: 'Giden adet' }), { target: { value: '5' } });
    await sec('Teslim yeri', 'i:5', within(kutu));
    fireEvent.click(within(kutu).getByRole('button', { name: 'Vazgeç' }));
    await kapandi();
    bas(/^Gönder/, 'Gönder');
    kutu = await kontrolKutusu();
    expect((within(kutu).getByRole('textbox', { name: 'Giden adet' }) as HTMLInputElement).value).toBe('12');
    await onayla('Gönder ve etiket bas');
    await kapandi();
    expect(yazilan(i)[0]![1]).toMatchObject({ miktar: '12.000', hedef: { istasyonId: 4 } });
  });

  it('gönderilen teslimin etiketi istenir: tek satırda kendi iletisi, toplu gönderimde hepsi tek iletide', async () => {
    let no = 60;
    const gonder = { 'POST /stok/teslimler/gonder': () => { no += 1; return json(200, { teslim: t(no) }); } };
    sepet = [s(), s({ partiId: 6 })];
    await kur(gonder);
    bas('Sonraki istasyona gönder (2)', 'Gönder');
    await onayla('Gönder ve etiket bas (2)');
    await kapandi();
    expect(await screen.findByText(/2 satır gönderildi\. Teslim açıldı · TS-61, TS-62;/)).toBeTruthy();
    cleanup();
    sepet = [s()];
    await kur(gonder);
    bas(/^Gönder/, 'Gönder');
    await onayla('Gönder ve etiket bas');
    await kapandi();
    expect(await screen.findByText(/^Teslim açıldı · TS-63;/)).toBeTruthy();
  });

  it('kişi değişince ve terminal kapat deyince kutu kayıtsız kapanır', async () => {
    sepet = [s()];
    const kisi = { ...OPERATOR };
    const i = await kur({}, kisi);
    bas(/^Gönder/, 'Gönder');
    await kontrolKutusu();
    act(() => { ekran!.kapat(); });
    await kapandi();
    bas(/^Gönder/, 'Gönder');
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
    expect(within(bolge('Diğer')).getAllByRole('heading').map((h) => h.textContent)).toEqual(['İşi belli olmayan gelen 1', 'Öteki işler 1']);
    expect(within(bolge('Diğer')).getByRole('group').textContent).toContain('Gönderdim, alınmadı1');
    expect(bolge('Öteki işler').textContent).toContain('ORN-UE-2');
    bas(/^Geri çek/, 'Diğer');
    await onayla('Geri çek');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/4/iptal-et', { surum: 3 }]]);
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
    bas('Sonraki istasyona gönder (2)', 'Gönder');
    const kutu = await kontrolKutusu();
    fireEvent.click(within(kutu).getAllByRole('button', { name: 'Örnek mil: Listeden çıkar' })[0]!);
    expect(within(kutu).queryByRole('button', { name: /Listeden çıkar/ })).toBeNull();
    await onayla('Gönder ve etiket bas');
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

  it('kutu açıkken okutulan etiket yeni kutu açmaz; iş değişince kutu kayıtsız kapanır', async () => {
    gelenler = [t(1)]; sepet = [s()];
    const i = await kur();
    bas(/^Gönder/, 'Gönder');
    await kontrolKutusu();
    let c: unknown;
    await act(async () => { c = await ekran!.okut('TS:1'); });
    expect(c).toEqual({ hal: 'kutu' });
    expect((await kontrolKutusu()).textContent).toContain('Okutulan etiket işlenmedi');
    expect(i.some((x) => x.yol.includes('kod-coz'))).toBe(false);
    act(() => { isSec(2); });
    await kapandi();
    expect([yazilan(i), ekran!.acik]).toEqual([[], false]);
  });

  it('okunamayınca satır ve sayı yazılmaz, sıradaki iş "okunamadı"; yetkisizde ve kapsam dışında nedeni yazar', async () => {
    sepet = [s()];
    await kur({ 'GET /stok/teslim-kutusu/is-malzemeleri?istasyonId=3': () => json(500, { kod: 'HATA', mesaj: 'x' }) }, OPERATOR, '');
    await waitFor(() => { expect(bolge('Gönder').textContent).toContain('Malzeme okunamadı'); });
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
    expect(ekran!.siradaki.hal).toBe('is');
    bozuk = true;
    act(() => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
    await waitFor(() => { expect(ekran!.siradaki).toEqual({ hal: 'okunamadi' }); });
  });

  it('sıradaki iş: önce gelen, sonra eksik; eksik yoksa gönderilecek', async () => {
    gelenler = [t(1)]; isler = [is([m({ yolda: '15.000' })])]; sepet = [s()];
    await kur();
    expect(ekran!.siradaki).toMatchObject({ hal: 'is', eylem: 'al', parca: { miktar: '15.000' } });
  });
});
