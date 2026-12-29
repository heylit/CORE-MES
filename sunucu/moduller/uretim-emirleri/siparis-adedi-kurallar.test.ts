import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ADET_BASLAMIS, ADET_PARTI } from './kurallar.ts';
import {
  DOKUNULMUS_EMIR, eksikYazisi, fazlaYazisi, kalemdeKalanlar, siparisAdediKarari, siparisAdediNotlari, SMARTES_ADEDI, takvimFarklari, type AdetTakvimi, type AcilmamaNedeni, type AdetEmri, type AdetNotuGirdisi, type AdetPartisi,
} from './siparis-adedi-kurallar.ts';

// 4895. Emirler açılış sırasındadır; numara kimlikten okunur (E1, E2).
const emir = (id: number, adet: number, ek: Partial<AdetEmri> = {}): AdetEmri => ({
  id, no: `E${String(id)}`, partiId: null, emirTuru: 'seri', adet, engel: null, smartes: false, dokunulmamis: true, ...ek,
});
const basladi = { engel: ADET_BASLAMIS, dokunulmamis: false };
const seri = (eski: number, yeni: number, partiId: number | null = null): AdetPartisi => ({ partiId, emirTuru: 'seri', eski, yeni });
const fai = (eski: number, yeni: number, partiId: number | null = null): AdetPartisi => ({ partiId, emirTuru: 'fai', eski, yeni });
const karar = (partiler: AdetPartisi[], emirler: AdetEmri[], acilmaz: AcilmamaNedeni | null = null) => {
  const k = siparisAdediKarari({ partiler, emirler, acilmaz });
  return [
    ...k.emirler.map((x) => (x.islem === 'yeni' ? `yeni ${x.emirTuru} ${String(x.yeni)}${x.partiId === null ? '' : ` p${String(x.partiId)}`}` : `${x.no} ${x.islem} ${String(x.eski)}>${String(x.yeni)}`)),
    ...k.eksikler.map((x) => `eksik ${String(x.adet)} ${x.neden}`), ...k.fazlalar.map((x) => `fazla ${String(x.adet)}${x.emirler.map((e) => ` ${e.no}`).join('')}`),
  ];
};

describe('UE-SA-12 (4895) sipariş adedi değişince emirler (saf)', () => {
  test('artış: başlamamış emir büyür; başlamışsa ikinci emir, sonra ikinci emir büyür; bitmiş emir vardır sayılır', () => {
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 20)]), ['E1 buyur 20>30']);
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 20, basladi)]), ['yeni seri 10']);
    assert.deepEqual(karar([seri(30, 40)], [emir(1, 20, basladi), emir(2, 10)]), ['E2 buyur 10>20']);
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 10), emir(2, 10)]), ['E2 buyur 10>20'], 'en yenisi');
  });
  test('5453: "Rework" partisinin artışı yeni emir açmaz, nedeniyle açıkta kalır; öteki parti yine açılır', () => {
    const rework = (eski: number, yeni: number): AdetPartisi => ({ partiId: 6, emirTuru: 'rework', eski, yeni });
    assert.deepEqual(karar([seri(20, 25, 5), rework(5, 8)], [emir(1, 25, basladi)]), ['yeni seri 5 p5', 'eksik 3 rework']);
    assert.equal(eksikYazisi({ adet: 3, neden: 'rework' }), '3 adet için emir yok. "Rework" türünde yeni emir açılmaz.');
  });
  test('artış: siparişteki farktan ve emirsiz kalan adetten küçüğü yazılır (önceden büyütülmüş emir, stoktan verilecek pay)', () => {
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 30)]), []);
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 25)]), ['E1 buyur 25>30']);
    assert.deepEqual(karar([seri(20, 25)], [emir(1, 10)]), ['E1 buyur 10>15']);
    assert.deepEqual(karar([seri(12, 20)], [emir(1, 20, basladi)]), [], 'azalıp geri çıkan sipariş');
  });
  test('takvimli kalem: hesap teslim satırı başınadır; dağıtımın partisi değişmez, artış satıra bağlı ek emirdir, ek emir sonra büyür', () => {
    const t = (...l: [number, number][]): AdetTakvimi[] => l.map(([eski, yeni], i) => ({ takvimId: 70 + i, sira: i + 1, eski, yeni }));
    const parti = (id: number, takvimId: number, adet: number): AdetEmri => emir(id, adet, { takvimId, engel: ADET_PARTI, dokunulmamis: false });
    const dagitilmis = [emir(1, 0, { engel: 'üst kayıt', dokunulmamis: false }), parti(2, 70, 30), parti(3, 71, 60)];
    const hesap = (takvim: AdetTakvimi[], emirler: AdetEmri[]) => {
      const [eski, yeni] = [takvim.reduce((n, x) => n + x.eski, 0), takvim.reduce((n, x) => n + x.yeni, 0)];
      const g = { partiler: [seri(eski, yeni)], takvim, emirler, acilmaz: null };
      const k = siparisAdediKarari(g);
      return [
        ...k.emirler.map((x) => (x.islem === 'yeni' ? `yeni ${String(x.yeni)} t${String(x.takvimId)}` : `${x.no} ${x.islem} ${String(x.eski)}>${String(x.yeni)}`)),
        ...k.eksikler.map((x) => `eksik ${String(x.adet)}`), ...k.fazlalar.map((x) => `fazla ${String(x.adet)}${x.emirler.map((e) => ` ${e.no}`).join('')}`), ...takvimFarklari(g, k),
      ];
    };
    assert.deepEqual(hesap(t([30, 30], [60, 65]), dagitilmis), ['yeni 5 t71']);
    assert.deepEqual(hesap(t([30, 30], [60, 55]), dagitilmis), ['fazla 5 E3']);
    assert.deepEqual(hesap(t([30, 30], [65, 70]), [...dagitilmis, emir(4, 5, { takvimId: 71 })]), ['E4 buyur 5>10']);
    assert.deepEqual(hesap(t([30, 30], [65, 60]), [...dagitilmis, emir(4, 5, { takvimId: 71 })]), ['E4 iptal 5>0']);
    assert.deepEqual(hesap(t([30, 25], [60, 65]), dagitilmis), [
      '1. teslim 25 adet, emirleri 30 adette kaldı; toplam üretim yeter.', '2. teslim 65 adet, emirleri 60 adette kaldı; toplam üretim yeter.',
    ], 'kayan adet üretim açmaz');
    assert.deepEqual(hesap(t([30, 27], [60, 65]), dagitilmis).slice(0, 2), ['yeni 2 t71', '1. teslim 27 adet, emirleri 30 adette kaldı; toplam üretim yeter.'], 'yalnız net artış');
    assert.deepEqual(hesap(t([30, 20], [55, 65]), dagitilmis).filter((x) => /^(yeni|fazla)/.test(x)), [], 'önceden kalan fazla yeni fark değildir');
    assert.deepEqual(hesap(t([30, 40], [60, 70], [30, 20]), [...dagitilmis, parti(4, 72, 30)]).filter((x) => /^(yeni|fazla)/.test(x)), ['yeni 10 t70'], 'net artış ilk artan teslime bir kez yazılır');
    assert.deepEqual(hesap(t([30, 20], [60, 50], [30, 40]), [...dagitilmis, parti(4, 72, 30)]).filter((x) => /^(yeni|fazla)/.test(x)), ['fazla 10 E2'], 'net azalış bir kez sayılır');
    assert.deepEqual(hesap(t([30, 30], [60, 65]), [emir(1, 90)]), ['E1 buyur 90>95'], 'dağıtılmamış emir kalemin bütünüdür');
    assert.deepEqual(hesap(t([30, 30], [60, 65]), [emir(1, 90, basladi)]), ['yeni 5 tnull'], 'dağıtılmamış emrin eki satıra bağlanmaz');
  });
  test('azalış: başlamamış emir küçülür, yedeğini korur; başlamış emir kalır ve fazlası yazılır', () => {
    assert.deepEqual(karar([seri(20, 12)], [emir(1, 20)]), ['E1 kuculur 20>12']);
    assert.deepEqual(karar([seri(20, 12)], [emir(1, 22)]), ['E1 kuculur 22>14']);
    assert.deepEqual(karar([seri(20, 12)], [emir(1, 20, basladi)]), ['fazla 8 E1']);
    assert.deepEqual(karar([seri(25, 12)], [emir(1, 15)]), ['E1 kuculur 15>12'], 'E5: stok payı tahmin edilmez');
  });
  test('azalış: en yeni emirden başlar; sıfıra inen yalnız dokunulmamışsa iptal olur', () => {
    const iki = [emir(1, 20, basladi), emir(2, 10)];
    assert.deepEqual(karar([seri(30, 24)], iki), ['E2 kuculur 10>4']);
    assert.deepEqual(karar([seri(30, 20)], iki), ['E2 iptal 10>0']);
    assert.deepEqual(karar([seri(30, 18)], iki), ['E2 iptal 10>0', 'fazla 2 E1']);
    assert.deepEqual(karar([seri(30, 20)], [iki[0]!, emir(2, 10, { dokunulmamis: false })]), ['fazla 10 E1 E2']);
    assert.deepEqual(karar([seri(30, 24)], [iki[0]!, emir(2, 10, { dokunulmamis: false })]), ['E2 kuculur 10>4'], 'planlı emir küçülür, yalnız iptal olmaz');
    assert.deepEqual(karar([seri(30, 12)], [emir(1, 20), emir(2, 10)]), ['E2 iptal 10>0', 'E1 kuculur 20>12']);
  });
  test('emir açılmayan durumlar nedeniyle döner; büyüyen emir nedenlere bakmaz', () => {
    for (const n of ['ayar-kapali', 'uretilmez', 'proje-kapali'] as const) {
      assert.deepEqual(karar([seri(20, 30)], [emir(1, 20, basladi)], n), [`eksik 10 ${n}`]);
      assert.deepEqual(karar([seri(20, 30)], [emir(1, 20)], n), ['E1 buyur 20>30']);
    }
    assert.deepEqual(karar([seri(20, 30)], []), ['eksik 10 emir-yok']);
    assert.deepEqual(karar([seri(20, 22.5)], [emir(1, 20)]), ['eksik 2.5 kesirli']);
  });
  test('SmartES emrinin adedi değişmez, yanına emir açılmaz; CORE emri varsa yalnız o değişir', () => {
    const smartes = emir(1, 20, { smartes: true, dokunulmamis: false });
    assert.deepEqual(karar([seri(20, 30)], [smartes]), ['eksik 10 smartes']);
    assert.deepEqual(karar([seri(20, 12)], [smartes]), ['fazla 8 E1']);
    assert.deepEqual(karar([seri(30, 40)], [smartes, emir(2, 10)]), ['E2 buyur 10>20']);
    assert.deepEqual(karar([seri(30, 15)], [smartes, emir(2, 10)]), ['E2 iptal 10>0', 'fazla 5 E1']);
  });
  test('E1: partisiz kalemde seri emir değişir, FAI toplama girer ama değişmez', () => {
    const iki = [emir(1, 20, basladi), emir(2, 1, { emirTuru: 'fai' })];
    assert.deepEqual(karar([seri(20, 30)], iki), ['yeni seri 9']);
    assert.deepEqual(karar([seri(20, 12)], iki), ['fazla 8 E1']);
    assert.deepEqual(karar([seri(20, 30)], [emir(1, 20), emir(2, 1, { emirTuru: 'fai' })]), ['E1 buyur 20>29']);
  });
  test('partili kalemde her parti kendi emriyle; partiler arasında kayan adet iki emri birden değiştirir', () => {
    const e = [emir(1, 10, { partiId: 1, emirTuru: 'fai', ...basladi }), emir(2, 90, { partiId: 2 })];
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 100, 2)], e), ['E2 buyur 90>100']);
    assert.deepEqual(karar([fai(10, 15, 1), seri(90, 85, 2)], e), ['yeni fai 5 p1', 'E2 kuculur 90>85']);
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 100, 2)], [e[0]!]), ['eksik 10 emir-yok'], 'öteki partinin emri sayılmaz');
  });
  test('E2: bütün kalemi karşılayan partisiz eski emirde hesap kalem toplamıyladır; parti baştan açılmaz', () => {
    const eski = [emir(1, 100, basladi)];
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 100, 2)], eski), ['yeni seri 10 p2']);
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 100, 2)], [emir(1, 100)]), ['E1 buyur 100>110']);
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 80, 2)], [emir(1, 100)]), ['E1 kuculur 100>90']);
    assert.deepEqual(karar([fai(10, 15, 1), seri(90, 95, 2)], eski), ['yeni fai 5 p1', 'yeni seri 5 p2']);
    // Silinmiş partiye bağlı emir de bütünün parçasıdır.
    assert.deepEqual(karar([fai(10, 10, 1), seri(90, 100, 2)], [emir(1, 100, { ...basladi, partiId: 99 })]), ['yeni seri 10 p2']);
  });
  test('aynı durum aynı kararı verir; karar girdiyi değiştirmez', () => {
    const g = { partiler: [seri(30, 18)], emirler: [emir(1, 20, basladi), emir(2, 10)], acilmaz: null };
    const once = JSON.stringify(g);
    assert.deepEqual(siparisAdediKarari(g), siparisAdediKarari(g));
    assert.equal(JSON.stringify(g), once);
  });

  test('yazılar: fazla emri ve nedenini söyler, eksik yolu söyler', () => {
    assert.equal(fazlaYazisi({ adet: 8, emirler: [{ emirId: 1, no: 'E1', adet: 20, neden: ADET_BASLAMIS }] }), `8 adet fazla üretilecek: E1 20 kalır (${ADET_BASLAMIS.replace(/\.$/, '')}).`);
    const k = siparisAdediKarari({ partiler: [seri(30, 15)], emirler: [emir(1, 20, { smartes: true }), emir(2, 10, { dokunulmamis: false })], acilmaz: null });
    assert.deepEqual(k.fazlalar[0]?.emirler.map((e) => e.neden), [SMARTES_ADEDI, DOKUNULMUS_EMIR]);
    assert.equal(eksikYazisi({ adet: 2.5, neden: 'kesirli' }), '2,5 adet için emir yok. Fark tam sayı değil; emri elle düzenleyin.');
  });

  test('notlar: FAI sayıldı, emirsiz pay yalnız azalışta, stokta kalan, eksik kapanan, alt parça', () => {
    const g = (ek: Partial<AdetNotuGirdisi>): AdetNotuGirdisi => ({
      eski: 20, yeni: 30, emirler: [{ no: 'E1', emirTuru: 'seri', adet: 20, saglam: null, bitti: false, telafi: 0 }], partiTurleri: ['seri'], uretilen: 0, altParcalar: [], turAdi: (t) => t, ...ek,
    });
    assert.deepEqual(siparisAdediNotlari(g({})), []);
    assert.deepEqual(siparisAdediNotlari(g({ emirler: [{ no: 'E2', emirTuru: 'fai', adet: 1, saglam: null, bitti: false, telafi: 0 }] })), ['E2: fai emrinin 1 adedi toplama dahil, değişmez.']);
    const pay = { emirler: [{ no: 'E1', emirTuru: 'seri' as const, adet: 15, saglam: null, bitti: false, telafi: 0 }] };
    assert.match(siparisAdediNotlari(g({ eski: 25, yeni: 12, ...pay }))[0] ?? '', /^Siparişin 10 adedi emirsizdi\./);
    assert.deepEqual(siparisAdediNotlari(g({ eski: 25, yeni: 30, ...pay })), []);
    assert.deepEqual(siparisAdediNotlari(g({ yeni: 12, uretilen: 15 })), ['3 adet fazla üretildi, stokta kalır.']);
    const eksik = { no: 'E1', emirTuru: 'seri' as const, adet: 20, saglam: 18, bitti: true };
    assert.match(siparisAdediNotlari(g({ emirler: [{ ...eksik, telafi: 0 }] }))[0] ?? '', /^E1 2 eksikle kapandı/);
    assert.deepEqual(siparisAdediNotlari(g({ emirler: [{ ...eksik, telafi: 2 }] })), []);
    assert.deepEqual(siparisAdediNotlari(g({ altParcalar: [{ no: 'A1', adet: 20 }] })), ['Alt parça emri A1 20 adette kaldı.']);
  });

  test('UE-SA-05 (4895): duran dokunulmuş emri olan partide ikinci emir de kalemde kalır; iptal emir ve başka kalem saymaz', () => {
    const e = (id: number, durum: string, siparisSatiriId: number | null = 7, siparisPartiId: number | null = null) => ({ id, durum, siparisSatiriId, siparisPartiId });
    const kalan = (l: ReturnType<typeof e>[], ...d: number[]) => [...kalemdeKalanlar(l, new Set(d))];
    assert.deepEqual(kalan([e(1, 'basladi'), e(2, 'taslak')], 2), [2]);
    assert.deepEqual(kalan([e(1, 'iptal'), e(2, 'taslak')], 2), []);
    assert.deepEqual(kalan([e(1, 'taslak'), e(2, 'taslak')], 1, 2), []);
    assert.deepEqual(kalan([e(1, 'basladi', 8), e(2, 'taslak')], 2), []);
    assert.deepEqual(kalan([e(1, 'basladi', 7, 1), e(2, 'taslak', 7, 2), e(3, 'taslak', 7, 1)], 2, 3), [3]);
    assert.deepEqual(kalan([e(1, 'basladi', 7, null), e(2, 'taslak', 7, 2)], 2), [2], 'partisiz emir bütünü karşılar');
  });
});
