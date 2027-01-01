import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { AdimGecisi, type SayilanParca } from '../uretim-emirleri/disari.ts';
import {
  baskaKarariBeklerIletisi, BEKLEMEYEN_PARCA, bekleyendekiSartli, type BekleyenHareketi, beklerDonenler, type DonenHaller, donenMiktari, donenPaylari, gecenKusurlu, girisinEki, girisUzakligi, ilerideRedIletisi, kararDagilimi, kirmiziDonenler, kusurluAdet, MALZEMENIN_KARARINI_BEKLER, malzemesiniBeklerIletisi, ONCEKI_KARARI_BEKLER, oncekiKararIletileri, reddiBulunamayanIletisi, SARTLI_GELDI, sartliDonen, sartliGiren, serbestGiren,
  serbestiAyir, serbesttenRedIletileri, stoktaDuran, stogaGirmeyenAdet, type StoktakiPay, teslimsizPay, urunGirisleri, yansiyanKusurlu,
} from './gecen-karar-kurallar.ts';
import { KALITE_KARARI, KARARINI_BEKLER, SARTLI_KABUL_EDILDI } from './red-paylari-kurallar.ts';

// 5401: bir adımın kararının, sonraki adımlara geçmiş parça da içinde olmak üzere stoktaki hâllere dağıtımı.
type Satir = ConstructorParameters<typeof AdimGecisi>[1][number];
const satir = (isEmriId: number, tur: Satir['tur'], adet: number, ek: Partial<Satir> = {}): Satir => ({ isEmriId, tur, adet, kart: null, karar: false, ayirmaId: null, ...ek });
const saglam = (adim: number, n: number): Satir => satir(adim, 'saglam', n);
const bekler = (adim: number, n: number, kart: number | null = null): Satir => satir(adim, 'karar_bekliyor', n, { kart });
const verilen = (adim: number, n: number, red: boolean): Satir[] => [satir(adim, 'karar_bekliyor', -n, { karar: true }), satir(adim, red ? 'red' : 'saglam', n, { karar: true })];
const duz = (...idler: number[]) => idler.map((id, i) => ({ id, onculler: i === 0 ? [] : [{ id: idler[i - 1]!, oran: 1, cikan: 0, giren: 0 }] }));
const BOS: StoktakiPay = { bekleyen: 0, serbest: 0, yolda: 0, uygunsuzlukta: 0, giriste: 0, red: 0, acik: 0, tekKalitede: 0, net: 0, atlananNet: 0 };
// Kararın sonraki adımın hâllerindeki dağılımı; her adım ayrı hâldedir, stok adım sırasıyla verilir. disaridan: işe kararını bekleyen malzeme girmişse
// her hâlde ondan sonra girenin düştüğü adet. gorunen: stokta yalnız bu adımların parçası görünür.
function dagit(satirlar: Satir[], adim: number, red: boolean, stok: readonly Partial<StoktakiPay>[], rota = duz(10, 20, 30).slice(0, stok.length), disaridan: readonly number[] | null = null, gorunen: readonly number[] = []) {
  const g = new AdimGecisi(rota, satirlar), duran = stok.map((s) => ({ ...BOS, ...s })), adimlar = g.adimlar().filter((a) => gorunen.length === 0 || gorunen.includes(a));
  assert.equal(adimlar.length, stok.length);
  g.uzlastir(adimlar.map((a, i) => ({ adimlar: [a], ...stoktaDuran(duran[i]!) })));
  const oku = () => adimlar.map((a) => g.yerler().filter((y) => y.adim === a));
  const once = oku();
  g.kararVer(adim, red);
  const sonra = oku();
  return kararDagilimi(adimlar.map((_, i) => ({ once: once[i]!, sonra: sonra[i]!, stok: duran[i]!, malzemesiBekleyen: disaridan?.[i] ?? 0, ilerideBekleyen: 0 })), { ret: red, birebir: g.birebir(), kalanKarar: disaridan === null ? g.kalanKarar() : 'bilinmiyor' });
}
const HIC = { kararlar: [], serbeste: 0, serbestten: 0, yolda: 0, uygunsuzlukta: 0, kuskulu: 0, malzemesiniBekler: 0 };
const karara = (adet: number, kart: number | null = null) => (adet === 0 ? [] : [{ kart, adet }]);

describe('5401 kararın hâllere dağıtımı', () => {
  const GECMIS = [bekler(10, 4), saglam(20, 3)];
  test('G1: karar parçayı iki adımda da bulur', () => {
    for (const red of [true, false]) {
      assert.deepEqual(dagit(GECMIS, 10, red, [{ bekleyen: 1 }, { bekleyen: 3 }]), { haller: [{ ...HIC, kararlar: karara(1) }, { ...HIC, kararlar: karara(3) }], bulunamayan: 0 });
    }
  });
  test('G3, G4: iki kararı bekleyen parça ilk onayda bekler kalır, ilk rette kırmızıya geçer', () => {
    const iki = [bekler(10, 4), bekler(20, 3)], stok = [{ bekleyen: 1 }, { bekleyen: 3 }];
    assert.deepEqual(dagit(iki, 20, false, stok).haller, [HIC, HIC]);
    assert.deepEqual(dagit(iki, 10, false, stok).haller, [{ ...HIC, kararlar: karara(1) }, HIC]);
    assert.deepEqual(dagit(iki, 10, true, stok).haller, [{ ...HIC, kararlar: karara(1) }, { ...HIC, kararlar: karara(3) }]);
    assert.deepEqual(dagit(iki, 20, true, stok).haller, [HIC, { ...HIC, kararlar: karara(3) }]);
  });
  test('karar kendi kartının parçasına yazılır', () => {
    assert.deepEqual(dagit([bekler(10, 4, 7), bekler(10, 2, 8)], 10, true, [{ bekleyen: 6 }]).haller, [{ ...HIC, kararlar: [{ kart: 7, adet: 4 }, { kart: 8, adet: 2 }] }]);
  });
  test('G10, G11, G11b, G11c: serbest duran reddedilmiş parça kırmızıya alınır, alınamayanın yeri söylenir', () => {
    const op20 = (s: Partial<StoktakiPay>) => { const { haller, bulunamayan } = dagit(GECMIS, 10, true, [{ bekleyen: 1 }, s]); return { ...haller[1], bulunamayan }; };
    assert.deepEqual(op20({ bekleyen: 2, serbest: 1 }), { ...HIC, kararlar: karara(2), serbestten: 1, bulunamayan: 0 });
    assert.deepEqual(op20({ serbest: 3 }), { ...HIC, serbestten: 3, bulunamayan: 0 });
    assert.deepEqual(op20({ serbest: 1 }), { ...HIC, serbestten: 1, bulunamayan: 2 });
    assert.deepEqual(op20({}), { ...HIC, bulunamayan: 3 });
    assert.deepEqual(op20({ serbest: 1, yolda: 2 }), { ...HIC, serbestten: 1, yolda: 2, bulunamayan: 0 });
    assert.deepEqual(op20({ uygunsuzlukta: 3 }), { ...HIC, uygunsuzlukta: 3, bulunamayan: 0 });
    // Başka kararla zaten kırmızı olan aranmaz.
    assert.deepEqual(op20({ red: 3 }), { ...HIC, bulunamayan: 0 });
  });
  test('Risk Ş2: hesabın serbest bildiği parça reddedilen sayılmaz', () => {
    const karisik = [saglam(10, 3), bekler(10, 4), saglam(20, 5)];
    assert.deepEqual(dagit(karisik, 10, true, [{ bekleyen: 2 }, { serbest: 3 }]), { haller: [{ ...HIC, kararlar: karara(2) }, HIC], bulunamayan: 2 });
    assert.deepEqual(dagit(karisik, 10, true, [{ bekleyen: 2 }, { serbest: 4 }]), { haller: [{ ...HIC, kararlar: karara(2) }, { ...HIC, serbestten: 1 }], bulunamayan: 1 });
  });
  test('G31: fasondan aynı hâlde dönüp giriş kontrolünü bekleyen parça kararı beklemeyendir; bekleyen, ilerlemiş olandır', () => {
    // OP 10'da 5 sağlam 5 bekleyen; sağlamı fasondan döndü, girişi bekliyor. Son adım istasyonda duran 5 bekleyeni, sonra teslimsiz 2'yi saydı.
    const sira = [saglam(10, 5), bekler(10, 5), saglam(20, 7)], stok = [{ giriste: 5, acik: 2 }, { bekleyen: 7 }];
    assert.deepEqual(dagit(sira, 10, true, stok), { haller: [HIC, { ...HIC, kararlar: karara(5), serbeste: 2 }], bulunamayan: 0 });
    assert.deepEqual(dagit(sira, 10, false, stok), { haller: [HIC, { ...HIC, kararlar: karara(5), serbeste: 2 }], bulunamayan: 0 });
    // Reddedilen ne üründe ne istasyonda duruyorsa giriştekine yüklenmez.
    assert.deepEqual(dagit(sira, 10, true, [{ giriste: 5 }, {}]).haller.map((h) => h.serbestten), [0, 0]);
  });
  test('onayda zaten serbest duran aranmaz', () => {
    assert.deepEqual(dagit(GECMIS, 10, false, [{ bekleyen: 1 }, { serbest: 3 }]), { haller: [{ ...HIC, kararlar: karara(1) }, HIC], bulunamayan: 0 });
  });
  test('onayda da hiçbir hâlde bulunmayan söylenir', () => {
    assert.equal(dagit(GECMIS, 10, false, [{ bekleyen: 1 }, {}]).bulunamayan, 3);
  });
  test('5386: eksinin karşılığından, ilerlemiş parçanın kararını bekleyen kadarı şimdi serbest kalmaz', () => {
    const parca = { kart: null, hal: 'bekleyen', adet: 1, birlikte: false } as const;
    const serbeste = (ilerideBekleyen: number) => kararDagilimi([{ once: [parca], sonra: [], stok: { ...BOS, bekleyen: 4, acik: 3 }, malzemesiBekleyen: 0, ilerideBekleyen }], { ret: false, birebir: true, kalanKarar: 'var' }).haller[0]!.serbeste;
    assert.deepEqual([0, 2, 3].map(serbeste), [3, 1, 0]);
  });
  test('G22, G23: önceden onaylanmış ve başka kararla reddedilmiş parçaya dokunulmaz', () => {
    const once = [bekler(10, 5), ...verilen(10, 5, false), bekler(20, 5), ...verilen(20, 5, false), bekler(10, 4), bekler(20, 3)];
    assert.deepEqual(dagit([...once, ...verilen(20, 3, true)], 10, true, [{ bekleyen: 1 }, { serbest: 5, red: 3 }]), { haller: [{ ...HIC, kararlar: karara(1) }, HIC], bulunamayan: 0 });
    assert.deepEqual(dagit([...once, ...verilen(10, 4, true)], 20, true, [{ red: 1 }, { serbest: 5, red: 3 }]), { haller: [HIC, HIC], bulunamayan: 0 });
  });
  test('G12: sonraki adımın kendi bekleyeni öteki adımın kararıyla çözülmez', () => {
    // OP 10'da 4 bekler, 1'i geçti; OP 10'un 2 bekleyeni elle düşüldü. OP 20'nin kendi bekleyeni 2.
    const s = [saglam(10, 2), bekler(20, 2), bekler(10, 4), saglam(20, 1)];
    assert.deepEqual(dagit(s, 10, true, [{ bekleyen: 1 }, { bekleyen: 3 }]).haller, [{ ...HIC, kararlar: karara(1) }, { ...HIC, kararlar: karara(1) }]);
  });
  test('tek kalitede yazılmış eski ürün girişinin sağlamı kararla serbest kalır, reddedilmez', () => {
    // 3 sağlam 4 bekleyenden 5'i sayılmış; eski sayım ürünün 5'ini de bekler yazmıştır.
    const s = [saglam(10, 3), bekler(10, 4), saglam(20, 5)], stok = [{ bekleyen: 2 }, { bekleyen: 5, tekKalitede: 5 }];
    assert.deepEqual(dagit(s, 10, true, stok), { haller: [{ ...HIC, kararlar: karara(2) }, { ...HIC, kararlar: karara(2), serbeste: 3 }], bulunamayan: 0 });
    assert.deepEqual(dagit(s, 10, false, stok).haller, [{ ...HIC, kararlar: karara(2) }, { ...HIC, kararlar: karara(2), serbeste: 3 }]);
  });
  test('eski ürün girişi iki sayımdaysa ve bekleyen parça seçilerek teslim edilmişse de sağlamı reddedilmiş sayılmaz', () => {
    // 3 sağlam 6 bekleyen; teslim edilen 4 bekleyenin 2'si ilk sayımda, 2'si 2 sağlamla ikincide ürün olmuş. Hesap ilk sayımı sağlam bilir.
    const s = [saglam(10, 3), bekler(10, 6), saglam(20, 2), saglam(20, 4)], stok = [{ serbest: 1, bekleyen: 2 }, { bekleyen: 6, tekKalitede: 6 }];
    assert.deepEqual(dagit(s, 10, true, stok).haller, [{ ...HIC, kararlar: karara(2) }, { ...HIC, kararlar: karara(4), serbeste: 2 }]);
  });
  test('G32: teslim alınmadan sayılan parçanın yerinde bekler görünen karşılığı serbesttir', () => {
    // OP 10'un 4'ü teslim edilmeden OP 20'de 3 sayılmış: OP 20'nin girdisi eksidedir, bekleyen 4 yerinde görünür.
    const { haller, bulunamayan } = dagit(GECMIS, 10, false, [{ bekleyen: 4, acik: 3 }, { serbest: 3 }]);
    assert.deepEqual([haller, bulunamayan], [[{ ...HIC, kararlar: karara(1), serbeste: 3 }, HIC], 0]);
    // Rette serbest giren üç ürün kırmızıya alınır, eksiyi kapatacak üç parça serbest kalır.
    assert.deepEqual(dagit(GECMIS, 10, true, [{ bekleyen: 4, acik: 3 }, { serbest: 3 }]).haller, [{ ...HIC, kararlar: karara(1), serbeste: 3 }, { ...HIC, serbestten: 3 }]);
  });
  describe('ara adımı sonradan sayılıp son adımın sayımı azaltılmış iş', () => {
    // OP 10'da 4 sağlam 4 bekleyen; OP 20 unutulup OP 30 8 sayılır, 4'e indirilir, sonra OP 20 4 sayılır. Üründen serbest döner, OP 20 de serbesti alır:
    // kararı bekleyen 4 parça stokta iki yerde görünür.
    const sira = [saglam(10, 4), bekler(10, 4), saglam(30, 8), saglam(30, -4), saglam(20, 4)], iki = { bekleyen: 4, net: 4 }, stok = [iki, {}, { ...iki }];
    test('rette ikisi de kırmızı olur, reddedilenin hangisi olduğu bilinmez; onayda ikisi de serbest', () => {
      assert.deepEqual(dagit(sira, 10, true, stok), { haller: [{ ...HIC, kararlar: karara(4) }, HIC, { ...HIC, kuskulu: 4 }], bulunamayan: 0 });
      assert.deepEqual(dagit(sira, 10, false, stok), { haller: [{ ...HIC, kararlar: karara(4) }, HIC, { ...HIC, serbeste: 4 }], bulunamayan: 0 });
    });
    test('ret daha önce verilmişse son karar onay da olsa üründeki serbest kalmaz', () => {
      const once = [...sira, bekler(20, 1), ...verilen(10, 4, true)];
      assert.deepEqual(dagit(once, 20, false, [{ red: 4, net: 4 }, { bekleyen: 1, net: 1 }, { ...iki }]).haller[2], { ...HIC, kuskulu: 4 });
    });
    test('işe kararını bekleyen malzeme girmişse üründeki onu bekliyor olabilir: bekler kalır', () => {
      for (const red of [true, false]) assert.deepEqual(dagit(sira, 10, red, stok, undefined, []).haller, [{ ...HIC, kararlar: karara(4) }, HIC, HIC]);
    });
    test('neyi beklediği bilinmeyen ürün, reddedilenden çoksa fazlası serbest kalır', () => {
      const cok = [saglam(10, 6), bekler(10, 2), saglam(30, 8), saglam(30, -4), saglam(20, 4)], iki2 = [{ bekleyen: 2, serbest: 2, net: 4 }, {}, { bekleyen: 4, net: 4 }];
      assert.deepEqual(dagit(cok, 10, true, iki2).haller[2], { ...HIC, kuskulu: 2, serbeste: 2 });
    });
  });
  test('son adımın onayından bekler kalan sağlam parçayı, hurda düzeltilince ortaya çıkarsa son karar çözer', () => {
    // OP 10'da 1 sağlam 2 bekleyen. Teslim edilen bekleyenin biri OP 20'de hurda; OP 30 öteki ikisini sayıp onaylar. Hurdaya çıkanın hangisi olduğu
    // bilinmez, ikisi de OP 10'u bekler kalır. Hurda geri alınınca dönen bekleyendir: üründeki ikinin biri sağlamdır.
    const sira = [saglam(10, 1), bekler(10, 2), satir(20, 'hurda', 1), saglam(20, 2), bekler(30, 2), ...verilen(30, 2, false), satir(20, 'hurda', -1)];
    const sonuc = (red: boolean) => dagit(sira, 10, red, [{ bekleyen: 1 }, {}, { bekleyen: 2 }]).haller;
    assert.deepEqual(sonuc(false), [{ ...HIC, kararlar: karara(1) }, HIC, { ...HIC, kararlar: karara(1), serbeste: 1 }]);
    assert.deepEqual(sonuc(true), [{ ...HIC, kararlar: karara(1) }, HIC, { ...HIC, kararlar: karara(1), kuskulu: 1 }]);
  });
  test('reddedilen parça ara adımın sayısı azaltılınca bekler duran ürün çıkarsa ilk kararda kırmızıya alınır', () => {
    // Hammaddesi tanımsız iş, stokta yalnız ürün görünür. OP 20'de 1 reddedildi; OP 10'un bekleyeninden sayılan 1 daha ürün oldu. OP 20'nin o sayımı
    // yanlışmış, azaltıldı: OP 20'de yalnız reddedilen var, ürün odur.
    const sira = (kendi: boolean): Satir[] => [saglam(10, 1), bekler(20, 1), ...verilen(20, 1, true), bekler(10, 1), saglam(20, 1), kendi ? bekler(30, 1) : saglam(30, 1), saglam(20, -1)];
    const urun = (kendi: boolean, adim: number, red: boolean, disaridan: readonly number[] | null = null) => dagit(sira(kendi), adim, red, [{ bekleyen: 1 }], duz(10, 20, 30), disaridan, [30]).haller;
    for (const red of [true, false]) {
      assert.deepEqual(urun(false, 10, red), [{ ...HIC, kuskulu: 1 }]);
      // OP 10'un kararı daha beklenirken de: sonraki onay onu serbest bırakmasın.
      assert.deepEqual(urun(true, 30, red), [{ ...HIC, kuskulu: 1 }]);
      // İşe kararını bekleyen malzeme de girmişse ürün onu bekliyor olabilir.
      assert.deepEqual(urun(false, 10, red, []), [HIC]);
    }
  });
  describe('sonraki adımda kararını bekleyen malzemeyle sayılan parça', () => {
    // OP 10'da 3 sağlam 2 bekleyen; OP 20 5'ini yan malzemesi bekler durumdayken saydı: beşi de bekler.
    const sira = [saglam(10, 3), bekler(10, 2), saglam(20, 5)], stok = [{}, { bekleyen: 5 }];
    test('onay serbest bırakmaz, ret kırmızıya alır', () => {
      assert.deepEqual(dagit(sira, 10, false, stok, undefined, [0, 5]).haller, [HIC, { ...HIC, malzemesiniBekler: 2 }]);
      assert.deepEqual(dagit(sira, 10, true, stok, undefined, [0, 5]).haller, [HIC, { ...HIC, kararlar: karara(2) }]);
      assert.deepEqual(malzemesiniBeklerIletisi(2, true), ['2 adet ürün serbest kalmadı: malzemesi karar beklerken sayılmış. Malzeme kabul edilince sayımını azaltıp yeniden girin; kabul yazılamıyorsa ürünün lotuna uygunsuzluk açın.']);
    });
    test('malzemesi bekleyenden çoksa fazlası onayla serbest kalır', () => {
      const cok = [...sira, bekler(10, 3), saglam(20, 3)];
      assert.deepEqual(dagit(cok, 10, false, [{}, { bekleyen: 8 }], undefined, [0, 5]).haller, [HIC, { ...HIC, kararlar: karara(3), malzemesiniBekler: 2 }]);
    });
    test('teslim alınmadan sayılanın yerinde görünen karşılığı da malzemesi bekliyorsa serbest kalmaz', () => {
      const teslimsiz = [bekler(10, 5), saglam(20, 5), saglam(30, 3)], sonra = [{}, { bekleyen: 5, acik: 3 }, { serbest: 3 }];
      for (const [malzemesiBekleyen, serbeste] of [[[], 3], [[0, 5, 5], 0]] as const) {
        assert.deepEqual(dagit(teslimsiz, 10, true, sonra, undefined, malzemesiBekleyen).haller[1], { ...HIC, kararlar: karara(2), serbeste });
      }
    });
  });
  test('kararı bekleyen, hesabın beklediğinden başka adımda duruyorsa orada karara bağlanır', () => {
    // Üç adımda hesap parçayı OP 30'da bekler; stokta biri OP 20'de kalmıştır.
    const s = [bekler(10, 3), saglam(20, 3), saglam(30, 3)];
    assert.deepEqual(dagit(s, 10, true, [{}, { bekleyen: 1 }, { bekleyen: 2 }]), { haller: [HIC, { ...HIC, kararlar: karara(1) }, { ...HIC, kararlar: karara(2) }], bulunamayan: 0 });
  });
  test('iletiler: adet, yer ve yapılacak söylenir; sıfır adet söylenmez', () => {
    assert.deepEqual([ilerideRedIletisi(0), reddiBulunamayanIletisi(0), baskaKarariBeklerIletisi(0, [10]), serbesttenRedIletileri({ ...HIC, urun: true, teslimler: [] })], [[], [], [], []]);
    assert.deepEqual(serbesttenRedIletileri({ serbestten: 1, yolda: 2, uygunsuzlukta: 1, urun: true, teslimler: ['TS-1', 'TS-2'] }), [
      '1 adet serbest üründen kırmızıya alındı.', '2 adet yolda (TS-1, TS-2); reddedildi, teslimi durdurun.', '1 adet uygunsuzlukta duruyor; reddedildi, uygunsuzluğu kapatırken serbest bırakmayın.',
    ]);
    assert.deepEqual(serbesttenRedIletileri({ ...HIC, serbestten: 0.4, urun: false, teslimler: [] }), ['1 adet serbest parçadan kırmızıya alındı.']);
    assert.deepEqual(baskaKarariBeklerIletisi(3, [30, 10]), ['3 adet başka adımın kararını da bekliyor (OP 10, OP 30); o karar verilince serbest olur.']);
    assert.ok(!BEKLEMEYEN_PARCA.startsWith(`${KALITE_KARARI}: ret`));
  });
});

describe('5401 ürün girişinin hâllere bölünmesi', () => {
  const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
  test('kusurlu miktar, giren ürünün adedine çevrilir; yuvarlamadan artan kırıntı adet değildir', () => {
    const bes = { giris: adet(5), miktar: adet(5) };
    assert.deepEqual([0, 1, 2, 5].map((n) => kusurluAdet(adet(n), bes)), [0, 1, 2, 5].map(adet));
    // Parça başına 0,333 kg: 5 ürün 1,667 kg ister, ikisi 0,667 kg'dır.
    const kilo = { giris: adet(5), miktar: 1667n };
    assert.deepEqual([666n, 667n, 668n, 669n].map((m) => kusurluAdet(m, kilo)), [2, 2, 2, 2].map(adet));
    assert.equal(kusurluAdet(3n, bes), 0n);
    // Bütün parçayı bulmayan kusurlu, bütün ürünü bekletir.
    assert.equal(kusurluAdet(700n, { giris: adet(2), miktar: adet(4) }), adet(1));
    // Girişten çoğu olamaz; miktarı ya da girişi olmayan kalemin kusurlusu da yoktur.
    assert.equal(kusurluAdet(adet(9), bes), adet(5));
    assert.deepEqual([kusurluAdet(adet(1), { giris: 0n, miktar: adet(1) }), kusurluAdet(adet(1), { giris: adet(1), miktar: 0n })], [0n, 0n]);
  });
  test('G40: bir ürüne iki parça giriyorsa her kusurlu parça ayrı ürüne düşer', () => {
    const iki = { giris: adet(5), miktar: adet(10), oran: { pay: 2, payda: 1 } };
    assert.deepEqual([1, 2, 3, 6].map((n) => kusurluAdet(adet(n), iki)), [1, 2, 3, 5].map(adet));
  });
  test('taşınanın bekleyeni ve kırmızısı ayrı girer, kalan sayımın hâlini alır', () => {
    const bol = (sayim: 'serbest' | 'sartli' | 'karar_bekliyor', taban: 'serbest' | 'sartli' | 'karar_bekliyor' | 'red', bekleyen: number, red: number) =>
      urunGirisleri(adet(5), { sayim, taban, bekleyen: adet(bekleyen), red: adet(red) }).map((g) => [g.kalite, Number(g.miktar) / 1000, g.ek]);
    assert.deepEqual(bol('serbest', 'serbest', 0, 0), [['serbest', 5, '']]);
    assert.deepEqual(bol('serbest', 'serbest', 2, 1), [['serbest', 2, ''], ['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER], ['red', 1, '']]);
    assert.deepEqual(bol('serbest', 'serbest', 5, 0), [['karar_bekliyor', 5, ONCEKI_KARARI_BEKLER]]);
    // Kırmızı ile bekleyen girişi aşarsa kırmızı öndedir.
    assert.deepEqual(bol('serbest', 'serbest', 4, 3), [['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER], ['red', 3, '']]);
    // Şartlı ve yan malzemenin hâli ürünün kalanınadır.
    assert.deepEqual(bol('serbest', 'sartli', 2, 0), [['sartli', 3, ''], ['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER]]);
    assert.deepEqual(bol('serbest', 'karar_bekliyor', 2, 1), [['karar_bekliyor', 4, MALZEMENIN_KARARINI_BEKLER], ['red', 1, '']]);
    assert.deepEqual(bol('serbest', 'red', 2, 1), [['red', 5, '']]);
    // Sayımın kendisi karar bekliyorsa: kendi kararı hepsine işler, kırmızısı baştan kırmızıdır.
    assert.deepEqual(bol('karar_bekliyor', 'karar_bekliyor', 2, 1), [['karar_bekliyor', 4, ''], ['red', 1, KARARINI_BEKLER]]);
    // 5574: şartlı kabul notu yalnız kırmızı girişte.
    assert.deepEqual(bol('sartli', 'sartli', 2, 1), [['sartli', 2, ''], ['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER], ['red', 1, SARTLI_KABUL_EDILDI]]);
  });
  test('üst işe yalnız serbest ve şartlı giren ayrılır', () => {
    assert.equal(serbestGiren(urunGirisleri(adet(5), { sayim: 'serbest', taban: 'sartli', bekleyen: adet(2), red: adet(1) })), adet(2));
    assert.equal(serbestGiren(urunGirisleri(adet(5), { sayim: 'karar_bekliyor', taban: 'karar_bekliyor', bekleyen: 0n, red: 0n })), 0n);
  });
  test('sayana kaç adedin önceki adımın kararını beklediği, kaçının orada reddedildiği söylenir; ikisi birlikte sayılanı aşmaz', () => {
    assert.deepEqual(oncekiKararIletileri(adet(5), { bekleyen: adet(2), red: adet(1) }), ['2 adet önceki adımın kararını bekliyor.', '1 adet önceki adımda reddedildi, kırmızı girdi.']);
    assert.deepEqual(oncekiKararIletileri(adet(3), { bekleyen: adet(2), red: adet(2) }), ['1 adet önceki adımın kararını bekliyor.', '2 adet önceki adımda reddedildi, kırmızı girdi.']);
    assert.deepEqual(oncekiKararIletileri(adet(5), { bekleyen: 0n, red: 0n }), []);
    // Reddedilmediği hâlde kırmızı ham maddeden sayılan ayrı söylenir; reddedilenden sonra, bekleyenden önce sığdırılır.
    assert.deepEqual(oncekiKararIletileri(adet(5), { bekleyen: adet(2), red: adet(1) }, adet(1)), [
      '2 adet önceki adımın kararını bekliyor.', '1 adet önceki adımda reddedildi, kırmızı girdi.', '1 adet reddedilmiş parçanın ham maddesinden sayıldı, kırmızı girdi.',
    ]);
    assert.deepEqual(oncekiKararIletileri(adet(3), { bekleyen: adet(2), red: adet(1) }, adet(4)), ['1 adet önceki adımda reddedildi, kırmızı girdi.', '2 adet reddedilmiş parçanın ham maddesinden sayıldı, kırmızı girdi.']);
  });
  test('girişin sonundaki notlar birbirine ve sayımın kendi beklemesine karışmaz', () => {
    const sonlar = [KARARINI_BEKLER, ONCEKI_KARARI_BEKLER, MALZEMENIN_KARARINI_BEKLER, SARTLI_KABUL_EDILDI];
    for (const a of sonlar) for (const b of sonlar) assert.equal(`Üretim sayımı · emir ORN${a}`.endsWith(b), a === b);
  });
  test('sayımın yalnız bir kısmı yansıyorsa önce önceki adımda sayılmış olanlar, onların da kusurlusu yansır', () => {
    const p = (hal: SayilanParca['hal'], adet: number, fazla = false): SayilanParca => ({ hal, adet, fazla });
    const karisik = [p('serbest', 3), p('bekleyen', 4), p('red', 2), p('serbest', 2, true), p('bekleyen', 1, true)];
    assert.deepEqual([12, 10, 9, 5, 1, 0].map((n) => yansiyanKusurlu(karisik, n)), [
      { bekleyen: 5, red: 2 }, { bekleyen: 5, red: 2 }, { bekleyen: 4, red: 2 }, { bekleyen: 3, red: 2 }, { bekleyen: 0, red: 1 }, { bekleyen: 0, red: 0 },
    ]);
    assert.deepEqual(yansiyanKusurlu([p('bekleyen', 0.5), p('serbest', 1.5)], 2), { bekleyen: 1, red: 0 });
    assert.deepEqual(yansiyanKusurlu([], 3), { bekleyen: 0, red: 0 });
  });
});

describe('5401 teslim alınmadan sayılan parça', () => {
  type Duran = { kaliteDurumu: 'karar_bekliyor' | 'red'; miktar: bigint };
  const bin = (n: number): bigint => BigInt(n) * 1000n;
  // Sonuç: [duran bekleyen, duran kırmızı, eksiye serbest, eksiye bekleyen, eksiye kırmızı].
  const pay = (eksik: number, serbest: number, [bekleyen, red]: readonly [number, number], beklenen: readonly [number, number] = [0, 0]): number[] => {
    const duran: Duran[] = [{ kaliteDurumu: 'karar_bekliyor', miktar: bin(bekleyen) }, { kaliteDurumu: 'red', miktar: bin(red) }];
    const s = teslimsizPay(bin(eksik), { serbest: bin(serbest), duran, beklenen: { bekleyen: bin(beklenen[0]), red: bin(beklenen[1]) } });
    const adedi = (l: readonly { miktar: bigint }[]): number => Number(l.reduce((t, x) => t + x.miktar, 0n)) / 1000;
    return [
      ...(['karar_bekliyor', 'red'] as const).map((k) => adedi(s.duran.filter((x) => x.kaliteDurumu === k))), ...(['serbest', 'karar_bekliyor', 'red'] as const).map((k) => adedi(s.eksi.filter((x) => x.kalite === k))),
    ];
  };
  test('G34: işin serbesti kadarı eksiye düşer, kalanı kararını bekleyen ve reddedilmiş parçanın durduğu yerden alınır', () => {
    assert.deepEqual(pay(5, 5, [4, 0]), [0, 0, 5, 0, 0]);
    assert.deepEqual(pay(7, 5, [4, 0]), [2, 0, 5, 0, 0]);
    assert.deepEqual(pay(2, 0, [2, 0]), [2, 0, 0, 0, 0]);
    assert.deepEqual(pay(6, 1, [3, 4]), [3, 2, 1, 0, 0]);
  });
  test('serbestin karşılamadığı eski eksi, duranın sayılmış kadarıdır; ikinci kez alınmaz', () => {
    assert.deepEqual(pay(3, -2, [3, 0], [3, 0]), [1, 0, 0, 2, 0]);
    assert.deepEqual(pay(3, -5, [3, 0]), [0, 0, 3, 0, 0]);
  });
  test('duran yoksa (yolda) hâlini hesap söyler; önceki adımda sayılmamış fazla serbesttir', () => {
    assert.deepEqual(pay(3, 0, [1, 0], [3, 0]), [1, 0, 0, 2, 0]);
    assert.deepEqual(pay(5, 0, [0, 0], [2, 1]), [0, 0, 2, 2, 1]);
    assert.deepEqual(pay(4, 0, [0, 0]), [0, 0, 4, 0, 0]);
  });
  test('rastgele: toplam korunur; serbest yazılan, işin serbestiyle hesabın kusurlu bilmediğini aşmaz', () => {
    let x = 20260528;
    const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
    for (let i = 0; i < 4000; i += 1) {
      const eksik = 1 + zar(9), serbest = zar(9) - 3, duran = [zar(5), zar(5)] as const, bekleyen = zar(eksik + 1), red = zar(eksik - bekleyen + 1);
      const [db, dr, es, eb, er] = pay(eksik, serbest, duran, [bekleyen, red]) as [number, number, number, number, number];
      assert.equal(db + dr + es + eb + er, eksik);
      assert.ok(db <= duran[0] && dr <= duran[1] && db + dr <= Math.max(0, duran[0] + duran[1] + Math.min(serbest, 0)));
      assert.ok(es <= Math.max(0, serbest) + (eksik - bekleyen - red), JSON.stringify({ eksik, serbest, duran, bekleyen, red, es }));
    }
  });
});

describe('5401 azaltılan sayımın girdisi bugünkü kararıyla döner', () => {
  type Cikis = { kaliteDurumu: KaliteDurumu; miktar: string };
  const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
  const cikis = (kaliteDurumu: KaliteDurumu, n: number): Cikis => ({ kaliteDurumu, miktar: String(n) });
  const haller = (serbest: number, bekleyen: number, red: number, gec: Partial<DonenHaller['gec']> = {}): DonenHaller => ({ serbest, bekleyen, red, gec: { serbest: false, red: false, ...gec } });
  const don = (cikislar: Cikis[], istenen: number, h: DonenHaller, eksiden = 0) =>
    donenPaylari(cikislar, adet(istenen), h, adet(eksiden)).map((x) => [x.cikis.kaliteDurumu, Number(x.miktar) / 1000, ...x.paylar.map((p) => `${p.kalite} ${String(Number(p.miktar) / 1000)}`)]);
  const KARISIK = [cikis('karar_bekliyor', 2), cikis('serbest', 3)];
  test('karar beklerken çıkmış parça sonradan verilen kararı alır; serbest çıkmış olan serbest döner', () => {
    assert.deepEqual(don(KARISIK, 5, haller(3, 2, 0)), [['karar_bekliyor', 2, 'karar_bekliyor 2'], ['serbest', 3, 'serbest 3']]);
    assert.deepEqual(don(KARISIK, 5, haller(5, 0, 0, { serbest: true })), [['karar_bekliyor', 2, 'serbest 2'], ['serbest', 3, 'serbest 3']]);
    assert.deepEqual(don(KARISIK, 5, haller(3, 0, 2, { red: true })), [['karar_bekliyor', 2, 'red 2'], ['serbest', 3, 'serbest 3']]);
  });
  test('bir kısmı dönünce önce kendi hâlinde çıkmış olandan', () => {
    assert.deepEqual(don(KARISIK, 2, haller(2, 0, 0, { serbest: true })), [['serbest', 2, 'serbest 2']]);
    assert.deepEqual(don(KARISIK, 1, haller(0, 0, 1, { red: true })), [['karar_bekliyor', 1, 'red 1']]);
    assert.deepEqual(don([cikis('red', 1), ...KARISIK], 2, haller(0, 0, 2, { red: true })), [['red', 1, 'red 1'], ['karar_bekliyor', 1, 'red 1']]);
  });
  test('sonradan verilmiş karar yoksa parça malzemesinin kararını bekliyordur, serbest dönmez', () => {
    assert.deepEqual(don(KARISIK, 5, haller(5, 0, 0)), [['karar_bekliyor', 2, 'karar_bekliyor 2'], ['serbest', 3, 'serbest 3']]);
    assert.deepEqual(don([cikis('karar_bekliyor', 2)], 2, haller(0, 0, 2)), [['karar_bekliyor', 2, 'karar_bekliyor 2']]);
  });
  test('teslim alınmadan sayılmış pay serbestten düşer; hâli bilinmeyen dağıtılmaz', () => {
    assert.deepEqual(don(KARISIK, 5, haller(3, 2, 0), 3), [['karar_bekliyor', 2, 'karar_bekliyor 2']]);
    assert.deepEqual(don(KARISIK, 5, haller(0, 0, 0)), []);
  });
  test('yuvarlanan miktarın kırıntısı başka hâldeki çıkışa taşmaz', () => {
    // 7 parçadan 100 kg: 3 serbest 4 bekleyen. Çıkışlar 42.857 ve 57.143.
    const c = [cikis('serbest', 42.857), cikis('karar_bekliyor', 57.143)];
    assert.deepEqual(don(c, 100, haller(3, 0, 4, { red: true })), [['serbest', 42.857, 'serbest 42.857'], ['karar_bekliyor', 57.143, 'red 57.143']]);
  });
  test('rastgele: toplam korunur, çıkışın adedi aşılmaz, karar beklemeyen çıkışın kalitesi değişmez', () => {
    let x = 20260112;
    const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
    const KALITELER: KaliteDurumu[] = ['serbest', 'sartli', 'karar_bekliyor', 'red'];
    for (let i = 0; i < 4000; i += 1) {
      const cikislar = Array.from({ length: 1 + zar(5) }, () => cikis(KALITELER[zar(4)]!, 1 + zar(6))), toplam = cikislar.reduce((t, c) => t + Number(c.miktar), 0);
      const h = haller(zar(5), zar(4), zar(4), { serbest: zar(2) === 0, red: zar(2) === 0 }), istenen = 1 + zar(toplam), eksiden = h.serbest + h.bekleyen + h.red === 0 ? 0 : zar(1 + Math.floor(Number(donenMiktari(adet(istenen), h).serbest) / 1000));
      const sonuc = donenPaylari(cikislar, adet(istenen), h, adet(eksiden));
      assert.equal(sonuc.reduce((t, s) => t + s.miktar, 0n), h.serbest + h.bekleyen + h.red === 0 ? 0n : adet(istenen - eksiden));
      for (const s of sonuc) {
        assert.ok(s.miktar <= adet(Number(s.cikis.miktar)));
        assert.equal(s.paylar.reduce((t, p) => t + p.miktar, 0n), s.miktar);
        for (const p of s.paylar) {
          assert.ok(p.kalite === s.cikis.kaliteDurumu || (s.cikis.kaliteDurumu === 'karar_bekliyor' && ((p.kalite === 'serbest' && h.gec.serbest) || (p.kalite === 'red' && h.gec.red))));
        }
      }
    }
  });
  test('dönenin tamamı bu değilse önce reddedilmiş, sonra bekleyen dönmüş sayılır; bütünü bilinmiyorsa oranla bölünür', () => {
    const bol = (istenen: number, h: DonenHaller) => { const m = donenMiktari(adet(istenen), h); return [m.serbest, m.bekleyen, m.red].map((x) => Number(x) / 1000); };
    const altisi = { ...haller(3, 2, 1, { serbest: true, red: true }), miktar: adet(6) };
    assert.deepEqual(bol(6, altisi), [3, 2, 1]);
    assert.deepEqual(bol(4, altisi), [1, 2, 1]);
    assert.deepEqual(bol(2, altisi), [0, 1, 1]);
    assert.deepEqual(bol(3, haller(3, 2, 1)), [1.5, 1, 0.5]);
    // 7 parçadan 100 kg, 3'ü bekler: yuvarlama farkı eksik dönmüş saymaz.
    assert.deepEqual(bol(99.998, { ...haller(4, 3, 0), miktar: adet(100) }), [57.142, 42.856, 0]);
  });
  describe('5611 dönenin hesapta karşılığı olmayanı', () => {
    const GEC = { serbest: true, red: true }, besi = { ...haller(3, 0, 2, GEC), miktar: adet(5) };
    const bol = (istenen: number, h: DonenHaller) => { const m = donenMiktari(adet(istenen), h); return [m.serbest, m.bekleyen, m.red].map((x) => Number(x) / 1000); };
    test('oranla bölünmez: bilinen kadarı hâliyle, ötekisi yazıldığı gibi döner', () => {
      assert.deepEqual(bol(8, besi), [6, 0, 2]);
      assert.deepEqual(don([cikis('serbest', 3), cikis('red', 4), cikis('serbest', 3)], 8, besi), [['serbest', 3, 'serbest 3'], ['red', 2, 'red 2'], ['serbest', 3, 'serbest 3']]);
      assert.deepEqual(don([cikis('red', 8)], 8, besi), [['red', 8, 'red 8']], 'kırmızı çıkan serbest dönmez');
    });
    test('karar beklerken çıkmışsa bekler döner; bilinenin kararı ona geçmez', () => {
      assert.deepEqual(don([cikis('karar_bekliyor', 8)], 8, besi), [['karar_bekliyor', 8, 'serbest 3', 'red 2', 'karar_bekliyor 3']]);
      const f = beklerDonenler(adet(8), besi);
      assert.deepEqual(f([{ kalite: 'karar_bekliyor', miktar: adet(8) }]).map((x) => [x.kalite, Number(x.miktar) / 1000]), [['karar_bekliyor', 3], ['serbest', 5]]);
      const g = beklerDonenler(adet(8), besi), bekler4 = [{ kalite: 'karar_bekliyor' as const, miktar: adet(4) }];
      assert.deepEqual([g(bekler4), g(bekler4)].map((l) => l.map((x) => `${x.kalite} ${String(Number(x.miktar) / 1000)}`)), [['karar_bekliyor 3', 'serbest 1'], ['serbest 4']], 'çok satırda bir kez sayılır');
    });
    test('işte bekleyecek karar kalmadıysa bekler çıkmış olan serbest döner; karar ilerideyken verilmediyse çıktığı gibi', () => {
      const bitti = { ...besi, kararBitti: true as const }, erken = { ...bitti, gec: { serbest: false, red: false } };
      const cevir = (h: DonenHaller) => beklerDonenler(adet(8), h)([{ kalite: 'karar_bekliyor', miktar: adet(8) }]).map((x) => `${x.kalite} ${String(Number(x.miktar) / 1000)}`);
      assert.deepEqual(don([cikis('karar_bekliyor', 8)], 8, bitti), [['karar_bekliyor', 8, 'serbest 6', 'red 2']]);
      assert.deepEqual(cevir(bitti), ['serbest 8']);
      assert.deepEqual(don([cikis('karar_bekliyor', 8)], 8, erken), [['karar_bekliyor', 8, 'karar_bekliyor 8']]);
      assert.deepEqual(cevir(erken), ['karar_bekliyor 8']);
      assert.deepEqual(don([cikis('red', 8)], 8, bitti), [['red', 8, 'red 8']], 'kırmızı çıkan serbest dönmez');
    });
    test('eksiden dönen, önce hesapta olmayandır', () => {
      assert.deepEqual(don([cikis('serbest', 3), cikis('red', 2)], 8, besi, 3), [['serbest', 3, 'serbest 3'], ['red', 2, 'red 2']]);
      assert.deepEqual(don([cikis('serbest', 6), cikis('red', 2)], 8, besi, 4), [['serbest', 2, 'serbest 2'], ['red', 2, 'red 2']]);
    });
    test('yuvarlama farkı hesap dışı sayılmaz', () => {
      assert.deepEqual(bol(100, { ...haller(4, 3, 0), miktar: adet(99.998) }), [57.143, 42.857, 0]);
      // Kırıntı sınırı 0,005: o kadarı yuvarlamadır, bir binde fazlası hesap dışıdır.
      assert.deepEqual(bol(8, { ...besi, miktar: adet(7.995) }), [4.8, 0, 3.2]);
      assert.deepEqual(bol(8, { ...besi, miktar: adet(7.994) }), [4.803, 0, 3.197]);
    });
  });
  describe('5487 dönen, parçanın ham maddesiyken', () => {
    const ham = (serbest: number, red: number, ek: Partial<DonenHaller> = {}): DonenHaller => ({ ...haller(serbest, 0, red), ham: true, ...ek });
    const cevir = (miktar: number, h: DonenHaller, ...satirlar: [KaliteDurumu, number][][]) => {
      const f = kirmiziDonenler(adet(miktar), h);
      return satirlar.map((l) => f(l.map(([kalite, n]) => ({ kalite, miktar: adet(n) }))).map((x) => `${x.kalite} ${String(Number(x.miktar) / 1000)}`));
    };
    test('reddedilmiş parçanınki sağlam çıkmış olsa da kırmızı döner; önce kırmızı çıkandan', () => {
      assert.deepEqual(don([cikis('serbest', 20)], 20, ham(16, 4)), [['serbest', 20, 'serbest 16', 'red 4']]);
      assert.deepEqual(don([cikis('red', 3), cikis('serbest', 17)], 5, ham(1, 4)), [['red', 3, 'red 3'], ['serbest', 2, 'serbest 1', 'red 1']]);
      assert.deepEqual(don([cikis('serbest', 20)], 20, haller(16, 0, 4)), [['serbest', 20, 'serbest 20']], 'ham madde değilse yazıldığı gibi');
    });
    test('sağlam parçanınki yeniden sayılmış kırmızıdan değil sağlam çıkandan döner', () => {
      assert.deepEqual(don([cikis('red', 4), cikis('serbest', 16)], 7, ham(7, 0)), [['serbest', 7, 'serbest 7']]);
    });
    test('bir bölümü elle verilenden karşılanmışsa reddedilen bütün parça olarak döner', () => {
      assert.deepEqual(don([cikis('serbest', 25)], 25, ham(31, 4, { miktar: adet(35) })), [['serbest', 25, 'serbest 21', 'red 4']]);
    });
    test('sağlam ham maddeden doğrudan kırmızı çevrilmiş parça, reddedildiği kadar kırmızı döner', () => {
      assert.deepEqual(cevir(20, ham(16, 4), [['serbest', 4]]), [['red 4']]);
      assert.deepEqual(cevir(20, ham(16, 4), [['serbest', 20]]), [['red 4', 'serbest 16']], 'yan malzemesi yüzünden hepsi kırmızı girmiş');
      assert.deepEqual(cevir(7, ham(0, 7), [['serbest', 3], ['red', 4]]), [['red 3', 'red 4']]);
      assert.deepEqual(cevir(8, ham(4, 4), [['sartli', 3]], [['serbest', 5]]), [['red 3'], ['red 1', 'serbest 4']], 'birden çok satır');
      assert.deepEqual(cevir(7, ham(4, 3), [['red', 4], ['serbest', 3]]), [['red 4', 'red 3']], 'ham maddesi baştan kırmızı olan, reddedilenin yerine sayılmaz');
      assert.deepEqual([cevir(20, ham(20, 0), [['serbest', 4]]), cevir(20, haller(16, 0, 4), [['serbest', 4]])], [[['serbest 4']], [['serbest 4']]]);
    });
    test('yuvarlanan miktarın kırıntısı ayrı satır olmaz', () => {
      assert.deepEqual(cevir(6.66, ham(16, 4), [['serbest', 1.334]]), [['red 1.334']]);
    });
  });
  describe('adımda bekleyen parça önceki adıma dönerken', () => {
    type Yazilan = [KaliteDurumu, number];
    const cevir = (miktar: number, h: DonenHaller, ...satirlar: Yazilan[][]) => {
      const f = beklerDonenler(adet(miktar), h);
      return satirlar.map((l) => f(l.map(([kalite, n]) => ({ kalite, miktar: adet(n) }))).map((x) => `${x.kalite} ${String(Number(x.miktar) / 1000)}`));
    };
    test('önceki adımın kararı sonradan verilmişse bekler yazılan serbest döner', () => {
      assert.deepEqual(cevir(5, haller(5, 0, 0, { serbest: true }), [['karar_bekliyor', 5]]), [['serbest 5']]);
      assert.deepEqual(cevir(5, haller(3, 2, 0, { serbest: true }), [['karar_bekliyor', 5]]), [['karar_bekliyor 2', 'serbest 3']]);
      // Bekler yazılmışken serbest dönenin kararı ayrıca yazılır; serbest yazılmış olanınki yazılmaz.
      assert.deepEqual(beklerDonenler(adet(5), haller(3, 2, 0, { serbest: true }))([{ kalite: 'serbest', miktar: adet(1) }, { kalite: 'karar_bekliyor', miktar: adet(4) }]), [
        { kalite: 'serbest', miktar: adet(1) }, { kalite: 'karar_bekliyor', miktar: adet(2) }, { kalite: 'serbest', miktar: adet(2), onaylanan: true },
      ]);
      // Birden çok satırda bekleyen sırayla dolar.
      assert.deepEqual(cevir(5, haller(3, 2, 0, { serbest: true }), [['karar_bekliyor', 1]], [['serbest', 1], ['karar_bekliyor', 3]]), [['karar_bekliyor 1'], ['serbest 1', 'karar_bekliyor 1', 'serbest 2']]);
    });
    test('sonradan karar verilmemişse yazılan bekler kalır, malzemesinin kararını bekliyor olabilir', () => {
      assert.deepEqual(cevir(5, haller(5, 0, 0), [['karar_bekliyor', 5]]), [['karar_bekliyor 5']]);
    });
    test('önceki adımın kararını bekleyen, serbest yazılmış parçanın yerine de bekler döner', () => {
      assert.deepEqual(cevir(3, haller(1, 2, 0), [['serbest', 3]]), [['serbest 1', 'karar_bekliyor 2']]);
      assert.deepEqual(cevir(3, haller(1, 2, 0), [['serbest', 1]], [['sartli', 1], ['karar_bekliyor', 1]]), [['karar_bekliyor 1'], ['sartli 1', 'karar_bekliyor 1']]);
    });
    test('yuvarlanan miktarın kırıntısı ayrı satır olmaz', () => {
      assert.deepEqual(cevir(100, haller(4, 3, 0, { serbest: true }), [['serbest', 57.142], ['karar_bekliyor', 42.858]]), [['serbest 57.142', 'karar_bekliyor 42.858']]);
    });
    test('rastgele: toplam korunur; bekler dönen, sonradan karar varsa hesabın dediği kadardır, yoksa ondan ve yazılandan az değildir', () => {
      let x = 20260731;
      const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
      const bekleyeni = (l: readonly { kalite: KaliteDurumu; miktar: bigint }[]): bigint => l.reduce((t, y) => (y.kalite === 'karar_bekliyor' ? t + y.miktar : t), 0n);
      for (let i = 0; i < 3000; i += 1) {
        const satirlar = Array.from({ length: 1 + zar(3) }, () => Array.from({ length: 1 + zar(3) }, () => ({ kalite: (['serbest', 'sartli', 'karar_bekliyor'] as const)[zar(3)]!, miktar: adet(1 + zar(4)) })));
        const toplam = satirlar.flat().reduce((t, y) => t + y.miktar, 0n), n = Number(toplam) / 1000, bekleyen = zar(n + 1), h = haller(n - bekleyen, bekleyen, 0, { serbest: zar(3) > 0 });
        const f = beklerDonenler(toplam, h), sonuc = satirlar.map((l) => f(l)), hesapta = adet(bekleyen), yazilan = bekleyeni(satirlar.flat()), donen = bekleyeni(sonuc.flat());
        sonuc.forEach((l, k) => { assert.equal(l.reduce((t, y) => t + y.miktar, 0n), satirlar[k]!.reduce((t, y) => t + y.miktar, 0n)); });
        if (h.gec.serbest) assert.equal(donen, hesapta);
        else assert.ok(donen >= hesapta && donen >= yazilan, JSON.stringify({ hesapta: String(hesapta), yazilan: String(yazilan), donen: String(donen) }));
      }
    });
  });
  test('açık eksiyi serbest kapatan bölüm düşülünce kalan yazıldığı hâldedir; önce serbest yazılmış olan kapatır', () => {
    const yazilan = [{ kalite: 'karar_bekliyor', miktar: 2000n }, { kalite: 'serbest', miktar: 1000n }] as const;
    const kalan = (n: bigint): string => serbestiAyir(yazilan, n).map((x) => `${x.kalite} ${String(x.miktar)}`).sort().join(', ');
    assert.deepEqual([0n, 500n, 1000n, 2500n, 3000n].map(kalan), ['karar_bekliyor 2000, serbest 1000', 'karar_bekliyor 2000, serbest 500', 'karar_bekliyor 2000', 'karar_bekliyor 500', '']);
  });
  test('azaltılan ürün önce kendi kalitesiyle girilmiş girişten, sonra kararını almış olandan düşer', () => {
    const girisler = [['red', false], ['karar_bekliyor', true], ['karar_bekliyor', false], ['sartli', false], ['serbest', false]] as const;
    const sira = (q: KaliteDurumu): string => girisler.toSorted(([a, x], [b, y]) => girisUzakligi(q, a, x) - girisUzakligi(q, b, y)).map(([k, geldi]) => (geldi ? 'bekleyen şartlı' : k)).join(', ');
    assert.equal(sira('serbest'), 'serbest, karar_bekliyor, bekleyen şartlı, sartli, red');
    assert.equal(sira('sartli'), 'sartli, bekleyen şartlı, karar_bekliyor, serbest, red');
    assert.equal(sira('karar_bekliyor'), 'bekleyen şartlı, karar_bekliyor, serbest, sartli, red');
    assert.equal(sira('red'), 'red, bekleyen şartlı, karar_bekliyor, serbest, sartli');
  });
  test('kalan girişin notu korunur', () => {
    for (const ek of [ONCEKI_KARARI_BEKLER, MALZEMENIN_KARARINI_BEKLER, KARARINI_BEKLER, SARTLI_KABUL_EDILDI]) assert.equal(girisinEki(`Üretim sayımı · emir ORN${ek}`), ek);
    assert.deepEqual([girisinEki('Üretim sayımı · emir ORN'), girisinEki(null)], ['', '']);
  });
});

// Parça parça tutulan stok: her parça hangi kararı beklediğini bilir. Stok yalnız kaliteyi görür (0 serbest, 1 bekleyen, 2 red); hesap ve dağıtım,
// kararlardan sonra her adımda aynı adetleri vermelidir.
interface Parca { yer: number | null; teslim: boolean; yas: number; bekler: number[]; red: boolean; stok: number; tekKalite: boolean }
interface Kip { acik: 1 | 2; teslim: 'serbest' | 'hepsi'; eski?: true }
function yurut(tohum: number, kip: Kip): { karar: number } {
  let x = tohum >>> 0, zaman = 0, kararlar = 0;
  const zar = (n: number): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor((x / 2 ** 32) * n); };
  const adimlar = [10, 20, 30, 40].slice(0, 2 + zar(3)), son = adimlar.at(-1)!, satirlar: Satir[] = [], yapilan: string[] = [], hurda: { p: Parca; a: number; once: number }[] = [];
  let parcalar: Parca[] = [];
  const duran = (a: number): Parca[] => parcalar.filter((p) => p.yer === a);
  const hal = (p: Parca): number => (p.red ? 2 : p.bekler.length > 0 ? 1 : 0);
  const acik = (): number[] => adimlar.filter((a) => parcalar.some((p) => p.bekler.includes(a)));
  // Aynı görünen parçalardan hangisinin alındığı bilinmez; hesabın sırası.
  const sira = (p: Parca): number[] => [hal(p), Math.min(99, ...p.bekler), -p.bekler.length, p.yas];
  const sirala = (l: readonly Parca[], anahtar: (p: Parca) => number[]): Parca[] =>
    l.map((p) => ({ p, a: anahtar(p) })).sort((a, b) => a.a.reduce((f, v, i) => (f !== 0 ? f : v - b.a[i]!), 0)).map((o) => o.p);
  // Sonraki adım önce teslim aldığından, orada önce serbesti alır.
  const al = (a: number, n: number): Parca[] => sirala(duran(a), (p) => [p.teslim ? 0 : 1, p.stok === 0 ? 0 : 1, ...sira(p)]).slice(0, n);
  const say = (a: number, f: (p: Parca) => number): string => [0, 1, 2].map((h) => duran(a).filter((p) => f(p) === h).length).join(',');
  const iz = (): string => `tohum ${tohum}: ${yapilan.join(' ')}`;

  const kararVer = (a: number, red: boolean): void => {
    const bekleyenler = parcalar.filter((p) => p.bekler.includes(a)), g = new AdimGecisi(duz(...adimlar), satirlar), izlenen = g.adimlar();
    const stoklar = izlenen.map((s): StoktakiPay => {
      const n = (h: number): number => duran(s).filter((p) => p.stok === h).length;
      return { ...BOS, serbest: n(0), bekleyen: n(1), red: n(2), tekKalitede: duran(s).filter((p) => p.tekKalite).length };
    });
    g.uzlastir(izlenen.map((s, i) => ({ adimlar: [s], ...stoktaDuran(stoklar[i]!) })));
    const oku = () => izlenen.map((s) => g.yerler().filter((y) => y.adim === s));
    const once = oku();
    g.kararVer(a, red);
    const sonra = oku(), { haller, bulunamayan } = kararDagilimi(izlenen.map((_, i) => ({ once: once[i]!, sonra: sonra[i]!, stok: stoklar[i]!, malzemesiBekleyen: 0, ilerideBekleyen: 0 })), { ret: red, birebir: true, kalanKarar: g.kalanKarar() });
    for (const p of bekleyenler) { p.bekler = p.bekler.filter((b) => b !== a); p.red ||= red; }
    // Çevrilen adet, satırda gerçekten bu karara bağlı olandan başlar.
    haller.forEach((h, i) => {
      const cevir = (n: number, kaynak: number, hedef: number): void => { for (const p of sirala(duran(izlenen[i]!).filter((q) => q.stok === kaynak), (q) => [hal(q) === hedef ? 0 : 1, bekleyenler.includes(q) ? 0 : 1]).slice(0, n)) p.stok = hedef; };
      cevir(h.kararlar.reduce((t, k) => t + k.adet, 0), 1, red ? 2 : 0);
      cevir(h.serbeste, 1, 0);
      cevir(h.serbestten, 0, 2);
      cevir(h.kuskulu, 1, 2);
    });
    satirlar.push(...verilen(a, bekleyenler.length, red));
    yapilan.push(`${a}:${red ? 'ret' : 'onay'}`);
    kararlar += 1;
    assert.equal(bulunamayan, 0, iz());
    // Kararını bekleyenlerden hangisinin teslim edildiğini kayıt söylemez: iki karar açıkken yalnız adedi bilinir.
    if ((kip.acik === 1 && kip.eski === undefined) || kip.teslim === 'serbest') for (const s of adimlar) assert.equal(say(s, (p) => p.stok), say(s, hal), `${iz()} adım ${s}`);
    // Bekleyecek karar kalmadıysa bekler duran parça da kalmaz.
    if (acik().length === 0) assert.ok(parcalar.every((p) => p.yer === null || p.stok !== 1), iz());
  };

  for (let i = 0; i < 17; i += 1) {
    const ix = zar(adimlar.length), a = adimlar[ix]!, once = adimlar[ix - 1], is = zar(14);
    if (is < 6) {
      const enCok = once === undefined ? 5 : duran(once).length;
      if (enCok === 0) continue;
      const n = 1 + zar(enCok), bekleyenAdimlar = acik(), bekle = bekleyenAdimlar.includes(a) || (zar(2) === 0 && bekleyenAdimlar.length < kip.acik);
      if (once === undefined) parcalar = [...parcalar, ...Array.from({ length: n }, (): Parca => ({ yer: null, teslim: false, yas: 0, bekler: [], red: false, stok: 0, tekKalite: false }))];
      const l = once === undefined ? parcalar.slice(-n) : al(once, n);
      zaman += 1;
      for (const p of l) Object.assign(p, { yer: a, teslim: false, yas: zaman, bekler: bekle ? [...p.bekler, a] : p.bekler, stok: bekle && p.stok === 0 ? 1 : p.stok });
      // Eski ürün girişi: aynı sayımın sağlamı da ötekilerle bekler yazılır.
      if (kip.eski === true && a === son && !bekle && l.some((p) => p.stok === 1) && l.every((p) => p.stok < 2)) for (const p of l) { p.stok = 1; p.tekKalite = true; }
      satirlar.push(bekle ? bekler(a, n) : saglam(a, n));
      yapilan.push(`${a}:${bekle ? '?' : '+'}${n}`);
    } else if (is < 9) {
      const kalite = kip.teslim === 'serbest' ? 0 : zar(3), l = sirala(duran(a).filter((p) => !p.teslim && p.stok === kalite), sira);
      if (a === son || l.length === 0) continue;
      const giden = l.slice(0, 1 + zar(l.length));
      for (const p of giden) p.teslim = true;
      yapilan.push(`${a}:teslim${giden.length}/${kalite}`);
    } else if (is < 11) {
      if (acik().includes(a)) kararVer(a, zar(2) === 0);
    } else if (is === 12) {
      const geri = hurda.pop();
      if (geri === undefined) continue;
      Object.assign(geri.p, { yer: geri.once, stok: hal(geri.p) });
      satirlar.push(satir(geri.a, 'hurda', -1));
      yapilan.push(`${geri.a}:hurda-1`);
    } else if (once !== undefined && duran(once).length > 0) {
      const p = al(once, 1)[0]!;
      hurda.push({ p, a, once });
      p.yer = null;
      satirlar.push(satir(a, 'hurda', 1));
      yapilan.push(`${a}:hurda`);
    }
  }
  for (const a of acik()) kararVer(a, zar(2) === 0);
  return { karar: kararlar };
}
describe('5401 kararın dağıtımı: parça parça tutulan stokla karşılaştırma', () => {
  const kos = (kip: Kip, enAz: number): void => {
    let karar = 0;
    for (let tohum = 1; tohum <= 3000; tohum += 1) karar += yurut(tohum, kip).karar;
    assert.ok(karar >= enAz, `${karar} karar`);
  };
  test('tek açık kararda parça nasıl teslim edilmiş olursa olsun her adımın adedi aynıdır', () => { kos({ acik: 1, teslim: 'hepsi' }, 3000); });
  test('iki açık kararda serbest parça teslim edilmişse her adımın adedi aynıdır', () => { kos({ acik: 2, teslim: 'serbest' }, 4000); });
  test('iki açık kararda bekleyen parça seçilerek teslim edilmişse de son karardan sonra bekleyen kalmaz', () => { kos({ acik: 2, teslim: 'hepsi' }, 4000); });
  test('eski tek kalitede ürün girişlerinde bekleyen kalmaz', () => { kos({ acik: 1, teslim: 'hepsi', eski: true }, 3000); });
  describe('5612 ara hâlden eksiye yazılmış geçiş', () => {
    const gecen = (net: number, serbest: number, bekleyen: number, red: number): number[] => {
      const g = gecenKusurlu({ net: BigInt(net), serbest: BigInt(serbest), bekleyen: BigInt(bekleyen), red: BigInt(red) });
      return [Number(g.bekleyen), Number(g.red)];
    };
    test('hâlin eksiği tamamlandıysa eksi serbest kadar kırmızı ya da bekleyen geçmiştir', () => {
      assert.deepEqual([gecen(0, -3, 0, 3), gecen(2, -1, 0, 3), gecen(0, -3, 3, 0)], [[0, 3], [0, 1], [3, 0]]);
    });
    test('net eksideyken ve serbest eksi değilken geçen yoktur', () => {
      assert.deepEqual([gecen(-1, -4, 0, 3), gecen(3, 0, 0, 3), gecen(5, 2, 1, 2)], [[0, 0], [0, 0], [0, 0]]);
    });
    test('ikisi de geçmiş olabilirse kırmızılığı kesin olan kırmızı, kalanı bekler geçer', () => {
      assert.deepEqual([gecen(3, -3, 3, 3), gecen(1, -5, 3, 3), gecen(0, -6, 3, 3)], [[3, 0], [3, 2], [3, 3]]);
    });
  });
});

describe('5533, 5536, 5538 şartlı kabul edilmiş parça', () => {
  const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
  const say = (n: bigint): number => Number(n) / 1000;
  const bol = (giris: number, sayim: KaliteDurumu, taban: KaliteDurumu, k: { bekleyen?: number; red?: number; sartli?: number; bekleyenSartli?: number }) =>
    urunGirisleri(adet(giris), { sayim, taban, bekleyen: adet(k.bekleyen ?? 0), red: adet(k.red ?? 0), sartli: adet(k.sartli ?? 0), bekleyenSartli: adet(k.bekleyenSartli ?? 0) }).map((g) => [g.kalite, say(g.miktar), g.ek]);
  test('şartlısı ayrı girer, sağlamı serbest kalır; ürün sayımı aşmaz', () => {
    assert.deepEqual(bol(8, 'serbest', 'serbest', { sartli: 1 }), [['serbest', 7, ''], ['sartli', 1, '']]);
    assert.deepEqual(bol(9, 'serbest', 'serbest', { sartli: 2, bekleyen: 2, red: 1 }), [['serbest', 4, ''], ['sartli', 2, ''], ['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER], ['red', 1, '']]);
    assert.deepEqual(bol(3, 'serbest', 'serbest', { sartli: 9 }), [['sartli', 3, '']]);
    // Yan malzemenin şartı, kararı ve reddi bütün üründedir.
    assert.deepEqual(bol(5, 'serbest', 'sartli', { sartli: 1 }), [['sartli', 5, '']]);
    assert.deepEqual(bol(5, 'serbest', 'karar_bekliyor', { sartli: 1 }), [['karar_bekliyor', 5, MALZEMENIN_KARARINI_BEKLER]]);
    assert.deepEqual(bol(5, 'serbest', 'red', { sartli: 1 }), [['red', 5, '']]);
  });
  test('kararını beklerken giren ürünün şartlısı işaretlenir; yeniden girerken işaretini korur', () => {
    assert.deepEqual(bol(3, 'karar_bekliyor', 'karar_bekliyor', { sartli: 2 }), [['karar_bekliyor', 1, ''], ['karar_bekliyor', 2, SARTLI_GELDI]]);
    const girisler = bol(5, 'serbest', 'serbest', { bekleyen: 3, bekleyenSartli: 1, sartli: 1 });
    assert.deepEqual(girisler, [['serbest', 1, ''], ['sartli', 1, ''], ['karar_bekliyor', 2, ONCEKI_KARARI_BEKLER], ['karar_bekliyor', 1, `${SARTLI_GELDI}${ONCEKI_KARARI_BEKLER}`]]);
    for (const [, , ek] of [...girisler, ['', 0, SARTLI_GELDI]]) assert.equal(girisinEki(`Üretim sayımı · emir ORN-1${String(ek)}`), ek);
  });
  test('üst işe ayrılan, şartlıyla birlikte sayılır', () => {
    assert.equal(serbestGiren(urunGirisleri(adet(9), { sayim: 'serbest', taban: 'serbest', bekleyen: 0n, red: 0n, sartli: adet(2) })), adet(9));
  });
  test('azaltılan üründen dönen: kalan üründe görünen şartlı çıkmış kalır, artanı şartlı döner', () => {
    const don = (donen: number, cekilen: number, sartli: number, urun: number, sartliUrun: number, oran = 1): number =>
      say(sartliDonen(adet(donen), { cekilen: adet(cekilen), sartli: adet(sartli), bekleyen: 0n, bekleyenSartli: 0n, urun: adet(urun), sartliUrun: adet(sartliUrun) }, { giris: adet(9), miktar: adet(9 * oran), oran: { pay: oran, payda: 1 } }).miktar);
    assert.deepEqual([don(1, 9, 2, 8, 2), don(1, 9, 2, 8, 1), don(9, 9, 2, 0, 0), don(4, 9, 2, 5, 0), don(8, 9, 2, 1, 1)], [0, 1, 2, 2, 1]);
    // Bir ürüne iki parça: üründe kalan 1 şartlı ürün, 1 şartlı parçayı tutar.
    assert.deepEqual([don(2, 18, 2, 8, 1, 2), don(2, 18, 2, 8, 2, 2), don(18, 18, 3, 0, 0, 2)], [1, 0, 3]);
    assert.deepEqual([don(3, 9, 0, 6, 0), don(0, 9, 2, 9, 2)], [0, 0]);
  });
  test('kararını beklerken çıkmış şartlı parça, onaydan sonra şartlı döner', () => {
    const don = (donen: number, bekleyen: number, sartliGelen: number, urun: number, sartliUrun: number, oran = 1): number =>
      say(sartliDonen(adet(donen), { cekilen: adet(bekleyen), sartli: 0n, bekleyen: adet(bekleyen), bekleyenSartli: adet(sartliGelen), urun: adet(urun), sartliUrun: adet(sartliUrun) }, { giris: adet(9), miktar: adet(9 * oran), oran: { pay: oran, payda: 1 } }).miktar);
    assert.deepEqual([don(9, 9, 2, 0, 0), don(4, 9, 2, 5, 2), don(4, 9, 2, 5, 1), don(9, 9, 0, 0, 0), don(3, 3, 5, 0, 0), don(18, 18, 2, 0, 0, 2)], [2, 0, 1, 0, 3, 2]);
    const al = (adetler: { serbest: number; bekleyen: number }, sartli: number, gec = true) =>
      donenPaylari([{ kaliteDurumu: 'karar_bekliyor' as const, miktar: '9' }], adet(adetler.serbest + adetler.bekleyen), { ...adetler, red: 0, gec: { serbest: gec, red: false } }, 0n, { miktar: adet(sartli), bekleyenden: adet(sartli) }).flatMap((x) => x.paylar.map((p) => `${p.kalite} ${String(say(p.miktar))}`)).toSorted();
    assert.deepEqual(al({ serbest: 9, bekleyen: 0 }, 2), ['sartli 2', 'serbest 7']);
    // Bekler dönen önce şartlıdır; onay gelmemişse hepsi bekler döner.
    assert.deepEqual(al({ serbest: 5, bekleyen: 1 }, 2), ['karar_bekliyor 1', 'sartli 1', 'serbest 4']);
    assert.deepEqual(al({ serbest: 5, bekleyen: 0 }, 2, false), ['karar_bekliyor 5']);
  });
  test('dönen, şartlı ve şartsız çıkıştan istenen kadar alınır', () => {
    const cikislar = [{ kaliteDurumu: 'serbest' as const, miktar: '7' }, { kaliteDurumu: 'sartli' as const, miktar: '2' }];
    const al = (istenen: number, sartli: number | null) => donenPaylari(cikislar, adet(istenen), { serbest: istenen, bekleyen: 0, red: 0, gec: { serbest: false, red: false } }, 0n, sartli === null ? null : { miktar: adet(sartli), bekleyenden: 0n })
      .map((x) => [x.cikis.kaliteDurumu, say(x.miktar)]);
    assert.deepEqual([al(3, 0), al(3, 1), al(9, 2)], [[['serbest', 3]], [['serbest', 2], ['sartli', 1]], [['serbest', 7], ['sartli', 2]]]);
  });
  test('parçası stokta görünmeyen işte sağlam önce sayılır; şartlı, kalanın karşılayamadığı kadar girer', () => {
    const giren = (fark: number, sartli: number, gelen: number | null, urun: number, sartliUrun: number): number => say(sartliGiren(adet(fark), { sartli, giren: gelen }, adet(urun), adet(sartliUrun)));
    assert.deepEqual([giren(7, 2, 9, 0, 0), giren(1, 2, 9, 7, 0), giren(1, 2, 9, 8, 1), giren(9, 2, 9, 0, 0), giren(1, 2, 9, 9, 2)], [0, 1, 1, 2, 0]);
    // Gelen adet bilinmiyorsa şartlı ilk sayılandadır.
    assert.deepEqual([giren(5, 2, null, 0, 0), giren(1, 2, null, 0, 0)], [2, 1]);
  });
  describe('bekleyenin şartlısı', () => {
    const uc = (ad: string | null) => { if (ad === null) return null; const [k, st] = ad.split(' '); return { kalite: ({ b: 'karar_bekliyor', s: 'sartli', o: 'serbest', r: 'red' } as const)[k as 'b']!, statuId: st === undefined ? null : Number(st) }; };
    const h = (nereden: string | null, nereye: string | null, n: number, ek: Partial<BekleyenHareketi> = {}): BekleyenHareketi => ({ nereden: uc(nereden), nereye: uc(nereye), miktar: adet(n), sartliGeldi: false, giris: false, ...ek });
    const kalan = (...l: BekleyenHareketi[]): Record<string, number> => {
      const sartlisi = bekleyendekiSartli(l);
      return Object.fromEntries([1, 2, 3, null].flatMap((k) => (sartlisi(k).bekleyen > 0n ? [[String(k), say(sartlisi(k).bekleyen)]] : [])));
    };
    const UC_GELDI = [h('s 1', 'b 2', 2), h('o 1', 'b 2', 1)];
    test('şartlı gelen sayılır; bir bölümü çıkınca sağlamı önce çıkmıştır', () => {
      assert.deepEqual(kalan(...UC_GELDI), { 2: 2 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 's 1', 1)), { 2: 1 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'o 1', 1)), { 2: 2 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'b 3', 2)), { 2: 1, 3: 1 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'b 3', 3), h('b 3', 'b 2', 3)), { 2: 2 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'b 2', 3)), { 2: 2 }, 'yer değiştirmek hâli değiştirmez');
    });
    test('onaylanınca biter; uygunsuzluğa alınıp dönen ve sarfı geri alınan şartını korur', () => {
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 's 2', 2), h('b 2', 'o 2', 1)), {});
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'r 2', 3)), {});
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', 'r 2', 3), h('r 2', 'b 2', 2)), { 2: 2 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', null, 3), h(null, 'b 2', 3)), { 2: 2 });
      assert.deepEqual(kalan(...UC_GELDI, h('b 2', null, 3), h(null, 'b 2', 3, { giris: true })), {}, 'yeni üretilen, düşülenin şartını almaz');
    });
    test('kullanılanın şartlısı kararından sonra da bilinir; geri alınan ve başka hâle geçen sayılmaz (5622)', () => {
      const dusulen = (...l: BekleyenHareketi[]): number => say(bekleyendekiSartli([...UC_GELDI, ...l])(2).dusulen);
      assert.deepEqual([dusulen(), dusulen(h('b 2', null, 1)), dusulen(h('b 2', null, 3)), dusulen(h('b 2', 'b 3', 3))], [0, 0, 2, 0]);
      assert.equal(dusulen(h('b 2', null, 2), h('b 2', 's 2', 1)), 1);
      assert.equal(dusulen(h('b 2', null, 3), h(null, 'b 2', 1), h('b 2', 's 2', 1)), 1);
      // Dönen bir parça serbest olduysa şartlı olan ikisi üründe kalmıştır; ikinci dönen de serbest olursa biri kalır.
      assert.equal(dusulen(h('b 2', null, 3), h(null, 'b 2', 1), h('b 2', 'o 2', 1)), 2);
      assert.equal(dusulen(h('b 2', null, 3), h(null, 'b 2', 2), h('b 2', 'o 2', 2)), 1);
    });
    test('ürün: işaretli giriş şartlıdır, işaretlinin geri alınması onu düşürür', () => {
      const giris = [h(null, 'b', 2, { giris: true, sartliGeldi: true }), h(null, 'b', 1, { giris: true })];
      assert.deepEqual(kalan(...giris), { null: 2 });
      assert.deepEqual(kalan(...giris, h('b', null, 1)), { null: 2 });
      assert.deepEqual(kalan(...giris, h('b', null, 2, { sartliGeldi: true })), {});
    });
  });
});

describe('5386 "Stoğa girişi sınırlar"da stoğa girmemiş parça', () => {
  const adim = (...l: [number, number][]) => l.map(([id, sayilan]) => ({ id, sayilan }));
  test('iş ve kolunun aynı adımı birlikte okunur: birinin girmeyeni öteki sayıldı diye kaybolmaz, girenin sayısı da küçülmez', () => {
    assert.equal(stogaGirmeyenAdet([adim([20, 12], [120, 10])], new Map([[120, 8]])), 2);
    assert.equal(stogaGirmeyenAdet([adim([20, 14], [120, 8])], new Map([[20, 12]])), 2);
  });
  test('sonraki adım daha çok saymışsa eksik oradan okunur; sınırlanan sayım yoksa girmeyen de yoktur', () => {
    assert.equal(stogaGirmeyenAdet([adim([20, 10]), adim([30, 12], [130, 3])], new Map([[20, 9]])), 6);
    assert.equal(stogaGirmeyenAdet([adim([20, 10]), adim([30, 9])], new Map([[20, 10]])), 0);
    assert.equal(stogaGirmeyenAdet([adim([20, 10]), adim([30, 15])], new Map()), 0);
  });
});
