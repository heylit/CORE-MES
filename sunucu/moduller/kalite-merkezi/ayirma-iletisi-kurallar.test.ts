import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type AyirmaDurumu, ayirmaIletisi, type AyirmaLotu, ayirmaSoylenir, type AyrilanParca, bosDoganlarsiz, yapilanUrunCumlesi, type YapilanUrunSozu, yerindeOlanlar } from './ayirma-iletisi-kurallar.ts';

// 5399: açık uygunsuzluk kaydedilince stokta ne ayrıldığını söyleyen ileti (saf). K numaraları planın kabul tablosudur. Miktarlar binde tam sayıdır.
const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
const parca = (n: number, ad: string | null = null): AyrilanParca => ({ parca: ad, miktar: adet(n) });
const toplam = (l: readonly AyrilanParca[]): bigint => l.reduce((t, p) => t + p.miktar, 0n);
type Lot = Partial<Omit<AyirmaLotu, 'yolda' | 'sayilan' | 'baskaKirmizi' | 'ayrilan'>> & { yolda?: number; sayilan?: number; baskaKirmizi?: number; ayrilan?: number };
// ayrilan verilmezse yalnız bu kayıtta ayrılandır.
const lot = ({ yolda = 0, sayilan = 0, baskaKirmizi = 0, ayrilan, ...o }: Lot = {}): AyirmaLotu => ({
  lotNo: 'LT-000001', birim: 'adet', iade: false, hatali: false, uretimde: false, simdi: [], kalan: [], ...o,
  ayrilan: ayrilan === undefined ? toplam(o.simdi ?? []) : adet(ayrilan), yolda: adet(yolda), sayilan: adet(sayilan), baskaKirmizi: adet(baskaKirmizi),
});
const durum = (lotlar: AyirmaLotu[], o: Partial<AyirmaDurumu> = {}): AyirmaDurumu => ({
  ilk: true, lotNo: 'LT-000001', emirNo: null, parcaNo: 'ORN-HM-1', miktar: '5', neden: null, uretimde: null, emirTaninmadi: false, parcaTaninmadi: false, lotlar, eskiler: [], ...o,
});
const duzeltme = { ilk: false } as const;

const BILGI: [string, AyirmaDurumu, string][] = [
  ['K10 miktar tam, lotta yalnız işlenmemiş parça', durum([lot({ simdi: [parca(5)], kalan: [parca(35)] })]), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.'],
  ['5385 yalnız iş emrinin payı, parça adıyla', durum([lot({ simdi: [parca(4, 'OP 10')], kalan: [parca(16, 'OP 10')], uretimde: true })], { lotNo: null, emirNo: '2026-0012', miktar: 4 }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 4 adet (OP 10).'],
  ['K10 lotun hepsi, işlenmiş ve işlenmemiş ayrı adla', durum([lot({ simdi: [parca(20), parca(5, 'OP 10')] })], { miktar: 25 }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 25 adet (20 işlenmemiş, 5 OP 10).'],
  ['aynı parça iki yerden ayrıldıysa adı bir kez yazılır', durum([lot({ simdi: [parca(2, 'OP 10'), parca(3, 'OP 10')] })]), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet (OP 10).'],
  ['K11 miktar boş', durum([lot({ simdi: [parca(40)] })], { miktar: '' }), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 40 adet. Miktar boş, lotun hepsi ayrıldı.'],
  ['K21 kg, virgülle', durum([lot({ birim: 'kg', simdi: [parca(12.5)], kalan: [parca(7.25)] })], { miktar: '12.5' }), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 12,5 kg.'],
  ['K22 iş emriyle birkaç lot', durum([lot({ simdi: [parca(3)] }), lot({ lotNo: 'LT-000002', simdi: [parca(2)], kalan: [parca(1)] })], { lotNo: null, emirNo: '2026-0012' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet, LT-000002 lotundan 2 adet.'],
  ['K22 üçten çok lot toplanır', durum([1, 2, 3, 4].map((n) => lot({ lotNo: `LT-00000${n}`, simdi: [parca(10)] })), { lotNo: null, emirNo: '2026-0012', miktar: '40' }), 'Stokta bu kayıtla ayrılan: 4 lottan 40 adet.'],
  ['K22 miktar boş, birkaç lot', durum([lot({ simdi: [parca(3)] }), lot({ lotNo: 'LT-000002', simdi: [parca(2)] })], { lotNo: null, emirNo: '2026-0012', miktar: null }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet, LT-000002 lotundan 2 adet. Miktar boş, lotların hepsi ayrıldı.'],
  ['K32 birimler ayrıysa miktarla karşılaştırılmaz', durum([lot({ simdi: [parca(3)] }), lot({ lotNo: 'LT-000002', birim: 'kg', simdi: [parca(1.5)] })], { lotNo: null, emirNo: '2026-0012', miktar: '60' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet, LT-000002 lotundan 1,5 kg.'],
  ['K32 birimler ayrı ve üçten çok lot', durum([1, 2, 3, 4, 5].map((n) => lot({ lotNo: `LT-00000${n}`, birim: n === 2 ? 'kg' : 'adet', simdi: [parca(n)] })), { lotNo: null, emirNo: '2026-0012' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 1 adet, LT-000002 lotundan 2 kg, LT-000003 lotundan 3 adet ve 2 lottan daha.'],
  ['K12 lot ve iş emri boş, ilk kayıt', durum([], { lotNo: null }), 'Lot ve iş emri boş, stoktan parça ayrılmadı.'],
  ['K6 lotta parça kalmamış', durum([lot()]), 'LT-000001 lotunda stokta parça kalmamış (sevk edilmiş ya da kullanılmış).'],
  ['K34 iş emrinin lotlarında parça kalmamış', durum([lot(), lot({ lotNo: 'LT-000002' })], { lotNo: null, emirNo: '2026-0012' }), '2 lotta stokta parça kalmamış (sevk edilmiş ya da kullanılmış).'],
  ['K7 lotun hepsi başka kararla kırmızı', durum([lot({ sayilan: 40 })], { miktar: '' }), 'LT-000001 lotundaki 40 adet zaten kırmızıydı, bu kayda sayıldı; stok değişmedi.'],
  ['K7 birkaç lot', durum([lot({ sayilan: 40 }), lot({ lotNo: 'LT-000002', sayilan: 2 })], { lotNo: null, emirNo: '2026-0012', miktar: '42' }), '2 lottaki 42 adet zaten kırmızıydı, bu kayda sayıldı; stok değişmedi.'],
  ['5385 bir bölümü zaten kırmızı, toplam tam', durum([lot({ simdi: [parca(3)], sayilan: 2, kalan: [parca(35)], baskaKirmizi: 4 })]),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet. 2 adet zaten kırmızıydı, bu kayda sayıldı.'],
  ['K10 miktar tam, seçilen başka adımın parçası', durum([lot({ simdi: [parca(5, 'OP 10')], kalan: [parca(15), parca(15, 'OP 10')] })]), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet (OP 10).'],
  ['K17 müşteri iadesinin lotu', durum([lot({ iade: true, kalan: [parca(4)] })]), 'LT-000001 lotu müşteri iadesi, kararı Giriş kontrolde verilir.'],
  ['ayrılmış hatalı parçanın lotu yanında', durum([lot({ simdi: [parca(5)] }), lot({ lotNo: 'UL-1-H', hatali: true, kalan: [parca(1)] })], { lotNo: null, emirNo: '2026-0012' }),
    "Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. UL-1-H lotu ayrılmış hatalı parça, bu kayıtla ayrılmadı; kararı Hatalı parçalar'da verilir."],
  ['K31 iade lotu ile olağan lot', durum([lot({ simdi: [parca(5)] }), lot({ lotNo: 'LT-000002', iade: true, kalan: [parca(4)] })], { lotNo: null, emirNo: '2026-0012' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. LT-000002 lotu müşteri iadesi, kararı Giriş kontrolde verilir.'],
  ['düzeltmede önceden ayrılanın adı yazılmaz: parça o arada ilerlemiş olabilir', durum([lot({ ayrilan: 5, kalan: [parca(20), parca(5, 'OP 10')] })], duzeltme), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet.'],
];

const UYARI: [string, AyirmaDurumu, string][] = [
  ['5385 üretimdeki parça bulundu ama miktar boş', durum([], { lotNo: null, emirNo: '2026-0012', miktar: '', neden: { tur: 'miktar_bos' }, uretimde: { miktar: adet(20), birim: 'adet' } }),
    'Stoktan hiçbir parça ayrılmadı: üretimde 20 adet var ama miktar boş. Etkilenen miktarı yazın, hangileri olduğu sorulur.'],
  ['5385 iş emrinin lotu ayrıldı, üretimdeki kaldı', durum([lot({ simdi: [parca(12)] })], { lotNo: null, emirNo: '2026-0012', miktar: '', uretimde: { miktar: adet(8), birim: 'adet' } }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 12 adet. Miktar boş, lotun hepsi ayrıldı. Üretimdeki 8 adet ayrılmadı; ayrılması için etkilenen miktarı yazın.'],
  ['5385 üretimde yazılan kadar parça yok', durum([lot({ simdi: [parca(20, 'OP 10')], uretimde: true })], { lotNo: null, emirNo: '2026-0012', miktar: 30 }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 20 adet (OP 10). Kayıtta 30 adet yazıyor. Üretimde başka parçası yok.'],
  ['K1 lot yok', durum([], { lotNo: 'LT-999999', neden: { tur: 'lot_yok', benzer: null } }), 'Stoktan hiçbir parça ayrılmadı: LT-999999 numaralı lot stokta yok.'],
  ['K29 lot no küçük harfle', durum([], { lotNo: 'lt-000001', neden: { tur: 'lot_yok', benzer: 'LT-000001' } }),
    'Stoktan hiçbir parça ayrılmadı: lt-000001 numaralı lot stokta yok. Stokta LT-000001 var, lot no\'yu öyle yazın.'],
  ['K2 parça no ürünün, lot hammaddenin', durum([], { parcaNo: 'ORN-UR-1', neden: { tur: 'lot_uymuyor', emrinDegil: false, malzeme: 'ORN-HM-1' } }),
    'Stoktan hiçbir parça ayrılmadı: LT-000001 lotu ORN-HM-1 malzemesinin, kayıtta ORN-UR-1 yazıyor. Parça no\'ya ORN-HM-1 yazın.'],
  ['K2 iş emri de yazılı ve doğru', durum([], { emirNo: '2026-0012', parcaNo: 'ORN-UR-1', neden: { tur: 'lot_uymuyor', emrinDegil: false, malzeme: 'ORN-HM-1' } }),
    'Stoktan hiçbir parça ayrılmadı: LT-000001 lotu ORN-HM-1 malzemesinin, kayıtta ORN-UR-1 yazıyor. Parça no\'ya ORN-HM-1 yazın.'],
  ['K3 lot ve iş emri, hammadde lotu', durum([], { emirNo: '2026-0012', neden: { tur: 'lot_uymuyor', emrinDegil: true, malzeme: null } }),
    'Stoktan hiçbir parça ayrılmadı: LT-000001 lotu 2026-0012 iş emrinin değil. Hammadde lotunda iş emri boş bırakılır.'],
  ['K3 ile K2 birlikte: iki neden tek iletide', durum([], { emirNo: '2026-0012', parcaNo: 'ORN-UR-1', neden: { tur: 'lot_uymuyor', emrinDegil: true, malzeme: 'ORN-HM-1' } }),
    'Stoktan hiçbir parça ayrılmadı: LT-000001 lotu 2026-0012 iş emrinin değil, ORN-HM-1 malzemesinin. İş emrini boşaltın, parça no\'ya ORN-HM-1 yazın.'],
  ['K4 yalnız iş emri, parça üretimde', durum([], { lotNo: null, emirNo: '2026-0012', neden: { tur: 'emrin_lotu_yok' } }),
    'Stoktan hiçbir parça ayrılmadı: 2026-0012 iş emrinin stokta lotu yok. Üretimdeki parça hammaddesinin lotunda durur; lot no\'yu yazın.'],
  ['iş emrinin lotu başka malzemenin', durum([], { lotNo: null, emirNo: '2026-0012', neden: { tur: 'emrin_malzemesi_baska', malzeme: 'ORN-UR-1' } }),
    'Stoktan hiçbir parça ayrılmadı: 2026-0012 iş emrinin lotu ORN-UR-1 malzemesinin, kayıtta ORN-HM-1 yazıyor. Hatalı parçanın lot no\'sunu yazın.'],
  ['K5 iş emri yok', durum([], { lotNo: null, emirNo: '2099-9999', neden: { tur: 'emir_yok' } }), 'Stoktan hiçbir parça ayrılmadı: 2099-9999 iş emri bulunamadı.'],
  ['K8 hepsi yolda', durum([lot({ yolda: 20 })]), 'Stoktan hiçbir parça ayrılmadı: 20 adet yolda. Teslim alınınca ayrı uygunsuzluk açın.'],
  ['K8 bir bölümü yolda', durum([lot({ simdi: [parca(20)], yolda: 20 })], { miktar: '30' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 20 adet. Kayıtta 30 adet yazıyor. 20 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.'],
  ['K8 bir bölümü yolda, miktar boş', durum([lot({ simdi: [parca(20)], yolda: 20 })], { miktar: undefined }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 20 adet. Miktar boş, lotta duranın hepsi ayrıldı. 20 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.'],
  ['K9 miktar lottan çok', durum([lot({ simdi: [parca(40)] })], { miktar: '60' }), 'Stokta bu kayıtla ayrılan: LT-000001 lotundan 40 adet. Kayıtta 60 adet yazıyor. Lotta başka parça yok.'],
  ['K9 birkaç lotta', durum([lot({ simdi: [parca(3)] }), lot({ lotNo: 'LT-000002', simdi: [parca(2)] })], { lotNo: null, emirNo: '2026-0012', miktar: '60' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet, LT-000002 lotundan 2 adet. Kayıtta 60 adet yazıyor. Lotlarda başka parça yok.'],
  ['K27 lotun 38\'i başka uygunsuzlukta, 2\'si seçildi', durum([lot({ simdi: [parca(2)], baskaKirmizi: 38 })], { miktar: '10' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 2 adet. Kayıtta 10 adet yazıyor. 8 adet ayrılmadı; lotta başka hatalı parça varsa ayrı uygunsuzluk açın.'],
  ['K27 lotun hepsi etkilenmiş, miktar lottan çok', durum([lot({ simdi: [parca(15)], sayilan: 5 })], { miktar: '30' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 15 adet. 5 adet zaten kırmızıydı, bu kayda sayıldı. Kayıtta 30 adet yazıyor. Lotta başka parça yok.'],
  ['K27 yalnız kırmızı sayıldı, eksik var', durum([lot({ sayilan: 2, kalan: [parca(1)] })]),
    'LT-000001 lotundaki 2 adet zaten kırmızıydı, bu kayda sayıldı; stok değişmedi. Kayıtta 5 adet yazıyor. 1 adet ayrılmadı; lotta başka hatalı parça varsa ayrı uygunsuzluk açın.'],
  ['K27 lotta duranın hepsi, kalanı yolda', durum([lot({ simdi: [parca(15)], sayilan: 5, yolda: 10 })], { miktar: '30' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 15 adet. 5 adet zaten kırmızıydı, bu kayda sayıldı. Kayıtta 30 adet yazıyor. 10 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.'],
  ['5385 hiçbir satır seçilmedi', durum([lot({ kalan: [parca(15)], baskaKirmizi: 2, yolda: 8 })]),
    'Stoktan hiçbir parça ayrılmadı: lottan parça seçilmedi. 8 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.'],
  ['5385 miktar azaldı, ayrılan tek başına geçmiyor', durum([lot({ ayrilan: 3, sayilan: 2, kalan: [parca(35)] })], { ...duzeltme, miktar: '4' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 3 adet. 2 adet zaten kırmızıydı, bu kayda sayıldı. Kayıtta 4 adet yazıyor, ayrılan ve sayılan 5 adet. Sayılanı değiştirmek için kapatmadan önce lot no alanını boşaltıp kaydedin, sonra yeniden yazın.'],
  ['F20 miktar 0', durum([lot({ kalan: [parca(40)] })], { miktar: '0' }), 'Miktar 0, parça ayrılmadı; kayıt açıkken lot sevk edilmez.'],
  ['F20 miktar 0, birkaç lot', durum([lot({ kalan: [parca(4)] }), lot({ lotNo: 'LT-000002', kalan: [parca(2)] })], { lotNo: null, emirNo: '2026-0012', miktar: 0 }),
    'Miktar 0, parça ayrılmadı; kayıt açıkken lotlar sevk edilmez.'],
  ['parça no ürünün numarasına çevrilmiş, miktar artmış: lotun malzemesi başka, fark ayrılmaz', durum([lot({ ayrilan: 5, kalan: [parca(35)] })], { ...duzeltme, miktar: '8' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. Kayıtta 8 adet yazıyor. 3 adet ayrılmadı; lotta başka hatalı parça varsa ayrı uygunsuzluk açın.'],
  ['F16 artan 3 için lotta 1 kalmış', durum([lot({ ayrilan: 6, simdi: [parca(1)] })], { ...duzeltme, miktar: '8' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 6 adet. Kayıtta 8 adet yazıyor. Lotta başka parça yok.'],
  ['K15 miktar 8\'den 5\'e', durum([lot({ ayrilan: 8, kalan: [parca(32)] })], duzeltme),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 8 adet. Kayıtta 5 adet yazıyor; fazlası kapanışta bırakılır.'],
  ['F12 eskiden iki kez ayrılmış kayıt', durum([lot({ ayrilan: 13, kalan: [parca(27)] })], { ilk: false, miktar: '8' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 13 adet. Kayıtta 8 adet yazıyor; fazlası kapanışta bırakılır.'],
  ['K16 lot başka lota çevrildi', durum([lot({ lotNo: 'LT-000002', simdi: [parca(5)], kalan: [parca(5)] })], { ilk: false, lotNo: 'LT-000002', eskiler: [{ lotNo: 'LT-000001', birim: 'adet', ayrilan: adet(5) }] }),
    'Stokta bu kayıtla ayrılan: LT-000002 lotundan 5 adet. LT-000001 lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.'],
  ['K16 lot olmayan bir numaraya çevrildi', durum([], { ilk: false, lotNo: 'LT-999999', neden: { tur: 'lot_yok', benzer: null }, eskiler: [{ lotNo: 'LT-000001', birim: 'adet', ayrilan: adet(5) }] }),
    'Stoktan yeni parça ayrılmadı: LT-999999 numaralı lot stokta yok. LT-000001 lotundan önce ayrılan 5 adet kırmızı kaldı, kapanışta sorulur.'],
  ['5629 ayrılan üst işin istasyonunda', durum([], { ilk: false, lotNo: null, ustIstekiler: ['2 kırmızı ürün üst işte.'] }), '2 kırmızı ürün üst işte.'],
  ['K16 lot silindi', durum([], { ilk: false, lotNo: null, eskiler: [{ lotNo: 'LT-000001', birim: 'kg', ayrilan: adet(2.5) }] }), 'LT-000001 lotundan önce ayrılan 2,5 kg kırmızı kaldı, kapanışta sorulur.'],
  ['K23 miktar sonradan 0 yapıldı', durum([lot({ ayrilan: 5, kalan: [parca(35)] })], { ...duzeltme, miktar: '0' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. Kayıtta 0 adet yazıyor; fazlası kapanışta bırakılır.'],
  ['K25 lot doğru, iş emri yok', durum([lot({ simdi: [parca(5)], kalan: [parca(35)] })], { emirNo: '2099-9999', emirTaninmadi: true }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. 2099-9999 iş emri bulunamadı.'],
  ['K26 parça no tanınmıyor', durum([lot({ simdi: [parca(5)], kalan: [parca(35)] })], { parcaNo: 'ORN-YOK', parcaTaninmadi: true }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. ORN-YOK parça no\'su Malzemeler\'de yok, lotun hepsine bakıldı.'],
  ['K28 miktar sonradan boşaltıldı', durum([lot({ ayrilan: 5, kalan: [parca(35)] })], { ...duzeltme, miktar: '' }),
    'Stokta bu kayıtla ayrılan: LT-000001 lotundan 5 adet. Miktar boş ama lotta kalan 35 adet ayrılmadı; onlar için ayrı uygunsuzluk açın.'],
];

describe('ayirmaIletisi', () => {
  for (const [ad, d, bilgi] of BILGI) test(ad, () => { assert.deepEqual(ayirmaIletisi(d), { bilgi }); });
  for (const [ad, d, uyari] of UYARI) test(ad, () => { assert.deepEqual(ayirmaIletisi(d), { uyari }); });
  test('K12 lot ve iş emri boş kayıt sonradan değişince ileti yok', () => { assert.equal(ayirmaIletisi(durum([], { ...duzeltme, lotNo: null })), null); });
});

describe('ayirmaSoylenir', () => {
  const kayit = { durum: 'Açık', lot: 'LT-000001', emir: '', parcaNo: 'ORN-HM-1', miktar: '5', tanim: 'çizik' };
  test('ilk kayıtta söylenir; kapalı açılan ve kapanan kayıtta söylenmez', () => {
    assert.equal(ayirmaSoylenir(null, kayit), 'ilk');
    assert.equal(ayirmaSoylenir(null, { ...kayit, durum: 'Kapalı' }), null);
    assert.equal(ayirmaSoylenir(kayit, { ...kayit, durum: 'Kapalı', miktar: '8' }), null);
    assert.equal(ayirmaSoylenir({ ...kayit, durum: 'Kapalı' }, kayit), 'ilk', 'yeniden açılan kayıtta lot yeniden aranır');
  });
  test('stoğu ilgilendiren alan değişince söylenir', () => {
    for (const degisen of [{ lot: 'LT-000002' }, { lot: '' }, { emir: '2026-0012' }, { parcaNo: 'ORN-UR-1' }, { miktar: '8' }, { miktar: '' }, { miktar: '0' }, { miktar: '5 adet' }]) {
      assert.equal(ayirmaSoylenir(kayit, { ...kayit, ...degisen }), 'degisti', JSON.stringify(degisen));
    }
  });
  test('K13, K30: başka alan ya da yalnız yazılışı değişince söylenmez', () => {
    for (const degisen of [{ tanim: 'derin çizik' }, { durum: 'DÖF açıldı' }, { mrb: 'Hurda' }, { miktar: 5 }, { miktar: '5,0' }, { lot: ' LT-000001 ' }, { emir: undefined }]) {
      assert.equal(ayirmaSoylenir(kayit, { ...kayit, ...degisen }), null, JSON.stringify(degisen));
    }
  });
  test('okunamayan miktarlar birbirinden ayrılır, eski kayıttaki sayı metniyle birdir', () => {
    assert.equal(ayirmaSoylenir({ ...kayit, miktar: '0' }, { ...kayit, miktar: '-3' }), 'degisti');
    assert.equal(ayirmaSoylenir({ ...kayit, miktar: 0 }, { ...kayit, miktar: '0' }), null);
  });
});

describe('bosDoganlarsiz (5504): alış lotundan doğmuş lotlar varken parçası olmayan lot söylenmez', () => {
  const nolar = (lotlar: AyirmaLotu[], dogmus: boolean[]): string[] => bosDoganlarsiz(lotlar, dogmus).map((l) => l.lotNo);
  const bos = lot({ lotNo: 'LT-1' }), dolu = lot({ lotNo: 'UL-1', simdi: [parca(5)] });
  test('doğmuş lot yoksa liste olduğu gibi kalır', () => { assert.deepEqual(nolar([bos, dolu], [false, false]), ['LT-1', 'UL-1']); });
  test('boş yazılı lot ve boş doğmuş lot çıkar', () => { assert.deepEqual(nolar([bos, dolu, lot({ lotNo: 'UL-2' })], [false, true, true]), ['UL-1']); });
  test('hepsi boşsa yazılı lot kalır; yazılı lot listede yoksa doğmuşlar kalır', () => {
    assert.deepEqual(nolar([bos, lot({ lotNo: 'UL-2' })], [false, true]), ['LT-1']);
    assert.deepEqual(nolar([lot({ lotNo: 'UL-2' })], [true]), ['UL-2']);
  });
  test('ayrılmamış, yolda, sayılmış, başkasının kırmızısı, iade ve hatalı lot boş değildir', () => {
    const l: Lot[] = [{ kalan: [parca(1)] }, { yolda: 1 }, { sayilan: 1 }, { baskaKirmizi: 1 }, { iade: true }, { hatali: true }];
    for (const x of l) assert.deepEqual(nolar([bos, lot({ lotNo: 'UL-1', ...x })], [false, true]), ['UL-1'], Object.keys(x)[0]);
  });
});

describe('yerindeOlanlar (5838): lotta duruyor görünen ama üst işte olan', () => {
  const ozet = (l: AyirmaLotu): number[] => [toplam(l.kalan), l.baskaKirmizi, l.sayilan, l.ayrilan].map((x) => Number(x) / 1000);
  test('önce kırmızı olmayandan, en son ayrılandan düşülür', () => {
    const l = lot({ ayrilan: 2, sayilan: 1, baskaKirmizi: 1, kalan: [parca(4), parca(3, 'OP 10')] });
    for (const [yok, beklenen] of [[0, [7, 1, 1, 2]], [3, [4, 1, 1, 2]], [5, [3, 0, 1, 2]], [7, [3, 0, 0, 1]], [9, [3, 0, 0, 0]]] as const) assert.deepEqual(ozet(yerindeOlanlar(l, adet(yok))), beklenen, String(yok));
  });
});

describe('yapilanUrunCumlesi (5838): lottan yapılmış ürün', () => {
  const is = (emirNo: string, adet: number, g: Partial<YapilanUrunSozu> = {}): YapilanUrunSozu => ({ emirNo, adet, enCok: false, stokta: adet, cikmis: 0, lotlar: [`LT-${emirNo}`], baskaIste: false, ...g });
  test('ürün yoksa cümle yok', () => { assert.equal(yapilanUrunCumlesi([], true), null); });
  test('üç işe kadar hepsi, çoktan aza', () => {
    assert.equal(yapilanUrunCumlesi([is('A', 2), is('B', 5, { enCok: true, stokta: 3, cikmis: 2, baskaIste: true }), is('C', 1, { stokta: 0, cikmis: 1, lotlar: [] })], false),
      'Bu lotlardan yapılmış ürün var: B işinde en çok 5 ürün (LT-B; stokta 3, çıkmış 2; bu ürün de başka işte kullanılmış), A işinde 2 ürün (LT-A), C işinde 1 ürün (hepsi stoktan çıkmış). Uygunsuzluğu ürünün lotuna da açın.');
  });
  test('üçten çok işte toplam ve ilk üçü', () => {
    const dort = [is('A', 1), is('B', 2), is('C', 3), is('D', 4)];
    assert.equal(yapilanUrunCumlesi(dort, true), 'Bu lottan yapılmış ürün var: 4 işte toplam 10 ürün: D işinde 4 ürün (LT-D), C işinde 3 ürün (LT-C), B işinde 2 ürün (LT-B) ve ötekiler. Uygunsuzluğu ürünün lotuna da açın.');
    assert.match(yapilanUrunCumlesi([...dort, is('E', 1, { enCok: true })], true)!, /5 işte toplam en çok 11 ürün/);
  });
});
