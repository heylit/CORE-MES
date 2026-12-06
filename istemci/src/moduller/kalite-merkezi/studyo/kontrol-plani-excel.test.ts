import { describe, expect, it } from 'vitest';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { sablonYaz } from '../../../ortak/excel/kitap.ts';
import { kontrolPlaniDosyaAdi, kontrolPlaniExcel } from './kontrol-plani-excel.ts';
import { kontrolPlaniKur } from './kontrol-plani.ts';

// 4207 dilim 4: Excel'e ver. Uydurma deneme verisi (ORN-).
const ayrinti = { detay: 'A-A', musteriKodu: 'ORN-K1', tanim: 'ORN- delik', birim: 'mm' as const, datum: 'A', adet: 2, olcumNotu: 'ORN- not' };
const balon = (no: number, o: Partial<KmResim['balonlar'][number]> = {}): KmResim['balonlar'][number] => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.95', ust: '10.05', alet: 'Mikrometre', siklik: 'Her parça', kritik: false, yontem: null,
  olcuAletiGerekir: false, tur: 'Çap', sayfa: 1, x: 1, y: 1, yaziKutusu: null, surum: 1, sinif: null, olusturanOperasyonId: 101, tepkiPlani: 'ORN- ayır', ...o,
});
const resim = (): KmResim => ({
  id: 1, malzemeNo: 7, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- resim', revizyon: 'B', aktif: true, surum: 3,
  eklendi: '2026-10-20T08:00:00.000Z', kontrolAsamasi: 'seri', kontrolTablosuSurum: 5,
  balonlar: [balon(2, { alt: null, ust: '1.6', sinif: 'IC' }), balon(1, { ayrinti, sinif: 'CC' })],
  prosesKarakteristikleri: [{ opNo: 10, karakteristik: 'ORN- fırın', spesifikasyon: null, olcum: null, numune: '1', siklik: 'Her parti', tepki: null, zincirNo: 3 }],
});

describe('Kontrol planı Excel dökümü (4207 dilim 4)', () => {
  it('Balonlama_Listesi kullanıcının Excel sütun sırasıyla, balon sırasıyla; sınır sayı; proses ayrı sayfada', () => {
    const r = resim();
    const t = kontrolPlaniExcel(r, kontrolPlaniKur(r, [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }], []));
    const [b, p] = t.sayfalar;
    expect(b?.ad).toBe('Balonlama_Listesi');
    expect(b?.sutunlar.map((s) => s.baslik)).toEqual(['Balon No', 'Sayfa / Detay', 'Kritiklik Sınıfı', 'Müşteri Kritik Kodu', 'Tip', 'Teknik Resim Tanımı', 'Nominal',
      'Alt Limit', 'Üst Limit', 'Birim', 'Datum', 'Adet', 'Operasyon', 'Ölçüm Ekipmanı', 'Kontrol Şartı / Sıklık', 'Ölçüm Notu', 'Tepki Planı']);
    expect(b?.kayitlar.map((k) => (k as { no: number }).no)).toEqual([1, 2]);
    expect(b?.satir(b.kayitlar[0])).toEqual({
      no: 1, detay: 'A-A', sinif: 'CC', musteriKodu: 'ORN-K1', tur: 'Çap', tanim: 'ORN- delik', nominal: 'Ø10', alt: 9.95, ust: 10.05, birim: 'mm', datum: 'A', adet: 2,
      operasyon: 'Op 10 · Tornalama', alet: 'Mikrometre', siklik: 'Her parça', olcumNotu: 'ORN- not', tepki: 'ORN- ayır',
    });
    expect(b?.satir(b.kayitlar[1])).toMatchObject({ no: 2, sinif: 'İç önemli', alt: null, ust: 1.6, tanim: null, adet: null });
    expect(p?.satir(p.kayitlar[0])).toEqual({ opNo: 10, karakteristik: 'ORN- fırın', spesifikasyon: null, olcum: null, numune: '1', siklik: 'Her parti', tepki: null, zincir: 'Z3' });
    expect(kontrolPlaniDosyaAdi(r)).toBe('kontrol-plani-1-rev-B.xlsx');
  });

  it('gerçek xlsx dosyası yazılır (exceljs)', async () => {
    const r = resim();
    const b = await sablonYaz(kontrolPlaniExcel(r, kontrolPlaniKur(r, [], [])), { dolu: true });
    expect(new Uint8Array(b).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
  });
});
