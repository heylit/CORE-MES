import { describe, expect, it } from 'vitest';
import type { AnaSayfaKaynagi } from '../../rota/ana-sayfa.ts';
import type { Komut } from '../../rota/komutlar.ts';
import type { Akis, MiniPano } from '../../rota/mini-pano.ts';
import { DIKKAT, acikWidgetlar, bilinenWidgetlar, cizilecekler, hazirWidgetlar, kaydedilecek, kaydir, panelKapaliMi, panelYeri, rolunAkislari, rolunWidgetlari, seritWidgetlari, tusSayisi, tusSecenekleri, yerineBirak } from './dizilim.ts';

const bos = () => null;
const k = (anahtar: string, ek: Partial<AnaSayfaKaynagi> = {}): AnaSayfaKaynagi => ({
  anahtar, tur: 'gidisat', baslik: anahtar, simge: 'gauge', sira: 1, islem: 'siparisler.oku', kaynak: bos, widget: { yol: '/siparisler' }, ...ek,
});
const komut = (anahtar: string, kisa?: string): Komut => ({ anahtar, sira: 1, baslik: anahtar, aciklama: anahtar, simge: 'plus', yol: '/siparisler', islem: 'siparisler.oku', ...(kisa === undefined ? {} : { kisa }) });
const pano: MiniPano = { anahtar: 'stok', sira: 1, baslik: 'Stok', simge: 'box', islem: 'stok.giris', ekran: bos };
const rol = (widgetlar?: readonly string[], tuslar?: readonly string[], kaynaklar?: readonly string[]) =>
  ({ sayfalar: [], kartlar: [], ...(widgetlar && { widgetlar }), ...(tuslar && { tuslar }), ...(kaynaklar && { kaynaklar }) });

describe('kime hangi widget', () => {
  const ac = (kaynaklar: AnaSayfaKaynagi[], islemler: string[], isler = kaynaklar) => acikWidgetlar({ kaynaklar, isler, panolar: [pano], islemler }).map((w) => w.anahtar);
  it('işlemi olmayan kişiye kaynak da mini pano da açılmaz', () => {
    expect(ac([k('a')], [])).toEqual([]);
    expect(ac([k('a')], ['siparisler.oku'])).toEqual(['a']);
    expect(ac([], ['stok.giris'])).toEqual(['mini-stok']);
  });
  it('widget bildirmeyen kaynak seçilemez; iş kaynakları tek "Bugün dikkat"ta toplanır', () => {
    expect(ac([k('a', { widget: undefined }), k('b', { tur: 'is' }), k('c', { tur: 'is' })], ['siparisler.oku'])).toEqual([DIKKAT]);
  });
  it('okuduğu ucun işlemi eksikse kaynak açılmaz, dikkat listesine de girmez', () => {
    const kaynaklar = [k('onay', { tur: 'is', islem: 'siparisler.onayla', gerek: ['siparisler.oku'] })];
    expect(ac(kaynaklar, ['siparisler.onayla'])).toEqual([]);
    expect(ac(kaynaklar, ['siparisler.onayla', 'siparisler.oku'])).toEqual([DIKKAT]);
  });
});

describe('rol dizilimi', () => {
  const acik = acikWidgetlar({ kaynaklar: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => k(x)), isler: [k('is', { tur: 'is' })], panolar: [], islemler: ['siparisler.oku'] });
  it('çok rolde ilk rolün dizilimi başta, ötekinin eksikleri arkada; en çok beş, tekrarsız', () => {
    expect(hazirWidgetlar([rol(['b', 'a']), rol(['a', 'c', 'd', 'e', 'f'])], acik)).toEqual(['b', 'a', 'c', 'd', 'e']);
  });
  it('yetkisi olmayan düşer, sıradaki gelir', () => { expect(hazirWidgetlar([rol(['yok', 'a'])], acik)).toEqual(['a']); });
  it('dizilimi yazılmamış rolde kendi kaynaklarının ilk dördü', () => { expect(hazirWidgetlar([rol(undefined, undefined, ['a', 'b', 'c', 'd', 'e'])], acik)).toEqual([DIKKAT, 'a', 'b', 'c']); });
  it('panel yalnız bütün rollerinde kapalıysa kapalıdır', () => {
    expect(panelKapaliMi([rol([])])).toBe(true);
    expect(panelKapaliMi([rol([]), rol(['a'])])).toBe(false);
    expect(panelKapaliMi([])).toBe(false);
    expect(panelKapaliMi([rol()])).toBe(false);
  });
  it('bütün rolleri dar olan kişi yalnız onların widget\'larını görür, bir geniş rol hepsini açar (5645 T5)', () => {
    const dar = (w: string[]) => ({ ...rol(w), yalnizHazirWidget: true as const });
    const adlar = (roller: ReturnType<typeof rol>[]) => rolunWidgetlari(roller, acik).map((w) => w.anahtar);
    expect(adlar([dar(['b'])])).toEqual(['b']);
    expect(adlar([dar(['b']), dar(['d'])])).toEqual(['b', 'd']);
    expect(adlar([dar(['b']), rol(['a'])])).toEqual(acik.map((w) => w.anahtar));
    expect(adlar([])).toEqual(acik.map((w) => w.anahtar));
  });
  it('bütün rolleri dar olan kişi yalnız kendi widget\'larının canlı bölümünü görür; yetki yine aranır (5699 D2)', () => {
    const akis = (anahtar: string, sira: number, widgetlar: string[]): Akis => ({ anahtar, sira, baslik: anahtar, simge: 'gauge', islem: 'siparisler.oku', widgetlar, ekran: bos });
    const adlar = (roller: ReturnType<typeof rol>[], islemler = ['siparisler.oku']) => rolunAkislari(roller, [akis('bir', 1, ['a']), akis('iki', 2, ['b'])], islemler).map((a) => a.anahtar);
    const dar = { ...rol(['b']), yalnizHazirWidget: true as const };
    expect([adlar([dar]), adlar([dar, rol(['a'])]), adlar([]), adlar([dar], [])]).toEqual([['iki'], ['bir', 'iki'], ['bir', 'iki'], []]);
  });
  it('şeritte tek sayısını veren mini pano da durur, vermeyen durmaz', () => {
    const w = acikWidgetlar({ kaynaklar: [], isler: [], panolar: [pano, { ...pano, anahtar: 'sayili', sira: 2, serit: bos }], islemler: ['stok.giris'] });
    expect(seritWidgetlari(w).map((x) => x.anahtar)).toEqual(['mini-sayili']);
  });
  it('tuş yalnız kısa adı olan komuttur; rolün sırasıyla gelir, listesi olmayan role hepsi açıktır', () => {
    const l = [komut('x', 'X'), komut('y'), komut('z', 'Z')];
    expect(tusSecenekleri([rol([], ['z', 'y', 'x'])], l).map((t) => t.anahtar)).toEqual(['z', 'x']);
    expect(tusSecenekleri([], l).map((t) => t.anahtar)).toEqual(['x', 'z']);
  });
});

describe('kişinin seçimi', () => {
  const acik = [{ anahtar: 'a' }, { anahtar: 'b' }];
  it('seçim yoksa hazır dizilim, boş liste ise hiçbiri', () => {
    expect(cizilecekler(null, ['b'], acik)).toEqual([{ anahtar: 'b' }]);
    expect(cizilecekler([], ['b'], acik)).toEqual([]);
    expect(cizilecekler(['yok', 'a'], ['b'], acik)).toEqual([{ anahtar: 'a' }]);
  });
  it('kaydederken kalkmış anahtar atılır, yetkisi o an olmayan korunur', () => {
    expect(kaydedilecek(['a', 'yetkisiz', 'kalkmis'], ['a', 'b'], ['b'], new Set(['a', 'b', 'yetkisiz']), 50)).toEqual(['b', 'yetkisiz']);
  });
  it('sınır aşılmaz; ekrandaki seçim önce gelir', () => { expect(kaydedilecek(['g1', 'g2'], [], ['a', 'b'], new Set(['g1', 'g2']), 3)).toEqual(['a', 'b', 'g1']); });
  it('uçta kaydırma sırayı bozmaz; bırakılan hedefin yerine geçer', () => {
    expect(kaydir(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(kaydir(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(yerineBirak(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(yerineBirak(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(yerineBirak(['a', 'b'], 'x', 'a')).toEqual(['a', 'b']);
  });
  it('bilinen anahtarlar yetkiden bağımsızdır', () => { expect([...bilinenWidgetlar([k('a'), k('b', { widget: undefined })], [pano])]).toEqual([DIKKAT, 'a', 'mini-stok']); });
});

describe('tuşun sayısı', () => {
  const kalem = (anahtar: string, adet?: number) => ({ anahtar, baslik: anahtar, ayrinti: null, aciliyet: 'bugun' as const, sonTarih: null, yol: '/', eylem: 'Aç', neden: null, ...(adet === undefined ? {} : { adet }) });
  it('yalnız okunan veriden gelir; veri yoksa ya da sıfırsa sayı yazılmaz', () => {
    const v = new Map([['is', [kalem('p', 5), kalem('q', 3)]], ['satir', [kalem('1'), kalem('2')]]]);
    expect(tusSayisi({ kaynak: 'is', kalem: 'p' }, v)).toBe(5);
    expect(tusSayisi({ kaynak: 'satir' }, v)).toBe(2);
    expect(tusSayisi({ kaynak: 'is', kalem: 'yok' }, v)).toBeNull();
    expect(tusSayisi({ kaynak: 'okunmadi' }, v)).toBeNull();
    expect(tusSayisi(undefined, v)).toBeNull();
  });
});

it('panel ana sayfada ve terminalde yoktur; Kokpit\'te şeritsizdir', () => {
  for (const y of ['/', '/uretim-terminali', '/uretim-terminali/12', '/profil/mini-pano']) expect(panelYeri(y)).toBe('yok');
  for (const y of ['/plan', '/plan/kokpit', '/plan/plan']) expect(panelYeri(y)).toBe('seritsiz');
  expect(panelYeri('/plan/malzeme')).toBe('tam');
  expect(panelYeri('/stok')).toBe('tam');
});
