import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SESSIZLIK_SINIRI_MS, UzakBekciIzi } from './uzak-bekci.ts';

const BEKCI = 'TMIV2-Uzak-Bekci';
const T0 = Date.UTC(2099, 0, 5, 8);

function izle(adres: string) {
  let simdi = T0;
  const iz = new UzakBekciIzi(() => simdi, () => adres);
  return { iz, ilerle: (ms: number) => { simdi += ms; } };
}

test('yalnız ayardaki adresten gelen bekçi yoklaması sayılır; aynı bilgisayardaki ekran sayılmaz', () => {
  const { iz } = izle('10.0.0.7');
  iz.yoklandi('10.0.0.8', BEKCI);
  iz.yoklandi('10.0.0.7', 'Mozilla/5.0');
  iz.yoklandi('10.0.0.7', null);
  assert.deepEqual(iz.oku(), { durum: 'bilinmiyor', son: null });
  iz.yoklandi('::ffff:10.0.0.7', BEKCI);
  assert.deepEqual(iz.oku(), { durum: 'yokluyor', son: new Date(T0).toISOString() });
});

test('2 saat ses gelmezse susmuştur; yeni açılan sunucu henüz bilmez', () => {
  const { iz, ilerle } = izle('10.0.0.7');
  ilerle(SESSIZLIK_SINIRI_MS - 1);
  assert.equal(iz.oku().durum, 'bilinmiyor');
  ilerle(1);
  assert.deepEqual(iz.oku(), { durum: 'sustu', son: null });
  iz.yoklandi('10.0.0.7', BEKCI);
  const son = iz.oku().son;
  ilerle(SESSIZLIK_SINIRI_MS);
  assert.deepEqual(iz.oku(), { durum: 'sustu', son });
});

test('adres boşsa kurulu değil, kurum içi IPv4 değilse ayar hatalı', () => {
  assert.equal(izle('').iz.oku().durum, 'kurulu-degil');
  for (const a of ['203.0.113.5', 'bilgisayar-2', '10.0.0']) assert.equal(izle(a).iz.oku().durum, 'ayar-hatali', a);
});
