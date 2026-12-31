import { describe, expect, it } from 'vitest';
import type { IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { Adim } from './adim-tablosu.ts';
import { birimYaz, duruslar, eksikGirdiler, isAnlari, isSayilari, olculenBirim, oncekiIsler, parcaMetni, planFarki, simdiGirdisi, verdigi, yettigiAdet, yuzdeFarki, type IsGirdisi, type IsMalzemesi, type MalzemeIsi } from './is-verisi.ts';

// 5767: iş emri penceresinin sayıları. Veriler uydurmadır.
const saat = (s: string) => `2026-11-11T${s}:00.000Z`;
const adim = (ek: object) => ({ isEmriId: 52, opNo: 20, durum: 'calisiyor', fason: false, hedef: 48, yapilan: 0, ...ek } as unknown as Adim);
const is = (opNo: number, ek: object = {}) => ({ id: opNo, opNo, sira: opNo, ad: `Örnek ${String(opNo)}`, durum: 'bekliyor', kismiKatilimOpNo: null, baslama: null, bitis: null, saglamAdet: null, fason: null, ...ek } as unknown as IsEmri);
const girdi = (ek: object = {}) => ({ malzemeId: 9, kod: 'ORN-9', ad: 'ORN çubuk', birim: 'kg', birAdet: '2', gereken: '96', istasyonda: '40', eksik: false, yerler: [], istek: null, tasinan: false, ...ek } as unknown as IsMalzemesi);
const bu = (m: IsMalzemesi[], kalanAdet = 48) => ({ kalanAdet, malzemeler: m } as unknown as MalzemeIsi);

describe('5767 plan farkı', () => {
  it('15 dakikaya kadar plana uygun, 16. dakikada fark yazar', () => {
    expect(planFarki(saat('08:15'), saat('08:00'))).toEqual({ metin: 'plana uygun', ton: 'tamam' });
    expect(planFarki(saat('08:16'), saat('08:00'))).toEqual({ metin: '16 dk geç', ton: 'uyari' });
    expect(planFarki(saat('08:00'), saat('08:16'))).toEqual({ metin: '16 dk erken', ton: 'tamam' });
  });
  it('plan ya da gerçekleşen yoksa fark yoktur', () => {
    expect([planFarki(null, saat('08:00')), planFarki(saat('08:00'), null), planFarki(saat('08:00'), undefined), yuzdeFarki(5, null), yuzdeFarki(5, '0')]).toEqual([null, null, null, null, null]);
  });
  it('süre yüzdesi %10 üstünde uyarıdır', () => {
    expect([yuzdeFarki(5.5, '5'), yuzdeFarki(5.6, '5'), yuzdeFarki(4, '5'), yuzdeFarki(5, '5')].map((x) => [x?.metin, x?.ton])).toEqual([['%10 uzun', 'tamam'], ['%12 uzun', 'uyari'], ['%20 kısa', 'tamam'], ['plana uygun', 'tamam']]);
  });
  it('kısa çevrim saniyeyle yazılır; ölçülmemiş süre sıfır yazılmaz', () => {
    expect([birimYaz(0.2), birimYaz(5.25)]).toEqual(['12 sn', '5,3 dk']);
    expect([olculenBirim(0), olculenBirim(0.001), olculenBirim(null), olculenBirim(0.2)]).toEqual([null, null, null, 0.2]);
  });
  it('geçmiş girişte saat verilmez, yazılmayan gün null kalır; yeniden açılan işin eski bitişi yazılmaz', () => {
    const g = isAnlari(is(20, { durum: 'tamam', baslama: saat('08:00'), bitis: saat('09:00'), gecmisGiris: { baslama: null, bitis: '2026-11-10' } }));
    expect([g.baslama, g.bitis, g.baslamaMetni]).toEqual([null, null, null]);
    expect(g.bitisMetni).not.toMatch(/\d{2}[:.]\d{2}$/);
    expect(isAnlari(is(20, { durum: 'calisiyor', baslama: saat('08:00'), bitis: saat('09:00') })).bitis).toBeNull();
  });
});

describe('5767 adetler', () => {
  it('kalan: çalışan işte terminalin sayısı, okunmadıysa null; başlamamışta hedef; bitende 0; iptalde null; fasonda dönmeyen', () => {
    const say = is(20, { sayim: { saglam: 10, hurda: 1, red: 0, hatali: 0, kalitede: 0 } });
    expect(isSayilari(adim({}), say, bu([], 35)).kalan).toBe(35);
    expect(isSayilari(adim({}), say, undefined).kalan).toBeNull();
    expect(isSayilari(adim({ durum: 'bekliyor' }), say, bu([], 12)).kalan).toBe(48);
    expect(isSayilari(adim({ durum: 'tamam' }), say, undefined).kalan).toBe(0);
    expect(isSayilari(adim({ durum: 'iptal' }), say, bu([], 12)).kalan).toBeNull();
    expect(isSayilari(adim({ fason: true, yapilan: 10 }), null, undefined).kalan).toBe(38);
  });
  it('bekleyen: kalitedeki ve ilk parça kararı bekleyen; fazla sayım gelenden çıkarılır', () => {
    const s = isSayilari(adim({}), is(20, { sayim: { saglam: 10, hurda: 0, red: 0, hatali: 5, kalitede: 2 }, kararBekliyor: 1, girenAsimi: { giren: 48, sayilan: 50 } }), undefined);
    expect([s.bekleyen, s.fazla]).toEqual([3, 2]);
    expect(isSayilari(adim({}), null, undefined).fazla).toBeNull();
  });
});

describe('5767 önceki iş', () => {
  it('yalnız parçası bu işe geçen işin adı yazılır; bitmişse beklenmez', () => {
    const isler = [is(10, { kismiKatilimOpNo: 30, durum: 'tamam' }), is(20, { kismiKatilimOpNo: 30 }), is(30)];
    const o = oncekiIsler(isler[2]!, isler, [adim({ isEmriId: 20, yapilan: 12 })]);
    expect([o.verenler.map((x) => x.ad), o.bitmeyen.map((x) => x.ad), o.belirsiz]).toEqual([['OP 10 Örnek 10', 'OP 20 Örnek 20'], ['OP 20 Örnek 20'], false]);
    expect(o.bitmeyen.map(verdigi)).toEqual(['12 / 48 adet verdi']);
    expect(o.verenler.map(verdigi)[0]).toBe('henüz parça vermedi');
  });
  it('dallı rotada parçasının nereye geçtiği bilinmeyen iş ad olarak yazılmaz, belirsiz kalır', () => {
    const isler = [is(10), is(20, { kismiKatilimOpNo: 40 }), is(30)];
    expect(oncekiIsler(isler[2]!, isler, [])).toEqual({ verenler: [], bitmeyen: [], belirsiz: true });
    expect(oncekiIsler(null, isler, []).belirsiz).toBe(true);
    expect(oncekiIsler(isler[0]!, isler, []).belirsiz).toBe(false);
  });
  it('iptal edilen iş beklenmez', () => {
    const isler = [is(10, { durum: 'iptal', kismiKatilimOpNo: 20 }), is(20)];
    expect(oncekiIsler(isler[1]!, isler, [])).toEqual({ verenler: [], bitmeyen: [], belirsiz: false });
  });
});

describe('5767 duruşlar', () => {
  const s = (id: string, islem: string, ek: object = {}) => ({ id, islem, istasyon: { id: 2 }, neden: null, sureDk: null, ...ek } as unknown as UretimAkisiSatiri);
  const oku = (l: UretimAkisiSatiri[], duruyor = false) => duruslar(l, duruyor).map((x) => [x.neden, x.sure, x.suruyor]);
  it('süre devam satırından, yoksa kapatan satırın açıklamasından gelir ve nedenden ayrılır', () => {
    expect(oku([s('1', 'Duraklatıldı', { neden: 'ORN mola' }), s('2', 'Devam edildi', { sureTuru: 'duraklama', sureDk: 16 })])).toEqual([['ORN mola', '16 dk', false]]);
    expect(oku([s('1', 'Duraklatıldı', { neden: 'ORN mola' }), s('2', 'Durduruldu', { neden: 'ORN arıza · Duraklama 5 dk sürdü' })], true)).toEqual([['ORN mola', '5 dk', false], ['ORN arıza', null, true]]);
  });
  it('başka istasyonun devamı duruşu kapatmaz; süren duruş yalnız iş duruyorsa sürer', () => {
    const l = [s('1', 'Durduruldu'), s('2', 'Devam edildi', { istasyon: { id: 3 }, sureTuru: 'duraklama', sureDk: 4 })];
    expect([oku(l, true), oku(l, false)]).toEqual([[[null, null, true]], [[null, null, false]]]);
  });
});

describe('5767 malzeme', () => {
  it('önceki operasyonun parçası stokta kg durur, adet yazar; hammadde kendi birimindedir', () => {
    expect([parcaMetni(girdi({ tasinan: true }), '20'), parcaMetni(girdi(), '20'), parcaMetni(girdi({ tasinan: true, birAdet: '0' }), '20')]).toEqual(['10\u00a0adet', '20\u00a0kg', '20\u00a0kg']);
  });
  it('eksik: yetmeyen hammadde; taşınan parça eksik sayılmaz; yettiği adet istasyondakinden', () => {
    const cubuk = girdi();
    expect(eksikGirdiler(bu([cubuk, girdi({ istasyonda: '96' }), girdi({ tasinan: true })]))).toEqual([cubuk]);
    expect(yettigiAdet(bu([cubuk]), cubuk)).toBe(20);
    expect(eksikGirdiler(undefined)).toEqual([]);
  });
  const cumle = (l: IsMalzemesi[], ek: object = {}) => {
    const a = adim({ durum: 'bekliyor', sistemStatusu: 'malzeme', nedenler: [], tedarik: [], maddeler: [], onaylar: [], elleEksikler: [], ...ek });
    const mg = { acik: () => true, kisa: (_: string, ad: string) => ad } as unknown as IsGirdisi['mg'];
    const isi = bu(l);
    return simdiGirdisi({ emirId: 5, a, is: is(20), isler: [], adimlar: [], mg }, { bu: isi, eksik: eksikGirdiler(isi), onceki: { verenler: [], bitmeyen: [], belirsiz: false }, satirlar: [], hedef: 48, kalan: 48, bekleyen: 0, hurda: 0, saglam: 0, birimDk: null });
  };
  it('iki eksik malzemede yetecek adet en azı olandan', () => {
    expect(cumle([girdi(), girdi({ malzemeId: 10, istasyonda: '14' })]).malzeme?.adetlik).toBe(7);
  });
  it('terminale gönderilmemiş olmak durduran hazırlık eksiği sayılmaz; kendi cümlesi vardır', () => {
    expect(cumle([], { maddeler: ['yayin', 'cnc'].map((m) => ({ madde: m, hal: 'eksik', ham: 'eksik' })) }).durduran).toHaveLength(1);
  });
});
