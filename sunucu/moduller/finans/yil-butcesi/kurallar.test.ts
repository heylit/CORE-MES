import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALIM_KALEMLERI } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiDurumu, YilButcesiOlayi, YilButcesiTuru } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { aktarimiBol, bitmisAyFarkiVar, degisiklikHatasi, durumHesapla, enErkenAy, eskidenHucreler, eskiTutarKapaliYil, gecisHatasi, turHatasi, zincir, type GecisDurumu, type SurumHucresi } from './kurallar.ts';

test('durum son olaydan hesaplanır', () => {
  assert.deepEqual([null, 'gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al', 'vazgec'].map((o) => durumHesapla(o as Parameters<typeof durumHesapla>[0])), ['taslak', 'onayda', 'taslak', 'taslak', 'onayli', 'geri_alindi', 'vazgecildi']);
});

// Sürümler 1'den başlar; kimlik sürüm numarasıdır.
const surumler = (...d: YilButcesiDurumu[]) => d.map((durum, i) => ({ id: i + 1, surumNo: i + 1, tur: (i === 0 ? 'ilk' : 'revizyon') as YilButcesiTuru, durum, sonOlayId: i + 1 }));
const gecis = (durum: YilButcesiDurumu, islem: YilButcesiOlayi, ek: Partial<GecisDurumu> = {}) => gecisHatasi({
  id: 1, durum, tur: 'ilk', yil: 2027, baslangicAyi: null, oncekiId: null, bugun: '2027-06-15', zincir: zincir(surumler(durum)), bitmisAyDegisir: false, hucreSayisi: 1, degisen: true, turHatasi: null, gerekce: null, ...ek,
}, islem);
const rev = (durum: YilButcesiDurumu, islem: YilButcesiOlayi, ek: Partial<GecisDurumu> = {}) => gecis(durum, islem, {
  id: 2, tur: 'revizyon', baslangicAyi: 6, oncekiId: 1, zincir: zincir(surumler('onayli', durum)), gerekce: 'Deneme gerekçe', ...ek,
});

test('boş bütçe ve onaydaki bütçe gönderilmez; yalnız onaydaki geri gelir ya da onaylanır', () => {
  assert.equal(gecis('taslak', 'gonder'), null);
  assert.match(gecis('taslak', 'gonder', { hucreSayisi: 0 })!, /Tutar girilmemiş/);
  assert.match(gecis('onayda', 'gonder')!, /zaten onayda/);
  for (const d of ['onayli', 'geri_alindi'] as const) assert.match(gecis(d, 'gonder')!, /Onaylanmış bütçe/);
  for (const i of ['geri_cek', 'geri_gonder', 'onayla'] as const) {
    assert.deepEqual((['taslak', 'onayda', 'onayli', 'geri_alindi'] as const).map((d) => gecis(d, i)), ['Bütçe onayda değil.', null, 'Bütçe onayda değil.', 'Bütçe onayda değil.'], i);
  }
});

test('onay yalnız onaylı bütçede geri alınır; bitmiş yıl onaylanmaz ve geri alınmaz, açık sonraki sürüm geri almayı durdurur', () => {
  for (const d of ['taslak', 'onayda', 'geri_alindi', 'vazgecildi'] as const) assert.equal(gecis(d, 'onay_geri_al'), 'Bütçe onaylı değil.');
  assert.deepEqual([2026, 2027, 2028].map((y) => gecis('onayli', 'onay_geri_al', { bugun: `${y}-06-15` })), [null, null, '2027 bitti; bitmiş yılın onayı geri alınmaz.']);
  assert.deepEqual([2026, 2027, 2028].map((y) => gecis('onayda', 'onayla', { bugun: `${y}-06-15` })), [null, null, '2027 bitti; bitmiş yılın bütçesi onaylanmaz.']);
  assert.deepEqual((['taslak', 'onayda', 'onayli', 'geri_alindi', 'vazgecildi'] as const).map((d) => gecis('onayli', 'onay_geri_al', { zincir: zincir(surumler('onayli', d)) }) === null), [false, false, false, true, true]);
});

test('zincir: geçerli en yeni onaylı sürümdür; vazgeçilen sürüm içerik kaynağı olmaz ama numarası kullanılmıştır', () => {
  const oku = (...d: YilButcesiDurumu[]) => { const z = zincir(surumler(...d)); return [z.gecerli?.surumNo ?? null, z.acik?.surumNo ?? null, z.son?.surumNo ?? null, z.yeniNo]; };
  assert.deepEqual([
    oku(), oku('taslak'), oku('onayli', 'onayda'), oku('onayli', 'onayli', 'taslak'), oku('onayli', 'geri_alindi'), oku('onayli', 'vazgecildi', 'vazgecildi'), oku('geri_alindi', 'vazgecildi'),
  ], [[null, null, null, 1], [null, 1, 1, 2], [1, 2, 2, 3], [2, 3, 3, 4], [1, null, 2, 3], [1, null, 1, 4], [null, null, 1, 3]]);
});

test('bitmiş ay değişmez: yıl içinde bu ay, gelecek yılda ocak, bitmiş yılda hiçbiri', () => {
  assert.deepEqual(['2026-12-31', '2027-01-31', '2027-02-01', '2027-12-31', '2028-01-01'].map((g) => enErkenAy(2027, g)), [1, 1, 2, 12, null]);
});

test('değişiklik yalnız onaylı bütçenin üstüne, açık sürüm yokken ve bitmemiş aydan açılır', () => {
  const ac = (d: YilButcesiDurumu[], baslangicAyi = 6, bugun = '2027-06-30') => degisiklikHatasi(zincir(surumler(...d)), { yil: 2027, baslangicAyi }, bugun);
  assert.deepEqual([ac(['onayli']), ac(['onayli'], 12), ac(['onayli', 'vazgecildi']), ac(['onayli', 'geri_alindi'])], [null, null, null, null]);
  assert.match(ac(['onayli'], 5)!, /Bitmiş ayın/);
  assert.match(ac(['onayli'], 12, '2028-01-01')!, /2027 bitti/);
  for (const d of ['taslak', 'onayda'] as const) assert.match(ac(['onayli', d])!, /Sürüm 2 henüz kapanmadı/);
  for (const d of [[], ['geri_alindi']] as YilButcesiDurumu[][]) assert.match(ac(d)!, /onaylı bütçe yok/);
});

test('değişiklik gerekçeyle ve değişen tutarla gönderilir; ay döndüyse önce başlangıç ilerler; önceki sürüm geçerli değilse gönderilmez ve onaylanmaz', () => {
  assert.equal(rev('taslak', 'gonder'), null);
  assert.match(rev('taslak', 'gonder', { gerekce: null })!, /gerekçesini/);
  assert.match(rev('taslak', 'gonder', { degisen: false })!, /Hiçbir tutar değişmemiş/);
  assert.equal(rev('taslak', 'gonder', { turHatasi: 'Deneme tür hatası' }), 'Deneme tür hatası');
  assert.equal(rev('taslak', 'gonder', { bugun: '2027-06-30' }), null);
  assert.match(rev('taslak', 'gonder', { bugun: '2027-07-01' })!, /başlangıcı ilerletin/);
  assert.match(rev('taslak', 'gonder', { bugun: '2028-01-01' })!, /2027 bitti/);
  // Ay göndermeden sonra döndüyse onay yalnız biten ayın tutarı aynıysa geçer; yıl dönerse hiç geçmez.
  assert.deepEqual([rev('onayda', 'onayla', { bugun: '2027-07-01' }), rev('onayda', 'onayla', { bugun: '2028-01-01' })], [null, '2027 bitti; bitmiş yılın bütçesi onaylanmaz.']);
  const kopuk = { zincir: zincir(surumler('geri_alindi', 'taslak')) };
  assert.match(rev('taslak', 'gonder', kopuk)!, /artık geçerli değil/);
  assert.match(rev('onayda', 'onayla', kopuk)!, /artık geçerli değil/);
});

test('bitmiş ayın tutarını değiştirecek onay ve geri alma durur; değiştirmeyen geçer', () => {
  assert.match(rev('onayda', 'onayla', { bugun: '2027-07-01', bitmisAyDegisir: true })!, /Onay beklerken ay bitti/);
  assert.match(gecis('onayda', 'onayla', { baslangicAyi: 6, oncekiId: 9, bitmisAyDegisir: true })!, /Onay beklerken ay bitti/);
  const geriAl = (bitmisAyDegisir: boolean) => rev('onayli', 'onay_geri_al', { bitmisAyDegisir });
  assert.equal(geriAl(false), null);
  assert.match(geriAl(true)!, /bitmiş bir ayın tutarını belirledi/);
});

test('onayı geri alınan yılın yeni ilk bütçesi de geçen ayla gönderilmez; değişmeden ve gerekçesiz gönderilir', () => {
  const yeni = (bugun: string, ek: Partial<GecisDurumu> = {}) => gecis('taslak', 'gonder', { id: 2, baslangicAyi: 6, oncekiId: 1, zincir: zincir(surumler('geri_alindi', 'taslak')), degisen: false, bugun, ...ek });
  assert.equal(yeni('2027-06-30'), null);
  assert.match(yeni('2027-07-01')!, /başlangıcı ilerletin/);
  assert.match(yeni('2028-01-01')!, /2027 bitti/);
});

test('bitmiş ayın farkı: içinde bulunulan ay sayılmaz; silinen, eklenen ve sıfırlanan hücre farktır', () => {
  const s = (ay: number, tutar: string, birimNo: number | null = null): SurumHucresi => ({ birimNo, kalem: 'personel', ay, tutar });
  const fark = (yeni: SurumHucresi[], bugun = '2027-06-30') => bitmisAyFarkiVar([s(5, '10.00'), s(6, '20.00')], yeni, 2027, bugun);
  assert.deepEqual([fark([s(6, '99.00'), s(5, '10.00')]), fark([s(5, '10.00')]), fark([s(5, '10.01'), s(6, '20.00')], '2027-04-30')], [false, false, false]);
  assert.deepEqual([fark([s(6, '20.00')]), fark([s(5, '10.01'), s(6, '20.00')]), fark([s(5, '10.00', 4), s(6, '20.00')]), fark([s(5, '10.00'), s(4, '0.00'), s(6, '20.00')]), fark([s(5, '10.00'), s(6, '99.00')], '2028-01-01')], [true, true, true, true, true]);
});

test('zincir: bitmiş ayların dayanağı geçerli sürüm, yoksa onayı en son geri alınandır; geri alınınca bir önceki onaylı döner', () => {
  const oku = (...d: [YilButcesiDurumu, number | null][]) => { const z = zincir(d.map(([durum, sonOlayId], i) => ({ id: i + 1, surumNo: i + 1, tur: 'ilk' as const, durum, sonOlayId }))); return [z.dayanak?.surumNo ?? null, z.donulecek?.surumNo ?? null]; };
  assert.deepEqual([oku(['taslak', null]), oku(['geri_alindi', 9], ['geri_alindi', 5]), oku(['geri_alindi', 5], ['geri_alindi', 9]), oku(['onayli', 1], ['geri_alindi', 9]), oku(['onayli', 1], ['vazgecildi', 5], ['onayli', 9])], [[null, null], [1, null], [2, null], [1, null], [3, 1]]);
});

test('vazgeçme yalnız değişikliğin taslağındadır ve yıl bitse de açıktır: açık sürüm yılın onayını kilitlemesin', () => {
  assert.deepEqual([rev('taslak', 'vazgec'), rev('taslak', 'vazgec', { bugun: '2028-01-01' }), rev('onayda', 'geri_cek', { bugun: '2028-01-01' })], [null, null, null]);
  assert.match(rev('onayda', 'vazgec')!, /önce geri çekin/);
  for (const d of ['onayli', 'geri_alindi', 'vazgecildi'] as const) assert.match(rev(d, 'vazgec')!, /Yalnız taslaktan/);
  assert.match(gecis('taslak', 'vazgec')!, /ilk bütçesinden/);
  assert.match(rev('vazgecildi', 'gonder')!, /Vazgeçilmiş/);
});

test('aktarım: her ayın gider ve yatırım toplamı aynı kalır, gelir hücre hücre aynıdır; ay içi kayma revizyondur', () => {
  const s = (birimNo: number | null, kalem: SurumHucresi['kalem'], ay: number, tutar: string): SurumHucresi => ({ birimNo, kalem, ay, tutar });
  const eski = [s(null, 'personel', 7, '100.00'), s(1, 'egitim', 7, '50.00'), s(null, 'yatirim', 8, '70.00'), s(null, 'gelir', 7, '900.00')];
  const bak = (tur: YilButcesiTuru, ...yeni: SurumHucresi[]) => turHatasi(tur, eski, yeni);
  assert.equal(bak('aktarim', s(null, 'personel', 7, '60.00'), s(1, 'egitim', 7, '50.00'), s(2, 'yatirim', 7, '40.00'), eski[2]!, eski[3]!), null);
  assert.equal(bak('aktarim', s(null, 'personel', 7, '60.01'), s(1, 'egitim', 7, '90.00'), eski[2]!, eski[3]!), 'Aktarımda ayın toplamı değişmez: Temmuz ₺0,01 fazla.');
  assert.equal(bak('aktarim', eski[0]!, s(1, 'egitim', 7, '40.00'), s(null, 'yatirim', 8, '80.00'), eski[3]!), 'Aktarımda ayın toplamı değişmez: Temmuz ₺10,00 eksik.');
  assert.match(bak('aktarim', eski[0]!, eski[1]!, eski[3]!)!, /Ağustos ₺70,00 eksik/, 'silinen hücre');
  assert.match(bak('aktarim', ...eski.slice(0, 3), s(null, 'gelir', 7, '899.00'))!, /gelir değişmez \(Temmuz\)/);
  assert.match(bak('ek_odenek', ...eski.slice(0, 3), s(1, 'gelir', 7, '1.00'), eski[3]!)!, /Ek ödenekte gelir/);
  assert.equal(bak('ek_odenek', s(null, 'personel', 7, '100.01'), ...eski.slice(1)), null);
  assert.equal(bak('ek_odenek', s(null, 'personel', 7, '500.00'), s(1, 'egitim', 7, '49.99'), eski[2]!, eski[3]!), 'Ek ödenekte tutar azaltılmaz: Eğitim, Temmuz.');
  assert.match(bak('ek_odenek', eski[0]!, eski[2]!, eski[3]!)!, /azaltılmaz: Eğitim/, 'silinen hücre azalmadır');
  assert.match(bak('ek_odenek', ...eski, s(2, 'egitim', 9, '0.00'))!, /en az bir tutar artmalı/);
  assert.match(turHatasi('ek_odenek', [...eski, s(2, 'egitim', 9, '0.00')], [s(null, 'personel', 7, '100.01'), ...eski.slice(1)])!, /azaltılmaz: Eğitim, Eylül/, 'silinen sıfır da azalmadır');
  assert.equal(bak('revizyon'), null);
});

test('aktarım aylara kaynağın bakiyesi oranında bölünür: toplam kuruşuna tutar, hiçbir ay eksiye düşmez', () => {
  const bol = (bakiyeler: number[], tutar: number) => aktarimiBol(bakiyeler.map((kurus, i) => ({ ay: i + 7, kurus })), tutar)?.map((x) => [x.ay, x.kurus]) ?? null;
  assert.deepEqual(bol([20000, 20000, 20000], 10000), [[7, 3334], [8, 3333], [9, 3333]]);
  assert.equal(bol([5000, 4999], 10000), null, '99,99 bakiyeden 100,00 çıkmaz');
  assert.deepEqual(bol([10000, 5000, 1], 15001), [[7, 10000], [8, 5000], [9, 1]], 'kaynağın tamamı');
  assert.deepEqual(bol([10000, 0], 3333), [[7, 3333]], 'son ayı sıfır');
  assert.deepEqual(bol([1, 1, 1], 1), [[7, 1]], 'bir kuruş üç aya bölünmez');
  assert.deepEqual([bol([0, 0], 1), bol([], 1)], [null, null]);
  for (const [bakiyeler, tutar] of [[[7, 11, 13], 30], [[1, 999_999_999_999_999], 999_999_999_999_998], [[3, 3, 3, 3], 11]] as const) {
    const p = aktarimiBol(bakiyeler.map((kurus, ay) => ({ ay, kurus })), tutar)!;
    assert.equal(p.reduce((t, x) => t + x.kurus, 0), tutar);
    assert.ok(p.every((x) => x.kurus <= bakiyeler[x.ay]!));
  }
});

test('eski tutar: bu yıl ya da sonrası onaylıysa kapalıdır, en erken onaylı yıl yazılır; geçmiş yılın onayı kapatmaz', () => {
  assert.deepEqual([eskiTutarKapaliYil([], 2026), eskiTutarKapaliYil([2028, 2027], 2026), eskiTutarKapaliYil([2027], 2027), eskiTutarKapaliYil([2027], 2028)], [null, 2027, 2027, null]);
});

test('alım kalemleri personel ve geliri içermez', () => {
  assert.deepEqual(ALIM_KALEMLERI, ['uretim_maliyeti', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim']);
});

test('eski bütçe: ayda geçerli son tutar alınır, kalemde toplanır; satırı olmayan ay boş kalır, sıfır tutar sıfır yazılır', () => {
  const h = eskidenHucreler(2027, [
    { kategori: 'personel', baslangicAyi: '2025-03-01', aylikTutar: '100.10' }, { kategori: 'personel', baslangicAyi: '2027-07-01', aylikTutar: '200.00' },
    { kategori: 'sgk_stopaj', baslangicAyi: '2027-01-01', aylikTutar: '40.20' }, { kategori: 'kira', baslangicAyi: '2027-11-01', aylikTutar: '5.00' },
    { kategori: 'mal_alimi', baslangicAyi: '2028-01-01', aylikTutar: '9.00' }, { kategori: 'satis_hedefi', baslangicAyi: '2027-12-01', aylikTutar: '0.00' },
  ]);
  const aylar = (k: string) => h.filter((x) => x.kalem === k).map((x) => [x.ay, x.tutar]);
  assert.deepEqual(aylar('personel'), Array.from({ length: 12 }, (_, i) => [i + 1, i < 6 ? '140.30' : '240.20']));
  assert.deepEqual(aylar('genel_yonetim'), [[11, '5.00'], [12, '5.00']]);
  assert.deepEqual(aylar('gelir'), [[12, '0.00']]);
  assert.deepEqual(aylar('uretim_maliyeti'), []);
});
