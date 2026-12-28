import { describe, expect, it } from 'vitest';
import type { IsMalzemeleriCevabi, IstasyonSepetleriCevabi, IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { cekilecekler, isimKur, malzemeIsleri } from './isim-kurallar.ts';
import { isinMalzemeOzeti } from './isin-malzeme-ozeti.ts';

// 5114: iş akışının okuduğu özet. Adlar uydurmadır; ürün kodu ORN-PRC, iş 42, istasyon 7.
const satir = (o: Partial<IstasyonSepetiSatiri> = {}) => ({
  malzemeId: 8, kod: 'ORN-PRC', ad: 'ORN gövde', partiId: null, partiEtiketi: null, statuId: null, miktar: '3.000', yolda: '0', uretimEmriId: 42, getiren: null, gelis: null,
  koken: 'uretim', sonraki: { istasyonId: 9, kod: 'ORN-FRZ', ad: 'ORN Freze', opNo: 20 }, sonrakiYok: null, sonrakiAdim: null, kaliteDurumu: 'serbest', ...o,
}) as unknown as IstasyonSepetiSatiri;
const yoldaki = (malzemeId: number, kod: string, miktar: string) => ({ id: malzemeId, no: `TS-${String(malzemeId)}`, malzemeId, kod, malzemeAd: kod, miktar });
const girdi = (o: object = {}) => ({ malzemeId: 7, kod: 'ORN-HM', ad: 'ORN çubuk', birim: 'adet', birAdet: '1', gereken: '30.000', istasyonda: '30.000', emreVerilen: '0', yolda: '0', eksik: false, tasinan: false, yerler: [], istek: null, ...o });
// Önceki adımın parçası bu adımın girdisi; statüsü olan satır yalnız böyle girdiye yazılır.
const onceki = (o: object = {}) => girdi({ malzemeId: 8, kod: 'ORN-PRC', tasinan: true, ...o });
const bekleyen = (malzemeId: number, miktar: string) => satir({ malzemeId, kod: malzemeId === 8 ? 'ORN-PRC' : `ORN-${String(malzemeId)}`, miktar, statuId: 3, kaynak: { id: malzemeId } } as never);
const isler = (malzemeler: object[]) => ({ isler: malzemeler.length === 0 ? [] : [{ uretimEmriId: 42, emirNo: 'UE-ORN-42', opNo: 10, adimAd: 'Torna', calisiyor: true, siradaki: true, kalanAdet: 30, malzemeler }] }) as unknown as IsMalzemeleriCevabi;
const ozet = (d: { cikan?: IstasyonSepetiSatiri[]; bekleyen?: IstasyonSepetiSatiri[]; yolda?: object[]; edilen?: object[] } = {}, malzemeler: object[] = [girdi()]) => isinMalzemeOzeti(
  isler(malzemeler),
  { istasyon: { id: 7, kod: 'IST-7', ad: 'x' }, gelen: { bekleyen: d.bekleyen ?? [], yolda: d.yolda ?? [] }, cikan: d.cikan ?? [], edilen: d.edilen ?? [] } as unknown as IstasyonSepetleriCevabi, 7, 42, null, 'ORN-PRC');

describe('işin malzeme özeti (5114)', () => {
  it('her çıkan satırı tek yerde sayılır: hazır, fason, aynı istasyon, yeri belirsiz, kalitede', () => {
    const o = ozet({ cikan: [
      satir({ miktar: '3.000' }), satir({ miktar: '2.000', sonraki: null, sonrakiYok: 'son-adim' }), satir({ miktar: '4.000', sonraki: null, sonrakiYok: 'fason' }),
      satir({ miktar: '5.000', sonraki: null, sonrakiYok: 'ayni-istasyon' }), satir({ miktar: '6.000', sonraki: null, sonrakiYok: 'rota-disi' }), satir({ miktar: '7.000', sonraki: null, sonrakiYok: null }),
      satir({ miktar: '8.000', kaliteDurumu: 'karar_bekliyor' }), satir({ miktar: '1.000', kaliteDurumu: 'red' }),
    ] });
    expect([o.hazir, o.fason, o.burada, o.belirsiz, o.kalite].map((p) => [p.satir, p.adet])).toEqual([[2, 5], [1, 4], [1, 5], [2, 13], [2, 9]]);
  });
  it('5440: depoda biten parça ne teslim bekler ne yeri belirsizdir', () => {
    const o = ozet({ cikan: [satir({ sonraki: null, sonrakiYok: 'son-adim', depoda: { sevkiyatAlani: true } })] });
    expect([o.hazir, o.belirsiz, o.depoda].map((p) => p.adet ?? p.satir)).toEqual([0, 0, 3]);
  });
  it('teslim alınıp burada duran girdi ve sıfırlanmış satır üretilen parça değildir', () => {
    const o = ozet({ cikan: [satir({ koken: 'teslim' }), satir({ miktar: '0.000' })] });
    expect([o.hazir, o.fason, o.burada, o.belirsiz, o.kalite].map((p) => p.satir)).toEqual([0, 0, 0, 0, 0]);
  });
  it('adede çevrilemeyen satır varken adet bilinmez, sıfır yazılmaz', () => {
    const o = ozet({ cikan: [satir({ miktar: '3.000' }), satir({ malzemeId: 99, kod: 'ORN-KG', miktar: '2.500' })] });
    expect(o.hazir).toEqual({ satir: 2, adet: null });
  });
  it('gelen: bekleyen ve yoldaki aynı malzemeyse toplanır; ayrı malzemelerin adedi toplanmaz', () => {
    expect(ozet({ bekleyen: [bekleyen(8, '10.000')], yolda: [yoldaki(8, 'ORN-PRC', '20.000')] }, [onceki({ istasyonda: '0.000' })]).gelen).toEqual({ satir: 2, adet: 30 });
    expect(ozet({ yolda: [yoldaki(7, 'ORN-HM', '30.000'), yoldaki(8, 'ORN-PRC', '30.000')] }).gelen).toEqual({ satir: 2, adet: null });
    expect(ozet().gelen).toEqual({ satir: 0, adet: 0 });
  });
  // Şeridin saydığı bekleyen parça, İşim'in "Teslim al" satırıdır; ikisi ayrı okumadan gelir ama kural tektir.
  it.each<[string, Parameters<typeof ozet>, { satir: number; adet: number | null }]>([
    ['eldeki yetmiyor', [{ bekleyen: [bekleyen(8, '5.000')] }, [onceki({ istasyonda: '10.000' })]], { satir: 1, adet: 5 }],
    ['eldeki kalan işe yetiyor', [{ bekleyen: [bekleyen(8, '5.000')] }, [onceki({ istasyonda: '30.000' })]], { satir: 0, adet: 0 }],
    ['yetiyor ama yolda teslim var', [{ bekleyen: [bekleyen(8, '5.000')], yolda: [yoldaki(8, 'ORN-PRC', '4.000')] }, [onceki({ istasyonda: '30.000' })]], { satir: 1, adet: 4 }],
    ['iki girdiden yalnız biri yetmiyor', [{ bekleyen: [bekleyen(8, '5.000'), bekleyen(6, '3.000')] }, [onceki({ istasyonda: '30.000' }), onceki({ malzemeId: 6, istasyonda: '0.000' })]], { satir: 1, adet: 3 }],
    ['malzemesi hiçbir girdide yok', [{ bekleyen: [bekleyen(99, '5.000')] }, [onceki({ istasyonda: '0.000' })]], { satir: 0, adet: 0 }],
    ['işlenmiş parça, ham girdiye yazılmaz', [{ bekleyen: [bekleyen(8, '5.000')] }, [onceki({ tasinan: false, istasyonda: '0.000' })]], { satir: 0, adet: 0 }],
    ['adım listede yok', [{ bekleyen: [bekleyen(8, '5.000')] }, []], { satir: 0, adet: 0 }],
    ['aynı malzeme ama başka emrin', [{ bekleyen: [{ ...bekleyen(8, '5.000'), uretimEmriId: 43 }] }, [onceki({ istasyonda: '0.000' })]], { satir: 0, adet: 0 }],
  ])('önceki istasyonda bekleyen yalnız alınacaksa gelendir: %s', (_ad, [d, m], gelen) => {
    expect(ozet(d, m).gelen).toEqual(gelen);
    const g = isimKur({ istasyonId: 7, uretimEmriId: 42, opNo: 10, isler: isler(m ?? []).isler, gelenler: [], gelecek: d!.bekleyen as never, sepet: { emirler: [], satirlar: [] }, gonderdiklerim: [], simdi: 0 });
    const cekilen = malzemeIsleri(g).filter((x) => x.eylem === 'cek').flatMap((x) => x.parcalar);
    expect(cekilen.length).toBe(gelen.satir - (d!.yolda?.length ?? 0));
  });
  it('aynı emrin iki adımı ayrıdır: bekleyen, yalnız kendi adımının alacağıdır', () => {
    const adim = (opNo: number, malzemeId: number) => ({ ...isler([onceki({ malzemeId, istasyonda: '0.000' })]).isler[0]!, opNo });
    const l = [adim(10, 8), adim(20, 6)], b = [bekleyen(8, '5.000'), bekleyen(6, '3.000')] as never;
    expect([10, 20, null].map((op) => cekilecekler(l, 42, op, b).map((x) => x.malzemeId))).toEqual([[8], [6], [8, 6]]);
  });
  it('elde ve eksik kalan işe göredir; hesaplanamayan girdi null kalır, girdisiz adım 0 girdidir', () => {
    expect((({ girdi: g, elde, eksik }) => [g, elde, eksik])(ozet({}, [girdi({ istasyonda: '12.000' })]))).toEqual([1, 12, 18]);
    expect((({ girdi: g, elde, eksik }) => [g, elde, eksik])(ozet({}, [girdi({ birAdet: '0' })]))).toEqual([1, null, null]);
    expect((({ girdi: g, elde, eksik }) => [g, elde, eksik])(ozet({}, []))).toEqual([0, null, null]);
  });
  it('aynı istasyondaki iki adımda girdi, elde ve istek yalnız ekrandaki adımındır', () => {
    const istek = { id: 5, no: 'MI-5', durum: 'acik', yoldaTeslim: null };
    const adim = (opNo: number, calisiyor: boolean, g: object) => ({ uretimEmriId: 42, emirNo: 'UE-ORN-42', opNo, adimAd: 'x', calisiyor, siradaki: calisiyor, kalanAdet: 30, malzemeler: [g] });
    const c = { isler: [adim(10, true, girdi()), adim(20, false, girdi({ malzemeId: 8, istasyonda: '0.000', istek }))] } as unknown as IsMalzemeleriCevabi;
    const d = { istasyon: { id: 7, kod: 'IST-7', ad: 'x' }, gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } as unknown as IstasyonSepetleriCevabi;
    const oku = (opNo: number | null) => { const o = isinMalzemeOzeti(c, d, 7, 42, opNo, null); return [o.girdi, o.elde, o.eksik, o.bekleyen]; };
    expect([oku(10), oku(20), oku(null)]).toEqual([[1, 30, 0, null], [1, 0, 30, 'istendi'], [2, 30, 0, 'istendi']]);
  });
  // 5340: işin bu istasyonda iki adımı varsa OP10'un parçası OP20'nin girdisidir, teslim edeceği parça değildir.
  it('aynı istasyonda iki adım: teslim edilecek parça yalnız ekrandaki adımın; önceki adımdan gelen hangi adımdan geldiğini söyler', () => {
    const d = { istasyon: { id: 7, kod: 'IST-7', ad: 'x' }, gelen: { bekleyen: [], yolda: [] }, edilen: [], cikan: [
      satir({ miktar: '4.000', uretenOpNo: 10, sonraki: null, sonrakiYok: 'ayni-istasyon', sonrakiAdim: { opNo: 20, ad: 'x' } }),
      satir({ miktar: '3.000', uretenOpNo: 20 }), satir({ miktar: '2.000', sonraki: null, sonrakiYok: 'son-adim' }),
    ] } as unknown as IstasyonSepetleriCevabi;
    const oku = (opNo: number | null) => { const o = isinMalzemeOzeti(isler([girdi()]), d, 7, 42, opNo, 'ORN-PRC'); return [o.hazir.adet, o.burada.adet, o.elden]; };
    // Üreteni bilinmeyen satır her adımda sayılır: üretilen parça "yok" diye yazılmaz.
    expect([oku(10), oku(20), oku(30), oku(null)]).toEqual([[2, 4, null], [5, 0, 10], [2, 0, null], [5, 4, null]]);
  });
  it('istenmemiş eksik varken "istendi" denmez; hepsi istenmişse istendi, hepsi yoldaysa yolda', () => {
    const eksik = girdi({ istasyonda: '0.000' }), istek = { id: 5, no: 'MI-5', durum: 'acik', yoldaTeslim: null };
    expect(ozet({}, [eksik]).bekleyen).toBeNull();
    expect(ozet({}, [{ ...eksik, istek }, { ...eksik, malzemeId: 6 }]).bekleyen).toBeNull();
    expect(ozet({}, [{ ...eksik, istek }]).bekleyen).toBe('istendi');
    expect(ozet({}, [{ ...eksik, yolda: '30.000' }]).bekleyen).toBe('yolda');
  });
});
