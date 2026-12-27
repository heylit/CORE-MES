import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { Teslim } from '#paylasilan/sozlesme/stok.ts';
import { acEkran, json, kontrolKutusu, onayla, ornekTeslim, sunucuKur, type Istek } from './test-ortak.tsx';
import { OTURUM_BITTI } from '../../ortak/veri/api.ts';
import { useTeslimOnayi, type OkutmaCevabi } from './teslim-onayi.tsx';
import type { TeslimSonucu } from './teslim-onayi-kurallar.ts';

const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek'] };
const uc = (id: number) => ({ konumId: 20 + id, kod: `IST-${String(id)}`, ad: `Freze ${String(id)}`, istasyonId: id });
const t = (id: number, ek: Partial<Teslim> = {}): Teslim => ornekTeslim({ id, no: `TS-${String(id)}`, malzemeAd: `Örnek ${String(id)}`, miktar: '20.000', kaynak: uc(2), hedef: uc(3), uretimEmriId: 30, surum: 3, ...ek });
const hata = (durum: number, mesaj: string) => json(durum, { kod: 'CAKISMA', mesaj });

let yolda: Teslim[] = [];
let okut: (kod: string) => Promise<OkutmaCevabi> = () => Promise.reject(new Error('kurulmadı'));
let istasyonSec: (kod: string) => void = () => undefined;
let tazele: () => void = () => undefined;
let kutuAcik = false;
const bitti = vi.fn<(s: TeslimSonucu) => void>();
beforeEach(() => { yolda = [t(1)]; kutuAcik = false; bitti.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function Terminal() {
  const [istasyon, setIstasyon] = useState('IST-3');
  const o = useTeslimOnayi({ istasyonKodu: istasyon, bitti });
  okut = o.okut; istasyonSec = setIstasyon; kutuAcik = o.acik;
  return <>{o.pencere}</>;
}
type Yollar = Parameters<typeof sunucuKur>[1];
async function kur(ek: Yollar = {}, kisi = OPERATOR): Promise<Istek[]> {
  const istekler = sunucuKur(kisi, {
    'GET /stok/teslim-kutusu': () => json(200, { gelenler: yolda, istasyonlar: [{ id: 3, kod: 'IST-3', ad: 'Freze 3' }, { id: 4, kod: 'IST-4', ad: 'Freze 4' }], hedefIstasyonlar: [], depoKonumlari: [], araAlanlar: [] }),
    'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => json(200, { tur: 'teslim', kod: 'TS:1', teslim: yolda[0] ?? t(1), eylem: yolda.length > 0 ? 'teslim-al' : 'isi-ac', guncel: null, adim: { opNo: 10, isEmriId: 7 } }),
    'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A2': () => json(200, { tur: 'teslim', kod: 'TS:2', teslim: t(2), eylem: 'teslim-al', guncel: null, adim: null }),
    ...Object.fromEntries([3, 4].map((id) => [`GET /stok/teslim-kutusu/kod-coz?kod=LOC%3AIST-${String(id)}`, () => json(200, { tur: 'yer', yer: { ...uc(id), tur: 'istasyon' }, satirlar: null })])),
    'GET /stok/teslim-kutusu/kod-coz?kod=RP%3A12': () => json(200, { tur: 'malzeme', malzeme: { id: 901, kod: 'ORN-1', ad: 'Örnek', birim: 'adet' }, parti: null, yerler: [], gelenler: yolda, kartSatirlari: [], refakat: { id: 12, etiket: 'ORN-RP-12', uretimEmriId: 30 } }),
    'GET /stok/teslim-kutusu/kod-coz?kod=ORN': () => json(200, { tur: 'bilinmiyor', kod: 'ORN' }),
    'GET /stok/teslimler/baslatma-karti': () => json(200, { refakatPartisiId: 12, etiket: 'ORN-RP-12' }),
    ...Object.fromEntries([1, 2, 3].flatMap((id) => [
      [`POST /stok/teslimler/${String(id)}/teslim-al`, () => { yolda = yolda.filter((x) => x.id !== id); return json(200, { teslim: t(id) }); }],
      [`POST /stok/teslimler/${String(id)}/reddet`, () => { yolda = yolda.filter((x) => x.id !== id); return json(200, { teslim: t(id) }); }],
    ])),
    ...ek,
  });
  acEkran(<Terminal />);
  tazele = () => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); };
  await waitFor(() => { expect(istekler.some((i) => i.yol === (kisi.islemler.length > 0 ? '/stok/teslim-kutusu' : '/oturum'))).toBe(true); });
  await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
  return istekler;
}
const oku = async (kod: string): Promise<OkutmaCevabi> => { let c: OkutmaCevabi | undefined; await act(async () => { c = await okut(kod); }); return c!; };
const yazilan = (i: Istek[]) => i.filter((x) => x.yontem === 'POST').map((x) => [x.yol, x.govde]);
const kapandi = () => waitFor(() => { expect(screen.queryByRole('list', { name: 'Kontrol et' })).toBeNull(); });
const satir = async (n: number) => within((await kontrolKutusu())).getAllByRole('listitem')[n]!;

describe('4868 okutunca onay kutusu', () => {
  it('okutmak yazmaz; onaylanınca bir kez yazılır, sonuç kartı ve kimlikleriyle bir kez bildirilir', async () => {
    const i = await kur();
    expect(await oku('TS:1')).toEqual({ hal: 'kutu', ton: 'tamam' });
    await kontrolKutusu();
    expect([yazilan(i), kutuAcik]).toEqual([[], true]);
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '20.000' }]]);
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toEqual({ kart: { id: 12, etiket: 'ORN-RP-12', uretimEmriId: 30 }, alinan: 1, alinmayan: 0, hatalar: [], buradakiMalzemeler: [901], alinanMiktar: '20', alinanTeslimIdler: [1], tamam: true });
    expect(kutuAcik).toBe(false);
  });

  it('Vazgeç yazmaz ve sonuç bildirmez', async () => {
    const i = await kur();
    await oku('TS:1');
    await onayla('Vazgeç');
    await kapandi();
    expect([yazilan(i), bitti.mock.calls]).toEqual([[], []]);
  });

  it('kutu açmayan beş hâl: yolda teslim yok, benim değil, yetki yok, bağlantı yok, okunamadı', async () => {
    yolda = [];
    await kur();
    expect(await oku('TS:1')).toEqual({ hal: 'yolda-yok', is: { kart: { id: 12, etiket: 'ORN-RP-12', uretimEmriId: 30 }, buradakiMalzemeler: [901] }, ileti: null });
    expect(await oku('RP:12')).toMatchObject({ hal: 'yolda-yok', is: { kart: { id: 12 } } });
    expect(await oku('ORN')).toEqual({ hal: 'benim-degil' });
    cleanup();
    await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => Promise.reject(new TypeError('ağ')), 'GET /stok/teslim-kutusu/kod-coz?kod=RP%3A12': () => hata(422, 'Kart okunamadı.') });
    expect(await oku('TS:1')).toEqual({ hal: 'baglanti-yok' });
    expect(await oku('RP:12')).toEqual({ hal: 'okunamadi', ileti: 'Kart okunamadı.', sunucu: true });
    cleanup();
    await kur({}, { ...OPERATOR, islemler: [] });
    expect(await oku('TS:1')).toEqual({ hal: 'yetki-yok' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sayı: eksi ve yazarak azaltılır, kalanı söylenir; boş sayıyla yazılmaz; yazılan sayı gider', async () => {
    const i = await kur();
    await oku('TS:1');
    const s = await satir(0);
    fireEvent.click(within(s).getByRole('button', { name: 'Azalt' }));
    const kutu = within(s).getByRole<HTMLInputElement>('textbox', { name: 'Gelen adet' });
    expect([kutu.value, s.textContent]).toEqual(['19', expect.stringContaining('Gönderilen 20; 1 gönderende kalır.')]);
    fireEvent.change(kutu, { target: { value: '' } });
    await onayla('Önce satırı tamamla');
    expect([document.activeElement, yazilan(i)]).toEqual([kutu, []]);
    fireEvent.change(kutu, { target: { value: '18' } });
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '18' }]]);
    await waitFor(() => { expect(bitti.mock.calls[0]![0].alinanMiktar).toBe('18'); });
  });

  it('fazla yalnız yazılarak girilir, uyarısıyla ve onay alanıyla gider', async () => {
    const i = await kur();
    await oku('TS:1');
    const s = await satir(0);
    expect(within(s).getByRole<HTMLButtonElement>('button', { name: 'Artır' }).disabled).toBe(true);
    fireEvent.change(within(s).getByRole('textbox', { name: 'Gelen adet' }), { target: { value: '22' } });
    expect(s.textContent).toContain('2 fazla');
    await onayla('Fazlayla al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '22', fazlaOnayi: true }]]);
  });

  it('Almıyorum neden ister, teslim almaz; o satır açıkken onay da yazmaz; tek satırda sonuç bildirilmez', async () => {
    const i = await kur();
    await oku('TS:1');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Örnek 1: Almıyorum' }));
    await onayla('Önce satırı tamamla');
    expect([yazilan(i), document.activeElement]).toEqual([[], within(await satir(0)).getByRole('textbox', { name: 'Neden almıyorsun' })]);
    const gonder = within(await satir(0)).getByRole<HTMLButtonElement>('button', { name: 'Almıyorum, gönder' });
    expect(gonder.disabled).toBe(true);
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Alıyorum' }));
    expect((await kontrolKutusu()).closest('[role="dialog"]')?.textContent, 'karar geri alınınca satır yeniden onaylanır').toContain('Teslim al');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Örnek 1: Almıyorum' }));
    fireEvent.change(within(await satir(0)).getByRole('textbox', { name: 'Neden almıyorsun' }), { target: { value: 'Yanlış parça' } });
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Almıyorum, gönder' }));
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/reddet', { surum: 3, neden: 'Yanlış parça' }]]);
    expect(bitti).not.toHaveBeenCalled();
  });

  it('kartın üç teslimi: biri çıkarılır, biri alınmaz, kalan alınır; bildirilen yalnız alınandır', async () => {
    yolda = [t(1), t(2), t(3)];
    const i = await kur();
    await oku('RP:12');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Örnek 1: Listeden çıkar' }));
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Örnek 2: Almıyorum' }));
    fireEvent.change(within(await satir(0)).getByRole('textbox', { name: 'Neden almıyorsun' }), { target: { value: 'ORN' } });
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Almıyorum, gönder' }));
    await waitFor(async () => { expect(within(await kontrolKutusu()).getAllByRole('listitem')).toHaveLength(1); });
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i).map(([y]) => y)).toEqual(['/stok/teslimler/2/reddet', '/stok/teslimler/3/teslim-al']);
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toMatchObject({ alinan: 1, alinmayan: 2, alinanTeslimIdler: [3], tamam: true });
  });

  it('biri alınamazsa alınan kalır, alınamayan nedeniyle kutuda durur; kapatınca bir kez ve tamam değil diye bildirilir', async () => {
    yolda = [t(1), t(2)];
    const i = await kur({ 'POST /stok/teslimler/2/teslim-al': () => hata(422, 'Kaynakta yeterli stok yok.') });
    await oku('RP:12');
    await onayla('Teslim al (2)');
    expect(await within(await kontrolKutusu()).findByText('Kaynakta yeterli stok yok.')).toBeTruthy();
    expect(bitti).not.toHaveBeenCalled();
    fireEvent.click(await within(await kontrolKutusu()).findByText('Kapat'));
    await kapandi();
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toMatchObject({ alinanTeslimIdler: [1], hatalar: ['TS-2: Kaynakta yeterli stok yok.'], tamam: false });
    expect(yazilan(i)).toHaveLength(2);
  });

  it('kutu açıkken sayı değişir ya da başkası alırsa yazılmaz, yenisi gösterilir', async () => {
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => { yolda = [t(1, { miktar: '15.000', surum: 4 })]; return hata(409, 'Teslim değişti.'); } });
    await oku('TS:1');
    await onayla('Teslim al');
    expect((await within(await kontrolKutusu()).findByText(/Sayı değişti: şimdi 15/)).textContent).toContain('Kaydedilmedi');
    await onayla('Yeni hâlini göster');
    await waitFor(async () => { expect(within(await satir(0)).getByRole<HTMLInputElement>('textbox', { name: 'Gelen adet' }).value).toBe('15'); });
    yolda = [];
    await onayla('Teslim al');
    await waitFor(() => { expect(yazilan(i).at(-1)).toEqual(['/stok/teslimler/1/teslim-al', { surum: 4, alinan: '15.000' }]); });
    expect(bitti).not.toHaveBeenCalled();
  });

  it('kutu yalnız gösterdiği teslimi alır; açıkken yola çıkan yeni teslim kendiliğinden kutuya girmez', async () => {
    const i = await kur();
    await oku('RP:12');
    yolda = [t(1), t(2)];
    const okuma = () => i.filter((x) => x.yol === '/stok/teslim-kutusu').length, once = okuma();
    act(() => { tazele(); });
    await waitFor(() => { expect(okuma(), 'liste kutu açıkken yeniden okundu').toBeGreaterThan(once); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(within(await kontrolKutusu()).getAllByRole('listitem')).toHaveLength(1);
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i).map(([y]) => y)).toEqual(['/stok/teslimler/1/teslim-al']);
  });

  it('hızlı okutulan ikinci malzeme ilk kutuya girer, birinci satıra yazılan sayı kalır; tek yer etiketi hepsini kaydeder', async () => {
    yolda = [t(1), t(2)];
    const i = await kur();
    let c: OkutmaCevabi[] = [];
    await act(async () => { c = await Promise.all([okut('TS:1'), okut('TS:2')]); });
    expect(c).toEqual([{ hal: 'kutu', ton: 'tamam' }, { hal: 'kutu', ton: 'tamam' }]);
    const kutu = await kontrolKutusu();
    expect(within(kutu).getByRole('status').textContent).toBe('Örnek 2 listeye eklendi.');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Azalt' }));
    expect(within(kutu).queryByText(/listeye eklendi/), 'satıra dokununca şerit kalkar').toBeNull();
    expect(await oku('TS:2')).toEqual({ hal: 'kutu', ton: 'uyari' });
    expect([within(kutu).getAllByRole('listitem').length, kutu.textContent]).toEqual([2, expect.stringContaining('zaten listede')]);
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'tamam' });
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '19' }], ['/stok/teslimler/2/teslim-al', { surum: 3, alinan: '20.000' }]]);
    await waitFor(() => { expect(bitti.mock.calls[0]?.[0]).toMatchObject({ alinan: 2, alinanTeslimIdler: [1, 2], tamam: true, kart: { uretimEmriId: 30 } }); });
  });

  it('malzeme ve yer etiketi art arda okutulunca kaydeder; çift tetiklenen yer etiketi ikinci kez yazmaz ve uyarı vermez', async () => {
    const i = await kur();
    let c: OkutmaCevabi[] = [];
    await act(async () => { c = await Promise.all([okut('TS:1'), okut('LOC:IST-3'), okut('LOC:IST-3')]); });
    expect(c).toEqual([1, 2, 3].map(() => ({ hal: 'kutu', ton: 'tamam' })));
    await kapandi();
    expect(await oku('LOC:IST-3'), 'kamera kutu kapandıktan sonra da okur').toEqual({ hal: 'kutu', ton: 'tamam' });
    expect(yazilan(i)).toHaveLength(1);
  });

  it('yanlış yer kaydetmez ve doğru yeri söyler; aynı malzeme etiketinin tekrarı kaydetmez', async () => {
    const i = await kur();
    await oku('TS:1');
    expect(await oku('LOC:IST-4')).toEqual({ hal: 'kutu', ton: 'hata' });
    expect(within(await kontrolKutusu()).getByRole('alert').textContent).toBe('Kaydedilmedi: Freze 4 yanlış yer. Gideceği yer: Freze 3.');
    expect(await oku('TS:1')).toEqual({ hal: 'kutu', ton: 'uyari' });
    expect(yazilan(i)).toEqual([]);
  });

  it('EVET kartı bu istasyona geleni onaylar, VAZGEÇ kapatır, başka komut işlenmez; kutu kapalıyken yer ve komut kayıt yazmaz', async () => {
    const i = await kur();
    expect([(await oku('CMD:EVET')).hal, (await oku('LOC:IST-3')).hal]).toEqual(['once-malzeme', 'once-malzeme']);
    await oku('TS:1');
    expect(await oku('CMD:ARTI')).toEqual({ hal: 'kutu', ton: 'hata' });
    await oku('CMD:VAZGEC');
    await kapandi();
    expect(yazilan(i)).toEqual([]);
    await oku('TS:1');
    expect(await oku('CMD:EVET')).toEqual({ hal: 'kutu', ton: 'tamam' });
    await kapandi();
    expect(yazilan(i)).toHaveLength(1);
  });

  it('eksik satırda yer etiketi yazmaz; reddedilen yazıda kutu kalır', async () => {
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => hata(409, 'Başkası aldı.') });
    await oku('TS:1');
    const alan = within(await satir(0)).getByRole('textbox', { name: 'Gelen adet' });
    fireEvent.change(alan, { target: { value: '' } });
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'uyari' });
    expect((await kontrolKutusu()).textContent).toContain('önce satırı tamamla');
    expect(yazilan(i)).toEqual([]);
    fireEvent.change(alan, { target: { value: '20' } });
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'hata' });
    expect((await kontrolKutusu()).textContent).toContain('Başkası aldı.');
  });

  it('başka yere giden malzeme listeye girmez; kutu vazgeçilerek kapandıysa sıradaki okutma işlenmez', async () => {
    let coz: () => void = () => undefined;
    await kur({
      'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A2': () => json(200, { tur: 'teslim', kod: 'TS:2', teslim: t(2, { hedef: uc(4) }), eylem: 'teslim-al', guncel: null, adim: null }),
      'GET /stok/teslim-kutusu/kod-coz?kod=LOT%3AX': () => new Promise((r) => { coz = () => { r(json(200, { tur: 'bilinmiyor', kod: 'LOT:X' })); }; }),
    });
    await oku('TS:1');
    expect(await oku('TS:2')).toEqual({ hal: 'kutu', ton: 'hata' });
    expect((await kontrolKutusu()).textContent).toContain('Listeye girmedi. TS-2: yolda, hedef Freze 4');
    let c: Promise<OkutmaCevabi[]> = Promise.resolve([]);
    await act(async () => { c = Promise.all([okut('LOT:X'), okut('TS:1')]); await Promise.resolve(); });
    await onayla('Vazgeç');
    await kapandi();
    await act(async () => { coz(); await c; });
    expect((await c)[1]).toEqual({ hal: 'okunamadi', ileti: 'Kutu kapandı, etiket işlenmedi; yeniden okut.' });
    expect(kutuAcik).toBe(false);
  });

  it('kaydedilirken okutulan yeni malzeme kaybolmaz: kutu kapanınca yenisi açılır', async () => {
    let bitir: () => void = () => undefined;
    yolda = [t(1), t(2)];
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => new Promise((r) => { bitir = () => { yolda = [t(2)]; r(json(200, { teslim: t(1) })); }; }) });
    await oku('TS:1');
    let c: Promise<OkutmaCevabi[]> = Promise.resolve([]);
    await act(async () => { c = Promise.all([okut('LOC:IST-3'), okut('TS:2')]); await new Promise((r) => { setTimeout(r, 10); }); });
    await act(async () => { bitir(); await c; });
    expect(await c).toEqual([{ hal: 'kutu', ton: 'tamam' }, { hal: 'kutu', ton: 'tamam' }]);
    expect(within(await kontrolKutusu()).getAllByRole('listitem').map((x) => x.textContent)).toEqual([expect.stringContaining('Örnek 2')]);
    expect(yazilan(i)).toHaveLength(1);
  });

  it('liste okunduktan sonra yola çıkan teslim okutulunca eklenir; "artık listede değil" sayılmaz', async () => {
    const i = await kur();
    await oku('TS:1');
    const okuma = () => i.filter((x) => x.yol === '/stok/teslim-kutusu').length, once = okuma();
    act(() => { tazele(); });
    await waitFor(() => { expect(okuma()).toBeGreaterThan(once); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    await oku('TS:2');
    const kutu = await kontrolKutusu();
    expect(within(kutu).getAllByRole('listitem')).toHaveLength(2);
    expect([kutu.textContent.includes('Artık bu listede değil'), within(kutu).queryByRole('button', { name: 'Teslim al (2)' })]).toEqual([false, expect.anything()]);
  });

  it('kutu kaydedilirken okutulan ikinci onay etiketi uyarı vermeden düşer', async () => {
    const i = await kur();
    await oku('TS:1');
    let c: OkutmaCevabi[] = [];
    await act(async () => { c = await Promise.all([okut('LOC:IST-3'), okut('CMD:EVET')]); });
    expect(c).toEqual([{ hal: 'kutu', ton: 'tamam' }, { hal: 'kutu', ton: 'tamam' }]);
    expect(yazilan(i)).toHaveLength(1);
  });

  it('dokunarak kaydedilirken okutulan malzeme kutuya girmez, yeniden okutulması istenir', async () => {
    let bitir: () => void = () => undefined;
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => new Promise((r) => { bitir = () => { r(json(200, { teslim: t(1) })); }; }) });
    await oku('TS:1');
    await onayla('Teslim al');
    expect(await oku('TS:2')).toEqual({ hal: 'kutu', ton: 'uyari' });
    expect((await kontrolKutusu()).textContent).toContain('Kaydediliyor; bitince yeniden okut.');
    await act(async () => { bitir(); await Promise.resolve(); });
    await kapandi();
    expect(yazilan(i)).toHaveLength(1);
  });

  it('ilk okutulan listeden çıkarılırsa iş alınanın işidir', async () => {
    await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A2': () => json(200, { tur: 'teslim', kod: 'TS:2', teslim: t(2, { uretimEmriId: 31 }), eylem: 'teslim-al', guncel: null, adim: null }) });
    await oku('TS:1');
    await oku('TS:2');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: /Listeden çıkar/ }));
    await onayla('Teslim al');
    await waitFor(() => { expect(bitti.mock.calls[0]?.[0]).toMatchObject({ kart: { etiket: 'TS-2', uretimEmriId: 31 }, alinanTeslimIdler: [2] }); });
  });

  it('sırada bekleyen okutma, istasyon değiştiyse yeni istasyonda işlenmez', async () => {
    let coz: () => void = () => undefined;
    await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => new Promise((r) => { coz = () => { r(json(200, { tur: 'teslim', kod: 'TS:1', teslim: t(1), eylem: 'teslim-al', guncel: null, adim: null })); }; }) });
    let c: Promise<OkutmaCevabi[]> = Promise.resolve([]);
    await act(async () => { c = Promise.all([okut('TS:1'), okut('RP:12')]); await Promise.resolve(); });
    act(() => { istasyonSec('IST-4'); });
    await act(async () => { coz(); await c; });
    const DEGISTI = { hal: 'okunamadi', ileti: 'İstasyon ya da kişi değişti; etiketi yeniden okut.' };
    expect(await c).toEqual([DEGISTI, DEGISTI]);
  });

  it('bağlantı yokken yer etiketi kaydetmez ve nedenini kutuda yazar', async () => {
    const i = await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=LOC%3AIST-3': () => Promise.reject(new TypeError('ağ')) });
    await oku('TS:1');
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'hata' });
    expect((await kontrolKutusu()).textContent).toContain('Bağlantı yok: okutma işlenmedi, kaydedilmedi.');
    expect(yazilan(i)).toEqual([]);
  });

  it('istasyon değişince kutu kayıtsız kapanır; yazarken değişirse kalan satır gönderilmez, alınan tamam değil diye bildirilir', async () => {
    let bitir: () => void = () => undefined;
    yolda = [t(1), t(2)];
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => new Promise((r) => { bitir = () => { r(json(200, { teslim: t(1) })); }; }) });
    await oku('RP:12');
    act(() => { istasyonSec('IST-4'); });
    await kapandi();
    expect([yazilan(i), bitti.mock.calls]).toEqual([[], []]);
    act(() => { istasyonSec('IST-3'); });
    await oku('RP:12');
    await onayla('Teslim al (2)');
    await waitFor(() => { expect(yazilan(i)).toHaveLength(1); });
    act(() => { istasyonSec('IST-4'); });
    await act(async () => { bitir(); await Promise.resolve(); });
    await kapandi();
    expect(yazilan(i)).toHaveLength(1);
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toMatchObject({ alinanTeslimIdler: [1], tamam: false });
  });

  it('kişi değişince kutu kayıtsız kapanır (madde 25)', async () => {
    const kisi = { ...OPERATOR };
    const i = await kur({}, kisi);
    await oku('TS:1');
    await kontrolKutusu();
    kisi.id = 10;
    act(() => { window.dispatchEvent(new Event(OTURUM_BITTI)); });
    await kapandi();
    expect([yazilan(i), bitti.mock.calls]).toEqual([[], []]);
  });

  it('etiket okunurken istasyon değişirse kutu yeni istasyonda açılmaz', async () => {
    let cevapla: () => void = () => undefined;
    await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => new Promise((r) => { cevapla = () => { r(json(200, { tur: 'teslim', kod: 'TS:1', teslim: t(1), eylem: 'teslim-al', guncel: null, adim: null })); }; }) });
    let c: Promise<OkutmaCevabi> | undefined;
    await act(async () => { c = okut('TS:1'); await Promise.resolve(); });
    act(() => { istasyonSec('IST-4'); });
    await act(async () => { cevapla(); await c; });
    expect(await c).toMatchObject({ hal: 'okunamadi' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('teslim al cevabı gelmezse sonuç bilinmiyor yazar, satır değiştirilemez; yeniden deneme aynı sayıyla gider (madde 18)', async () => {
    let kopuk = true;
    const i = await kur({ 'POST /stok/teslimler/1/teslim-al': () => (kopuk ? Promise.reject(new TypeError('ağ')) : json(200, { teslim: t(1) })) });
    await oku('TS:1');
    fireEvent.change(within(await satir(0)).getByRole('textbox', { name: 'Gelen adet' }), { target: { value: '18' } });
    await onayla('Teslim al');
    const s = within(await satir(0));
    expect((await s.findByRole('alert', undefined, { timeout: 8000 })).textContent).toContain('Sonuç bilinmiyor');
    expect(s.getByRole<HTMLInputElement>('textbox', { name: 'Gelen adet' }).disabled).toBe(true);
    for (const ad of ['Azalt', 'Örnek 1: Almıyorum']) expect(s.getByRole<HTMLButtonElement>('button', { name: ad }).disabled, ad).toBe(true);
    kopuk = false;
    await onayla('Yeniden dene');
    await kapandi();
    expect(new Set(yazilan(i).map((x) => JSON.stringify(x)))).toEqual(new Set([JSON.stringify(['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '18' }])]));
    await waitFor(() => { expect(bitti).toHaveBeenCalledTimes(1); });
    expect(bitti.mock.calls[0]![0]).toMatchObject({ alinanMiktar: '18', tamam: true });
  }, 20_000);

  it('Almıyorum reddedilirse nedeni kutuda yazar, yazılan neden silinmez; öteki satırda Almıyorum açılınca önceki satır yeniden onaylanır', async () => {
    yolda = [t(1), t(2)];
    await kur({ 'POST /stok/teslimler/1/reddet': () => hata(409, 'Teslim geri çekilmiş.') });
    await oku('RP:12');
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Örnek 1: Almıyorum' }));
    fireEvent.change(within(await satir(0)).getByRole('textbox', { name: 'Neden almıyorsun' }), { target: { value: 'ORN' } });
    fireEvent.click(within(await satir(0)).getByRole('button', { name: 'Almıyorum, gönder' }));
    expect(await within(await satir(0)).findByText('Teslim geri çekilmiş.')).toBeTruthy();
    expect(within(await satir(0)).getByRole<HTMLInputElement>('textbox', { name: 'Neden almıyorsun' }).value).toBe('ORN');
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'Örnek 2: Almıyorum' }));
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'Alıyorum' }));
    expect(within(await kontrolKutusu()).getByRole('button', { name: 'Teslim al (2)' })).toBeTruthy();
  });

  it('teslim kutusu dolu geldiyse listede görünmeyen teslim kapanmış sayılmaz', async () => {
    const i = await kur({ 'GET /stok/teslim-kutusu/kod-coz?kod=TS%3A1': () => json(200, { tur: 'teslim', kod: 'TS:1', teslim: t(1), eylem: 'teslim-al', guncel: null, adim: null }) });
    await oku('TS:1');
    yolda = Array.from({ length: 100 }, (_, n) => t(100 + n));
    const once = i.filter((x) => x.yol === '/stok/teslim-kutusu').length;
    act(() => { tazele(); });
    await waitFor(() => { expect(i.filter((x) => x.yol === '/stok/teslim-kutusu').length).toBeGreaterThan(once); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '20.000' }]]);
  });

  const tazelenince = async (i: Istek[]) => {
    const okuma = () => i.filter((x) => x.yol === '/stok/teslim-kutusu').length, once = okuma();
    act(() => { tazele(); });
    await waitFor(() => { expect(okuma()).toBeGreaterThan(once); });
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
  };
  it('5350: okutulan teslim başkasının işi diye işaretliyse kutu yenilemede kapanmaz, teslim alınır', async () => {
    yolda = [t(1, { baskasinin: true })];
    const i = await kur();
    await oku('TS:1');
    await tazelenince(i);
    expect(within(await kontrolKutusu()).getAllByRole('listitem')).toHaveLength(1);
    await onayla('Teslim al');
    await kapandi();
    expect(yazilan(i)).toEqual([['/stok/teslimler/1/teslim-al', { surum: 3, alinan: '20.000' }]]);
  });
  it('madde 15: kutu açıkken sayı değiştiyse yer etiketi yazmaz, yeni sayıyı gösterir; kutu okutmaya açık kalır, sonraki yer etiketi yenisini yazar', async () => {
    const i = await kur();
    await oku('TS:1');
    yolda = [t(1, { miktar: '12.000', surum: 4 }), t(2)];
    await tazelenince(i);
    expect([await oku('LOC:IST-3'), await oku('TS:2')]).toEqual([{ hal: 'kutu', ton: 'uyari' }, { hal: 'kutu', ton: 'tamam' }]);
    expect([yazilan(i), within(await kontrolKutusu()).getAllByRole('listitem').length]).toEqual([[], 2]);
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'tamam' });
    expect(yazilan(i)[0]).toEqual(['/stok/teslimler/1/teslim-al', { surum: 4, alinan: '12.000' }]);
  });

  it('madde 15: teslim o arada geri çekildiyse yer etiketi yazmaz; kutu nedeniyle açık kalır', async () => {
    const i = await kur();
    await oku('TS:1');
    yolda = [];
    await tazelenince(i);
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'hata' });
    expect((await kontrolKutusu()).textContent).toContain('Artık bu listede değil');
    expect(yazilan(i)).toEqual([]);
  });

  it('listeden çıkarılıp yeniden okutulan teslim bir kez ve gönderilen sayısıyla döner', async () => {
    yolda = [t(1), t(2)];
    const i = await kur();
    await oku('TS:1');
    await oku('TS:2');
    fireEvent.click(within(await satir(1)).getByRole('button', { name: 'Azalt' }));
    fireEvent.click(within(await satir(1)).getByRole('button', { name: /Listeden çıkar/ }));
    expect(await oku('TS:2')).toEqual({ hal: 'kutu', ton: 'tamam' });
    expect(within(await satir(1)).getByRole<HTMLInputElement>('textbox', { name: 'Gelen adet' }).value).toBe('20');
    expect(await oku('LOC:IST-3')).toEqual({ hal: 'kutu', ton: 'tamam' });
    await kapandi();
    expect(yazilan(i).map((x) => x[1])).toEqual([{ surum: 3, alinan: '20.000' }, { surum: 3, alinan: '20.000' }]);
    await waitFor(() => { expect(bitti.mock.calls[0]?.[0]).toMatchObject({ alinan: 2, alinmayan: 0 }); });
  });

  it('kutu kapalıyken yinelenen yer etiketi başarı sayılmaz; kaydeden etiketin sessizliği 5 saniyedir; önceki kutunun şeridi yenisinde durmaz', async () => {
    await kur();
    for (const _ of [1, 2]) expect((await oku('LOC:IST-3')).hal).toBe('once-malzeme');
    await oku('TS:1');
    await oku('LOC:IST-4');
    await onayla('Vazgeç');
    await kapandi();
    await oku('TS:1');
    expect(within(await kontrolKutusu()).queryByText(/yanlış yer/)).toBeNull();
    await oku('LOC:IST-3');
    await kapandi();
    const an = Date.now();
    const saat = vi.spyOn(Date, 'now').mockImplementation(() => an + 6000);
    expect((await oku('LOC:IST-3')).hal).toBe('once-malzeme');
    saat.mockRestore();
  });
});
