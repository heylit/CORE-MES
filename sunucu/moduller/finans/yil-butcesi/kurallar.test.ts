import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALIM_KALEMLERI } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiDurumu, YilButcesiOlayi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { durumHesapla, eskidenHucreler, eskiTutarKapaliYil, gecisHatasi, type GecisDurumu } from './kurallar.ts';

test('durum son olaydan hesaplanır', () => {
  assert.deepEqual([null, 'gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al'].map((o) => durumHesapla(o as Parameters<typeof durumHesapla>[0])), ['taslak', 'onayda', 'taslak', 'taslak', 'onayli', 'geri_alindi']);
});

const gecis = (durum: YilButcesiDurumu, islem: YilButcesiOlayi, ek: Partial<GecisDurumu> = {}) => gecisHatasi({ durum, yil: 2027, bugununYili: 2027, hucreSayisi: 1, sonrakiSurum: null, ...ek }, islem);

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
  for (const d of ['taslak', 'onayda', 'geri_alindi'] as const) assert.equal(gecis(d, 'onay_geri_al'), 'Bütçe onaylı değil.');
  assert.deepEqual([2026, 2027, 2028].map((y) => gecis('onayli', 'onay_geri_al', { bugununYili: y })), [null, null, '2027 bitti; bitmiş yılın onayı geri alınmaz.']);
  assert.deepEqual([2026, 2027, 2028].map((y) => gecis('onayda', 'onayla', { bugununYili: y })), [null, null, '2027 bitti; bitmiş yılın bütçesi onaylanmaz.']);
  assert.deepEqual((['taslak', 'onayda', 'onayli', 'geri_alindi'] as const).map((d) => gecis('onayli', 'onay_geri_al', { sonrakiSurum: d }) === null), [false, false, false, true]);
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
