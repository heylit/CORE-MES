import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Govde } from '../kurallar.ts';
import { basamakDurumlari, basamakOnaycilari, birlikteIzinliler, izinOnaylayanlari, kararAdimi, onayAkisi, onayEksigi } from './kurallar.ts';
import type { OnayDuzeni, OnaySatiri } from './kurallar.ts';

// Kişi numaraları: 1 çalışan, 2 birim sorumlusu, 3 genel müdür yardımcısı, 4 genel müdür, 5 ve 6 İK, 7 vekil müdür.
const kart = (id: string, kisiId: number | null, ek: Govde = {}): Govde => ({ id, kind: 'emp', ad: id, soyad: 'Deneme', ...(kisiId === null ? {} : { kisiId }), ...ek });
const PERSONEL = [
  kart('cal', 1, { departmanId: 'urt', yoneticiId: 'sor' }), kart('sor', 2, { departmanId: 'urt', yoneticiId: 'gm' }), kart('gmy', 3, { departmanId: 'yon', yoneticiId: 'gm' }),
  kart('gm', 4, { departmanId: 'yon' }), kart('ik1', 5, { departmanId: 'ikd', yoneticiId: 'sor' }), kart('ik2', 6, { departmanId: 'ikd', yoneticiId: 'sor' }), kart('vek', 7, { departmanId: 'kal' }),
];
const duzen = (ek: Partial<OnayDuzeni> = {}): OnayDuzeni => ({
  personeller: PERSONEL, departmanlar: [{ id: 'urt', yoneticiId: 'sor' }, { id: 'yon', yoneticiId: 'gm' }],
  genelMudurYardimcilari: [3], genelMudurler: [4], ik: () => [5, 6], yetkili: new Set([2, 3, 4, 5, 6, 7]), vekaletler: [], ...ek,
});
const izin = (empId = 'cal', ek: Govde = {}): Govde => ({ id: 'l1', kind: 'leave', empId, tur: 'Yıllık izin', baslangic: '2027-02-01', bitis: '2027-02-03', gun: 3, durum: 'Beklemede', ...ek });
const satir = (basamak: 1 | 2 | 3, kisiId: number, ek: Partial<OnaySatiri> = {}): OnaySatiri => ({ basamak, sonuc: 'onay', icerik: izin(), kisiId, vekaletId: null, zaman: '2027-01-04T10:00:00Z', ...ek });
const kisiler = (o: readonly { kisiId: number }[]): number[] => o.map((x) => x.kisiId);
// Talebin üç basamağının onaycıları; her basamak ilk onaycısıyla kapanır.
function zincir(empId: string, d: OnayDuzeni): number[][] {
  const l = izin(empId);
  const satirlar: OnaySatiri[] = [];
  const sonuc: number[][] = [[], [], []];
  for (let i = 0; i < 3; i++) {
    const a = onayAkisi(l, satirlar, d);
    if (a.sirada === null) break;
    sonuc[a.sirada - 1] = kisiler(a.onaycilar);
    const adim = a.onaycilar.length === 0 ? null : kararAdimi(l, a, a.onaycilar[0]!.kisiId, 'Onaylandı', d);
    if (adim === null) break;
    satirlar.push(...adim.yazilacak.map((s) => ({ ...s, zaman: '' })));
  }
  return sonuc;
}

describe('izin onayı kuralları (4879)', () => {
  test('madde 26: onaycı tablosu; isteyen onaycıysa kendi yerine üstü onaylar', () => {
    assert.deepEqual(zincir('cal', duzen()), [[2], [3], [5, 6]]);
    assert.deepEqual(zincir('sor', duzen()), [[], [3], [5, 6]], 'birim sorumlusu');
    assert.deepEqual(zincir('gmy', duzen()), [[], [4], [5, 6]], 'genel müdür yardımcısı');
    assert.deepEqual(zincir('gmy', duzen({ genelMudurYardimcilari: [3, 7] })), [[], [4], [5, 6]], 'öteki yardımcı değil, üstü');
    assert.deepEqual(zincir('gm', duzen()), [[], [3], [5, 6]], 'genel müdür');
    assert.deepEqual(zincir('ik1', duzen()), [[2], [3], [6]], 'İK çalışanı: başka İK yetkilisi');
    assert.deepEqual(zincir('ik1', duzen({ ik: () => [5] })), [[2], [3], [4]], 'başka İK yoksa Genel Müdür');
  });

  test('madde 26, 39: boş basamağın yedeği; onaycı kalmazsa talep onaylanmaz, eksik görünür', () => {
    assert.deepEqual(zincir('cal', duzen({ genelMudurYardimcilari: [] })), [[2], [4], [5, 6]]);
    assert.deepEqual(zincir('cal', duzen({ ik: () => [] })), [[2], [3], [4]]);
    const d = duzen({ genelMudurYardimcilari: [], genelMudurler: [] });
    const a = onayAkisi(izin(), [satir(1, 2)], d);
    assert.deepEqual([a.sirada, a.onaycilar, onayEksigi('cal', a, d)], [2, [], 'onayci']);
    assert.equal(kararAdimi(izin(), a, 2, 'Onaylandı', d), null);
  });

  test('madde 10: birim sorumlusu tanımlı değilse, ayrıldıysa ya da onay yetkisi yoksa departman yöneticisi, o da yoksa ikinci basamak', () => {
    const yalniz = duzen({ departmanlar: [] });
    const degis = (ek: Govde) => ({ ...yalniz, personeller: PERSONEL.map((p) => (p['id'] === 'sor' ? { ...p, ...ek } : p)) });
    for (const [ad, d] of [
      ['ayrıldı', degis({ cikisTarihi: '2026-12-01' })], ['hesabı yok', degis({ kisiId: undefined })], ['yetkisi yok', { ...yalniz, yetkili: new Set([3, 4, 5, 6]) }],
    ] as const) {
      const a = onayAkisi(izin(), [], d);
      assert.deepEqual([a.sirada, a.birinciGeciliyor, kisiler(a.onaycilar), onayEksigi('cal', a, d)], [2, true, [3], 'sorumlu'], ad);
    }
    const bagsiz = { ...duzen(), personeller: PERSONEL.map((p) => (p['id'] === 'cal' ? { ...p, yoneticiId: undefined } : p)) };
    assert.deepEqual(kisiler(onayAkisi(izin(), [], bagsiz).onaycilar), [2], 'departman yöneticisi');
    const yetkisiz = duzen({ departmanlar: [{ id: 'urt', yoneticiId: 'vek' }], yetkili: new Set([3, 4, 5, 6, 7]) });
    assert.deepEqual(kisiler(onayAkisi(izin(), [], yetkisiz).onaycilar), [7], 'yöneticinin onay yetkisi yoksa departman yöneticisi');
    assert.equal(onayEksigi('sor', onayAkisi(izin('sor'), [], duzen()), duzen()), null, 'birim sorumlusunun geçilen basamağı eksik değildir');
  });

  test('madde 11, 27: art arda basamakların onaycısı bir kez onaylar; tek kişi en çok iki basamak kapatır', () => {
    const d = duzen({ genelMudurYardimcilari: [2], ik: () => [2] });
    const adim = kararAdimi(izin(), onayAkisi(izin(), [], d), 2, 'Onaylandı', d)!;
    assert.deepEqual(adim.yazilacak.map((s) => [s.basamak, s.sonuc, s.kisiId]), [[1, 'onay', 2], [2, 'onay', 2]]);
    assert.deepEqual([adim.durum, adim.sonraki.sirada, kisiler(adim.sonraki.onaycilar)], ['Beklemede', 3, [4]], 'üçüncüsü yedeğe gider');
    const son = kararAdimi(izin(), onayAkisi(izin(), [satir(1, 2), satir(2, 2)], d), 4, 'Onaylandı', d)!;
    assert.deepEqual([son.durum, son.sonraki.sirada], ['Onaylandı', null]);
  });

  test('madde 2, 3: sırası gelmeyen karar veremez; ret her basamakta talebi kapatır', () => {
    const d = duzen();
    const a = onayAkisi(izin(), [], d);
    for (const kisi of [1, 3, 5, 7]) assert.equal(kararAdimi(izin(), a, kisi, 'Onaylandı', d), null, String(kisi));
    const r = kararAdimi(izin(), onayAkisi(izin(), [satir(1, 2)], d), 3, 'Reddedildi', d)!;
    assert.deepEqual([r.durum, r.yazilacak.map((s) => [s.basamak, s.sonuc])], ['Reddedildi', [[2, 'ret']]]);
  });

  test('madde 13, 27, 28: vekil verenin sırasında onaylar; kendi iznini onaylayamaz, o zaman yedek de görür', () => {
    const d = duzen({ vekaletler: [{ id: 90, verenId: 3, vekilId: 7 }] });
    const a = onayAkisi(izin(), [satir(1, 2)], d);
    assert.deepEqual(a.onaycilar, [{ kisiId: 3, vekaletId: null }, { kisiId: 7, vekaletId: 90 }]);
    assert.deepEqual(kararAdimi(izin(), a, 7, 'Onaylandı', d)!.yazilacak.map((s) => s.vekaletId), [90]);
    assert.deepEqual(kisiler(basamakOnaycilari(2, 'vek', [], d)), [3, 4], 'isteyen vekilin kendisi');
    const iki = [satir(1, 7), satir(2, 7)];
    assert.deepEqual(kisiler(basamakOnaycilari(3, 'cal', iki, duzen({ ik: () => [5], vekaletler: [{ id: 91, verenId: 5, vekilId: 7 }] }))), [5], 'vekaleten verilen onay da kişinin sayısına girer');
    assert.deepEqual(kisiler(basamakOnaycilari(2, 'cal', [], duzen({ yetkili: new Set([2, 3, 4]), vekaletler: d.vekaletler }))), [3], 'onay yetkisi olmayan vekil sayılmaz');
  });

  test('madde 4, 43: onay yalnız gördüğü içerik için sayılır; "dustu" satırından öncekiler içerik eski haline dönse de sayılmaz', () => {
    const d = duzen();
    const satirlar = [satir(1, 2), satir(2, 3)];
    assert.equal(onayAkisi(izin(), satirlar, d).sirada, 3);
    for (const ek of [{ baslangic: '2027-01-31' }, { bitis: '2027-02-04' }, { gun: 2 }, { tur: 'Mazeret izni' }, { empId: 'ik1' }]) assert.equal(onayAkisi(izin('cal', ek), satirlar, d).sirada, 1, JSON.stringify(ek));
    assert.equal(onayAkisi(izin('cal', { aciklama: 'not' }), satirlar, d).sirada, 3, 'açıklama düşürmez');
    assert.equal(onayAkisi(izin(), [...satirlar, satir(2, 5, { sonuc: 'dustu' })], d).sirada, 1);
    assert.equal(onayAkisi(izin(), [...satirlar, satir(2, 5, { sonuc: 'dustu' }), satir(1, 2)], d).sirada, 2);
  });

  test('madde 25: sorumlu değişince sıra yenisine geçer, verilmiş onay düşmez', () => {
    const yeni = { ...duzen(), personeller: PERSONEL.map((p) => (p['id'] === 'cal' ? { ...p, yoneticiId: 'vek' } : p)) };
    assert.deepEqual(kisiler(onayAkisi(izin(), [], yeni).onaycilar), [7]);
    assert.equal(onayAkisi(izin(), [satir(1, 2)], yeni).sirada, 2);
  });

  test('madde 45: tek kararla kapanan talepte yarım basamak tamamlanmış görünmez', () => {
    const durumlar = (satirlar: OnaySatiri[], bekliyor: boolean) => basamakDurumlari(onayAkisi(izin(), satirlar, duzen()), bekliyor).map((b) => b.durum);
    assert.deepEqual(durumlar([satir(1, 2)], true), ['onay', 'sirada', 'bekliyor']);
    assert.deepEqual(durumlar([satir(1, 2)], false), ['onay', 'beklemiyor', 'beklemiyor']);
    assert.deepEqual(durumlar([satir(1, 2), satir(2, 3, { sonuc: 'ret' })], false), ['onay', 'ret', 'beklemiyor']);
  });

  test('madde 31: aynı birimden kesişen bekleyen ve onaylı izinler; öteki birim, ret ve dokunmayan tarih sayılmaz', () => {
    const l = (id: string, empId: string, ek: Govde = {}) => izin(empId, { id, ...ek });
    assert.deepEqual(birlikteIzinliler(izin(), [
      izin(), l('a', 'sor', { durum: 'Onaylandı', baslangic: '2027-02-03', bitis: '2027-02-09' }), l('b', 'ik1'), l('c', 'vek'), l('d', 'sor', { durum: 'Reddedildi' }),
      l('e', 'sor', { baslangic: '2027-02-04', bitis: '2027-02-04' }),
    ], PERSONEL), [{ ad: 'sor Deneme', bekliyor: false }, { ad: 'ik1 Deneme', bekliyor: true }]);
  });
});

describe('listenin onaylayanı', () => {
  const onayli = izin('cal', { durum: 'Onaylandı' });
  const uc = [satir(1, 2), satir(2, 3), satir(3, 5)];
  const kim = (l: Govde, s: readonly OnaySatiri[], karar: number | null = 9): number[] => kisiler(izinOnaylayanlari(l, s, karar));
  test('durum sütunuyla çelişmez: bekleyen ve reddedilen izinde basamak onayı olsa da ad yok', () => {
    for (const durum of ['Beklemede', 'Reddedildi']) assert.deepEqual(kim(izin('cal', { durum }), uc), [], durum);
    assert.deepEqual(kim(onayli, uc), [2, 3, 5]);
    assert.deepEqual(kim(izin('cal', { durum: 'İptal' }), uc), [2, 3, 5]);
    assert.deepEqual(kim(izin('cal', { durum: 'İptal' }), uc.slice(0, 1)), [], 'onaylanmadan geri çekilen');
  });
  test('yalnız son düşmeden ve bugünkü içerikten sonraki onaylar; geçilen basamak sayılmaz', () => {
    const dustu = satir(1, 6, { sonuc: 'dustu' });
    assert.deepEqual(kim(onayli, [satir(1, 7), dustu, ...uc]), [2, 3, 5]);
    assert.deepEqual(kim(onayli, [...uc, dustu]), [9], 'düşen onaylar sayılmaz; izin tek kararla kapanmıştır');
    assert.deepEqual(kim(onayli, uc.map((s) => ({ ...s, icerik: izin('cal', { gun: 5 }) }))), [9]);
    assert.deepEqual(kim(onayli, [satir(1, 3, { sonuc: 'gecildi' }), satir(2, 3), satir(3, 5)]), [3, 5]);
  });
  test('basamaksız ya da yarım onaylı izinde karar veren; o da yoksa kimse', () => {
    assert.deepEqual([kim(onayli, []), kim(onayli, uc.slice(0, 1)), kim(onayli, [], null)], [[9], [9], []]);
  });
});
