import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { durumUreticiOrtami, senaryoUret, type Senaryo } from './durum-uretici-ortak.test.ts';

// 5154: paketteki kısa koşu nöbetçidir. Uzun arama ortam değişkenleriyle elle koşulur (TMIV2_STOK_URETICI_ öneki):
// TOHUM ilk tohum, ADET tohum sayısı, KAPALI üretilmeyecek işlemler (virgüllü), KISALT=1 bulguyu en kısa sıraya indirir,
// CIKTI sonuçların yazıldığı dosya, SIRA yeniden koşulacak sıralar (satır başına bir JSON, CIKTI ile aynı biçim).
const ortamdan = (ad: string): string => process.env[`TMIV2_STOK_URETICI_${ad}`] ?? '';
// Nöbet tohumları işlem türlerinin çoğunu iki kanalda ve üç rotada dolaşır; NOBET_KAPALI, düzeltmesi bekleyen hataların (5161-5168) yolunu dışarıda tutar.
const NOBET = [5, 10, 27, 51, 67, 68, 69];
const NOBET_KAPALI = ['kesir', 'dalKolu', 'darFazla'];
test('aynı tohum aynı sırayı verir, kapalı işlem üretilmez', () => {
  assert.deepEqual(senaryoUret(51), senaryoUret(51));
  assert.notDeepEqual(senaryoUret(51), senaryoUret(52));
  for (let t = 1; t <= 50; t += 1) assert.ok(senaryoUret(t, { kapali: ['fazla', 'kesir'] }).islemler.every((i) => i.is !== 'fazla'));
});
describe('5154 stok durum üreteci (gerçek PostgreSQL)', () => {
  const u = durumUreticiOrtami(`stok_durum_uretici_${ortamdan('TOHUM') || '0'}`);
  const nobet = ortamdan('TOHUM') === '';
  const kapali = nobet ? NOBET_KAPALI : ortamdan('KAPALI').split(',').filter(Boolean);
  const siralar: Senaryo[] = ortamdan('SIRA') !== ''
    ? ortamdan('SIRA').split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { senaryo: Senaryo }).senaryo)
    : (nobet ? NOBET : Array.from({ length: Number(ortamdan('ADET') || '10') }, (_, i) => Number(ortamdan('TOHUM')) + i)).map((t) => senaryoUret(t, { kapali }));
  for (const [i, senaryo] of siralar.entries()) test(`sıra ${i + 1}, tohum ${senaryo.tohum}`, async () => {
    let s = senaryo;
    let r = await u.kos(s);
    const tam = r;
    if (r.bulgu && ortamdan('KISALT') === '1') ({ senaryo: s, sonuc: r } = await u.kisalt(s, r.bulgu));
    if (ortamdan('CIKTI') !== '') appendFileSync(ortamdan('CIKTI'), `${JSON.stringify({ tohum: s.tohum, bulgu: r.bulgu, yumusak: tam.yumusak, tamIz: tam.iz, yuvarlama: tam.yuvarlama, senaryo: s, iz: r.iz, sayac: tam.sayac })}\n`);
    assert.equal(r.bulgu, null, `tohum ${s.tohum} ${JSON.stringify(s.kurulum)}\n${r.iz.join('\n')}`);
  });
});
