import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sistemKoduMu } from '#paylasilan/sistem-formlari.ts';
import { dosyaAdiniOku, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { gonderimReddi, onaysizYol, revSirasiReddi, turGecisiReddi, yuklemeKarari, type BelgeDurumu, type KayitliBelge, type YuklenenSatir } from '#paylasilan/sozlesme/yonetim-belgesi-yukleme.ts';
import {
  ILETILER, ayniKitle, belgeGorur, dosyalariYerlestir, gozdenGecirmeGecti, hazirlamaReddi, kitleSadesi, okuyanGenisler, surumGorur, uzantiUyar,
} from './kurallar.ts';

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

test('5680 madde 5, 23: PDF görünen, Word ya da Excel onun düzenlenebilir hâlidir; gelen yalnız kendi türünün yerine geçer; aynı türden iki dosya durmaz', () => {
  const [p, p2, w, x] = [{ ozet: 'p', tur: 'pdf' }, { ozet: 'p2', tur: 'pdf' }, { ozet: 'w', tur: 'docx' }, { ozet: 'x', tur: 'xlsx' }] as const;
  const bos = { dosya: null, asil: null };
  assert.deepEqual(dosyalariYerlestir(bos, []), bos);
  assert.deepEqual(dosyalariYerlestir(bos, [w]), { dosya: w, asil: null });
  assert.deepEqual(dosyalariYerlestir(bos, [w, p]), { dosya: p, asil: w });
  assert.deepEqual(dosyalariYerlestir({ dosya: w, asil: null }, [p]), { dosya: p, asil: w });
  assert.deepEqual(dosyalariYerlestir({ dosya: p, asil: w }, [x]), { dosya: p, asil: x });
  assert.deepEqual(dosyalariYerlestir({ dosya: p, asil: w }, [p2]), { dosya: p2, asil: w });
  assert.deepEqual([dosyalariYerlestir(bos, [p, p2]), dosyalariYerlestir(bos, [w, x])], [null, null]);
  assert.deepEqual([uzantiUyar('ORN.DOCX', 'docx'), uzantiUyar('ORN.pdf', 'docx'), uzantiUyar('ORNpdf', 'pdf')], [true, false, false]);
});

test('5680 madde 15, 16: onaysız yol yalnız formda ve ilk prosedür ile talimattadır; yayımlanmış belge onaylı ve onaysız tür arasında geçmez', () => {
  assert.deepEqual([onaysizYol('form', true), onaysizYol('prosedur', false), onaysizYol('talimat', false), onaysizYol('prosedur', true)], ['form', 'kagittan', 'kagittan', null]);
  for (const t of ['diger', 'liste', 'plan', 'el-kitabi'] as const) assert.equal(onaysizYol(t, false), null, t);
  const gec = (durum: BelgeDurumu, tur: YonetimBelgesiTuru, yeni: YonetimBelgesiTuru, ek: { kagittan?: boolean; geriCevrildi?: boolean } = {}) => turGecisiReddi({ durum, tur, kagittan: false, geriCevrildi: false, ...ek }, yeni);
  assert.deepEqual([gec('yayinda', 'form', 'diger'), gec('kaldirildi', 'plan', 'form')], [ILETILER.turDegismez, ILETILER.turDegismez]);
  assert.deepEqual([gec('taslak', 'plan', 'form'), gec('yayinda', 'plan', 'liste')], [null, null]);
  assert.deepEqual([gec('taslak', 'talimat', 'form', { geriCevrildi: true }), gec('taslak', 'talimat', 'plan', { geriCevrildi: true })], [ILETILER.turGeriCevrildi, null]);
  assert.deepEqual((['el-kitabi', 'liste', 'talimat', 'prosedur'] as const).map((t) => gec('yayinda', 'prosedur', t, { kagittan: true })), [ILETILER.turKagittan, ILETILER.turKagittan, null, null]);
});

test('5680 madde 22: sistem formunun kodu harf ve boşluk farkıyla da tanınır', () => {
  assert.deepEqual(['GKK-01', 'gkk -02', 'KF-08', 'GKK-05', 'GKK01'].map(sistemKoduMu), [true, true, true, false, false]);
});

test('5680: yükleme satırının kararı', () => {
  const g: YuklenenSatir = { tur: 'form', revNo: '02', revTarihi: '2026-12-01', neDegisti: 'x', ozetler: ['yeni'], pdfVar: true, ofisVar: false, geriCevrilmis: false };
  const k: KayitliBelge = { tur: 'form', durum: 'yayinda', yayinda: { revNo: '01', revTarihi: '2026-05-01', turler: ['pdf'] }, acik: null, yayimlanmisOzetler: ['eski'], acikOzetler: [] };
  const karar = (gg: Partial<YuklenenSatir>, kk: Partial<KayitliBelge> | null) => {
    const r = yuklemeKarari({ ...g, ...gg }, kk === null ? null : { ...k, ...kk }, '2026-12-30');
    return r.yap === 'yazma' ? r.neden : r.yap === 'vardi' ? 'vardi' : `${r.yap}:${r.sonuc}`;
  };
  assert.equal(karar({}, null), 'ac:yururluk');
  assert.equal(karar({ neDegisti: null }, null), 'ac:yururluk');
  for (const [tur, sonuc] of [['prosedur', 'kagittan'], ['talimat', 'kagittan'], ['diger', 'onay'], ['rapor', 'onay']] as const) assert.equal(karar({ tur }, null), `ac:${sonuc}`);
  for (const eksik of [{ revNo: null }, { revTarihi: null }, { ozetler: [] }]) assert.equal(karar({ tur: 'prosedur', ...eksik }, null), 'ac:taslak');
  // Geri çevrilmiş kod kâğıttan girmez; eksiği varsa yine taslaktır, form etkilenmez.
  const geri = { geriCevrilmis: true };
  assert.deepEqual([karar({ ...geri, tur: 'prosedur' }, null), karar({ ...geri, tur: 'talimat', revNo: null }, null), karar(geri, null)], ['ac:onay', 'ac:taslak', 'ac:yururluk']);
  assert.equal(karar({ revTarihi: '2026-12-31' }, null), ILETILER.revTarihiGelecek);
  assert.equal(karar({}, {}), 'surum:yururluk');
  // Satırın değil kayıtlı belgenin türü geçer: prosedürün sonraki revizyonu "form" denerek onaysız girmez.
  assert.equal(karar({ tur: 'form' }, { tur: 'prosedur' }), 'surum:onay');
  assert.equal(karar({ ozetler: ['eski'] }, {}), 'vardi');
  assert.equal(karar({ ozetler: ['eski', 'yeni'] }, {}), ILETILER.ayniBelgede);
  assert.match(karar({ revNo: '1', pdfVar: false, ofisVar: true }, {}), /sonraki revizyonla birlikte/);
  assert.match(karar({ revNo: '01' }, {}), /büyük olmalı/);
  assert.equal(karar({ revNo: 'A' }, {}), 'surum:taslak');
  assert.equal(karar({ revTarihi: '2026-04-30' }, {}), 'surum:taslak');
  assert.equal(karar({ revTarihi: '2026-05-01' }, {}), 'surum:yururluk');
  assert.equal(karar({}, { durum: 'kaldirildi' }), ILETILER.numaraKaldirildi);
  assert.equal(karar({}, { acik: { durum: 'onay-bekliyor', dosyaVar: true } }), ILETILER.onayda);
  assert.equal(karar({}, { acik: { durum: 'taslak', dosyaVar: true } }), ILETILER.acikTaslak);
  const ilk = { durum: 'taslak', yayinda: null, yayimlanmisOzetler: [] } as const;
  assert.equal(karar({}, { ...ilk, tur: 'prosedur', acik: { durum: 'taslak', dosyaVar: false } }), 'tamamla:kagittan');
  assert.equal(karar(geri, { ...ilk, tur: 'prosedur', acik: { durum: 'taslak', dosyaVar: false } }), 'tamamla:onay');
  assert.equal(karar({ revNo: null }, { ...ilk, acik: { durum: 'taslak', dosyaVar: false } }), 'tamamla:taslak');
  assert.equal(karar({}, { ...ilk, acik: { durum: 'taslak', dosyaVar: true }, acikOzetler: ['yeni'] }), 'vardi');
});
