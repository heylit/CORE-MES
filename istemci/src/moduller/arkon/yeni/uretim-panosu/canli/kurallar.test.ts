import { describe, expect, it } from 'vitest';
import type { PanoMakineDurumu, SahaBolumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesiseGore } from '../kurallar.ts';
import { AN, ornekCevap } from '../ornek.ts';
import { calisanMetni, eslesir, grubu, GRUPLAR, HAL_SIMGESI, kisaAn, kisiKutulari, kisiYeri, kutucuklar, oran, type CanliCevap } from './kurallar.ts';

// 5338: Üretim > Canlı'nın kuralları. Veri uydurmadır (ornek.ts); saat cevabın saatidir.
const simdi = Date.parse(AN);
const HALLER = Object.keys(HAL_SIMGESI) as PanoMakineDurumu[];
type Durum = NonNullable<UretimPanosuCevabi['makine']>['durumlar'][number];
type SahaMakinesi = SahaBolumu['makineler'][number];
type Kisi = SahaBolumu['kisiler'][number];
const kur = ({ durum = {}, saha = {}, kisiler }: { durum?: Record<number, Partial<Durum>>; saha?: Record<number, Partial<SahaMakinesi>>; kisiler?: Partial<Kisi>[] } = {}): CanliCevap => {
  const c = ornekCevap() as CanliCevap;
  c.makine!.durumlar = c.makine!.durumlar.map((d) => ({ ...d, ...durum[d.makineId] }));
  c.saha.makineler = c.saha.makineler.map((m) => ({ ...m, ...saha[m.makineId] }));
  if (kisiler !== undefined) c.saha.kisiler = kisiler.map((k, i) => ({ id: i + 1, ad: `ORN Kişi ${String(i + 1)}`, gorev: null, hal: 'iste', isler: [], yerler: [], ...k }));
  return c;
};
const kutu = (c: CanliCevap, kod: string) => kutucuklar(c, simdi).find((k) => k.kod === kod)!;

describe('makine kartı', () => {
  it('her hâl tek gruptadır; beş sayının toplamı kart sayısıdır, tesis seçiliyken de', () => {
    for (const h of HALLER) for (const u of [true, false]) expect(GRUPLAR.filter((g) => g === grubu(h, u)), h).toHaveLength(1);
    for (const h of HALLER) {
      const c = kur({ durum: { 1: { durum: h } } });
      for (const x of [c, tesiseGore(c, (kod) => kod === 'ORN-S1') as CanliCevap, tesiseGore(c, (kod) => kod === 'ORN-S3') as CanliCevap]) {
        const l = kutucuklar(x, simdi);
        expect(l).toHaveLength(x.makineler.length + x.istasyonlar.length);
        expect(GRUPLAR.reduce((t, g) => t + l.filter((k) => k.grup === g).length, 0)).toBe(l.length);
      }
    }
  });
  it('makinesi belli olmayan işin istasyonu kart olmaz; makinesiz istasyon olur', () => {
    expect(kutucuklar(kur(), simdi).map((k) => [k.kod, k.hal, k.grup])).toEqual([['ORN-M1', 'calisiyor', 'dikkat'], ['ORN-M2', 'ariza', 'duran'], ['ORN-M3', 'is-yok', 'bosta'], ['ORN-S3', 'is-yok', 'bosta']]);
  });
  it('5344: makine başka işteyken hazırlığı durmuş iş sırada sayılır, başladıktan sonra duran sayılmaz', () => {
    const say = (hal: Partial<UretimPanosuCevabi['isler'][number]>) => {
      const c = kur();
      const m = kutucuklar(c, simdi).find((k) => k.siradaSayisi > 0)!;
      Object.assign(c.isler.find((i) => i.isEmriId === m.siradaki!.isEmriId)!, hal);
      return kutu(c, m.kod).siradaSayisi - m.siradaSayisi;
    };
    expect([say({ durum: 'durdu', hazirlikDurdu: true }), say({ durum: 'durdu' })]).toEqual([0, -1]);
  });
  it('uyarı: sayım yoksa o, yoksa plandan geri kalış; duran makinede geri kalış yazılmaz', () => {
    expect([kutu(kur(), 'ORN-M1').uyari, kutu(kur(), 'ORN-M1').sure]).toEqual(['Plandan 5 geride', null]);
    const k = kutu(kur({ saha: { 1: { sayimsizBeri: '2026-12-21T04:20:00.000Z' } } }), 'ORN-M1');
    expect([k.uyari, k.sure, k.grup]).toEqual(['Sayım yok', '2 sa', 'dikkat']);
    const d = kutu(kur({ durum: { 1: { durum: 'durdu', beri: '2026-12-21T06:30:00.000Z' } } }), 'ORN-M1');
    expect([d.uyari, d.sure, d.grup]).toEqual([null, '30 dk', 'duran']);
  });
  it('planına yetişmiş ya da öndeki makine geride sayılmaz', () => {
    for (const planaGore of [0, 3]) {
      const c = kur();
      c.hedef!.kaynaklar = c.hedef!.kaynaklar.map((k) => (k.tur === 'makine' && k.id === 1 ? { ...k, planaGore } : k));
      expect([kutu(c, 'ORN-M1').uyari, kutu(c, 'ORN-M1').grup], String(planaGore)).toEqual([null, 'suren']);
    }
  });
  it('kişinin girdiği mola ve duraklatma nedeni özeldir; plansız neden ve takvimdeki duruşun adı yazılır', () => {
    const takvim = { baslangic: '2026-12-21T06:30:00.000Z', bitis: '2026-12-21T08:00:00.000Z', baslik: 'ORN Bakım günü' };
    const ortuk = (d: Partial<Durum>) => { const k = kutu(kur({ durum: { 1: d } }), 'ORN-M1'); return [k.neden, k.ortukNeden]; };
    expect(ortuk({ durum: 'planli-durus', neden: 'ORN Çay' })).toEqual(['ORN Çay', null]);
    expect(ortuk({ durum: 'durakli', neden: 'ORN Çay' })).toEqual(['ORN Çay', null]);
    expect(ortuk({ durum: 'planli-durus', neden: 'ORN Bakım günü', planliDurus: takvim })).toEqual(['ORN Bakım günü', 'ORN Bakım günü']);
    // Takvimdeki duruş daha başlamadıysa neden kişinindir.
    expect(ortuk({ durum: 'planli-durus', neden: 'ORN Çay', planliDurus: { ...takvim, baslangic: '2026-12-21T07:30:00.000Z' } })).toEqual(['ORN Çay', null]);
    expect(ortuk({ durum: 'durdu', neden: 'ORN Takım' })).toEqual(['ORN Takım', 'ORN Takım']);
  });
  it('tezgâh sinyali yalnız duran makinede uyarıdır', () => {
    const sinyal = (d: Durum['durum']) => kutu(kur({ durum: { 1: { durum: d } }, saha: { 1: { tezgahCalisiyor: true } } }), 'ORN-M1').tezgahSuruyor;
    expect(HALLER.filter(sinyal).sort()).toEqual(['ariza', 'bakim', 'durakli', 'durdu', 'planli-durus']);
  });
  it('çalışanın yazısı boş kalmaz, uydurulmaz', () => {
    const yazi = (calisanHali: SahaMakinesi['calisanHali'], ...adlar: string[]) => calisanMetni({ calisanHali, calisanlar: adlar.map((ad, id) => ({ id, ad })) });
    expect([yazi('belli', 'A', 'B'), yazi('belirsiz', 'A', 'B'), yazi('yok'), yazi('bilinmiyor'), yazi(null)]).toEqual(['A, B', 'A, B (hangi makinede belli değil)', 'Çalışan kişi yok', 'Kişi bilinmiyor', null]);
  });
});

describe('kişi kartı', () => {
  const is = (isEmriId: number, makineId: number | null, suruyor = true, istasyonId = 1) => ({ isEmriId, makineId, istasyonId, suruyor });
  const kart = (c: CanliCevap) => kisiKutulari(c, kutucuklar(c, simdi));
  it('bant işinin hâlidir: makine duruyorsa plansız nedeni, planlı duruşta ve duraklatmada nedensiz', () => {
    const bant = (d: Partial<Durum>) => { const [k] = kart(kur({ durum: { 1: d }, kisiler: [{ isler: [is(11, 1)] }] })); return [k!.grup, k!.band, k!.bandNotu]; };
    expect(bant({})).toEqual(['suren', 'Çalışıyor', null]);
    expect(bant({ durum: 'durdu', neden: 'ORN Takım' })).toEqual(['duran', 'Makinesi duruyor', 'ORN Takım']);
    expect(bant({ durum: 'ariza', neden: 'ORN Mil' })).toEqual(['duran', 'Makinesi duruyor', 'Arıza']);
    expect(bant({ durum: 'durakli', neden: 'ORN Çay' })).toEqual(['duran', 'İşi duraklı', null]);
    expect(bant({ durum: 'planli-durus', neden: 'ORN Çay' })).toEqual(['planli', 'Planlı duruş', null]);
  });
  it('iki işi olanda çalışan iş öndedir; makinesi bilinmeyen iş makineye bağlanmaz', () => {
    const c = kur({ durum: { 2: { durum: 'durdu', isEmriId: 13 } }, kisiler: [{ isler: [is(13, 2, false), is(11, 1)] }, { isler: [is(13, null, false)] }] });
    const [a, b] = kart(c);
    expect(a!.isler.map((x) => [x.is.isEmriId, x.kutu?.kod])).toEqual([[11, 'ORN-M1'], [13, 'ORN-M2']]);
    expect([a!.band, kisiYeri(a!)]).toEqual(['Çalışıyor', 'ORN-M1, ORN-M2']);
    expect([b!.isler[0]!.kutu, b!.band, kisiYeri(b!)]).toEqual([null, 'İşi duruyor', 'ORN-S1']);
  });
  it('sıra: işi olan, açık işi olmayan, sonra ötekiler; işsiz kişi suçlanmaz', () => {
    const c = kur({ kisiler: [{ hal: 'bugun-yok' }, { hal: 'vardiya-yok' }, { hal: 'baska-merkez' }, { hal: 'bilinmiyor' }, { hal: 'acik-is-yok' }, { isler: [is(11, 1)] }] });
    expect(kart(c).map((k) => k.band)).toEqual(['Çalışıyor', 'Açık işi yok', 'Bilinmiyor', 'Başka iş merkezinde', 'Vardiyası yazılmamış', 'Bugün yok']);
  });
  it('tesis seçilince işi başka tesiste olan kişi boşta sayılmaz', () => {
    const c = kur({ kisiler: [{ isler: [is(11, 1)], yerler: ['ORN-M3'] }] });
    const t = tesiseGore(c, (kod) => kod === 'ORN-S2') as CanliCevap;
    expect(kart(t).map((k) => [k.band, k.isler.length])).toEqual([['Başka iş merkezinde', 0]]);
  });
});

describe('yazılar', () => {
  it('yüzde aşağı yuvarlanır: bitmeyen iş %100 yazmaz; fazlası %100\'de kalır', () => {
    const y = (biten: number, adet: number) => oran({ ...ornekCevap().isler[0]!, biten, adet });
    expect([y(199, 200), y(200, 200), y(210, 200), y(0, 0)]).toEqual([99, 100, 100, 0]);
  });
  it('saat bugünse yalın, dünse "dün", değilse günüyle', () => {
    expect([kisaAn('2026-12-21T05:00:00.000Z', simdi), kisaAn('2026-12-20T20:40:00.000Z', simdi)]).toEqual(['08:00', 'dün 23:40']);
    expect(kisaAn('2026-12-24T14:00:00.000Z', simdi)).toMatch(/^24\.12 17:00$/);
  });
  it('arama Türkçe büyük harfle de bulur', () => {
    expect([eslesir('IŞIK', 'Işık Parça'), eslesir('istanbul', 'İSTANBUL'), eslesir('ISIL', 'isil'), eslesir(' ', null), eslesir('x', null)]).toEqual([true, true, false, true, false]);
  });
});
