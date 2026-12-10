import assert from 'node:assert/strict';
import { test } from 'node:test';
import { durumEmirlerSemasi } from '#paylasilan/sozlesme/recete-rota.ts';
import { emirleriCevir, type EmirKaydi } from './kurallar.ts';

// 4366 a: bitmiş adımın adımdan sonraki beklemesinden kalan (saat) plan motoruna opBekleme ile gider; kalmadıysa anahtar yok. Veriler uydurmadır.
const adim = (sira: number, ek: Partial<EmirKaydi['isEmirleri'][number]> = {}): EmirKaydi['isEmirleri'][number] => ({
  sira, opNo: sira * 10, durum: 'bekliyor', saglamAdet: null, canliAdet: null, ad: `OP ${String(sira)}`, operasyonTipiId: 3,
  istasyonId: 10, ayarSuresiDk: '0', birimSureDk: '1', ...ek,
});
const emir = (isEmirleri: EmirKaydi['isEmirleri']): EmirKaydi => ({
  id: 1, emirNo: 'E-1', malzemeNo: 50, adet: 4, baslangic: null, teslim: null, oncelik: 1, aciklama: null, kaynakRotaRevizyonId: 7,
  durum: 'planli', emirTuru: 'normal', acilma: '2026-10-19T05:00:00.000Z', bitis: null, ustEmirId: null, bolunmeSira: null,
  birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri,
});

test('bitmiş adımın kalan beklemesi opBekleme\'de; bitmemiş adımda yok; hiç yoksa alan yok; sözleşmeden geçer', () => {
  const d = emirleriCevir([emir([adim(1, { durum: 'tamam', saglamAdet: 4, beklemeKalanSaat: 4.5 }), adim(2, { beklemeKalanSaat: 2 }), adim(3)])]);
  assert.deepEqual(d.opBekleme, { '1|root|1': 4.5 });
  assert.doesNotThrow(() => durumEmirlerSemasi.parse(d));
  assert.equal('opBekleme' in emirleriCevir([emir([adim(1, { durum: 'tamam', saglamAdet: 4 }), adim(2)])]), false);
  assert.throws(() => durumEmirlerSemasi.parse({ ...d, opBekleme: { '1|root|1': 0 } }));
});

// 4366 a (D3): emrin adımındaki bekleme (dk) opYer.bekleme ile motora gider; boş ya da 0 null'dır (yok), alan gelmezse anahtar da yoktur.
test('emrin beklemesi opYer.bekleme\'de dakika; boş ve 0 null; alan yoksa anahtar yok; sözleşmeden geçer', () => {
  const d = emirleriCevir([emir([adim(1, { beklemeDk: '360.0000' }), adim(2, { beklemeDk: null }), adim(3, { beklemeDk: '0' }), adim(4)])]);
  const yer = d.opYer as Record<string, { bekleme?: number | null }>;
  assert.equal(yer['1|root|1']?.bekleme, 360);
  assert.equal(yer['1|root|2']?.bekleme, null);
  assert.equal(yer['1|root|3']?.bekleme, null);
  assert.equal(yer['1|root|4'] === undefined || !('bekleme' in yer['1|root|4']), true);
  assert.doesNotThrow(() => durumEmirlerSemasi.parse(d));
  assert.throws(() => durumEmirlerSemasi.parse({ ...d, opYer: { '1|root|1': { ...yer['1|root|1'], bekleme: -5 } } }));
});
