import { describe, expect, it } from 'vitest';
import { BOS_BEKLEYEN } from './bekleyen.ts';
import { kaydetGovdesi, type Adim } from './kurallar.ts';
import { adimMetni, AZAMI_ADIM, parcayaYaz, satirCogalt, satirEkle, satirSil, tabloSatirlari, YAZILIR_SUTUNLAR, type ParcaHali, type SatirYazisi } from './rotaTablosu.ts';
import { adimOrnegi, tabloKatalogOrnegi } from './test-veri.ts';

const k = tabloKatalogOrnegi();
const adim = (no: number, ek: Partial<Adim> = {}): Adim => ({ ...adimOrnegi({ id: `o${String(no)}`, seq: no, opNo: no, ins: no === 10 ? [{ itemId: '12', qty: 2, scrap: 0 }] : [] }), ...ek });
const UC = (): ParcaHali => ({ adimlar: [adim(10), adim(20, { opId: '22', name: 'Frezeleme', stationId: '32', proc: 8, cycle: 8 }), adim(30, { opId: '23', name: 'Isıl işlem', stationId: null, fasonId: '41', fason: true, setup: null, proc: null, cycle: null, terminGun: 4 })], bekleyen: BOS_BEKLEYEN });
const yaz = (hal: ParcaHali, satirlar: SatirYazisi[], elle = false, silme = false) => parcayaYaz(k, '11', hal, satirlar, { elle, silme });
const a = (id: string, hucreler: Record<string, string>, ayni?: Record<string, string>): SatirYazisi => ({ hedef: { tur: 'adim', adimId: id }, hucreler, ...(ayni ? { ayni } : {}) });
const yeni = (kimlik: string, hucreler: Record<string, string>): SatirYazisi => ({ hedef: { tur: 'yeni', kimlik }, hucreler });
const gor = (s: { adimlar: readonly Adim[] }, id: string) => Object.fromEntries(YAZILIR_SUTUNLAR.map((x) => [x, adimMetni(k, s.adimlar.find((y) => y.id === id)!, x)]));

describe('5358 tablo: var olan satır', () => {
  it('operasyonu hatalı satırın hiçbir hücresi rotaya girmez; düzelince hepsi birlikte yazılır', () => {
    const s = yaz(UC(), [a('o10', { op: 'XYZ', yer: 'FR1', haz: '12', isl: '3' }), a('o20', { haz: '15' })]);
    expect(s.adimlar[0]).toEqual(UC().adimlar[0]);
    expect(s.adimlar[1]!.setup).toBe(15);
    expect(s.bekleyen.hucreler['o10|op']).toMatchObject({ metin: 'XYZ', hatali: true });
    expect(s.bekleyen.hucreler['o10|isl']).toMatchObject({ metin: '3', hatali: false });
    const d = yaz(s, [a('o10', { op: 'FRZ' })], true);
    expect(gor(d, 'o10')).toMatchObject({ op: 'FRZ', yer: 'FR1', haz: '12', isl: '3' });
    expect(d.bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('hatalı operasyon silinince satır eski hâline döner, onu bekleyenler yazılmaz', () => {
    const s = yaz(yaz(UC(), [a('o10', { op: 'XYZ', isl: '3' })]), [a('o10', { op: '' })], false, true);
    expect(s.adimlar[0]).toEqual(UC().adimlar[0]);
    expect(s.bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('öteki sütundaki hata yalnız o hücreyi bekletir ve düzeltilince kalkar', () => {
    const s = yaz(UC(), [a('o10', { haz: '1.234', isl: '7' })]);
    expect(s.adimlar[0]).toMatchObject({ setup: 30, proc: 7 });
    expect(Object.keys(s.bekleyen.hucreler)).toEqual(['o10|haz']);
    expect(yaz(s, [a('o10', { haz: '1234' })]).bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('sütunların yazılma sırası sonucu değiştirmez', () => {
    const duz = yaz(UC(), [a('o10', { op: 'FRZ', yer: 'CNC-5', haz: '9', isl: '2' })]);
    const ters = yaz(UC(), [a('o10', { isl: '2', haz: '9', yer: 'CNC-5', op: 'FRZ' })]);
    expect(ters.adimlar).toEqual(duz.adimlar);
    expect(gor(ters, 'o10')).toMatchObject({ op: 'FRZ', yer: 'CNC-5', haz: '9', isl: '2' });
  });
  it('aynı operasyon yeniden yazılınca hiçbir alan değişmez', () => {
    const hal: ParcaHali = { adimlar: [adim(10, { setup: 77, stationId: '34' })], bekleyen: BOS_BEKLEYEN };
    expect(yaz(hal, [a('o10', { op: 'Tornalama' })]).adimlar).toEqual(hal.adimlar);
  });
  it('operasyon değişince aynı kalan süreler katalogdan ezilmez', () => {
    const s = yaz(UC(), [a('o10', { op: 'FRZ' }, { yer: '32', haz: '30', isl: '5' })]);
    expect(gor(s, 'o10')).toMatchObject({ op: 'FRZ', yer: '32', haz: '30', isl: '5' });
    expect(gor(yaz(UC(), [a('o10', { op: 'FRZ' })]), 'o10')).toMatchObject({ yer: 'FR1', haz: '20', isl: '8' });
  });
  it('tablodan kopyalanan her hücre aynı yere yazılınca rota değişmez', () => {
    const hal: ParcaHali = { adimlar: [adim(10, { proc: 2.75, rejectPct: 1.5, outs: [{ itemId: '16', qty: 0.5, kind: 'yan' }], ins: [{ itemId: '12', qty: 2, scrap: 3 }, { itemId: '13', qty: 1, scrap: 0 }] }), ...UC().adimlar.slice(1),
      adim(40, { opId: '24', name: 'Giriş kalite kontrol', kontrolDisi: true, stationId: null, setup: null, proc: null, cycle: null, terminGun: 2 }), adim(50, { dal: 'A' }), adim(60, { birlesen: ['A'] })], bekleyen: BOS_BEKLEYEN };
    const s = yaz(hal, hal.adimlar.map((x) => a(x.id, gor(hal, x.id))));
    expect(s.adimlar).toEqual(hal.adimlar);
    expect(s.bekleyen).toEqual(BOS_BEKLEYEN);
    expect(s.atlanan).toEqual([]);
  });
});

describe('5358 tablo: atölye ve dışarısı', () => {
  it('fason satıra süre, iç satıra gün yazılmaz ve söylenir; fason adım yapıştırmayla içeri dönmez', () => {
    const s = yaz(UC(), [a('o30', { isl: '5' }), a('o10', { gun: '3' })]);
    expect(s.adimlar).toEqual(UC().adimlar);
    expect(s.atlanan.map((x) => x.sutun)).toEqual(['isl', 'gun']);
    const p = yaz(UC(), [a('o30', { yer: '32', isl: '5' })]);
    expect(p.adimlar).toEqual(UC().adimlar);
    expect(p.bekleyen.hucreler['o30|yer']!.neden).toContain('fasonda');
    expect(p.bekleyen.hucreler['o30|isl']).toMatchObject({ hatali: false });
    const e = yaz(p, [a('o30', { yer: '32' })], true);
    expect(e.adimlar[2]).toMatchObject({ stationId: '31', fasonId: null, fason: false, proc: 5, terminGun: null });
    expect(e.bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('istasyon yerine firma ya da "fason" yazılınca adım dışarı gider ve gün aynı yapıştırmada yazılır', () => {
    const s = yaz(UC(), [a('o10', { gun: '6', yer: 'F-01' }), a('o20', { yer: 'Fason' })]);
    expect(s.adimlar[0]).toMatchObject({ fasonId: '41', fason: true, stationId: null, terminGun: 6 });
    expect(s.adimlar[1]).toMatchObject({ fasonId: null, fason: true });
  });
  it('dış kontrol yalnız kontrol operasyonunda seçilir', () => {
    const s = yaz(UC(), [a('o10', { op: 'GKK', yer: 'dış kontrol', gun: '2' }), a('o20', { yer: 'dış kontrol' })]);
    expect(s.adimlar[0]).toMatchObject({ kontrolDisi: true, stationId: null, terminGun: 2 });
    expect(s.bekleyen.hucreler['o20|yer']!.hatali).toBe(true);
  });
  it('5526: "Firmada muayene" ve istasyon, muayenenin yerini yazar; yazılan metin geri okunur', () => {
    const m = tabloKatalogOrnegi();
    const op = { ...m.op.get('22')!, id: '29', code: 'ORN-M', abbr: null, name: 'Kaynağında muayene', kaynaktaMuayene: true, belgeler: ['Muayene raporu'] };
    const kk = { ...m, op: new Map([...m.op, ['29', op]]) };
    const tablo = (hal: ParcaHali, id: string, yer: string, elle = false) => parcayaYaz(kk, '11', hal, [a(id, { yer })], { elle, silme: false });
    const hal: ParcaHali = { adimlar: [adim(10), adim(20, { opId: '29', name: 'Kaynağında muayene', stationId: '32' })], bekleyen: BOS_BEKLEYEN };
    const f = tablo(hal, 'o20', 'firmada muayene');
    expect(f.adimlar[1]).toMatchObject({ kontrolDisi: true, stationId: null, muayene: { yer: 'firmada', belgeler: ['Muayene raporu'] } });
    expect(adimMetni(kk, f.adimlar[1]!, 'yer')).toBe('Firmada muayene');
    // Eski dosyadaki "Dış kontrol" aynı yeri söyler.
    expect(tablo(hal, 'o20', 'Dış kontrol').adimlar[1]).toMatchObject({ kontrolDisi: true, muayene: { yer: 'firmada' } });
    expect(tablo(hal, 'o20', 'FR1').adimlar[1]).toMatchObject({ stationId: '32', muayene: { yer: 'bizde' } });
    expect(tablo(f, 'o20', 'FR1', true).adimlar[1]).toMatchObject({ kontrolDisi: false, stationId: '32', muayene: { yer: 'bizde' } });
    expect(tablo(hal, 'o10', 'Firmada muayene').bekleyen.hucreler['o10|yer']!.neden).toBe('Firmada muayene yalnız kaynağında muayene operasyonunda seçilir');
  });
});

describe('5358 tablo: yeni satır', () => {
  it('operasyonu çözülmeyen satır rotaya girmez, ötekiler sırasını koruyup girer ve kayıt gövdesi kurulur', () => {
    const s = yaz(UC(), [yeni('y1', { op: 'TRN', isl: '4' }), yeni('y2', { op: 'XYZ', isl: '9' }), yeni('y3', { op: 'FRZ' })]);
    expect(s.adimlar.map((x) => [x.id, x.seq])).toEqual([['o10', 10], ['o20', 20], ['o30', 30], ['y1', 40], ['y3', 50]]);
    expect(s.adimlar[3]).toMatchObject({ opNo: null, proc: 4, setup: 30, stationId: '31' });
    expect(s.bekleyen.satirlar).toMatchObject([{ kimlik: 'y2', sonraId: 'y1' }]);
    expect(() => kaydetGovdesi(s.adimlar, [10, 20, 30], (id) => k.op.get(id))).not.toThrow();
    const d = yaz(s, [{ hedef: { tur: 'bekleyen', kimlik: 'y2' }, hucreler: { op: 'TAS' } }]);
    expect(d.adimlar.map((x) => x.id)).toEqual(['o10', 'o20', 'o30', 'y1', 'y2', 'y3']);
    expect(d.adimlar[4]!.proc).toBe(9);
    expect(d.bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it('operasyonu yazılmamış satır bekler, süre uydurulmaz', () => {
    const s = yaz(UC(), [yeni('y1', { isl: '4' })]);
    expect(s.adimlar).toEqual(UC().adimlar);
    expect(s.bekleyen.satirlar[0]!.hucreler).toMatchObject({ isl: { metin: '4', hatali: false } });
  });
  it('tek hücrede süresiyle yazılan operasyon ve fason tanınır', () => {
    const s = yaz(UC(), [yeni('y1', { op: 'FRZ 25 6' }), yeni('y2', { op: 'ISI fason 5' }), yeni('y3', { op: 'FRZ 1 2 3' })]);
    expect(s.adimlar[3]).toMatchObject({ opId: '22', setup: 25, proc: 6 });
    expect(s.adimlar[4]).toMatchObject({ opId: '23', fason: true, terminGun: 5 });
    expect(s.bekleyen.satirlar[0]!.hucreler.op!.hatali).toBe(true);
  });
  it(`${String(AZAMI_ADIM)} adımdan sonrası girmez, nedeni yazar`, () => {
    const hal: ParcaHali = { adimlar: Array.from({ length: AZAMI_ADIM - 1 }, (_, i) => adim((i + 1) * 10)), bekleyen: BOS_BEKLEYEN };
    const s = yaz(hal, [yeni('y1', { op: 'TRN' }), yeni('y2', { op: 'TRN' })]);
    expect(s.adimlar).toHaveLength(AZAMI_ADIM);
    expect(s.bekleyen.satirlar[0]!.hucreler.op!.neden).toContain(String(AZAMI_ADIM));
  });
  it('çıktı kartı rotanın bütünü yazıldıktan sonra denetlenir: ardına satır gelen adım son adım sayılmaz', () => {
    const s = yaz({ adimlar: [adim(10)], bekleyen: BOS_BEKLEYEN }, [a('o10', { cikti: 'ORN-YM-14' }), yeni('y1', { op: 'FRZ' }), yeni('y2', { op: 'TAS', cikti: 'ORN-YM-14' })]);
    expect(s.adimlar.map((x) => x.ciktiId ?? null)).toEqual(['14', null, null]);
    expect(Object.entries(s.bekleyen.hucreler)).toMatchObject([['y2|cikti', { hatali: true }]]);
    // Denetim yalnız bu harekette yazılanı yeniler: eskiden kırmızı kalan hücre kendiliğinden yazılmaz.
    const son = yaz({ adimlar: [adim(10)], bekleyen: BOS_BEKLEYEN }, [a('o10', { cikti: 'ORN-YM-14' })]);
    expect(yaz(son, [yeni('y1', { op: 'FRZ' })]).adimlar[0]!.ciktiId ?? null).toBeNull();
  });
  it('dalın ortasına eklenen satır o dalda kalır, sona eklenen ana hatta', () => {
    const hal: ParcaHali = { adimlar: [adim(10), adim(20, { dal: 'A' }), adim(30, { dal: 'A' })], bekleyen: BOS_BEKLEYEN };
    const orta = yaz(satirEkle(hal, 'o20', 'y1'), [{ hedef: { tur: 'bekleyen', kimlik: 'y1' }, hucreler: { op: 'TRN' } }]);
    expect(orta.adimlar.map((x) => [x.id, x.dal ?? null])).toEqual([['o10', null], ['o20', 'A'], ['y1', 'A'], ['o30', 'A']]);
    expect(yaz(hal, [yeni('y1', { op: 'TRN' })]).adimlar[3]!.dal ?? null).toBeNull();
  });
});

describe('5358 tablo: girenler', () => {
  const g = (kimlik: string, hucreler: Record<string, string>): SatirYazisi => ({ hedef: { tur: 'yeniGiren', kimlik, adimId: 'o20' }, hucreler });
  it('girenler satır satır eklenir; hatalı ya da tekrar eden giren bekler', () => {
    const s = yaz(UC(), [g('g1', { giren: 'HM-0016', adet: '2,5', fire: '3' }), g('g2', { giren: 'YOK', adet: '1' }), g('g3', { giren: 'HM-0016' }), g('g4', { giren: 'ORN-YM-13', adet: 'iki' })]);
    expect(s.adimlar[1]!.ins).toEqual([{ itemId: '16', qty: 2.5, scrap: 3 }]);
    expect(s.bekleyen.satirlar.map((x) => x.kimlik)).toEqual(['g2', 'g3', 'g4']);
    const d = yaz(s, [{ hedef: { tur: 'bekleyen', kimlik: 'g4' }, hucreler: { adet: '2' } }]);
    expect(d.adimlar[1]!.ins.at(-1)).toEqual({ itemId: '13', qty: 2, scrap: 0 });
  });
  it('var olan girenin kodu, miktarı ve firesi değişir; hatalı miktar bekler, silinen miktar olduğu gibi kalır', () => {
    const h = (hucreler: Record<string, string>): SatirYazisi => ({ hedef: { tur: 'giren', adimId: 'o10', giren: '12' }, hucreler });
    expect(yaz(UC(), [h({ adet: '4', fire: '2' })]).adimlar[0]!.ins).toEqual([{ itemId: '12', qty: 4, scrap: 2 }]);
    const s = yaz(UC(), [h({ giren: 'HM-0016', adet: 'x' })]);
    expect(s.adimlar[0]!.ins).toEqual([{ itemId: '16', qty: 2, scrap: 0 }]);
    expect(Object.keys(s.bekleyen.hucreler)).toEqual(['o10|g:16|adet']);
    expect(yaz(UC(), [h({ giren: '', adet: '' })], false, true).adimlar).toEqual(UC().adimlar);
  });
  it('tek hücrede yazılan liste aynı malzemenin firesini korur', () => {
    const hal: ParcaHali = { adimlar: [adim(10, { ins: [{ itemId: '12', qty: 2, scrap: 4 }] })], bekleyen: BOS_BEKLEYEN };
    expect(yaz(hal, [a('o10', { giren: 'HM-0012 x3; ORN-YM-13' })]).adimlar[0]!.ins).toEqual([{ itemId: '12', qty: 3, scrap: 4 }, { itemId: '13', qty: 1, scrap: 0 }]);
  });
});

describe('5358 tablo: satır işlemleri', () => {
  it('silinen adımın bekleyenleri de kalkar, ardındaki bekleyen satır öncekine bağlanır', () => {
    const s = yaz(UC(), [a('o30', { gun: 'x' }), a('o20', { haz: 'x' }), yeni('y1', { op: 'XYZ' })]);
    const d = satirSil(s, { adimlar: new Set(['o30']), bekleyen: new Set(), girenler: [] });
    expect(d.adimlar.map((x) => x.id)).toEqual(['o10', 'o20']);
    expect(Object.keys(d.bekleyen.hucreler)).toEqual(['o20|haz']);
    expect(d.bekleyen.satirlar).toMatchObject([{ kimlik: 'y1', sonraId: 'o20' }]);
  });
  it('çoğaltılan adım yeni adımdır: numarası, çıktı kartı ve birleşmesi gelmez', () => {
    let n = 0;
    const hal: ParcaHali = { adimlar: [adim(10, { ciktiId: '14', birlesen: ['A'] }), adim(20)], bekleyen: BOS_BEKLEYEN };
    const s = satirCogalt(hal, ['o10'], () => `k${String(++n)}`);
    expect(s.adimlar.map((x) => [x.id, x.seq, x.opNo])).toEqual([['o10', 10, 10], ['k1', 20, null], ['o20', 30, 20]]);
    expect(s.adimlar[1]).toMatchObject({ ciktiId: null, birlesen: [], ins: [{ itemId: '12', qty: 2, scrap: 0 }] });
  });
  it('satır listesi parçanın başlığı, sırası ve boş satırıyla kurulur; girenler açık adımın altındadır', () => {
    const s = yaz(UC(), [yeni('y1', { op: 'XYZ' })]);
    const l = tabloSatirlari([{ urunId: '11', hal: s, yazilir: true, satirKimligi: (x) => x, bosKimlik: (y) => `bos${y}` }], (_, sk) => sk === 'o10');
    expect(l.map((x) => `${x.tur}:${x.anahtar}`)).toEqual(['parca:11|', 'adim:11|o10', 'giren:11|o10|12', 'yeniGiren:11|o10|boso10', 'adim:11|o20', 'adim:11|o30', 'bekleyen:11|y1', 'yeni:11|bos']);
    expect(tabloSatirlari([{ urunId: '11', hal: UC(), yazilir: false, satirKimligi: (x) => x, bosKimlik: () => 'bos' }], () => false).map((x) => x.tur)).toEqual(['parca', 'adim', 'adim', 'adim']);
  });
});
