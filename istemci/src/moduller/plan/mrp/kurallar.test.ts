import { describe, expect, it } from 'vitest';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { fasondanNotlari, gunMetni, lotNotlari, mrpOzeti, revizyonNotlari, sayiMetni, serbestNotlari, suz, turAdi, yetkiNotu, type MrpSatiri } from './kurallar.ts';

// Malzeme ihtiyacı ekranının saf kuralları (1560). Veriler uydurmadır.

const satir = (id: number, kod: string, ek: Partial<MrpSatiri> = {}): MrpSatiri => ({
  malzeme: { id, kod, ad: `Malzeme ${kod}`, tur: 'hammadde', birim: 'kg' }, brut: 10, serbest: 0, disarida: 0, acikSiparis: 0, net: 0, emniyetPayi: null, fasondan: null,
  ihtiyacTarihi: '2026-11-03', eksikTarihi: null, emirler: ['E-1'], acilanlar: [], acildi: false, revizyon: null, hazirLotlar: [], ...ek,
});
const RAPOR: MrpIhtiyaciCevabi = {
  hesaplanan: '2026-11-01T09:00:00.000Z', stokGorunur: true, satinAlmaGorunur: true, urunsuzEmir: 0,
  satirlar: [
    satir(1, 'YM-1', { acildi: true, net: 4, eksikTarihi: '2026-11-02' }),
    satir(2, 'HM-1', { net: 6, eksikTarihi: '2026-11-05', acilanlar: [{ id: 1, kod: 'YM-1' }] }),
    satir(3, 'HM-2', { net: 2, eksikTarihi: '2026-11-04' }),
    satir(4, 'Çİ-3'),
  ],
};

describe('malzeme ihtiyacı kuralları', () => {
  it('biçimler: gün saat dilimine çevrilmez, miktar dört haneye kadar, bilinmeyen tür olduğu gibi', () => {
    expect(gunMetni('2026-11-04')).toBe('04.11.2026');
    expect(gunMetni(null)).toBeNull();
    expect(sayiMetni(1234.56789)).toBe('1.234,5679');
    expect(turAdi('yarimamul')).toBe('Yarı mamul');
    expect(turAdi('yeni_tur')).toBe('yeni_tur');
    expect(turAdi(null)).toBeNull();
  });

  it('özet: ağaçla açılan yarı mamul eksik sayılmaz; ilk eksik günü satın alınacaklardan', () => {
    expect(mrpOzeti(RAPOR)).toEqual({ malzeme: 4, eksik: 2, fasondan: 0, ilkEksikGunu: '2026-11-04' });
    expect(mrpOzeti({ ...RAPOR, satirlar: [satir(4, 'X')] })).toEqual({ malzeme: 1, eksik: 0, fasondan: 0, ilkEksikGunu: 'yok' });
    // 1786 (PLN-3): eksik var ama günü yoksa "Eksik yok" denmez.
    expect(mrpOzeti({ ...RAPOR, satirlar: RAPOR.satirlar.map((x) => ({ ...x, eksikTarihi: null })) }).ilkEksikGunu).toBe('bilinmiyor');
  });

  it('1545 a: stok ya da satın alma görünmezse eksik ve ilk gün bilinmez, not hangi alanların gizli olduğunu söyler', () => {
    expect(mrpOzeti({ ...RAPOR, stokGorunur: false })).toEqual({ malzeme: 4, eksik: null, fasondan: null, ilkEksikGunu: null });
    expect(yetkiNotu(RAPOR)).toBeNull();
    expect(yetkiNotu({ stokGorunur: false, satinAlmaGorunur: true })).toEqual({
      baslik: 'Stok okuma yetkiniz yok.', metin: 'Serbest stok ve emniyet payı, net ihtiyaç ve eksik günü gösterilmez; brüt ihtiyaç ve günleri tam.' });
    expect(yetkiNotu({ stokGorunur: true, satinAlmaGorunur: false })?.metin).toBe('Açık sipariş, net ihtiyaç ve eksik günü gösterilmez; brüt ihtiyaç ve günleri tam.');
    expect(yetkiNotu({ stokGorunur: false, satinAlmaGorunur: false })?.baslik).toBe('Stok ve satın alma okuma yetkiniz yok.');
  });

  it('4620 D7d1: revizyon notu yalnız sıfır olmayan kalemde; yürürlükte revizyon yoksa ya da revizyon null ise not yok', () => {
    const r = (farkli: number, bilinmiyor: number, yururlukte: string | null = 'C') => ({ revizyon: { yururlukte, farkli, farkliRevizyonlar: farkli ? ['A', 'B'] : [], bilinmiyor } });
    expect(revizyonNotlari(r(4, 2.5))).toEqual(['Rev farklı (A, B) 4, sayılmadı', 'Rev bilinmiyor 2,5, sayıldı']);
    expect(revizyonNotlari(r(0, 2))).toEqual(['Rev bilinmiyor 2, sayıldı']);
    expect(revizyonNotlari(r(0, 0))).toEqual([]);
    expect(revizyonNotlari(r(4, 2, null))).toEqual([]);
    expect(revizyonNotlari({ revizyon: null })).toEqual([]);
  });

  it('4889: fasonda duran miktar notun başındadır; sıfırda ve yetkisizde (null) yazmaz', () => {
    const revizyon = { yururlukte: 'C', farkli: 0, farkliRevizyonlar: [], bilinmiyor: 2 }, malzeme = { id: 1, kod: 'ORN-1', ad: 'ORN', tur: 'hammadde' as const, birim: 'kg' };
    expect(serbestNotlari({ disarida: 2.5, revizyon, malzeme })).toEqual(['Ayrıca fasonda 2,5', 'Rev bilinmiyor 2, sayıldı']);
    expect(serbestNotlari({ disarida: 0, musterinin: 60, revizyon: null, malzeme })).toEqual(['60 kg müşterinin malı, yalnız onun işine']);
    expect([serbestNotlari({ disarida: 0, revizyon: null, malzeme }), serbestNotlari({ disarida: null, revizyon: null, malzeme })]).toEqual([[], []]);
  });

  it('5221: fasondan dönecek miktar notu birimiyle; sıfırda ve görmeyende (null) yok; özet ayrı sayar, eksik sayısı şişmez', () => {
    expect(fasondanNotlari(satir(5, 'YM-5', { fasondan: 10 }))).toEqual(['10 kg fasondan gelecek, günü belirsiz']);
    expect([fasondanNotlari(satir(5, 'YM-5', { fasondan: 0 })), fasondanNotlari(satir(5, 'YM-5'))]).toEqual([[], []]);
    const c = { ...RAPOR, satirlar: [...RAPOR.satirlar, satir(5, 'YM-5', { fasondan: 10 })] };
    expect(mrpOzeti(c)).toEqual({ malzeme: 5, eksik: 2, fasondan: 1, ilkEksikGunu: '2026-11-04' });
  });

  it('4620 D7d2a: hazır lot notu; düşülen "brütten düşüldü" ve OP ile, emir no ekte; şartlı ve belirsiz "düşülmedi"; lot yoksa not yok', () => {
    const h = { lotNo: 'UL-ORN-1', emirId: 1, emirNo: 'E-1', emirAdet: 100, opNo: 20, adet: 40, dusulen: 40, neden: null, dugum: null };
    expect(lotNotlari({ hazirLotlar: [h] })).toEqual([{ metin: "UL-ORN-1 OP20'de 40 adet hazır, brütten düşüldü; Planlama onayı bekliyor", ek: 'E-1' }]);
    expect(lotNotlari({ hazirLotlar: [{ ...h, adet: 40, dusulen: 25 }] })).toEqual([{ metin: "UL-ORN-1 OP20'de 25 adet hazır, brütten düşüldü; Planlama onayı bekliyor", ek: 'E-1' }]);
    expect(lotNotlari({ hazirLotlar: [{ ...h, dusulen: 0, neden: 'sartli' }] })).toEqual([{ metin: "UL-ORN-1 OP20'de 40 adet şartlı, düşülmedi", ek: 'E-1' }]);
    expect(lotNotlari({ hazirLotlar: [{ ...h, opNo: null, dusulen: 0, neden: 'belirsiz' }] })).toEqual([{ metin: 'UL-ORN-1 40 adet, son adımı belirsiz, düşülmedi', ek: 'E-1' }]);
    expect(lotNotlari({ hazirLotlar: [{ ...h, dusulen: 0, neden: 'dalda' }] })).toEqual([{ metin: "UL-ORN-1 OP20'de 40 adet, bir dalın içinde, düşülmedi", ek: 'E-1' }]);
    expect(lotNotlari({ hazirLotlar: [] })).toEqual([]);
    const agacta = { ...h, emirId: null, emirNo: null, emirAdet: null, dusulen: 6, adet: 6, dugum: { id: 9, kod: 'YM-1' } };
    expect(lotNotlari({ hazirLotlar: [agacta] })).toEqual([{ metin: "UL-ORN-1 OP20'de 6 adet hazır, brütten düşüldü; Planlama onayı bekliyor", ek: 'ağaçta (YM-1)' }]);
    expect(lotNotlari({ hazirLotlar: [{ ...agacta, dugum: { id: 9, kod: null } }] })[0]?.ek).toBe('ağaçta');
    expect(lotNotlari({ malzeme: { id: 9 }, hazirLotlar: [agacta] })[0]?.ek, 'düğümün kendi satırında kendine atıf yok').toBe('ağaçta');
    expect(lotNotlari({ malzeme: { id: 10 }, hazirLotlar: [agacta] })[0]?.ek, 'yaprak satırında YM kodu kalır').toBe('ağaçta (YM-1)');
  });

  it('süzgeç: eksik, ağaçtan ve Türkçe büyük-küçük harfe duyarsız arama', () => {
    const kodlar = (l: MrpSatiri[]) => l.map((s) => s.malzeme.kod);
    expect(kodlar(suz(RAPOR.satirlar, 'eksik', ''))).toEqual(['YM-1', 'HM-1', 'HM-2']);
    expect(kodlar(suz([...RAPOR.satirlar, satir(5, 'YM-5', { fasondan: 10 }), satir(6, 'YM-6', { net: null, fasondan: 2 }), satir(7, 'YM-7', { fasondan: 0 })], 'eksik', '')), '5221 K23')
      .toEqual(['YM-1', 'HM-1', 'HM-2', 'YM-5', 'YM-6']);
    expect(kodlar(suz(RAPOR.satirlar, 'agac', ''))).toEqual(['YM-1', 'HM-1']);
    expect(kodlar(suz(RAPOR.satirlar, 'tum', 'çi'))).toEqual(['Çİ-3']);
    expect(kodlar(suz(RAPOR.satirlar, 'tum', '  hm-2 '))).toEqual(['HM-2']);
  });
});
