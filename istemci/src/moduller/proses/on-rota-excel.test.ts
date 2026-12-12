import { describe, expect, it } from 'vitest';
import type { OnRotaCevabi, OnRotaListeCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { onRotaExcel } from './OnRotaParcalari.tsx';
import { opSutunlari } from './on-rota-tablo.ts';
import { basliktanSutun } from '../../ortak/arayuz/index.ts';

// Excel'e ver (4208): iki sayfa; Operasyonlar sayfasının başlıkları operasyon tablosuna yapıştırmada aynı sütunlara eşlenir.
type Satir = OnRotaListeCevabi['onRotalar'][number];
const ozet = { operasyon: 1, torna: 1, freze: 0, besEksen: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yuzeyKaplama: [], yeniAparat: 0, yeniTakim: 0, yeniNc: null,
  olcumAleti: 0, bilinmiyor: 0, ayarDk: '30', birimDk: '8', sureEksik: 0, makineler: [], standartlar: [] };
const kok: Satir = { id: 1, tanim: 'ORN gövde', malzeme: { id: 5, kod: 'ORN-P-005', ad: null }, hamMalzeme: 'ORN-C45', hamOlcu: null, sartnameNotu: null, ustId: null, seviye: 0,
  balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 1, guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'ORN',
  onay: null, onaylayan: null, ozet };
const alt: Satir = { ...kok, id: 2, tanim: 'ORN pim', malzeme: null, ustId: 1, seviye: 1, balonNo: 2, miktar: '4.000', teminTipi: 'alim' };
const ayrinti: OnRotaCevabi['onRota'] = { ...kok, operasyonlar: [
  { opNo: 10, sinif: 'torna', operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna' }, tanim: 'ORN kaba', disIslem: null, disTur: null, standart: null,
    istasyon: { id: 1, kod: 'ORN-TRN', ad: 'Torna' }, makineler: [{ id: 3, kod: 'ORN-T1' }], aparat: 'mevcut', takim: null, takimNotu: null, olcumAleti: null,
    ayarDk: '30.0000', birimDk: '8.5000', ncGerekir: true, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null }] };

describe('ön rota Excel dökümü (4208)', () => {
  const t = onRotaExcel([kok, alt], [ayrinti, { ...alt, operasyonlar: [] }]);
  it('Parçalar sayfası ağaçla, Operasyonlar sayfası parçanın adıyla', () => {
    const [p, o] = t.sayfalar;
    expect(p!.ad).toBe('Parçalar');
    expect(p!.kayitlar.map((k) => p!.satir(k))).toEqual([
      expect.objectContaining({ parca: 'ORN gövde', ust: '', kart: 'ORN-P-005', temin: 'Üretim', miktar: '' }),
      expect.objectContaining({ parca: 'ORN pim', ust: 'ORN gövde', seviye: 1, temin: 'Alım', miktar: 4, balon: 2 }),
    ]);
    expect(o!.kayitlar.map((k) => o!.satir(k))).toEqual([expect.objectContaining({ parca: 'ORN gövde', opNo: 10, tip: 'TRN', yer: 'İçeride', sinif: 'Torna', istasyon: 'ORN-TRN', makineler: 'ORN-T1', aparat: 'Mevcut', ayarDk: 30, birimDk: 8.5 })]);
  });
  it('Operasyonlar başlıkları (Parça dışında) operasyon tablosunun sütunlarına eşlenir', () => {
    const s = opSutunlari({ operasyonTipleri: [], istasyonlar: [], makineler: [] });
    const eslesen = t.sayfalar[1]!.sutunlar.filter((c) => c.anahtar !== 'parca').map((c) => [c.anahtar, basliktanSutun(c.baslik, s)]);
    expect(eslesen.filter(([a, b]) => a !== b)).toEqual([]);
  });
});
