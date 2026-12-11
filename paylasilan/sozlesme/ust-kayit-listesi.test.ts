import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilerlemeyeGirer, ustKayitAdetMetni, ustKayitAgaci } from './ust-kayit-listesi.ts';

type S = { id: number; ustKayit?: boolean; parti?: { ustEmirId: number | null; bolunmeSira: number | null; altEmirIdleri: number[]; birlestigiEmirId: number | null } };
const parti = (id: number, ust: number): S => ({ id, ustKayit: false, parti: { ustEmirId: ust, bolunmeSira: 1, altEmirIdleri: [], birlestigiEmirId: null } });
const sira = (l: readonly S[]) => ustKayitAgaci(l).map((r) => `${String(r.emir.id)}:${String(r.derinlik)}`);

describe('4384 emir listesinde üst kayıt gösterimi', () => {
  test('partiler üst kaydın hemen altına gelir (derinlik 1); öbür emirlerin sırası korunur', () => {
    assert.deepEqual(sira([parti(3, 1), { id: 5 }, { id: 1, ustKayit: true }, parti(2, 1)]), ['5:0', '1:0', '2:1', '3:1'], 'partiler açılış sırasıyla');
  });

  test('partiden yeniden dağıtılmış parti iki derin; üstü listede olmayan parti ve üst kayıt olmayan emrin alt emri yerinde kalır', () => {
    assert.deepEqual(sira([{ id: 1, ustKayit: true }, { ...parti(2, 1), ustKayit: true }, parti(4, 2), parti(3, 1)]), ['1:0', '2:1', '4:2', '3:1']);
    assert.deepEqual(sira([parti(7, 99), { id: 8 }, parti(9, 8)]), ['7:0', '8:0', '9:0']);
  });

  test('döngülü veri satır yitirmez, her satır bir kez', () => {
    assert.deepEqual(sira([{ ...parti(1, 2), ustKayit: true }, { ...parti(2, 1), ustKayit: true }]).length, 2);
  });

  test('adet metni yalnız üst kayıtta; özet gelmediyse null; ilerlemeye üst kayıt girmez', () => {
    assert.equal(ustKayitAdetMetni({ ustKayit: true, partiOzeti: { parti: 2, adet: 1396 } }), '2 parti, 1.396 adet');
    assert.equal(ustKayitAdetMetni({ ustKayit: true, partiOzeti: { parti: 2, adet: 10 } }, 'ad'), '2 parti, 10 ad');
    assert.equal(ustKayitAdetMetni({ ustKayit: false, partiOzeti: null }), null);
    assert.equal(ustKayitAdetMetni({ ustKayit: true }), null);
    assert.equal(ustKayitAdetMetni({}), null);
    assert.deepEqual([ilerlemeyeGirer({ ustKayit: true }), ilerlemeyeGirer({ ustKayit: false }), ilerlemeyeGirer({})], [false, true, true]);
  });
});
