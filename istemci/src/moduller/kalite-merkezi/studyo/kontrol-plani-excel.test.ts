import { describe, expect, it } from 'vitest';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { dosyaOku, sablonYaz } from '../../../ortak/excel/kitap.ts';
import { YazimReddi, planKur, type Hucre, type PlanSatiri } from '../../../ortak/excel/kurallar.ts';
import { excelTaslagi, kontrolPlaniAlimi, kontrolPlaniDosyaAdi, kontrolPlaniExcel } from './kontrol-plani-excel.ts';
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
  prosesKarakteristikleri: [{ operasyonId: 101, kayitliOpNo: 10, opNo: 10, karakteristik: 'ORN- fırın', spesifikasyon: null, olcum: null, numune: '1', siklik: 'Her parti', tepki: null, zincirNo: 3 }],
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

const BASLIKLAR = ['Balon No', 'Sayfa / Detay', 'Kritiklik Sınıfı', 'Müşteri Kritik Kodu', 'Tip', 'Teknik Resim Tanımı', 'Nominal', 'Alt Limit', 'Üst Limit', 'Birim', 'Datum',
  'Adet', 'Operasyon', 'Ölçüm Ekipmanı', 'Kontrol Şartı / Sıklık', 'Ölçüm Notu', 'Tepki Planı'];
const rota = [{ operasyonId: 101, opNo: 10, ad: 'Tornalama' }];
const alim = (r: KmResim) => kontrolPlaniAlimi(r, kontrolPlaniKur(r, rota, []));
// Dosyadan okunmuş gibi satırlar: başlık + Balon No ile verilen hücreler (öteki sütunlar boş = değişmez).
const oku = (r: KmResim, satirlar: Record<string, Hucre>[]) => planKur(alim(r), {
  Balonlama_Listesi: [{ no: 1, hucreler: BASLIKLAR }, ...satirlar.map((h, i) => ({ no: i + 2, hucreler: BASLIKLAR.map((b) => h[b] ?? null) }))],
});
const gidecek = (plan: readonly PlanSatiri[]) => plan.filter((p) => p.islem === 'guncelle');

describe('Kontrol planı Excel\'den al (4207 dilim 5)', () => {
  it('Balon No ile eşleşir; değişen hücre fark olur, değişmeyen satır "ayni"', () => {
    const { plan, uyari } = oku(resim(), [{ 'Balon No': 1, 'Teknik Resim Tanımı': 'ORN- yeni tanım', 'Tepki Planı': 'ORN- durdur' }, { 'Balon No': 2, 'Üst Limit': 1.6 }]);
    expect(uyari).toBeNull();
    expect(plan.map((p) => [p.kod, p.islem])).toEqual([['1', 'guncelle'], ['2', 'ayni']]);
    expect(plan[0]?.farklar.map((f) => [f.baslik, f.eski, f.yeni])).toEqual([['Teknik Resim Tanımı', 'ORN- delik', 'ORN- yeni tanım'], ['Tepki Planı', 'ORN- ayır', 'ORN- durdur']]);
  });

  it('bilinmeyen balon, sınıf ya da operasyon değişikliği ve tekrar eden balon satırı hatalıdır', () => {
    const { plan } = oku(resim(), [
      { 'Balon No': 9, Nominal: 'Ø90' }, { 'Balon No': 2, 'Kritiklik Sınıfı': 'CC' }, { 'Balon No': 1, Operasyon: 'Op 20' }, { 'Balon No': 1, Datum: 'B' },
    ]);
    expect(plan.map((p) => p.islem)).toEqual(['hata', 'hata', 'hata', 'hata']);
    expect(plan[0]?.hatalar.join()).toMatch(/yeni kayıt açılmaz/);
    expect(plan[1]?.hatalar.join()).toMatch(/Kritiklik Sınıfı bu sayfada değişmez/);
    expect(plan[2]?.hatalar.join()).toMatch(/Operasyon bu sayfada değişmez/);
    expect(plan[3]?.hatalar.join()).toMatch(/Aynı kod/);
  });

  it('onaylanan satırlar kayıtlı plandan kurulan taslağa işlenir; boş hücre alanı değiştirmez', () => {
    const r = resim();
    const t = excelTaslagi(r, gidecek(oku(r, [{ 'Balon No': 1, 'Teknik Resim Tanımı': 'ORN- yeni', 'Alt Limit': 9.9, Birim: 'inç', 'Tepki Planı': 'ORN- durdur' }]).plan));
    expect(t.balonlar[1]).toMatchObject({ tanim: 'ORN- yeni', alt: '9.9', ust: '10.05', birim: 'inc', datum: 'A', olcumNotu: 'ORN- not' });
    expect(t.tepkiler).toEqual({ 1: 'ORN- durdur', 2: 'ORN- ayır' });
    expect(t.balonlar[2]).toMatchObject({ alt: '', ust: '1.6' });
  });

  it('önizlemede uzunluk sınırı: 301 karakterli tepki planı ve 121 karakterli tanım satırı hatalıdır, gidecek satır olmaz; sınırda geçer', () => {
    const r = resim();
    const { plan } = oku(r, [{ 'Balon No': 1, 'Tepki Planı': 'x'.repeat(301) }, { 'Balon No': 2, 'Teknik Resim Tanımı': 'y'.repeat(121) }]);
    expect(plan.map((p) => p.islem)).toEqual(['hata', 'hata']);
    expect(plan[0]?.hatalar.join()).toMatch(/Tepki Planı/);
    expect(plan[1]?.hatalar.join()).toMatch(/Teknik Resim Tanımı/);
    expect(gidecek(plan)).toHaveLength(0);
    const sinir = oku(r, [{ 'Balon No': 1, 'Tepki Planı': 'x'.repeat(300) }, { 'Balon No': 2, 'Teknik Resim Tanımı': 'y'.repeat(120) }]).plan;
    expect(sinir.map((p) => p.islem)).toEqual(['guncelle', 'guncelle']);
  });

  it('resimde olmayan balon taslağa yazılmaz: YazimReddi', () => {
    const r = resim();
    const yok = { ...gidecek(oku(r, [{ 'Balon No': 1, Datum: 'B' }]).plan)[0]!, kod: '9' };
    expect(() => excelTaslagi(r, [yok])).toThrow(/Balon 9 resimde yok/);
  });

  it('balon kuralı (alt > üst, adet) ihlalinde istek gitmez: YazimReddi', () => {
    const r = resim();
    expect(() => excelTaslagi(r, gidecek(oku(r, [{ 'Balon No': 1, 'Alt Limit': 11 }]).plan))).toThrow(YazimReddi);
    expect(() => excelTaslagi(r, gidecek(oku(r, [{ 'Balon No': 1, Adet: 0 }]).plan))).toThrow(/Balon 1/);
  });

  it('Excel\'e ver dosyası olduğu gibi geri yüklenince değişiklik çıkmaz (sayı, birim ve sınıf gidiş-dönüşte aynı)', async () => {
    const r = resim();
    const icerik = await sablonYaz(kontrolPlaniExcel(r, kontrolPlaniKur(r, rota, [])), { dolu: true });
    const dosya = new File([icerik], 'kontrol-plani-1-rev-B.xlsx');
    const { plan, uyari } = planKur(alim(r), await dosyaOku(alim(r), dosya));
    expect(uyari).toBeNull();
    expect(plan.map((p) => [p.kod, p.islem, p.hatalar])).toEqual([['1', 'ayni', []], ['2', 'ayni', []]]);
  });
});
