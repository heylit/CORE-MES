import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KOD_KENAR_MODUL, type OnizlemeOgesi, type Sablon } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { IZGARALAR, KUNYE_CIZIMLERI } from './kunye-cizimi.ts';
import { hataliKunyesi, kaynakGozleri, projeYazisi, uretimKunyesi } from './kunye-kurallar.ts';
import { kodModulu, metinGenisligi, SATIR_BASI, sablonHatalari, yerlesim, type AlanDegerleri } from './kurallar.ts';
import { HAZIR_SABLONLAR, ORNEK_DEGERLER, SERIT_SABLONLARI } from './sablonlar.ts';
import { AYRILAN_YOK, COK_UZUN_IS, HATALI, hataliOrnegi, IS, KAYNAKLAR, KUNYE_ORNEKLERI, lot, malzemeOrnegi, teslimOrnegi, URETIM_LOTU, UZUN_IS } from './test-ortak.ts';
import { KOMUT_URETICILERI } from './yazici-dili.ts';

const sablon = (anahtar: string): Sablon => HAZIR_SABLONLAR.find((s) => s.anahtar === anahtar)!;
const kunyeliler = [...KUNYE_CIZIMLERI.keys()].map(sablon);
const boyu = (s: Sablon) => IZGARALAR[`${s.genislik}x${s.yukseklik}` as keyof typeof IZGARALAR];
const cizilenler = KUNYE_ORNEKLERI.flatMap(([tasarim, ad, d]) => ['100x100', '100x50'].map((o) => {
  const s = sablon(`${tasarim}-${o}`);
  return { ad: `${ad} ${o}`, s, d, ogeler: yerlesim(s, d, false) };
}));
type Metin = Extract<OnizlemeOgesi, { tur: 'metin' }>;
const metinler = (l: readonly OnizlemeOgesi[]): Metin[] => l.flatMap((o) => (o.tur === 'metin' ? [o] : []));
const yazilar = (l: readonly OnizlemeOgesi[]): string[] => metinler(l).map((o) => o.satirlar.join(' '));
const kodu = (l: readonly OnizlemeOgesi[]) => { const k = l.find((o) => o.tur === 'kod'); assert.ok(k?.tur === 'kod'); return k; };

describe('5702 künye çizimi: ızgara', () => {
  test('sekiz etiketin çizgileri ve göz yazıları yalnız ızgaranın üstündedir; aynı boydaki etiketlerin çizgileri aynıdır', () => {
    assert.equal(kunyeliler.length, 8);
    const cizgileri = new Map<string, Set<string>>();
    for (const s of kunyeliler) {
      const { x, y, olcu } = boyu(s);
      const ustunde = (l: readonly number[], v: number) => l.some((g) => Math.abs(g - v) < 0.011);
      const cizgiler: string[] = [];
      for (const o of s.ogeler) {
        if (o.tur === 'kutu' && o.kosul === undefined && o.y > olcu.kenar + 0.01) {
          assert.ok(ustunde(x, o.x) && ustunde(y, o.y), `${s.anahtar} çizgi ${o.x} ${o.y}`);
          assert.ok(ustunde(x, o.x + o.genislik) || o.genislik === olcu.ince, `${s.anahtar} çizgi sonu`);
          if (o.kalinlik === olcu.ince) cizgiler.push(`${o.x} ${o.y} ${o.genislik} ${o.yukseklik}`);
        }
        if (o.tur === 'metin' && o.y >= y[0] && o.alan !== 'basimYazi') assert.ok(ustunde(x.map((g) => g + olcu.yan), o.x), `${s.anahtar} ${o.alan} ${o.x}`);
      }
      const boy = `${s.genislik}x${s.yukseklik}`;
      const onceki = cizgileri.get(boy) ?? new Set(cizgiler);
      assert.deepEqual(new Set(cizgiler), onceki, s.anahtar);
      cizgileri.set(boy, onceki);
    }
  });

  test('göz adları her türde aynı yerdedir; EMİR NO, PROJE ve GKK NO sekizinde de vardır', () => {
    for (const s of kunyeliler) {
      const adlar = s.ogeler.flatMap((o) => (o.tur === 'metin' && o.alan.startsWith('=') ? [o.alan.slice(1)] : []));
      for (const ad of ['EMİR NO', 'PROJE', 'ÇIKTIĞI', 'ADET', 'STATÜ']) assert.ok(adlar.includes(ad), `${s.anahtar} ${ad}`);
      assert.ok(adlar.some((a) => /^(HAM MADDE )?GKK NO$/.test(a)), s.anahtar);
      assert.deepEqual(sablonHatalari(s), [], s.anahtar);
    }
  });
});

describe('5702 künye çizimi: basılan etiket', () => {
  test('hiçbir örnekte yazı kesilmez, 1,4 mm altına inmez, gözünden taşmaz ve başka yazıya binmez', () => {
    for (const { ad, s, ogeler } of cizilenler) {
      const l = metinler(ogeler).map((o) => ({ o, x1: o.x + Math.max(...o.satirlar.map((m) => metinGenisligi(m, o.yaziMm, o.kalin))), y1: o.y + o.satirlar.length * o.yaziMm * 1.2 }));
      const kenar = boyu(s).olcu.kenar;
      for (const { o, x1, y1 } of l) {
        const ne = `${ad}: ${o.satirlar.join(' / ')}`;
        assert.ok(o.satirlar.every((x) => !x.endsWith('...')), `${ne} kesik`);
        assert.ok(o.yaziMm >= 1.4 - 1e-9, `${ne} ${o.yaziMm} mm`);
        assert.ok(x1 <= s.genislik - kenar + 0.01 && y1 <= s.yukseklik - kenar + 0.01, `${ne} taşıyor`);
      }
      for (const a of l) for (const b of l) {
        if (a === b || a.o.y > b.o.y) continue;
        const biner = a.o.x < b.x1 - 0.05 && b.o.x < a.x1 - 0.05 && b.o.y < a.y1 - 0.3;
        assert.ok(!biner, `${ad}: "${a.o.satirlar.join(' / ')}" ile "${b.o.satirlar.join(' / ')}"`);
      }
    }
  });

  test('T7: hiçbir göz boş kalmaz; gözün adı varsa değeri de vardır', () => {
    for (const { ad, s, d } of cizilenler) {
      const adlari = s.ogeler.flatMap((o, i) => (o.tur === 'metin' && (o.alan === 'kSonAdi' || (o.alan.startsWith('=') && o.y >= boyu(s).y[0])) ? [i] : []));
      for (const i of adlari) {
        const a = s.ogeler[i]!;
        const ayniGoz = s.ogeler.filter((o) => o.tur === 'metin' && !o.alan.startsWith('=') && o.alan !== 'kSonAdi' && o.x === a.x && o.y > a.y - 0.01 && o.y < a.y + (s.yukseklik === 100 ? 8 : 5));
        assert.ok(ayniGoz.some((o) => o.tur === 'metin' && (d[o.alan] ?? '') !== ''), `${ad}: ${a.tur === 'metin' ? a.alan : ''}`);
      }
    }
  });

  test('T9: kod karesinin modülü bugünkü çizimden küçük değildir ve en dolu kodda 0,5 mm kalır; kodun kimliği altına sığar', () => {
    for (const { ad, s, d, ogeler } of cizilenler) {
      const kod = kodu(ogeler);
      const eski = kodu(yerlesim({ ...SERIT_SABLONLARI.find((x) => x.anahtar === s.anahtar)!, yerlesim: 'serit', taban: s.anahtar }, d, false));
      assert.equal(kod.veri, eski.veri, `${ad} kod metni`);
      assert.ok(kodModulu(kod) >= kodModulu(eski) - 1e-9, `${ad} ${kodModulu(kod)} < ${kodModulu(eski)}`);
      assert.equal(kod.boyut, boyu(s).olcu.kod, `${ad} kimlik yazısı kodu küçültmez`);
      assert.ok(kod.boyut / (kod.kareler.length + 2 * KOD_KENAR_MODUL) >= 0.5 - 1e-9, ad);
    }
  });

  test('yazıcı komutu iki dilde ve iki çözünürlükte üretilir', () => {
    for (const { ad, s, ogeler } of cizilenler) for (const dil of Object.values(KOMUT_URETICILERI)) for (const dpi of [203, 300] as const) {
      assert.ok(dil({ genislik: s.genislik, yukseklik: s.yukseklik, ogeler, dpi, adet: 1 }).length > 100, ad);
    }
  });

  test('ekrandaki örnek (Şablonlar) da dolu ve kesiksizdir', () => {
    for (const s of kunyeliler) {
      const l = yazilar(yerlesim(s, ORNEK_DEGERLER[s.tur], false));
      assert.ok(l.every((x) => !x.endsWith('...')), s.anahtar);
      assert.ok(l.some((x) => x.startsWith('ORN-PRJ-07')) && l.some((x) => x.startsWith('Basım ')), s.anahtar);
    }
  });
});

const goz = (d: AlanDegerleri, ...alanlar: string[]) => alanlar.map((a) => d[a]);
describe('5702 künye değerleri: ham maddenin lotu ve GKK\'sı', () => {
  const kaynak = (ad: string) => { const g = kaynakGozleri(KAYNAKLAR[ad]!); return [...g.kaynak, ...g.gkk]; };
  test('tek numara ancak tek lotta ve bütün malzeme o lottansa kesindir; birden çok lotta sayı tamdır', () => {
    assert.deepEqual(kaynak('tek lot'), ['LT-000123', 'Örnek çelik mil Ø50', 'GKK-000031', '28.12.2026 · kabul 120 kg']);
    assert.deepEqual(kaynak('iki lot'), ['2 lot', `LT-000123${SATIR_BASI}LT-000130`, '2 GKK', `GKK-000031${SATIR_BASI}GKK-000034`]);
    assert.deepEqual(kaynak('üç lot, kalanı lotsuz'), ['3 lot, kalanı lotsuz', `LT-000123${SATIR_BASI}ve 2 lot daha`, '3 GKK', `GKK-000031${SATIR_BASI}ve 2 GKK daha`]);
    assert.deepEqual(kaynak("üç lot, birinin GKK'sı yok").slice(2), ['2 GKK', `GKK-000031 ve 1 daha${SATIR_BASI}1 lot: GKK yok`]);
    assert.deepEqual(kaynak('tek lot, işi bilinmiyor'), ['LT-000123', 'Lotun işi bilinmiyor', 'GKK-000031', 'Lotun işi bilinmiyor']);
    assert.deepEqual(kaynak('tek lot, kalanı lotsuz'), ['LT-000123', 'Bir kısmının lotu yok', 'GKK-000031', 'Bir kısmının lotu yok']);
  });
  test('bilinmeyen numaranın nedeni yazar: lotu yazılmamış, malzeme verilmemiş, alt parçalı', () => {
    assert.deepEqual(kaynak('lotu yazılmamış'), ['Lot bilinmiyor', 'Malzemenin lotu yazılmamış', 'Bulunamadı', 'Ham madde lotu bilinmiyor']);
    assert.deepEqual(kaynak('malzeme verilmemiş').slice(0, 2), ['Lot bilinmiyor', 'İşe malzeme verilmemiş']);
    assert.deepEqual(kaynak('alt parçalı')[0], 'Alt parçalardan');
  });
  test('GKK\'nın dört hâli karışmaz: numara, Bekliyor, Gerekmez, GKK yok', () => {
    const hali = (e: Parameters<typeof lot>[2]) => kaynakGozleri({ lotlar: [lot('LT-1', null, e)], lotsuz: false, altParcali: false, isiBilinmiyor: false }).gkk[0];
    assert.deepEqual([hali({ gkkyeGirdi: true }), hali({ gkkyeGirdi: false }), hali({ gkkyeGirdi: null })], ['Bekliyor', 'Gerekmez', 'GKK yok']);
    const cok = kaynakGozleri({ lotlar: [lot('LT-1', null, { gkkyeGirdi: true }), lot('LT-2', null)], lotsuz: false, altParcali: false, isiBilinmiyor: false });
    assert.deepEqual(cok.gkk, ['Numara yok', '1 lot: Bekliyor, 1 lot: GKK yok']);
    const ayni = kaynakGozleri({ lotlar: [lot('LT-1', null, { gkkyeGirdi: true }), lot('LT-2', null, { gkkyeGirdi: true })], lotsuz: false, altParcali: false, isiBilinmiyor: false });
    assert.deepEqual(ayni.gkk, ['Bekliyor', null]);
  });
});

describe('5702 künye değerleri: iş, proje, ayrılan, son göz', () => {
  test('K18: projenin adını yalnız projeleri görebilen kişinin bastığı etiket taşır, kodu hepsinde yazar', () => {
    assert.deepEqual([true, false].map((g) => projeYazisi({ kod: 'ORN-PRJ-07', ad: 'Örnek pompa' }, g)), ['ORN-PRJ-07 · Örnek pompa', 'ORN-PRJ-07']);
  });
  test('üretim etiketi: iş ve projesi, son gözün adı etiketin türünden; işi olmayan etikette nedeni yazar', () => {
    const d = teslimOrnegi(IS, KAYNAKLAR['tek lot']!);
    assert.deepEqual(goz(d, 'kEmir', 'kProje', 'kSonAdi', 'kSon'), ['UE-004512', 'ORN-PRJ-07 · Örnek pompa', 'TESLİM NO', 'TS-000124']);
    assert.deepEqual(goz(teslimOrnegi(null, KAYNAKLAR['tek lot']!), 'kEmir', 'kProje'), ['İşe bağlı değil', 'Projesiz']);
    assert.deepEqual(goz(uretimKunyesi({}, { is: { emirNo: 'UE-1', proje: null }, kaynak: KAYNAKLAR['tek lot']!, son: { ad: 'KART KODU', deger: 'RP 12' } }), 'kEmir', 'kProje', 'kSonAdi', 'kSon'), ['UE-1', 'Projesiz', 'KART KODU', 'RP 12']);
  });
  test('malzeme etiketi: ayırma iş bağı değildir; ayrılan toplam, işleri ve basım anı kendi gözündedir', () => {
    const d = malzemeOrnegi({}, { ayrilanlar: [{ emirNo: 'UE-1', miktar: '80' }, { emirNo: 'UE-2', miktar: '30.5' }] });
    assert.deepEqual(goz(d, 'kEmir', 'kProje', 'kSon', 'kSonAlt'), ['İşe bağlı değil', 'Projesiz', '110,5 kg', `UE-1, UE-2${SATIR_BASI}29.12.2026 17:40`]);
    assert.deepEqual(goz(malzemeOrnegi(), 'kSon', 'kSonAlt'), ['Ayrılan yok', '29.12.2026 17:40']);
    const uc = malzemeOrnegi({}, { ayrilanlar: ['UE-1', 'UE-2', 'UE-3'].map((emirNo) => ({ emirNo, miktar: '1' })) });
    assert.equal(uc['kSonAlt'], `UE-1 ve 2 iş daha${SATIR_BASI}29.12.2026 17:40`);
  });
  test('malzeme etiketi: birden çok işe verilmiş lotta işlerin hepsi sayılır, projeler farklıysa sayısı yazar', () => {
    const iki = malzemeOrnegi({}, { isler: [IS, { emirNo: 'UE-004530', proje: null }] });
    assert.deepEqual(goz(iki, 'kEmir', 'kProje'), ['UE-004512, UE-004530', '2 proje']);
    const uc = malzemeOrnegi({}, { isler: [IS, { ...IS, emirNo: 'UE-2' }, { ...IS, emirNo: 'UE-3' }] });
    assert.deepEqual(goz(uc, 'kEmir', 'kProje'), ['UE-004512 ve 2 iş daha', 'ORN-PRJ-07 · Örnek pompa']);
  });
  test('malzeme etiketi: bir kısmının işi yazılı değilse tek numara kesin görünmez; işlenmiş parçanın işi yazılı değilse öyle yazar', () => {
    assert.deepEqual(goz(malzemeOrnegi({}, { isler: [IS], kalaniIssiz: true }), 'kEmir', 'kProje'), ['UE-004512, kalanı işsiz', 'ORN-PRJ-07 · Örnek pompa']);
    const iki = malzemeOrnegi({}, { isler: [COK_UZUN_IS, UZUN_IS], kalaniIssiz: true });
    assert.deepEqual(goz(iki, 'kEmirUzun', 'kEmirK'), [`${COK_UZUN_IS.emirNo} ve 1 iş daha,${SATIR_BASI}kalanı işsiz`, '2 iş, kalanı işsiz']);
    assert.deepEqual(goz(malzemeOrnegi({}, { kalaniIssiz: true }), 'kEmir', 'kProje'), ['İşe bağlı değil', 'Projesiz']);
    assert.deepEqual(goz(malzemeOrnegi({}, { isiBilinmiyor: true }), 'kEmir', 'kProje'), ['İşi bilinmiyor', 'Belli değil']);
    assert.deepEqual(goz(teslimOrnegi(null, KAYNAKLAR['tek lot, işi bilinmiyor']!), 'kEmir', 'kProje'), ['İşi bilinmiyor', 'Belli değil']);
  });
  test('üretim lotunun etiketi alış lotunun belgelerini ve GKK\'sını yazar; biten parçada ham maddesininki yazar, tedarikçisi yoktur', () => {
    const d = (ad: string, urun: boolean) => goz(malzemeOrnegi(URETIM_LOTU, { isler: [IS], uretimden: { kaynak: KAYNAKLAR[ad]!, urun, tedarikci: 'Örnek Çelik' } }), 'kGkk', 'kGkkAlt', 'kKaynak', 'kKaynakAlt');
    assert.deepEqual(d('tek lot', false), ['GKK-000031', '28.12.2026 · kabul 120 kg', 'Örnek Çelik', `Asıl lot LT-000123${SATIR_BASI}ORN-S-01 · Döküm ORN-D-01`]);
    assert.deepEqual(d('iki lot', false), ['2 GKK', `GKK-000031${SATIR_BASI}GKK-000034`, '2 lot', `LT-000123${SATIR_BASI}LT-000130`]);
    assert.deepEqual(d('malzeme verilmemiş', false).slice(0, 3), ['Bulunamadı', 'Ham madde lotu bilinmiyor', 'Lot bilinmiyor']);
    assert.deepEqual(d('tek lot', true), ['GKK-000031', "Ham maddesinin GKK'sı", 'Üretimden', 'Ham madde LT-000123']);
    assert.deepEqual(d('tek lot, kalanı lotsuz', true), ['GKK-000031', 'Bir kısmının lotu yok', 'Üretimden', `Ham madde LT-000123${SATIR_BASI}Bir kısmının lotu yok`]);
    assert.equal(d('üç lot, kalanı lotsuz', true)[3], `Ham madde LT-000123${SATIR_BASI}ve 2 lot daha, kalanı lotsuz`);
    assert.deepEqual(d('alt parçalı', true), ['Alt parçalarda', 'Alt parçaların etiketinde', 'Üretimden', 'Alt parçalardan']);
    assert.deepEqual(d('lotu yazılmamış', true).slice(2), ['Üretimden', `Ham madde lotu bilinmiyor${SATIR_BASI}Malzemenin lotu yazılmamış`]);
  });
  test('uzun iş numarası hiçbir yerde sonundan kesilmez; sığmayan çok iş sayısıyla yazar', () => {
    const [a, b] = [COK_UZUN_IS, UZUN_IS];
    const iki = malzemeOrnegi({}, { isler: [a, b], ayrilanlar: [{ emirNo: a.emirNo, miktar: '80' }] });
    assert.deepEqual(goz(iki, 'kEmir', 'kEmirUzun', 'kEmirK'), [null, `${a.emirNo},${SATIR_BASI}${b.emirNo}`, '2 iş, no ekranda']);
    assert.deepEqual(goz(iki, 'kSon', 'kSonAlt'), ['80 kg', `ORN.PRJ07-ORN-FLN-00002-${SATIR_BASI}26-12-001/1 · 29.12 17:40`]);
    assert.equal(malzemeOrnegi({}, { ayrilanlar: [a, b].map(({ emirNo }) => ({ emirNo, miktar: '1' })) })['kSonAlt'], `2 iş, no ekranda${SATIR_BASI}29.12.2026 17:40`);
    for (const boy of ['100x100', '100x50']) {
      const { ogeler } = cizilenler.find((c) => c.ad.includes('teslim, bölünmüş işin uzun numarası') && c.s.anahtar.endsWith(boy))!;
      assert.ok(metinler(ogeler).some((o) => o.satirlar.join('') === a.emirNo), boy);
    }
  });
  test('malzeme etiketi: müşterinin malında gönderen müşteridir; iadede asıl lot yazar; uzun unvan sözcük arasından kısalır', () => {
    assert.equal(malzemeOrnegi({ musteriMali: 'ORN Müşteri' })['kKaynak'], 'ORN Müşteri');
    const iade = malzemeOrnegi({ tedarikci: null }, { ...AYRILAN_YOK, asilLot: 'LT-000088' });
    assert.equal(iade['kKaynak'], 'Müşteri iadesi');
    assert.match(iade['kKaynakAlt'] ?? '', /^Asıl lot LT-000088/);
    assert.match(iade['kKaynakK'] ?? '', /Asıl lot LT-000088$/);
    const uzun = malzemeOrnegi({ tedarikci: 'Örnek Uzun Unvanlı Çelik Sanayi ve Ticaret A.Ş.' });
    assert.equal(uzun['kKaynak'], 'Örnek Uzun');
    assert.match(uzun['kKaynakAlt'] ?? '', /^Unvanlı Çelik Sanayi ve/);
  });
  test('hatalı parça: ayrılırken HATALI, kabulde KABUL, retde RED; ayıran, neden, karar veren ve uygunsuzluk no', () => {
    const statu = (k: typeof HATALI.karar) => hataliOrnegi(k, KAYNAKLAR['tek lot']!)['kStatu'];
    assert.deepEqual([null, 'kabul', 'sartli_kabul', 'rework', 'hurda', 'red'].map((k) => statu(k as typeof HATALI.karar)), ['HATALI', 'KABUL', 'ŞARTLI KABUL', 'HATALI', 'HATALI', 'RED']);
    const d = hataliOrnegi('red', KAYNAKLAR['tek lot']!);
    assert.deepEqual(goz(d, 'kStatuAlt', 'kKim', 'kKimAlt', 'kSon', 'kSonAlt', 'kSonucUst', 'kSonucAlt', 'redCerceve'),
      ['Örnek ölçü dışı', 'Örnek Operatör', '29.12.2026 10:42', 'Örnek Kaliteci', `29.12.2026 13:20${SATIR_BASI}ORN-NCR-12`, 'RED', 'Örnek karar notu', 'evet']);
    assert.equal(hataliKunyesi({}, { ...HATALI, kisi: { id: 1, ad: null } } as unknown as typeof HATALI, { is: IS, kaynak: KAYNAKLAR['tek lot']! })['kKim'], 'Kayıtta yok');
  });
});
