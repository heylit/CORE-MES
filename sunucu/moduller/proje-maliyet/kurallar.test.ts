import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  defteriUygula, dondurulacaklar, eksikKalemler, isEmriKaydi, gecikmeCezasi, gecikmeGunu, gercekBilesenFiyatlari, gercekCiftTutarlari, bilesenTutariBilinmiyor, gostergeler, haftaBasi, haftalikBirikim, iscilikTutari, kalemKirilimi, karRiski,
  faturaDurumu, gelirAdedi, kalemdenFazlaAdet, kalemGelirPaylari, kalemGelirleri, planGelirPaylari, projeGeliri, saatTutari, sapanIsEmirleri, tahminiBitis, tamamlanmaOrani, MASRAF_IPTAL, MASRAF_KATEGORI, MASRAF_SATIN_ALMA, MASRAF_YOK, masrafSayilmaz, TABAN_EMIRSIZ, TABAN_GEREKCE, aramaKalibi, maliyetFarki, masrafReddi, tabanKarari,
} from './kurallar.ts';
import { fasonEksikleri, faturalananTutar } from './kurallar.ts';
import type { FaturaDurumu, FaturaPayi, GelirPayi, IsEmriGirdisi, MaliyetKaydi } from './kurallar.ts';
import { butceTl, iscilikHaricKatki, iscilikPlaniEksik, planTarihiEksik, beklemeFinansmani, genelGiderEksikleri, genelGiderTutari, genelGiderYukAlir, gercekTalasAdedi, gunlukFaizOrani, malzemePlani, tahminiIsEmriMaliyeti } from './kurallar.ts';
import { MALIYET_KALEMLERI, PROJE_MASRAF_KATEGORILERI } from '#paylasilan/sozlesme/proje-maliyet.ts';
import type { MalzemeBileseni } from './kurallar.ts';
import { MASRAF_KAPALI_PROJE, dondurulacakMalzemeler, katkiKalemleri, projeMasrafReddi, telafiPayi } from './kurallar.ts';

const isEmri = (id: number, bitisZamani: string | null = null) => ({ isEmriId: id, emirNo: `UE-${id}`, opNo: 10, istasyonAd: null, bitisZamani });
const kayit = (k: Partial<MaliyetKaydi>): MaliyetKaydi => ({
  isEmri: isEmri(1), ucretler: {}, bitti: false, adet: 10, saglam: null, planTarihi: null, gercekTarihi: null, plan: {}, gercek: {}, ...k,
});

describe('proje-maliyet kuralları', () => {
  test('PM-01: süre x saat maliyeti; biri yoksa null; işçilikte bir kişinin maliyeti yoksa toplam null, katılım yoksa 0', () => {
    assert.equal(saatTutari(90, 200), 300);
    assert.equal(saatTutari(null, 200), null);
    assert.equal(saatTutari(90, null), null);
    assert.equal(iscilikTutari([{ dakika: 60, saatMaliyeti: 100 }, { dakika: 30, saatMaliyeti: 80 }]), 140);
    assert.equal(iscilikTutari([{ dakika: 60, saatMaliyeti: 100 }, { dakika: 30, saatMaliyeti: null }]), null);
    assert.equal(iscilikTutari([]), 0);
  });

  test('PM-02: bitmiş iş 1, açık iş sağlam/adet (0..1), sayımsız 0', () => {
    assert.equal(tamamlanmaOrani({ bitti: true, adet: 10, saglam: 3 }), 1);
    assert.equal(tamamlanmaOrani({ bitti: false, adet: 10, saglam: 4 }), 0.4);
    assert.equal(tamamlanmaOrani({ bitti: false, adet: 10, saglam: 15 }), 1);
    assert.equal(tamamlanmaOrani({ bitti: false, adet: 10, saglam: null }), 0);
    assert.equal(tamamlanmaOrani({ bitti: false, adet: 0, saglam: 2 }), 0);
  });

  test('PM-03: bir kayıtta planı ya da gerçeği bilinmeyen kalem eksik sayılır; anahtarı olmayan kalem eksik değildir', () => {
    const kayitlar = [
      kayit({ plan: { isleme: 100, iscilik: null }, gercek: { isleme: 120, iscilik: 50 } }),
      kayit({ plan: { fason: 10 }, gercek: { fason: null } }),
    ];
    assert.deepEqual(eksikKalemler(kayitlar), ['fason', 'iscilik']);
  });

  test('PM-05: kalem kırılımı bugüne kadarki plana göre sapma verir; bilinmeyen taraf null; kayıt yoksa hepsi null', () => {
    const kayitlar = [
      kayit({ bitti: true, plan: { isleme: 100 }, gercek: { isleme: 130 } }),
      kayit({ saglam: 5, plan: { isleme: 200, fason: null }, gercek: { isleme: 50, fason: 30 } }),
    ];
    const kirilim = kalemKirilimi(kayitlar);
    const isleme = kirilim.find((k) => k.kalem === 'isleme')!;
    // Bugüne kadarki plan 100 + 200 x 0,5 = 200; gerçek 180.
    assert.equal(isleme.plan, 300);
    assert.equal(isleme.gerceklesen, 180);
    assert.equal(isleme.sapmaOrani, -0.1);
    const fason = kirilim.find((k) => k.kalem === 'fason')!;
    assert.deepEqual([fason.plan, fason.gerceklesen, fason.sapmaOrani], [null, 30, null]);
    const malzeme = kirilim.find((k) => k.kalem === 'malzeme')!;
    assert.deepEqual([malzeme.plan, malzeme.gerceklesen, malzeme.sapmaOrani], [0, 0, null]);
    assert.ok(kalemKirilimi([]).every((k) => k.plan === null && k.gerceklesen === null && k.sapmaOrani === null));
  });

  test('PM-06: haftalık birikim pazartesiden, boşluksuz; tarihi olmayan taraf girmez', () => {
    assert.equal(haftaBasi('2026-10-19'), '2026-10-19');
    assert.equal(haftaBasi('2026-10-25'), '2026-10-19');
    assert.equal(haftaBasi('2026-10-18'), '2026-10-12');
    const kayitlar = [
      kayit({ bitti: true, planTarihi: '2026-10-06', gercekTarihi: '2026-10-08', plan: { isleme: 100 }, gercek: { isleme: 90 } }),
      kayit({ planTarihi: '2026-10-21', gercekTarihi: '2026-10-19', plan: { isleme: 50 }, gercek: { isleme: 20 } }),
      kayit({ planTarihi: null, gercekTarihi: null, plan: { isleme: 999 }, gercek: { isleme: 999 } }),
    ];
    assert.deepEqual(haftalikBirikim(kayitlar, ['isleme']), [
      { hafta: '2026-10-05', planBirikimli: 100, gerceklesenBirikimli: 90 },
      { hafta: '2026-10-12', planBirikimli: 100, gerceklesenBirikimli: 90 },
      { hafta: '2026-10-19', planBirikimli: 150, gerceklesenBirikimli: 110 },
    ]);
    assert.deepEqual(haftalikBirikim([], ['isleme']), []);
  });

  test('PM-07, PM-08: tahmini bitiş ve gecikme günü', () => {
    const acik = kayit({ planTarihi: '2026-10-25' });
    const gecmisPlan = kayit({ planTarihi: '2026-10-10' });
    const biten = kayit({ bitti: true, gercekTarihi: '2026-10-12' });
    assert.equal(tahminiBitis([acik, biten], '2026-10-19'), '2026-10-25');
    assert.equal(tahminiBitis([gecmisPlan], '2026-10-19'), '2026-10-19');
    assert.equal(tahminiBitis([biten], '2026-10-19'), '2026-10-12');
    assert.equal(tahminiBitis([kayit({ planTarihi: null })], '2026-10-19'), null);
    assert.equal(tahminiBitis([], '2026-10-19'), null);
    assert.equal(gecikmeGunu('2026-10-25', '2026-10-20'), 5);
    assert.equal(gecikmeGunu('2026-10-15', '2026-10-20'), 0);
    assert.equal(gecikmeGunu(null, '2026-10-20'), null);
  });

  test('PM-09: kâr riski = katkı x oran x gün; zarardaki işte 0; bilinmeyen null', () => {
    assert.equal(karRiski(100_000, 0.3, 5), 1500);
    assert.equal(karRiski(-5000, 0.3, 5), 0);
    assert.equal(karRiski(null, 0.3, 5), null);
    assert.equal(karRiski(100_000, 0.3, null), null);
  });

  test('PM-10: gecikme cezası tavanla sınırlı; tavan boşsa %10; oran yoksa null', () => {
    assert.equal(gecikmeCezasi(100_000, 0.5, null, 4), 2000);
    assert.equal(gecikmeCezasi(100_000, 0.5, 1, 4), 1000);
    // 1557 a: tavan boşken sınırsız değil, plan motoruyla aynı %10.
    assert.equal(gecikmeCezasi(100_000, 0.5, null, 30), 10_000);
    assert.equal(gecikmeCezasi(100_000, 0.5, 50, 30), 15_000);
    assert.equal(gecikmeCezasi(100_000, 0.5, 0, 4), 0);
    assert.equal(gecikmeCezasi(100_000, null, 10, 4), null);
  });

  test('PM-11: en çok sapan iş emirleri artı sapmayla sıralı, neden en çok sapan kalem; üretim emri kaydı girmez', () => {
    const kayitlar = [
      kayit({ isEmri: isEmri(1), bitti: true, plan: { isleme: 100, ayar: 20 }, gercek: { isleme: 110, ayar: 60 } }),
      kayit({ isEmri: isEmri(2), bitti: true, plan: { isleme: 100 }, gercek: { isleme: 90 } }),
      kayit({ isEmri: isEmri(3), saglam: 5, plan: { isleme: 100, fason: 50 }, gercek: { isleme: 50, fason: 100 } }),
      kayit({ isEmri: null, bitti: true, plan: { malzeme: 10 }, gercek: { malzeme: 500 } }),
    ];
    const sonuc = sapanIsEmirleri(kayitlar, ['malzeme', 'isleme', 'ayar', 'fason']);
    assert.deepEqual(sonuc.map((s) => [s.isEmriId, s.sapma, s.neden]), [[3, 75, 'fason'], [1, 50, 'ayar']]);
  });

  test('PM-04, PM-12: göstergeler; bütçe yoksa hedef plan; gelir yoksa katkı null; kayıt yoksa maliyet null', () => {
    const kayitlar = [
      kayit({ bitti: true, plan: { isleme: 400 }, gercek: { isleme: 500 } }),
      kayit({ saglam: 0, plan: { isleme: 600 }, gercek: { isleme: 0 } }),
    ];
    const g = gostergeler(kayitlar, ['isleme'], 2000, null, true);
    assert.deepEqual(g, {
      plan: 1000, gerceklesen: 500, bugunePlan: 400, kalanPlan: 600, hedef: 1000, sapma: 100,
      katkiPayi: 900, katkiOrani: 0.45, planlananKatkiOrani: 0.5,
    });
    assert.equal(gostergeler(kayitlar, ['isleme'], 2000, 1200, true).planlananKatkiOrani, 0.4);
    // #10: maliyet eksikken katkı payı ve oranları bilinmez; eksik maliyetle gelirin tamamı katkı gösterilmez.
    const eksik = gostergeler(kayitlar, ['isleme'], 2000, null, false);
    assert.deepEqual([eksik.plan, eksik.katkiPayi, eksik.katkiOrani, eksik.planlananKatkiOrani], [1000, null, null, null]);
    assert.equal(gostergeler(kayitlar, ['isleme'], 2000, 1200, false).planlananKatkiOrani, 0.4);
    assert.equal(gostergeler(kayitlar, ['isleme'], null, null, true).katkiPayi, null);
    const bos = gostergeler([], ['isleme'], 2000, 1500, true);
    assert.deepEqual([bos.plan, bos.gerceklesen, bos.katkiPayi, bos.hedef, bos.planlananKatkiOrani], [null, null, null, 1500, 0.25]);
    // 3765: maliyet eksikken toplama giren kalemlerde tutar yoksa (yalnız fason 0) toplam ve sapma 0 TL değil, bilinmez.
    const sifirlar = [kayit({ plan: { isleme: null, fason: 0 }, gercek: { isleme: null, fason: 0 } })];
    const bilinmez = gostergeler(sifirlar, ['fason'], 2000, null, false);
    assert.deepEqual([bilinmez.plan, bilinmez.gerceklesen, bilinmez.bugunePlan, bilinmez.sapma, bilinmez.hedef], [null, null, null, null, null]);
    assert.equal(gostergeler(sifirlar, ['fason'], 2000, 1500, false).hedef, 1500);
    // Bütün kalemler bilinip sıfırsa sıfır gerçektir.
    assert.equal(gostergeler([kayit({ plan: { fason: 0 }, gercek: { fason: 0 } })], ['fason'], 2000, null, true).gerceklesen, 0);
  });

  test('PM-36 proje geliri (226 a, 225): emir adedi x satır birim fiyatı x kur; iptal siparişin satırı 0; bağlı emir yoksa, fiyat ya da kur yoksa bilinmez', () => {
    const pay = (adet: number, birimFiyat: number | null, kur: number | null, iptal = false): GelirPayi => ({ adet, birimFiyat, kur, iptal, fatura: null });
    assert.deepEqual(projeGeliri([pay(4, 250, 1), pay(2, 10, 30)]), { gelir: 1600, kurFarki: 0 });
    assert.equal(projeGeliri([pay(4, 250, 1, true)]).gelir, 0);
    assert.equal(projeGeliri([pay(4, 250, 1, true), pay(1, null, 1, true)]).gelir, 0);
    assert.deepEqual(projeGeliri([]), { gelir: null, kurFarki: null });
    assert.deepEqual(projeGeliri([pay(4, null, 1)]), { gelir: null, kurFarki: null });
    assert.deepEqual(projeGeliri([pay(4, 250, null)]), { gelir: null, kurFarki: null });
  });

  test('PM-38 (1398 a): faturalanan kısım fatura kuruyla, kalanı bugünün kuruyla; kur farkı ayrı ve gelire eklenmez', () => {
    // 10 adet x 100 EUR = 1000 EUR; %40'ı 30 kuruyla faturalandı, bugün 35: gelir 400 x 30 + 600 x 35 = 33.000; kur farkı 400 x 5 = 2.000.
    const fatura: FaturaDurumu = { oran: 0.4, kur: 30 };
    assert.deepEqual(projeGeliri([{ adet: 10, birimFiyat: 100, kur: 35, iptal: false, fatura }]), { gelir: 33000, kurFarki: 2000 });
    // TL güçlenirse kur farkı eksidir; tamamı faturalıysa bugünün kuru gelire girmez.
    assert.deepEqual(projeGeliri([{ adet: 10, birimFiyat: 100, kur: 28, iptal: false, fatura: { oran: 1, kur: 30 } }]), { gelir: 30000, kurFarki: -2000 });
    // Eski hesap (hepsi bugünün kuru) = gelir + kur farkı.
    const { gelir, kurFarki } = projeGeliri([{ adet: 10, birimFiyat: 100, kur: 35, iptal: false, fatura }]);
    assert.equal((gelir ?? 0) + (kurFarki ?? 0), 35000);
  });

  test('PM-36a (4370, kullanıcı 10.12): gelir kalem adedini aşmaz; kalem en ilerideki emirden dağıtılır, fazla en geridekinde; kalem içinde bugünkü gibi', () => {
    const pay = (adet: number, kalemPayi: number | null = null, o: Partial<GelirPayi> = {}): GelirPayi =>
      ({ adet, birimFiyat: 10, kur: 1, iptal: false, fatura: null, kalemPayi, ...o });
    const e = (emirId: number, durum: string, adet: number) => ({ emirId, durum, adet });
    // Kalem 1000, tek emir 1200: gelir 1000 x fiyat, fazla 200.
    const tek = kalemGelirPaylari(1000, [e(1, 'planli', 1200)]).get(1)!;
    assert.deepEqual(projeGeliri([pay(1200, tek)]), { gelir: 10000, kurFarki: 0 });
    assert.equal(kalemdenFazlaAdet([pay(1200, tek)]), 200);
    // Onayın açtığı dokunulmamış taslak (10) ve üretilip biten emir (10), kalem 10: gelir bitende, fazla taslakta (bölünmez).
    assert.deepEqual([...kalemGelirPaylari(10, [e(1, 'taslak', 10), e(2, 'bitti', 10)])], [[1, 0], [2, 10]]);
    // Sıra: biten, başlamış, planlı, taslak; eşitte önce açılan. 600 + 600 planlı: 600 + 400.
    assert.deepEqual([...kalemGelirPaylari(1000, [e(5, 'planli', 600), e(4, 'planli', 600)])], [[5, 400], [4, 600]]);
    assert.deepEqual([...kalemGelirPaylari(10, [e(1, 'taslak', 4), e(2, 'planli', 4), e(3, 'basladi', 4), e(4, 'bitti', 4)])], [[1, 0], [2, 2], [3, 4], [4, 4]]);
    // Risk k1: önce biten ama kimliği büyük emir payını korur; taslak sonradan üretilip bitse de kaymaz. Başlamışta önce başlayan.
    const bit = (emirId: number, bitis: string) => ({ emirId, durum: 'bitti', adet: 10, baslama: '2026-12-01 08:00:00+03', bitis });
    assert.deepEqual([...kalemGelirPaylari(10, [bit(1, '2026-12-09 10:00:00+03'), bit(2, '2026-12-05 10:00:00+03')])], [[1, 0], [2, 10]]);
    const bas = (emirId: number, baslama: string) => ({ emirId, durum: 'basladi', adet: 10, baslama, bitis: null });
    assert.deepEqual([...kalemGelirPaylari(10, [bas(1, '2026-12-09 10:00:00+03'), bas(2, '2026-12-05 10:00:00+03')])], [[1, 0], [2, 10]]);
    // Kesirli saniye ve farklı ofset metin sırasıyla değil anla karşılaştırılır.
    assert.deepEqual([...kalemGelirPaylari(10, [bit(1, '2026-12-05 08:00:00.5+03'), bit(2, '2026-12-05 08:00:00+03')])], [[1, 0], [2, 10]]);
    assert.deepEqual([...kalemGelirPaylari(10, [bit(1, '2026-12-05 08:00:00+03'), bit(2, '2026-12-05 04:30:00+00')])], [[1, 0], [2, 10]]);
    // Kalem içinde: 800 bugünkü gibi; fazla yok (null, sıfır yazılmaz).
    assert.deepEqual(projeGeliri([pay(800, kalemGelirPaylari(1000, [e(1, 'planli', 800)]).get(1)!)]), { gelir: 8000, kurFarki: 0 });
    assert.equal(kalemdenFazlaAdet([pay(800, 800)]), null);
    // Değişmez: kalemin emirlerinin gelir adedi toplamı kalem miktarını aşmaz, emir adedini de aşmaz.
    for (const l of [[e(1, 'planli', 1200)], [e(1, 'taslak', 600), e(2, 'bitti', 600)], [e(1, 'planli', 700), e(2, 'planli', 300)]]) {
      const m = kalemGelirPaylari(1000, l);
      assert.ok([...m.values()].reduce((t, x) => t + x, 0) <= 1000 + 1e-9);
      for (const x of l) assert.ok(m.get(x.emirId)! <= x.adet);
    }
    // Faturalı döviz kalem: oran ve kur hesabı aynı, yalnız adet sınırlı (PM-38 örneği 12 adet, kalem 10).
    const fatura: FaturaDurumu = { oran: 0.4, kur: 30 };
    assert.deepEqual(projeGeliri([{ adet: 12, birimFiyat: 100, kur: 35, iptal: false, fatura, kalemPayi: 10 }]), { gelir: 33000, kurFarki: 2000 });
    // Miktarı bilinmeyen kalem ve kalemsiz pay: sınır yok (bugünkü); iptal siparişte fazla sayılmaz.
    assert.deepEqual([...kalemGelirPaylari(0, [e(1, 'planli', 1200)])], [[1, 1200]]);
    assert.equal(gelirAdedi({ adet: 1200, kalemPayi: null }), 1200);
    assert.equal(kalemdenFazlaAdet([pay(1200, 1000, { iptal: true })]), null);
    assert.equal(kalemdenFazlaAdet([]), null);
  });

  test('PM-36b (4675): biten emir gelire kapanış sağlamıyla girer; telafi eksiği kapatır ve ayrıca pay almaz; fazla, sağlam adetten ölçülür', () => {
    const e = (emirId: number, durum: string, adet: number, saglam: number | null = null) => ({ emirId, durum, adet, saglam });
    const t = (kaynakEmirId: number, durum: string, adet: number, saglam: number | null = null, emirId = 90) => ({ emirId, kaynakEmirId, durum, adet, saglam });
    const paylar = (miktar: number, emirler: ReturnType<typeof e>[], telafiler: ReturnType<typeof t>[] = []) =>
      [...kalemGelirleri(miktar, emirler, telafiler)].map(([id, g]) => [id, g.adet, g.pay]);
    // 100 siparişin 97'si sağlam: gelir 97 x 250; eksik 3 "fazla" görünmez.
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97)]), [[1, 97, 97]]);
    const pay = (adet: number, kalemPayi: number): GelirPayi => ({ adet, kalemPayi, birimFiyat: 250, kur: 1, iptal: false, fatura: null });
    assert.equal(projeGeliri([pay(97, 97)]).gelir, 24250);
    assert.equal(kalemdenFazlaAdet([pay(97, 97)]), null);
    // Hiç sağlamı olmayan: bilinen sıfır. Kaydı olmayan eski emir (null) ve açık emir adediyle.
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 0)]), [[1, 0, 0]]);
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100)]), [[1, 100, 100]]);
    assert.deepEqual(paylar(100, [e(1, 'basladi', 100, 5)]), [[1, 100, 100]]);
    // Emir adedinden çok sağlam geliri emir adedinin üstüne çıkarmaz.
    assert.deepEqual(paylar(200, [e(1, 'bitti', 100, 105)]), [[1, 100, 100]]);
    // Boşalan adet sıradaki emre geçer.
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97), e(2, 'taslak', 100)]), [[1, 97, 97], [2, 100, 3]]);
    // Telafi: açıkken adediyle, bitince sağlamıyla; kaynağı aşmaz, taslağa ikinci kez yer açmaz (Risk K1).
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97)], [t(1, 'planli', 3)]), [[1, 100, 100]]);
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97)], [t(1, 'bitti', 3, 2)]), [[1, 99, 99]]);
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97)], [t(1, 'bitti', 5, 5)]), [[1, 100, 100]]);
    assert.deepEqual(paylar(100, [e(1, 'bitti', 100, 97), e(2, 'taslak', 100)], [t(1, 'planli', 3)]), [[1, 100, 100], [2, 100, 0]]);
    // Kaynak açıkken telafi eklenmez. Artan telafi kalemin öteki biten emrinin (partinin) eksiğine gider.
    assert.deepEqual(paylar(100, [e(1, 'basladi', 100)], [t(1, 'planli', 3)]), [[1, 100, 100]]);
    assert.deepEqual(paylar(100, [e(1, 'bitti', 50, 48), e(2, 'bitti', 50, 49)], [t(2, 'bitti', 3, 3)]), [[1, 50, 50], [2, 50, 50]]);
    // İki biten emir de eksikken telafi önce kendi kaynağını doldurur, kimliği küçük olanı değil.
    assert.deepEqual(paylar(100, [e(1, 'bitti', 50, 48), e(2, 'bitti', 50, 49)], [t(2, 'bitti', 1, 1)]), [[1, 48, 48], [2, 50, 50]]);
    // 5146: planda telafi, kapattığı adedin payını kaynaktan alır; toplam aynı kalır. Kapattığı eksik yoksa haritada yoktur.
    const plan = (miktar: number, emirler: ReturnType<typeof e>[], telafiler: ReturnType<typeof t>[]) => [...planGelirPaylari(miktar, emirler, telafiler)];
    assert.deepEqual(plan(100, [e(1, 'bitti', 100, 97)], [t(1, 'planli', 5)]), [[1, 97], [90, 3]]);
    assert.deepEqual(plan(100, [e(1, 'basladi', 100)], [t(1, 'planli', 3)]), [[1, 100]]);
    assert.deepEqual(plan(100, [e(1, 'bitti', 50, 48), e(2, 'bitti', 50, 49)], [t(2, 'planli', 3)]), [[1, 48], [2, 49], [90, 3]], 'artanı öteki partiden');
    assert.deepEqual(plan(100, [e(1, 'bitti', 100, 90)], [t(1, 'bitti', 4, 4, 91), t(1, 'planli', 6, null, 92)]), [[1, 90], [91, 4], [92, 6]]);
    // Kalem 98: kaynağın 97 sağlamı önce sayılır, telafiye 1 kalır; kalemi dolduran kaynakta telafiye hiç kalmaz.
    assert.deepEqual(plan(98, [e(1, 'bitti', 100, 97)], [t(1, 'planli', 3)]), [[1, 97], [90, 1]]);
    assert.deepEqual(plan(95, [e(1, 'bitti', 100, 97)], [t(1, 'planli', 3)]), [[1, 95]]);
    assert.deepEqual(plan(98, [e(1, 'bitti', 100, 97)], [t(1, 'planli', 1, null, 91), t(1, 'planli', 2, null, 92)]), [[1, 97], [91, 1]], 'kalan 1 adet iki telafiye birden yazılmaz');
  });

  test('PM-39 (1398 a): faturalanan oran sipariş tutarına oranla; iade düşülür, oran 1\'i geçmez; tutar bilinmezse bilinmez', () => {
    assert.equal(faturaDurumu([], 1000), null);
    assert.deepEqual(faturaDurumu([{ tur: 'fatura', doviz: 300, tl: 9000 }, { tur: 'fatura', doviz: 100, tl: 3200 }], 1000), { oran: 0.4, kur: 30.5 });
    assert.deepEqual(faturaDurumu([{ tur: 'fatura', doviz: 500, tl: 15000 }, { tur: 'iade', doviz: 100, tl: 3000 }], 1000), { oran: 0.4, kur: 30 });
    assert.deepEqual(faturaDurumu([{ tur: 'fatura', doviz: 1200, tl: 36000 }], 1000), { oran: 1, kur: 30 });
    assert.equal(faturaDurumu([{ tur: 'fatura', doviz: 100, tl: 3000 }, { tur: 'iade', doviz: 100, tl: 3000 }], 1000), null);
    assert.equal(faturaDurumu([{ tur: 'fatura', doviz: null, tl: 3000 }], 1000), 'bilinmez');
    assert.equal(faturaDurumu([{ tur: 'fatura', doviz: 100, tl: 3000 }], null), 'bilinmez');
  });

  test('4897: faturalanan pay belge kuruyla TL, iadesi düşülür; tam iadede 0 ve iade, belge yoksa null; satır ağırlığı ve satırdaki adet payı', () => {
    const f = (tl: number) => ({ tur: 'fatura' as const, tl });
    const i = (tl: number) => ({ tur: 'iade' as const, tl });
    const pay = (p: Partial<FaturaPayi>): FaturaPayi => ({ siparisTutari: 1000, satirTutari: 1000, projeAdedi: 10, satirAdedi: 10, belgeler: [], ...p });
    assert.deepEqual(faturalananTutar([]), { faturalanan: null, iade: null, bilinmiyor: false });
    assert.deepEqual(faturalananTutar([pay({})]), { faturalanan: null, iade: null, bilinmiyor: false });
    assert.deepEqual(faturalananTutar([pay({ siparisTutari: 4750, satirTutari: 4750, belgeler: [f(4750), i(712.5)] })]), { faturalanan: 4037.5, iade: 712.5, bilinmiyor: false });
    // 600 EUR x 40 ve 100 EUR iade x 41: belgenin kendi TL'si.
    assert.deepEqual(faturalananTutar([pay({ belgeler: [f(24_000), i(4100)] })]), { faturalanan: 19_900, iade: 4100, bilinmiyor: false });
    assert.deepEqual(faturalananTutar([pay({ belgeler: [f(1000), i(1000)] })]), { faturalanan: 0, iade: 1000, bilinmiyor: false });
    assert.deepEqual(faturalananTutar([pay({ belgeler: [f(500)] })]), { faturalanan: 500, iade: null, bilinmiyor: false });
    // Siparişi aşan fatura olduğu gibi: 1.200 - 100.
    assert.deepEqual(faturalananTutar([pay({ belgeler: [f(1200), i(100)] })]), { faturalanan: 1100, iade: 100, bilinmiyor: false });
    // Aynı satırdan iki proje (6 ve 4 adet).
    assert.deepEqual([6, 4].map((projeAdedi) => faturalananTutar([pay({ projeAdedi, belgeler: [f(1000)] })]).faturalanan), [600, 400]);
    // 100 adetlik satır 97 sağlamla kapandı, 97 adet faturalandı: tamamı projenindir.
    assert.equal(faturalananTutar([pay({ projeAdedi: 97, satirAdedi: 97, belgeler: [f(970)] })]).faturalanan, 970);
    // İki satırlı siparişte satırın ağırlığı kadar; aynı projenin iki satırı toplanır.
    assert.equal(faturalananTutar([pay({ satirTutari: 250, belgeler: [f(1000)] })]).faturalanan, 250);
    assert.equal(faturalananTutar([pay({ satirTutari: 250, belgeler: [f(1000)] }), pay({ satirTutari: 750, belgeler: [f(1000)] })]).faturalanan, 1000);
    for (const p of [{ siparisTutari: null }, { satirTutari: null }, { siparisTutari: 0 }, { satirAdedi: 0 }]) {
      assert.deepEqual(faturalananTutar([pay({ ...p, belgeler: [f(1000)] })]), { faturalanan: null, iade: null, bilinmiyor: true });
    }
  });

  test('PM-16: yalnız bitmiş, bitiş zamanı bilinen ve defterde olmayan iş emri dondurulur; emir düzeyi kayıt dondurulmaz', () => {
    const bitis = '2026-10-18T10:00:00.000Z';
    const kayitlar = [
      kayit({ isEmri: isEmri(1, bitis), bitti: true }),
      kayit({ isEmri: isEmri(2, bitis), bitti: true }),
      kayit({ isEmri: isEmri(3, null), bitti: true }),
      kayit({ isEmri: isEmri(4, bitis), bitti: false }),
      kayit({ isEmri: null, bitti: true }),
    ];
    assert.deepEqual(dondurulacaklar(kayitlar, new Set([2])).map((k) => k.isEmri?.isEmriId), [1]);
  });

  test('PM-17: defterdeki bitmiş iş emri defterden okunur; açık iş emri ve defterde olmayan güncel hesapla kalır', () => {
    const kayitlar = [
      kayit({ isEmri: isEmri(1), bitti: true, plan: { isleme: 100 }, gercek: { isleme: 200 } }),
      kayit({ isEmri: isEmri(2), bitti: false, plan: { isleme: 100 }, gercek: { isleme: 50 } }),
      kayit({ isEmri: isEmri(3), bitti: true, plan: { isleme: 100 }, gercek: { isleme: 90 } }),
    ];
    const defter = new Map([
      [1, { isEmriId: 1, plan: { isleme: 100 }, gercek: { isleme: 120 }, genelGiderGizli: false }],
      [2, { isEmriId: 2, plan: { isleme: 1 }, gercek: { isleme: 1 }, genelGiderGizli: false }],
    ]);
    assert.deepEqual(defteriUygula(kayitlar, defter).map((k) => k.gercek.isleme), [120, 50, 90]);
  });

  test('PM-18: iş emri kaydı; plan rota süresinden, gerçek ölçülen süreden; başlamamış iş sıfır, ayar olayı yoksa ayar bilinmez; fason siparişten', () => {
    const girdi = (g: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
      isEmri: isEmri(1), kaynakTur: 'makine', durum: 'calisiyor', adet: 10, saglam: 4, birimSureDk: 6, ayarSureDk: 30,
      sure: { islemeSn: 3600, ayarSn: 1200, katilim: [{ kisiId: 5, saniye: 1800 }] }, istasyonSaat: 600, kisiSaat: new Map([[5, 200]]),
      genelGider: { saatBasi: 120, amortismanDahil: true },
      fason: { satirlar: [], toplam: 0 }, planBitisGunu: '2026-10-25', bitisGunu: null, ...g,
    });
    const k = isEmriKaydi(girdi({}), '2026-10-19');
    assert.deepEqual(k.plan, { isleme: 600, ayar: 300, iscilik: null, genel_gider: 180 });
    assert.deepEqual(k.gercek, { isleme: 600, ayar: 200, iscilik: 100, genel_gider: 160 });
    assert.deepEqual([k.bitti, k.planTarihi, k.gercekTarihi], [false, '2026-10-25', '2026-10-19']);
    assert.deepEqual(k.ucretler, { istasyonSaat: 600, genelGider: { saatBasi: 120, amortismanDahil: true }, kisiSaat: [{ kisiId: 5, saatMaliyeti: 200 }] });

    assert.equal(isEmriKaydi(girdi({ sure: { islemeSn: 60, ayarSn: null, katilim: [] } }), '2026-10-19').gercek.ayar, null);
    const bekleyen = isEmriKaydi(girdi({ durum: 'bekliyor', sure: { islemeSn: 0, ayarSn: null, katilim: [] } }), '2026-10-19');
    assert.deepEqual([bekleyen.gercek, bekleyen.gercekTarihi], [{ isleme: 0, ayar: 0, iscilik: 0, genel_gider: 0 }, null]);
    assert.equal(isEmriKaydi(girdi({ istasyonSaat: null }), '2026-10-19').gercek.isleme, null);
    const biten = isEmriKaydi(girdi({ durum: 'tamam', bitisGunu: '2026-10-18' }), '2026-10-19');
    assert.deepEqual([biten.bitti, biten.gercekTarihi], [true, '2026-10-18']);

    const fason = [{ tutar: '100', paraBirimi: 'EUR' }];
    assert.deepEqual(isEmriKaydi(girdi({ kaynakTur: 'fason', fason: { satirlar: fason, toplam: 3500 } }), '2026-10-19').plan, { fason: 3500 });
  });

  const fasonAdimi = (durum: IsEmriGirdisi['durum'], fason: IsEmriGirdisi['fason'] = { satirlar: [], toplam: 0 }): MaliyetKaydi => isEmriKaydi({
    isEmri: isEmri(7), kaynakTur: 'fason', durum, adet: 10, saglam: durum === 'tamam' ? 10 : null, birimSureDk: null, ayarSureDk: null, sure: null, istasyonSaat: null,
    kisiSaat: new Map(), genelGider: null, fason, planBitisGunu: null, bitisGunu: durum === 'tamam' ? '2026-10-18' : null,
  }, '2026-10-19');

  test('4897: siparişi açılmamış fasonun gerçeği başlayınca bilinmez, başlamadıysa 0; neden siparişin yokluğu, siparişi olup kuru olmayanda kur', () => {
    const oku = (k: MaliyetKaydi) => [k.plan.fason, k.gercek.fason, k.fasonEksigi];
    assert.deepEqual(oku(fasonAdimi('bekliyor')), [null, 0, 'fason_siparisi_yok']);
    assert.deepEqual(oku(fasonAdimi('calisiyor')), [null, null, 'fason_siparisi_yok']);
    assert.deepEqual(oku(fasonAdimi('tamam')), [null, null, 'fason_siparisi_yok']);
    // İptal adımın fasonu yoktur; katkıyı bozmaz, uyarı vermez.
    assert.deepEqual(oku(fasonAdimi('iptal')), [0, 0, undefined]);
    const satirlar = [{ tutar: '100', paraBirimi: 'EUR' }];
    assert.deepEqual(oku(fasonAdimi('tamam', { satirlar, toplam: null })), [null, null, 'kur_yok']);
    assert.deepEqual(oku(fasonAdimi('tamam', { satirlar, toplam: 3500 })), [3500, 3500, undefined]);
    // Bedelsiz sipariş bilinen sıfırdır.
    assert.deepEqual(oku(fasonAdimi('tamam', { satirlar: [{ tutar: '0', paraBirimi: 'TRY' }], toplam: 0 })), [0, 0, undefined]);
  });

  test('4897: bitmiş projede siparişsiz fason katkıyı gizler; defterde fasonu boş satır güncel siparişten dolar, dolu satır ve makine adımı değişmez; uyarı defterden sonra', () => {
    const isleme = { ...kayit({ isEmri: isEmri(1), bitti: true, plan: { isleme: 3000 }, gercek: { isleme: 3000 } }) };
    const katki = (k: MaliyetKaydi[]) => gostergeler(k, MALIYET_KALEMLERI, 10_000, null, true, katkiKalemleri(k).length === MALIYET_KALEMLERI.length).katkiPayi;
    const defter = (fason: number | null | undefined, gercek: number | null | undefined) => new Map([[7, {
      isEmriId: 7, genelGiderGizli: false, plan: fason === undefined ? { isleme: 5 } : { fason }, gercek: gercek === undefined ? { isleme: 6 } : { fason: gercek },
    }]]);
    const siparissiz = fasonAdimi('tamam');
    const siparisli = fasonAdimi('tamam', { satirlar: [{ tutar: '1200', paraBirimi: 'TRY' }], toplam: 1200 });
    assert.equal(katki([isleme, siparissiz]), null);
    assert.equal(katki([isleme, siparisli]), 5800);
    // Eski kural siparişsiz fasonu 0 olarak dondurmuştu: artık bilinmez.
    const eskiSifir = defteriUygula([isleme, siparissiz], defter(null, 0));
    assert.equal(katki(eskiSifir), null);
    assert.deepEqual(fasonEksikleri(eskiSifir), ['fason_siparisi_yok']);
    // Sipariş defterden sonra bağlandı.
    const sonradan = defteriUygula([isleme, siparisli], defter(null, 0));
    assert.deepEqual([katki(sonradan), fasonEksikleri(sonradan)], [5800, []]);
    // Defterde tutarı duran fasonun siparişi sonradan iptal edilse de tutar ve katkı kalır; uyarı çıkmaz.
    const donmus = defteriUygula([isleme, siparissiz], defter(1200, 1200));
    assert.deepEqual([katki(donmus), fasonEksikleri(donmus)], [5800, []]);
    // Fason anahtarı olmayan satır (makine adımı) olduğu gibi kalır.
    assert.deepEqual(defteriUygula([siparisli], defter(undefined, undefined)).map((k) => [k.plan, k.gercek]), [[{ isleme: 5 }, { isleme: 6 }]]);
  });

  test('4113: fason gerçeği adımın tamamlanma oranı kadardır; açık sipariş kalan planla birlikte iki kez sayılmaz, sahte aşım yok', () => {
    const fasonGirdi = (durum: IsEmriGirdisi['durum'], saglam: number | null, toplam: number | null = 10_000): IsEmriGirdisi => ({
      isEmri: isEmri(7), kaynakTur: 'fason', durum, adet: 10, saglam, birimSureDk: null, ayarSureDk: null, sure: null, istasyonSaat: null,
      kisiSaat: new Map(), genelGider: null, fason: { satirlar: [{ tutar: '10000', paraBirimi: 'TRY' }], toplam },
      planBitisGunu: '2026-12-10', bitisGunu: durum === 'tamam' ? '2026-12-09' : null,
    });
    const baslamamis = isEmriKaydi(fasonGirdi('bekliyor', null), '2026-12-01');
    assert.deepEqual([baslamamis.plan, baslamamis.gercek], [{ fason: 10_000 }, { fason: 0 }]);
    assert.equal(isEmriKaydi(fasonGirdi('calisiyor', 4), '2026-12-01').gercek.fason, 4_000);
    assert.equal(isEmriKaydi(fasonGirdi('tamam', 10), '2026-12-01').gercek.fason, 10_000);
    // Bitmiş adımda sayım eksik olsa da (8/10) fasonun tamamı gerçekleşmiştir.
    assert.equal(isEmriKaydi(fasonGirdi('tamam', 8), '2026-12-01').gercek.fason, 10_000);
    assert.equal(isEmriKaydi(fasonGirdi('bekliyor', null, null), '2026-12-01').gercek.fason, null);

    const dahil = ['fason'] as const;
    const g = gostergeler([baslamamis], dahil, 30_000, null, true);
    assert.deepEqual([g.gerceklesen, g.kalanPlan, g.sapma, g.katkiPayi], [0, 10_000, 0, 20_000]);
    assert.deepEqual(sapanIsEmirleri([baslamamis], dahil), []);
    const yarida = gostergeler([isEmriKaydi(fasonGirdi('calisiyor', 4), '2026-12-01')], dahil, 30_000, null, true);
    assert.deepEqual([yarida.gerceklesen, yarida.kalanPlan, yarida.sapma, yarida.katkiPayi], [4_000, 6_000, 0, 20_000]);
    const biten = gostergeler([isEmriKaydi(fasonGirdi('tamam', 10), '2026-12-01')], dahil, 30_000, null, true);
    assert.deepEqual([biten.gerceklesen, biten.kalanPlan, biten.sapma, biten.katkiPayi], [10_000, 0, 0, 20_000]);
  });

  test('PM-21: genel gider makine ya da makinesi atanmamış istasyon adımına, (işleme + ayar) saati x saat başı oran; oran ya da ayar süresi bilinmiyorsa null', () => {
    const girdi = (g: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
      isEmri: isEmri(1), kaynakTur: 'makine', durum: 'calisiyor', adet: 10, saglam: 4, birimSureDk: 6, ayarSureDk: 30,
      sure: { islemeSn: 3600, ayarSn: 1200, katilim: [] }, istasyonSaat: 600, kisiSaat: new Map(),
      genelGider: { saatBasi: 120, amortismanDahil: true }, fason: { satirlar: [], toplam: 0 }, planBitisGunu: null, bitisGunu: null, ...g,
    });
    // Plan: 6 dk x 10 + 30 dk = 90 dk = 1,5 saat x 120 = 180. Gerçek: 60 + 20 dk = 80 dk x 2 TL/dk = 160.
    const k = isEmriKaydi(girdi({}), '2026-10-19');
    assert.deepEqual([k.plan.genel_gider, k.gercek.genel_gider], [180, 160]);
    const oransiz = isEmriKaydi(girdi({ genelGider: null }), '2026-10-19');
    assert.deepEqual([oransiz.plan.genel_gider, oransiz.gercek.genel_gider, oransiz.ucretler.genelGider], [null, null, null]);
    assert.equal(isEmriKaydi(girdi({ ayarSureDk: null }), '2026-10-19').plan.genel_gider, null);
    assert.equal(isEmriKaydi(girdi({ sure: { islemeSn: 60, ayarSn: null, katilim: [] } }), '2026-10-19').gercek.genel_gider, null);
    const kisi = isEmriKaydi(girdi({ kaynakTur: 'kisi' }), '2026-10-19');
    assert.deepEqual(['genel_gider' in kisi.plan, 'genel_gider' in kisi.gercek, 'genelGider' in kisi.ucretler], [false, false, false]);
    assert.equal('genel_gider' in isEmriKaydi(girdi({ kaynakTur: 'fason' }), '2026-10-19').plan, false);
    assert.equal(isEmriKaydi(girdi({ kaynakTur: null }), '2026-10-19').plan.genel_gider, 180);
  });

  test('H8 tek genel gider kuralı: makine ve atanmamış adım yük alır, kişi ve fason almaz; oran ya da süre yoksa null', () => {
    assert.deepEqual((['makine', null, 'kisi', 'fason'] as const).map(genelGiderYukAlir), [true, true, false, false]);
    const oran = { saatBasi: 120, amortismanDahil: true };
    assert.equal(genelGiderTutari(90, oran), 180);
    assert.equal(genelGiderTutari(null, oran), null);
    assert.equal(genelGiderTutari(90, null), null);
  });

  test('H8 genel gider eksikleri (PM-22, PM-32): oran yoksa yalnız yük alan adım varken; amortisman içermeyen oran bildirilir', () => {
    const tam = { saatBasi: 120, amortismanDahil: true };
    assert.deepEqual(genelGiderEksikleri(['makine', 'fason'], tam), []);
    assert.deepEqual(genelGiderEksikleri(['makine', 'fason'], null), ['genel_gider_orani_yok']);
    assert.deepEqual(genelGiderEksikleri([null], null), ['genel_gider_orani_yok']);
    assert.deepEqual(genelGiderEksikleri(['kisi', 'fason'], null), []);
    assert.deepEqual(genelGiderEksikleri([], null), []);
    assert.deepEqual(genelGiderEksikleri(['makine'], { ...tam, amortismanDahil: false }), ['amortisman_dahil_degil']);
    assert.deepEqual(genelGiderEksikleri(['kisi'], { ...tam, amortismanDahil: false }), ['amortisman_dahil_degil']);
  });

  test('PM-23: tahmini maliyet işleme + ayar + fason planı; işçilik ve genel gider girmez, yok kalem sıfır, bilinmeyen kalem null', () => {
    assert.equal(tahminiIsEmriMaliyeti({ isleme: 600, ayar: 300, iscilik: null, genel_gider: null }), 900);
    assert.equal(tahminiIsEmriMaliyeti({ fason: 3500 }), 3500);
    assert.equal(tahminiIsEmriMaliyeti({ isleme: 600, ayar: null }), null);
    assert.equal(tahminiIsEmriMaliyeti({ fason: null }), null);
  });

  test('PM-25: malzeme planı = Σ brüt x birim fiyat - talaş; talaş kütük kg - adet x net kg, kg ağırlıklı talaş fiyatıyla; eksikte düşülmez', () => {
    const kutuk = (g: Partial<MalzemeBileseni> = {}): MalzemeBileseni => ({
      malzemeNo: 1, brut: 10, tryBirimFiyati: 50, hammadde: true, kgBasina: 2, tryTalasKgFiyati: 5, ...g,
    });
    // Brüt 10 adet x 50 = 500; kütük 20 kg, parça 4 x 3 kg = 12 kg, talaş 8 kg x 5 = 40.
    assert.deepEqual(malzemePlani([kutuk()], 4, 3), { tutar: 460, talas: 40 });
    // Talaş eksiye düşmez.
    assert.deepEqual(malzemePlani([kutuk()], 10, 3), { tutar: 500, talas: 0 });
    // İki kütük: 20 kg x 5 ve 20 kg x 15, ortalama 10; talaş 40 - 12 = 28 kg x 10 = 280.
    assert.deepEqual(malzemePlani([kutuk(), kutuk({ malzemeNo: 2, tryTalasKgFiyati: 15 })], 4, 3), { tutar: 720, talas: 280 });
    assert.deepEqual(malzemePlani([kutuk({ tryBirimFiyati: null })], 4, 3), { tutar: null, talas: null });
    assert.deepEqual(malzemePlani([kutuk({ tryTalasKgFiyati: null })], 4, 3), { tutar: 500, talas: null });
    assert.deepEqual(malzemePlani([kutuk()], 4, null), { tutar: 500, talas: null });
    assert.deepEqual(malzemePlani([kutuk({ hammadde: false, kgBasina: null })], 4, null), { tutar: 500, talas: 0 });
    assert.deepEqual(malzemePlani([], 4, 3), { tutar: 0, talas: 0 });
  });

  test('PM-29: bekleme finansmanı = taban x günlük faiz x tahsilata gün; genel gider tabana girmez; açık projede bugüne, bitmişte bitiş + vadeye kadar', () => {
    assert.equal(gunlukFaizOrani(3), (0.03 * 12) / 365);
    assert.equal(gunlukFaizOrani(null), null);
    const yuvarla = (x: number | null | undefined): number | null => (x === null || x === undefined ? null : Math.round(x * 1000) / 1000);
    const a = kayit({ bitti: true, planTarihi: '2026-11-01', gercekTarihi: '2026-10-10', plan: { malzeme: 1000, genel_gider: 500 }, gercek: { malzeme: 1200 } });
    const b = kayit({ planTarihi: '2026-11-11', gercekTarihi: '2026-10-19', plan: { isleme: 2000 }, gercek: { isleme: 500 } });
    // Plan tahsilatı 11.11 + 30 = 11.12: a 40 gün x 1000, b 30 gün x 2000. Açık proje: a 9 gün x 1200, b 0 gün.
    const f = beklemeFinansmani([a, b], MALIYET_KALEMLERI, 0.001, 30, '2026-10-19')!;
    assert.deepEqual([yuvarla(f.plan.finansman), yuvarla(f.gercek.finansman)], [100, 10.8]);
    assert.deepEqual([f.planTarihi, f.gercekTarihi, f.isEmri, f.bitti], ['2026-12-11', '2026-10-19', null, false]);
    // Bitmiş proje, vade 0: tahsilat en geç gerçek tarih (10.12), bugünden önce.
    const bitmis = beklemeFinansmani([a, { ...b, bitti: true, gercekTarihi: '2026-10-12' }], MALIYET_KALEMLERI, 0.001, 0, '2026-10-19')!;
    assert.deepEqual([yuvarla(bitmis.gercek.finansman), bitmis.gercekTarihi], [2.4, '2026-10-12']);
    // Vade bugünü geçerse gerçek bugünle sınırlı.
    assert.equal(beklemeFinansmani([a, { ...b, bitti: true, gercekTarihi: '2026-10-12' }], MALIYET_KALEMLERI, 0.001, 30, '2026-10-19')!.gercekTarihi, '2026-10-19');
    // Toplama girmeyen kalem tabana da girmez.
    assert.equal(yuvarla(beklemeFinansmani([a, b], ['isleme'], 0.001, 30, '2026-10-19')!.plan.finansman), 60);
    const faizsiz = beklemeFinansmani([a, b], MALIYET_KALEMLERI, null, 30, '2026-10-19')!;
    assert.deepEqual([faizsiz.plan.finansman, faizsiz.gercek.finansman], [null, null]);
    assert.equal(beklemeFinansmani([kayit({ plan: { isleme: 100 } })], MALIYET_KALEMLERI, 0.001, 30, '2026-10-19')!.plan.finansman, null);
    assert.equal(beklemeFinansmani([], MALIYET_KALEMLERI, 0.001, 30, '2026-10-19'), null);
  });

  test('PM-31: gerçek talaşta açık emir yalnız işlenen kütüğü sayar; bitmiş emirde hurda parçanın metali talaştır', () => {
    const kutuk: MalzemeBileseni = { malzemeNo: 1, brut: 10, tryBirimFiyati: 50, hammadde: true, kgBasina: 2, tryTalasKgFiyati: 5 };
    assert.deepEqual(gercekTalasAdedi(false, 4, null, null), { islenen: 0, parca: 0 });
    assert.deepEqual(gercekTalasAdedi(false, 4, 2, 0), { islenen: 2, parca: 2 });
    assert.deepEqual(gercekTalasAdedi(true, 4, 4, 3), { islenen: 4, parca: 3 });
    // Kütük 20 kg sarf, hiçbir parça işlenmemiş: talaş yok, malzeme brüt 500.
    assert.deepEqual(malzemePlani([kutuk], 4, 3, gercekTalasAdedi(false, 4, 0, 0)), { tutar: 500, talas: 0 });
    // 2 parça ilk adımı geçti: 20 kg x 2/4 = 10 kg işlendi, 2 x 3 kg parçada, talaş 4 kg x 5 = 20.
    assert.deepEqual(malzemePlani([kutuk], 4, 3, gercekTalasAdedi(false, 4, 2, 0)), { tutar: 480, talas: 20 });
    // Bitti, 3 sağlam 1 hurda: 20 kg - 9 kg = 11 kg x 5 = 55.
    assert.deepEqual(malzemePlani([kutuk], 4, 3, gercekTalasAdedi(true, 4, 4, 3)), { tutar: 445, talas: 55 });
  });
});

test('PM-40 taban kararı: emirsiz projede ret; ilk taban gerekçesiz (verilen yok sayılır); yenileme gerekçe ister', () => {
  assert.deepEqual(tabanKarari(0, 0, null), { ret: TABAN_EMIRSIZ });
  assert.deepEqual(tabanKarari(0, 2, 'ilk'), { sira: 1, gerekce: null });
  assert.deepEqual(tabanKarari(1, 2, null), { ret: TABAN_GEREKCE });
  assert.deepEqual(tabanKarari(1, 2, '   '), { ret: TABAN_GEREKCE });
  assert.deepEqual(tabanKarari(2, 2, ' Adet arttı '), { sira: 3, gerekce: 'Adet arttı' });
});

test('PM-41 masraf reddi: yok, iptal, satın almaya bağlı ve proje masrafı olmayan tür reddedilir', () => {
  const tur = ['personel', 'lojistik'];
  const b = { durum: 'acik', kategori: 'personel', satinAlmaBagli: false };
  assert.equal(masrafReddi(undefined, tur), MASRAF_YOK);
  assert.equal(masrafReddi({ ...b, durum: 'iptal' }, tur), MASRAF_IPTAL);
  assert.equal(masrafReddi({ ...b, satinAlmaBagli: true }, tur), MASRAF_SATIN_ALMA);
  assert.equal(masrafReddi({ ...b, kategori: 'faiz' }, tur), MASRAF_KATEGORI);
  assert.equal(masrafReddi({ ...b, durum: 'kapandi' }, tur), null);
});

test('PM-41 (2599 a): proje masrafı yalnız lojistik, pazarlama ve diğer gider; mal alımı, personel, kira ve enerji reddedilir', () => {
  assert.deepEqual([...PROJE_MASRAF_KATEGORILERI], ['lojistik', 'pazarlama', 'diger_gider']);
  const b = { durum: 'acik', satinAlmaBagli: false };
  for (const kategori of ['mal_alimi', 'personel', 'kira', 'enerji']) assert.equal(masrafReddi({ ...b, kategori }, PROJE_MASRAF_KATEGORILERI), MASRAF_KATEGORI);
  for (const kategori of PROJE_MASRAF_KATEGORILERI) assert.equal(masrafReddi({ ...b, kategori }, PROJE_MASRAF_KATEGORILERI), null);
});

test('PM-42 fark: son gerçekleşen üretim + iptal dışı masraf; tahmini son + kalan plan; taban ya da bilinmeyen taraf yoksa null', () => {
  const m = [{ tutarTl: 100, iptal: false, sayilmaz: false }, { tutarTl: 50, iptal: true, sayilmaz: false }];
  assert.deepEqual(maliyetFarki(1000, 400, 700, m), { masrafToplami: 100, sonGerceklesen: 500, tahminiSon: 1200, fark: 200 });
  assert.deepEqual(maliyetFarki(null, 400, 700, m), { masrafToplami: 100, sonGerceklesen: 500, tahminiSon: 1200, fark: null });
  assert.deepEqual(maliyetFarki(1000, null, 700, m), { masrafToplami: 100, sonGerceklesen: null, tahminiSon: null, fark: null });
  assert.deepEqual(maliyetFarki(1000, 400, null, []), { masrafToplami: 0, sonGerceklesen: 400, tahminiSon: null, fark: null });
});

test('PM-45 (K18 a): masraf yalnız aktif projeye bağlanır', () => {
  assert.equal(projeMasrafReddi('aktif'), null);
  assert.equal(projeMasrafReddi('tamamlandi'), MASRAF_KAPALI_PROJE);
  assert.equal(projeMasrafReddi('iptal'), MASRAF_KAPALI_PROJE);
});

test('seçici araması: joker kaçırılır, boş arama süzmez', () => {
  assert.equal(aramaKalibi('  '), null);
  assert.equal(aramaKalibi('%5_a'), '%\\%5\\_a%');
});

test('PM-43 bütçe TRY: TRY ya da para birimsiz bütçe olduğu gibi; döviz kurla; kuru yoksa bilinmez; bütçe yoksa null', () => {
  assert.deepEqual(butceTl('2500.00', 'TRY', null), { butce: 2500, kurYok: false });
  assert.deepEqual(butceTl('2500.00', null, null), { butce: 2500, kurYok: false });
  assert.deepEqual(butceTl('100.00', 'EUR', 35), { butce: 3500, kurYok: false });
  assert.deepEqual(butceTl('100.00', 'EUR', null), { butce: null, kurYok: true });
  assert.deepEqual(butceTl(null, 'EUR', null), { butce: null, kurYok: false });
});

test('PM-47: planı olmayan kayıt varsa finansman planı eksik bildirilir', () => {
  assert.equal(planTarihiEksik([]), false);
  assert.equal(planTarihiEksik([kayit({ planTarihi: '2026-11-05' })]), false);
  assert.equal(planTarihiEksik([kayit({ planTarihi: '2026-11-05' }), kayit({ planTarihi: null })]), true);
});

test('PM-48 (PM-1 a): işçiliğin planı yoksa bildirilir; işçilik kalemi olmayan (fason) kayıt bildirmez', () => {
  assert.equal(iscilikPlaniEksik([]), false);
  assert.equal(iscilikPlaniEksik([kayit({ plan: { fason: 100 } })]), false);
  assert.equal(iscilikPlaniEksik([kayit({ plan: { isleme: 100, iscilik: 50 } })]), false);
  assert.equal(iscilikPlaniEksik([kayit({ plan: { fason: 100 } }), kayit({ plan: { isleme: 100, iscilik: null } })]), true);
  // 4118 a: bitmiş kayıtta kalan plan yok; uyarı yalnız açık kayıtta.
  assert.equal(iscilikPlaniEksik([kayit({ bitti: true, plan: { isleme: 100, iscilik: null } })]), false);
  assert.equal(iscilikPlaniEksik([kayit({ bitti: true, plan: { isleme: 100, iscilik: null } }), kayit({ plan: { isleme: 100, iscilik: null } })]), true);
});

test('4947 madde 24: işçilik hariç katkı yalnız işçiliğin planı eksik süren projede; gerçekleşen işçilik sayıyı değiştirmez', () => {
  const TAM = { malzeme: 100, isleme: 1000, ayar: 200, fason: 0, iscilik: null, genel_gider: 300, finansman: 0 };
  const surenle = (o: Partial<MaliyetKaydi> = {}): MaliyetKaydi => kayit({ adet: 10, saglam: 5, plan: TAM, gercek: { ...TAM, isleme: 700, iscilik: 40 }, ...o });
  // Gerçekleşen 100+700+200+300 = 1300, kalan plan 1600 x 0,5 = 800.
  assert.equal(iscilikHaricKatki([surenle()], 5000, true), 2900);
  assert.equal(iscilikHaricKatki([surenle({ gercek: { ...TAM, isleme: 700, iscilik: 9000 } })], 5000, true), 2900);
  assert.equal(iscilikHaricKatki([surenle({ gercek: { ...TAM, isleme: 700, iscilik: null } })], 5000, true), 2900);
  assert.equal(iscilikHaricKatki([surenle()], 1000, true), -1100);
  // İşçilik planı tamsa ya da proje bitmişse yalnız gerçek katkı vardır.
  assert.equal(iscilikHaricKatki([surenle({ plan: { ...TAM, iscilik: 50 } })], 5000, true), null);
  assert.equal(iscilikHaricKatki([surenle({ bitti: true })], 5000, true), null);
  assert.equal(iscilikHaricKatki([], 5000, true), null);
  // Başka bilinmeyen varken uydurulmaz.
  assert.equal(iscilikHaricKatki([surenle({ plan: { ...TAM, fason: null } })], 5000, true), null);
  assert.equal(iscilikHaricKatki([surenle({ gercek: { ...TAM, malzeme: null } })], 5000, true), null);
  assert.equal(iscilikHaricKatki([surenle()], null, true), null);
  assert.equal(iscilikHaricKatki([surenle()], 5000, false), null);
});

test('PM-49 (2599 a): sayılmayan türdeki eski bağ ve sonradan siparişe bağlanan belge toplama ve farka girmez', () => {
  const b = (kategori: string, satinAlmaBagli = false) => ({ kategori, satinAlmaBagli });
  assert.equal(masrafSayilmaz(b('personel'), PROJE_MASRAF_KATEGORILERI), true);
  assert.equal(masrafSayilmaz(b('mal_alimi'), PROJE_MASRAF_KATEGORILERI), true);
  assert.equal(masrafSayilmaz(b('lojistik'), PROJE_MASRAF_KATEGORILERI), false);
  // Bağdan sonra siparişe bağlanan belge (2611 ön bakışı): izinli türde de sayılmaz.
  assert.equal(masrafSayilmaz(b('diger_gider', true), PROJE_MASRAF_KATEGORILERI), true);
  const m = [{ tutarTl: 100, iptal: false, sayilmaz: false }, { tutarTl: 900, iptal: false, sayilmaz: true }];
  assert.deepEqual(maliyetFarki(1000, 400, 700, m), { masrafToplami: 100, sonGerceklesen: 500, tahminiSon: 1200, fark: 200 });
});

test('PM-51 (2613 2/2): gerçekleşen tutar emrin siparişinden, yoksa projeninkinden, yoksa son alıştan; siparişin bilinmeyen fiyatı düşmez', () => {
  const fiyatlar = [
    { hedef: 'emir' as const, hedefId: 7, malzemeNo: 1, tryBirimFiyati: '120', teslimMiktari: '10' },
    { hedef: 'proje' as const, hedefId: 3, malzemeNo: 1, tryBirimFiyati: '110', teslimMiktari: '10' },
    { hedef: 'proje' as const, hedefId: 3, malzemeNo: 2, tryBirimFiyati: '6.1667', teslimMiktari: '10' },
    { hedef: 'emir' as const, hedefId: 8, malzemeNo: 3, tryBirimFiyati: '50', teslimMiktari: '10' },
    { hedef: 'emir' as const, hedefId: 7, malzemeNo: 4, tryBirimFiyati: null, teslimMiktari: '10' },
    { hedef: 'proje' as const, hedefId: 9, malzemeNo: 5, tryBirimFiyati: '1', teslimMiktari: '10' },
  ];
  const cikis = (malzemeId: number, tutar: string | null) => ({ emirId: 7, malzemeId, miktar: '2', tutar });
  const t = gercekCiftTutarlari([cikis(1, '1.00'), cikis(2, '1.00'), cikis(3, '90.00'), cikis(4, '1.00'), cikis(5, null)], fiyatlar, 3);
  // 1: emrin siparişi (projeninki ve son alış sayılmaz); 2: projenin; 3: başka emrin siparişi sayılmaz, son alış; 4: sipariş var fiyatı
  // bilinmiyor, son alışa düşmez; 5: başka proje, son alış yok.
  assert.deepEqual([1, 2, 3, 4, 5].map((no) => t.get(`7|${no}`)), [240, 12.3334, 90, null, null]);
  const b = (malzemeNo: number): MalzemeBileseni => ({ malzemeNo, brut: 2, tryBirimFiyati: 100, hammadde: false, kgBasina: null, tryTalasKgFiyati: null });
  const bilesen = gercekBilesenFiyatlari([b(1), b(4), b(9)], t, 7);
  assert.equal(malzemePlani([bilesen[0]!], 1, null).tutar, 240, 'emre çıkan miktar x sipariş fiyatı');
  assert.deepEqual(gercekBilesenFiyatlari([1, 4, 9].map((no) => ({ ...b(no), musteriMalzemesi: true as const })), t, 7).map((x) => x.tryTutar), [0, 0, 0], '5459: müşterinin malı siparişli ya da fiyatsız olsa da sıfırdır');
  assert.deepEqual(bilesen.map(bilesenTutariBilinmiyor), [false, true, true], 'okunmayan çift de bilinmiyor; liste fiyatı kullanılmaz');
});

test('PM-52 (2613-3 a): siparişsiz çıkış son alışla; 50 kg, son alış 120, liste 100 -> 6.000; son alış yoksa bilinmiyor; net sıfır çift 0', () => {
  const kg = (brut = 50): MalzemeBileseni => ({ malzemeNo: 1, brut, tryBirimFiyati: 100, hammadde: false, kgBasina: 1, tryTalasKgFiyati: null });
  const gercek = (b: MalzemeBileseni, sonAlis: { emirId: number; malzemeId: number; miktar: string; tutar: string | null }[], netKg: number | null = null) =>
    malzemePlani(gercekBilesenFiyatlari([b], gercekCiftTutarlari(sonAlis, [], 3), 7), 1, netKg);
  assert.equal(gercek(kg(), [{ emirId: 7, malzemeId: 1, miktar: '50', tutar: '6000.00' }]).tutar, 6000);
  assert.equal(gercek(kg(), []).tutar, null, 'son alış okuması yok: listeye düşülmez');
  assert.equal(gercek(kg(), [{ emirId: 8, malzemeId: 1, miktar: '50', tutar: '6000.00' }]).tutar, null, 'başka emrin çıkışı sayılmaz');
  assert.equal(gercek(kg(), [{ emirId: 7, malzemeId: 1, miktar: '0', tutar: '0.00' }]).tutar, 0);
  // Tutar doğrudan: 123.45 / 3 x 3 = 123.44999999999999 olurdu.
  assert.equal(gercek(kg(3), [{ emirId: 7, malzemeId: 1, miktar: '3', tutar: '123.45' }]).tutar, 123.45);
  // Talaş liste kg fiyatından düşülür: 50 kg kütük, parça 30 kg, talaş 20 kg x 10 = 200 -> 6000 - 200.
  assert.deepEqual(gercek({ ...kg(), hammadde: true, tryTalasKgFiyati: 10 }, [{ emirId: 7, malzemeId: 1, miktar: '50', tutar: '6000.00' }], 30), { tutar: 5800, talas: 200 });
});

test('PM-53 (2733 a): sipariş teslim miktarına kadar sipariş fiyatı, fazlası son alış; proje siparişi ilk sarf sırasıyla dağılır', () => {
  const siparis = (hedef: 'emir' | 'proje', hedefId: number, tryBirimFiyati: string | null, teslimMiktari: string) => ({ hedef, hedefId, malzemeNo: 1, tryBirimFiyati, teslimMiktari });
  const cikis = (emirId: number, miktar: string, tutar: string | null, ilkZaman: string | null = null) => ({ emirId, malzemeId: 1, miktar, tutar, ilkZaman });
  // Kart örneği: 80 kg çıkış, emrin siparişinden 50 kg teslim @100, son alış 120 (çiftin tutarı 9.600) -> 5.000 + 30/80 x 9.600 = 8.600.
  assert.equal(gercekCiftTutarlari([cikis(7, '80', '9600.00')], [siparis('emir', 7, '100', '50')], 3).get('7|1'), 8600);
  // Fazla yoksa PM-51 ile aynı: 40 kg x 100; son alış bilinmese de etkilemez.
  assert.equal(gercekCiftTutarlari([cikis(7, '40', null)], [siparis('emir', 7, '100', '50')], 3).get('7|1'), 4000);
  // Fazla var, son alışı bilinmiyor: çift bilinmez, listeye düşülmez.
  assert.equal(gercekCiftTutarlari([cikis(7, '80', null)], [siparis('emir', 7, '100', '50')], 3).get('7|1'), null);
  // Üç katman: emir 20 @100, proje 30 @110, fazla 30 son alıştan (çift tutarı 9.600 / 80) -> 2.000 + 3.300 + 3.600.
  assert.equal(gercekCiftTutarlari([cikis(7, '80', '9600.00')], [siparis('emir', 7, '100', '20'), siparis('proje', 3, '110', '30')], 3).get('7|1'), 8900);
  // Proje siparişi 60 kg @110 iki emre ilk sarf sırasıyla: sonra gelen emir 8 (40 kg, ilk sarf 2.) önce gelen emir 9'dan (50 kg, 1.) sonra
  // dağılır: emir 9 50 x 110; emir 8 10 x 110 + 30 kg son alış (çift tutarı 4.800 / 40 -> 3.600).
  const t = gercekCiftTutarlari(
    [cikis(8, '40', '4800.00', '2026-11-02T08:00:00Z'), cikis(9, '50', '6000.00', '2026-11-01T08:00:00Z')], [siparis('proje', 3, '110', '60')], 3,
  );
  assert.deepEqual([t.get('9|1'), t.get('8|1')], [5500, 1100 + 3600]);
  // Eşit zamanda ve zamansız çiftte emir no sırası.
  const e = gercekCiftTutarlari([cikis(9, '50', '0.00'), cikis(8, '50', '0.00')], [siparis('proje', 3, '110', '60')], 3);
  assert.deepEqual([e.get('8|1'), e.get('9|1')], [5500, 1100]);
  // Fazlanın payı kuruşa yuvarlanır: 1 / 3 x 100 = 33,33.
  assert.equal(gercekCiftTutarlari([cikis(7, '3', '100.00')], [siparis('emir', 7, '10', '2')], 3).get('7|1'), 20 + 33.33);
  // Kullanılmayan katmanın bilinmeyen fiyatı etkilemez; kullanılan katmanınki çifti bilinmez yapar.
  assert.equal(gercekCiftTutarlari([cikis(7, '40', '1.00')], [siparis('emir', 7, '100', '50'), siparis('proje', 3, null, '50')], 3).get('7|1'), 4000);
  assert.equal(gercekCiftTutarlari([cikis(7, '80', '1.00')], [siparis('emir', 7, '100', '50'), siparis('proje', 3, null, '50')], 3).get('7|1'), null);
  // Kesirli miktar binde tam sayıyla: 0,3 + 0,3 + 0,4 teslim kapasitesi kaymaz.
  const k = gercekCiftTutarlari([cikis(1, '0.3', '0.00'), cikis(2, '0.3', '0.00'), cikis(3, '0.4', '0.00')], [siparis('proje', 3, '10', '1')], 3);
  assert.deepEqual([k.get('1|1'), k.get('2|1'), k.get('3|1')], [3, 3, 4]);
});

test('4118 a: bütün kayıtları bitmiş projede katkı gerçek işçilikle hesaplanır; açık kayıtta işçilik planı yoksa katkı bilinmez', () => {
  const tumKalemler = (t: Record<string, number | null>) => Object.fromEntries(MALIYET_KALEMLERI.map((k) => [k, k in t ? t[k] : 0]));
  const biten = kayit({ bitti: true, plan: tumKalemler({ isleme: 1_000, iscilik: null }), gercek: tumKalemler({ isleme: 1_200, iscilik: 300 }) });
  const acik = kayit({ saglam: 5, plan: tumKalemler({ isleme: 1_000, iscilik: null }), gercek: tumKalemler({ isleme: 400, iscilik: 100 }) });
  assert.ok(katkiKalemleri([biten]).includes('iscilik'));
  assert.ok(!katkiKalemleri([biten, acik]).includes('iscilik'));
  const dahil = MALIYET_KALEMLERI.filter((k) => k !== 'iscilik');
  const g = gostergeler([biten], dahil, 5_000, null, false, katkiKalemleri([biten]).length === MALIYET_KALEMLERI.length);
  // Katkı işçiliği içerir (5.000 - 1.200 - 300); plan, gerçekleşen ve sapma işçiliksiz kalır.
  assert.deepEqual([g.katkiPayi, g.katkiOrani, g.gerceklesen, g.sapma], [3_500, 0.7, 1_200, 200]);
  const a = gostergeler([biten, acik], dahil, 5_000, null, false, katkiKalemleri([biten, acik]).length === MALIYET_KALEMLERI.length);
  assert.equal(a.katkiPayi, null);
});

test('4116: bitmiş üretim emrinin malzeme kaydı dondurulur ve defterden okunur; açık emir ve iş emri kaydı malzeme defterinden etkilenmez', () => {
  const biten = kayit({ isEmri: null, uretimEmriId: 7, bitti: true, plan: { malzeme: 300 }, gercek: { malzeme: 280 } });
  const acik = kayit({ isEmri: null, uretimEmriId: 8, plan: { malzeme: 500 }, gercek: { malzeme: 100 } });
  const isKaydi = kayit({ bitti: true, plan: { isleme: 50 }, gercek: { isleme: 60 } });
  assert.deepEqual(dondurulacakMalzemeler([biten, acik, isKaydi], new Set()), [biten]);
  assert.deepEqual(dondurulacakMalzemeler([biten], new Set([7])), []);
  const defter = new Map([[7, { uretimEmriId: 7, plan: { malzeme: 200 }, gercek: { malzeme: 250 } }], [8, { uretimEmriId: 8, plan: { malzeme: 1 }, gercek: { malzeme: 1 } }]]);
  const uygulanan = defteriUygula([biten, acik, isKaydi], new Map(), defter);
  assert.deepEqual(uygulanan.map((k) => [k.plan, k.gercek]), [[{ malzeme: 200 }, { malzeme: 250 }], [acik.plan, acik.gercek], [isKaydi.plan, isKaydi.gercek]]);
});

test('4322 D3 telafi payı: telafi emrinin iş emri ve malzeme kayıtları toplanır, dahil olmayan kalem ve finansman girmez; telafi yoksa null; toplam bilinmiyorsa tutar null', () => {
  const kayitlar = [
    kayit({ isEmri: isEmri(11), plan: { isleme: 100, ayar: 20 }, gercek: { isleme: 120 } }),
    kayit({ isEmri: isEmri(21), plan: { isleme: 30, ayar: 10, fason: 5 }, gercek: { isleme: 40 } }),
    kayit({ isEmri: null, uretimEmriId: 2, plan: { malzeme: 15 }, gercek: { malzeme: 25 } }),
    kayit({ isEmri: null, uretimEmriId: 1, plan: { malzeme: 50 }, gercek: { malzeme: 60 } }),
    kayit({ isEmri: null, plan: { finansman: 7 }, gercek: { finansman: 9 } }),
  ];
  const isEmriEmri = new Map([[11, 1], [21, 2]]);
  const dahil = MALIYET_KALEMLERI.filter((k) => k !== 'fason');
  assert.deepEqual(telafiPayi(kayitlar, isEmriEmri, new Set([2]), dahil, true), { emirSayisi: 1, plan: 55, gerceklesen: 65 });
  assert.equal(telafiPayi(kayitlar, isEmriEmri, new Set(), dahil, true), null);
  assert.deepEqual(telafiPayi(kayitlar, isEmriEmri, new Set([2]), dahil, false), { emirSayisi: 1, plan: null, gerceklesen: null });
});
