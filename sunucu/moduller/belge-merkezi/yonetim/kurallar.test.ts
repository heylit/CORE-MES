import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dosyaAdiniOku } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { ILETILER, almaKarari, ayniKitle, belgeGorur, gonderimReddi, gozdenGecirmeGecti, hazirlamaReddi, kitleSadesi, okuyanGenisler, revSirasiReddi, surumGorur } from './kurallar.ts';

const okur = { roller: [7], hazirlar: false, yayimlar: false };
const acik = { kisitli: false, gorenRoller: [] };

test('4886 madde 2, 23: okuyan yalnız yayımlananı, kısıtlıda yalnız listedeki rol; hazırlayan ve yayımlayan hepsini görür', () => {
  assert.equal(belgeGorur(okur, { ...acik, durum: 'taslak' }), false);
  assert.equal(belgeGorur(okur, { ...acik, durum: 'yayinda' }), true);
  assert.equal(belgeGorur(okur, { ...acik, durum: 'kaldirildi' }), true);
  for (const [gorenRoller, beklenen] of [[[], false], [[8], false], [[8, 7], true]] as const) {
    assert.equal(belgeGorur(okur, { kisitli: true, gorenRoller, durum: 'yayinda' }), beklenen);
  }
  for (const o of [{ ...okur, hazirlar: true }, { ...okur, yayimlar: true }]) {
    assert.equal(belgeGorur(o, { kisitli: true, gorenRoller: [], durum: 'taslak' }), true);
    assert.equal(surumGorur(o, 'onay-bekliyor'), true);
  }
  assert.deepEqual((['taslak', 'onay-bekliyor', 'yayinda', 'eski'] as const).map((d) => surumGorur(okur, d)), [false, false, true, true]);
});

test('4886: rol eklemek ya da kısıtı kaldırmak genişletir; daraltmak genişletmez', () => {
  const kisitli = { kisitli: true, gorenRoller: [1, 2] };
  assert.equal(okuyanGenisler(kisitli, { kisitli: true, gorenRoller: [1, 3] }), true);
  assert.equal(okuyanGenisler(kisitli, { kisitli: false, gorenRoller: [] }), true);
  assert.equal(okuyanGenisler(kisitli, { kisitli: true, gorenRoller: [2] }), false);
  assert.equal(okuyanGenisler(acik, kisitli), false);
});

test('4886 madde 4: revizyon sırası, tarih ve "ne değişti"', () => {
  assert.equal(revSirasiReddi('01', '00'), null);
  assert.match(revSirasiReddi('0', '00') ?? '', /büyük olmalı/);
  assert.match(revSirasiReddi('9', '10') ?? '', /büyük olmalı/);
  assert.equal(revSirasiReddi('A', '03'), null);
  const t = { revNo: '03', revTarihi: '2026-12-01', neDegisti: null };
  assert.equal(gonderimReddi(t, null, '2026-12-01'), null);
  assert.equal(gonderimReddi(t, '02', '2026-12-25')?.alan, 'neDegisti');
  assert.equal(gonderimReddi({ ...t, neDegisti: 'ORN-Madde 4' }, '02', '2026-12-25'), null);
  assert.equal(gonderimReddi({ ...t, revNo: null }, null, '2026-12-25')?.alan, 'revNo');
  assert.equal(gonderimReddi({ ...t, revTarihi: null }, null, '2026-12-25')?.alan, 'revTarihi');
  assert.equal(gonderimReddi(t, null, '2026-11-30')?.ileti, ILETILER.revTarihiGelecek);
});

test('4886: onaydaki taslak ve kaldırılan belge değişmez; gözden geçirme günü geçince söylenir', () => {
  assert.equal(hazirlamaReddi('yayinda', 'taslak'), null);
  assert.equal(hazirlamaReddi('yayinda', 'onay-bekliyor'), ILETILER.onayda);
  assert.equal(hazirlamaReddi('kaldirildi', null), ILETILER.kaldirildi);
  assert.equal(gozdenGecirmeGecti('2026-12-24', 'yayinda', '2026-12-25'), true);
  assert.equal(gozdenGecirmeGecti('2026-12-25', 'yayinda', '2026-12-25'), false);
  assert.equal(gozdenGecirmeGecti('2026-12-24', 'kaldirildi', '2026-12-25'), false);
});

test('4886 madde 5, 21: toplu almada numaranın durduğu yere göre karar', () => {
  assert.deepEqual(almaKarari(false, null), { yap: 'ac' });
  assert.deepEqual(almaKarari(true, null), { yap: 'alma', neden: ILETILER.numaraFormda });
  const d = { durum: 'yayinda', acikVar: false, dosyaVar: false } as const;
  assert.deepEqual(almaKarari(false, d), { yap: 'surum-ekle' });
  assert.deepEqual(almaKarari(false, { ...d, dosyaVar: true, acikVar: true }), { yap: 'vardi' });
  assert.deepEqual(almaKarari(false, { ...d, acikVar: true }), { yap: 'alma', neden: ILETILER.acikTaslak });
  assert.equal(almaKarari(false, { ...d, durum: 'kaldirildi' }).yap, 'alma');
});

test('4886 madde 6: dosya adından numara, ad, tür ve revizyon', () => {
  assert.deepEqual(dosyaAdiniOku('ORN.URT.PR.001 Tezgâh Bakımı Rev 03.pdf'), { numara: 'ORN.URT.PR.001', ad: 'Tezgâh Bakımı', tur: 'prosedur', revNo: '03' });
  assert.deepEqual(dosyaAdiniOku('ORN.KAL.TL.012_Ölçü_Alma.PDF'), { numara: 'ORN.KAL.TL.012', ad: 'Ölçü Alma', tur: 'talimat', revNo: null });
  assert.deepEqual(dosyaAdiniOku('ORN-PL-7.pdf'), { numara: 'ORN-PL-7', ad: 'ORN-PL-7', tur: 'plan', revNo: null });
  assert.equal(dosyaAdiniOku('ORN.XX.001 Deneme.pdf')?.tur, null);
  assert.equal(dosyaAdiniOku('Tezgâh bakım prosedürü.pdf'), null);
});

test('CZ-54 kitle: kısıtlı olmayanda rol tutulmaz, yinelenen rol bir kez yazılır; sıra farkı aynı kitledir', () => {
  assert.deepEqual(kitleSadesi({ kisitli: false, gorenRoller: [3] }), { kisitli: false, gorenRoller: [] });
  assert.deepEqual(kitleSadesi({ kisitli: true, gorenRoller: [3, 2, 3] }), { kisitli: true, gorenRoller: [3, 2] });
  assert.equal(ayniKitle({ kisitli: true, gorenRoller: [2, 3] }, { kisitli: true, gorenRoller: [3, 2] }), true);
  assert.equal(ayniKitle({ kisitli: true, gorenRoller: [2] }, { kisitli: true, gorenRoller: [3] }), false);
  // Rol eklemek de çıkarmak da değişikliktir.
  assert.equal(ayniKitle({ kisitli: true, gorenRoller: [1] }, { kisitli: true, gorenRoller: [1, 2] }), false);
  assert.equal(ayniKitle({ kisitli: true, gorenRoller: [1, 2] }, { kisitli: true, gorenRoller: [1] }), false);
  assert.equal(ayniKitle({ kisitli: true, gorenRoller: [] }, { kisitli: false, gorenRoller: [] }), false);
});
