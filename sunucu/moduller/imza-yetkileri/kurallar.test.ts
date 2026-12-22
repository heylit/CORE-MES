import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ImzaRevizyonuOzeti } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { duzenleyebilirMi, herkeseAcikMi, revizyonlariSec } from './kurallar.ts';

const BUGUN = '2026-05-10';
const rev = (no: number, ek: Partial<ImzaRevizyonuOzeti> = {}): ImzaRevizyonuOzeti => ({
  id: no + 100, no, belgeNo: 'ORN-BLG-1', belgeAdi: null, belgeSahibi: null, durum: 'yayinda', kurulKararNo: 'ORN-KRR-1', yururluk: '2026-01-01',
  degisiklikNotu: null, yayimZamani: '2026-01-01T08:00:00+03:00', surum: 1, ...ek,
});

describe('imza yetkileri: hangi revizyon kime görünür (4674)', () => {
  test('revizyon yoksa üçü de null; karar no\'lu ve günü gelmiş en yeni revizyon yürürlüktedir, verilen sıra önemsizdir', () => {
    assert.deepEqual(revizyonlariSec([], BUGUN), { yururlukte: null, bekleyen: null, taslak: null });
    assert.deepEqual(revizyonlariSec([rev(0), rev(2), rev(1)], BUGUN), { yururlukte: 102, bekleyen: null, taslak: null });
  });

  test('karar no\'suz yayın ve yürürlük günü gelmeyen revizyon eskisinin yerine geçmez, bekleyendir; günü bugün olan yürürlüktedir', () => {
    assert.deepEqual(revizyonlariSec([rev(0), rev(1, { kurulKararNo: null, yururluk: null })], BUGUN), { yururlukte: 100, bekleyen: 101, taslak: null });
    assert.deepEqual(revizyonlariSec([rev(0), rev(1, { yururluk: '2026-05-11' })], BUGUN), { yururlukte: 100, bekleyen: 101, taslak: null });
    assert.deepEqual(revizyonlariSec([rev(0), rev(1, { yururluk: BUGUN })], BUGUN), { yururlukte: 101, bekleyen: null, taslak: null });
  });

  test('taslak karar no ve tarih taşısa da yürürlükte ya da bekleyen sayılmaz', () => {
    const taslak = rev(1, { durum: 'taslak', yayimZamani: null });
    assert.deepEqual(revizyonlariSec([rev(0), taslak], BUGUN), { yururlukte: 100, bekleyen: null, taslak: 101 });
    assert.equal(herkeseAcikMi(taslak), false);
    assert.equal(herkeseAcikMi(rev(0, { kurulKararNo: null })), false);
    assert.equal(herkeseAcikMi(rev(0)), true);
  });

  test('düzenleyen yalnız kisiler.rol-yonet taşıyandır', () => {
    assert.equal(duzenleyebilirMi(['sayfa.imza-yetkileri', 'sayfa.onaylar', 'kisiler.oku']), false);
    assert.equal(duzenleyebilirMi(['kisiler.rol-yonet']), true);
  });
});
