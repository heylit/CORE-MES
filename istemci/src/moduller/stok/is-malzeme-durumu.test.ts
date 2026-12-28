import { describe, expect, it } from 'vitest';
import type { IsMalzemeleriCevabi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { baslatmaMalzemesi, baslatmaMalzemesiMetni, durumMetni, isMalzemeDurumu, isteMiktari, malzemeYetmesi, yerdenAlinacak } from './is-malzeme-durumu.ts';

type Malzeme = IsMalzemeleriCevabi['isler'][number]['malzemeler'][number];
const malzeme = (malzemeId: number, gereken: string, istasyonda: string, istek: Malzeme['istek'] = null): Malzeme => ({
  malzemeId, kod: `HM-${malzemeId}`, ad: null, birim: null, birAdet: '1.000', gereken, istasyonda, eksik: Number(istasyonda) < 1, tasinan: false, yerler: [], istek,
});
const is = (uretimEmriId: number, malzemeler: Malzeme[]): IsMalzemeleriCevabi['isler'][number] => ({
  uretimEmriId, emirNo: `UE-${uretimEmriId}`, opNo: 10, adimAd: 'Tornalama', calisiyor: false, kalanAdet: 10, malzemeler,
});
const uc = (istasyonId: number | null) => ({ konumId: 1, kod: 'K', ad: 'K', istasyonId });
const teslim = (uretimEmriId: number | null, hedefIstasyonId: number | null, durum: Teslim['durum'] = 'yolda'): Teslim => ({
  id: 1, no: 'TS-1', malzemeId: 1, malzemeAd: null, miktar: '1.000', partiId: null, statuId: null, kaynak: uc(null), hedef: uc(hedefIstasyonId),
  uretimEmriId, istekId: null, aciklama: null, durum, alinan: null, redNedeni: null, gonderenAd: null, kapatanAd: null, aliciAd: null,
  gonderim: '2026-10-26T08:00:00+03:00', kapanis: null, surum: 1,
});

describe('isin malzeme durumu (618)', () => {
  const c: IsMalzemeleriCevabi = { isler: [
    is(70, [
      malzeme(1, '10.000', '0.000'),
      malzeme(2, '10.000', '2.000', { id: 3, no: 'IST-3', durum: 'acik' }),
      malzeme(3, '10.000', '12.000'),
      // Teslim edilmiş istek açık sayılmaz: hâlâ yetmiyorsa eksiktir.
      malzeme(4, '10.000', '0.000', { id: 4, no: 'IST-4', durum: 'teslim' }),
    ]),
    is(71, [malzeme(9, '5.000', '0.000')]),
  ] };

  it('yalniz o emrin girdisini sayar; acik istekli eksik "istendi", istegi kapali eksik "eksik"', () => {
    expect(isMalzemeDurumu(c, [], 2, 70)).toEqual({ girdi: 4, eksik: 2, istendi: 1, gelen: 0, yetme: { adetlik: 0, kalanAdet: 10, miktar: '0.000', birim: null, kod: 'HM-1', ad: null, malzemeId: 1, birAdet: '1.000' } });
  });

  it('4868: eksigi yoldaki karsiliyorsa cip ve baslatma uyarisi eksik demez; bir kismi yoldaysa eksik kalir', () => {
    const y = (yolda: string): IsMalzemeleriCevabi => ({ isler: [{ ...is(70, [{ ...malzeme(1, '10.000', '0.000'), yolda }]), siradaki: true }] });
    expect(isMalzemeDurumu(y('10.000'), [], 2, 70)).toMatchObject({ eksik: 0, istendi: 1 });
    expect(baslatmaMalzemesi(y('10.000'), 70)).toEqual({ hal: 'eksik', eksik: 0, istendi: 1 });
    expect(isMalzemeDurumu(y('9.000'), [], 2, 70)).toMatchObject({ eksik: 1, istendi: 0 });
    expect(baslatmaMalzemesi(y('9.000'), 70)).toEqual({ hal: 'eksik', eksik: 1, istendi: 0 });
  });

  it('gelen: yalniz bu emir icin bu istasyona yolda olan teslimler', () => {
    const gelenler = [teslim(70, 2), teslim(70, 3), teslim(71, 2), teslim(null, 2), teslim(70, 2, 'teslim')];
    expect(isMalzemeDurumu(c, gelenler, 2, 70).gelen).toBe(1);
  });

  it('4675: emre elle verilen istasyondakiyle birlikte sayilir: hepsi verilen eksik degil, kismi verilen eksik', () => {
    const v = (id: number, istasyonda: string, emreVerilen: string): Malzeme => ({ ...malzeme(id, '104.000', istasyonda), emreVerilen });
    const isler = [{ ...is(72, [v(1, '0.000', '104.000'), v(2, '54.000', '50.000'), v(3, '10.000', '50.000')]), kalanAdet: 104 }];
    expect(isMalzemeDurumu({ isler }, [], 2, 72)).toMatchObject({ girdi: 3, eksik: 1, istendi: 0, yetme: { adetlik: 60, miktar: '60.000', malzemeId: 3 } });
  });

  it('5250: baskasinin istedigi miktar istenecekten duser', () => {
    const m = malzeme(1, '10.000', '2.000');
    expect([isteMiktari({ ...m, istenen: '3.000' }), isteMiktari({ ...m, yolda: '4.000', istenen: '3.000' })]).toEqual(['5.000', '1.000']);
  });
  it('4868: istenen ve baska yerden alinan miktar yolda geleni duser, sifirin altina inmez', () => {
    const m = { ...malzeme(1, '40.000', '10.000'), yerler: [{ konum: 'T1', miktar: '20.000', konumId: 12, istasyonId: 1, tur: 'istasyon' as const, buEmrin: true }] };
    expect([isteMiktari(m), isteMiktari({ ...m, yolda: '15.000' }), isteMiktari({ ...m, yolda: '42.000' })]).toEqual(['30.000', '15.000', '0.000']);
    expect([yerdenAlinacak(m, 12, true), yerdenAlinacak({ ...m, yolda: '15.000' }, 12, true)]).toEqual(['20.000', '15.000']);
  });

  it('girdisi olmayan emir bos doner', () => {
    expect(isMalzemeDurumu(c, [], 2, 99)).toEqual({ girdi: 0, eksik: 0, istendi: 0, gelen: 0, yetme: null });
  });

  it('yetme: calisan adimin en kisitli girdisi kac adete yeter; bir adetligi bilinmeyen girdi sayilmaz, girdisiz adimda null', () => {
    const m = (id: number, birAdet: string, istasyonda: string): Malzeme => ({ ...malzeme(id, '99.000', istasyonda), birAdet });
    const y = malzemeYetmesi([
      { ...is(80, [m(1, '0.400', '9.000')]), opNo: 10 },
      { ...is(80, [m(2, '0.400', '3.600'), m(3, '2.000', '30.000'), m(4, '0.000', '1.000')]), opNo: 20, calisiyor: true, kalanAdet: 15 },
    ]);
    expect(y).toEqual({ adetlik: 9, kalanAdet: 15, miktar: '3.600', birim: null, kod: 'HM-2', ad: null, malzemeId: 2, birAdet: '0.400' });
    expect(malzemeYetmesi([is(81, [])])).toBeNull();
    expect(malzemeYetmesi([])).toBeNull();
  });

  it('yetme: bir adetligi sifir olan girdi en basta olsa da sayilmaz; kesirli adet asagi yuvarlanir (2.6 -> 2)', () => {
    const m = (id: number, birAdet: string, istasyonda: string): Malzeme => ({ ...malzeme(id, '99.000', istasyonda), birAdet });
    const y = malzemeYetmesi([{ ...is(82, [m(5, '0.000', '0.000'), m(6, '1.000', '2.600'), m(7, '1.000', '5.000')]), calisiyor: true }]);
    expect(y).toEqual({ adetlik: 2, kalanAdet: 10, miktar: '2.600', birim: null, kod: 'HM-6', ad: null, malzemeId: 6, birAdet: '1.000' });
    expect(malzemeYetmesi([is(83, [m(8, '0.000', '4.000')])])).toBeNull();
  });

  it('5437 T6: kalan is icin gereken buradaysa kalan adedin hepsine yeter; yetmiyorsa bir adetlige bolunur', () => {
    const y = (gereken: string, istasyonda: string, kalanAdet: number, ek: Partial<Malzeme> = {}) =>
      malzemeYetmesi([{ ...is(84, [{ ...malzeme(9, gereken, istasyonda), birAdet: '0.018', ...ek }]), kalanAdet }])?.adetlik;
    expect([y('1.750', '1.750', 100), y('1.750', '1.749', 100), y('1.487', '1.487', 85), y('0.017', '0.017', 1)]).toEqual([100, 97, 85, 1]);
    expect(y('1.750', '0.750', 100, { emreVerilen: '1.000' })).toBe(100);
    expect(y('1.750', '3.600', 100)).toBe(200);
  });

  it('metin once yapilacak isi soyler: gelen, sonra eksik, sonra istendi', () => {
    expect(durumMetni({ girdi: 3, eksik: 1, istendi: 1, gelen: 2 })).toEqual({ metin: 'Gelen 2', ton: 'bilgi' });
    expect(durumMetni({ girdi: 3, eksik: 1, istendi: 1, gelen: 0 })).toEqual({ metin: '1 eksik', ton: 'hata' });
    expect(durumMetni({ girdi: 3, eksik: 0, istendi: 2, gelen: 0 })).toEqual({ metin: 'İstendi 2', ton: 'uyari' });
    expect(durumMetni({ girdi: 3, eksik: 0, istendi: 0, gelen: 0 })).toEqual({ metin: 'Girdi tamam', ton: 'tamam' });
  });
});

describe('4876 başlatmadan önce eksik malzeme', () => {
  const c = (malzemeler: Malzeme[], siradaki = true): IsMalzemeleriCevabi => ({ isler: [{ ...is(70, malzemeler), ...(siradaki ? { siradaki: true as const } : {}) }, { ...is(71, [malzeme(9, '5.000', '0.000')]), siradaki: true }] });
  const yer = [{ konum: 'K', miktar: '1.000', konumId: 1, istasyonId: null, tur: null, buEmrin: true }];
  it('bir adetlik varsa eksik değil; istenen ayrı sayılır; kapanmış istek ve başka emir sayılmaz', () => {
    const l = [malzeme(1, '10.000', '0.000'), malzeme(2, '10.000', '2.000'), malzeme(3, '10.000', '0.000', { id: 3, no: 'I-3', durum: 'acik' }), malzeme(4, '10.000', '0.000', { id: 4, no: 'I-4', durum: 'iptal' })];
    expect(baslatmaMalzemesi(c(l), 70)).toEqual({ hal: 'eksik', eksik: 2, istendi: 1 });
    expect(baslatmaMalzemesi(c([malzeme(2, '10.000', '2.000')]), 70)).toEqual({ hal: 'tamam' });
  });
  it('sıradaki olmayan adımda ve hiçbir yerde olmayan önceki adım parçasında eksik yok; okunmadıysa hâli ayrıdır', () => {
    expect(baslatmaMalzemesi(c([malzeme(1, '10.000', '0.000')], false), 70)).toEqual({ hal: 'tamam' });
    const tasinan = { ...malzeme(5, '10.000', '0.000'), tasinan: true };
    expect(baslatmaMalzemesi(c([tasinan]), 70)).toEqual({ hal: 'tamam' });
    expect(baslatmaMalzemesi(c([{ ...tasinan, yerler: yer }]), 70)).toEqual({ hal: 'eksik', eksik: 1, istendi: 0 });
    expect(baslatmaMalzemesi(undefined, 70)).toEqual({ hal: 'okunamadi' });
  });
  it('metin', () => {
    expect(baslatmaMalzemesiMetni({ hal: 'eksik', eksik: 2, istendi: 0 })).toBe('Malzeme eksik · 2 girdi · başlatmayı engellemez');
    expect(baslatmaMalzemesiMetni({ hal: 'eksik', eksik: 1, istendi: 1 })).toBe('Malzeme: 1 eksik, 1 istendi · başlatmayı engellemez');
    expect(baslatmaMalzemesiMetni({ hal: 'eksik', eksik: 0, istendi: 1 })).toBe('Malzeme istendi · 1 girdi gelmedi · başlatmayı engellemez');
    expect([baslatmaMalzemesiMetni({ hal: 'tamam' }), baslatmaMalzemesiMetni({ hal: 'okunamadi' })]).toEqual([null, null]);
  });
});
