import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ELLE_BITMIS_ADIM, ELLE_BOS, ELLE_FASON, ELLE_HURDA_NEDENI, ELLE_ISTASYONSUZ, ELLE_NEDEN_FAZLA, ELLE_SURE_UZUN, ELLE_ZAMAN_ESKI,
  ELLE_ZAMAN_ILERI, ELLE_ZAMAN_SIRASI, elleAdetIhlali, elleAdimIhlali, elleAsimIletisi, elleGirenAsimi, elleZamanlari,
  DUZELT_DUZELTME, DUZELT_EMIR, DUZELT_GECMIS, DUZELT_KALITE, DUZELT_KAYNAKSIZ, DUZELT_SMARTES, DUZELT_SONRAKI, DUZELT_TUR, DUZELT_YETKI,
  baslamaGunluMu, elleDuzeltmeIhlali, elleDuzeltmeYetkiIhlali, hammaddeOnceIhlali, sonrakiAsimIhlali,
} from './elle-hareket-kurallar.ts';

const SIMDI = Date.parse('2026-10-20T12:00:00Z');
const SAAT = 3_600_000;
const iso = (ms: number): string => new Date(ms).toISOString();

// SIMDI tesiste 2026-10-20 15:00 (UTC+3); gün başı 2026-10-19T21:00Z.
const GUN_BASI = Date.parse('2026-10-19T21:00:00Z');
const z = (b: string | null, s2: string | null) => elleZamanlari(SIMDI, b, s2);

test('4275 zaman: iki saatli giriş aralık, sayım bitişte, başlama başlangıçta; sıra, ileri, 31 gün, 7 gün sınırları', () => {
  assert.deepEqual(z(iso(SIMDI - 2 * SAAT), iso(SIMDI - SAAT)), { sayim: SIMDI - SAAT, baslama: SIMDI - 2 * SAAT, aralik: { bas: SIMDI - 2 * SAAT, bit: SIMDI - SAAT } });
  assert.equal('ileti' in z(iso(SIMDI - SAAT), iso(SIMDI)), false, 'bitiş şu an olabilir');
  assert.deepEqual(z(iso(SIMDI - SAAT), iso(SIMDI - SAAT)), { ileti: ELLE_ZAMAN_SIRASI, alan: 'bitis' });
  assert.deepEqual(z(iso(SIMDI - SAAT), iso(SIMDI + 1000)), { ileti: ELLE_ZAMAN_ILERI, alan: 'bitis' });
  assert.deepEqual(z(iso(SIMDI + 1000), null), { ileti: ELLE_ZAMAN_ILERI, alan: 'baslangic' });
  assert.equal('ileti' in z(iso(SIMDI - 31 * 24 * SAAT), iso(SIMDI - 30 * 24 * SAAT)), false);
  assert.deepEqual(z(iso(SIMDI - 31 * 24 * SAAT - 1000), iso(SIMDI - 30 * 24 * SAAT)), { ileti: ELLE_ZAMAN_ESKI, alan: 'baslangic' });
  assert.deepEqual(z(null, iso(SIMDI - 31 * 24 * SAAT - 1000)), { ileti: ELLE_ZAMAN_ESKI, alan: 'bitis' });
  assert.equal('ileti' in z(iso(SIMDI - 8 * 24 * SAAT), iso(SIMDI - 24 * SAAT)), false, 'tam 7 gün');
  assert.deepEqual(z(iso(SIMDI - 8 * 24 * SAAT), iso(SIMDI - 24 * SAAT + 1000)), { ileti: ELLE_SURE_UZUN, alan: 'bitis' });
});

test('4275 zaman: saatsiz giriş anına, yalnız tarihli bitiş gün sonuna (bugünse giriş anına), tarihli başlangıç gün başına; tek saatli aralıksız', () => {
  assert.deepEqual(z(null, null), { sayim: SIMDI, baslama: SIMDI, aralik: null }, 'ikisi de boş: giriş anı');
  assert.deepEqual(z(null, '2026-10-19'), { sayim: GUN_BASI - 1, baslama: GUN_BASI - 1, aralik: null }, 'dün: dünün sonu');
  assert.deepEqual(z(null, '2026-10-20'), { sayim: SIMDI, baslama: SIMDI, aralik: null }, 'bugün: giriş anı');
  assert.deepEqual(z('2026-10-20', null), { sayim: SIMDI, baslama: GUN_BASI, aralik: null }, 'tarihli başlangıç günün başı, sayım giriş anı');
  assert.deepEqual(z('2026-10-18', '2026-10-19'), { sayim: GUN_BASI - 1, baslama: GUN_BASI - 48 * SAAT, aralik: null });
  assert.deepEqual(z(iso(SIMDI - 3 * SAAT), null), { sayim: SIMDI - 3 * SAAT, baslama: SIMDI - 3 * SAAT, aralik: null }, 'bitiş boş, saatli başlangıç: başlangıç anı');
  assert.deepEqual(z(null, iso(SIMDI - SAAT)), { sayim: SIMDI - SAAT, baslama: SIMDI - SAAT, aralik: null });
  assert.deepEqual(z(iso(SIMDI - 2 * SAAT), '2026-10-19'), { ileti: ELLE_ZAMAN_SIRASI, alan: 'bitis' }, 'başlangıç bitiş gününden sonra');
  assert.deepEqual(z('2026-10-21', null), { ileti: ELLE_ZAMAN_ILERI, alan: 'baslangic' }, 'yarın');
  assert.deepEqual(z(null, '2026-10-21'), { ileti: ELLE_ZAMAN_ILERI, alan: 'bitis' });
});

test('4275 giren aşımı iletisi kalanı söyler', () => {
  assert.match(elleGirenAsimi(60), /en çok 60 adet/);
  assert.match(elleGirenAsimi(0), /tamamı sayılmış/);
});

test('adet: boş giriş, nedensiz hurda ve hurdasız neden reddedilir', () => {
  assert.equal(elleAdetIhlali({ saglam: 5, hurda: 0, hurdaNedeniId: null }), null);
  assert.equal(elleAdetIhlali({ saglam: 0, hurda: 2, hurdaNedeniId: 3 }), null);
  assert.deepEqual(elleAdetIhlali({ saglam: 0, hurda: 0, hurdaNedeniId: null }), { ileti: ELLE_BOS, alan: 'saglam' });
  assert.deepEqual(elleAdetIhlali({ saglam: 1, hurda: 2, hurdaNedeniId: null }), { ileti: ELLE_HURDA_NEDENI, alan: 'hurdaNedeniId' });
  assert.deepEqual(elleAdetIhlali({ saglam: 1, hurda: 0, hurdaNedeniId: 3 }), { ileti: ELLE_NEDEN_FAZLA, alan: 'hurdaNedeniId' });
});

test('adım: başlamamış ya da çalışan, istasyonlu, fason olmayan adıma giriş', () => {
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: false, istasyonId: 1 }), null);
  assert.equal(elleAdimIhlali({ durum: 'calisiyor', fason: false, istasyonId: 1 }), null, '4275: çalışan adıma giriş');
  assert.equal(elleAdimIhlali({ durum: 'tamam', fason: false, istasyonId: 1 }), ELLE_BITMIS_ADIM);
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: true, istasyonId: null }), ELLE_FASON);
  assert.equal(elleAdimIhlali({ durum: 'bekliyor', fason: false, istasyonId: null }), ELLE_ISTASYONSUZ);
});

test('düzelt: yalnız elle ya da terminal kaynaklı, adımlı, olağan sağlam/hurda satırı; karar bekleyen ve kalite adımı reddedilir', () => {
  const s = { tur: 'saglam', duzeltme: false, kaynak: 'elle', kaliteAdimi: false, isEmriId: 3 };
  const acik = { durum: 'bitti', arsiv: false };
  assert.equal(elleDuzeltmeIhlali(s, acik), null);
  assert.equal(elleDuzeltmeIhlali({ ...s, tur: 'hurda', kaynak: 'terminal' }, acik), null);
  assert.equal(elleDuzeltmeIhlali({ ...s, tur: 'karar_bekliyor' }, acik), DUZELT_TUR);
  assert.equal(elleDuzeltmeIhlali({ ...s, duzeltme: true }, acik), DUZELT_DUZELTME);
  assert.equal(elleDuzeltmeIhlali({ ...s, kaliteAdimi: true }, acik), DUZELT_KALITE);
  assert.equal(elleDuzeltmeIhlali({ ...s, kaynak: 'smartes' }, acik), DUZELT_SMARTES);
  assert.equal(elleDuzeltmeIhlali({ ...s, kaynak: 'gecmis' }, acik), DUZELT_GECMIS);
  assert.equal(elleDuzeltmeIhlali({ ...s, kaynak: null }, acik), DUZELT_KAYNAKSIZ);
  assert.equal(elleDuzeltmeIhlali({ ...s, isEmriId: null }, acik), DUZELT_KAYNAKSIZ);
  assert.equal(elleDuzeltmeIhlali(s, { durum: 'iptal', arsiv: false }), DUZELT_EMIR);
  assert.equal(elleDuzeltmeIhlali(s, { durum: 'bitti', arsiv: true }), DUZELT_EMIR);
});

test('düzelt yetkisi: terminal satırı sayım düzeltme ister, elle satırı istemez; sonraki adım aşımı yalnız artarsa', () => {
  assert.equal(elleDuzeltmeYetkiIhlali('terminal', false), DUZELT_YETKI);
  assert.equal(elleDuzeltmeYetkiIhlali('terminal', true), null);
  assert.equal(elleDuzeltmeYetkiIhlali('elle', false), null);
  assert.equal(sonrakiAsimIhlali(new Map([[1, 0]]), new Map([[1, 0]])), null);
  assert.equal(sonrakiAsimIhlali(new Map([[1, 2]]), new Map([[1, 2]])), null, 'eski veride var olan aşım düzeltmeyi durdurmaz');
  assert.equal(sonrakiAsimIhlali(new Map([[1, 2]]), new Map([[1, 3]])), DUZELT_SONRAKI);
  assert.equal(sonrakiAsimIhlali(new Map(), new Map([[1, 1]])), DUZELT_SONRAKI);
});

test('4394 madde 3: adıma hiç parça girmemişse ileti önceki adımı söyler; parça girmişse aşım iletisi', () => {
  assert.equal(elleAsimIletisi(0, 0, 20), 'Önceki adım (OP 20) henüz parça vermedi; önce onu girin.');
  assert.equal(elleAsimIletisi(0, 0, null), 'Önceki adım henüz parça vermedi; önce onu girin.');
  assert.equal(elleAsimIletisi(30, 10, 20), elleGirenAsimi(20));
  assert.equal(elleAsimIletisi(30, 30, 20), elleGirenAsimi(0));
});

test('4924 D3: hammadde sorusu en erken mal kabule, tüketilen sonraki partide en geç gelene bakar', () => {
  const p = (lotNo: string, malKabulZamani: string, tuketildi = false) => ({ lotNo, malKabulZamani, tuketildi });
  const lot = (zaman: { baslangic: string | null; bitis: string | null }, ...g: ReturnType<typeof p>[]) => /parti (\S+)\)/.exec(hammaddeOnceIhlali(zaman, g) ?? '')?.[1] ?? null;
  const [a, b, c] = [p('A', '2026-10-18T07:00:00Z'), p('B', '2026-10-19T07:00:00Z', true), p('C', '2026-10-20T07:00:00Z', true)];
  const bitis = (z2: string) => ({ baslangic: null, bitis: z2 });
  assert.equal(lot(bitis('2026-10-18T12:00:00+03:00'), a), null);
  assert.equal(lot(bitis('2026-10-18T12:00:00+03:00'), c, a, b), 'C', 'tüketilenlerin en geç geleni');
  assert.equal(lot(bitis('2026-10-19T12:00:00+03:00'), a, b), null, 'tüketilen parti önce gelmiş');
  assert.equal(lot(bitis('2026-10-18T12:00:00+03:00'), a, { ...b, tuketildi: false }), null, 'tüketilmeyen sonraki parti');
  assert.equal(lot(bitis('2026-10-17T12:00:00+03:00'), { ...b, tuketildi: false }, a), 'A', 'en erken mal kabul');
  assert.equal(lot({ baslangic: '2026-10-18T09:59:59+03:00', bitis: '2026-10-20T12:00:00+03:00' }, a), 'A', 'başlangıç esas');
  assert.equal(lot(bitis('2026-10-18T10:00:00+03:00'), a), null, 'eşit an');
  assert.equal(lot({ baslangic: null, bitis: null }, a), null);
  assert.equal(lot(bitis('2026-10-17T12:00:00+03:00')), null, 'mal kabullü parti yok');
  // Tesis günü: UTC'de 18'i, tesiste 19'u.
  const gece = p('G', '2026-10-18T21:30:00Z');
  assert.equal(lot(bitis('2026-10-18'), gece), 'G');
  assert.equal(lot(bitis('2026-10-19'), gece), null);
});

test('4924 D3: başlamayı günüyle yazılmış giriş verdiyse saati bilinmez', () => {
  const bas = iso(GUN_BASI);
  assert.equal(baslamaGunluMu(bas, [{ baslangicGun: '2026-10-20', an: null }]), true);
  assert.equal(baslamaGunluMu(bas, [{ baslangicGun: '2026-10-19', an: bas }]), false, 'başlangıç günü varken kayıt anına bakılmaz');
  assert.equal(baslamaGunluMu(bas, [{ baslangicGun: null, an: bas }]), true);
  assert.equal(baslamaGunluMu(bas, [{ baslangicGun: null, an: iso(GUN_BASI + 1) }, { baslangicGun: null, an: null }]), false);
  assert.equal(baslamaGunluMu(null, [{ baslangicGun: null, an: null }]), false);
});
