import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TelafiKipi } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import { sayimdanDus, telafiAyir, telafiKapat, type AcikTelafi } from './telafi-kurallar.ts';

const t = (id: number, adet: number, kip: TelafiKipi = 'gelecek', ek: Partial<AcikTelafi> = {}): AcikTelafi => ({ id, adet, kapanan: 0, kip, isaretli: false, ...ek });

describe('4770 D4 telafi kuralları', () => {
  test('aynı yöndeki açık telafiler eskiden yeniye kapanır; kapanmış ve ters yöndeki atlanır', () => {
    const l = [t(1, 5, 'gelecek', { kapanan: 5 }), t(2, -4), t(3, 6, 'gelecek', { kapanan: 2 }), t(4, 10)];
    assert.deepEqual(telafiKapat(l, 7), { paylar: [{ telafiId: 3, adet: 4 }, { telafiId: 4, adet: 3 }], kalan: 0 });
    assert.deepEqual(telafiKapat(l, 20), { paylar: [{ telafiId: 3, adet: 4 }, { telafiId: 4, adet: 10 }], kalan: 6 });
    assert.deepEqual(telafiKapat(l, -9), { paylar: [{ telafiId: 2, adet: -4 }], kalan: -5 });
  });

  test('SmartES\'in saydığına yaklaşan kısım telafi değildir; ters değişiklik önce "sonra girilecek" telafiyi geri alır', () => {
    assert.deepEqual(telafiAyir(10, 0, []), { geriAlinan: [], yeni: 10 });
    assert.deepEqual(telafiAyir(10, 8, []), { geriAlinan: [], yeni: 2 });
    assert.deepEqual(telafiAyir(5, 8, []), { geriAlinan: [], yeni: 0 });
    assert.deepEqual(telafiAyir(-10, -4, []), { geriAlinan: [], yeni: -6 }, 'CORE fazlaysa azaltma da yaklaşmadır');
    assert.deepEqual(telafiAyir(5, -4, []), { geriAlinan: [], yeni: 5 }, 'uzaklaşan değişikliğin tamamı telafidir');
    assert.deepEqual(telafiAyir(-12, 0, [t(1, 6, 'kalici'), t(2, 4)]), { geriAlinan: [{ telafiId: 2, adet: 4 }, { telafiId: 1, adet: 6 }], yeni: -2 });
    assert.deepEqual(telafiAyir(-3, 0, [t(1, 6)]), { geriAlinan: [{ telafiId: 1, adet: 3 }], yeni: 0 });
  });

  test('yeni sayım: beklenen telafi düşülür; girilmeyecek denen yalnız geleni aşan kadar kapanır, aşmıyorsa ilk sayım işaretlenir', () => {
    const asmaz = () => 0;
    assert.deepEqual(sayimdanDus(5, [t(1, 10)], asmaz), { paylar: [{ telafiId: 1, adet: 5 }], yazilacak: 0, fazla: 0, isaretlenen: [] });
    assert.deepEqual(sayimdanDus(15, [t(1, 10)], asmaz), { paylar: [{ telafiId: 1, adet: 10 }], yazilacak: 5, fazla: 0, isaretlenen: [] });
    assert.deepEqual(sayimdanDus(-5, [t(1, 10)], asmaz), { paylar: [], yazilacak: -5, fazla: 0, isaretlenen: [] });
    assert.deepEqual(sayimdanDus(8, [t(1, 10, 'kalici')], () => 3), { paylar: [{ telafiId: 1, adet: 3 }], yazilacak: 5, fazla: 3, isaretlenen: [1] });
    assert.deepEqual(sayimdanDus(8, [t(1, 10, 'kalici')], () => 20), { paylar: [{ telafiId: 1, adet: 8 }], yazilacak: 0, fazla: 8, isaretlenen: [] });
    assert.deepEqual(sayimdanDus(8, [t(1, 2, 'kalici')], () => 5), { paylar: [{ telafiId: 1, adet: 2 }], yazilacak: 6, fazla: 2, isaretlenen: [1] }, 'telafinin karşılamadığı aşım yazılır, sayımın kendi denetimi karar verir');
    assert.deepEqual(sayimdanDus(8, [t(1, 10, 'kalici', { isaretli: true })], asmaz).isaretlenen, []);
    assert.deepEqual(sayimdanDus(8, [t(1, -5, 'kalici')], () => 3), { paylar: [], yazilacak: 8, fazla: 0, isaretlenen: [] }, 'ters yöndeki telafi sayıma karışmaz');
    assert.deepEqual(sayimdanDus(-5, [t(1, -5, 'kalici')], () => 3), { paylar: [], yazilacak: -5, fazla: 0, isaretlenen: [1] });
    assert.deepEqual(sayimdanDus(12, [t(1, 4), t(2, 10, 'kalici')], (kalan) => kalan - 6), { paylar: [{ telafiId: 1, adet: 4 }, { telafiId: 2, adet: 2 }], yazilacak: 6, fazla: 2, isaretlenen: [2] });
  });
});
