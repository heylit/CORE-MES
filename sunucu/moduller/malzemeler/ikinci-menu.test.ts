import assert from 'node:assert/strict';
import { test } from 'node:test';
import { islemMi } from '#paylasilan/islemler.ts';
import { SAYFA_YOLLARI, ikinciMenulerinHatalari } from '#paylasilan/sayfalar.ts';
import type { IkinciMenuMaddesi } from '#paylasilan/sayfa-tanimi.ts';
import { MALZEMELER_IKINCI_MENU } from '#paylasilan/sayfalar/malzemeler.ts';

const maddeler = MALZEMELER_IKINCI_MENU.gruplar.flatMap<IkinciMenuMaddesi>((g) => g.maddeler);

test('ikinci menü: geçerli, çerçeveli, kökü malzemeler sayfası; şeritte Katalog, İkame ve alternatifler, Ayarlar (4520 a); yeni kart ve eski adresler gizli madde', () => {
  assert.deepEqual(ikinciMenulerinHatalari([MALZEMELER_IKINCI_MENU], { sayfaYollari: SAYFA_YOLLARI, islemMi }), []);
  assert.equal(MALZEMELER_IKINCI_MENU.cerceveli, true);
  assert.deepEqual(maddeler.map((m) => m.anahtar), ['new', 'toplu', 'cat', 'alternatif', 'mayar', 'tpl', 'arsiv', 'logo', 'kilavuz']);
  assert.deepEqual(maddeler.filter((m) => !m.gizli).map((m) => m.anahtar), ['cat', 'alternatif', 'mayar']);
  assert.equal(maddeler.find((m) => m.yol === MALZEMELER_IKINCI_MENU.kok)?.anahtar, 'cat');
});

test('ikinci menü: salt okuyan yeni malzeme ve toplu ekle maddelerini görmez, yazabilen görür', () => {
  const gorur = (islemler: string[]) => maddeler.filter((m) => islemler.includes(m.islem)).map((m) => m.anahtar);
  assert.deepEqual(gorur(['sayfa.malzemeler']), ['cat', 'alternatif', 'mayar', 'tpl', 'arsiv', 'logo', 'kilavuz']);
  assert.deepEqual(gorur(['sayfa.malzemeler', 'malzemeler.yaz']), ['new', 'toplu', 'cat', 'alternatif', 'mayar', 'tpl', 'arsiv', 'logo', 'kilavuz']);
});
