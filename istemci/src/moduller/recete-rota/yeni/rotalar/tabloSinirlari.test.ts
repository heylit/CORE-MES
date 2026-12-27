import { describe, expect, it } from 'vitest';
import { BOS_BEKLEYEN, bekleyenSayisi, bekleyeniCevir, bekleyeniOnar, gecerliBekleyen, type Bekleyen } from './bekleyen.ts';
import type { Adim } from './kurallar.ts';
import { AZAMI_ADIM, duzeltilecekler, parcayaYaz, satirCogalt, satirSil, type ParcaHali, type SatirHedefi } from './rotaTablosu.ts';
import { opCoz, tabloKatalogu, yerMetni } from './tabloCozum.ts';
import { adimOrnegi, TABLO_KATALOGU, tabloKatalogOrnegi } from './test-veri.ts';

const k = tabloKatalogOrnegi();
const adim = (no: number, ek: Partial<Adim> = {}): Adim => ({ ...adimOrnegi({ id: `o${String(no)}`, seq: no, opNo: no, ins: [] }), ...ek });
const hal = (...adimlar: Adim[]): ParcaHali => ({ adimlar, bekleyen: BOS_BEKLEYEN });
const yaz = (h: ParcaHali, hedef: SatirHedefi, hucreler: Record<string, string>, silme = false) => parcayaYaz(k, '11', h, [{ hedef, hucreler }], { elle: true, silme });
const o10: SatirHedefi = { tur: 'adim', adimId: 'o10' };

describe('5358 tablo: katalog kenarları', () => {
  it('hatta görünen kod kısaltmadan kurulur: kısaltması olan operasyonun kendi kodu sırayla yazılınca tanınmaz', () => {
    const [trn] = TABLO_KATALOGU.opdefs;
    const s = tabloKatalogu({ op: new Map([['51', { ...trn!, id: '51', code: 'OPR-7', abbr: 'KES', name: 'Kesme' }], ['52', { ...trn!, id: '52', code: 'DLM', abbr: 'DL', name: 'Delme' }]]), istasyon: new Map(), malzeme: new Map(), firmalar: [], rotali: () => false });
    expect(opCoz(s, 'KES20')).toMatchObject({ deger: { id: '51' } });
    expect(opCoz(s, 'DLM20')).toMatchObject({ yok: true });
  });
  it('istasyon ile fason firma aynı kodu taşıyorsa hücrede adı yazar', () => {
    const [ist] = TABLO_KATALOGU.stations;
    const s = tabloKatalogu({ op: new Map(), istasyon: new Map([['61', { ...ist!, id: '61', code: 'X1', name: 'Küçük freze' }]]), malzeme: new Map(), firmalar: [{ id: '62', code: 'X1', name: 'Örnek firma' }], rotali: () => false });
    expect(yerMetni(s, adim(10, { stationId: '61' }))).toBe('Küçük freze');
  });
});

describe('5358 tablo: rotaya girmemesi gereken değer hücrede bekler', () => {
  const iki = () => hal(adim(10), adim(20));
  it.each([
    ['ham kart çıktı olmaz', 'cikti', 'HM-0016', 'çıktı olamaz'],
    ['kendi rotası olan kart çıktı olmaz', 'cikti', 'ORN-YM-13', ''],
    ['adım iki dalda olmaz', 'dal', 'A B', 'tek dalda'],
  ])('%s', (_, sutun, metin, neden) => {
    const s = yaz(iki(), o10, { [sutun]: metin });
    expect(s.adimlar).toEqual(iki().adimlar);
    expect(s.bekleyen.hucreler[`o10|${sutun}`]).toMatchObject({ metin, hatali: true });
    expect(s.bekleyen.hucreler[`o10|${sutun}`]!.neden).toContain(neden);
  });
  it('adım kendi dalıyla birleşmez', () => {
    const h = hal(adim(10, { dal: 'A' }), adim(20));
    const s = yaz(h, o10, { birlesen: 'A' });
    expect(s.adimlar).toEqual(h.adimlar);
    expect(s.bekleyen.hucreler['o10|birlesen']).toMatchObject({ hatali: true });
  });
  it('doğru olan operasyon boşaltılınca değişmez ve nedeni söylenir; Delete ile silmede susulur', () => {
    expect(yaz(iki(), o10, { op: '' })).toMatchObject({ adimlar: iki().adimlar, atlanan: [{ sutun: 'op' }] });
    expect(yaz(iki(), o10, { op: '' }, true).atlanan).toEqual([]);
  });
  it('giren satırının kodu aynı adımdaki başka girene çevrilmez', () => {
    const h = hal(adim(10, { ins: [{ itemId: '12', qty: 2, scrap: 0 }, { itemId: '16', qty: 1, scrap: 0 }] }), adim(20));
    const s = yaz(h, { tur: 'giren', adimId: 'o10', giren: '16' }, { giren: 'HM-0012' });
    expect(s.adimlar).toEqual(h.adimlar);
    expect(s.bekleyen.hucreler['o10|g:16|giren']!.neden).toContain('zaten giren');
  });
});

describe('5358 tablo: satır işlemlerinin kenarları', () => {
  const girenli = () => hal(adim(10, { ins: [{ itemId: '12', qty: 2, scrap: 0 }, { itemId: '16', qty: 1, scrap: 0 }] }), adim(20));
  it('dalın ortasına eklenen satır dalın adet çarpanını da alır', () => {
    const h = hal(adim(10, { dal: 'A', adetCarpani: 2 }), adim(20, { dal: 'A', adetCarpani: 2 }), adim(30, { birlesen: ['A'] }));
    expect(yaz(h, { tur: 'yeni', kimlik: 'n1', sonraId: 'o10' }, { op: 'FRZ' }).adimlar.find((x) => x.id === 'n1')).toMatchObject({ dal: 'A', adetCarpani: 2 });
  });
  it('girenlerin tamamı yeniden yazılınca kalkan girenin kırmızı hücresi de kalkar, duranınki kalır', () => {
    const kirmizi = yaz(yaz(girenli(), { tur: 'giren', adimId: 'o10', giren: '16' }, { adet: 'abc' }), { tur: 'giren', adimId: 'o10', giren: '12' }, { adet: 'xyz' });
    expect(Object.keys(kirmizi.bekleyen.hucreler).sort()).toEqual(['o10|g:12|adet', 'o10|g:16|adet']);
    expect(Object.keys(yaz(kirmizi, o10, { giren: 'HM-0012 x3' }).bekleyen.hucreler)).toEqual(['o10|g:12|adet']);
  });
  it('silinen adımın bekleyen giren satırı da kalkar', () => {
    const b = yaz(girenli(), { tur: 'yeniGiren', kimlik: 'g1', adimId: 'o10' }, { giren: 'YOK-1' });
    expect(b.bekleyen.satirlar).toHaveLength(1);
    expect(satirSil(b, { adimlar: new Set(['o10']), bekleyen: new Set(), girenler: [] }).bekleyen).toEqual(BOS_BEKLEYEN);
  });
  it(`çoğaltma ${String(AZAMI_ADIM)} adımda durur, sığmayan sayılır`, () => {
    const h = hal(...Array.from({ length: AZAMI_ADIM - 1 }, (_, i) => adim((i + 1) * 10)));
    let n = 0;
    const s = satirCogalt(h, ['o10', 'o20', 'o30'], () => `k${String(++n)}`);
    expect(s.adimlar).toHaveLength(AZAMI_ADIM);
    expect(s).toMatchObject({ sigmayan: 2, yeniler: ['k1'] });
  });
});

describe('5358 bekleyen hücreler rota değişince', () => {
  const hucre = (metin: string, opId = '21') => ({ metin, neden: '', hatali: true, opId });
  const satir = (kimlik: string, sonraId: string | null, tur: 'adim' | 'giren' = 'adim', metin = 'XYZ') => ({ kimlik, tur, sonraId, hucreler: { op: { metin, neden: '', hatali: true } } });
  const b = (hucreler: Bekleyen['hucreler'], satirlar: Bekleyen['satirlar'] = []): Bekleyen => ({ hucreler, satirlar });
  it('altındaki değer başka yerden değişen hücrenin metni düşer, ötekiler durur', () => {
    const once = [adim(10), adim(20)];
    const sonra = [adim(10, { setup: 45 }), adim(20)];
    expect(Object.keys(bekleyeniOnar(b({ 'o10|haz': hucre('abc'), 'o10|isl': hucre('def'), 'o20|haz': hucre('ghi') }), once, sonra).hucreler)).toEqual(['o10|isl', 'o20|haz']);
  });
  it('silinen adımın ardındaki bekleyen satır öncekine bağlanır, bekleyen giren satırı düşer', () => {
    const s = bekleyeniOnar(b({}, [satir('s1', 'o20'), satir('g1', 'o20', 'giren'), satir('s2', 'o10')]), [adim(10), adim(20)], [adim(10)]);
    expect(s.satirlar.map((x) => [x.kimlik, x.sonraId])).toEqual([['s1', 'o10'], ['s2', 'o10']]);
  });
  it('kayıtta numarası değişen adımın hücresi ve ardındaki satır onunla taşınır', () => {
    const s = bekleyeniCevir(b({ 'y-1|haz': hucre('abc'), 'o20|g:12|adet': hucre('def') }, [satir('s1', 'y-1'), satir('s2', null)]), (x) => ({ 'y-1': 'o20', o20: 'o30' })[x] ?? x);
    expect(Object.keys(s.hucreler)).toEqual(['o20|haz', 'o30|g:12|adet']);
    expect(s.satirlar.map((x) => x.sonraId)).toEqual(['o20', null]);
  });
  it('aynı numarada başka operasyon duruyorsa hücre onun üstünde görünmez', () => {
    expect(Object.keys(gecerliBekleyen(b({ 'o10|haz': hucre('abc', '21'), 'o20|haz': hucre('def', '21') }), [adim(10), adim(20, { opId: '22' })]).hucreler)).toEqual(['o10|haz']);
  });
  it('boş açılmış satır yazılmayan sayılmaz', () => {
    expect(bekleyenSayisi(b({}, [{ kimlik: 's1', tur: 'adim', sonraId: null, hucreler: {} }, satir('s2', null, 'adim', '')]))).toBe(0);
    expect(bekleyenSayisi(b({ 'o10|haz': hucre('abc') }, [satir('s3', null)]))).toBe(2);
  });
});

describe('5358 tablo: düzeltilecek yerler', () => {
  it('anlaşılmayan her hücre adımı ve nedeniyle bir iştir; düzelince listeden düşer', () => {
    const s = yaz(hal(adim(10), adim(20)), o10, { haz: 'x', isl: 'abc' });
    const l = duzeltilecekler('11', { hal: s, satirKimligi: (a) => a });
    expect(l.map((x) => [x.adimId, x.sutun, x.metin])).toEqual([['o10', 'haz', 'x'], ['o10', 'isl', 'abc']]);
    expect(l.every((x) => x.neden !== '')).toBe(true);
    const d = yaz(s, o10, { haz: '3', isl: '4' });
    expect(duzeltilecekler('11', { hal: d, satirKimligi: (a) => a })).toEqual([]);
  });
});
