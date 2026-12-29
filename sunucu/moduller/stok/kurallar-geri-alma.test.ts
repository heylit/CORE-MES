import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  donenKapanisEngeli,
  donenTeslimEngeli,
  duzeltmeEngeli,
  eksiKapanisiCikisNotu,
  eksiKapanisiEngeli,
  eksiKapanisiMi,
  eksiKapanisiNotu,
  farkliKartOnayiGerekir,
  geriAlmaEngeli,
  malKabulSatirTuru,
  sayilmisTeslimEngeli,
  siparisMalzemeEngeli,
  tersYon,
  teslimdenEksilen,
} from './kurallar.ts';

describe('stok kuralları (saf)', () => {

  test('DEP-17/18/19/53 geri alma engelleri ve ters yön', () => {
    const h = { tur: 'cikis', geriAlindi: false, malKabulSatiriMi: false, disCagriMi: false };
    assert.equal(geriAlmaEngeli(h), null);
    assert.match(geriAlmaEngeli({ ...h, tur: 'geri_alma' }) ?? '', /geri alınmaz/);
    assert.match(geriAlmaEngeli({ ...h, geriAlindi: true }) ?? '', /zaten/);
    assert.match(geriAlmaEngeli({ ...h, malKabulSatiriMi: true }) ?? '', /belgeyi düzeltin/);
    assert.match(geriAlmaEngeli({ ...h, disCagriMi: true }) ?? '', /çağrıyla/);
    assert.deepEqual(tersYon(3, null), { kaynak: null, hedef: 3 });
    assert.match(duzeltmeEngeli({ duzeltildi: true }) ?? '', /zaten düzeltildi/);
    assert.equal(duzeltmeEngeli({ duzeltildi: false }), null);
  });
  test('5007: eksi kapanışı işaretinden tanınır; uzun açıklama işareti kesmez, kişinin kendi sözü sayılmaz', () => {
    const uzun = 'ORN açıklama '.repeat(20);
    for (const no of ['TS-2600001', null]) {
      for (const a of [null, 'ORN not', uzun]) {
        for (const n of [eksiKapanisiNotu(no, a), eksiKapanisiCikisNotu(no, a)]) {
          assert.ok(n.length <= 200, String(n.length));
          assert.equal(eksiKapanisiMi(n), true, n);
        }
      }
    }
    assert.match(eksiKapanisiCikisNotu('TS-2600001', 'ORN not'), /^ORN not · Teslim TS-2600001 eksiyi kapattı$/);
    // Bir kez kapanmış çıkışın kalanı yeniden kapanır.
    assert.equal(eksiKapanisiMi(eksiKapanisiCikisNotu('TS-2600002', eksiKapanisiCikisNotu('TS-2600001', uzun))), true);
    for (const n of [null, '', 'eksiyi kapattı', 'sayan kişi eksiyi kapattı', 'Teslim eksiyi kapattı mı bakılacak', 'Ali Teslim TS-1 eksiyi kapattı']) assert.equal(eksiKapanisiMi(n), false, String(n));
  });
  test('5007: teslimden eksilen, yerinde duran ve işin olan parçayı düşer', () => {
    const e = (miktar: bigint, bakiye: bigint, net: bigint | null, oteki = 0n, emirsiz = 0n) => teslimdenEksilen({ miktar, bakiye, net, oteki, emirsiz });
    assert.deepEqual([e(3n, 3n, 3n), e(3n, 5n, 3n), e(3n, 3n, 0n), e(3n, 1n, 3n), e(3n, 3n, -2n), e(3n, 4n, 1n)], [0n, 0n, 3n, 2n, 3n, 2n]);
    assert.deepEqual([e(3n, 3n, null), e(3n, 1n, null), e(3n, 0n, null)], [0n, 2n, 3n], 'işsiz teslimde yalnız duran parçaya bakılır');
    assert.equal(e(3n, 0n, 3n, 3n), 0n, 'öteki işin eksisi duran parçayı gizlemez');
    assert.deepEqual([e(3n, 8n, 1n, 0n, 7n), e(3n, 3n, 1n, 0n, 1n), e(3n, 2n, 1n, 0n, 9n), e(3n, 5n, 3n, 0n, -4n)], [0n, 1n, 1n, 0n], 'işe bağlı olmayan duran parça örter, duranı aşmaz');
  });
  test('5007: ret yazısı işi, operasyonu, sırayı ve yapabileni söyler', () => {
    const yol = { emirNo: 'ORN-1', opNo: 20, dusurulecekOplar: [30, 20], yer: 'akis' as const, kapanisKilitli: false, roller: ['Üretim müdürü'] };
    const yazi = (ek: object, parca = true) => sayilmisTeslimEngeli({ miktar: '3', parca, birim: parca ? null : 'kg', yol: { ...yol, ...ek } });
    assert.equal(yazi({}), 'Bu teslimin 3 parçası ORN-1 OP 20 sayımında. Kayıtlar sayfasında "Düzelt" ile önce OP 30, sonra OP 20 sayımını düşürün (yapabilenler: Üretim müdürü), sonra teslimi geri alın.');
    assert.equal(yazi({ yer: 'terminal', dusurulecekOplar: [20], roller: [] }, false), 'Bu teslimden 3 kg ORN-1 OP 20 sayımında. Önce sayımı düşürün: terminalden ya da Kayıtlar sayfasında "Düzelt" ile, sonra teslimi geri alın.');
    assert.equal(yazi({ yer: 'smartes', dusurulecekOplar: [20] }), "Bu teslimin 3 parçası ORN-1 OP 20 sayımında. Önce OP 20 sayımı SmartES'te düşürülür, sonra teslimi geri alın.");
    assert.match(yazi({ yer: 'gecmis' }), /önce o giriş geri alınır, sonra teslimi geri alın/);
    assert.match(eksiKapanisiEngeli('Teslim TS-1 eksiyi kapattı', yol), /ORN-1 OP 20 sayımı yanlışsa: .*sonra teslimi geri alın\.$/);
    assert.doesNotMatch(eksiKapanisiEngeli('İlerleyen parça eksiyi kapattı', yol), /teslim/i);
    assert.match(eksiKapanisiEngeli(null, null), /Sayım yanlışsa sayımı düzeltin/);
  });
  test('5280: sayıldığı yere dönen parçayı yeriyle söyler; sayım da varsa önce onu düşürtür, kalanı yeni teslime bırakır', () => {
    const iki = [{ yer: 'IST-2', miktar: '2' }, { yer: 'IST-3', miktar: '1' }];
    const yol = { emirNo: 'ORN-1', opNo: 20, dusurulecekOplar: [20], yer: 'akis' as const, kapanisKilitli: false, roller: [] };
    assert.equal(donenTeslimEngeli({ donenler: iki, parca: true, birim: null, kalanVar: true }),
      'Bu teslimin 2 parçası (IST-2), 1 parçası (IST-3) alınmadan sayıldığı için sayıldığı yere döndü. Teslim geri alınmaz; kalanı yeni teslimle gönderin.');
    assert.match(donenTeslimEngeli({ donenler: iki.slice(1), parca: false, birim: 'kg', kalanVar: false }), /^Bu teslimden 1 kg \(IST-3\) .* Geri alınacak bir şey kalmadı\.$/);
    const karisik = sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol, donenler: iki.slice(0, 1) });
    assert.match(karisik, /^Bu teslimin 3 parçası ORN-1 OP 20 sayımında\. .*OP 20 sayımını düşürün/);
    assert.ok(karisik.endsWith('. 2 parçası (IST-2) alınmadan sayıldığı için sayıldığı yere döndü: sayım düşünce kalanı yeni teslimle gönderin.'), karisik);
    assert.equal(sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol, donenler: [] }), sayilmisTeslimEngeli({ miktar: '3', parca: true, birim: null, yol }));
    assert.match(donenKapanisEngeli('TS-1', { donenler: iki.slice(0, 1), parca: true, birim: null }), /^Bu hareketi eksi kapatma yazdı, .*Teslim TS-1: 2 parçası \(IST-2\) .*teslim yanlışsa kalanı yeni teslimle gönderin\.$/);
  });

  test('KD-009 sipariş satırının kartı mal kabul kartından farklıysa engel; kartsız kalem serbest', () => {
    assert.equal(siparisMalzemeEngeli(7, 7), null);
    assert.equal(siparisMalzemeEngeli(7, null), null);
    assert.match(siparisMalzemeEngeli(7, 8) ?? '', /başka bir malzeme kartına ait/);
  });
  test('3712 farklı dönen kart onay ister; bağsız, eşleşen, onaylı ya da düzeltmede önceden kabul edilmiş kart istemez', () => {
    const b = { siparisinParcasi: 7 as number | null, donenKart: 8, onay: false, oncedenKabulEdildi: false };
    assert.equal(farkliKartOnayiGerekir(b), true);
    assert.equal(farkliKartOnayiGerekir({ ...b, siparisinParcasi: null }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, donenKart: 7 }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, onay: true }), false);
    assert.equal(farkliKartOnayiGerekir({ ...b, oncedenKabulEdildi: true }), false);
  });
  test('DEP-58 mal kabul satırı: hizmet siparişinde dönen malzeme fasondur, dönmezse saf hizmettir; karışık girdiler reddedilir', () => {
    const b = { malzemeTuru: 'yarimamul', siparisMalzemeTuru: null as string | null, siparisVar: false, fasonVar: false, konumVar: false, partiVar: false };
    assert.deepEqual(malKabulSatirTuru(b), { tur: 'stok' });
    assert.deepEqual(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'yarimamul' }), { tur: 'stok' });
    assert.deepEqual(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'hizmet', fasonVar: true }), { tur: 'fason' });
    assert.deepEqual(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet' }), { tur: 'hizmet' });
    const alan = (x: ReturnType<typeof malKabulSatirTuru>) => ('hata' in x ? x.alan : null);
    assert.equal(alan(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'hizmet' })), 'fason');
    assert.equal(alan(malKabulSatirTuru({ ...b, fasonVar: true })), 'fason');
    assert.deepEqual(malKabulSatirTuru({ ...b, fasonVar: true, fasonIsiVar: true }), { tur: 'fason' });
    assert.equal(alan(malKabulSatirTuru({ ...b, siparisVar: true, siparisMalzemeTuru: 'yarimamul', fasonVar: true })), 'fason');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet' })), 'siparisSatirId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', fasonVar: true })), 'malzemeId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', konumVar: true })), 'malzemeId');
    assert.equal(alan(malKabulSatirTuru({ ...b, malzemeTuru: 'hizmet', siparisVar: true, siparisMalzemeTuru: 'hizmet', partiVar: true })), 'malzemeId');
  });
});
