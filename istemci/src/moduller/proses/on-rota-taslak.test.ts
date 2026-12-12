import { describe, expect, it } from 'vitest';
import type { BenzerOperasyon, BenzerParca } from '#paylasilan/sozlesme/proses-benzer.ts';
import type { OperasyonOnerisi } from '#paylasilan/sozlesme/proses-kural.ts';
import { benzerOlcumluOplar, benzerdenOperasyonlar, bosOp, govdeKur, onerilerdenOperasyonlar, sureBildirimi, sureleriUygula, zatenVar } from './on-rota-taslak.ts';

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

describe('önerilerden operasyonlar (4406 D5)', () => {
  const oneri = (kuralId: number, sira: number, t: { id: number; kod: string; grup: 'TAL' | 'KAP' | 'ISL' | 'KAL'; varsayilanIstasyonId?: number | null }, tanim = `ORN ${t.kod}`): OperasyonOnerisi => ({
    kuralId, sira, tanim, neden: 'ORN neden', operasyonTipi: { id: t.id, kod: t.kod, ad: `ORN ${t.kod}`, grup: t.grup, varsayilanIstasyonId: t.varsayilanIstasyonId ?? null },
  });
  const satir = (opNo: number, tipId = ''): ReturnType<typeof bosOp> => ({ ...bosOp(opNo), operasyonTipiId: tipId, tanim: `ORN OP ${String(opNo)}` });

  it('sona kural sırasıyla eklenir, OP son+10; süre boş, istasyon yalnız seçeneklerdeki varsayılan; dış tipte istasyon yok; mevcut satırlar değişmez', () => {
    const mevcut = [satir(10, '1'), satir(25, '2')];
    const { operasyonlar, sigmayan } = onerilerdenOperasyonlar(mevcut, [
      oneri(9, 30, { id: 7, kod: 'BM', grup: 'KAP', varsayilanIstasyonId: 3 }),
      oneri(4, 10, { id: 3, kod: 'DLM', grup: 'TAL', varsayilanIstasyonId: 3 }),
      oneri(5, 20, { id: 4, kod: 'KLV', grup: 'TAL', varsayilanIstasyonId: 99 }),
    ], [{ id: 3 }]);
    expect(sigmayan).toBe(0);
    expect(operasyonlar.slice(0, 2)).toEqual(mevcut);
    expect(operasyonlar.slice(2).map((o) => [o.opNo, o.operasyonTipiId, o.tanim, o.sinif, o.istasyonId, o.disTur, o.ayarDk, o.birimDk])).toEqual([
      ['30', '3', 'ORN DLM', 'freze', '3', '', '', ''],
      ['40', '4', 'ORN KLV', 'freze', '', '', '', ''],
      ['50', '7', 'ORN BM', 'dis', '', 'yuzey-kaplama', '', ''],
    ]);
    expect(new Set(operasyonlar.map((o) => o.k)).size).toBe(5);
  });

  it('Risk k3: 58 operasyona 4 öneri -> 2 eklenir, 2 sığmadı; son OP 9990 iken 9999 aşılmaz', () => {
    const dolu = Array.from({ length: 58 }, (_, i) => satir((i + 1) * 10, '1'));
    const dort = [1, 2, 3, 4].map((i) => oneri(i, i, { id: 3, kod: 'DLM', grup: 'TAL' }));
    const r = onerilerdenOperasyonlar(dolu, dort, []);
    expect([r.operasyonlar.length, r.sigmayan]).toEqual([60, 2]);
    expect(r.operasyonlar.slice(58).map((o) => o.opNo)).toEqual(['590', '600']);
    const sinirda = onerilerdenOperasyonlar([satir(9980, '1'), satir(9990, '1')], dort.slice(0, 2), []);
    expect([sinirda.operasyonlar.length, sinirda.sigmayan]).toEqual([2, 2]);
    const biri = onerilerdenOperasyonlar([satir(9980, '1')], dort.slice(0, 2), []);
    expect([biri.operasyonlar.map((o) => o.opNo), biri.sigmayan]).toEqual([['9980', '9990'], 1]);
  });

  it('zaten var: formdaki (kaydedilmemiş dahil) aynı tip', () => {
    expect(zatenVar([satir(10, '3')], oneri(1, 1, { id: 3, kod: 'DLM', grup: 'TAL' }))).toBe(true);
    expect(zatenVar([satir(10, '4'), satir(20)], oneri(1, 1, { id: 3, kod: 'DLM', grup: 'TAL' }))).toBe(false);
  });
});

describe('süre önerisi uygulama (4407)', () => {
  const a = { ...bosOp(10), k: 'a', ayarDk: '40' };
  const b = { ...bosOp(20), k: 'b' };
  it('seçilen alana yazar ve önerilen değeri saklar; seçilmeyen alan ve satır değişmez', () => {
    const u = sureleriUygula([a, b], [{ k: 'a', alan: 'birim', dk: 4.5 }, { k: 'b', alan: 'ayar', dk: 25 }, { k: 'b', alan: 'birim', dk: 3 }]);
    expect(u.map((o) => [o.k, o.ayarDk, o.birimDk, o.onerilenAyarDk, o.onerilenBirimDk])).toEqual([
      ['a', '40', '4,5', null, 4.5], ['b', '25', '3', 25, 3],
    ]);
    expect(sureBildirimi([{ k: 'a', alan: 'birim', dk: 4.5 }, { k: 'b', alan: 'ayar', dk: 25 }, { k: 'b', alan: 'birim', dk: 3 }]))
      .toBe('2 operasyonda 3 süre uygulandı; kaydetmeden yazılmaz.');
  });

  it('benzer ölçüm işareti: yalnız süresi önerilenle aynı kalan operasyon (Risk 3); elle değişen ve önerisiz işaretlenmez', () => {
    const op = (opNo: number, ayarDk: string | null, birimDk: string | null, onerilenAyarDk: string | null, onerilenBirimDk: string | null) =>
      ({ opNo, ayarDk, birimDk, onerilenAyarDk, onerilenBirimDk });
    const r = { operasyonlar: [op(10, '25.00', '5.00', '25.00', '4.50'), op(20, '30.00', '5.00', null, '4.50'), op(30, null, '3.00', null, null), op(40, '10.00', '4.50', null, '4.50')] };
    expect(benzerOlcumluOplar(r as unknown as Parameters<typeof benzerOlcumluOplar>[0])).toEqual([10, 40]);
  });
});
