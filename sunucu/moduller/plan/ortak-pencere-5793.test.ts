import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { TESIS_SAAT_DILIMI } from '#paylasilan/zaman.ts';
import { motorKodu } from './plan-motoru.ts';

// 5793: aynı düzendeki tezgâhların penceresi bir kez hesaplanır ve derlemeler arasında saklanır. Paylaşım sonucu değiştirmemelidir:
// aynı motorda art arda derlenen her durum, yeni açılmış motordaki sonucu verir. Veriler uydurmadır.
interface Makine { sw: number[][]; rw: number[][]; sblok: number[][]; smask: number[]; rmask: number[] }
type Derle = (degisen: Record<string, unknown>, D?: Record<string, unknown>) => Record<string, Makine>;
const HER_GUN = Object.fromEntries(['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'].map((g) => [g, ['V', 'A']]));
const D0 = {
  meta: { ad: 'Ornek', baslangic: '2026-10-19' }, tatiller: [], urunler: [], malzemeler: [], personel: [], siparisler: [], satinalma: [], ayarlar: {},
  vardiyalar: [{ id: 'V', ad: 'G', bas: '08:00', bit: '16:00', molalar: [{ bas: '12:00', bit: '12:30' }] }, { id: 'A', ad: 'A', bas: '16:00', bit: '23:00', molalar: [] }], calismaGunleri: HER_GUN,
  tezgahlar: [...['1', '2', '3'].map((id) => ({ id, ad: id, grup: '10', vardiyalar: ['V'] })), { id: '4', ad: '4', grup: '10', vardiyalar: ['V'], isiksiz: true }, { id: '5', ad: '5', grup: '10', vardiyalar: ['V', 'A'] }],
};
function motor(): Derle {
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(motorKodu(), b, { filename: 'plan-motoru.js' });
  return (degisen, D = {}) => {
    b['durum'] = { D: { ...D0, ...D }, down: [], ekMesai: [], locks: {}, gercek: {}, w: {}, ...degisen };
    return JSON.parse(vm.runInContext(`JSON.stringify(compile(stHazirla({ ...durum, w: { ...W0, ...(durum.w || {}) } })).M, (k, v) => (ArrayBuffer.isView(v) ? [...v] : v))`, b) as string) as Record<string, Makine>;
  };
}
const DURUMLAR: [string, Parameters<Derle>][] = [
  ['duruş yok', [{}]],
  ['tek tezgâh duruşta', [{ down: [{ m: '2', from: 9, to: 11 }] }]],
  ['tek tezgâhta ek mesai', [{ ekMesai: [{ m: '3', gun: 1, vardiya: 'A' }] }]],
  ['vardiya saati değişti', [{}, { vardiyalar: [{ ...D0.vardiyalar[0], bas: '10:00' }, D0.vardiyalar[1]] }]],
  ['bir gün tatil', [{}, { tatiller: ['2026-10-20'] }]],
  ['başa dönüş', [{}]],
];

test('pencereler paylaşılınca her tezgâhın takvimi yeni motordakiyle aynı kalır (5793)', () => {
  const surekli = motor(), sonuc = DURUMLAR.map(([ad, d]) => { const M = surekli(...d); assert.deepEqual(M, motor()(...d), ad); return M; });
  assert.ok(sonuc[0]!['1']!.sw.length > 0);
  // Duruş ve ek mesai yalnız kendi tezgâhının penceresini değiştirir.
  assert.deepEqual(sonuc[1]!['1'], sonuc[0]!['1']);
  assert.notDeepEqual(sonuc[1]!['2']!.sw, sonuc[0]!['2']!.sw);
  assert.notDeepEqual(sonuc[2]!['3']!.sw, sonuc[0]!['3']!.sw);
  assert.notDeepEqual(sonuc[3]!['1']!.sw, sonuc[0]!['1']!.sw);
  assert.notDeepEqual(sonuc[4]!['1']!.sw, sonuc[0]!['1']!.sw);
});

test('bir tezgâhın penceresini değiştirmek aynı düzendeki tezgâhı değiştirmez (5793)', () => {
  const b = vm.createContext({ GIRDI_SAAT_DILIMI: TESIS_SAAT_DILIMI }); b['self'] = b;
  vm.runInContext(motorKodu(), b, { filename: 'plan-motoru.js' });
  b['durum'] = { D: D0, down: [], ekMesai: [], locks: {}, gercek: {}, w: {} };
  const r = vm.runInContext(`(()=>{const c=()=>compile(stHazirla({ ...durum, w: { ...W0 } })).M,a=c(),once=a['2'].sw[0][0];a['1'].sw[0][0]=-5;a['1'].smask.fill(9);const s=c();return [once,a['2'].sw[0][0],s['1'].sw[0][0],a['2'].smask.includes(9),s['1'].smask.includes(9)];})()`, b) as unknown[];
  assert.deepEqual([...r], [r[0], r[0], r[0], false, false]);
});
