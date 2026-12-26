import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { stokUyusmazligiSayisiOkuyucusuKaydet } from './sorun/stok-uyusmazligi.ts';
import { dusenKosuSayisi, testSayisi } from './test-sayisi.ts';

test('Testler sayısı: yalnız bu sürümün başarısız koşuları; stok farkı yalnız yetkisi olana', async () => {
  const kosu = (karar: string, buSurum: boolean | null) => ({ karar, buSurum }) as RobotSonucuCevabi['kosular'][number];
  assert.equal(dusenKosuSayisi({ hal: 'var', calisan: null, kosular: [kosu('kaldi', true), kosu('gecti', true), kosu('kaldi', false), kosu('kaldi', null), kosu('tamamlanmadi', true)] }), 1);
  stokUyusmazligiSayisiOkuyucusuKaydet(() => Promise.resolve(3));
  const db = {} as Db;
  const robot = await testSayisi(db, ['saglik.ayrinti-oku']);
  assert.equal(await testSayisi(db, ['saglik.ayrinti-oku', 'stok.eksi-onayla']), robot + 3);
});
