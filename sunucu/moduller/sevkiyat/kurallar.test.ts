import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARAC_ONAYLI_AYRILMAZ, aracBeklemesi, depodanGonderilebilir, istenAyirmaIhlali,
  sevkKalanlari, sevkFazlalari, artanFazlalar, fazlaOnayliMi, fazlaSevkIletisi, elleYolIhlali, adetTopla, alimdanKalan, donusKalani, emirsizDonusSec,
  adresAramaMetinleri, firmaNoktaTuru, kabulGeriAlimi, otomatikKonumSec, otomatikNoktaAdi,
  aracIhlalleri, araDonusleriTemizle, bolmeIhlali, durumGecisiIhlali, ileriSonucIhlali, gunTipi, isDuzenlenebilir, isIhlalleri, isIptalIhlali, kalanSevk, onayEngelleri, planDegistirilebilir, yeniIsDurumu,
  planYapisiIhlalleri, rotalariTamamla, saattenDakika, tekRotaIhlalleri, yinelemeButcesi,
  depoGeriAlIhlali, deposuzMu, elleKalemIhlalleri, kapanisSevki, serbestBirakmaIhlali, tasimaIhlali, tetikGeriAlIhlali, tetikIhlali, tumIsAsamasi,
  teslimDepoIhlali, TESLIM_CIKISSIZ, TESLIM_DEPOSUZ, TESLIM_HAZIRSIZ, depoIhlali, KALEM_DEPODA_DEGIL, alimKabulleri, kabulluAsama, kalemsizKabuller,
} from './kurallar.ts';
import type { GonderimKalemi, AlimKalemi, AlimSatiriKalani, AracGirdisi, AsamaGirdisi, DonusKalemi, IsGirdisi } from './kurallar.ts';

const IS: IsGirdisi = {
  tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: 5, agirlikKilogram: 100, paletSayisi: 1, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
};
const alanlar = (g: Partial<IsGirdisi>) => isIhlalleri({ ...IS, ...g }).map((i) => i.alan);

test('gün tipi tarihten çıkar: pazartesi-perşembe, cuma, cumartesi, pazar ayrı profildir', () => {
  assert.equal(gunTipi('2026-10-05'), 'hafta-ici');
  assert.equal(gunTipi('2026-10-08'), 'hafta-ici');
  assert.equal(gunTipi('2026-10-09'), 'cuma');
  assert.equal(gunTipi('2026-10-10'), 'cumartesi');
  assert.equal(gunTipi('2026-10-11'), 'pazar');
});

test('saat SS:DD gün içi dakikaya çevrilir; geçersiz saat null', () => {
  assert.equal(saattenDakika('08:30'), 510);
  assert.equal(saattenDakika('08:30:00'), 510);
  assert.equal(saattenDakika('24:00'), 1440);
  assert.equal(saattenDakika('24:01'), null);
  assert.equal(saattenDakika('8:30'), null);
  assert.equal(saattenDakika(null), null);
});

test('SVK-9: teslimat fabrikadan bırakış noktasına gider: bırakış zorunlu, alış noktası seçilmez', () => {
  assert.deepEqual(alanlar({}), []);
  assert.deepEqual(alanlar({ birakisNoktasiId: null }), ['birakisNoktasiId']);
  assert.deepEqual(alanlar({ alisNoktasiId: 3 }), ['alisNoktasiId']);
});

test('SVK-10: alım alış noktasından fabrikaya gelir: alış zorunlu, bırakış noktası seçilmez', () => {
  assert.deepEqual(alanlar({ tur: 'alim', alisNoktasiId: 3, birakisNoktasiId: null }), []);
  assert.deepEqual(alanlar({ tur: 'alim', alisNoktasiId: null, birakisNoktasiId: null }), ['alisNoktasiId']);
  assert.deepEqual(alanlar({ tur: 'alim', alisNoktasiId: 3, birakisNoktasiId: 4 }), ['birakisNoktasiId']);
});

test('SVK-11: al-bırak iki ayrı nokta arasındadır: ikisi de zorunlu ve farklı', () => {
  assert.deepEqual(alanlar({ tur: 'aktarma', alisNoktasiId: 3, birakisNoktasiId: 4 }), []);
  assert.deepEqual(alanlar({ tur: 'aktarma', alisNoktasiId: 3, birakisNoktasiId: 3 }), ['birakisNoktasiId']);
  assert.deepEqual(alanlar({ tur: 'aktarma', alisNoktasiId: null, birakisNoktasiId: null }), ['alisNoktasiId', 'birakisNoktasiId']);
});

test('SVK-13: yük bilinmeyebilir (boş) ya da sıfır yazılabilir; eksi ve kesirli palet yok', () => {
  assert.deepEqual(alanlar({ agirlikKilogram: 0, paletSayisi: 1 }), []);
  assert.deepEqual(alanlar({ agirlikKilogram: 50, paletSayisi: 0 }), []);
  assert.deepEqual(alanlar({ agirlikKilogram: 0, paletSayisi: 0 }), []);
  assert.deepEqual(alanlar({ agirlikKilogram: null, paletSayisi: null }), []);
  assert.deepEqual(alanlar({ agirlikKilogram: -1 }), ['agirlikKilogram']);
  assert.deepEqual(alanlar({ paletSayisi: 1.5 }), ['agirlikKilogram']);
});

test('zaman aralığı iki ucuyla girilir, başı sonundan öncedir; teslimatta alış, alımda bırakış aralığı yoktur', () => {
  assert.deepEqual(alanlar({ birakisEnErken: '09:00', birakisEnGec: '12:00' }), []);
  assert.deepEqual(alanlar({ birakisEnErken: '09:00', birakisEnGec: null }), ['birakisEnErken']);
  assert.deepEqual(alanlar({ birakisEnErken: '12:00', birakisEnGec: '09:00' }), ['birakisEnErken']);
  assert.deepEqual(alanlar({ birakisEnErken: '12:00', birakisEnGec: '12:00' }), ['birakisEnErken']);
  assert.deepEqual(alanlar({ alisEnErken: '09:00', alisEnGec: '10:00' }), ['alisEnErken']);
  assert.deepEqual(alanlar({ tur: 'alim', alisNoktasiId: 3, birakisNoktasiId: null, birakisEnErken: '09:00', birakisEnGec: '10:00' }), ['birakisEnErken']);
});

test('SVK-15: işin durak süresi boş (noktanınki) ya da 0-240 dakika tam sayı', () => {
  assert.deepEqual(alanlar({ durakSuresiDakika: null }), []);
  assert.deepEqual(alanlar({ durakSuresiDakika: 0 }), []);
  assert.deepEqual(alanlar({ durakSuresiDakika: 240 }), []);
  assert.deepEqual(alanlar({ durakSuresiDakika: 241 }), ['durakSuresiDakika']);
  assert.deepEqual(alanlar({ durakSuresiDakika: 2.5 }), ['durakSuresiDakika']);
});

test('SVK-5: araç: kapasite sıfırdan büyük, müsaitlik bitişi başlangıçtan sonra, maliyet eksi değil', () => {
  const A: AracGirdisi = { kapasiteKilogram: 1500, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: 330, gunlukMaliyet: null };
  const a = (g: Partial<AracGirdisi>) => aracIhlalleri({ ...A, ...g }).map((i) => i.alan);
  assert.deepEqual(a({}), []);
  assert.deepEqual(a({ kapasiteKilogram: 0 }), ['kapasiteKilogram']);
  assert.deepEqual(a({ kapasitePalet: -1 }), ['kapasitePalet']);
  assert.deepEqual(a({ musaitBaslangic: '18:00', musaitBitis: '08:00' }), ['musaitBitis']);
  assert.deepEqual(a({ musaitBaslangic: '8:00' }), ['musaitBaslangic']);
  assert.deepEqual(a({ kilometreMaliyeti: -1 }), ['kilometreMaliyeti']);
  assert.deepEqual(a({ gunlukMaliyet: 0 }), []);
});

const ISLER = [{ id: 1, tur: 'teslimat' as const }, { id: 2, tur: 'alim' as const }, { id: 3, tur: 'aktarma' as const }];

test('elle plan: işin her ucu en çok bir kez, uç türe uygun, iş bu güne ve araç aktif olmalı', () => {
  const ihlal = (r: Parameters<typeof planYapisiIhlalleri>[0]) => planYapisiIhlalleri(r, ISLER, [10, 11]).length;
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [{ isId: 1, alis: false }, { araDonus: true }, { isId: 2, alis: true }, { isId: 3, alis: true }, { isId: 3, alis: false }] }]), 0);
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [{ isId: 1, alis: true }] }]), 1, 'teslimatın alış ucu yok');
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [{ isId: 2, alis: false }] }]), 1, 'alımın bırakış ucu yok');
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [{ isId: 1, alis: false }] }, { aracId: 11, kilitli: false, ogeler: [{ isId: 1, alis: false }] }]), 1, 'aynı uç iki araçta');
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [{ isId: 9, alis: false }] }]), 1, 'başka güne ait iş');
  assert.equal(ihlal([{ aracId: 12, kilitli: false, ogeler: [] }]), 1, 'pasif araç');
  assert.equal(ihlal([{ aracId: 10, kilitli: false, ogeler: [] }, { aracId: 10, kilitli: true, ogeler: [] }]), 1, 'araç iki kez');
});

test('SVK-22: al-bırak işinin tek ucu verilirse rota tamamlanır: alış önce, bırakış sonra, aynı araçta', () => {
  const [r] = rotalariTamamla([{ aracId: 10, kilitli: false, ogeler: [{ isId: 1, alis: false }, { isId: 3, alis: false }] }], ISLER);
  assert.deepEqual(r!.ogeler, [{ isId: 1, alis: false }, { isId: 3, alis: true }, { isId: 3, alis: false }]);
  const iki = rotalariTamamla([
    { aracId: 10, kilitli: false, ogeler: [{ isId: 3, alis: true }] },
    { aracId: 11, kilitli: false, ogeler: [{ isId: 3, alis: false }, { isId: 1, alis: false }] },
  ], ISLER);
  assert.deepEqual(iki.map((x) => x.ogeler), [[{ isId: 3, alis: true }, { isId: 3, alis: false }], [{ isId: 1, alis: false }]]);
});

test('baştaki, sondaki ve art arda ara dönüş temizlenir', () => {
  const A = { araDonus: true as const }, X = { isId: 1, alis: false }, Y = { isId: 2, alis: true };
  assert.deepEqual(araDonusleriTemizle([A, X, A, A, Y, A]), [X, A, Y]);
  assert.deepEqual(araDonusleriTemizle([A, A]), []);
});

test('onaylı plan ve onaylı plandaki iş değiştirilemez', () => {
  assert.equal(planDegistirilebilir(null), true);
  assert.equal(planDegistirilebilir('2026-10-06T09:00:00+03:00'), false);
});

test('onay: fabrika, yol ağı ve en az bir rota gerekir; kural ihlali olan rota ve noktası pasif iş onayı engeller', () => {
  assert.deepEqual(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: true }], true, true), []);
  assert.equal(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: false }], true, true).length, 1);
  assert.equal(onayEngelleri([], true, true).length, 1);
  assert.equal(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: true }], false, false).length, 2);
  assert.equal(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: true }], true, true, 1).length, 1, 'noktası pasif iş');
  assert.deepEqual(onayEngelleri([], false, true, 0, true), ['Harita paketi yüklü değil; varış saatleri hesaplanamıyor, plan onaylanamaz.'], 'haritasız, araçta iş var');
  assert.equal(onayEngelleri([], false, true, 0, false).length, 2, 'haritasız, araçta iş yok');
});

test('tek rota: 1-9 durak; al-bırak çiftinde bir alış ve bir bırakış', () => {
  const d = (noktaId: number, rol: 'al' | 'birak' | null = null, cift: number | null = null) => ({ noktaId, durakSuresiDakika: null, rol, cift });
  assert.equal(tekRotaIhlalleri([d(1)]).length, 0);
  assert.equal(tekRotaIhlalleri([]).length, 1);
  assert.equal(tekRotaIhlalleri(Array.from({ length: 10 }, (_, i) => d(i + 1))).length, 1);
  assert.equal(tekRotaIhlalleri([d(1, 'al', 1), d(2, 'birak', 1)]).length, 0);
  assert.equal(tekRotaIhlalleri([d(1, 'al', 1)]).length, 1);
  assert.equal(tekRotaIhlalleri([d(1, 'al', 1), d(2, 'al', 1), d(3, 'birak', 1)]).length, 1);
  assert.equal(tekRotaIhlalleri([d(1, 'al', null)]).length, 1);
});

test('çözücü yineleme bütçesi iş sayısıyla artar, 4000 ile sınırlıdır', () => {
  assert.equal(yinelemeButcesi(0), 1500);
  assert.equal(yinelemeButcesi(10), 3000);
  assert.equal(yinelemeButcesi(100), 4000);
});

test('iş durumu: yoldaki iş tamamlanır ya da yapılamayıp havuza döner; havuzdaki elle kapanır; tamamlanan yeniden açılır', () => {
  assert.equal(durumGecisiIhlali('yolda', 'tamamlandi', null), null);
  assert.equal(durumGecisiIhlali('havuzda', 'tamamlandi', null), null, 'elle kapatma');
  assert.match(durumGecisiIhlali('planlandi', 'tamamlandi', null)!, /taslak plandadır/);
  assert.match(durumGecisiIhlali('tamamlandi', 'tamamlandi', null)!, /zaten/);
  assert.equal(durumGecisiIhlali('yolda', 'yapilamadi', null), null);
  assert.match(durumGecisiIhlali('havuzda', 'yapilamadi', null)!, /yoldaki/);
  assert.equal(durumGecisiIhlali('tamamlandi', 'havuzda', null), null);
  assert.match(durumGecisiIhlali('yolda', 'havuzda', null)!, /tamamlanmış/);
  assert.equal(yeniIsDurumu('yapilamadi'), 'havuzda');
  assert.equal(yeniIsDurumu('tamamlandi'), 'tamamlandi');
});

test('sonucu geri al: yalnız sonuç varken ve iş başka plana girmemişken', () => {
  assert.equal(durumGecisiIhlali('havuzda', 'yolda', 'yapilamadi'), null);
  assert.equal(durumGecisiIhlali('tamamlandi', 'yolda', 'tamamlandi'), null);
  assert.match(durumGecisiIhlali('planlandi', 'yolda', 'yapilamadi')!, /başka bir plana/);
  assert.match(durumGecisiIhlali('yolda', 'yolda', null)!, /Geri alınacak/);
});

test('yoldaki ve tamamlanmış iş düzenlenemez', () => {
  assert.equal(isDuzenlenebilir('havuzda'), true);
  assert.equal(isDuzenlenebilir('planlandi'), true);
  assert.equal(isDuzenlenebilir('yolda'), false);
  assert.equal(isDuzenlenebilir('tamamlandi'), false);
});

test('ileri tarihli onaylı planda teslim ve yapılamadı sonucu girilmez; geri alma ve yeniden açma etkilenmez', () => {
  assert.ok(ileriSonucIhlali('tamamlandi', true));
  assert.ok(ileriSonucIhlali('yapilamadi', true));
  assert.equal(ileriSonucIhlali('tamamlandi', false), null);
  assert.equal(ileriSonucIhlali('yolda', true), null);
  assert.equal(ileriSonucIhlali('havuzda', true), null);
});

test('4720: iş, ürünü ya da satış kalemi depodan çıktıysa ya da faturalıysa iptal edilmez; çıkmış fason ve elle kalem iptali engellemez', () => {
  const cikmis = '2026-12-22T08:00:00.000Z';
  for (const kaynak of ['urun', 'siparis']) {
    assert.match(isIptalIhlali([{ kaynak, depoZamani: cikmis }], [])!, /önce depoda geri alın/);
    assert.equal(isIptalIhlali([{ kaynak, depoZamani: null }], []), null);
  }
  for (const kaynak of ['fason', 'fason-donus', 'elle', 'alim']) assert.equal(isIptalIhlali([{ kaynak, depoZamani: cikmis }], []), null);
  assert.match(isIptalIhlali([{ kaynak: 'fason', depoZamani: cikmis }], ['ORN-1'])!, /faturalandı \(ORN-1\)/);
});

test('4726: biten emrin sağlamından çıkmış ve bekleyen kalemler düşülür; kalan yoksa null, adedi bilinmeyen kalem düşülmez', () => {
  assert.equal(kalanSevk('4', []), '4.0000');
  assert.equal(kalanSevk('4', [{ adet: '2.0000' }, { adet: null }]), '2.0000');
  assert.equal(kalanSevk('4', [{ adet: '1.5' }, { adet: '0.2501' }]), '2.2499', 'kesirli adet yuvarlanmaz');
  assert.equal(kalanSevk('4', [{ adet: '2' }, { adet: '2.0000' }]), null);
  assert.equal(kalanSevk('4', [{ adet: '5' }]), null, 'fazla çıkışta eksi kalem açılmaz');
});

test('261 a: kısmi sevk yalnız adedi bilinen ürün kaydında, parça ve kalan sıfırdan büyükken yapılır', () => {
  const urun = { kaynak: 'urun', adet: '5.0000' };
  assert.equal(bolmeIhlali(urun, '2'), null);
  assert.equal(bolmeIhlali(urun, '4.9999'), null);
  assert.equal(bolmeIhlali(urun, '0.00010'), null, 'sondaki sıfır basamak sayılmaz');
  assert.match(bolmeIhlali(urun, '5')!, /az olmalı/);
  assert.match(bolmeIhlali(urun, '6')!, /az olmalı/);
  assert.match(bolmeIhlali(urun, '0')!, /sıfırdan büyük/);
  assert.match(bolmeIhlali(urun, '-1')!, /pozitif/);
  assert.match(bolmeIhlali(urun, '1.23456')!, /ondalık/);
  assert.match(bolmeIhlali({ kaynak: 'urun', adet: null }, '1')!, /bilinmeyen/);
  assert.match(bolmeIhlali({ kaynak: 'fason', adet: '5' }, '1')!, /Yalnız ürün/);
  // 4935: sipariş kaydının iki parçası da depodan çıkabilir olmalı.
  const sip = { kaynak: 'siparis', adet: '10.0000' };
  assert.equal(bolmeIhlali(sip, '4', 'Adet'), null);
  assert.match(bolmeIhlali(sip, '2.5', 'adet')!, /tam sayı/);
  assert.match(bolmeIhlali(sip, '2.5')!, /tam sayı/, 'birimi bilinmeyen kart adet sayılır');
  assert.equal(bolmeIhlali(sip, '2.125', 'kg'), null);
  assert.match(bolmeIhlali(sip, '0.0005', 'kg')!, /üç ondalık/);
  assert.match(bolmeIhlali({ ...sip, adet: '10.0005' }, '4', 'kg')!, /üç ondalık/, 'kalan parça da çıkabilmeli');
});

const ASAMA: AsamaGirdisi = { hazir: true, serbest: false, erken: false, tasima: null, depoTamam: false, is: null };
const asama = (g: Partial<AsamaGirdisi>) => tumIsAsamasi({ ...ASAMA, ...g });

test('tüm işler aşaması: bırakılmamış kalem hazırlığıyla, bırakılan sevkiyat işiyle, depo yapınca tamamlandı', () => {
  assert.equal(asama({}), 'hazir');
  assert.equal(asama({ hazir: false }), 'hazir-degil');
  assert.equal(asama({ hazir: false, serbest: true, tasima: 'biz' }), 'bekliyor');
  assert.equal(asama({ hazir: false, serbest: true, erken: true, tasima: 'biz' }), 'havuzda');
  assert.equal(asama({ serbest: true, tasima: 'biz' }), 'havuzda');
  assert.equal(asama({ serbest: true, tasima: 'biz', is: { durum: 'planlandi', tetiklendi: false } }), 'planlandi');
  assert.equal(asama({ serbest: true, tasima: 'biz', is: { durum: 'yolda', tetiklendi: true } }), 'depoda');
  // Firma taşımasında iş yoktur; bırakma tetik sayılır.
  assert.equal(asama({ serbest: true, tasima: 'firma' }), 'depoda');
  assert.equal(asama({ hazir: false, serbest: true, tasima: 'firma' }), 'bekliyor');
  assert.equal(asama({ serbest: true, tasima: 'biz', depoTamam: true, is: { durum: 'yolda', tetiklendi: true } }), 'tamamlandi');
});

test('4767: kalemi seçilmeden kabul edilen dönüş kalemlere eskiden yeniye yazılmış sayılır; gönderilmemiş gidişin dönüşü ve kalemsiz eski kabul sayılmaz', () => {
  const d = (id: number, adet: string | null, kabulAdet: string | null = null, kapali = false, isEmriId = 77): DonusKalemi => ({ id, isEmriId, adet, kabulAdet, kapali, gidisBekliyor: false });
  const cikmamis = (k: DonusKalemi): DonusKalemi => ({ ...k, gidisBekliyor: true });
  const sayilan = (l: DonusKalemi[], fasonda: number, donen: number) => [...kalemsizKabuller(l, new Map([[77, { fasonda, donen }]]))].map(([id, k]) => [id, k.kabulAdet, k.tamam]);
  // 5 + 5 gitti; sıra kalemin numarasıdır, listedeki yeri değil.
  const iki = [d(2, '5.0000'), d(1, '5.0000')];
  assert.deepEqual([[10, 0], [5, 5], [3, 7], [0, 10]].map(([f, n]) => sayilan(iki, f!, n!)),
    [[], [[1, '5', true]], [[1, '5', true], [2, '2', false]], [[1, '5', true], [2, '5', true]]]);
  assert.deepEqual(sayilan([d(1, '5', '3')], 2, 3), [], 'kalemden kabul edilen iki kez düşülmez');
  assert.deepEqual(sayilan([d(1, '5'), d(2, '5', '1')], 20, 1), [], 'firmada bekleyenden fazlası varken kalem aynen kalır');
  assert.deepEqual(sayilan([d(1, '5', '3')], 0, 5), [[1, '5', true]], 'kalan kısmı siparişten gelince kalem tamamdır');
  assert.deepEqual(sayilan([d(1, '5', '5', true), d(2, '5')], 0, 5), [], 'kapanmış kalemin kabulü, gidişi henüz çıkmamış yeni kaleme sayılmaz');
  assert.deepEqual(sayilan([d(1, '5', null, true), d(2, '5')], 0, 5), [], 'adedi yazılmadan kapanmış kalem bütün adediyle sayılır');
  assert.deepEqual(sayilan(iki, 0, 5), [[1, '5', true]], 'ikinci gidiş daha gönderilmedi: dönüşü beklenir');
  assert.deepEqual(sayilan([d(2, '5')], 5, 5), [], 'kalem açılmadan dönen adet sonra açılan kalemi kapatmaz');
  assert.deepEqual(sayilan([cikmamis(d(1, '5'))], 0, 5), [], 'kalemsiz gidip dönen adet, gidişi depodan çıkmamış kalemi kapatmaz');
  assert.deepEqual(sayilan([cikmamis(d(1, '5')), d(2, '5')], 0, 5), [[2, '5', true]], 'eski kalemin gidişi çıkmadıysa dönen adet gidip dönen kalemindir');
  assert.deepEqual(sayilan([d(1, null), d(2, '5', null, false, 78)], 0, 5), [], 'adedi ya da işi bilinmeyen kalem olduğu gibi kalır');
});

test('4769: alım kalemi kendi sipariş satırının, satırsızsa talebin o firmadaki malzeme satırlarının teslimiyle dolar', () => {
  const k = (x: Partial<AlimKalemi> = {}): AlimKalemi => ({ id: 1, talepId: 'T', firmaId: 7, siparisSatiriId: null, adet: null, kabulAdet: null, ...x });
  const s = (id: number, kalan: string, x: Partial<AlimSatiriKalani> = {}): AlimSatiriKalani => ({ id, talepId: 'T', firmaId: 7, fason: false, kalan, ...x });
  const son = (kalem: AlimKalemi, ...satirlar: AlimSatiriKalani[]) => alimKabulleri([kalem], satirlar).get(1);
  const tamam = { kabulAdet: null, tamam: true };
  assert.deepEqual(son(k(), s(10, '0'), s(11, '0.0000')), tamam);
  assert.equal(son(k(), s(10, '0'), s(11, '0.5')), undefined, 'bir satır eksikse beklenir');
  assert.deepEqual(son(k(), s(10, '0'), s(11, '3', { fason: true }), s(12, '3', { firmaId: 8 }), s(13, '3', { talepId: 'U' })), tamam, 'fason satırı, öbür firma ve öbür talep sayılmaz');
  assert.equal(son(k()), undefined, 'satırı okunamayan kalem bekler');
  assert.equal(son(k(), s(11, '0', { fason: true })), undefined, 'yalnız fason satırı malzeme alımını kapatmaz');
  const satirli = (kabulAdet: string | null = null) => k({ siparisSatiriId: 10, adet: '5.0000', kabulAdet });
  assert.equal(son(satirli(), s(10, '5')), undefined);
  assert.deepEqual(son(satirli(), s(10, '2.75'), s(11, '0')), { kabulAdet: '2.25', tamam: false });
  assert.deepEqual(son(satirli('2.0000'), s(10, '0'), s(11, '9')), { kabulAdet: '5', tamam: true }, 'başka satırın kalanı satırlı kalemi bekletmez');
  assert.equal(son(satirli('2.0000'), s(10, '3')), undefined, 'kalemden kabul edilen iki kez sayılmaz');
  assert.equal(son(satirli(), s(10, '8')), undefined, 'sipariş artırılınca kabul eksiye düşmez');
});

test('4767: kabul edilmiş dönüş tamamlanır; aracı yola çıkmamış iş planda kalır', () => {
  assert.equal(kabulluAsama('havuzda', false, true), 'tamamlandi');
  assert.equal(kabulluAsama('depoda', true, true), 'tamamlandi');
  assert.equal(kabulluAsama('planlandi', true, true), 'planlandi');
  assert.equal(kabulluAsama('depoda', false, false), 'depoda', 'kısmi kabulde kalan beklenir');
});

test('serbest bırakma: sahibin işlemi ya da sevkiyat.is-yaz; erken çıkış yalnız sevkiyat.onayla ile', () => {
  const yetki = (...islemler: string[]) => (i: string) => islemler.includes(i);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir' }, null, yetki('uretim-emirleri.duzenle')), null);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'alim', asama: 'hazir' }, null, yetki('sevkiyat.is-yaz')), null);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'alim', asama: 'hazir' }, null, yetki('uretim-emirleri.duzenle'))?.tur, 'yetki');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'fason', asama: 'hazir' }, null, yetki('uretim-emirleri.fason')), null);
  // 3361: hazır olmayan gerekçesiz bırakılmaz; erken çıkış yetkisi olsa da gerekçe ister.
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir-degil' }, null, yetki('sevkiyat.is-yaz'))?.tur, 'durum');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'fason', asama: 'hazir-degil' }, null, yetki('uretim-emirleri.fason', 'sevkiyat.onayla'))?.tur, 'durum');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir-degil' }, 'Müşteri hattı duruyor', yetki('sevkiyat.is-yaz'))?.tur, 'yetki');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir-degil' }, 'Müşteri hattı duruyor', yetki('sevkiyat.is-yaz', 'sevkiyat.onayla')), null);
  // Bekleyen kalem sonradan erkene çevrilir; başka aşamada ikinci bırakma yoktur.
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'bekliyor' }, 'Müşteri hattı duruyor', yetki('sevkiyat.is-yaz', 'sevkiyat.onayla')), null);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'bekliyor' }, null, yetki('sevkiyat.is-yaz'))?.tur, 'durum');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'havuzda' }, null, yetki('sevkiyat.is-yaz'))?.tur, 'durum');
  // Hazır kaleme gerekçe toplu seçimde gelebilir; yok sayılır.
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir' }, 'Toplu seçim gerekçesi', yetki('sevkiyat.is-yaz')), null);
  // 4655 dar yol: depo (stok.transfer) yalnız emre bağlı ürün ve fason gidişini, yalnız hazırsa bırakır; erken çıkış yine sevkiyat.onayla.
  const depo = yetki('stok.transfer');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir' }, null, depo), null);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'fason', asama: 'hazir' }, null, depo), null);
  for (const kaynak of ['siparis', 'alim', 'elle', 'fason-donus'] as const) assert.equal(serbestBirakmaIhlali({ kaynak, asama: 'hazir' }, null, depo)?.tur, 'yetki', kaynak);
  assert.equal(serbestBirakmaIhlali({ kaynak: 'urun', asama: 'hazir-degil' }, 'Müşteri hattı duruyor', depo)?.tur, 'yetki');
  assert.equal(serbestBirakmaIhlali({ kaynak: 'fason', asama: 'hazir-degil' }, null, depo)?.tur, 'durum');
});

test('tetik: kalemler çıkabilir olmalı, dönüş gidiş çıkmadan alınmaz; depo yaptıktan sonra geri alınmaz', () => {
  const is = { durum: 'yolda' as const, tetiklendi: false };
  const k = { hazir: true, erken: false, gidisCikti: null };
  assert.equal(tetikIhlali(is, [k]), null);
  assert.match(tetikIhlali({ ...is, tetiklendi: true }, [k]) ?? '', /zaten/);
  assert.match(tetikIhlali({ ...is, durum: 'tamamlandi' }, [k]) ?? '', /Tamamlanmış/);
  assert.match(tetikIhlali(is, []) ?? '', /kalem yok/);
  assert.match(tetikIhlali(is, [{ ...k, hazir: false }]) ?? '', /hazır olmayan/);
  assert.equal(tetikIhlali(is, [{ ...k, hazir: false, erken: true }]), null);
  assert.match(tetikIhlali(is, [{ ...k, gidisCikti: false }]) ?? '', /Gidiş henüz/);
  assert.equal(tetikIhlali({ ...is, durum: 'havuzda' }, [{ ...k, gidisCikti: true }]), null);
  assert.equal(tetikGeriAlIhlali({ tetiklendi: true }, false), null);
  assert.match(tetikGeriAlIhlali({ tetiklendi: false }, false) ?? '', /tetiklenmemiş/);
  assert.match(tetikGeriAlIhlali({ tetiklendi: true }, true) ?? '', /geri alınmaz/);
});

test('taşıma bırakıldıktan sonra tetiğe kadar değişir; elle işte iade dönüşsüzdür', () => {
  assert.equal(tasimaIhlali({ asama: 'havuzda', tasima: 'biz', depoBasladi: false }, 'firma'), null);
  assert.equal(tasimaIhlali({ asama: 'bekliyor', tasima: 'firma', depoBasladi: false }, 'biz'), null);
  assert.equal(tasimaIhlali({ asama: 'depoda', tasima: 'biz', depoBasladi: false }, 'biz'), null);
  assert.match(tasimaIhlali({ asama: 'depoda', tasima: 'biz', depoBasladi: false }, 'firma') ?? '', /tetiği geri/);
  assert.match(tasimaIhlali({ asama: 'tamamlandi', tasima: 'biz', depoBasladi: false }, 'firma') ?? '', /değişmez/);
  assert.match(tasimaIhlali({ asama: 'hazir', tasima: null, depoBasladi: false }, 'firma') ?? '', /serbest bırakılırken/);
  assert.equal(tasimaIhlali({ asama: 'depoda', tasima: 'firma', depoBasladi: false }, 'biz'), null, 'firma kalemi depo başlamadan sevkiyata döner');
  assert.match(tasimaIhlali({ asama: 'depoda', tasima: 'firma', depoBasladi: true }, 'biz') ?? '', /değişmez/, 'kısmi kabulden sonra değişmez');
  const g = { tur: 'tamir' as const, yon: 'gidis' as const, istenenTarih: '2026-10-28', donusTarihi: '2026-11-04', firmaId: 1, yerMetni: null, tasima: 'biz' as const };
  assert.deepEqual(elleKalemIhlalleri(g), []);
  assert.deepEqual(elleKalemIhlalleri({ ...g, donusTarihi: null }), []);
  assert.deepEqual(elleKalemIhlalleri({ ...g, tur: 'iade' }).map((i) => i.alan), ['donusTarihi']);
  assert.deepEqual(elleKalemIhlalleri({ ...g, yon: 'gelis' }).map((i) => i.alan), ['donusTarihi']);
  assert.deepEqual(elleKalemIhlalleri({ ...g, donusTarihi: '2026-10-27' }).map((i) => i.alan), ['donusTarihi']);
});

test('K14: yeni işin yeri ya firma ya adrestir; malzeme gelir, araç gider, evrak iki yönlüdür; üçü de dönüşsüz ve bizim araçladır', () => {
  const g = { tur: 'evrak' as const, yon: 'gidis' as const, istenenTarih: '2026-10-28', donusTarihi: null, firmaId: null, yerMetni: 'ORN Cadde 1', tasima: 'biz' as const };
  const alan = (x: Partial<Parameters<typeof elleKalemIhlalleri>[0]>) => elleKalemIhlalleri({ ...g, ...x }).map((i) => i.alan);
  assert.deepEqual([alan({}), alan({ yon: 'gelis' }), alan({ firmaId: 1, yerMetni: null })], [[], [], []]);
  assert.deepEqual([alan({ yerMetni: null }), alan({ firmaId: 1 })], [['firmaId'], ['yerMetni']], 'ikisi de boş, ikisi de dolu');
  assert.deepEqual([alan({ tur: 'malzeme' }), alan({ tur: 'malzeme', yon: 'gelis' })], [['yon'], []]);
  assert.deepEqual([alan({ tur: 'arac' }), alan({ tur: 'arac', yon: 'gelis' })], [[], ['yon']]);
  for (const x of [{ tur: 'malzeme', yon: 'gelis' }, { tur: 'evrak' }, { tur: 'arac' }] as const) {
    assert.deepEqual([alan({ ...x, tasima: 'firma' }), alan({ ...x, donusTarihi: '2026-11-04' })], [['tasima'], ['donusTarihi']], x.tur);
  }
  assert.deepEqual([alan({ tur: 'numune', tasima: 'firma' }), alan({ tur: 'numune', donusTarihi: '2026-11-04' })], [[], []], 'eski türler aynı kalır');
});

test('K16: depo hareketi olmayan işe tetik ve firma taşıması yoktur', () => {
  assert.deepEqual((['numune', 'tamir', 'kalibrasyon', 'iade', 'diger', 'fason', null, 'malzeme', 'evrak', 'arac'] as const).map((elleTuru) => deposuzMu({ elleTuru })),
    [false, false, false, false, false, false, false, true, true, true]);
  assert.match(tetikIhlali({ durum: 'yolda', tetiklendi: false }, [{ hazir: true, erken: false, gidisCikti: null, deposuz: true }]) ?? '', /depo hareketi yok/);
  assert.match(tasimaIhlali({ asama: 'havuzda', tasima: 'biz', depoBasladi: false, deposuz: true }, 'firma') ?? '', /bizim araçla/);
});

test('depo çıkışı yalnız gidişte ve dönüşü kabul edilmeden geri alınır', () => {
  assert.equal(depoGeriAlIhlali({ yon: 'gidis', depoTamam: true }, false), null);
  assert.match(depoGeriAlIhlali({ yon: 'gelis', depoTamam: true }, false) ?? '', /mal kabul/);
  assert.match(depoGeriAlIhlali({ yon: 'gidis', depoTamam: false }, false) ?? '', /yapılmamış/);
  assert.match(depoGeriAlIhlali({ yon: 'gidis', depoTamam: true }, true) ?? '', /Dönüşü kabul/);
});

test('1075 a: kapanış sevki emir adedi ile sağlamın küçüğü kadar çıkışta tamam; fazla sağlam stokta; sağlamsızda gerekmez', () => {
  assert.deepEqual(kapanisSevki({ adet: 10, saglamAdet: 9, cikan: '9.0000' }), { durum: 'tamam', ayrinti: '9 / 9 depodan çıktı' });
  assert.deepEqual(kapanisSevki({ adet: 10, saglamAdet: 12, cikan: '10' }), { durum: 'tamam', ayrinti: '10 / 10 depodan çıktı' }, 'fazla sağlam stokta kalır');
  assert.deepEqual(kapanisSevki({ adet: 10, saglamAdet: 10, cikan: '9.5' }), { durum: 'eksik', ayrinti: '9,5 / 10 depodan çıktı' });
  assert.deepEqual(kapanisSevki({ adet: 10, saglamAdet: 10, cikan: '0' }), { durum: 'eksik', ayrinti: '0 / 10 depodan çıktı' });
  assert.deepEqual(kapanisSevki({ adet: 10, saglamAdet: 0, cikan: '0' }), { durum: 'gerekmez', ayrinti: 'Sağlam parça yok' });
});

test('B-4 kabulGeriAlimi (1405 a): geri alınan adet düşer; sıfırsa adet boş, kalem kapanmıyorsa açılır', () => {
  assert.deepEqual(kabulGeriAlimi('5', '5.0000', '3'), { kabulAdet: '2', acik: true });
  assert.deepEqual(kabulGeriAlimi('5', '5.0000', '5'), { kabulAdet: null, acik: true });
  assert.deepEqual(kabulGeriAlimi('5', '7.0000', '2'), { kabulAdet: '5', acik: false }, 'fazla kabulün bir kısmı geri alınırsa kalem kapalı kalır');
  assert.deepEqual(kabulGeriAlimi(null, '4.0000', '1.5'), { kabulAdet: '2.5', acik: true }, '4769: adedi bilinmeyen kalemin düzeltilen kısmı yeniden beklenir');
  assert.deepEqual(kabulGeriAlimi('5', '2.0000', '3'), { kabulAdet: null, acik: true }, 'kaydı aşan geri alma sıfırda durur');
});

test('2133: firma noktasının türü, kendiliğinden konum seçimi ve adres arama metinleri', () => {
  assert.equal(firmaNoktaTuru({ tur: 'musteri', fason: false }), 'musteri');
  assert.equal(firmaNoktaTuru({ tur: 'ikisi', fason: false }), 'musteri');
  assert.equal(firmaNoktaTuru({ tur: 'tedarikci', fason: false }), 'tedarikci');
  assert.equal(firmaNoktaTuru({ tur: 'tedarikci', fason: true }), 'fason');
  const k = (adresId: number | null, tur: string) => ({ adresId, tur, enlem: 1, boylam: 1, adres: null });
  assert.equal(otomatikKonumSec([k(3, 'fatura'), k(2, 'teslim'), k(null, 'merkez')])?.adresId, null);
  assert.equal(otomatikKonumSec([k(3, 'fatura'), k(4, 'sube'), k(2, 'teslim')])?.adresId, 2);
  assert.equal(otomatikKonumSec([k(3, 'fatura'), k(2, 'teslim')], 2)?.adresId, 3);
  assert.equal(otomatikKonumSec([k(3, 'fatura')], 3), null);
  assert.equal(otomatikNoktaAdi({ id: 7, ad: ' Alfa ', kod: null }, false), 'Alfa');
  assert.equal(otomatikNoktaAdi({ id: 7, ad: 'Alfa', kod: 'A-1' }, true), 'Alfa (A-1)');
  assert.equal(otomatikNoktaAdi({ id: 7, ad: 'Alfa', kod: ' ' }, true), 'Alfa (#7)');
  assert.deepEqual(adresAramaMetinleri('Örnek Mah. Cumhuriyet Bulvarı No: 5 Kat 2', 'Deneme İlçe', 'Deneme İl'),
    ['ornek cumhuriyet deneme ilce', 'ornek deneme ilce', 'ornek cumhuriyet', 'ornek', 'cumhuriyet', 'deneme ilce']);
  assert.deepEqual(adresAramaMetinleri('1234. Cadde No: 5', null, null), ['1234 cadde', '1234', 'cadde']);
  assert.deepEqual(adresAramaMetinleri(null, null, 'Ornek'), ['ornek']);
  assert.deepEqual(adresAramaMetinleri(null, null, null), []);
});

test('3925: tetiklenmiş işte teslim gidişin depo çıkışından sonra; tetiksiz eski yolda yalnız hazır olmayan kalem engeller; geliş ve diğer durumlar bakılmaz', () => {
  const gidis = (depoYapildi: boolean, hazir = true, stogaYazmaz = false) => ({ yon: 'gidis' as const, depoYapildi, hazir, stogaYazmaz });
  assert.equal(teslimDepoIhlali('tamamlandi', true, [gidis(false)]), TESLIM_CIKISSIZ);
  assert.equal(teslimDepoIhlali('tamamlandi', true, [gidis(true)]), null);
  assert.equal(teslimDepoIhlali('tamamlandi', true, [{ yon: 'gelis', depoYapildi: false, hazir: true, stogaYazmaz: false }]), null, 'geliş kabulü dönüşte');
  assert.equal(teslimDepoIhlali('tamamlandi', false, [gidis(false, true, true)]), TESLIM_DEPOSUZ, 'Test hat 3: teslimin stoğa yazmadığı gidiş (bırakılan ürün, hareketsiz fason) depodan geçer');
  assert.equal(teslimDepoIhlali('tamamlandi', false, [gidis(true, true, true)]), null, 'depodan geçmişse teslim yazılır');
  assert.equal(teslimDepoIhlali('tamamlandi', false, [gidis(false)]), null, 'eski yolda teslim kalemi bitirir');
  assert.equal(teslimDepoIhlali('tamamlandi', false, [gidis(false, false)]), TESLIM_HAZIRSIZ);
  assert.equal(teslimDepoIhlali('yapilamadi', true, [gidis(false)]), null);
  assert.equal(teslimDepoIhlali('tamamlandi', false, []), null, 'kalemsiz iş');
});

test('G8: depoya düşmemiş kalemde depo iletisi var olmayan "Sevk et" düğmesini anmaz', () => {
  assert.equal(depoIhlali({ yon: 'gidis', asama: 'planlandi' }, 'cikis'), KALEM_DEPODA_DEGIL);
  assert.equal(depoIhlali({ yon: 'gidis', asama: 'depoda' }, 'cikis'), null);
  for (const m of [KALEM_DEPODA_DEGIL, TESLIM_DEPOSUZ]) assert.doesNotMatch(m, /Sevk et|"Al"/);
});

test('G6: yol ağına bağlanamayan iş pasif noktalı sayılmaz; neden adıyla ve sayısıyla yazılır', () => {
  const n = 'Fabrika konumu yol ağına bağlanamıyor';
  assert.deepEqual(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: true }], true, true, 0, true, [n, n]), [`${n}: planda 2 iş.`]);
  assert.deepEqual(onayEngelleri([{ aracAdi: 'Araç 1', kurallaraUygun: true }], true, true, 1, true, [n]), ['Planda noktası pasifleştirilmiş 1 iş var.', `${n}: planda 1 iş.`]);
});

test('4323 D4a: sevkKalanlari satır başına; bağlı kalem kendi satırından, satırsız en erken satırdan düşer; satır eksiye inmez; toplam kalem kalanını geçmez', () => {
  const kalem = { miktar: '9', termin: '2027-01-20', takvim: [{ id: 2, adet: '5', termin: '2027-01-20' }, { id: 1, adet: '4', termin: '2027-01-10' }] };
  const ozet = (l: ReturnType<typeof sevkKalanlari>) => l.map((x) => [x.takvimId, x.sira, x.termin, x.kalan]);
  assert.deepEqual(ozet(sevkKalanlari(kalem, [])), [[1, 2, '2027-01-10', 4], [2, 1, '2027-01-20', 5]]);
  assert.deepEqual(ozet(sevkKalanlari(kalem, [{ takvimId: 2, adet: 5 }])), [[1, 2, '2027-01-10', 4]]);
  assert.deepEqual(ozet(sevkKalanlari(kalem, [{ takvimId: null, adet: 6 }])), [[2, 1, '2027-01-20', 3]], 'satırsız 6: en erken satır 4, sonraki 2');
  assert.deepEqual(ozet(sevkKalanlari(kalem, [{ takvimId: 99, adet: 1 }])), [[1, 2, '2027-01-10', 3], [2, 1, '2027-01-20', 5]], 'silinmiş satırın kalemi satırsız sayılır');
  assert.deepEqual(ozet(sevkKalanlari({ ...kalem, takvim: [{ id: 2, adet: '2', termin: '2027-01-20' }, { id: 1, adet: '4', termin: '2027-01-10' }] }, [{ takvimId: 2, adet: 5 }])),
    [[1, 2, '2027-01-10', 4]], 'Risk n2: satır adedi bağlı kalemin altında, eksiye inmez');
  assert.deepEqual(ozet(sevkKalanlari({ ...kalem, miktar: '6' }, [])), [[1, 2, '2027-01-10', 4], [2, 1, '2027-01-20', 2]], 'toplam kalem kalanını geçmez');
  assert.deepEqual(ozet(sevkKalanlari({ ...kalem, takvim: [] }, [{ takvimId: null, adet: 2 }])), [[null, null, '2027-01-20', 7]], 'takvimsiz kalem bugünkü gibi');
  // Test bakışı (Risk n2): adedi düşen satır en erken olunca fazla açılan eksi kalan sonraki satırları bozmaz (miktar = takvim toplamı).
  const uclu = { miktar: '3', termin: '2027-01-30', takvim: [{ id: 1, adet: '1', termin: '2027-01-10' }, { id: 2, adet: '1', termin: '2027-01-20' }, { id: 3, adet: '1', termin: '2027-01-30' }] };
  assert.deepEqual(ozet(sevkKalanlari(uclu, [{ takvimId: 1, adet: 2 }])), [[2, 2, '2027-01-20', 1]], 'satır 1 fazlası eksiye inmez, kalan satır 2');
  assert.deepEqual(sevkKalanlari({ ...kalem, takvim: [] }, [{ takvimId: null, adet: 9 }]), []);
});

test('4370 madde 5: sevkFazlalari satır adedini ve kalem miktarını aşanı verir; satır fazlası kalem fazlasına iki kez girmez; kalem içinde boş', () => {
  const ozet = (l: ReturnType<typeof sevkFazlalari>) => l.map((x) => [x.takvimId, x.sira, x.fazla]);
  const takvimsiz = { miktar: '1000', takvim: [] };
  assert.deepEqual(ozet(sevkFazlalari(takvimsiz, [{ takvimId: null, adet: 1200 }])), [[null, null, 200]]);
  assert.deepEqual(ozet(sevkFazlalari(takvimsiz, [{ takvimId: null, adet: 600 }, { takvimId: null, adet: 400 }])), [], 'tam kalem');
  assert.deepEqual(ozet(sevkFazlalari(takvimsiz, [])), []);
  const kalem = { miktar: '9', takvim: [{ id: 1, sira: 1, adet: '4' }, { id: 2, sira: 2, adet: '5' }] };
  assert.deepEqual(ozet(sevkFazlalari(kalem, [{ takvimId: 1, adet: 6 }])), [[1, 1, 2]], 'satır fazlası; kalem toplamı aşılmadı');
  assert.deepEqual(ozet(sevkFazlalari(kalem, [{ takvimId: 1, adet: 6 }, { takvimId: 2, adet: 5 }])), [[1, 1, 2]], 'kalem fazlası 2 satırda sayıldı');
  assert.deepEqual(ozet(sevkFazlalari(kalem, [{ takvimId: 1, adet: 4 }, { takvimId: null, adet: 7 }])), [[null, null, 2]], 'bağsız kalem kalemle ölçülür');
  assert.deepEqual(ozet(sevkFazlalari(kalem, [{ takvimId: 99, adet: 10 }])), [[null, null, 1]], 'silinmiş satıra bağlı kalem bağsız sayılır');
  assert.deepEqual(ozet(sevkFazlalari({ miktar: '1', takvim: [] }, [{ takvimId: null, adet: 1.0005 }])), [[null, null, 0.0005]]);
});

test('4819: artanFazlalar yalnız bu komutun artırdığı fazlayı verir; önceki, şimdiki ve satırda sayılan pay ayrı', () => {
  const ozet = (l: ReturnType<typeof artanFazlalar>) => l.map((f) => [f.takvimId, f.siparis, f.onceki, f.simdiki, f.fazla, f.satirdaSayilan]);
  const takvimsiz = { miktar: '10', takvim: [] };
  const k = (id: number, adet: number, takvimId: number | null = null) => ({ id, adet, takvimId });
  assert.deepEqual(artanFazlalar(takvimsiz, [k(1, 6), k(2, 6)], new Set([2])),
    [{ takvimId: null, sira: null, fazla: 2, siparis: 10, hedef: 10, onceki: 6, simdiki: 6, satirdaSayilan: 0, sayilanlar: [1, 2], simdikiler: [2] }]);
  assert.deepEqual(ozet(artanFazlalar(takvimsiz, [k(1, 6), k(2, 4)], new Set([2]))), [], 'tam sipariş');
  assert.deepEqual(ozet(artanFazlalar(takvimsiz, [k(1, 12), k(2, 1)], new Set([2]))), [[null, 10, 12, 1, 3, 0]], 'eski fazlanın üstüne gelen');
  assert.deepEqual(ozet(artanFazlalar(takvimsiz, [k(1, 5.0001), k(2, 5)], new Set([2]))), [[null, 10, 5.0001, 5, 0.0001, 0]], 'dört basamak');
  const takvimli = { miktar: '9', takvim: [{ id: 1, sira: 1, adet: '4' }, { id: 2, sira: 2, adet: '5' }] };
  assert.deepEqual(ozet(artanFazlalar(takvimli, [k(1, 6, 1), k(2, 5, 2)], new Set([2]))), [], 'ilk teslimin eski fazlası ikinci teslimde sorulmaz');
  assert.deepEqual(ozet(artanFazlalar(takvimli, [k(1, 6, 1), k(2, 4, null)], new Set([1, 2]))), [[1, 4, 0, 6, 2, 0]], 'kalem aşımı satırınkinden büyük değilse bir kez');
  assert.deepEqual(ozet(artanFazlalar(takvimli, [k(1, 6, 1), k(2, 5, null)], new Set([1, 2]))), [[1, 4, 0, 6, 2, 0]], 'toplam 11: ikisi satırda sayıldı');
  assert.deepEqual(ozet(artanFazlalar(takvimli, [k(1, 6, 1), k(2, 6, null)], new Set([1, 2]))), [[1, 4, 0, 6, 2, 0], [null, 9, 0, 12, 1, 2]]);
  // 5818: iadenin yerine gidecek 2 adetle hedef 12'dir; sipariş adedi 10 olarak kalır.
  assert.deepEqual(artanFazlalar({ miktar: '12', takvim: [] }, [k(1, 7), k(2, 6)], new Set([2]), takvimsiz).map((f) => [f.siparis, f.hedef, f.fazla]), [[10, 12, 1]]);
});

test('4819: onay, görülen fazla ve sayılan kalemler için geçerlidir; büyüyen fazla, yeni kalem ve değişen sipariş adedi kapsam dışı', () => {
  const onay = { takvimId: 5, siparisAdedi: '10.0000', fazla: '2.0000', kapsanan: [1, 2] };
  const f = { takvimId: 5, siparis: 10, fazla: 2, simdikiler: [2] };
  assert.equal(fazlaOnayliMi(f, [onay]), true);
  assert.equal(fazlaOnayliMi({ ...f, fazla: 1 }, [onay]), true, 'küçülen fazla');
  assert.equal(fazlaOnayliMi({ ...f, fazla: 2.0001 }, [onay]), false, 'büyüyen fazla');
  assert.equal(fazlaOnayliMi({ ...f, simdikiler: [2, 3] }, [onay]), false, 'onayda sayılmamış kalem');
  assert.equal(fazlaOnayliMi({ ...f, siparis: 12 }, [onay]), false, 'sipariş adedi değişti');
  assert.equal(fazlaOnayliMi({ ...f, takvimId: null }, [onay]), false, 'başka teslim satırı');
  assert.equal(fazlaOnayliMi(f, []), false);
});

test('4819: ret iletisi sipariş, kalem, teslim ve fazlayı malzeme birimiyle yazar', () => {
  const f = { siparisNo: 'ORN-1', kalemSira: 2, teslimSira: 2, teslimSayisi: 3, birim: 'kg', siparis: 1000, fazla: 0.5 };
  assert.equal(fazlaSevkIletisi([f, { ...f, siparisNo: 'ORN-2', teslimSira: null, birim: null, fazla: 1200 }]),
    'Siparişten fazla sevk onay ister. ORN-1 kalem 2 teslim 2/3: sipariş 1.000, fazla 0,5 kg; ORN-2 kalem 2: sipariş 1.000, fazla 1.200 adet.');
});

test('4731: dönen parçanın kapatacağı gönderim: tek uyan seçilir, çoklukta kişi seçer, düzeltmede eskisi yeniden seçilir', () => {
  const d = (kalemId: number, siparisSatiriId: number | null = null) => ({ kalemId, siparisSatiriId });
  assert.deepEqual(emirsizDonusSec([], null, []), { tur: 'yok' });
  assert.deepEqual(emirsizDonusSec([d(1)], 5, []), { tur: 'tek', donus: d(1) }, 'siparişsiz gönderim siparişli dönüşle kapanır');
  assert.deepEqual(emirsizDonusSec([d(1, 5)], null, []), { tur: 'tek', donus: d(1, 5) });
  assert.deepEqual(emirsizDonusSec([d(1, 6)], 5, []), { tur: 'siparis-farkli' });
  assert.deepEqual(emirsizDonusSec([d(1, 6), d(2, 5)], 5, []), { tur: 'tek', donus: d(2, 5) });
  assert.deepEqual(emirsizDonusSec([d(1), d(2)], null, []), { tur: 'secim', donusler: [d(1), d(2)] });
  assert.deepEqual(emirsizDonusSec([d(1), d(2)], null, [9, 2]), { tur: 'tek', donus: d(2) });
  assert.equal(emirsizDonusSec([d(1), d(2)], null, [9]).tur, 'secim', 'başka gönderimi kapatmış belge seçimi bağlamaz');
});
test('4731: gönderimin kalanı ve siparişin beklenen teslimi ondalıkla düşer, eksiye inmez; birimi çevrilemeyen gönderim adayı uyarıyla bırakır', () => {
  assert.deepEqual([donusKalani('10', null), donusKalani('2.500', '1.25'), donusKalani('10', '10'), donusKalani('10', '12')], ['10', '1.25', '0', '0']);
  assert.equal(adetTopla('0.1', '0.2'), '0.3');
  assert.deepEqual(alimdanKalan('30', undefined), { adet: '30', uyari: false });
  assert.deepEqual(alimdanKalan('30', null), { adet: '30', uyari: true });
  assert.deepEqual(alimdanKalan('30', '8'), { adet: '22', uyari: false });
  assert.deepEqual([alimdanKalan('10', '10'), alimdanKalan('10', '12')], [null, null]);
});
test('5104 K24: elle km ve süre birlikte yazılır, fabrikanın kendisine yazılmaz', () => {
  const alan = (tur: string, elleKilometre: number | null, elleDakika: number | null) => elleYolIhlali(tur, { elleKilometre, elleDakika })?.alan ?? null;
  assert.deepEqual([alan('diger', 350, 240), alan('diger', null, null), alan('fabrika', null, null)], [null, null, null]);
  assert.deepEqual([alan('diger', 350, null), alan('diger', null, 240)], ['elleDakika', 'elleKilometre']);
  assert.equal(alan('fabrika', 350, 240), 'elleKilometre');
});

test('5416: depodan gönderim yalnız depodaki gidişindir; elle iş depoya düşünce, gidişi yazılmış fason parçası çıkışı geri alınınca gönderilir', () => {
  const k = (e: Partial<GonderimKalemi>): GonderimKalemi => ({ yon: 'gidis', asama: 'havuzda', elle: false, hareketli: false, cikisGeriAlindi: false, ...e });
  for (const asama of ['havuzda', 'planlandi', 'yolda', 'depoda'] as const) assert.equal(depodanGonderilebilir(k({ asama })), true, asama);
  for (const asama of ['hazir-degil', 'hazir', 'tamamlandi'] as const) assert.equal(depodanGonderilebilir(k({ asama })), false, asama);
  assert.equal(depodanGonderilebilir(k({ yon: 'gelis', asama: 'depoda' })), false);
  assert.deepEqual([depodanGonderilebilir(k({ elle: true })), depodanGonderilebilir(k({ elle: true, asama: 'depoda' }))], [false, true]);
  assert.deepEqual([depodanGonderilebilir(k({ hareketli: true })), depodanGonderilebilir(k({ hareketli: true, cikisGeriAlindi: true }))], [false, true]);
});

test('5416: kalem yalnız onaysız, bitmemiş ve faturasız işinden ayrılır', () => {
  assert.equal(istenAyirmaIhlali({ durum: 'havuzda' }, []), null);
  assert.equal(istenAyirmaIhlali({ durum: 'planlandi' }, []), null);
  assert.equal(istenAyirmaIhlali({ durum: 'yolda' }, []), ARAC_ONAYLI_AYRILMAZ);
  assert.notEqual(istenAyirmaIhlali({ durum: 'tamamlandi' }, []), null);
  assert.match(istenAyirmaIhlali({ durum: 'planlandi' }, ['ORN-1']) ?? '', /ORN-1/);
});

test('5416: araç bekleyen satır neyi, kimden beklediğini yazar; firma alıyorsa beklenen yoktur', () => {
  const is = (durum: 'havuzda' | 'planlandi' | 'yolda') => ({ tarih: '2026-12-29', durum, aracAd: 'Deneme Araç', soforVar: durum === 'yolda' });
  assert.equal(aracBeklemesi({ tasima: 'firma', is: is('planlandi'), haritada: true }), null);
  assert.equal(aracBeklemesi({ tasima: null, is: null, haritada: true }), null);
  assert.equal(aracBeklemesi({ tasima: 'biz', is: is('yolda'), haritada: true }), 'Onaylı araca yüklenecek.');
  assert.equal(aracBeklemesi({ tasima: 'biz', is: is('planlandi'), haritada: false }), 'Araç onayı bekliyor: Deneme Araç, şoför seçilmedi (29.12.2026). Beklenen: sevkiyat.');
  assert.equal(aracBeklemesi({ tasima: 'biz', is: { ...is('planlandi'), soforVar: true }, haritada: true }), 'Araç onayı bekliyor: Deneme Araç (29.12.2026). Beklenen: sevkiyat.');
  assert.equal(aracBeklemesi({ tasima: 'biz', is: is('havuzda'), haritada: false }), 'Araca verilmesi bekleniyor. Beklenen: sevkiyat.');
  assert.equal(aracBeklemesi({ tasima: 'biz', is: null, haritada: true }), 'Araca verilmesi bekleniyor. Beklenen: sevkiyat.');
  assert.equal(aracBeklemesi({ tasima: 'biz', is: null, haritada: false }), 'Araca verilemiyor: firmanın haritada yeri yok. Beklenen: sevkiyat.');
});
