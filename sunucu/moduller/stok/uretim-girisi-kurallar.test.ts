import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimDurumlari, bitirilmediMi, firmada, GELEN_FARKLI, islenen, kalan, KONTROL_NEDENI, sorunMu, suzgectenGecer, type DurumluEmir } from './uretim-girisi-kurallar.ts';

type Adim = Parameters<typeof adimDurumlari>[0][number];
const ADET = 100;
// Zincir: her operasyonun geleni öncekinin sağlamıdır (ilkinde emir adedi); `ek` gerekeni ezer.
function zincir(...ekler: Partial<Adim>[]): Adim[] {
  const l: Adim[] = [];
  for (const [i, ek] of ekler.entries()) {
    l.push({
      opNo: 10 * (i + 1), durum: 'calisiyor', fason: false, kontrol: false, bag: i === 0 ? 'ilk' : 'onceki', gelen: i === 0 ? ADET : l[i - 1]!.saglam ?? 0,
      giden: null, saglam: null, hurda: null, ayrilan: null, ...ek,
    });
  }
  return l;
}
const turler = (l: Adim[]) => adimDurumlari(l, ADET).map((d) => d.sorun?.tur ?? null);
const nedenler = (l: Adim[]) => adimDurumlari(l, ADET).map((d) => d.denetlenmedi);

describe('4770 üretim girişi: sorun kuralları', () => {
  test('T25: art arda sayılmamış operasyonların her biri eksiktir; emrin adedini aşan operasyon fazladır ve öncekinden istemez', () => {
    const l = zincir({ saglam: 10 }, { saglam: 10 }, { saglam: 50 });
    assert.deepEqual(turler(l), ['eksik-girilmis', 'eksik-girilmis', null]);
    const [ilk] = adimDurumlari(l, ADET);
    assert.match(ilk!.sorun!.metin, /OP 30 için buradan 50 sağlam .* burada 10 sağlam; 40 adet eksik/);
    assert.deepEqual(turler(zincir({ saglam: 10 }, { saglam: 10 }, { saglam: 120 })), [null, null, 'fazla-girilmis']);
  });

  test('T1: eksik girilmiş eşitlikte susar, bir adette yazar; aradaki hurda ve kalitedeki öncekinin eksiğine eklenir', () => {
    assert.deepEqual(turler(zincir({ saglam: 50 }, { saglam: 50 })), [null, null]);
    assert.deepEqual(turler(zincir({ saglam: 49 }, { saglam: 50 })), ['eksik-girilmis', null]);
    const l = zincir({ saglam: 50 }, { saglam: 40, hurda: 3, ayrilan: 7 }, { saglam: 45 });
    const d = adimDurumlari(l, ADET);
    assert.deepEqual(d.map((x) => x.sorun?.tur ?? null), ['eksik-girilmis', 'eksik-girilmis', null]);
    assert.match(d[0]!.sorun!.metin, /55 sağlam çıkmış olmalı, burada 50 sağlam; 5 adet eksik/);
  });

  test('T1: fazla girilmiş sınırı emir adedi eksi önceki hurda ve kalitededir', () => {
    assert.deepEqual(turler(zincir({ saglam: 90, hurda: 4, ayrilan: 6 }, { saglam: 90 })), [null, null]);
    assert.deepEqual(turler(zincir({ saglam: 90, hurda: 4, ayrilan: 6 }, { saglam: 91 })), [null, 'fazla-girilmis']);
    assert.deepEqual(turler(zincir({ saglam: 101 })), ['fazla-girilmis']);
  });

  test('T1: gidiş eksik ve dönüş eksik; hasarlı dönen de gidenin içindedir', () => {
    assert.deepEqual(turler(zincir({ saglam: 60 }, { fason: true, giden: 60, saglam: 55, hurda: 5 }, { saglam: 55 })), [null, null, null]);
    assert.deepEqual(turler(zincir({ saglam: 60 }, { fason: true, giden: 59, saglam: 55, hurda: 5 }, { saglam: 55 })), [null, 'gidis-eksik', null]);
    assert.deepEqual(turler(zincir({ saglam: 60 }, { fason: true, giden: 60, saglam: 20 }, { saglam: 21 })), [null, 'donus-eksik', null]);
    assert.match(adimDurumlari(zincir({ saglam: 60 }, { fason: true }, { saglam: 21 }), ADET)[1]!.sorun!.metin, /fasondan dönüş hiç girilmemiş; 21 adet eksik/);
  });

  test('T1: gidişi eksik fasonda önce gidiş yazar, aynı operasyonda dönüş eksiği ikinci kez yazılmaz', () => {
    assert.deepEqual(turler(zincir({ saglam: 60 }, { fason: true, giden: 10, saglam: 12 }, { saglam: 15 })), [null, 'gidis-eksik', null]);
  });

  test('T30: önceki sağlamdan fazla fasona giden parça öncekinde eksiktir, fasonda fazla değildir', () => {
    assert.deepEqual(turler(zincir({ saglam: 50 }, { fason: true, giden: 60 })), ['eksik-girilmis', null]);
  });

  test('T26: hiç sayılmamış operasyon eksiktir ve metni sıfır yazmaz', () => {
    const [, d] = adimDurumlari(zincir({ saglam: 50 }, {}, { saglam: 30 }), ADET);
    assert.equal(d!.sorun?.tur, 'eksik-girilmis');
    assert.match(d!.sorun!.metin, /üretim hiç girilmemiş; 30 adet eksik/);
  });

  test('öneri sorunu kapatan sağlam toplamıdır; hurda ve ayrılan sayılır, fasonda ve ilk operasyonun eksik bitişinde öneri yoktur', () => {
    const oneriler = (l: Adim[]) => adimDurumlari(l, ADET).map((d) => d.sorun?.oneri ?? null);
    const bitmis = { durum: 'tamam' } as const;
    assert.deepEqual(oneriler(zincir({ saglam: 10 }, { saglam: 10, hurda: 2 }, { saglam: 50 })), [52, 50, null]);
    assert.deepEqual(oneriler(zincir({ saglam: 90, hurda: 4, ayrilan: 6 }, { saglam: 88, hurda: 5 })), [null, 85]);
    assert.deepEqual(oneriler(zincir({ saglam: 5 }, { saglam: 3, hurda: 200 })), [null, null], 'fazlası sağlamdan büyükse yazılacak toplam yoktur');
    assert.deepEqual(oneriler(zincir({ saglam: 80, ...bitmis }, { saglam: 70, hurda: 3, ...bitmis })), [null, 77]);
    assert.deepEqual(oneriler(zincir({ fason: true, giden: 100, saglam: 30 }, { saglam: 45 })), [null, null]);
    for (const [i, ad] of [[0, 'eksik'], [1, 'fazla']] as const) {
      const l = i === 0 ? zincir({ saglam: 10 }, { saglam: 50 }) : zincir({ saglam: 90, hurda: 4, ayrilan: 6 }, { saglam: 88, hurda: 5 });
      assert.equal(adimDurumlari(l.map((a, n) => (n === i ? { ...a, saglam: oneriler(l)[i]! } : a)), ADET)[i]!.sorun, null, `${ad}: öneri yazılınca sorun kalmaz`);
    }
  });

  test('T1, T28: bitmiş ama sayılmamış parça sorundur; ilk operasyonda hedeften eksik bitiş yalnız bilgidir', () => {
    const bitmis = { durum: 'tamam' } as const;
    assert.deepEqual(turler(zincir({ saglam: 100, ...bitmis }, { saglam: 90, hurda: 10, ...bitmis })), [null, null]);
    const l = zincir({ saglam: 80, ...bitmis }, { saglam: 79, ...bitmis });
    const d = adimDurumlari(l, ADET);
    assert.deepEqual(d.map((x) => [x.sorun?.tur, x.sorun?.bilgi]), [['eksik-bitmis', true], ['eksik-bitmis', false]]);
    assert.deepEqual(d.map(sorunMu), [false, true]);
    assert.deepEqual(turler(zincir({ saglam: 80 })), [null], 'süren operasyonda kalan sorun değildir');
  });

  test('T27: kontrol, dal, çarpan, bağımsız ve iptal önceki denetlenmez, ötekiler denetlenir', () => {
    const l = zincir({ saglam: 50, durum: 'tamam', gelen: 50 }, { bag: 'dal', gelen: 80, saglam: 40 }, { saglam: 45 }, { fason: true, giden: 10, saglam: 12 });
    assert.deepEqual(nedenler(l), [GELEN_FARKLI, 'dallı rota', null, null]);
    assert.deepEqual(turler(l), [null, 'eksik-girilmis', null, 'gidis-eksik']);
    assert.deepEqual(nedenler(zincir({ saglam: 5 }, { bag: 'carpan' }, { bag: 'bagimsiz', gelen: null }, { bag: 'iptal' })),
      [null, 'parça başına birden çok adet', 'öncekini beklemeyen operasyon', 'önceki operasyon iptal']);
    assert.deepEqual(turler(zincir({ saglam: 50 }, { bag: 'bagimsiz', gelen: null, fason: true, giden: 3, saglam: 4 })), [null, 'gidis-eksik']);
  });

  test('T27: kontrol operasyonunda zincir kesilir, sonrası kendi geleninden denetlenir', () => {
    const l = zincir({ saglam: 10 }, { kontrol: true, saglam: 40, durum: 'tamam' }, { saglam: 41 }, { saglam: 5 });
    assert.deepEqual(nedenler(l), [null, KONTROL_NEDENI, null, null]);
    assert.deepEqual(turler(l), [null, null, 'fazla-girilmis', null]);
  });

  test('T27: açık kontrol operasyonu sınırı yeniden başlatmaz, kontrole eksik yazılmaz', () => {
    assert.deepEqual(turler(zincir({ saglam: 10 }, { kontrol: true, saglam: 40 }, { saglam: 41 })), [null, null, null]);
    assert.deepEqual(turler(zincir({ saglam: 10 }, { kontrol: true, saglam: 10, durum: 'tamam' }, { saglam: 12 })), [null, null, 'fazla-girilmis']);
    assert.deepEqual(turler(zincir({ saglam: 10 }, { kontrol: true, saglam: 10 }, { saglam: 12 })), [null, null, null], 'kontrol 10, sonraki 12: kontrolde sorun yok');
  });

  test('K9: denetlenmeyen operasyonda gelenden az bitirme yazılmaz', () => {
    const [, d] = adimDurumlari(zincir({ saglam: 60 }, { gelen: 50, saglam: 40, durum: 'tamam' }), ADET);
    assert.deepEqual(d, { sorun: null, denetlenmedi: GELEN_FARKLI });
  });

  test('T27: geleni öncekinin sağlamı olmayan (kollu) operasyon öncekine eksik yazdırmaz', () => {
    const l = zincir({ saglam: 10 }, { gelen: 50, saglam: 50 });
    assert.deepEqual([turler(l), nedenler(l)], [[null, null], [null, GELEN_FARKLI]]);
  });

  const takili = (ek: Partial<NonNullable<Adim['takili']>> = {}): Pick<Adim, 'takili'> =>
    ({ takili: { tur: 'yazilamadi', saglam: 30, metin: '30 adet · ORN neden', ayrinti: '30 adet · ORN neden. ORN yapılacak.', kendiliginden: false, ...ek } });
  const metin = (l: Adim[], i: number) => adimDurumlari(l, ADET)[i]!.sorun?.metin;

  test('T47: yazılamayan sayım eksiğin yerine geçer; yazılınca da kalacak eksik aynı satırda yazar', () => {
    assert.deepEqual(adimDurumlari(zincir({ saglam: 10, ...takili() }, { saglam: 40 }), ADET)[0], {
      sorun: { tur: 'smartes-yazilamadi', metin: '30 adet · ORN neden', ayrinti: '30 adet · ORN neden. ORN yapılacak.', bilgi: false, oneri: null }, denetlenmedi: null,
    });
    const [d] = adimDurumlari(zincir({ saglam: 10, ...takili() }, { saglam: 45 }), ADET);
    assert.deepEqual([d!.sorun!.metin, d!.sorun!.ayrinti], [
      '30 adet · ORN neden. Yazılsa da OP 20 için 5 adet eksik kalır', '30 adet · ORN neden. ORN yapılacak. Yazılsa da OP 20 için 5 adet eksik kalır',
    ]);
    assert.deepEqual(turler(zincir({ saglam: 10, ...takili({ saglam: 0 }) }, { saglam: 10 })), ['smartes-yazilamadi', null], 'net sıfır olsa da kayıt yazar');
    assert.equal(adimDurumlari(zincir({ saglam: 10, ...takili({ ayrinti: '30 adet · ORN neden' }) }), ADET)[0]!.sorun!.ayrinti, null, 'kısaltma yoksa ayrıntı yoktur');
  });

  test('T48: takılı adet zincire katılmaz; önceki operasyonun sorunu ve sayılar değişmez', () => {
    const yalin = zincir({ saglam: 10 }, { saglam: 10 }, { saglam: 12 });
    const l = yalin.map((a, i) => (i === 1 ? { ...a, ...takili() } : a));
    assert.deepEqual(adimDurumlari(l, ADET)[0], adimDurumlari(yalin, ADET)[0]);
    assert.deepEqual([islenen(l[1]!), kalan(l[1]!)], [10, 0]);
    assert.deepEqual(turler(zincir({ saglam: 10 }, { saglam: 10, ...takili() })), [null, 'smartes-yazilamadi']);
  });

  test('T53: fazla girilmiş operasyonda takılı sayım yazar, fazlası içindedir; takılı kalkınca fazla girilmiş', () => {
    const l = zincir({ saglam: 50, hurda: 50 }, { saglam: 60, ...takili({ saglam: 10 }) });
    assert.deepEqual(turler(l), [null, 'smartes-yazilamadi']);
    assert.match(metin(l, 1)!, /ORN neden\. Zaten 10 fazla$/);
    assert.deepEqual(turler([l[0]!, { ...l[1]!, takili: null }]), [null, 'fazla-girilmis']);
  });

  test('T54: düzeltme sağlamdan düşer: eksik yokken de yazılınca eksik kalabilir', () => {
    assert.match(metin(zincir({ saglam: 10, ...takili({ saglam: 25 }) }, { saglam: 40 }), 0)!, /OP 20 için 5 adet eksik kalır$/);
    assert.match(metin(zincir({ saglam: 10, ...takili({ saglam: -5 }) }, { saglam: 10 }), 0)!, /OP 20 için 5 adet eksik kalır$/);
  });

  test('T56: denetlenmeyen operasyonda takılı sayım yazar, nedeni de durur, artan hesaplanmaz; gidişi eksik fasonda ikisi birlikte', () => {
    for (const ek of [{ kontrol: true }, { bag: 'dal' }, { bag: 'bagimsiz', gelen: null }] as const) {
      const [, d] = adimDurumlari(zincir({ saglam: 5 }, { saglam: 1, ...ek, ...takili({ saglam: 1 }) }, { saglam: 50 }), ADET);
      assert.deepEqual([d!.sorun?.tur, d!.sorun?.metin, d!.denetlenmedi !== null], ['smartes-yazilamadi', '30 adet · ORN neden', true]);
    }
    assert.deepEqual(turler(zincir({ saglam: 80, durum: 'tamam', ...takili() })), ['smartes-yazilamadi'], 'bitmiş operasyon');
    assert.match(metin(zincir({ saglam: 60 }, { fason: true, giden: 10, saglam: 12, ...takili() }), 1)!, /Ayrıca 12 döndü, 10 gönderilmiş görünüyor$/);
  });

  test('T51: bekleyen ve okunmakta olan geçmiş de eksiğin yerine geçer; kendiliğinden düzelen sorun sayılmaz, artanı varsa sayılır', () => {
    const bekleyen = (adet: number) => zincir({ saglam: 10, ...takili({ tur: 'bekliyor', kendiliginden: true }) }, { saglam: adet });
    assert.deepEqual([turler(bekleyen(40)), adimDurumlari(bekleyen(40), ADET).map(sorunMu)], [['smartes-bekliyor', null], [false, false]]);
    assert.equal(sorunMu(adimDurumlari(bekleyen(41), ADET)[0]!), true);
    const [g] = adimDurumlari(zincir({ saglam: 10, ...takili({ tur: 'gecmis', saglam: 0, metin: 'Geçmiş sayım okunuyor' }) }, { saglam: 40 }), ADET);
    assert.deepEqual([g!.sorun!.tur, g!.sorun!.metin], ['smartes-gecmis', 'Geçmiş sayım okunuyor'], 'adedi bilinmeyen geçmişte artan yazılmaz');
  });

  test('D4 (T1): SmartES farkı takılı sayımdan sonra, zincirin sorunlarından önce gelir; önerilen toplam farkı kapatır, zincire katılmaz', () => {
    const fark = { smartes: 58, fark: 8 };
    const l = zincir({ saglam: 50, smartesFarki: fark }, { saglam: 60 });
    const [ilk, ikinci] = adimDurumlari(l, ADET);
    assert.deepEqual([ilk!.sorun?.tur, ilk!.sorun?.oneri, ilk!.sorun?.bilgi, ikinci!.sorun], ['smartes-farki', 58, false, null]);
    assert.deepEqual(turler(zincir({ saglam: 50 }, { saglam: 60 })), ['eksik-girilmis', null], 'fark kapanınca kalan eksik yazar');
    const takili = { tur: 'bekliyor' as const, saglam: 8, hatali: 0, duzeltme: 0, metin: 'ORN', ayrinti: 'ORN', kendiliginden: true };
    assert.equal(turler(zincir({ saglam: 50, smartesFarki: fark, takili }))[0], 'smartes-bekliyor');
  });

  test('kalan, firmada ve işlenen; bağımsızda kalan yoktur', () => {
    const [a, f, b] = zincir({ saglam: 50, hurda: 2, ayrilan: 3 }, { fason: true, giden: 30, saglam: 10, hurda: 1 }, { bag: 'bagimsiz', gelen: null });
    assert.deepEqual([islenen(a!), kalan(a!), firmada(a!)], [55, 45, 0]);
    assert.deepEqual([islenen(f!), kalan(f!), firmada(f!)], [30, 20, 19]);
    assert.equal(kalan(b!), null);
    const [, fazlaDonen] = zincir({ saglam: 50 }, { fason: true, giden: 30, saglam: 32 });
    assert.equal(kalan(fazlaDonen!), 20, 'fasonda kalan gönderilmemiş parçadır, dönenle azalmaz');
  });

  test('süzgeçler: sorunlu bilgiyi saymaz, kalan firmadakini de sayar', () => {
    const emir = (l: Adim[], smartes = false): DurumluEmir => ({ emir: { adimlar: l, smartes } as unknown as DurumluEmir['emir'], durumlar: adimDurumlari(l, ADET) });
    const bilgi = emir(zincir({ saglam: 80, durum: 'tamam' }, { saglam: 80, durum: 'tamam' }));
    assert.equal(suzgectenGecer('sorunlu', bilgi), false);
    assert.equal(suzgectenGecer('sorunlu', emir(zincir({ saglam: 1 }, { saglam: 2 }))), true);
    assert.equal(suzgectenGecer('smartes', emir(zincir({ saglam: 1, ...takili() }))), true, 'T52: CORE emrinde takılı sayım');
    const bitti = zincir({ saglam: 100 }, { fason: true, giden: 100, saglam: 100 });
    assert.equal(suzgectenGecer('kalan', emir(bitti)), false);
    assert.equal(suzgectenGecer('kalan', emir([bitti[0]!, { ...bitti[1]!, saglam: 99 }])), true);
    assert.deepEqual([suzgectenGecer('fason', emir(bitti)), suzgectenGecer('fason', bilgi), suzgectenGecer('smartes', bilgi), suzgectenGecer('smartes', emir([], true)), suzgectenGecer('hepsi', emir([]))],
      [true, false, false, true, true]);
  });

  test('5381: bitirilmedi, gelenin hepsi yazılmış açık operasyondur; kilitli, sayaçlı ya da planlamanın partisini bekleyen değildir', () => {
    const op = (ek: Partial<Parameters<typeof bitirilmediMi>[0]> = {}): Parameters<typeof bitirilmediMi>[0] => ({ ...zincir({ gelen: 9, saglam: 8, hurda: 1 })[0]!, kilit: null, smartes: false, katilacak: null, ...ek });
    const acik = { saglam: null, hurda: null };
    assert.equal(bitirilmediMi(op(), null), true);
    assert.equal(bitirilmediMi(op({ katilacak: { adet: 1, metin: '', planlama: false } }), null), true, 'hatalı parça karardayken de');
    for (const ek of [{ saglam: 7 }, { durum: 'tamam' }, { durum: 'bekliyor' }, { gelen: 0, saglam: null, hurda: null }, { kontrol: true }, { smartes: true }, { kilit: 'x' }, { katilacak: { adet: 1, metin: '', planlama: true } }] as const) {
      assert.equal(bitirilmediMi(op(ek), null), false, JSON.stringify(ek));
    }
    const fason = (ek: Partial<Parameters<typeof bitirilmediMi>[0]> = {}) => op({ fason: true, giden: 9, ...ek });
    assert.deepEqual([bitirilmediMi(fason(), acik), bitirilmediMi(fason({ saglam: 7 }), acik), bitirilmediMi(fason({ giden: 8, saglam: 7 }), acik)], [true, false, false]);
    assert.deepEqual([bitirilmediMi(fason(), null), bitirilmediMi(fason(), { ...acik, saglam: 'kalite kararı' })], [false, false]);
  });
});
