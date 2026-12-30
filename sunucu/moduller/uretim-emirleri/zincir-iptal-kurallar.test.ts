import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ADIMLI_IPTAL_DURUMU, kararBekleyenIptalIhlali, zincirIptalIhlali, zincirListesiAyni } from './kurallar.ts';
import type { ZincirDugumu } from './kurallar.ts';

const d = (id: number, ek: Partial<ZincirDugumu> = {}): ZincirDugumu => ({ id, emirNo: `ORN-UE-${String(id)}`, durum: 'planli', arsiv: false, baslamis: false, ...ek });

describe('3576 zincir iptal kuralları', () => {
  test('başlamamış ağaç geçer; açık kol engel sayılmaz', () => {
    assert.equal(zincirIptalIhlali(d(1), [d(2), d(3, { durum: 'taslak' })]), null);
  });
  test('başlamış alt emirlerin hepsi adlandırılır, sayı yazılır', () => {
    const m = zincirIptalIhlali(d(1), [d(2, { baslamis: true }), d(3), d(4, { durum: 'basladi' })]);
    assert.match(m ?? '', /^2 alt emir başlamış: ORN-UE-2, ORN-UE-4\. /);
    assert.match(m ?? '', /Durdur ve arşive al/);
    assert.match(m ?? '', /geri katılamaz\.$/);
  });
  test('kökün kendi engeli bugünkü metindir ve alt emir engelinden önce gelir', () => {
    assert.equal(zincirIptalIhlali(d(1, { baslamis: true }), [d(2, { baslamis: true })]), ADIMLI_IPTAL_DURUMU);
    assert.equal(zincirIptalIhlali(d(1, { arsiv: true }), []), ADIMLI_IPTAL_DURUMU);
  });
  test('5489: karar bekleyen alt emir adı ve adediyle, başlamış olan kendi cümlesiyle yazılır; kökün bekleyeni önce gelir', () => {
    const b = (karar: number, oneri = 0, imza = 0) => ({ kararBekleyen: { karar, oneri, imza } });
    assert.equal(zincirIptalIhlali(d(1), [d(2), d(3, b(2)), d(4, b(0, 1, 3))]),
      '2 alt emirde hatalı parça sonuç bekliyor: ORN-UE-3 (2 parça kalite kararı), ORN-UE-4 (1 parça rework onayı, 3 parça kurul imzası). Önce kararı tamamlansın, sonra yeniden deneyin.');
    const ikisi = zincirIptalIhlali(d(1), [d(2, { baslamis: true, ...b(5) }), d(3, b(2))]) ?? '';
    assert.match(ikisi, /^1 alt emir başlamış: ORN-UE-2\. .*geri katılamaz\. 1 alt emirde hatalı parça sonuç bekliyor: ORN-UE-3 \(2 parça kalite kararı\)\./);
    assert.match(zincirIptalIhlali(d(1, b(1)), [d(2, { baslamis: true })]) ?? '', /^Bu partinin 1 parçası kalite kararı bekliyor;/);
  });
  test('5489: metin parçanın beklediğini söyler; bekleyen yoksa engel yok', () => {
    assert.equal(kararBekleyenIptalIhlali(undefined), null);
    assert.equal(kararBekleyenIptalIhlali({ karar: 0, oneri: 0, imza: 0 }), null);
    assert.match(kararBekleyenIptalIhlali({ karar: 1, oneri: 2, imza: 3 }) ?? '', /^Bu partinin 1 parçası kalite kararı .*geri alın\. Bu partinin 2 parçası için rework önerisi .*geri çekilsin\. Bu partinin 3 parçasının kararı kurul imzasında; .*geri çekilsin\.$/);
  });
  test('liste eşitliği: sıra önemsiz, fazla, eksik ve yinelenen kimlik eşit değil', () => {
    assert.equal(zincirListesiAyni([3, 2], [2, 3]), true);
    assert.equal(zincirListesiAyni([], []), true);
    assert.equal(zincirListesiAyni([2], [2, 3]), false);
    assert.equal(zincirListesiAyni([2, 3, 4], [2, 3]), false);
    assert.equal(zincirListesiAyni([2, 2], [2, 3]), false);
  });
});
