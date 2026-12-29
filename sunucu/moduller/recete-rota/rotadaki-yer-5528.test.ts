import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirleriCevir, rotadakiYerleriYaz, type EmirKaydi } from './kurallar.ts';

// 5528: emrin adımının yeri, açıldığı revizyondaki yeridir; "Rotayı güncelle"den kalan adım yeri kaydırmaz. Veriler uydurmadır.
type Adim = EmirKaydi['isEmirleri'][number];
const adim = (id: number, sira: number, opNo: number, durum: Adim['durum'], ek: Partial<Adim> = {}): Adim => ({
  id, sira, opNo, durum, saglamAdet: null, canliAdet: null, ad: `OP ${String(opNo)}`, operasyonTipiId: 3, istasyonId: 10, ayarSuresiDk: '0', birimSureDk: '1', ...ek,
});
const emir = (isEmirleri: Adim[], revizyon: number | null = 7): EmirKaydi => ({
  id: 1, emirNo: 'E-1', malzemeNo: 50, adet: 4, baslangic: null, teslim: null, oncelik: 1, aciklama: null, kaynakRotaRevizyonId: revizyon,
  durum: 'planli', emirTuru: 'normal', acilma: '2026-10-19T05:00:00.000Z', bitis: null, ustEmirId: null, bolunmeSira: null,
  birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri,
});
// Revizyon 7: operasyon 102 (OP 10), 103 (OP 20). Emirde OP 10 = 101 bitmiş ve revizyonda yok.
const REVIZYONLAR = new Map([[7, new Map([[10, 102], [20, 103]])]]);
const ADIMLAR = [adim(1, 1, 10, 'calisiyor'), adim(2, 2, 20, 'calisiyor'), adim(3, 3, 30, 'bekliyor')];

test('yer operasyon kimliğiyle bulunur; revizyonda olmayan adımın yeri yoktur, durumu başka adıma yazılmaz', () => {
  const [e] = rotadakiYerleriYaz([emir(ADIMLAR)], REVIZYONLAR, new Map([[1, 101], [2, 102], [3, 103]]));
  assert.deepEqual(e!.isEmirleri.map((i) => i.rotadakiYer), [null, 1, 2]);
  assert.deepEqual(emirleriCevir([e!]).opStatus, { '1|root|1': 'calisiyor' });
});
test('kimliği olmayan eski iş emri numarayla bulunur; ek adıma yer yazılmaz', () => {
  const [e] = rotadakiYerleriYaz([emir([...ADIMLAR.slice(0, 2), adim(4, 3, 25, 'bekliyor', { tur: 'ek' } as Partial<Adim>)])], REVIZYONLAR, new Map([[1, null], [2, null]]));
  assert.deepEqual(e!.isEmirleri.map((i) => i.rotadakiYer), [1, 2, undefined]);
});
test('revizyonu okunamayan ya da rotasız emir olduğu gibi kalır', () => {
  const l = [emir(ADIMLAR, 8), emir(ADIMLAR, null)];
  assert.deepEqual(rotadakiYerleriYaz(l, new Map([[8, new Map()]]), new Map()), l);
});
