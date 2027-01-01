import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  adimAraliklari, aralikBirlesimi, listeOzeti, aramaMetni, calisilanSure, emirAkisi, fasonAraligi, kartAnlari, kartKonumu, kartPenceresi, kartSarfi, sevkAni, statuKalislari, type AkisAdimi, type AkisGirdisi, type AkisHareketi,
  enGecBitis, islemeKullanimdan, FATURA_EKSIGI, faturaDurumu, kalemPlanBitisi, kalemSevki, kalemTerminRiski, kapanisEksikleri, siparisAsamasi, siparisTerminRiski, type AkisKalemi,
  kartsizSayimlar,
} from './kurallar.ts';
import type { SiparisAkisEmri } from '#paylasilan/sozlesme/akis.ts';

// Saat 08:00'den dakika sayar; okunaklı örnek için.
const z = (dakika: number): string => new Date(Date.UTC(2026, 0, 5, 8, 0) + dakika * 60_000).toISOString();
const SIMDI = 10_000;

const adim = (a: Partial<AkisAdimi> & { id: number; opNo: number }): AkisAdimi => ({
  sira: a.opNo, istasyon: 'Torna 1', fason: false, terminGun: null, baslama: null, bitis: null, birimSureDk: null, ayarSuresiDk: null,
  bagimlilik: 'bekleyen', devirAdedi: null, ...a,
});
let hid = 0;
const hareket = (h: Partial<AkisHareketi> & { zaman: string; tur: AkisHareketi['tur']; miktar: string }): AkisHareketi => ({
  id: ++hid, malzemeId: 100, partiId: 1, kaynakStatuId: null, hedefStatuId: null, cikisNedeni: null, ...h,
});
const STATULER = new Map([[11, { ad: 'HM', tur: 'HM' as const }], [12, { ad: 'YM-OP10', tur: 'YM' as const }], [13, { ad: 'MM', tur: 'MM' as const }]]);

const girdi = (g: Partial<AkisGirdisi>): AkisGirdisi => ({
  simdi: z(SIMDI),
  emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'basladi', baslama: null, teslim: null, baslamaGunlu: false },
  adimlar: [], birimSureler: new Map(), olaylar: [], kullanimlar: [], tezgahsiz: [], sayimlar: [], fason: [], hareketler: [], statuler: STATULER, partiGirisleri: new Map(), partiKaynaklari: new Map(), sevk: null, calisma: null,
  ...g,
});

describe('AKS-1 adım aralıkları', () => {
  test('hazırlık, işleme, duraklama, duruş ve bitiş sırayla bölümlenir', () => {
    const a = adim({ id: 1, opNo: 10, bitis: z(100) });
    const sonuc = adimAraliklari(a, [
      { zaman: z(0), olay: 'ayar' }, { zaman: z(20), olay: 'baslat' }, { zaman: z(50), olay: 'duraklat' },
      { zaman: z(55), olay: 'devam' }, { zaman: z(70), olay: 'durdur' }, { zaman: z(80), olay: 'devam' }, { zaman: z(100), olay: 'bitir' },
    ], Date.parse(z(SIMDI)));
    assert.deepEqual(sonuc.map((s) => [s.tur, (s.bit - s.bas) / 60_000]), [
      ['hazirlik', 20], ['isleme', 30], ['duraklama', 5], ['isleme', 15], ['durus', 10], ['isleme', 20],
    ]);
  });

  test('bitmemiş adımın son durumu şimdiye kadar açık sürer', () => {
    const sonuc = adimAraliklari(adim({ id: 1, opNo: 10 }), [{ zaman: z(0), olay: 'baslat' }], Date.parse(z(30)));
    assert.equal(sonuc.length, 1);
    assert.equal(sonuc[0]?.acik, true);
    assert.equal((sonuc[0]!.bit - sonuc[0]!.bas) / 60_000, 30);
  });

  test('olayı olmayan adımda başlama-bitiş işleme sayılır; başlamamış adımda bölüm yok', () => {
    assert.deepEqual(adimAraliklari(adim({ id: 1, opNo: 10, baslama: z(0), bitis: z(45) }), [], 0).map((s) => s.tur), ['isleme']);
    assert.deepEqual(adimAraliklari(adim({ id: 1, opNo: 10 }), [], 0), []);
  });
});

describe('AKS-14 işlemenin saati kullanım kaydından (4924)', () => {
  const k = (bas: number, bit: number | null) => ({ baslama: z(bas), bitis: bit === null ? null : z(bit) });
  const olaylar = [{ zaman: z(0), olay: 'ayar' as const }, { zaman: z(20), olay: 'baslat' as const }, { zaman: z(60), olay: 'durdur' as const }, { zaman: z(80), olay: 'devam' as const }];
  const hesapla = (kullanimlar: { baslama: string; bitis: string | null }[], ofisten = false, o: Parameters<typeof adimAraliklari>[1] = olaylar, tezgahsizSurer = false) =>
    islemeKullanimdan(adimAraliklari(adim({ id: 1, opNo: 10 }), o, Date.parse(z(100))), kullanimlar, ofisten, Date.parse(z(100)), tezgahsizSurer)
      .map((a) => [a.tur, (a.bas - Date.parse(z(0))) / 60_000, (a.bit - Date.parse(z(0))) / 60_000, a.acik]);

  test('terminalde açılıp duruşta kapanan kullanımla süreler olaylardakiyle aynıdır; açık kullanım sürer', () => {
    assert.deepEqual(hesapla([k(0, 60), k(80, null)]), [['hazirlik', 0, 20, false], ['isleme', 20, 60, false], ['durus', 60, 80, false], ['isleme', 80, 100, true]]);
  });
  test('kapanan kullanımdan sonrası işleme değildir, boşluk adlandırılmaz; iki makine bir kez sayılır', () => {
    assert.deepEqual(hesapla([k(0, 30), k(10, 40), k(50, 55)], false, [{ zaman: z(0), olay: 'baslat' }]), [['isleme', 0, 40, false], ['isleme', 50, 55, false]]);
  });
  test('duruşun üstüne düşen kullanım duruş kalır', () => {
    assert.deepEqual(hesapla([k(20, 100)]).filter((a) => a[0] === 'durus' || a[0] === 'isleme'), [['isleme', 20, 60, false], ['durus', 60, 80, false], ['isleme', 80, 100, false]]);
  });
  test('kullanımı olmayan adım olaylardan okunur; ofisten saatsiz başlatılmışsa işleme yazılmaz', () => {
    assert.deepEqual(hesapla([], false, [{ zaman: z(0), olay: 'baslat' }]), [['isleme', 0, 100, true]]);
    assert.deepEqual(hesapla([], true, [{ zaman: z(0), olay: 'baslat' }]), []);
  });
  test('yeniden açılmadan önceki bekleme, içine düşen kullanım kadar kısalır', () => {
    const o = [{ zaman: z(0), olay: 'baslat' as const }, { zaman: z(10), olay: 'bitir' as const }, { zaman: z(50), olay: 'baslat' as const }];
    assert.deepEqual(hesapla([k(0, 10), k(20, 30), k(50, null)], false, o),
      [['isleme', 0, 10, false], ['bekleme', 10, 20, false], ['isleme', 20, 30, false], ['bekleme', 30, 50, false], ['isleme', 50, 100, true]]);
  });
  test('makine kaydından önce başlamış adımın ilk bölümü olaylardan okunur; ofisten başlatılanda okunmaz', () => {
    const o = [{ zaman: z(0), olay: 'baslat' as const }, { zaman: z(30), olay: 'durdur' as const }, { zaman: z(40), olay: 'devam' as const }];
    assert.deepEqual(hesapla([k(60, 70)], false, o), [['isleme', 0, 30, false], ['durus', 30, 40, false], ['isleme', 40, 70, false]]);
    assert.deepEqual(hesapla([k(60, 70)], true, o), [['durus', 30, 40, false], ['isleme', 60, 70, false]]);
  });
  test("makinesi alınmış ama SmartES'te süren adım: makinesiz süre işleme değildir, son bölüm sürüyor görünür; durmuşsa görünmez", () => {
    const basladi = [{ zaman: z(0), olay: 'baslat' as const }];
    assert.deepEqual(hesapla([k(0, 30)], false, basladi, true), [['isleme', 0, 30, true]]);
    assert.deepEqual(hesapla([k(0, 30)], false, [...basladi, { zaman: z(50), olay: 'durdur' }], true), [['isleme', 0, 30, false], ['durus', 50, 100, true]]);
  });
  test('iki makineden biri bırakılınca öteki sürüyorsa adım sürer', () => {
    assert.deepEqual(hesapla([k(0, 30), k(0, null)], false, [{ zaman: z(0), olay: 'baslat' }]), [['isleme', 0, 100, true]]);
  });
});

describe('4494 D4 ölçülmeyen hazırlık', () => {
  const tek = (olaylar: AkisGirdisi['olaylar']) => emirAkisi(girdi({ adimlar: [adim({ id: 1, opNo: 10, baslama: z(1), bitis: z(10) })], olaylar })).adimlar[0];
  test('ayar olayı olmayan başlamış adımda hazırlık null; işleme ölçülür', () => {
    const a = tek([{ isEmriId: 1, zaman: z(1), olay: 'baslat' }, { isEmriId: 1, zaman: z(10), olay: 'bitir' }]);
    assert.equal(a?.hazirlikDk, null);
    assert.equal(a?.islemeDk, 9);
  });
  test('11 saniyelik ayar 0,2 dk', () => {
    const an = (sn: number): string => new Date(Date.parse(z(0)) + sn * 1000).toISOString();
    const a = tek([{ isEmriId: 1, zaman: an(49), olay: 'ayar' }, { isEmriId: 1, zaman: z(1), olay: 'baslat' }, { isEmriId: 1, zaman: z(10), olay: 'bitir' }]);
    assert.equal(a?.hazirlikDk, 0.2);
  });
  test('fason adımda ayar olayı olsa da hazırlık null', () => {
    const a = emirAkisi(girdi({ adimlar: [adim({ id: 1, opNo: 10, fason: true, istasyon: null, baslama: z(1), bitis: z(10) })],
      olaylar: [{ isEmriId: 1, zaman: z(0), olay: 'ayar' }, { isEmriId: 1, zaman: z(1), olay: 'baslat' }, { isEmriId: 1, zaman: z(10), olay: 'bitir' }] })).adimlar[0];
    assert.equal(a?.hazirlikDk, null);
  });
  test('liste özetinde ölçülmeyen hazırlık 0 sayılmaz', () => {
    const s = emirAkisi(girdi({ adimlar: [adim({ id: 1, opNo: 10, baslama: z(1), bitis: z(10) })], olaylar: [{ isEmriId: 1, zaman: z(1), olay: 'baslat' }, { isEmriId: 1, zaman: z(10), olay: 'bitir' }] }));
    assert.equal(listeOzeti(s).dagilim.hazirlik, null);
  });
});

describe('AKS-2 fason aralığı', () => {
  test('ilk gidişten son dönüşe; eksik dönüşte şimdiye kadar açık', () => {
    const tam = fasonAraligi([{ yon: 'gidis', zaman: z(0), adet: 10 }, { yon: 'donus', zaman: z(60), adet: 4 }, { yon: 'donus', zaman: z(90), adet: 6 }], Date.parse(z(500)));
    assert.equal(tam?.acik, false);
    assert.equal((tam!.bit - tam!.bas) / 60_000, 90);
    const eksik = fasonAraligi([{ yon: 'gidis', zaman: z(0), adet: 10 }, { yon: 'donus', zaman: z(60), adet: 4 }], Date.parse(z(500)));
    assert.equal(eksik?.acik, true);
    assert.equal((eksik!.bit - eksik!.bas) / 60_000, 500);
    assert.equal(fasonAraligi([], 0), null);
  });
});

describe('AKS-4 statüde kalış (ilk giren ilk çıkar)', () => {
  test('parça parça giren adet, sonraki adımın çevirmesiyle sırayla eşleşir', () => {
    const s = statuKalislari([
      hareket({ zaman: z(0), tur: 'giris', miktar: '30', hedefStatuId: 12 }),
      hareket({ zaman: z(60), tur: 'giris', miktar: '20', hedefStatuId: 12 }),
      // Sonraki adım 40 adedi kendi statüsüne çevirir: 30 sabahki (100 dk), 10 öğlenki (40 dk).
      hareket({ zaman: z(100), tur: 'transfer', miktar: '40', kaynakStatuId: 12, hedefStatuId: 13 }),
    ], STATULER, Date.parse(z(200)));
    const ym = s.find((x) => x.statuId === 12)!;
    assert.equal(ym.girenAdet, 50);
    assert.equal(ym.cikanAdet, 40);
    assert.equal(ym.bekleyenAdet, 10);
    assert.equal(ym.ortalamaKalisDk, (30 * 100 + 10 * 40) / 40);
    assert.equal(ym.enUzunKalisDk, 100);
    assert.equal(ym.enEskiBekleyenDk, 140);
    const mm = s.find((x) => x.statuId === 13)!;
    assert.equal(mm.girenAdet, 40);
    assert.equal(mm.ortalamaKalisDk, null);
  });

  test('aynı statüde konum değiştirmek kalışı bozmaz; geri alma en son girişten düşer ve kalış yazmaz', () => {
    const s = statuKalislari([
      hareket({ zaman: z(0), tur: 'giris', miktar: '10', hedefStatuId: 12 }),
      hareket({ zaman: z(5), tur: 'giris', miktar: '5', hedefStatuId: 12 }),
      hareket({ zaman: z(6), tur: 'geri_alma', miktar: '5', kaynakStatuId: 12 }),
      hareket({ zaman: z(10), tur: 'transfer', miktar: '10', kaynakStatuId: 12, hedefStatuId: 12 }),
      hareket({ zaman: z(30), tur: 'cikis', miktar: '10', kaynakStatuId: 12, cikisNedeni: 'sevk' }),
    ], STATULER, Date.parse(z(40)));
    const ym = s.find((x) => x.statuId === 12)!;
    assert.equal(ym.girenAdet, 10);
    assert.equal(ym.cikanAdet, 10);
    assert.equal(ym.bekleyenAdet, 0);
    assert.equal(ym.ortalamaKalisDk, 30);
  });
});

describe('AKS-3 / AKS-5 / AKS-6 emir akışı', () => {
  const adimlar = [adim({ id: 1, opNo: 10, bitis: z(300), birimSureDk: 5 }), adim({ id: 2, opNo: 20, fason: true, istasyon: null }), adim({ id: 3, opNo: 30, bitis: z(2000) })];
  // Emir başlaması Üretim Emirleri'nden gelir: ilk başlatma (30. dakika), hazırlık (0. dakika) değil (AKS-4 a).
  const temel = girdi({
    emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'bitti', baslama: z(30), teslim: null, baslamaGunlu: false },
    adimlar,
    birimSureler: new Map([[1, 26.4], [3, 10]]),
    olaylar: [
      { isEmriId: 1, zaman: z(0), olay: 'ayar' }, { isEmriId: 1, zaman: z(30), olay: 'baslat' }, { isEmriId: 1, zaman: z(300), olay: 'bitir' },
      { isEmriId: 3, zaman: z(1900), olay: 'baslat' }, { isEmriId: 3, zaman: z(2000), olay: 'bitir' },
    ],
    sayimlar: [{ isEmriId: 1, zaman: z(100), tur: 'saglam', adet: 4 }, { isEmriId: 1, zaman: z(300), tur: 'saglam', adet: 6 }, { isEmriId: 3, zaman: z(2000), tur: 'saglam', adet: 10 }],
    fason: [{ isEmriId: 2, yon: 'gidis', zaman: z(400), adet: 10 }, { isEmriId: 2, yon: 'donus', zaman: z(1600), adet: 10 }],
    // Hammadde partisi 7 (malzeme 900) mal kabulle -1000. dakikada geldi, 10. dakikada sarf edildi.
    hareketler: [hareket({ zaman: z(10), tur: 'cikis', miktar: '10', malzemeId: 900, partiId: 7, cikisNedeni: 'uretime_sarf' })],
    partiGirisleri: new Map([[7, { lotNo: 'LT-000007', malKabul: z(-1000) }]]),
    sevk: { hazir: z(2100), sevk: z(2400) },
  });

  test('damgalar ve uçtan uca ölçüler: mal kabulden sevke', () => {
    const s = emirAkisi(temel);
    assert.equal(s.damgalar.malKabul, z(-1000));
    assert.equal(s.damgalar.uretimBasladi, z(30), 'Üretim başladı emrin başlamasıdır; hazırlık (0. dakika) değil');
    assert.equal(s.damgalar.uretimBitti, z(2000));
    assert.deepEqual(s.olculer.uctanUca, { dk: 3400, acik: false });
    assert.deepEqual(s.olculer.hammaddeBekleme, { dk: 1030, acik: false });
    assert.deepEqual(s.olculer.uretimAkis, { dk: 1970, acik: false });
    assert.deepEqual(s.olculer.sevkBekleme, { dk: 300, acik: false });
    assert.equal(s.olculer.islemeToplamDk, 270 + 100);
    assert.equal(s.olculer.akisVerimi, 0.188);
    assert.equal(s.olculer.vardiyaSaatiyle, false, 'takvim yoksa takvim saati');
  });

  // AKS-13 (1852 a): tesis 1. gün 0-480, 2. gün 1440-1920. dakikada çalışır; OP30'un istasyonu yalnız 1700-1800 arası.
  test('AKS-13: bekleme ve akış ölçüleri vardiya saatiyle; işleme, çevrim ve uçtan uca takvim saatiyle; adımın kendi takvimi önce', () => {
    const ms = (dakika: number): number => Date.parse(z(dakika));
    const tesis = [{ bas: ms(0), bit: ms(480) }, { bas: ms(1440), bit: ms(1920) }];
    const s = emirAkisi({ ...temel, calisma: { adimlar: new Map([[3, [{ bas: ms(1700), bit: ms(1800) }]]]), tesis } });
    assert.equal(s.olculer.vardiyaSaatiyle, true);
    assert.deepEqual(s.olculer.uretimAkis, { dk: 450 + 480, acik: false }, '30-480 ve 1440-1920');
    assert.deepEqual(s.olculer.hammaddeBekleme, { dk: 30, acik: false }, 'mal kabul gece; çalışma 0. dakikada başlar');
    assert.deepEqual(s.olculer.sevkBekleme, { dk: 0, acik: false }, 'sevk bekleme mesai dışında');
    assert.deepEqual(s.olculer.uctanUca, { dk: 3400, acik: false });
    assert.equal(s.olculer.islemeToplamDk, 370);
    assert.equal(s.olculer.islemeVardiyaDk, 290);
    assert.equal(s.olculer.akisVerimi, Math.round((270 + 20) / 930 * 1000) / 1000, 'pay işlemenin çalışma saatine düşen kısmı');
    const [, op20, op30] = s.adimlar;
    assert.equal(op20?.beklemeDk, 100, 'istasyonsuz (fason) adım tesis takvimiyle');
    assert.equal(op30?.beklemeDk, 100, 'adımın istasyonu 1700-1800');
    assert.equal(op30?.cevrimBirimDk, 10);
    assert.equal(s.hammadde[0]?.beklemeDk, 10, 'parti kullanımı 10. dakikada');
  });

  test('adım ölçüleri: bekleyen adımın beklemesi önceki adımın bitişinden (fasonda bütün dönüşten) başlar; çevrim Üretim Emirleri birim süresidir', () => {
    const [op10, op20, op30] = emirAkisi(temel).adimlar;
    assert.equal(op10?.hazirlikDk, 30);
    assert.equal(op10?.islemeDk, 270);
    assert.equal(op10?.cevrimBirimDk, 26.4, 'işleme ÷ sağlam (27) değil, verilen birim süre');
    assert.equal(op20?.cevrimBirimDk, null, 'fasonda çevrim yok');
    assert.equal(op30?.cevrimBirimDk, 10);
    assert.equal(op10?.beklemeDk, null);
    assert.equal(op20?.beklemeDk, 100, 'OP10 300. dakikada biter, fason 400. dakikada gider; ilk sayım (100) sayılmaz');
    assert.equal(op20?.fasonDk, 1200);
    assert.equal(op20?.islemeDk, null);
    assert.equal(op30?.beklemeDk, 300, 'fason 1600. dakikada tamam döner, OP30 1900. dakikada başlar');
  });

  // OP10 08:00-12:00 çalışır, parçaları tek tek sayar; OP20 13:00'te başlar. Bağımlılığa göre bekleme değişir.
  const ikiAdim = (op20: Partial<AkisAdimi>) => girdi({
    adimlar: [adim({ id: 1, opNo: 10, bitis: z(240) }), adim({ id: 2, opNo: 20, bitis: z(420), ...op20 })],
    olaylar: [
      { isEmriId: 1, zaman: z(0), olay: 'baslat' }, { isEmriId: 1, zaman: z(240), olay: 'bitir' },
      { isEmriId: 2, zaman: z(300), olay: 'baslat' }, { isEmriId: 2, zaman: z(420), olay: 'bitir' },
    ],
    sayimlar: [
      { isEmriId: 1, zaman: z(10), tur: 'saglam', adet: 1 }, { isEmriId: 1, zaman: z(60), tur: 'saglam', adet: 4 },
      { isEmriId: 1, zaman: z(100), tur: 'saglam', adet: -1 }, { isEmriId: 1, zaman: z(120), tur: 'saglam', adet: 6 },
    ],
  });
  const op20Beklemesi = (op20: Partial<AkisAdimi>) => emirAkisi(ikiAdim(op20)).adimlar[1]?.beklemeDk;

  test('bekleyen adım: önceki adımın ilk sayımı beklemeyi başlatmaz, bitişi başlatır', () => {
    assert.equal(op20Beklemesi({}), 60);
  });

  test('akışlı adım: önceki adımdan devir adedi kadar sağlam çıkınca bekleme başlar; düzeltme toplamdan düşer', () => {
    assert.equal(op20Beklemesi({ bagimlilik: 'akisli', devirAdedi: 5 }), 240, '1 + 4 = 5 adet 60. dakikada');
    assert.equal(op20Beklemesi({ bagimlilik: 'akisli', devirAdedi: 6 }), 180, '-1 düzeltmesiyle 6. adet 120. dakikada');
    assert.equal(op20Beklemesi({ bagimlilik: 'akisli', devirAdedi: 50 }), 60, 'adede ulaşmadan biterse bitişten');
    assert.equal(op20Beklemesi({ bagimlilik: 'akisli', devirAdedi: null }), 290, 'devir adedi yoksa ilk sağlam');
  });

  test('bağımsız adımda önceki adım beklenmez', () => {
    assert.equal(op20Beklemesi({ bagimlilik: 'bagimsiz' }), null);
  });

  test('yeniden açılan adım: bitir ile yeniden başlama arası bekleme; başlamadıysa şimdiye kadar açık, iptalde yok', () => {
    const yeniden = adim({ id: 1, opNo: 10, bitis: z(200) });
    const olaylar = [
      { zaman: z(0), olay: 'baslat' as const }, { zaman: z(100), olay: 'bitir' as const },
      { zaman: z(130), olay: 'ayar' as const }, { zaman: z(150), olay: 'baslat' as const }, { zaman: z(200), olay: 'bitir' as const },
    ];
    assert.deepEqual(adimAraliklari(yeniden, olaylar, Date.parse(z(SIMDI))).map((s) => [s.tur, (s.bit - s.bas) / 60_000]),
      [['isleme', 100], ['bekleme', 30], ['hazirlik', 20], ['isleme', 50]]);
    const acik = adimAraliklari(adim({ id: 1, opNo: 10 }), olaylar.slice(0, 2), Date.parse(z(160)));
    assert.deepEqual(acik.map((s) => [s.tur, (s.bit - s.bas) / 60_000, s.acik]), [['isleme', 100, false], ['bekleme', 60, true]]);
    assert.deepEqual(adimAraliklari(adim({ id: 1, opNo: 10 }), olaylar.slice(0, 2), Date.parse(z(160)), false).map((s) => s.tur), ['isleme']);
    const g = girdi({
      adimlar: [yeniden, adim({ id: 2, opNo: 20, bitis: z(400) })],
      olaylar: [...olaylar.map((o) => ({ ...o, isEmriId: 1 })), { isEmriId: 2, zaman: z(300), olay: 'baslat' }, { isEmriId: 2, zaman: z(400), olay: 'bitir' }],
    });
    const [op10, op20] = emirAkisi(g).adimlar;
    assert.equal(op10?.beklemeDk, 30);
    assert.equal(op10?.islemeDk, 150);
    assert.equal(op20?.beklemeDk, 200, 'sonraki adımın beklemesi önceki adımın ilk bitişinden');
  });

  test('hammadde: sarf yoksa HM statüsünden çevirme kullanım sayılır; mal kabulü bilinmeyen partide bekleme uydurulmaz', () => {
    const g = girdi({
      emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'basladi', baslama: z(500), teslim: null, baslamaGunlu: false },
      adimlar: [adim({ id: 1, opNo: 10 })],
      olaylar: [{ isEmriId: 1, zaman: z(500), olay: 'baslat' }],
      hareketler: [
        hareket({ zaman: z(200), tur: 'transfer', miktar: '5', malzemeId: 900, partiId: 7, kaynakStatuId: 11, hedefStatuId: 12 }),
        hareket({ zaman: z(300), tur: 'transfer', miktar: '5', malzemeId: 901, partiId: 8, kaynakStatuId: null, hedefStatuId: null }),
      ],
      partiGirisleri: new Map([[7, { lotNo: 'LT-1', malKabul: z(0) }], [8, { lotNo: 'LT-2', malKabul: null }]]),
    });
    const h = emirAkisi(g).hammadde;
    assert.deepEqual(h.map((p) => [p.partiId, p.kullanim, p.beklemeDk]), [[7, z(200), 200], [8, z(500), null]]);
  });

  test('sürmekte olan emirde ölçüler şimdiye kadar açık; iptal emirde açık ölçü yok', () => {
    const acik = girdi({
      emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'basladi', baslama: z(0), teslim: null, baslamaGunlu: false },
      adimlar: [adim({ id: 1, opNo: 10 })],
      olaylar: [{ isEmriId: 1, zaman: z(0), olay: 'baslat' }],
    });
    assert.deepEqual(emirAkisi(acik).olculer.uretimAkis, { dk: SIMDI, acik: true });
    assert.deepEqual(emirAkisi(acik).olculer.uctanUca, { dk: null, acik: false });
    const iptal = { ...acik, emir: { ...acik.emir, durum: 'iptal' } };
    assert.deepEqual(emirAkisi(iptal).olculer.uretimAkis, { dk: null, acik: false });
  });

  test('şeritler: hammadde, her adım ve sevk; bekleme bölümü adımın önünde', () => {
    const s = emirAkisi(temel).seritler;
    assert.deepEqual(s.map((x) => x.anahtar), ['hammadde', 'adim-1', 'adim-2', 'adim-3', 'sevk']);
    assert.deepEqual(s[2]?.bolumler.map((b) => b.tur), ['bekleme', 'fason']);
    assert.deepEqual(s[4]?.bolumler.map((b) => b.tur), ['bekleme', 'sevk']);
  });
});

describe('AKS-7 sevk anı', () => {
  test('tamamlanan iş sevk sayılır; yoldaki sayılmaz; kaldırılan kayıt kaldırıldığı an sevk sayılır', () => {
    assert.deepEqual(sevkAni({ hazirZamani: z(0), kaldirildi: null, isDurumu: 'tamamlandi', isDurumZamani: z(90), isIptalEdildi: false }), { hazir: z(0), sevk: z(90) });
    assert.deepEqual(sevkAni({ hazirZamani: z(0), kaldirildi: null, isDurumu: 'tamamlandi', isDurumZamani: z(90), isIptalEdildi: true }), { hazir: z(0), sevk: null });
    assert.deepEqual(sevkAni({ hazirZamani: z(0), kaldirildi: null, isDurumu: 'yolda', isDurumZamani: z(60), isIptalEdildi: false }), { hazir: z(0), sevk: null });
    assert.deepEqual(sevkAni({ hazirZamani: z(0), kaldirildi: z(30), isDurumu: null, isDurumZamani: null, isIptalEdildi: false }), { hazir: z(0), sevk: z(30) });
    assert.equal(sevkAni(null), null);
  });

  test('AKS-8: kartın anları zamana göre; aynı anda kabul, açılış, teslim, adım, sevk sırası; iptal teslim kapanmaz, red kapanır', () => {
    const anlar = kartAnlari({
      acilis: z(10),
      hammadde: [{ partiId: 1, lotNo: 'LT-1', malKabul: z(0), kullanim: null, beklemeDk: null }, { partiId: 2, lotNo: 'LT-2', malKabul: null, kullanim: null, beklemeDk: null }],
      teslimler: [
        { durum: 'teslim', gonderim: z(10), kapanis: z(20), miktar: '10.000', alinan: '9.000', kaynak: 'Kabul', hedef: 'Torna 1', gonderen: 'Depo A', kapatan: 'Operatör B' },
        { durum: 'red', gonderim: z(30), kapanis: z(35), miktar: '1.000', alinan: null, kaynak: 'Kabul', hedef: 'Torna 1' },
        { durum: 'iptal', gonderim: z(40), kapanis: z(41), miktar: '2.000', alinan: null, kaynak: 'Kabul', hedef: 'Freze 1' },
      ],
      adimlar: [{ id: 7, opNo: 10, istasyon: 'Torna 1', fason: false }, { id: 8, opNo: 20, istasyon: null, fason: true }],
      olaylar: [{ isEmriId: 7, zaman: z(20), olay: 'baslat', kisiId: 5 }, { isEmriId: 99, zaman: z(50), olay: 'bitir' }, { isEmriId: 7, zaman: z(47), olay: 'durdur', kisiId: 6, durusNedeniId: 3 }],
      sayimlar: [{ isEmriId: 7, zaman: z(45), tur: 'saglam', adet: 4 }, { isEmriId: 7, zaman: z(46), tur: 'saglam', adet: -1 }, { isEmriId: 7, zaman: z(48), tur: 'hurda', adet: 1, kisiId: 5, hurdaNedeniId: 4 }],
      fason: [{ isEmriId: 8, yon: 'gidis', zaman: z(60), adet: 3 }],
      sevk: { hazir: z(90), sevk: null },
      adlar: { kisi: new Map([[5, 'Operatör A']]), durus: new Map([[3, 'Takım değişimi']]), hurda: new Map([[4, 'Çap dışı']]) },
    });
    assert.deepEqual(anlar.filter((a) => a.kim !== null || a.neden !== null).map((a) => [a.tur, a.kim, a.neden]), [
      ['teslim_gonderildi', 'Depo A', null], ['teslim_alindi', 'Operatör B', null], ['baslat', 'Operatör A', null], ['durdur', null, 'Takım değişimi'], ['hurda', 'Operatör A', 'Çap dışı'],
    ], 'kişi ve neden adı haritadan; haritada olmayan null');
    assert.deepEqual(anlar.filter((a) => a.tur !== 'durdur' && a.tur !== 'hurda').map((a) => [a.zaman, a.tur, a.opNo, a.yer, a.miktar]), [
      [z(0), 'mal_kabul', null, 'LT-1', null],
      [z(10), 'kart_acildi', null, null, null],
      [z(10), 'teslim_gonderildi', null, 'Kabul → Torna 1', '10.000'],
      [z(20), 'teslim_alindi', null, 'Kabul → Torna 1', '9.000'],
      [z(20), 'baslat', 10, 'Torna 1', null],
      [z(30), 'teslim_gonderildi', null, 'Kabul → Torna 1', '1.000'],
      [z(35), 'teslim_reddedildi', null, 'Kabul → Torna 1', '1.000'],
      [z(40), 'teslim_gonderildi', null, 'Kabul → Freze 1', '2.000'],
      [z(45), 'saglam', 10, 'Torna 1', '4'],
      [z(46), 'saglam', 10, 'Torna 1', '-1'],
      [z(50), 'bitir', null, null, null],
      [z(60), 'fason_gidis', 20, 'Fason', '3'],
      [z(90), 'sevke_hazir', null, null, null],
    ]);
  });
});

describe('AKS-9 kartın adımdaki penceresi', () => {
  const adimi = { baslama: z(0), bitis: z(100) };
  test('kartın tek kartı: pencere adımın tamamı, hazırlık kartın', () => {
    assert.deepEqual(kartPenceresi(adimi, [{ zaman: z(10), kartin: true }, { zaman: z(20), kartin: true }]), { baslama: z(0), bitis: z(100), hazirlikKartin: true });
  });
  test('önce başka kart sayıldıysa pencere onun son sayımında açılır, hazırlık kartın değil; sonra sayıldıysa kartın son sayımında kapanır', () => {
    const sayimlar = [{ zaman: z(10), kartin: false }, { zaman: z(30), kartin: false }, { zaman: z(40), kartin: true }, { zaman: z(60), kartin: true }, { zaman: z(70), kartin: false }];
    assert.deepEqual(kartPenceresi(adimi, sayimlar), { baslama: z(30), bitis: z(60), hazirlikKartin: false });
  });
  test('kartın sayımı yoksa ya da adım başlamadıysa adımın penceresi', () => {
    assert.deepEqual(kartPenceresi(adimi, [{ zaman: z(10), kartin: false }]), { baslama: z(0), bitis: z(100), hazirlikKartin: true });
    assert.deepEqual(kartPenceresi({ baslama: null, bitis: null }, [{ zaman: z(10), kartin: true }]), { baslama: null, bitis: null, hazirlikKartin: true });
  });
  test('sürmekte olan adımda sonra sayım yoksa bitiş açık kalır (null)', () => {
    assert.deepEqual(kartPenceresi({ baslama: z(0), bitis: null }, [{ zaman: z(5), kartin: true }]), { baslama: z(0), bitis: null, hazirlikKartin: true });
  });
});

describe('AKS-10 kartın yeri, rotası ve lead', () => {
  const an = (dk: number, tur: Parameters<typeof kartKonumu>[1][number]['tur'], isEmriId: number | null = null) =>
    ({ zaman: z(dk), tur, isEmriId, opNo: isEmriId === null ? null : isEmriId * 10, yer: isEmriId === null ? null : 'Torna 1', miktar: null, kim: null, neden: null });
  const adimlar = [{ id: 1, opNo: 10, baslama: z(5), bitis: z(50) }, { id: 2, opNo: 20, baslama: z(60), bitis: null }, { id: 3, opNo: 30, baslama: null, bitis: null }];
  test('son an yeri söyler; sayım yeri değiştirmez; rota geçti, şimdi, sırada; lead açılıştan şimdiye açık', () => {
    const r = kartKonumu({ durum: 'acik', acilis: z(0) }, [an(0, 'kart_acildi'), an(5, 'baslat', 1), an(50, 'bitir', 1), an(60, 'ayar', 2), an(61, 'saglam', 2)], adimlar, z(100));
    assert.deepEqual(r.konum, { durum: 'ayarda', isEmriId: 2, opNo: 20, yer: 'Torna 1', beri: z(60) });
    assert.deepEqual(r.rota.map((x) => x.durum), ['gecti', 'simdi', 'sirada']);
    assert.deepEqual(r.rota.map((x) => [x.baslama, x.bitis]), [[z(5), z(50)], [z(60), null], [null, null]]);
    const h = kartKonumu({ durum: 'acik', acilis: z(0) }, [{ ...an(10, 'hurda', 1), miktar: '2' }, { ...an(11, 'hurda', 1), miktar: '1' }], adimlar, z(100));
    assert.deepEqual(h.rota.map((x) => x.hurdaAdet), [3, 0, 0], 'kartın hurda anları adımına toplanır');
    assert.deepEqual(r.rota.map((x) => [x.plan, x.taban]), [[null, null], [null, null], [null, null]], 'plan verilmezse yok');
    const plan = { baslangic: z(0), bitis: z(40) };
    const p = kartKonumu({ durum: 'acik', acilis: z(0) }, [], [{ ...adimlar[0]!, plan, taban: { baslangic: z(-30), bitis: z(10) } }], z(100));
    assert.deepEqual([p.rota[0]?.plan, p.rota[0]?.taban], [plan, { baslangic: z(-30), bitis: z(10) }], 'adımın canlı ve taban planı rotaya geçer (750 a)');
    assert.deepEqual(r.lead, { dk: 100, acik: true });
    assert.equal(r.sonAn?.tur, 'saglam');
  });
  test('teslim gönderimi yolda, alınması bekliyor; anı yoksa depoda', () => {
    assert.equal(kartKonumu({ durum: 'acik', acilis: z(0) }, [an(1, 'teslim_gonderildi')], adimlar, z(10)).konum.durum, 'yolda');
    assert.equal(kartKonumu({ durum: 'acik', acilis: z(0) }, [an(1, 'teslim_gonderildi'), an(2, 'teslim_alindi')], adimlar, z(10)).konum.durum, 'bekliyor');
    assert.deepEqual(kartKonumu({ durum: 'acik', acilis: z(0) }, [], adimlar, z(10)).konum, { durum: 'depoda', isEmriId: null, opNo: null, yer: null, beri: z(0) });
  });
  test('sevk lead\'i kapatır; açık olmayan kart kapandı, lead son anına kadar', () => {
    assert.deepEqual(kartKonumu({ durum: 'acik', acilis: z(0) }, [an(80, 'sevk')], adimlar, z(100)).lead, { dk: 80, acik: false });
    const k = kartKonumu({ durum: 'iptal', acilis: z(0) }, [an(30, 'baslat', 1)], adimlar, z(100));
    assert.equal(k.konum.durum, 'kapandi');
    assert.deepEqual(k.lead, { dk: 30, acik: false });
  });
});

describe('kartın lotundan sarf', () => {
  test('yalnız kartın lotundan üretime sarf toplanır; yoksa null', () => {
    const h = [
      hareket({ zaman: z(0), tur: 'cikis', miktar: '2.500', cikisNedeni: 'uretime_sarf' }),
      hareket({ zaman: z(1), tur: 'cikis', miktar: '1.000', cikisNedeni: 'uretime_sarf', partiId: 2 }),
      hareket({ zaman: z(2), tur: 'cikis', miktar: '0.250', cikisNedeni: 'uretime_sarf' }),
      hareket({ zaman: z(3), tur: 'transfer', miktar: '5.000' }),
    ];
    assert.equal(kartSarfi(h, 1), '2.750');
    assert.equal(kartSarfi(h, 3), null);
    assert.equal(kartSarfi(h, null), null);
  });
});

describe('akış verimi ekrandaki sürelerden (AKS-5 a)', () => {
  const sn = (saniye: number): string => new Date(Date.UTC(2026, 0, 5, 8, 0) + saniye * 1000).toISOString();
  test('saniyelik kayıtta işleme ve akış "0 dk" iken verim yok; ölçülebilir sürede oran yuvarlanmış dakikalardan', () => {
    const kisa = girdi({
      emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'bitti', baslama: sn(0), teslim: null, baslamaGunlu: false },
      adimlar: [adim({ id: 1, opNo: 10, baslama: sn(0), bitis: sn(2) })],
    });
    const k = emirAkisi(kisa).olculer;
    assert.equal(k.uretimAkis.dk, 0);
    assert.equal(k.islemeToplamDk, 0);
    assert.equal(k.akisVerimi, null);
    const uzun = girdi({
      emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'bitti', baslama: z(0), teslim: null, baslamaGunlu: false },
      adimlar: [adim({ id: 1, opNo: 10, baslama: z(0), bitis: z(30) }), adim({ id: 2, opNo: 20, baslama: z(60), bitis: z(100) })],
    });
    const u = emirAkisi(uzun).olculer;
    assert.equal(u.uretimAkis.dk, 100);
    assert.equal(u.islemeToplamDk, 70);
    assert.equal(u.akisVerimi, 0.7);
  });
});

describe('AKS-13 çalışma saati', () => {
  test('aralığın takvime düşen kısmı; takvim yoksa bütün aralık; ters aralık 0', () => {
    const t = [{ bas: 10, bit: 20 }, { bas: 30, bit: 40 }];
    assert.equal(calisilanSure(t, 15, 35), 10);
    assert.equal(calisilanSure(t, 0, 100), 20);
    assert.equal(calisilanSure(null, 15, 35), 20);
    assert.equal(calisilanSure(t, 35, 15), 0);
    assert.equal(calisilanSure([], 0, 100), 0);
  });
  test('istasyon takvimlerinin birleşimi sıralı ve örtüşmez', () => {
    assert.deepEqual(aralikBirlesimi([[{ bas: 30, bit: 40 }, { bas: 0, bit: 10 }], [{ bas: 5, bit: 15 }, { bas: 40, bit: 50 }]]),
      [{ bas: 0, bit: 15 }, { bas: 30, bit: 50 }]);
  });
});

describe('aramaMetni (AKS-3, AKS-5 a)', () => {
  test('Türkçe küçük harfe çevirir, ç ğ ı ö ş ü düz harfe iner', () => {
    assert.equal(aramaMetni(' Burç IŞIK İğne Ölçü '), 'burc isik igne olcu');
    assert.equal(aramaMetni('burc'), 'burc');
  });
});

describe('satış siparişi akışı (3429-1)', () => {
  const emir = (id: number, durum: SiparisAkisEmri['durum'], g: Partial<SiparisAkisEmri> = {}): SiparisAkisEmri => ({ id, no: `E-${String(id)}`, durum, adet: 10, planBitis: null, saglam: null, ...g });
  const kalem = (g: Partial<AkisKalemi> = {}): AkisKalemi => ({ sira: 1, miktar: 10, uretilir: true, emirler: [], sevkEdilen: 0, yolda: 0, ...g });

  test('SPA-1: teslimat işleri emre göre toplanır; iptal ve başka emrin işi sayılmaz, adedi boş iş emrin bütün ürünüdür', () => {
    const emirler = [emir(1, 'bitti', { saglam: 8 }), emir(2, 'basladi')];
    assert.deepEqual(kalemSevki(emirler, [
      { uretimEmriId: 1, durum: 'tamamlandi', adet: '3', iptal: false },
      { uretimEmriId: 1, durum: 'yolda', adet: '2.5', iptal: false },
      { uretimEmriId: 1, durum: 'tamamlandi', adet: '9', iptal: true },
      { uretimEmriId: 9, durum: 'tamamlandi', adet: '9', iptal: false },
      { uretimEmriId: 1, durum: 'havuzda', adet: '1', iptal: false },
      { uretimEmriId: 1, durum: 'tamamlandi', adet: null, iptal: false },
      { uretimEmriId: 2, durum: 'tamamlandi', adet: null, iptal: false },
    ]), { sevkEdilen: 3 + 8 + 10, yolda: 2.5 });
    // 3429-3 F4: emirsiz kalem kendi satırının sipariş kalemi sevklerini sayar; başka satırın ve emrin sevki sayılmaz.
    const satirin = [
      { uretimEmriId: null, satisSiparisSatiriId: 7, durum: 'tamamlandi', adet: '4', iptal: false },
      { uretimEmriId: null, satisSiparisSatiriId: 7, durum: 'yolda', adet: '1', iptal: false },
      { uretimEmriId: null, satisSiparisSatiriId: 7, durum: 'tamamlandi', adet: '5', iptal: true },
      { uretimEmriId: null, satisSiparisSatiriId: 8, durum: 'tamamlandi', adet: '6', iptal: false },
      { uretimEmriId: 1, durum: 'tamamlandi', adet: '3', iptal: false },
    ];
    assert.deepEqual(kalemSevki([], satirin, 7), { sevkEdilen: 4, yolda: 1 });
    assert.deepEqual(kalemSevki([], satirin), { sevkEdilen: 0, yolda: 0 }, 'satırsız (üretilen) kalem sipariş kalemini saymaz');
  });

  test('SPA-2: fatura durumu KDV hariç net tutarla; iade düşülür, başka para birimi karşılaştırılamaz, kuruş tam sayıyla', () => {
    const f = (tutar: string, tur: 'fatura' | 'iade' = 'fatura', paraBirimi = 'TRY') => ({ tur, paraBirimi, tutar });
    assert.equal(faturaDurumu('100.00', 'TRY', []), 'yok');
    assert.equal(faturaDurumu('100.00', 'TRY', [f('20', 'iade')]), 'yok', 'yalnız iade fatura sayılmaz');
    assert.equal(faturaDurumu('100.00', 'TRY', [f('99.99')]), 'kismi');
    assert.equal(faturaDurumu('100.00', 'TRY', [f('60'), f('40.00')]), 'tam');
    assert.equal(faturaDurumu('100.00', 'TRY', [f('110'), f('10.01', 'iade')]), 'kismi');
    assert.equal(faturaDurumu('100.00', 'TRY', [f('100', 'fatura', 'EUR')]), 'karsilastirilamaz');
    assert.equal(faturaDurumu(null, 'TRY', [f('100')]), 'karsilastirilamaz');
    assert.equal(faturaDurumu('9007199254740993.01', 'TRY', [f('9007199254740993.00')]), 'kismi', 'büyük tutarda kayan nokta şaşmaz');
  });

  test('SPA-3: aşama faturadan geriye; iptal edilen emir sayılmaz, üretilen kalemi olmayan sipariş onaylı kalır', () => {
    assert.equal(siparisAsamasi('taslak', [kalem()], 'yok'), 'taslak');
    assert.equal(siparisAsamasi('iptal', [kalem()], 'tam'), 'iptal');
    assert.equal(siparisAsamasi('kapandi', [kalem()], 'yok'), 'kapandi');
    assert.equal(siparisAsamasi('onayli', [kalem({ sevkEdilen: 2 })], 'tam'), 'faturalandi');
    // 5818: kararı verilmemiş ya da yenisi gitmemiş iade varken fatura tam olsa da sipariş bitmiş görünmez.
    const iadeli = (bekleyen: number, yerineBekleyen: number) => kalem({ sevkEdilen: 10, iade: { donen: 2, bekleyen, gonderilecek: 2 - bekleyen, yerineBekleyen, ek: 2 - bekleyen } });
    assert.deepEqual([iadeli(2, 0), iadeli(0, 2), iadeli(0, 0)].map((k) => siparisAsamasi('onayli', [k], 'tam')), ['kismi-sevk', 'kismi-sevk', 'faturalandi']);
    assert.equal(siparisAsamasi('onayli', [kalem({ sevkEdilen: 10 }), kalem({ uretilir: false, miktar: 1, sevkEdilen: 1 })], 'yok'), 'sevk-tamam');
    assert.equal(siparisAsamasi('onayli', [kalem({ yolda: 1 })], 'kismi'), 'kismi-sevk');
    assert.equal(siparisAsamasi('onayli', [kalem({ uretilir: false })], 'yok'), 'onayli');
    assert.equal(siparisAsamasi('onayli', [kalem()], 'yok'), 'emir-bekliyor');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'iptal')] })], 'yok'), 'emir-bekliyor');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'taslak')] }), kalem()], 'yok'), 'emir-acildi');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'planli')] }), kalem({ emirler: [emir(2, 'taslak', { planBitis: '2031-01-01T10:00:00.000Z' })] })], 'yok'), 'planlandi');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'planli')] }), kalem({ emirler: [emir(2, 'taslak', { planBitis: null, planEksikAdim: 1 })] })], 'yok'), 'emir-acildi', '5657: adımı plansız taslak emir planlanmış sayılmaz');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'basladi')] }), kalem()], 'yok'), 'uretimde');
    assert.equal(siparisAsamasi('onayli', [kalem({ emirler: [emir(1, 'bitti'), emir(2, 'iptal')] })], 'yok'), 'uretildi');
  });

  test('SPA-4: kapanış eksikleri üretilen ya da emirsiz kalemin teslim eksiği ve tam olmayan fatura; üretilmeyen "Üret" kaleminin sevki ölçülmez', () => {
    assert.deepEqual(kapanisEksikleri([kalem({ sevkEdilen: 10 }), kalem({ uretilir: false })], 'tam'), []);
    assert.deepEqual(kapanisEksikleri([kalem({ sira: 2, miktar: 2.5, sevkEdilen: 1, yolda: 1.5 })], 'yok'), ['Kalem 2: teslim edilen 1 / 2,5, 1,5 yolda.', FATURA_EKSIGI.yok]);
    assert.deepEqual(kapanisEksikleri([], 'karsilastirilamaz'), [FATURA_EKSIGI.karsilastirilamaz]);
    assert.deepEqual(kapanisEksikleri([], 'tam', ['ST-1', 'ST-2']), ['Açık satın alma talebi: ST-1, ST-2.'], '3429-3 F3: açık talep eksiktir');
    assert.deepEqual(kapanisEksikleri([
      kalem({ sira: 1, uretilir: false, karsilama: 'stok', sevkEdilen: 4 }), kalem({ sira: 2, uretilir: false, karsilama: 'satin-al', sevkEdilen: 10 }),
      kalem({ sira: 3, uretilir: false, karsilama: 'uret' }),
    ], 'tam'), ['Kalem 1: teslim edilen 4 / 10.'], '3429-3 F4: emirsiz kalemin sevki ölçülür; üretilmeyen "Üret" kalemi ölçülmez');
  });

  test('5657: kalemin plan bitişi açık emirlerin en geçi; biri bilinmiyorsa boş; ana kayıt, iptal ve (açık varken) biten sayılmaz', () => {
    const an = (g: number) => `2026-10-${String(g)}T10:00:00.000Z`;
    const e = (durum: string, g: number | null, ek: { ustKayit?: boolean; eksik?: number; enAz?: number } = {}) => ({
      durum, ustKayit: ek.ustKayit ?? false, plan: { bitis: g === null ? null : an(g), enAz: ek.enAz === undefined ? (g === null ? null : an(g)) : an(ek.enAz), eksikAdim: ek.eksik ?? 0, donusBilinmiyor: false },
    });
    assert.equal(kalemPlanBitisi([e('planli', 12), e('basladi', 15), e('bitti', 28), e('iptal', 29), e('basladi', null, { ustKayit: true })]).bitis, an(15));
    assert.deepEqual(kalemPlanBitisi([e('planli', 12), e('planli', null, { eksik: 2, enAz: 14 })]), { bitis: null, enAz: an(14), eksikAdim: 2, donusBilinmiyor: false });
    assert.equal(kalemPlanBitisi([e('bitti', 12), e('bitti', null)]).bitis, an(12));
    assert.equal(kalemPlanBitisi([{ durum: 'planli', ustKayit: false, plan: undefined }]).bitis, null);
    assert.equal(kalemPlanBitisi([]).bitis, null);
  });

  test('SPA-5: plan bitişi en geç bitiştir; sıra ve saat dilimi değiştirmez, boş değer atlanır, hiç yoksa null', () => {
    assert.equal(enGecBitis(['2026-10-15T14:00:00.000Z', '2026-10-17T08:00:00.000Z', '2026-10-16T09:00:00.000Z']), '2026-10-17T08:00:00.000Z');
    assert.equal(enGecBitis([undefined, '2026-10-16T07:00:00+03:00', null, '2026-10-16T05:00:00.000Z']), '2026-10-16T05:00:00.000Z', 'saat dilimine göre en geç');
    assert.equal(enGecBitis([null, undefined]), null);
    assert.equal(enGecBitis([]), null);
  });

  test('SPA-6: termin riski planın tesis gününe göre gün farkıdır; teslimi bitmiş, üretilmeyen ya da plansız kalemde ve onaysız siparişte yoktur', () => {
    const k = { uretilir: true, planBitis: '2026-10-22T21:30:00.000Z', termin: '2026-10-20', sevkEdilen: 0, miktar: 10 };
    assert.equal(kalemTerminRiski(k), 3, '22.10 21:30Z tesis saatinde 23.10 00:30 sayılır');
    assert.equal(kalemTerminRiski({ ...k, planBitis: '2026-10-20T20:00:00.000Z' }), null, 'termin günü içinde biten risk değil');
    assert.equal(kalemTerminRiski({ ...k, planBitis: '2026-10-20T21:30:00.000Z' }), 1);
    assert.equal(kalemTerminRiski({ ...k, sevkEdilen: 10 }), null);
    assert.equal(kalemTerminRiski({ ...k, uretilir: false }), null);
    assert.equal(kalemTerminRiski({ ...k, planBitis: null }), null);
    assert.equal(kalemTerminRiski({ ...k, termin: null }), null, 'terminsiz kalem gecikmez (4763)');
    assert.equal(siparisTerminRiski('onayli', [{ terminRiski: 2 }, { terminRiski: null }, { terminRiski: 5 }]), 5);
    assert.equal(siparisTerminRiski('onayli', [{ terminRiski: null }]), null);
    assert.equal(siparisTerminRiski('kapandi', [{ terminRiski: 5 }]), null);
  });
});

describe('4079 liste özeti', () => {
  const olcu = (dk: number | null) => ({ dk, acik: false });
  const adimOlcusu = (opNo: number, beklemeDk: number | null, islemeDk: number | null, fason = false) => ({
    isEmriId: opNo, opNo, istasyon: 'Torna 1', fason, beklemeDk, hazirlikDk: null, islemeDk, duraklamaDk: null, durusDk: null, fasonDk: fason ? 60 : null,
    saglamAdet: 0, cevrimBirimDk: null, standartBirimDk: null, standartHazirlikDk: null, terminGun: null,
  });
  const olculer = { uctanUca: olcu(null), hammaddeBekleme: olcu(30), uretimAkis: olcu(200), sevkBekleme: olcu(null), islemeToplamDk: 90, akisVerimi: 0.45 };
  test('dağılım türü başına toplar; hiç ölçülmeyen tür null kalır, sıfır uydurulmaz', () => {
    const o = listeOzeti({ olculer, adimlar: [adimOlcusu(10, 20, 50), adimOlcusu(20, null, 40)] });
    assert.deepEqual(o.dagilim, { hammadde: 30, bekleme: 20, hazirlik: null, isleme: 90, duraklama: null, durus: null, fason: null, sevk: null });
    assert.equal(o.uctanUca.dk, null);
    assert.equal(o.akisVerimi, 0.45);
  });
  test('sekiz türün her biri kendi alanından gelir; üretim akışı ve uçtan uca ayrı ölçülerdir', () => {
    const tam = (opNo: number, k: number) => ({
      ...adimOlcusu(opNo, 1 * k, 2 * k), hazirlikDk: 3 * k, duraklamaDk: 4 * k, durusDk: 5 * k, fasonDk: 6 * k,
    });
    const o = listeOzeti({
      olculer: { ...olculer, uctanUca: { dk: 900, acik: false }, uretimAkis: { dk: 700, acik: true }, sevkBekleme: olcu(80) },
      adimlar: [tam(10, 1), tam(20, 10)],
    });
    assert.deepEqual(o.dagilim, { hammadde: 30, bekleme: 11, hazirlik: 33, isleme: 22, duraklama: 44, durus: 55, fason: 66, sevk: 80 });
    assert.deepEqual(o.uctanUca, { dk: 900, acik: false });
    assert.deepEqual(o.uretimAkis, { dk: 700, acik: true });
  });
  test('en uzun bekleme beklemesi en uzun adımdır; fason adımda yer "Fason"; bekleme yoksa null', () => {
    assert.deepEqual(listeOzeti({ olculer, adimlar: [adimOlcusu(10, 20, 50), adimOlcusu(20, 70, null, true), adimOlcusu(30, 40, 10)] }).enUzunBekleme,
      { opNo: 20, istasyon: 'Fason', dk: 70 });
    assert.equal(listeOzeti({ olculer, adimlar: [adimOlcusu(10, null, 50), adimOlcusu(20, 0, 5)] }).enUzunBekleme, null);
  });
});

describe('4494 D3 kartsız sayım', () => {
  const say = (isEmriId: number | null, tur: 'saglam' | 'hurda', adet: number, refakatPartisiId: number | null) => ({ isEmriId, zaman: '2026-12-14T08:00:00Z', tur, adet, refakatPartisiId });
  test('kartsız sayım adım başına net toplanır; kartla sayım ve adımsız sayım girmez; kartsızı olmayan adım listede yok', () => {
    assert.deepEqual(kartsizSayimlar([say(7, 'saglam', 3, 41), say(7, 'saglam', 2, null), say(7, 'saglam', 3, null), say(7, 'hurda', 1, null), say(8, 'saglam', 4, 41), say(null, 'saglam', 9, null)]),
      [{ isEmriId: 7, saglam: 5, hurda: 1 }]);
    assert.deepEqual(kartsizSayimlar([say(7, 'saglam', 2, null), say(7, 'saglam', -2, null)]), [], 'düzeltmeyle sıfırlanan kartsız sayım yazılmaz');
    assert.deepEqual(kartsizSayimlar([]), []);
  });
});

describe('AKS-15 ters sıra (4924)', () => {
  const T = { dk: null, acik: false, ters: true };
  const BOS = { dk: null, acik: false };
  const sarf = (dkk: number, partiId = 7) => hareket({ zaman: z(dkk), tur: 'cikis', miktar: '1', malzemeId: 900, partiId, cikisNedeni: 'uretime_sarf' });
  const kur = (malKabul: number, ek: { sevk?: AkisGirdisi['sevk']; durum?: string; gunlu?: boolean; ikinci?: number; sarflar?: AkisHareketi[] } = {}) => emirAkisi(girdi({
    simdi: z(5000),
    emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: ek.durum ?? 'basladi', baslama: z(100), teslim: null, baslamaGunlu: ek.gunlu ?? false },
    adimlar: [adim({ id: 1, opNo: 10, baslama: z(100) })],
    hareketler: ek.sarflar ?? [sarf(4000)],
    partiGirisleri: new Map([[7, { lotNo: 'LT-1', malKabul: z(malKabul) }], ...(ek.ikinci === undefined ? [] : [[8, { lotNo: 'LT-2', malKabul: z(ek.ikinci) }] as const])]),
    sevk: ek.sevk ?? null,
  }));

  test('mal kabul üretimin başlamasından sonraysa uçtan uca ve hammadde bekleme terstir, sürerken de; eşit an değildir', () => {
    for (const s of [kur(101), kur(101, { sevk: { hazir: z(300), sevk: z(400) } })]) {
      assert.deepEqual([s.olculer.uctanUca, s.olculer.hammaddeBekleme], [T, T]);
      assert.deepEqual(s.hammadde.map((h) => [h.beklemeDk, h.ters]), [[null, true]]);
      assert.equal(s.seritler.some((x) => x.anahtar === 'hammadde'), false);
      assert.equal(s.damgalar.malKabul, z(101), 'an olduğu gibi kalır');
      assert.equal(listeOzeti(s).dagilim.hammadde, null, 'toplama girmez');
    }
    assert.deepEqual([kur(100).olculer.hammaddeBekleme, kur(100).olculer.uctanUca], [{ dk: 0, acik: false }, { dk: 4900, acik: true }]);
    assert.equal(kur(100).hammadde[0]!.ters, undefined);
    assert.deepEqual(kur(101, { durum: 'iptal' }).olculer.uctanUca, BOS, 'iptal emirde sevk yoksa ölçü de yok');
  });

  test('sevk mal kabulden ya da hazırdan önceyse terstir', () => {
    const s = kur(50, { sevk: { hazir: z(60), sevk: z(40) } }).olculer;
    assert.deepEqual([s.uctanUca, s.sevkBekleme, s.hammaddeBekleme], [T, T, { dk: 50, acik: false }]);
    assert.deepEqual(kur(50, { sevk: { hazir: z(60), sevk: z(60) } }).olculer.sevkBekleme, { dk: 0, acik: false });
  });

  test('yalnız günüyle bilinen başlamada aynı günün mal kabulü ters değildir, bekleme bilinmez; ertesi gün gelen terstir', () => {
    for (const dkk of [50, 400]) {
      const s = kur(dkk, { gunlu: true, sevk: { hazir: z(1000), sevk: z(1100) } });
      assert.deepEqual([s.olculer.hammaddeBekleme, s.olculer.uctanUca], [BOS, { dk: 1100 - dkk, acik: false }]);
      assert.deepEqual(s.hammadde.map((h) => [h.beklemeDk, h.ters]), [[null, undefined]]);
      assert.equal(s.seritler.some((x) => x.anahtar === 'hammadde'), false);
    }
    assert.deepEqual(kur(1600, { gunlu: true }).olculer.hammaddeBekleme, T);
  });

  test('üretim sürerken gelen ikinci parti yalnız kendi sarfıyla ölçülür', () => {
    const ikinci = (sarflar: AkisHareketi[]) => { const s = kur(0, { ikinci: 1000, sarflar }); const h = s.hammadde.find((x) => x.partiId === 8)!; return [s.olculer.uctanUca.ters, h.kullanim, h.beklemeDk, h.ters]; };
    assert.deepEqual(ikinci([sarf(100), sarf(1300, 8)]), [undefined, z(1300), 300, undefined]);
    assert.deepEqual(ikinci([sarf(100), sarf(900, 8)]), [undefined, z(900), null, true]);
    assert.deepEqual(ikinci([sarf(100), hareket({ zaman: z(1100), tur: 'transfer', miktar: '1', malzemeId: 900, partiId: 8 })]), [undefined, null, null, undefined]);
  });

  test('üretim lotunun partisi dolduğu mal kabul partisiyle yazılır; sarfı o partinindir', () => {
    const lotlu = (kaynak: number[]) => emirAkisi(girdi({
      simdi: z(5000), emir: { id: 1, emirNo: 'UE-1', malzemeNo: 100, adet: 10, durum: 'basladi', baslama: z(100), teslim: null, baslamaGunlu: false },
      adimlar: [adim({ id: 1, opNo: 10, baslama: z(100) })],
      hareketler: [sarf(100), hareket({ zaman: z(850), tur: 'transfer', miktar: '1', malzemeId: 900, partiId: 8 }), sarf(900, 9)],
      partiGirisleri: new Map([[7, { lotNo: 'LT-1', malKabul: z(0) }], [8, { lotNo: 'LT-2', malKabul: z(1000) }], [9, { lotNo: 'UL-9', malKabul: null }]]),
      partiKaynaklari: new Map([[9, kaynak]]),
    })).hammadde.map((h) => [h.lotNo, h.kullanim, h.ters]);
    assert.deepEqual(lotlu([8]), [['LT-1', z(100), undefined], ['LT-2', z(900), true]]);
    assert.deepEqual(lotlu([7, 8]), [['LT-1', z(100), undefined], ['LT-2', z(900), true]], 'birleşen lot iki kaynağa da yazılır');
  });

  test('kart işin bitişinden sonra açıldıysa lead terstir', () => {
    const sevk = { zaman: z(40), tur: 'sevk' as const, isEmriId: null, opNo: null, yer: null, miktar: null, kim: null, neden: null };
    assert.deepEqual(kartKonumu({ durum: 'acik', acilis: z(50) }, [sevk], [], z(100)).lead, T);
  });
});
