import { describe, expect, it } from 'vitest';
import type { BekleyenHatali, IsMalzemeleriCevabi, IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { gonderParcasi, etiketMetni, hataliNo, hataliSatirlari, isimKur, teslimBekleyen, okutulanParcalar, malzemeIsleri, topluya, type IsimVerisi, type Parca } from './isim-kurallar.ts';
import { parcaMiktari, parcaNotu } from './isim-metinleri.ts';
import { ornekTeslim } from './test-ortak.tsx';

type Is = IsMalzemeleriCevabi['isler'][number];
type M = Is['malzemeler'][number];
const uc = (istasyonId: number) => ({ konumId: 20 + istasyonId, kod: `IST-${String(istasyonId)}`, ad: `Freze ${String(istasyonId)}`, istasyonId });
const m = (ek: Partial<M> = {}): M => ({ malzemeId: 7, kod: 'ORN-7', ad: 'Örnek çubuk', birim: 'adet', birAdet: '1.000', gereken: '40.000', istasyonda: '10.000', eksik: false, tasinan: false, yerler: [], istek: null, ...ek });
const is = (malzemeler: M[], ek: Partial<Is> = {}): Is => ({ uretimEmriId: 1, emirNo: 'ORN-UE-1', opNo: 20, adimAd: 'Frezeleme', calisiyor: true, kalanAdet: 40, malzemeler, ...ek });
const gelen = (id: number, miktar: string, ek: Parameters<typeof ornekTeslim>[0] = {}) => ornekTeslim({ id, malzemeId: 7, uretimEmriId: 1, miktar, hedef: uc(3), statuId: null, ...ek });
const s = (ek: Partial<IstasyonSepetiSatiri> = {}): IstasyonSepetiSatiri => ({
  malzemeId: 9, kod: 'ORN-9', ad: 'Örnek mil', partiId: 5, partiEtiketi: 'ORN-L', statuId: 2, miktar: '12.000', yolda: '0.000', uretimEmriId: 1, emirNo: 'ORN-UE-1', getiren: null, gelis: null, koken: 'uretim',
  sonraki: { istasyonId: 4, kod: 'IST-4', ad: 'Taşlama', opNo: 30 }, sonrakiYok: null, ...ek,
});
const kur = (ek: Partial<IsimVerisi> = {}) => isimKur({ istasyonId: 3, uretimEmriId: 1, opNo: 20, isler: [is([m()])], gelenler: [], gelecek: [], sepet: { emirler: [], satirlar: [] }, gonderdiklerim: [], simdi: 0, ...ek });
const ozet = (l: Parca[]) => l.map((p) => [p.durum, Number(p.miktar), p.eylem]);
const parcalar = (malzeme: M, ek: Partial<IsimVerisi> = {}) => ozet(kur({ isler: [is([malzeme])], ...ek }).girdiler[0]!.parcalar);

describe('4868 İşim: malzemenin parçaları', () => {
  it('40 gereken, 10 burada, 15 gelen: al 15 ve iste 15 yan yana; toplam gerekeni verir', () => {
    expect(parcalar(m({ yolda: '15.000' }), { gelenler: [gelen(1, '15.000')] })).toEqual([['Geldi', 15, 'al'], ['Eksik', 15, 'iste']]);
  });
  it('5430: çubuktan kesilmiş parçanın eksiği ve yeri parçayla yazar, çubuğun kendisi çubukla', () => {
    const yerler = [{ konum: 'Raf', miktar: '0.875', konumId: 70, istasyonId: null, tur: 'oda' as const, buEmrin: true }];
    const yazi = (tasinan: boolean) => {
      const p = kur({ isler: [is([m({ tasinan, birAdet: '0.0175', gereken: '1.750', istasyonda: '0.875', yerler })])] }).girdiler[0]!.parcalar[0]!;
      return [parcaMiktari(p), parcaNotu({ ...p, durum: 'Eksik', eylem: 'iste' })];
    };
    expect(yazi(true)).toEqual(['50 adet', 'Raf: 50']);
    expect(yazi(false)).toEqual(['0,875 adet', 'Raf: 0,875']);
  });
  it('istek açıksa İste kalkar; kapanınca geri gelir; hepsi buradaysa parça yok', () => {
    const istek = (durum: 'acik' | 'iptal') => m({ istek: { id: 1, no: 'MI-1', durum } });
    expect(parcalar(istek('acik'))).toEqual([['İstendi', 30, null]]);
    expect(parcalar(istek('iptal'))).toEqual([['Eksik', 30, 'iste']]);
    expect(parcalar(m({ istasyonda: '40.000' }))).toEqual([]);
    expect(kur({ isler: [is([m({ emreVerilen: '5.000' })])] }).girdiler[0]!.burada).toBe('15.000');
  });
  it('yoldaki kişinin gelenlerinde yoksa Yolda yazar, düğme yok; bir kısmıysa kalan istenir', () => {
    expect(parcalar(m({ yolda: '30.000' }))).toEqual([['Yolda', 30, null]]);
    expect(parcalar(m({ yolda: '20.000' }), { gelenler: [gelen(1, '5.000')] })).toEqual([['Geldi', 5, 'al'], ['Yolda', 15, null], ['Eksik', 10, 'iste']]);
  });
  it('5350: başkasının işi olan gelen de istasyonun ekranında alınır, ikinci kez istenmez', () => {
    expect(parcalar(m({ yolda: '30.000' }), { gelenler: [gelen(1, '30.000', { baskasinin: true })] })).toEqual([['Geldi', 30, 'al']]);
  });
  it('önceki adımın parçası istenmez: orada duran alınır, kalanı önceki adımda yazar', () => {
    const onceki = { ...s({ malzemeId: 7, statuId: 1, miktar: '20.000' }), kaynak: { id: 2, kod: 'IST-2', ad: 'Torna' } };
    expect(parcalar(m({ tasinan: true }), { gelecek: [onceki] })).toEqual([['Önceki istasyonda', 20, 'cek'], ['Önceki adımda', 10, null]]);
    expect(parcalar(m({ tasinan: true }), { gelecek: [{ ...onceki, miktar: '30.000' }] })).toEqual([['Önceki istasyonda', 30, 'cek']]);
  });
  it('önceki istasyonda duran hammadde eksikten düşer; o alınmadan kalan istenmez, alınınca istenir (madde 19)', () => {
    const onceki = { ...s({ malzemeId: 7, statuId: null, miktar: '20.000' }), kaynak: { id: 2, kod: 'IST-2', ad: 'Torna' } };
    expect(parcalar(m(), { gelecek: [onceki] })).toEqual([['Önceki istasyonda', 20, 'cek'], ['Eksik', 10, null]]);
    expect(parcalar(m({ istek: { id: 1, no: 'MI-1', durum: 'acik' } }), { gelecek: [onceki] })).toEqual([['Önceki istasyonda', 20, 'cek'], ['İstendi', 10, null]]);
    expect(parcalar(m(), { gelecek: [{ ...onceki, miktar: '30.000' }] })).toEqual([['Önceki istasyonda', 30, 'cek']]);
    expect(parcalar(m({ istasyonda: '30.000' }))).toEqual([['Eksik', 10, 'iste']]);
    const eksik = kur({ isler: [is([m()])], gelecek: [onceki] }).girdiler[0]!.parcalar[1]!;
    expect(parcaNotu(eksik)).toBe('Önce önceki istasyondakini al; kalanı sonra istenir');
  });
  it('bitmiş işten artan parça ayrı satırdır: bir kez bildirilir, gereken toplamına ve sıradaki işe girmez (4985)', () => {
    const artan = (bildirildi: string | null) => m({ tasinan: true, artan: { miktar: '3.000', statuId: 1, bildirildi } });
    expect(parcalar(artan(null))).toEqual([['Önceki adımda', 30, null], ['Onay gerekir', 3, 'bildir']]);
    expect(parcalar(artan('2026-12-24T09:00:00Z'))).toEqual([['Önceki adımda', 30, null], ['Planlamaya bildirildi', 3, null]]);
    expect(parcalar(m({ tasinan: true, istasyonda: '40.000', artan: { miktar: '3.000', statuId: 1, bildirildi: null } })), 'hepsini saymış, eksiye düşmüş iş').toEqual([['Onay gerekir', 3, 'bildir']]);
    const g = kur({ isler: [is([artan(null)])] });
    expect(malzemeIsleri(g)).toEqual([]);
    expect(parcaNotu(g.girdiler[0]!.parcalar[1]!)).toBe('Bitmiş işten arttı; kullanmak için Planlama onayı gerekir');
    const okutulan = okutulanParcalar({ tur: 'malzeme', malzeme: { id: 7, kod: null, ad: null, birim: null }, parti: null, yerler: [] }, g.girdiler[0]!.parcalar);
    expect(ozet(okutulan), 'okutulan artan işe girmez').toEqual([['Önceki adımda', 30, null]]);
  });
  it('fasondan dönen parça mal kabulden alınır; oradaki, kalan sayıdan düşer', () => {
    const kabulde = (miktar: string) => m({ tasinan: true, yerler: [{ konum: 'Mal kabul', miktar, konumId: 70, istasyonId: null, tur: 'kabul', buEmrin: true }] });
    expect(parcalar(kabulde('10.000'))).toEqual([['Mal kabulde', 10, 'cek'], ['Önceki adımda', 20, null]]);
    expect(parcalar(kabulde('30.000'))).toEqual([['Mal kabulde', 30, 'cek']]);
  });
  it('statülü parça ham girdiye yazılmaz, girdisi olmayan gelende görünür', () => {
    const g = kur({ gelenler: [gelen(1, '5.000', { statuId: 2 })] });
    expect([ozet(g.girdiler[0]!.parcalar), ozet(g.girdisiz)]).toEqual([[['Eksik', 30, 'iste']], [['Geldi', 5, 'al']]]);
  });
  it('bir teslim iki adımın girdisine birden yazılmaz; başka istasyona giden hiç yazılmaz', () => {
    const g = kur({ opNo: null, isler: [is([m({ yolda: '15.000' })]), is([m({ yolda: '15.000' })], { opNo: 30 })], gelenler: [gelen(1, '15.000'), gelen(2, '9.000', { hedef: uc(4) })] });
    expect(g.girdiler.flatMap((x) => x.parcalar).filter((p) => p.eylem === 'al')).toHaveLength(1);
    expect(g.belirsiz).toEqual([]);
  });
  it('yalnız seçili iş ve adım; iş yoksa girdi boş', () => {
    expect(kur({ isler: [is([m()]), is([m()], { uretimEmriId: 2 }), is([m()], { opNo: 30 })] }).girdiler).toHaveLength(1);
    expect(kur({ uretimEmriId: null, opNo: null }).girdiler).toEqual([]);
  });
});

describe('4868 İşim: Gönder ve kaybolmaması gerekenler', () => {
  it('yalnız rotada yeri olan uygun parça gönderilir; ötekiler nedeniyle düğmesiz', () => {
    const y = (ek: Partial<IstasyonSepetiSatiri>) => { const p = gonderParcasi(s(ek)); return [p.durum, p.eylem]; };
    expect([y({}), y({ kaliteDurumu: 'sartli' }), y({ sonraki: null, sonrakiYok: 'son-adim' })]).toEqual([['Hazır', 'gonder'], ['Hazır', 'gonder'], ['Hazır', 'gonder']]);
    expect([y({ kaliteDurumu: 'karar_bekliyor' }), y({ kaliteDurumu: 'red' }), y({ sonraki: null, sonrakiYok: 'fason' }), y({ sonraki: null, sonrakiYok: 'ayni-istasyon' }), y({ sonraki: null, sonrakiYok: 'rota-disi' }), y({ miktar: '0.000', yolda: '4.000' })])
      .toEqual([['Karar bekliyor', null], ['Red', null], ['Fasona gidecek', null], ['Burada sürecek', null], ['Rota dışı', null], ['Yolda', null]]);
  });
  it('artan yalnız depoya geri verilir; süren işin hammaddesi artan sayılmaz', () => {
    const ham = (uretimEmriId: number | null) => s({ koken: 'teslim', uretimEmriId, statuId: null });
    const g = kur({ sepet: { emirler: [{ id: 5, emirNo: 'ORN-UE-5' }], satirlar: [ham(1), ham(5), ham(8), ham(null)] } });
    expect([ozet(g.artan), g.gonder]).toEqual([[['Arttı', 12, 'geri'], ['İşi yok', 12, 'geri']], []]);
  });
  it('artanın kararı bekleyen ve red olanı geri verilmez, hâli yazar', () => {
    const artan = (ek: Partial<IstasyonSepetiSatiri>) => s({ koken: 'teslim', uretimEmriId: 8, statuId: null, ...ek });
    const g = kur({ sepet: { emirler: [], satirlar: [artan({ kaliteDurumu: 'karar_bekliyor' }), artan({ kaliteDurumu: 'red' }), artan({ kaliteDurumu: 'sartli' })] } });
    expect(ozet(g.artan)).toEqual([['Arttı', 12, 'geri']]);
    expect(ozet(g.ayrilan), '5427: artan sayılmaz, ayrı bölümdedir').toEqual([['Karar bekliyor', 12, null], ['Red', 12, null]]);
  });
  it('işi belli olmayan gelen, öteki işin parçası ve alınmayan gönderim görünür', () => {
    const g = kur({
      isler: [is([m()]), is([m()], { uretimEmriId: 2 })], gelenler: [gelen(1, '5.000', { uretimEmriId: null }), gelen(2, '5.000', { uretimEmriId: 2 }), gelen(3, '5.000', { malzemeId: 99 })],
      sepet: { emirler: [], satirlar: [s(), s({ uretimEmriId: 2 })] }, gonderdiklerim: [gelen(4, '3.000', { kaynak: uc(3), hedef: uc(4) }), gelen(5, '3.000', { kaynak: uc(3), hedef: uc(4), durum: 'red' }), gelen(6, '3.000', { kaynak: uc(9), hedef: uc(4) })],
    });
    expect([g.belirsiz.map((p) => p.anahtar), g.girdisiz.map((p) => p.anahtar)]).toEqual([['t1'], ['t3']]);
    expect([g.gonder.map((p) => p.anahtar), g.oteki.map((p) => p.anahtar)]).toEqual([['s9-5-2-1'], ['t2', 's9-5-2-2']]);
    expect(ozet(g.alinmadi)).toEqual([['Alınmadı', 3, 'geri-cek'], ['Almadı', 3, null]]);
  });
  describe('malzeme işleri: eylem başına bir satır (4870 M6-M9)', () => {
    const isleri = (v: Partial<IsimVerisi>) => malzemeIsleri(kur(v)).map((x) => [x.eylem, x.parcalar.map((p) => Number(p.miktar))]);
    const sepet = { emirler: [], satirlar: [s()] };
    const onceki = { ...s({ malzemeId: 7, statuId: 1, miktar: '5.000' }), kaynak: { id: 2, kod: 'IST-2', ad: 'Torna' } };
    it('eksik malzeme gönderilecek parçayı örtmez; sıra al, çek, iste, gönder', () => {
      expect(isleri({ sepet, gelenler: [gelen(1, '5.000')] }).map((x) => x[0])).toEqual(['al', 'iste', 'gonder']);
      expect(isleri({ sepet }).map((x) => x[0])).toEqual(['iste', 'gonder']);
      expect(isleri({ sepet, isler: [] })).toEqual([['gonder', [12]]]);
      expect(isleri({ isler: [] })).toEqual([]);
      expect(isleri({ isler: [is([m({ malzemeId: 8 }), m({ tasinan: true })])], gelecek: [onceki] }).map((x) => x[0])).toEqual(['cek', 'iste']);
    });
    it('önceki istasyondaki malzeme eldeki yetiyorsa iş değildir, bir birim eksikse iştir', () => {
      const eldeki = (istasyonda: string) => isleri({ isler: [is([m({ tasinan: true, istasyonda })])], gelecek: [onceki] });
      expect(eldeki('40.000')).toEqual([]);
      expect(eldeki('39.999')).toEqual([['cek', [5]]]);
    });
    it('aynı eylemin satırları birliktedir; yeri seçilecek satır tek başına ve ötekilerden sonra gelir', () => {
      const son = (partiId: number) => s({ partiId, sonraki: null, sonrakiYok: 'son-adim' });
      expect(isleri({ isler: [], sepet: { emirler: [], satirlar: [son(1), s({ miktar: '3.000' }), s({ partiId: 6, miktar: '4.000' })] } })).toEqual([['gonder', [3, 4]]]);
      expect(isleri({ isler: [], sepet: { emirler: [], satirlar: [son(1), son(2)] } })).toEqual([['gonder', [12]]]);
      expect(topluya(gonderParcasi(son(1)))).toBe(false);
    });
    it('fasona giden (5415: düğmeleri satırın altındadır), kararı bekleyen ve red parça gönderme işi değildir', () => {
      const fasona = s({ sonraki: null, sonrakiYok: 'fason', sonrakiAdim: { opNo: 30, ad: 'ORN Kaplama', fason: { isEmriId: 70, cikisAlani: true, alanlar: [{ konumId: 90, alanId: 15, ad: 'Sevkiyat alanı', kod: 'ALAN-15', yer: 'ORN-B1 L2-M3' }] } } });
      const birakildi = { ...fasona, sonrakiAdim: { ...fasona.sonrakiAdim!, fason: { ...fasona.sonrakiAdim!.fason!, birakilabilir: 0 } } };
      expect([fasona, { ...fasona, kaliteDurumu: 'red' as const }, birakildi].map((x) => [gonderParcasi(x).eylem, gonderParcasi(x).durum])).toEqual([[null, 'Fasona gidecek'], [null, 'Red'], [null, 'Bırakıldı']]);
      expect(isleri({ isler: [], sepet: { emirler: [], satirlar: [fasona, s({ kaliteDurumu: 'red' }), s({ kaliteDurumu: 'karar_bekliyor' })] } })).toEqual([]);
    });
  });
});

describe('4868 okutulan etiketin satırı', () => {
  const malzeme = (partiId: number | null) => ({ tur: 'malzeme' as const, malzeme: { id: 9, kod: null, ad: null, birim: null }, parti: partiId === null ? null : { id: partiId, etiket: 'ORN-L' }, yerler: [] });
  const parcalari = [gonderParcasi(s()), gonderParcasi(s({ partiId: 6 })), gonderParcasi(s({ malzemeId: 10 }))];
  it('lot yazıyorsa yalnız o lotun satırı, yazmıyorsa malzemenin bütün satırları', () => {
    expect(okutulanParcalar(malzeme(6), parcalari)).toEqual([parcalari[1]]);
    expect(okutulanParcalar(malzeme(null), parcalari)).toEqual(parcalari.slice(0, 2));
    expect(okutulanParcalar({ tur: 'bilinmiyor', kod: 'ORN' }, parcalari)).toEqual([]);
  });
});

describe('5427 Hatalı, kalite bekliyor', () => {
  const YER = { ad: 'Freze 3', hedef: null, teslimNo: null, zaman: null, teslim: null };
  const h = (id: number, ek: Partial<BekleyenHatali> = {}): BekleyenHatali => ({
    id, lotNo: `ORN-L-H0${String(id)}`, opNo: 50, adet: 1, neden: 'ORN çizik', karar: null, zaman: '2026-12-28T10:00:00+03:00', etiket: 'basildi', uretimEmri: { id: 1, emirNo: 'ORN-UE-1' },
    yer: { ...YER, durum: 'ayrilmadi' }, sonraki: null, adimAd: 'Görsel muayene', ...ek,
  });
  const yolda = (id: number) => h(id, { yer: { ...YER, durum: 'yolda', hedef: 'Kalite', teslimNo: `TS-${String(id)}`, teslim: { id, surum: 1 } } });
  const satir = (l: BekleyenHatali[]) => hataliSatirlari(l).map((x) => [x.durum, x.adet, x.hatalilar.map((y) => y.id), x.kaliteye]);

  it('aynı işin aynı operasyonundakiler tek satırdır; başka iş ve operasyon ayrıdır', () => {
    expect(satir([h(5), h(6, { adet: 2 }), h(7, { opNo: 60 }), h(8, { uretimEmri: { id: 2, emirNo: 'ORN-UE-2' } })])).toEqual([
      ['Kaliteye teslim edilmedi', 3, [5, 6], true], ['Kaliteye teslim edilmedi', 1, [7], true], ['Kaliteye teslim edilmedi', 1, [8], true],
    ]);
  });
  it('teslim bekleyen önce yazar; yoldaki her teslim ayrı satırdır; kalitedeki ve karantinadaki düğmesizdir', () => {
    const l = [h(1, { yer: { ...YER, durum: 'kalitede', ad: 'Kalite' } }), h(2, { yer: { ...YER, durum: 'karantinada', ad: 'Karantina' } }), yolda(3), yolda(4), h(5, { yer: { ...YER, durum: 'istasyonda' } })];
    expect(satir(l)).toEqual([
      ['Kaliteye teslim edilmedi', 1, [5], true], ['Kaliteye yolda', 1, [3], false], ['Kaliteye yolda', 1, [4], false], ['Kalitede', 1, [1], false], ['Karantinada', 1, [2], false],
    ]);
    expect(teslimBekleyen(hataliSatirlari(l))).toBe(1);
  });
  it('reddedilen karar bekleyenle aynı satıra girmez', () => {
    expect(satir([h(1), h(2, { karar: 'red' })])).toEqual([['Kaliteye teslim edilmedi', 1, [1], true], ['Red, kaliteye teslim edilmedi', 1, [2], true]]);
    expect(satir([h(3, { karar: 'red', yer: yolda(3).yer })])).toEqual([['Red, kaliteye yolda', 1, [3], false]]);
  });
  it('ortak baş bir kez yazar, uzun liste kısalır; başlıkla aynı olan yazılmaz', () => {
    const lot = (n: number) => Array.from({ length: n }, (_, i) => `ORN-L-H0${String(i + 1)}`);
    expect([lot(1), lot(2), lot(9), ['ORN-L-H01', 'ORN-M-H02'], ['ORN-L-H'], ['ORN-L-H', 'ORN-M-H01']].map(etiketMetni))
      .toEqual(['ORN-L-H01', 'ORN-L-H01, H02', 'ORN-L-H01 … H09', 'ORN-L-H01, ORN-M-H02', null, 'ORN-L-H, ORN-M-H01']);
  });
  it('etiketteki numaranın ayırt eden sonu yazar; lotun tek hatalısında numaranın tamamı', () => {
    expect(['ORN-L-H05', 'ORN-L-H12', 'ORN-L-H', 'OP 50 hatalısı'].map(hataliNo)).toEqual(['H05', 'H12', 'ORN-L-H', 'OP 50 hatalısı']);
  });
});
