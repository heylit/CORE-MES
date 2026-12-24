import assert from 'node:assert/strict';
import { test } from 'node:test';
import { durumHesapla, eskidenHucreler, gecisHatasi } from './kurallar.ts';

test('durum son olaydan hesaplanır', () => {
  assert.deepEqual([null, 'gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al'].map((o) => durumHesapla(o as Parameters<typeof durumHesapla>[0])), ['taslak', 'onayda', 'taslak', 'taslak', 'onayli', 'geri_alindi']);
});

test('boş bütçe ve onaydaki bütçe gönderilmez; yalnız onaydaki geri gelir', () => {
  assert.equal(gecisHatasi('taslak', 'gonder', 1), null);
  assert.match(gecisHatasi('taslak', 'gonder', 0)!, /Tutar girilmemiş/);
  assert.match(gecisHatasi('onayda', 'gonder', 5)!, /zaten onayda/);
  for (const d of ['onayli', 'geri_alindi'] as const) {
    assert.match(gecisHatasi(d, 'gonder', 5)!, /Onaylanmış bütçe/);
    assert.match(gecisHatasi(d, 'geri_cek', 5)!, /onayda değil/);
  }
  for (const i of ['geri_cek', 'geri_gonder'] as const) assert.deepEqual([gecisHatasi('onayda', i, 0), gecisHatasi('taslak', i, 0)], [null, 'Bütçe onayda değil.']);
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
