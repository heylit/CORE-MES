import { describe, expect, it } from 'vitest';
import type { BenzerOperasyon, BenzerParca } from '#paylasilan/sozlesme/proses-benzer.ts';
import { benzerdenOperasyonlar, govdeKur } from './on-rota-taslak.ts';

// Biçim sunucunun cevabından (benzer.test.ts); örnek veri uydurmadır.
const op = (ek: Partial<BenzerOperasyon> & Pick<BenzerOperasyon, 'opNo'>): BenzerOperasyon => ({
  operasyonTipi: null, tanim: '', disarida: false, istasyonId: null, makineIdleri: [], dusenMakine: 0, olculenBirimDk: null, ...ek,
});
const parca = (operasyonlar: BenzerOperasyon[]): BenzerParca => ({
  malzeme: { id: 9, kod: 'ORN-PRC-2001', ad: null }, benzerlik: 0.9, ayniModel: false, kaba: false, nedenler: [],
  olcu: { aMm: 120, bMm: 40, cMm: 40, donel: true }, rota: { harf: 'A', adimSayisi: operasyonlar.length }, olculenBirimDk: 6, operasyonlar,
});
const tip = (id: number, kod: string, grup: 'TAL' | 'KAP' | 'KAL' | 'ISL', aktif = true) => ({ id, kod, ad: `ORN ${kod}`, grup, aktif });

describe('benzer parçadan operasyonlar (4405 D5)', () => {
  const p = parca([
    op({ opNo: 10, operasyonTipi: tip(1, 'TRN', 'TAL'), tanim: 'ORN kaba torna', istasyonId: 3, makineIdleri: [5, 6], olculenBirimDk: 4 }),
    op({ opNo: 20, operasyonTipi: tip(2, 'FRZ', 'TAL', false), tanim: 'ORN freze', istasyonId: 4 }),
    op({ opNo: 30, operasyonTipi: tip(7, 'BM', 'KAP'), tanim: 'ORN eloksal', disarida: true, istasyonId: 8, makineIdleri: [9] }),
    op({ opNo: 40, operasyonTipi: tip(8, 'OLC', 'KAL'), tanim: 'ORN son kontrol' }),
  ]);
  const ops = benzerdenOperasyonlar(p);

  it('OP no, tip, tanım, istasyon ve makineler gelir; sınıf ve dış tür tipten çıkar', () => {
    expect(ops.map((o) => [o.opNo, o.operasyonTipiId, o.tanim, o.sinif, o.disTur, o.istasyonId, o.makineIdleri])).toEqual([
      ['10', '1', 'ORN kaba torna', 'torna', '', '3', [5, 6]],
      ['20', '2', 'ORN freze', 'freze', '', '4', []],
      ['30', '7', 'ORN eloksal', 'dis', 'yuzey-kaplama', '', []],
      ['40', '8', 'ORN son kontrol', 'olcum', '', '', []],
    ]);
  });

  it('süre alanları boş gelir (1195 c); kayıt gövdesinde süre null, dış işlem adımın adı', () => {
    expect(ops.every((o) => o.ayarDk === '' && o.birimDk === '')).toBe(true);
    const g = govdeKur({
      tanim: 'ORN', parca: null, hamMalzeme: '', hamOlcu: '', sartnameNotu: '', ustId: '', balonNo: '', miktar: '', teminTipi: 'uretim', sertifikalar: [],
      notlar: '', operasyonlar: ops,
    }, () => undefined);
    expect(g.operasyonlar.map((o) => [o.ayarDk, o.birimDk])).toEqual([[null, null], [null, null], [null, null], [null, null]]);
    expect(g.operasyonlar[2]).toMatchObject({ sinif: 'dis', disIslem: 'ORN eloksal', disTur: 'yuzey-kaplama', istasyonId: null, makineIdleri: [] });
  });

  it('pasif tip eski künye olarak korunur; aktif tipte eski künye yok; tipsiz adım tipsiz kalır', () => {
    expect(ops.map((o) => o.eskiTip)).toEqual([null, { id: 2, kod: 'FRZ', ad: 'ORN FRZ' }, null, null]);
    const [t] = benzerdenOperasyonlar(parca([op({ opNo: 50, tanim: 'ORN tipsiz' })]));
    expect([t!.operasyonTipiId, t!.sinif, t!.eskiTip]).toEqual(['', 'diger', null]);
  });

  it('her satırın ekran kimliği ayrıdır', () => {
    expect(new Set(ops.map((o) => o.k)).size).toBe(ops.length);
  });
});
