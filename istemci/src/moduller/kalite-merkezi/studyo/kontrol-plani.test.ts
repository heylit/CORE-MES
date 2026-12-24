import { describe, expect, it } from 'vitest';
import { OLCU_TURU_ADI } from '../../../ortak/cizim/okuma.ts';
import type { KmNumunePlani, KmPfmeaKaynagi, KmPfmeaZinciri, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import {
  balonGirdileri, balonHatalari, balonlarDegisti, balonTaslagiKur, hataOzeti, kontrolTaslagiHatali, prosesHatalari,
  kontrolGovdesi, kontrolPlaniKur, kontrolTaslagiDegisti, kontrolTaslagiKur, pfmeaPlaniKur, pfmeaSirasi, planOpNo, prosesGovdesi, prosesTaslagi, prosesZincirleri, siklikOnerileri, tepkiSirasi, balonSiddetleri, siddetUyarisi, yapistirilanBalon, yapistirmaHatalari, yapistirmayiUygula, aralikSec, topluYaz, KARAKTERISTIK_TIPLERI, type PlanSatiri,
} from './kontrol-plani.ts';

// Uydurma deneme verisi: üç balon; grup A (1, 3) Op 10'a bağlı; Op 10 numune planı ilk parça kalite (hepsi) ve her 50 operatör (kritik).
const balon = (no: number, o: Partial<KmResim['balonlar'][number]> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, surum: 1, ...o,
});
const resim = (o: Partial<KmResim> = {}): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'Deneme resim', revizyon: 'B', aktif: true, surum: 4,
  eklendi: '2026-10-20T08:00:00.000Z', kontrolTablosuSurum: 2, kontrolAsamasi: 'on_seri',
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- kumpas', yontem: 'elle', olusturanOperasyonId: 101, tepkiPlani: 'ORN- durdur' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null }),
    balon(3, { siklik: 'Her 10', alt: null, ust: '5' }),
  ],
  gruplar: [{ id: 5, ad: 'A', balonlar: [1, 3], operasyonlar: [{ operasyonId: 101, opNo: 10 }] }], ...o,
});
const rota = [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }, { operasyonId: 102, opNo: 20, ad: 'Delme' }];
const planlar: KmNumunePlani[] = [{
  opNo: 10, surum: 1, kurallar: [
    { kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true },
    { kimlik: 'b', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' },
  ],
}];

describe('Kontrol planı satırları (3848-3)', () => {
  it('ölçü, sınıf, tolerans, operasyonlar, ölçüm, numune ve tepki var olan veriden kurulur; boş alan uydurulmaz', () => {
    const [s1, s2, s3] = kontrolPlaniKur(resim(), rota, planlar);
    expect(s1).toEqual({
      no: 1, olcu: 'Ø10', tur: null, sinif: 'CC', tolerans: '9.9 – 10.1', olusturan: 'Op 10 · Tornalama', kontrolEden: ['Op 10 · Tornalama'],
      olcum: 'ORN- kumpas · Elle', numune: ['Op 10: İlk parça · Kalite', 'Op 10: Her 50 parça · Operatör'], tepki: 'ORN- durdur',
    });
    expect([s2?.tolerans, s2?.kontrolEden, s2?.olcum, s2?.numune, s2?.sinif, s2?.tepki]).toEqual(['±0,05', [], null, [], null, null]);
    expect([s3?.tolerans, s3?.numune]).toEqual(['≤ 5', ['Her 10', 'Op 10: İlk parça · Kalite']]);
  });

  it('oluşturan op rotada yoksa açıkça yazılır; kritik ama sınıfsız balon Kritik görünür', () => {
    const r = resim({ balonlar: [balon(1, { kritik: true, olusturanOperasyonId: 999 })], gruplar: [] });
    expect(kontrolPlaniKur(r, rota, [])[0]).toMatchObject({ sinif: 'Kritik', olusturan: 'Rotada yok', kontrolEden: [] });
  });

  it('gövde aşama ve yalnız dolu tepkileri taşır; metin kırpılır; değişmeyen taslak kaydettirmez', () => {
    const r = resim();
    const t = kontrolTaslagiKur(r);
    expect(t).toMatchObject({ asama: 'on_seri', tepkiler: { 1: 'ORN- durdur', 2: '', 3: '' }, proses: [] });
    expect(Object.keys(t.balonlar)).toEqual(['1', '2', '3']);
    expect(kontrolTaslagiDegisti(r, t)).toBe(false);
    const yeni = { ...t, asama: 'seri' as const, tepkiler: { ...t.tepkiler, 1: '', 3: '  ORN- ayır  ' } };
    expect(kontrolTaslagiDegisti(r, yeni)).toBe(true);
    expect(kontrolGovdesi(r, yeni)).toEqual({ surum: 2, planSurum: 4, asama: 'seri', tepkiler: [{ no: 3, tepki: 'ORN- ayır' }] });
  });
});

// 3970 a: uydurma PFMEA. Z1 balon 1 (orta, balonu CC), Z2 balon 3 (yüksek), Z3 balonu olmayan yüksek (proses satırı var), Z4 balonu
// olmayan yüksek (karşılıksız), Z5 balon 9 yüksek (resimde yok), Z6 düşük ve karşılıksız (eksik sayılmaz).
const zincir = (zincirNo: number, o: Partial<KmPfmeaZinciri> = {}): KmPfmeaZinciri => ({
  zincirNo, opNo: 10, balonNo: null, hataTuru: `ORN- hata ${String(zincirNo)}`, etki: null, siddet: null, neden: `ORN- neden ${String(zincirNo)}`,
  onleme: null, tespit: null, oncelik: 'yuksek', ...o,
});
const pfmea: KmPfmeaKaynagi = {
  surum: 3, yayinliRevizyon: 2,
  zincirler: [
    zincir(1, { balonNo: 1, oncelik: 'orta', onleme: 'ORN- takım ömrü sayacı', tespit: 'ORN- ilk parça' }),
    zincir(2, { balonNo: 3, tespit: 'ORN- %100 mastar' }),
    zincir(3, { onleme: 'ORN- fırın kaydı' }), zincir(4), zincir(5, { balonNo: 9 }), zincir(6, { oncelik: 'dusuk' }),
  ],
};
const proses = [
  { operasyonId: 101, kayitliOpNo: 10, opNo: 10, karakteristik: 'ORN- fırın sıcaklığı', spesifikasyon: null, olcum: null, numune: '1', siklik: null, tepki: null, zincirNo: 3 },
  { operasyonId: 102, kayitliOpNo: 20, opNo: 20, karakteristik: 'ORN- basınç', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: 77 },
];

describe('Kontrol planı PFMEA bağı (3970 a)', () => {
  it('PFMEA yoksa satırlar bugünkü gibidir; bağ ve eksik yoktur', () => {
    const satirlar = kontrolPlaniKur(resim(), rota, planlar);
    const plan = pfmeaPlaniKur(satirlar, [], null);
    expect(plan.map((s) => [s.cesit, s.urun?.no, s.pfmeaYontemi, s.eksik])).toEqual([['urun', 1, null, null], ['urun', 2, null, null], ['urun', 3, null, null]]);
  });

  it('ürün satırı balon numarasıyla zincire bağlanır; yöntem önleme ve tespitten; riskli ve tepkisiz satır eksik', () => {
    const plan = pfmeaPlaniKur(kontrolPlaniKur(resim(), rota, planlar), [], pfmea);
    const [b1, b2, b3] = plan;
    expect([b1?.zincirler, b1?.oncelik, b1?.pfmeaYontemi, b1?.eksik]).toEqual([[1], 'orta', 'Önleme: ORN- takım ömrü sayacı · Tespit: ORN- ilk parça', null]);
    expect([b2?.zincirler, b2?.pfmeaYontemi, b2?.eksik]).toEqual([[], null, null]);
    expect([b3?.zincirler, b3?.oncelik, b3?.pfmeaYontemi, b3?.eksik]).toEqual([[2], 'yuksek', 'Tespit: ORN- %100 mastar', 'Tepki planı yok']);
    // Balon 1 CC ve tepkisi var: eksik değil. Tepkisi kalkınca orta AP'li olsa da CC olduğu için eksik olur.
    const tepkisiz = resim({ balonlar: resim().balonlar.map((b) => ({ ...b, tepkiPlani: null })) });
    expect(pfmeaPlaniKur(kontrolPlaniKur(tepkisiz, rota, planlar), [], pfmea)[0]?.eksik).toBe('Tepki planı yok');
    // 4207 madde 2: KK ve IC de özel sınıftır; sınıfsız kritik balonun "Kritik" yazısı özel sınıf sayılmaz.
    const sinifli = (sinif: string | null, kritik = false) => resim({ balonlar: resim().balonlar.map((b) => (b.no === 1 ? { ...b, sinif: sinif as 'CC' | null, kritik, tepkiPlani: null } : b)) });
    for (const sinif of ['KK', 'IC']) expect(pfmeaPlaniKur(kontrolPlaniKur(sinifli(sinif), rota, planlar), [], pfmea)[0]?.eksik, sinif).toBe('Tepki planı yok');
    expect(pfmeaPlaniKur(kontrolPlaniKur(sinifli(null, true), rota, planlar), [], pfmea)[0]?.eksik).toBeNull();
  });

  it('proses satırı zincir numarasıyla bağlanır; riskli zincirde numune ve tepki istenir; PFMEA\'da olmayan zincir işaretlenir', () => {
    const plan = pfmeaPlaniKur(kontrolPlaniKur(resim(), rota, planlar), proses, pfmea);
    const pr = plan.filter((s) => s.cesit === 'proses');
    expect(pr.map((s) => [s.proses?.karakteristik, s.zincirler, s.pfmeaYontemi, s.pfmeadaYok, s.eksik])).toEqual([
      ['ORN- fırın sıcaklığı', [3], 'Önleme: ORN- fırın kaydı', false, 'Tepki planı yok'],
      ['ORN- basınç', [77], null, true, null],
    ]);
    const tam = pfmeaPlaniKur([], [{ ...proses[0]!, numune: null }], pfmea).find((s) => s.cesit === 'proses');
    expect(tam?.eksik).toBe('Numune ve tepki yazılmadı');
    expect(pfmeaPlaniKur([], [{ ...proses[0]!, tepki: 'ORN- durdur' }], pfmea).find((s) => s.cesit === 'proses')?.eksik).toBeNull();
    // PFMEA okunmadıysa (bağ yok) zincir "yok" sayılmaz.
    expect(pfmeaPlaniKur([], proses, null).map((s) => s.pfmeadaYok)).toEqual([false, false]);
  });

  it('karşılıksız yüksek AP zinciri eksik satırı olur; düşük AP olmaz; proses satırına yalnız balonsuz zincir bağlanır', () => {
    const plan = pfmeaPlaniKur(kontrolPlaniKur(resim(), rota, planlar), proses, pfmea);
    expect(plan.filter((s) => s.cesit === 'eksik').map((s) => [s.zincir?.zincirNo, s.eksik])).toEqual([[4, 'Proses satırı yok'], [5, 'Balon 9 resimde yok']]);
    expect(plan.filter((s) => s.eksik !== null)).toHaveLength(4);
    expect(prosesZincirleri(pfmea).map((z) => z.zincirNo)).toEqual([3, 4, 6]);
  });

  it('proses taslağı kırpılır; boş metin null; adı boş satır gitmez; gövde yalnız alan bilinen resimde ya da satır varsa taşır', () => {
    const t = [prosesTaslagi({ operasyonId: 101, kayitliOpNo: 10, karakteristik: '  ORN- tork ', numune: ' ', zincirNo: 3 }, 1), prosesTaslagi({ operasyonId: 102, kayitliOpNo: 20 }, 2)];
    expect(prosesGovdesi(t)).toEqual([{ operasyonId: 101, kayitliOpNo: 10, karakteristik: 'ORN- tork', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: 3 }]);
    const eski = resim();
    expect(kontrolGovdesi(eski, kontrolTaslagiKur(eski))).not.toHaveProperty('prosesKarakteristikleri');
    const yeni = resim({ prosesKarakteristikleri: proses });
    const taslak = kontrolTaslagiKur(yeni);
    expect(kontrolGovdesi(yeni, taslak).prosesKarakteristikleri).toEqual(proses.map(({ opNo: _bugunku, ...kalan }) => kalan));
    expect(kontrolTaslagiDegisti(yeni, taslak)).toBe(false);
    expect(kontrolGovdesi(yeni, { ...taslak, proses: [] }).prosesKarakteristikleri).toEqual([]);
    expect(kontrolTaslagiDegisti(yeni, { ...taslak, proses: [] })).toBe(true);
  });
});

describe('4181 b: PFMEA sırası', () => {
  const satir = (anahtar: string, o: Partial<PlanSatiri>): PlanSatiri => ({
    anahtar, cesit: 'urun', urun: null, proses: null, zincir: null, pfmeaYontemi: null, oncelik: null, zincirler: [], pfmeadaYok: false, eksik: null, ...o,
  });
  const zc = (zincirNo: number, opNo: number | null) => ({ zincirNo, opNo, balonNo: null, hataTuru: 'ORN', etki: null, siddet: null, neden: null, onleme: null, tespit: null, oncelik: null });
  const pf = { surum: 1, yayinliRevizyon: null, zincirler: [zc(1, 20), zc(2, 10), zc(3, 10), zc(4, null)] };
  it('operasyon, sonra zincir; operasyonu bilinmeyen sonda: önce zincirli, en son PFMEA\'da olmayan', () => {
    const plan = [
      satir('a', { zincirler: [1] }), satir('b', {}), satir('c', { zincirler: [3] }),
      satir('d', { cesit: 'proses', proses: { operasyonId: 101, kayitliOpNo: 10, opNo: 10, karakteristik: 'ORN', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: null } }),
      satir('e', { zincirler: [2] }), satir('f', { zincirler: [4] }),
    ];
    expect(pfmeaSirasi(plan, pf).map((s) => s.anahtar)).toEqual(['e', 'c', 'd', 'a', 'f', 'b']);
    expect(planOpNo(plan[0]!, pf)).toBe(20);
    expect(planOpNo(plan[1]!, pf)).toBeNull();
  });
  it('ürün satırı bağlı zincirlerin en küçük operasyonunda; eksik satır kendi zincirinin operasyonunda', () => {
    expect(planOpNo(satir('u', { zincirler: [1, 2] }), pf)).toBe(10);
    expect(planOpNo(satir('u', { zincirler: [2, 1] }), pf)).toBe(10);
    expect(planOpNo(satir('e', { cesit: 'eksik', zincir: zc(9, 30), zincirler: [9] }), null)).toBe(30);
  });
  it('tepki tablosu planın ürün satırı sırasında; planda olmayan balon bugünkü sırasıyla sonda (4181-2)', () => {
    const k = kontrolPlaniKur(resim({ balonlar: [balon(1), balon(2), balon(3), balon(4)] }), rota, []);
    const plan = [
      satir('p', { cesit: 'proses' }), satir('b3', { urun: k[2]! }), satir('b1', { urun: k[0]! }), satir('b3x', { urun: k[2]! }),
    ];
    expect(tepkiSirasi(k, plan).map((s) => s.no)).toEqual([3, 1, 2, 4]);
    expect(tepkiSirasi(k, []).map((s) => s.no)).toEqual([1, 2, 3, 4]);
  });
  it('PFMEA yoksa sıra değişmez', () => {
    const plan = [satir('a', { zincirler: [1] }), satir('b', {})];
    expect(pfmeaSirasi(plan, null).map((s) => s.anahtar)).toEqual(['a', 'b']);
  });
});

// 4207 dilim 4: ızgaradaki balon alanları. Uydurma değerler (ORN-).
describe('Kontrol planı ızgarası balon alanları (4207 dilim 4)', () => {
  const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
  const r = () => resim({ balonlar: [balon(1, { ayrinti, yer: [5, 6], yerKipi: 'yakin', kritik: true, yontem: 'cmm', olcuAletiGerekir: true }), balon(2, { ayrinti })] });

  it('taslak kayıtlı balondan kurulur; değişmeyen taslak balon planı yazdırmaz', () => {
    const t = kontrolTaslagiKur(r());
    expect(t.balonlar[1]).toEqual({ nominal: 'Ø10', tolerans: '', alt: '9.9', ust: '10.1', tur: '', tanim: '', detay: '', musteriKodu: '', birim: '', datum: '', adet: '', alet: '', siklik: '', olcumNotu: '' });
    expect(balonlarDegisti(r(), t)).toBe(false);
  });

  it('gövde resmin bütün balonlarını taşır: yazılan alanlar taslaktan, yer, yöntem ve kritik kayıtlıdan; ayrıntı bütün', () => {
    const t = kontrolTaslagiKur(r());
    const yeni = { ...t, balonlar: { ...t.balonlar, 1: { ...balonTaslagiKur(r().balonlar[0]!), tanim: ' ORN- delik ', alet: 'Mikrometre', birim: 'mm', adet: '2', alt: '9,95', ust: '' } } };
    expect(balonlarDegisti(r(), yeni)).toBe(true);
    const g = balonGirdileri(r(), yeni.balonlar);
    expect(g).toHaveLength(2);
    expect(g[0]).toEqual({
      id: 1, no: 1, nominal: 'Ø10', tolerans: null, alt: '9,95', ust: null, alet: 'Mikrometre', siklik: null, kritik: true, yontem: 'cmm', olcuAletiGerekir: true,
      tur: null, sayfa: 1, x: 10, y: 20, yaziKutusu: null, yer: [5, 6], yerKipi: 'yakin',
      ayrinti: { detay: null, musteriKodu: null, tanim: 'ORN- delik', birim: 'mm', datum: null, adet: 2, olcumNotu: null },
    });
    expect(g[1]).toMatchObject({ id: 2, no: 2, alt: '9.9', ust: '10.1', ayrinti });
  });

  it('ayrıntıyı göndermeyen cevapta ayrıntı yazılmaz (sunucuda kalır)', () => {
    const eski = resim();
    expect(balonGirdileri(eski, kontrolTaslagiKur(eski).balonlar)[0]).not.toHaveProperty('ayrinti');
  });

  it('hücre hataları: nominal zorunlu, sınır sayı, alt <= üst, tek taraf geçerli, adet 1-999, birim listeden, uzunluk', () => {
    const b = balonTaslagiKur(balon(1));
    expect(balonHatalari(b)).toEqual({});
    expect(balonHatalari({ ...b, nominal: ' ' })).toEqual({ nominal: 'Nominal zorunlu.' });
    expect(balonHatalari({ ...b, alt: 'ORN' })).toHaveProperty('alt');
    expect(balonHatalari({ ...b, alt: '10.2', ust: '10.1' })).toEqual({ ust: 'Üst sınır alttan küçük.' });
    expect(balonHatalari({ ...b, alt: '10,1', ust: '10.1' })).toEqual({});
    expect(balonHatalari({ ...b, alt: '', ust: '1.6' })).toEqual({});
    expect(balonHatalari({ ...b, adet: '0' })).toHaveProperty('adet');
    expect(balonHatalari({ ...b, adet: '1000' })).toHaveProperty('adet');
    expect(balonHatalari({ ...b, adet: '999' })).toEqual({});
    expect(balonHatalari({ ...b, birim: 'ORN' })).toHaveProperty('birim');
    expect(balonHatalari({ ...b, tanim: 'a'.repeat(121) })).toHaveProperty('tanim');
    const t = kontrolTaslagiKur(r());
    expect(kontrolTaslagiHatali(t)).toBe(false);
    expect(kontrolTaslagiHatali({ ...t, balonlar: { ...t.balonlar, 2: { ...t.balonlar[2]!, nominal: '' } } })).toBe(true);
    expect(kontrolTaslagiHatali({ ...t, tepkiler: { ...t.tepkiler, 1: 'a'.repeat(301) } })).toBe(true);
    expect(prosesHatalari(prosesTaslagi({ karakteristik: 'a'.repeat(121) }, 1))).toHaveProperty('karakteristik');
  });
  // Test önerisi (4207-4 tur 2): özet ilk dört hücreyi adıyla, kalanı sayıyla yazar; 300'ü aşan tepki planı özete girer.
  it('hata özeti: ilk dört hücre adıyla ve "ve N hücre daha"; uzun tepki planı hücre olarak sayılır', () => {
    const t = kontrolTaslagiKur(r());
    const b = (no: number, x: Record<string, string>) => ({ ...t.balonlar[no]!, ...x });
    const hatali = { ...t, balonlar: { 1: b(1, { nominal: '', alt: 'x', adet: '0' }), 2: b(2, { nominal: '', ust: 'y' }) }, tepkiler: { ...t.tepkiler, 2: 'a'.repeat(301) } };
    expect(hataOzeti(hatali)).toBe('6 hücre hatalı: Balon 1 Nominal, Balon 1 Alt sınır, Balon 1 Adet, Balon 2 Nominal ve 2 hücre daha. Düzeltince Kaydet açılır.');
    expect(hataOzeti({ ...t, tepkiler: { ...t.tepkiler, 1: 'a'.repeat(301) } })).toBe('1 hücre hatalı: Balon 1 Tepki planı. Düzeltince Kaydet açılır.');
    expect(hataOzeti(t)).toBeNull();
  });
});

describe('4207 dilim 6b: sınıfa göre sıklık önerisi (kaynaksız taslak tablo)', () => {
  it('yalnız sıklığı boş ve sınıfı tablodaki balona öneri verir; dolu sıklığa ve sınıfsıza dokunmaz', () => {
    const r = resim({ balonlar: [balon(1), balon(2), balon(3), balon(4), balon(5, { siklik: 'Her 5' }), balon(6)] });
    const t = kontrolTaslagiKur(r);
    const siniflar = new Map<number, string | null>([[1, 'CC'], [2, 'KK'], [3, 'SC'], [4, 'IC'], [5, 'CC'], [6, null]]);
    expect([...siklikOnerileri(t, siniflar)]).toEqual([[1, 'Her parça'], [2, 'Her parça'], [3, 'İlk parça + her 10'], [4, 'İlk parça + her 25']]);
    const yazili = { ...t, balonlar: { ...t.balonlar, 1: { ...t.balonlar[1]!, siklik: '  ' } } };
    expect(siklikOnerileri(yazili, siniflar).get(1)).toBe('Her parça');
    expect(siklikOnerileri(t, new Map([[1, 'XX']])).size).toBe(0);
  });
});

describe('4207-7c: sınıf ile PFMEA şiddeti tutarlılığı (kaynaksız taslak eşikler)', () => {
  const z = (zincirNo: number, balonNo: number | null, siddet: number | null): KmPfmeaZinciri => ({
    zincirNo, opNo: 10, balonNo, hataTuru: 'ORN', etki: null, siddet, neden: null, onleme: null, tespit: null, oncelik: null,
  });
  it('balonun en yüksek şiddeti alınır; balonsuz ya da şiddetsiz zincir sayılmaz; PFMEA yoksa boş', () => {
    const p: KmPfmeaKaynagi = { surum: 1, yayinliRevizyon: null, zincirler: [z(1, 1, 6), z(2, 1, 9), z(3, null, 10), z(4, 2, null), z(5, 3, 4)] };
    expect([...balonSiddetleri(p)]).toEqual([[1, 9], [3, 4]]);
    expect(balonSiddetleri(null).size).toBe(0);
  });
  it('eşikler: 9 ve üstü CC/KK ister; CC/KK 9 altı uyarır; SC 5 altı uyarır; tutarlı ya da şiddetsiz uyarı yok; kısa metin beklenen aralığı söyler', () => {
    expect(siddetUyarisi(null, 9)).toEqual({ tam: 'PFMEA şiddeti 9: CC ya da KK beklenir', kisa: 'Şiddet 9 · CC/KK beklenir' });
    expect(siddetUyarisi('SC', 10)?.tam).toBe('PFMEA şiddeti 10: CC ya da KK beklenir');
    expect(siddetUyarisi('IC', 9)?.tam).toBe('PFMEA şiddeti 9: CC ya da KK beklenir');
    expect(siddetUyarisi('CC', 8)).toEqual({ tam: 'PFMEA şiddeti 8: CC için 9-10 beklenir', kisa: 'Şiddet 8 · 9-10 beklenir' });
    expect(siddetUyarisi('KK', 2)?.tam).toBe('PFMEA şiddeti 2: KK için 9-10 beklenir');
    expect(siddetUyarisi('SC', 4)).toEqual({ tam: 'PFMEA şiddeti 4: SC için 5-8 beklenir', kisa: 'Şiddet 4 · 5-8 beklenir' });
    expect([siddetUyarisi('CC', 9), siddetUyarisi('KK', 10), siddetUyarisi('SC', 5), siddetUyarisi('SC', 8), siddetUyarisi(null, 8), siddetUyarisi('IC', 3), siddetUyarisi('CC', undefined)])
      .toEqual([null, null, null, null, null, null, null]);
  });
});

describe('4207-7a: Excel\'den panoyla yapıştırma', () => {
  const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
  const r = () => resim({ balonlar: [balon(1, { ayrinti, siklik: 'Her parça' }), balon(2, { ayrinti })] });
  it('satır balon numarasıyla eşlenir; yalnız yapıştırılan alanlar yazılır, tepki ayrı tutulur', () => {
    const t = kontrolTaslagiKur(r());
    const y = [yapistirilanBalon({ no: '2', tanim: 'ORN- delik', alt: '9,95', tepki: 'ORN- ayır' }, 0), yapistirilanBalon({ no: '1', nominal: 'Ø11' }, 1)];
    expect(yapistirmaHatalari(y, t).size).toBe(0);
    const u = yapistirmayiUygula(t, y);
    expect([u.balonlar[2]?.tanim, u.balonlar[2]?.alt, u.balonlar[2]?.nominal, u.tepkiler[2]]).toEqual(['ORN- delik', '9,95', 'Ø20', 'ORN- ayır']);
    expect([u.balonlar[1]?.nominal, u.balonlar[1]?.siklik, u.tepkiler[1]]).toEqual(['Ø11', 'Her parça', t.tepkiler[1]]);
  });
  it('hatalı satırlar: numarasız, tam sayı değil, resimde yok, iki kez, alan hatası yalnız yapıştırılan alanda; geçerli satır etkilenmez', () => {
    const t = { ...kontrolTaslagiKur(r()), balonlar: { ...kontrolTaslagiKur(r()).balonlar } };
    const t2 = { ...t, balonlar: { ...t.balonlar, 1: { ...t.balonlar[1]!, ust: 'x' } } };
    const y = [
      yapistirilanBalon({ no: '', nominal: 'Ø5' }, 0), yapistirilanBalon({ no: '1a' }, 1), yapistirilanBalon({ no: '9', nominal: 'Ø9' }, 2),
      yapistirilanBalon({ no: '2', alt: '10.2', ust: '10.1' }, 3), yapistirilanBalon({ no: '1', tanim: 'ORN' }, 4), yapistirilanBalon({ no: '1', tepki: 'x'.repeat(301) }, 5),
    ];
    const h = yapistirmaHatalari(y, t2);
    expect(Object.fromEntries(h)).toEqual({
      0: { no: 'Balon numarası yok.' }, 1: { no: 'Balon numarası tam sayı olmalı: 1a' }, 2: { no: 'Resimde 9 numaralı balon yok.' },
      3: { ust: 'Üst sınır alttan küçük.' }, 4: { no: 'Balon 1 iki kez yapıştırıldı.' }, 5: { no: 'Balon 1 iki kez yapıştırıldı.' },
    });
    // Taslaktaki eski hata (balon 1 üst 'x') yapıştırılmayan alanda olduğu için yapıştırma satırını hatalı yapmaz.
    expect(yapistirmaHatalari([yapistirilanBalon({ no: '1', tanim: 'ORN' }, 0)], t2).size).toBe(0);
    expect(yapistirmaHatalari([yapistirilanBalon({ no: '2', tepki: 'x'.repeat(301) }, 0)], t2).get('0')).toEqual({ tepki: 'En çok 300 karakter.' });
  });
});

describe('4207-7a boş hücre', () => {
  it('yapıştırılan boş hücre alanı değiştirmez (başlıksız satırda olmayan sütunlar boş gelir)', () => {
    expect(yapistirilanBalon({ no: '2', tanim: '', alt: '5', nominal: '  ' }, 0).alanlar).toEqual({ alt: '5' });
  });
});

describe('4207-7b: çoklu seçim ve toplu doldurma', () => {
  it('Shiftsiz tek satır açılıp kapanır; Shift ile son seçilenle arası son seçilenin durumunu alır (görünen sırayla)', () => {
    const sira = [3, 1, 4, 2, 5];
    let s = aralikSec(sira, new Set(), null, 1, false);
    expect([...s]).toEqual([1]);
    s = aralikSec(sira, s, 1, 5, true);
    expect([...s].sort()).toEqual([1, 2, 4, 5]);
    s = aralikSec(sira, s, 5, 4, false);
    expect([...s].sort()).toEqual([1, 2, 5]);
    // Son seçilen (4) kapalıyken Shift aralığı (4 ile 1 arası: 1, 4) kapatır; aralık dışı (2, 5) kalır.
    s = aralikSec(sira, s, 4, 1, true);
    expect([...s].sort()).toEqual([2, 5]);
    // Son seçilen listede yoksa Shift tek satır gibi davranır.
    expect([...aralikSec(sira, new Set([3]), 99, 2, true)].sort()).toEqual([2, 3]);
  });
  it('seçilenlere tek alan yazılır; tepki ayrı alana; resimde olmayan numara atlanır; öteki alanlar ve balonlar değişmez', () => {
    const ayrinti = { detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    const t = kontrolTaslagiKur(resim({ balonlar: [balon(1, { ayrinti, siklik: 'Her parça' }), balon(2, { ayrinti }), balon(3, { ayrinti })] }));
    const u = topluYaz(t, [1, 3, 9], 'alet', 'Mikrometre');
    expect([u.balonlar[1]?.alet, u.balonlar[2]?.alet, u.balonlar[3]?.alet, u.balonlar[1]?.siklik]).toEqual(['Mikrometre', '', 'Mikrometre', 'Her parça']);
    expect(Object.keys(u.balonlar)).toEqual(['1', '2', '3']);
    const v = topluYaz(t, [2], 'tepki', 'ORN- ayır');
    expect([v.tepkiler[2], v.balonlar[2]]).toEqual(['ORN- ayır', t.balonlar[2]]);
  });
});

describe('4250 / 4207-7d Tip listesi', () => {
  it('çizimden okunan her tip adı listede; ek olarak geometrik tolerans ve görsel; tekrar yok', () => {
    for (const ad of Object.values(OLCU_TURU_ADI)) expect(KARAKTERISTIK_TIPLERI).toContain(ad);
    expect(KARAKTERISTIK_TIPLERI.slice(-2)).toEqual(['Geometrik tolerans', 'Görsel']);
    expect(new Set(KARAKTERISTIK_TIPLERI).size).toBe(KARAKTERISTIK_TIPLERI.length);
  });
});
