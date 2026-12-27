import { describe, expect, it } from 'vitest';
import type { AdimMatrisiCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hazirlikSayisi } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import {
  baslamayaHazirMi, gunGruplari, hazirlikIsleri, isleriSuz, kartBasabilirMi, kartMetni, konuMetni, kutudaMi, makineAdlari, malzemeKarti, onceMetni, tedarikMetni, yapilacak, yerMetni,
  type HazirlikIsi, type IsYetkisi,
} from './is-hazirligi-gorunumu.ts';

type Emir = AdimMatrisiCevabi['emirler'][number];
type Adim = Emir['adimlar'][number];
type Haller = Partial<Record<HazirlikMaddesi, Adim['maddeler'][number]['hal']>>;
const SIMDI = Date.parse('2026-12-22T09:00:00Z');
const adim = (isEmriId: number, opNo: number, haller: Haller = {}, ek: Partial<Adim> = {}): Adim => ({
  isEmriId, opNo, ad: 'CNC torna', durum: 'bekliyor', hedef: 36, yapilan: 0, yuzde: 0, sistemStatusu: 'diger', elle: null, sablondanFark: 0,
  istasyon: 'ORN Torna', makine: 'ORN-TRN-01', fason: false, planBaslangic: null, beklenen: [], tedarik: [],
  maddeler: Object.entries(haller).map(([madde, hal]) => ({ madde: madde as HazirlikMaddesi, hal, ham: hal, elle: null })), ...ek,
});
const emir = (emirId: number, adimlar: Adim[], ek: Partial<Emir> = {}): Emir =>
  ({ emirId, emirNo: `ORN-UE-${String(emirId)}`, urun: { kod: `ORN-P-${String(emirId)}`, ad: 'ORN Mil' }, durum: 'planli', teslim: null, adimlar, ...ek });
const tek = (haller: Haller, ek: Partial<Adim> = {}): HazirlikIsi => hazirlikIsleri([emir(1, [adim(11, 10, haller, ek)])], SIMDI)[0]!;
const yetki = (yazabilir: boolean, ...islemler: string[]): IsYetkisi => ({ yazabilir, var: (i) => islemler.includes(i) });
const HERSEY = yetki(true, 'sayfa.stok', 'stok.transfer', 'stok.istek', 'sayfa.cnc-kurulum', 'sayfa.kalibrasyon', 'arkon.hazirlik');

describe('4711 hazırlık listesinin satırları', () => {
  it('emir başına tek satır, başlangıca sonra teslime göre; bitmiş işi kalan emir satır açmaz', () => {
    const isler = hazirlikIsleri([
      emir(1, [adim(11, 10), adim(12, 20)]),
      emir(2, [adim(21, 10, {}, { planBaslangic: '2026-12-24T06:00:00Z' })]),
      emir(3, [adim(31, 10, {}, { durum: 'tamam' })]),
      emir(4, [adim(41, 10)], { teslim: '2026-12-30' }),
      emir(5, [adim(51, 10, {}, { planBaslangic: '2026-12-21T06:00:00Z' })]),
    ], SIMDI);
    expect(isler.map((i) => [i.emir.emirId, i.adim.isEmriId, i.grup, i.gecikti])).toEqual([[5, 51, 'bugun', true], [2, 21, 'bu-hafta', false], [4, 41, 'planlanmamis', false], [1, 11, 'planlanmamis', false]]);
    expect(gunGruplari(isler).map((g) => [g.grup, g.isler.length])).toEqual([['bugun', 1], ['bu-hafta', 1], ['planlanmamis', 2]]);
  });

  it('arama emir, parça ve OP üzerinde; makine süzgeci; makine adları bir kez', () => {
    const isler = hazirlikIsleri([emir(1, [adim(11, 10)]), emir(2, [adim(21, 20, {}, { makine: 'ORN-CNC-02' })]), emir(3, [adim(31, 30, {}, { makine: null })])], SIMDI);
    const no = (ara: string, makine = '') => isleriSuz(isler, { ara, makine }).map((i) => i.emir.emirId);
    expect(no(' orn-p-2 ')).toEqual([2]);
    expect(no('op 30')).toEqual([3]);
    expect(no('', 'ORN-TRN-01')).toEqual([1]);
    expect(makineAdlari(isler)).toEqual(['ORN-CNC-02', 'ORN-TRN-01']);
  });

  it('yer: makine, yoksa istasyon, yoksa söylenir; fason adım fason yazar', () => {
    expect(yerMetni(adim(1, 10))).toBe('ORN-TRN-01');
    expect(yerMetni(adim(1, 10, {}, { makine: null }))).toBe('ORN Torna');
    expect(yerMetni(adim(1, 10, {}, { makine: null, istasyon: null }))).toBe('Makine seçilmedi');
    expect(yerMetni(adim(1, 10, {}, { makine: null, istasyon: null, fason: true }))).toBe('Fason');
  });

  it('süren önceki adım sayısıyla yazılır; beklenen yoksa yazılmaz', () => {
    const [i] = hazirlikIsleri([emir(1, [adim(11, 10, {}, { durum: 'calisiyor', yapilan: 18 }), adim(12, 20, {}, { beklenen: [11] })])], SIMDI);
    expect(onceMetni(i!)).toBe('OP 10 bitince (18/36)');
    const [iki] = hazirlikIsleri([emir(1, [
      adim(11, 10, {}, { durum: 'calisiyor', yapilan: 18 }), adim(12, 20, {}, { durum: 'calisiyor', yapilan: 4 }), adim(13, 30, {}, { beklenen: [11, 12] }),
    ])], SIMDI);
    expect(onceMetni(iki!)).toBe('OP 20 bitince (4/36)');
    expect(onceMetni(tek({}))).toBeNull();
  });

  it('hücre sözü: tek eksik adıyla, çok eksik sayıyla; sipariş teslim günüyle, talep aşamasıyla', () => {
    expect(konuMetni(tek({ cnc: 'eksik' }), 'program')).toBe('NC yok');
    expect(konuMetni(tek({ cnc: 'eksik', cizim: 'eksik' }), 'program')).toBe('2 eksik');
    expect(konuMetni(tek({ malzeme: 'eksik' }), 'malzeme')).toBe('Eksik');
    expect(konuMetni(tek({ yayin: 'eksik' }), 'terminal')).toBe('Gönderilmedi');
    expect(konuMetni(tek({ yayin: 'eksik', cnc: 'eksik' }), 'terminal')).toBe('Sırada');
    const t = (asama: 'talep' | 'siparis', termin: string | null) => ({ asama, fason: false, talepNo: 'ORN-T1', siparisNo: asama === 'talep' ? null : 'ORN-S1', termin });
    expect(konuMetni(tek({ 'kontrol-plani': 'eksik' }), 'kalite')).toBe('Plan yok');
    expect(konuMetni(tek({ malzeme: 'eksik' }, { tedarik: [t('siparis', '2026-12-24')] }), 'malzeme')).toBe('Siparişte, 24.12');
    expect(tedarikMetni(adim(1, 10, {}, { tedarik: [t('siparis', null)] }))).toBe('Siparişte');
    expect(tedarikMetni(adim(1, 10, {}, { tedarik: [t('siparis', '2026-12-24'), t('talep', null)] }))).toBe('Talep açık');
    expect(tedarikMetni(adim(1, 10, {}, { tedarik: [{ ...t('talep', null), fason: true }] }))).toBeNull();
  });
});

describe('4711 malzeme kartı', () => {
  type Kart = NonNullable<Emir['malzemeKartlari']>[number];
  const kart = (no: number, tur: 'malzeme-karti' | 'teslim' | null): Kart => ({ lotNo: `ORN-UL-${String(no)}`, basilacak: tur === null ? null : { tur, id: no } });
  const is = (malzemeKartlari: Kart[] | undefined, haller: Haller = { malzeme: 'tamam' }) => hazirlikIsleri([emir(1, [adim(11, 10, haller)], { malzemeKartlari })], SIMDI)[0]!;

  it('hepsi basılıysa basıldı; biri bile bekliyorsa basılmadı ve yalnız bekleyenler o kartlarla açılır; iki tür birlikteyse liste açılır', () => {
    expect(malzemeKarti(is([kart(1, null), kart(2, null)]))).toEqual({ basildi: true, lotlar: ['ORN-UL-1', 'ORN-UL-2'], yol: '/etiket-merkezi' });
    const k = malzemeKarti(is([kart(1, null), kart(2, 'malzeme-karti'), kart(3, 'malzeme-karti')]))!;
    expect(k).toEqual({ basildi: false, lotlar: ['ORN-UL-2', 'ORN-UL-3'], yol: '/etiket-merkezi?tur=malzeme-karti&id=2,3' });
    expect([kartMetni(k), kartMetni({ ...k, basildi: true })]).toEqual(['Kart basılmadı', 'Kart basıldı']);
    expect(malzemeKarti(is([kart(4, 'teslim')]))?.yol).toBe('/etiket-merkezi?tur=teslim&id=4');
    expect(malzemeKarti(is([kart(2, 'malzeme-karti'), kart(4, 'teslim')]))?.yol).toBe('/etiket-merkezi');
  });

  it('lotu olmayan emirde ya da malzemesi hazır olmayan işte kart sözü yoktur; basılmamış kart işi durdurmaz', () => {
    expect(malzemeKarti(is(undefined))).toBeNull();
    expect(malzemeKarti(is([]))).toBeNull();
    expect(malzemeKarti(is([kart(2, 'malzeme-karti')], { malzeme: 'eksik' }))).toBeNull();
    const i = is([kart(2, 'malzeme-karti')], { malzeme: 'tamam', yayin: 'tamam' });
    expect([i.konular.malzeme.hal, baslamayaHazirMi(i), yapilacak(i, HERSEY)]).toEqual(['hazir', true, yapilacak(is([], { malzeme: 'tamam', yayin: 'tamam' }), HERSEY)]);
  });

  it('basmak Etiket Merkezi sayfası ve basma yetkisi ister', () => {
    expect(kartBasabilirMi(yetki(false, 'sayfa.etiket-merkezi', 'etiket-merkezi.bas'))).toBe(true);
    expect(kartBasabilirMi(yetki(true, 'etiket-merkezi.bas'))).toBe(false);
    expect(kartBasabilirMi(yetki(true, 'sayfa.etiket-merkezi'))).toBe(false);
  });
});

describe('4711 satırın yapılacağı (konu x yetki)', () => {
  const ne = (haller: Haller, izin: IsYetkisi, ek: Partial<Adim> = {}) => { const y = yapilacak(tek(haller, ek), izin); return y.tur === 'git' ? [y.tur, y.ad, y.yol] : [y.tur, y.ad]; };

  it('malzeme: depocu hazırlar, isteyebilen ister, ikisi de o emirle açılır; olmayana kimin yapacağı yazar; siparişteki malzemede yapılacak yoktur', () => {
    const yol = '/stok/uretim-emri-isleri?emir=1';
    expect(ne({ malzeme: 'eksik', yayin: 'eksik' }, HERSEY)).toEqual(['git', 'Malzeme hazırla', yol]);
    expect(ne({ malzeme: 'eksik' }, yetki(true, 'sayfa.stok', 'stok.istek'))).toEqual(['git', 'Depodan iste', yol]);
    expect(ne({ malzeme: 'eksik' }, yetki(true, 'sayfa.stok'))).toEqual(['bekle', 'Depo hazırlar']);
    expect(ne({ malzeme: 'eksik' }, yetki(true, 'stok.istek'))).toEqual(['bekle', 'Depo hazırlar']);
    expect(ne({ malzeme: 'eksik' }, yetki(true))).toEqual(['bekle', 'Depo hazırlar']);
    expect(ne({ malzeme: 'eksik' }, HERSEY, { tedarik: [{ asama: 'talep', fason: false, talepNo: 'ORN-T1', siparisNo: null, termin: null }] })).toEqual(['bekle', 'Talep açık']);
  });

  it('program: sahibi olan sayfa açılır; yetki yoksa sahibi yazar', () => {
    expect(ne({ cnc: 'eksik' }, HERSEY)).toEqual(['git', "CNC Kurulum'da aç", '/cnc-kurulum']);
    expect(ne({ cnc: 'eksik' }, yetki(true))).toEqual(['bekle', 'CNC Kurulum yapar']);
  });

  it('bağlama: elle onaylananlar tek düğmede; sahibi başka sayfa olan eksik önce kapanır; yazma yetkisi yoksa düğme yok', () => {
    const y = yapilacak(tek({ ayna: 'eksik', 'sifir-noktasi': 'eksik' }), HERSEY);
    expect(y).toEqual({ tur: 'onayla', ad: 'Bağlamayı onayla', maddeler: ['ayna', 'sifir-noktasi'] });
    expect(ne({ ayna: 'eksik', 'takim-omru': 'eksik' }, HERSEY)).toEqual(['git', "CNC Kurulum'da aç", '/cnc-kurulum']);
    expect(ne({ ayna: 'eksik' }, yetki(false))).toEqual(['bekle', 'Onay bekliyor']);
  });

  it('terminal en sonda ve o işin kimliğiyle açılır; yetkisizde kimin göndereceği yazar', () => {
    expect(ne({ malzeme: 'tamam', yayin: 'eksik' }, HERSEY)).toEqual(['git', 'Terminale gönder', '/arkon/hazirlik?gonder=11']);
    expect(ne({ yayin: 'eksik' }, yetki(true))).toEqual(['bekle', 'Hazırlık sorumlusu gönderir']);
    expect(ne({ 'kontrol-plani': 'eksik', yayin: 'eksik' }, HERSEY)).toEqual(['onayla', 'Kaliteyi onayla']);
  });

  it('5363: "terminale gönderildi" maddesi kapalıyken gönderilmemiş iş hazır denmez, sıradaki işi göndermektir; gönderilince hazırdır', () => {
    const kutular = (i: HazirlikIsi) => (['malzeme', 'program', 'terminal', 'hazir'] as const).filter((k) => kutudaMi(i, k));
    const gonder = ['git', 'Terminale gönder', '/arkon/hazirlik?gonder=11'];
    for (const h of [{ yayin: 'gerekmez' }, { malzeme: 'gerekmez', cnc: 'gerekmez', yayin: 'gerekmez' }, { malzeme: 'tamam', yayin: 'gerekmez' }] as Haller[]) {
      expect(ne(h, HERSEY, { terminal: 'gonderilmedi' })).toEqual(gonder);
      expect(ne(h, yetki(true), { terminal: 'gonderilmedi' })).toEqual(['bekle', 'Hazırlık sorumlusu gönderir']);
      const [bekleyen, giden] = [tek(h, { terminal: 'gonderilmedi' }), tek(h, { terminal: 'gonderildi' })];
      expect([baslamayaHazirMi(bekleyen), kutular(bekleyen), konuMetni(bekleyen, 'terminal')]).toEqual([false, ['terminal'], 'Gönderilmedi']);
      expect([baslamayaHazirMi(giden), kutular(giden), ne(h, HERSEY, { terminal: 'gonderildi' })]).toEqual([true, ['hazir'], ['hazir', 'Başlamaya hazır']]);
      // Madde denetlenmez: halkadaki sayı gönderimle değişmez.
      expect(hazirlikSayisi(bekleyen.konular)).toEqual(hazirlikSayisi(giden.konular));
    }
    expect(ne({ malzeme: 'eksik', yayin: 'gerekmez' }, HERSEY, { terminal: 'gonderilmedi' })).toEqual(['git', 'Malzeme hazırla', '/stok/uretim-emri-isleri?emir=1']);
    expect(konuMetni(tek({ malzeme: 'eksik', yayin: 'gerekmez' }, { terminal: 'gonderilmedi' }), 'terminal')).toBe('Sırada');
    expect(ne({ yayin: 'gerekmez' }, HERSEY, { terminal: 'gonderildi', beklenen: [9] })).toEqual(['hazir', 'Hazırlığı tamam']);
  });

  it('5363: Üretim tablosundan gönderebilen herkes listeden de gönderir; müdür ve kalite gönderemez', () => {
    const kim = (islem: string) => ne({ yayin: 'gerekmez' }, yetki(true, islem), { terminal: 'gonderilmedi' })[1];
    for (const islem of ['arkon.hazirlik', 'arkon.planlama', 'arkon.yonetici']) expect(kim(islem), islem).toBe('Terminale gönder');
    for (const islem of ['arkon.amir', 'arkon.kalite', 'arkon.operator']) expect(kim(islem), islem).toBe('Hazırlık sorumlusu gönderir');
  });

  it('5363: terminale gitmeyen adımda madde açık olsa da gönderme çıkmaz; istasyonu ve makinesi olmayan iş kaynak bekler, makinesi olan gider', () => {
    expect(ne({ yayin: 'eksik' }, HERSEY, { terminal: null })).toEqual(['hazir', 'Başlamaya hazır']);
    for (const yayin of ['eksik', 'gerekmez'] as const) {
      expect(ne({ yayin }, HERSEY, { terminal: 'gonderilmedi', istasyon: null, makine: null })).toEqual(['bekle', 'Planlamada kaynak bekliyor']);
      expect(ne({ yayin }, HERSEY, { terminal: 'gonderilmedi', istasyon: null })[1]).toBe('Terminale gönder');
    }
  });

  it('eksiği kalmayan iş başlamaya hazırdır; önceki adımı süren ya da fason iş değildir', () => {
    expect(ne({ malzeme: 'tamam', yayin: 'tamam' }, HERSEY)).toEqual(['hazir', 'Başlamaya hazır']);
    expect(ne({ yayin: 'tamam' }, HERSEY, { beklenen: [9] })).toEqual(['hazir', 'Hazırlığı tamam']);
    expect(baslamayaHazirMi(tek({ yayin: 'tamam' }, { beklenen: [9] }))).toBe(false);
    expect(ne({}, HERSEY, { fason: true })).toEqual(['bekle', 'Fasona gidecek']);
    expect(baslamayaHazirMi(tek({}, { fason: true }))).toBe(false);
  });

  it('kutular: konu kutusu açık konuyu, terminal kutusu yalnız gönderilmesi kalanı, son kutu hazır işi sayar', () => {
    const kutular = (h: Haller) => (['malzeme', 'program', 'terminal', 'hazir'] as const).filter((k) => kutudaMi(tek(h), k));
    expect(kutular({ malzeme: 'eksik', cnc: 'eksik', yayin: 'eksik' })).toEqual(['malzeme', 'program']);
    expect(kutular({ malzeme: 'tamam', yayin: 'eksik' })).toEqual(['terminal']);
    expect(kutular({ malzeme: 'tamam', yayin: 'tamam' })).toEqual(['hazir']);
    expect(kutular({ cnc: 'eksik', yayin: 'tamam' })).toEqual(['program']);
  });
});
