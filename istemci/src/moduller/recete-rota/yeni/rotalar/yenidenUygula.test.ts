import { describe, expect, it } from 'vitest';
import { BOS_BEKLEYEN } from './bekleyen.ts';
import { sirali, yenidenNumarala, type Adim } from './kurallar.ts';
import { bekleyenYazilari, parcayaYaz, type ParcaHali, type SatirYazisi } from './rotaTablosu.ts';
import { adimOrnegi, tabloKatalogOrnegi } from './test-veri.ts';
import { yenidenUygula } from './yenidenUygula.ts';

const k = tabloKatalogOrnegi();
const ad: Record<string, string> = { 21: 'Tornalama', 22: 'Frezeleme', 27: 'Taşlama', 23: 'Isıl işlem' };
const rota = (...oplar: string[]): ParcaHali => ({ adimlar: oplar.map((opId, i): Adim => adimOrnegi({ id: `o${String((i + 1) * 10)}`, seq: (i + 1) * 10, opNo: (i + 1) * 10, opId, name: ad[opId]!, ins: [] })), bekleyen: BOS_BEKLEYEN });
const yaz = (hal: ParcaHali, ...satirlar: SatirYazisi[]) => parcayaYaz(k, '11', hal, satirlar, { elle: false });
const uygula = (guncel: ParcaHali, yazilar: ReturnType<typeof yaz>['yazilar']) => yenidenUygula(k, '11', guncel, yazilar);

describe('5358 çakışmadan sonra yeniden uygula', () => {
  it('araya adım eklenmiş, sıra değişmiş rotada değer eski operasyonuna yazılır, numarasına değil', () => {
    const y = yaz(rota('21', '22', '27'), { hedef: { tur: 'adim', adimId: 'o20' }, hucreler: { isl: '7' } }).yazilar;
    const s = uygula(rota('27', '21', '23', '22'), y);
    expect(s.adimlar.map((x) => x.proc)).toEqual([5, 5, 5, 7]);
    expect(s.satirlar).toMatchObject([{ neden: null }]);
  });
  it('silinen, operasyonu değişen ya da birden çok olan adıma yazılmaz, listede kalır', () => {
    const eski = rota('21', '22', '27', '27');
    const y = yaz(eski, ...['o10', 'o20', 'o30'].map((adimId): SatirYazisi => ({ hedef: { tur: 'adim', adimId }, hucreler: { isl: '7' } }))).yazilar;
    const guncel = rota('22', '22', '27');
    const s = uygula(guncel, y);
    expect(s.adimlar).toEqual(guncel.adimlar);
    expect(s.satirlar.map((x) => x.neden)).toEqual([expect.stringContaining('yok'), expect.stringContaining('birden çok'), expect.stringContaining('birden çok')]);
  });
  it('yeni satırlar yazıldıkları sırayla, eski yerlerindeki adımın ardına girer; bekleyen satır yine bekler', () => {
    const y = yaz(rota('21', '22'), { hedef: { tur: 'yeni', kimlik: 'y1' }, hucreler: { op: 'XYZ' } }, { hedef: { tur: 'yeni', kimlik: 'y2' }, hucreler: { op: 'TAS', isl: '3' } }, { hedef: { tur: 'yeni', kimlik: 'y3' }, hucreler: { op: 'TRN' } }).yazilar;
    const s = uygula(rota('21', '22', '23'), y);
    expect(sirali(s.adimlar).map((x) => x.id)).toEqual(['o10', 'o20', 'y2', 'y3', 'o30']);
    expect(s.bekleyen.satirlar).toMatchObject([{ kimlik: 'y1', sonraId: 'o20' }]);
    expect(s.adimlar).toEqual(yenidenNumarala(s.adimlar));
  });
  it('yeni satırla aynı operasyonu taşıyan eski adım, yeni satır yeniden girince de tanınır', () => {
    const y = yaz(rota('21', '22'), { hedef: { tur: 'adim', adimId: 'o10' }, hucreler: { isl: '9' } }).yazilar;
    const yeni = yaz(rota('21', '22'), { hedef: { tur: 'yeni', kimlik: 'y1' }, hucreler: { op: 'TRN' } }).yazilar;
    const s = uygula(rota('22', '21'), [...yeni, ...y]);
    expect(s.satirlar.map((x) => x.neden)).toEqual([null, null]);
    expect(s.adimlar.find((x) => x.id === 'o20')).toMatchObject({ opId: '21', proc: 9 });
  });
  it('aynı satıra art arda yazılanlar sırayla uygulanır: önce operasyon, sonra süresi', () => {
    const bir = yaz(rota('21', '22'), { hedef: { tur: 'adim', adimId: 'o10' }, hucreler: { op: 'TAS' } });
    const iki = yaz(bir, { hedef: { tur: 'adim', adimId: 'o10' }, hucreler: { isl: '9' } });
    const s = uygula(rota('22', '21'), [...bir.yazilar, ...iki.yazilar]);
    expect(s.adimlar[1]).toMatchObject({ opId: '27', proc: 9 });
  });
  it('operasyonla birlikte yapıştırılan süre eskisiyle aynı olsa da yeniden uygulanınca katalogdan gelmez; silinen miktar yine silinmiş sayılmaz', () => {
    const y = yaz(rota('21', '27'), { hedef: { tur: 'adim', adimId: 'o10' }, hucreler: { op: 'FRZ' }, ayni: { haz: '30', isl: '5' } });
    expect(y.adimlar[0]).toMatchObject({ opId: '22', setup: 30, proc: 5 });
    expect(uygula(rota('27', '21'), y.yazilar).adimlar[1]).toMatchObject({ opId: '22', setup: 30, proc: 5 });
    // Yalnız başka sütun yazıldıysa hücrede duran metin yazı sayılmaz: başkasının sonradan yazdığı ezilmez.
    expect(yaz(rota('21'), { hedef: { tur: 'adim', adimId: 'o10' }, hucreler: { haz: '9' }, ayni: { isl: '5' } }).yazilar[0]!.hucreler).toEqual({ haz: '9' });
    const eski = rota('21');
    eski.adimlar[0]!.ins.push({ itemId: '12', qty: 3, scrap: 0 });
    const sil = parcayaYaz(k, '11', eski, [{ hedef: { tur: 'giren', adimId: 'o10', giren: '12' }, hucreler: { adet: '' } }], { elle: false, silme: true });
    expect(sil.bekleyen).toEqual(BOS_BEKLEYEN);
    expect(uygula(eski, sil.yazilar).bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('bekleyen hücre, satır ve giren yazıya çevrilir; güncel rotada aynı yerlerinde yeniden bekler', () => {
    const eski = rota('21', '22');
    eski.adimlar[0]!.ins.push({ itemId: '12', qty: 1, scrap: 0 });
    const hal = yaz(eski, { hedef: { tur: 'adim', adimId: 'o20' }, hucreler: { haz: 'abc' } }, { hedef: { tur: 'giren', adimId: 'o10', giren: '12' }, hucreler: { adet: 'on' } },
      { hedef: { tur: 'yeniGiren', kimlik: 'g1', adimId: 'o20' }, hucreler: { giren: 'YOK-1', adet: '2' } }, { hedef: { tur: 'yeni', kimlik: 'y1', sonraId: 'o10' }, hucreler: { op: 'XYZ', isl: '4' } });
    const y = bekleyenYazilari(hal);
    expect(y.map((x) => [x.tur, x.adimId, x.giren, x.girenSatiri, x.capa?.adimId ?? null, x.hucreler])).toEqual([
      ['giren', 'o10', '12', null, null, { adet: 'on' }], ['adim', 'o20', null, null, null, { haz: 'abc' }],
      ['yeni', 'y1', null, null, 'o10', { op: 'XYZ', isl: '4' }], ['giren', 'o20', null, 'g1', null, { giren: 'YOK-1', adet: '2' }],
    ]);
    const guncel = rota('22', '27', '21');
    guncel.adimlar[2]!.ins.push({ itemId: '12', qty: 1, scrap: 0 });
    const s = uygula(guncel, y);
    expect(s.satirlar.map((x) => x.neden)).toEqual([null, null, null, null]);
    expect(Object.keys(s.bekleyen.hucreler).sort()).toEqual(['o10|haz', 'o30|g:12|adet']);
    expect(s.bekleyen.satirlar).toMatchObject([{ kimlik: 'y1', sonraId: 'o30' }, { kimlik: 'g1', sonraId: 'o10' }]);
  });
  it('kalkmış girene yazılmaz, yeni giren doğru adıma eklenir', () => {
    const eski = rota('21', '22');
    eski.adimlar[0]!.ins.push({ itemId: '12', qty: 1, scrap: 0 });
    const y = yaz(eski, { hedef: { tur: 'giren', adimId: 'o10', giren: '12' }, hucreler: { adet: '4' } }, { hedef: { tur: 'yeniGiren', kimlik: 'g1', adimId: 'o20' }, hucreler: { giren: 'HM-0016', adet: '2' } }).yazilar;
    const s = uygula(rota('22', '21'), y);
    expect(s.satirlar[0]!.neden).toContain('HM-0012');
    expect(s.adimlar.map((x) => x.ins)).toEqual([[{ itemId: '16', qty: 2, scrap: 0 }], []]);
  });
});
