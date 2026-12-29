import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artanlar, duzelenler, sayfaKusurlari, yeniKusurlar } from './kurallar.ts';
import type { Taban } from './kurallar.ts';
import { SAYFALAR, olculecekSayfalar } from './sayfalar.ts';

const bos: Taban = { kusurlar: [], kucuk: {}, dokunus: {} };
const temiz = { tasma: 0, ustUste: [], asili: [], seritAltinda: 0, kucuk: 0 };

test('taşma, üst üste düğme, asılı düğme ve kaydırmadan görünmeyen sayaç ayrı ayrı kırmızıdır; bir piksel yuvarlama taşma sayılmaz', () => {
  assert.deepEqual(sayfaKusurlari('dik-360 /stok', { ...temiz, tasma: 1 }), []);
  const b = sayfaKusurlari('yan-740 say', { tasma: 12, ustUste: ['Saat / Mesaj'], asili: ['Kabul et'], seritAltinda: 0, kucuk: 3 }, ['iyi parça sayısı']);
  assert.deepEqual(b.map((x) => x.anahtar), ['tasma|yan-740 say', 'ust-uste|yan-740 say|Saat / Mesaj', 'asili|yan-740 say|Kabul et', 'gorunmez|yan-740 say|iyi parça sayısı']);
  assert.ok(b.every((x) => x.tur === 'kirmizi'));
});

test('widget şeridinin altındaki öğe kaydırınca açılıyorsa sayısıyla sarı, açılmıyorsa kırmızıdır', () => {
  assert.deepEqual(sayfaKusurlari('a', { ...temiz, seritAltinda: 3 }), [{ anahtar: 'serit|a', tur: 'sari', ileti: 'widget şeridi 3 öğenin üstünde, kaydırınca açılıyor' }]);
  assert.deepEqual(sayfaKusurlari('a', { ...temiz, asili: ['Widget şeridi > Miktar'], seritAltinda: 1 }).map((x) => x.tur), ['kirmizi', 'sari']);
});

test('küçük hedef ve dokunuş sayısı yalnız tabandan artınca ve yalnız sarı bildirilir', () => {
  const t: Taban = { ...bos, kucuk: { a: 4 }, dokunus: { a: 6 } };
  assert.deepEqual(artanlar('kucuk', 'a', 4, t), []);
  assert.equal(artanlar('kucuk', 'yeni', 9, t)[0]?.ileti, '40 pikselden küçük dokunma hedefi 0 iken 9');
  assert.deepEqual(artanlar('dokunus', 'a', 7, t), [{ anahtar: 'dokunus|a', tur: 'sari', ileti: 'işi bitiren dokunuş 6 iken 7' }]);
});

test('tabandaki kusur bildirilmez; düzelen yalnız o yer ölçüldüyse listelenir', () => {
  const t: Taban = { ...bos, kusurlar: ['tasma|a', 'tasma|b', 'asili|olculmedi|Kaydet'] };
  const bulunan = [...sayfaKusurlari('a', { ...temiz, tasma: 9 }), ...sayfaKusurlari('c', { ...temiz, tasma: 9 })];
  assert.deepEqual(yeniKusurlar(bulunan, t).map((x) => x.anahtar), ['tasma|c']);
  assert.deepEqual(duzelenler(bulunan, new Set(['a', 'b', 'c']), t), ['tasma|b']);
});

test('bilgisayar sayfası telefonda ölçülmez, tablette ölçülür', () => {
  const operator = SAYFALAR.find((s) => s.hesap === 'ornek.operator1');
  assert.ok(operator);
  assert.equal(olculecekSayfalar('dik-360', operator).includes('/arkon'), false);
  assert.equal(olculecekSayfalar('tablet-yan', operator).includes('/arkon'), true);
});
