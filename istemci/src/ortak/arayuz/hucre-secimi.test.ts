import { describe, expect, it } from 'vitest';
import { baslikSatiri, cizilecekler, doldurmaIstekleri, olayBosMu, panoCoz, panoYaz, secimAlani, tekHucre, yapistirmaOlayi, yapistirmaOzeti, yazmaOlayi, type SecimSutunu, type YapistirmaGirdisi } from './hucre-secimi.ts';
import { sayiCoz } from './duzenlenir-tablo.ts';

const SUTUNLAR: SecimSutunu[] = [
  { anahtar: 'kontrol', baslik: 'Kontrol', kilitli: true },
  { anahtar: 'op', baslik: 'Operasyon', esAdlar: ['Op'] },
  { anahtar: 'yer', baslik: 'İstasyon' },
  { anahtar: 'sure', baslik: 'Süre' },
];
const VERI: Record<string, Record<string, string>> = {
  a: { kontrol: 'Hazır', op: 'FRZ', yer: 'T1', sure: '5' }, b: { op: 'TOR', yer: 'T2', sure: '6' }, c: { op: 'KNT', yer: 'T3', sure: '7' }, d: { op: 'YIK', yer: 'T4', sure: '8' },
};
const oku = (r: string, s: string) => VERI[r]?.[s] ?? '';
const yapistir = (metin: string, g: Partial<YapistirmaGirdisi> = {}) =>
  yapistirmaOlayi({ metin, hedefler: ['a', 'b', 'c', 'd'], sutunlar: SUTUNLAR, basSutun: 3, seciliSatir: 1, seciliSutun: 1, oku, ...g });
const kisa = (l: readonly { satir: string; sutun: string; metin: string }[]) => l.map((x) => `${x.satir}.${x.sutun}=${x.metin}`);

describe('pano', () => {
  it('aradaki boş satır yerini korur, en sondaki tek satır sonu satır sayılmaz', () => {
    expect(panoCoz('5\r\n\r\n7\r\n')).toEqual([['5'], [''], ['7']]);
    expect(panoCoz('5\n\n')).toEqual([['5'], ['']]);
    expect(panoCoz('')).toEqual([]);
  });
  it('çok sütunda bütünüyle boş satırın hücresi yoktur, kısa satır kısa kalır', () => {
    expect(panoCoz('a\tb\n\nc\nd\t')).toEqual([['a', 'b'], [], ['c'], ['d', '']]);
  });
  it('tırnak içindeki satır sonu ve sekme hücrenin içindedir; kapanmayan tırnak yazıdır', () => {
    expect(panoCoz('"bir\niki"\t"a""b"\nüç\t4')).toEqual([['bir\niki', 'a"b'], ['üç', '4']]);
    expect(panoCoz('"A" tipi\t5\n"\t6')).toEqual([['"A" tipi', '5'], ['"', '6']]);
  });
  it('yazılan metin aynen geri okunur', () => {
    const t = [['a\tb', 'c"d'], ['', 'iki\nsatır']];
    expect(panoCoz(panoYaz(t))).toEqual(t);
  });
});

describe('seçim', () => {
  it('satır kimliğiyle tutulur: araya satır girince aynı satırda kalır', () => {
    const s = { ...tekHucre('b', 'yer'), ucSatir: 'c', ucSutun: 'op' };
    expect(secimAlani(s, ['a', 'b', 'c'], ['op', 'yer'])).toEqual({ r1: 1, r2: 2, c1: 0, c2: 1 });
    expect(secimAlani(s, ['yeni', 'a', 'b', 'c'], ['op', 'yer'])).toEqual({ r1: 2, r2: 3, c1: 0, c2: 1 });
  });
  it('uç satır kalkınca etkin hücreye iner, etkin satır kalkınca seçim yoktur', () => {
    const s = { ...tekHucre('b', 'yer'), ucSatir: 'c' };
    expect(secimAlani(s, ['a', 'b'], ['op', 'yer'])).toEqual({ r1: 1, r2: 1, c1: 1, c2: 1 });
    expect(secimAlani(s, ['a', 'c'], ['op', 'yer'])).toBeNull();
  });
});

describe('yapıştırma', () => {
  it('seçili hücreden başlar; aradaki boş hücre değeri siler, alttaki değer kaymaz', () => {
    expect(kisa(yapistir('50\n\n70').olay.hucreler)).toEqual(['a.sure=50', 'b.sure=', 'c.sure=70']);
  });
  it('kısa satırın olmayan hücresine dokunulmaz, boş hücre siler', () => {
    expect(kisa(yapistir('X1\t50\nX2\nX3\t', { basSutun: 2 }).olay.hucreler)).toEqual(['a.yer=X1', 'a.sure=50', 'b.yer=X2', 'c.yer=X3', 'c.sure=']);
  });
  it('aynı metin yeniden yazılmaz: kopyalayıp aynı yere yapıştırmak boş olaydır', () => {
    expect(olayBosMu(yapistir('FRZ\tT1\t5\nTOR\tT2\t6', { basSutun: 1 }).olay)).toBe(true);
  });
  it('zaten duran metin ayrıca bildirilir ama tek başına olay değildir; kapalı hücreninki bildirilmez', () => {
    const { olay } = yapistir('DEL\tT1', { basSutun: 1 });
    expect(kisa(olay.hucreler)).toEqual(['a.op=DEL']);
    expect(olay.ayni).toEqual([{ satir: 'a', sutun: 'yer', metin: 'T1' }]);
    expect(yapistir('DEL\tT1', { basSutun: 1, kapali: (_r, s) => (s === 'yer' ? 'Onayda' : null) }).olay.ayni).toEqual([]);
  });
  it('kapalı satırın metni düşer, alttakiler kaymaz, nedeni söylenir', () => {
    const { olay } = yapistir('50\n60\n70', { kapali: (r) => (r === 'b' ? 'Onayda' : null) });
    expect(kisa(olay.hucreler)).toEqual(['a.sure=50', 'c.sure=70']);
    expect(olay.yazilmayan).toEqual([{ satir: 'b', sutun: 'sure', metin: '60', neden: 'Onayda' }]);
  });
  it('çevrilemeyen metin yazılmaz, nedeniyle döner; ötekiler yazılır', () => {
    const coz: YapistirmaGirdisi['coz'] = (_r, _s, m) => (Number.isNaN(sayiCoz(m)) ? { neden: 'Belirsiz sayı' } : { deger: String(sayiCoz(m)) });
    const { olay } = yapistir('1.234\n12,5', { coz });
    expect(olay.hucreler).toEqual([{ satir: 'b', sutun: 'sure', metin: '12,5', deger: '12.5' }]);
    expect(olay.yazilmayan).toEqual([{ satir: 'a', sutun: 'sure', metin: '1.234', neden: 'Belirsiz sayı' }]);
  });
  it('taşan satır yeni satır adayıdır; boş olanı gelmez, sınırı aşan sayılır', () => {
    const { olay } = yapistir('1\n2\n\n4\n5', { hedefler: ['d'], yeniSatirSiniri: 2 });
    expect(kisa(olay.hucreler)).toEqual(['d.sure=1']);
    expect(olay.yeniSatirlar.map((y) => y.hucreler['sure']?.metin)).toEqual(['2', '4']);
    expect(olay.sigmayanSatir).toBe(1);
  });
  it('yeni satırın çevrilemeyen hücresi satırla birlikte döner', () => {
    const { olay } = yapistir('x', { hedefler: [], coz: () => ({ neden: 'Sayı değil' }) });
    expect(olay.yeniSatirlar).toEqual([{ hucreler: {}, yazilmayan: [{ sutun: 'sure', metin: 'x', neden: 'Sayı değil' }] }]);
  });
  it('sağa taşan sütun yazılmaz ve sayılır', () => {
    const { olay } = yapistir('50\tfazla');
    expect([kisa(olay.hucreler), olay.sigmayanSutun]).toEqual([['a.sure=50'], 1]);
  });
  it('tek değer seçimin bütününe, katı olan kopya sırayla yazılır; katı değilse bir kez', () => {
    expect(kisa(yapistir('9', { seciliSatir: 3 }).olay.hucreler)).toEqual(['a.sure=9', 'b.sure=9', 'c.sure=9']);
    expect(kisa(yapistir('1\n2', { seciliSatir: 4 }).olay.hucreler)).toEqual(['a.sure=1', 'b.sure=2', 'c.sure=1', 'd.sure=2']);
    expect(kisa(yapistir('1\n2', { seciliSatir: 3 }).olay.hucreler)).toEqual(['a.sure=1', 'b.sure=2']);
  });
  it('başlık satırı sütunları adından eşler; gizli sütun atlanır ve adı söylenir', () => {
    const gorunen = SUTUNLAR.filter((s) => s.anahtar !== 'yer');
    const { olay } = yapistir('SÜRE\tistasyon\tOp\n11\tT9\tDEL', { sutunlar: gorunen, tumSutunlar: SUTUNLAR, basSutun: 2 });
    expect(kisa(olay.hucreler)).toEqual(['a.sure=11', 'a.op=DEL']);
    expect([olay.baslikli, olay.gizliSutunlar]).toEqual([true, ['İstasyon']]);
  });
  it('yalnız bir kısmı sütun adı olan ya da tek kalan satır veridir', () => {
    expect(baslikSatiri([['Operasyon', 'temizlik'], ['a', 'b']], SUTUNLAR)).toBeNull();
    expect(baslikSatiri([['Operasyon', 'Op'], ['a', 'b']], SUTUNLAR)).toBeNull();
    expect(baslikSatiri([['Operasyon']], SUTUNLAR)).toBeNull();
  });
  it('kilitli sütundan başlayan dış metin ilk yazılır sütuna, tablonun kendi satır kopyası kendi sütunlarına gider', () => {
    expect(kisa(yapistir('DEL\tT9', { basSutun: 0 }).olay.hucreler)).toEqual(['a.op=DEL', 'a.yer=T9']);
    const { olay } = yapistir('Hazır\tDEL\tT9\t3', { basSutun: 0, kopyaSutunlari: SUTUNLAR.map((s) => s.anahtar) });
    expect(kisa(olay.hucreler)).toEqual(['a.op=DEL', 'a.yer=T9', 'a.sure=3']);
  });
  it('bütün satırın kopyası başka hücre seçiliyken de kendi sütunlarına gider ve seçili satırların hepsine yazılır', () => {
    const { olay } = yapistir('Hazır\tDEL\tT9\t3', { basSutun: 1, seciliSatir: 2, kopyaSutunlari: SUTUNLAR.map((s) => s.anahtar) });
    expect(kisa(olay.hucreler)).toEqual(['a.op=DEL', 'a.yer=T9', 'a.sure=3', 'b.op=DEL', 'b.yer=T9', 'b.sure=3']);
    expect(olay.sigmayanSutun).toBe(0);
  });
  it('aradaki kilitli sütun dış metni yutmaz; tablodan kopyalanan kilitli sütun başka sütuna yazılmaz', () => {
    const arada = [SUTUNLAR[1]!, { anahtar: 'okunan', baslik: 'Okunan', kilitli: true }, SUTUNLAR[2]!, SUTUNLAR[3]!];
    const dis = yapistir('DEL\tT9\t3', { sutunlar: arada, basSutun: 0 });
    expect([kisa(dis.olay.hucreler), dis.olay.sigmayanSutun]).toEqual([['a.op=DEL', 'a.yer=T9', 'a.sure=3'], 0]);
    const ic = yapistir('DEL\tokunan söz\tT9', { sutunlar: arada, basSutun: 0, kopyaSutunlari: ['op', 'okunan', 'yer'] });
    expect([kisa(ic.olay.hucreler), ic.olay.sigmayanSutun]).toEqual([['a.op=DEL', 'a.yer=T9'], 0]);
    expect(kisa(yapistir('T8', { sutunlar: arada, basSutun: 2, kopyaSutunlari: ['okunan'] }).olay.hucreler)).toEqual(['a.yer=T8']);
    // Kopyalanan sütun sayısı tutmuyorsa metin dışarıdandır; kilitli sütunun sırasındaki değer düşmez.
    expect(kisa(yapistir('DEL\tT9\t3', { sutunlar: arada, basSutun: 0, kopyaSutunlari: ['op', 'okunan'] }).olay.hucreler)).toEqual(['a.op=DEL', 'a.yer=T9', 'a.sure=3']);
    expect(kisa(yapistir('9', { sutunlar: arada, basSutun: 0, seciliSutun: 3 }).olay.hucreler)).toEqual(['a.op=9', 'a.yer=9']);
  });
  it('özet yazılmayanı söyler', () => {
    const { olay, satirSayisi } = yapistir('50\n60', { kapali: (r) => (r === 'b' ? 'Onayda' : null) });
    expect(yapistirmaOzeti(olay, satirSayisi)).toEqual({ tur: 'uyari', metin: '2 satır yapıştırıldı; 1 hücre yazılmadı.' });
    expect(yapistirmaOzeti(yapistir('50').olay, 1)).toEqual({ tur: 'bilgi', metin: '1 satır yapıştırıldı.' });
  });
});

describe('silme ve doldurma', () => {
  it('silmede kapalı hücre sessizce geçilir', () => {
    const o = yazmaOlayi('sil', ['a', 'b'].map((satir) => ({ satir, sutun: 'sure', metin: '' })), { oku, kapali: (r) => (r === 'b' ? 'Onayda' : null) });
    expect([kisa(o.hucreler), o.yazilmayan]).toEqual([['a.sure='], []]);
  });
  it('ilk satırlar altına sırayla tekrarlanır, kilitli sütun doldurulmaz', () => {
    expect(kisa(doldurmaIstekleri(['a', 'b', 'c', 'd'], 2, [SUTUNLAR[0]!, SUTUNLAR[3]!], oku))).toEqual(['c.sure=5', 'd.sure=6']);
  });
});

describe('çizilecek satırlar', () => {
  it('görünen aralık ile tutulan satır çizilir, aralarındaki boşluk sayılır', () => {
    expect(cizilecekler(10, 4, 5, [1])).toEqual([{ bosluk: 1, once: 1 }, { satir: 1 }, { bosluk: 2, once: 4 }, { satir: 4 }, { satir: 5 }, { bosluk: 4, once: 10 }]);
    expect(cizilecekler(2, 0, 50, [-1, 7])).toEqual([{ satir: 0 }, { satir: 1 }]);
  });
});
