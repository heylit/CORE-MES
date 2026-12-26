import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { RobotKosusu } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { ROBOT_SONUCU_DOSYASI, robotSonucu, robotSonucuCoz } from './robot-sonucu.ts';

const [BU, BASKA] = ['a'.repeat(40), 'b'.repeat(40)];
const kosu = (ek: Partial<RobotKosusu> = {}): RobotKosusu =>
  ({ ad: 'robot', commit: BU.slice(0, 7), bitis: '2026-12-25T03:00:00.000Z', karar: 'gecti', gecti: 12, dustu: 0, araSira: 0, denenmedi: 0, biten: 3, beklenen: 3, dusenler: [], dusenAdim: 0, ...ek });
const dosya = (...kosular: RobotKosusu[]): string => JSON.stringify({ surum: 1, kosular });

describe('test robotunun paketle gelen sonucu', () => {
  let kok = '';
  before(async () => { kok = await mkdtemp(join(tmpdir(), 'robot-sonucu-')); });
  after(async () => { await rm(kok, { recursive: true, force: true }); });

  test('dosya yoksa "yok", bozuksa ya da okunamıyorsa "okunamadı"', async () => {
    assert.deepEqual(await robotSonucu(BU, kok), { hal: 'yok', calisan: BU, kosular: [] });
    await writeFile(join(kok, ROBOT_SONUCU_DOSYASI), '{bozuk');
    assert.equal((await robotSonucu(BU, kok)).hal, 'okunamadi');
    await rm(join(kok, ROBOT_SONUCU_DOSYASI));
    await mkdir(join(kok, ROBOT_SONUCU_DOSYASI));
    assert.equal((await robotSonucu(BU, kok)).hal, 'okunamadi');
    await rm(join(kok, ROBOT_SONUCU_DOSYASI), { recursive: true });
  });

  test('K13: başka sürümün koşusu bu sürümün sayılmaz; sürümlerden biri bilinmiyorsa bilinmiyor', async () => {
    await writeFile(join(kok, ROBOT_SONUCU_DOSYASI), dosya(kosu(), kosu({ ad: 'tiklama', commit: BASKA.slice(0, 9) }), kosu({ ad: 'telefon', commit: null })));
    assert.deepEqual((await robotSonucu(BU, kok)).kosular.map((k) => k.buSurum), [true, false, null]);
    assert.deepEqual((await robotSonucu(null, kok)).kosular.map((k) => k.buSurum), [null, null, null]);
  });

  test('T16: hiç denemeyen, düşen ya da yarım koşu "geçti" diyorsa dosya okunmaz', () => {
    assert.ok(robotSonucuCoz(dosya(kosu())));
    for (const ek of [{ gecti: 0 }, { dustu: 1 }, { biten: 2 }, { biten: 0, beklenen: 0 }]) {
      assert.equal(robotSonucuCoz(dosya(kosu(ek))), null, JSON.stringify(ek));
      assert.ok(robotSonucuCoz(dosya(kosu({ ...ek, karar: 'tamamlanmadi' }))), JSON.stringify(ek));
    }
    assert.equal(robotSonucuCoz(JSON.stringify({ surum: 2, kosular: [kosu()] })), null);
    assert.equal(robotSonucuCoz(JSON.stringify({ surum: 1, kosular: [] })), null);
  });
});
