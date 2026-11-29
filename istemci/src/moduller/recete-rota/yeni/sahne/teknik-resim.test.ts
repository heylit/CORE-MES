import { describe, expect, it } from 'vitest';
import type { MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { bolgeAdi, bolgeSec, calismaOlcegi, cizilemeyenVarMi, yayindakiTeknikResimler } from './teknik-resim.ts';

// Uydurma veri (ORN-): bir PDF teknik resim (eski ve yayındaki revizyon), bir DXF, bir fotoğraf.
type Revizyon = MalzemeBelgeleriCevabi['belgeler'][number]['revizyonlar'][number];
const rev = (id: number, durum: Revizyon['durum'], dosyaTuru: Revizyon['dosyaTuru'], o: Partial<Revizyon> = {}): Revizyon => ({
  id, sira: id, harf: String.fromCharCode(64 + id), durum, ozet: 'a'.repeat(64), dosyaAdi: `ORN-${String(id)}.${dosyaTuru}`, dosyaTuru, boyut: 100,
  not: null, yukleyenAd: null, yuklendi: '2026-11-29T08:00:00.000Z', yayinlayanAd: null, yayinlandi: null, onizlemeKareSayisi: 0, antetRev: null, ...o,
});
const belge = (id: number, tur: MalzemeBelgeleriCevabi['belgeler'][number]['tur'], revizyonlar: Revizyon[], resimNo: string | null = null) => ({
  id, ad: `ORN-belge-${String(id)}`, tur, resimNo, surum: 1, kapak: false, revizyonlar,
});
const cevap = (belgeler: MalzemeBelgeleriCevabi['belgeler']): MalzemeBelgeleriCevabi => ({ belgeler, oneriler: [], kucukResim: null });

describe('teknik resim sekmesi kuralları (3846)', () => {
  it('yalnız yayındaki teknik resim revizyonu ve çizilebilen biçim listelenir', () => {
    const c = cevap([
      belge(1, 'teknik-resim', [rev(1, 'eski', 'pdf'), rev(2, 'yayinda', 'pdf', { revKodu: 'C' })], 'ORN-TR-001'),
      belge(2, 'teknik-resim', [rev(3, 'yayinda', 'dxf')]),
      belge(3, 'fotograf', [rev(4, 'yayinda', 'jpeg')]),
      belge(4, 'teknik-resim', [rev(5, 'taslak', 'png')]),
      belge(5, 'teknik-resim', [rev(6, 'yayinda', 'png')]),
    ]);
    expect(yayindakiTeknikResimler(c)).toEqual([
      { belgeId: 1, revizyonId: 2, ad: 'ORN-belge-1 (ORN-TR-001)', rev: 'C', bicim: 'pdf', dosyaAdi: 'ORN-2.pdf' },
      { belgeId: 5, revizyonId: 6, ad: 'ORN-belge-5', rev: 'F', bicim: 'resim', dosyaAdi: 'ORN-6.png' },
    ]);
    expect(cizilemeyenVarMi(c)).toBe(true);
    expect(cizilemeyenVarMi(cevap([belge(1, 'teknik-resim', [rev(1, 'yayinda', 'pdf')])]))).toBe(false);
  });

  it('bölge sayfanın içinde kalır, tersine sürüklense de doğru köşeden başlar; çok küçük bölge seçilmez', () => {
    const sayfa = { en: 4096, boy: 2896 };
    expect(bolgeSec({ x: 3000, y: 2000 }, { x: 5000, y: 3500 }, sayfa)).toEqual({ x: 3000, y: 2000, en: 1096, boy: 896 });
    expect(bolgeSec({ x: 900.4, y: 600.6 }, { x: 100.2, y: 100.1 }, sayfa)).toEqual({ x: 100, y: 100, en: 800, boy: 501 });
    expect(bolgeSec({ x: 10, y: 10 }, { x: 20, y: 300 }, sayfa)).toEqual({ hata: 'Bölge seçmek için resmin üzerinde bir alan sürükleyin.' });
  });

  it('çalışma ölçeği uzun kenarı 4096 piksele getirir; bölge dosya adı güvenli karakterlerle kurulur', () => {
    expect(calismaOlcegi(1191, 842) * 1191).toBeCloseTo(4096);
    expect(calismaOlcegi(842, 1191) * 1191).toBeCloseTo(4096);
    const t = { belgeId: 1, revizyonId: 2, ad: 'ORN mil / gövde (ORN-TR-001)', rev: 'C', bicim: 'pdf' as const, dosyaAdi: 'x.pdf' };
    expect(bolgeAdi(t, 2)).toBe('ORN-mil-gövde-ORN-TR-001-revC-s2-bolge.png');
    expect(bolgeAdi({ ...t, bicim: 'resim' }, null)).toBe('ORN-mil-gövde-ORN-TR-001-revC-bolge.png');
  });
});
