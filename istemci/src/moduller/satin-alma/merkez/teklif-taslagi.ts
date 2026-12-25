import { kaydedilecekKur, liveRate } from './calc.ts';
import { teklifFirmasi } from './teklif-listesi.ts';
import { teklifMatrisi, type MatrisSatiri } from './teklif-matrisi.ts';
import { teklifSartlari, type SartSatiri } from './teklif-sartlari.ts';
import type { Currency, PurchaseRequest, Settings } from './tipler.ts';
import { sutunTeklifi, type TopluSutun } from './toplu-teklif.ts';
import { todayStr } from './util.ts';

// 5130: giriş açıkken karşılaştırma tablosu yazılan değerlerle yaşar: girilen tedarikçinin kayıtlı teklifi yerine sütunun o anki
// hâli hesaba girer, "En düşük" işaretleri öteki tedarikçilerle birlikte güncellenir. Kayıt değişmez, talebin kopyası hesaplanır.
export interface TeklifTaslagi { firmaId: string; sutun: TopluSutun; /** Sütun her değiştiğinde artar: hesap önbelleği (calc.ts evaluate) talebin zaman damgasına göre tutulur. */ surum: number }
export interface TeklifGorunumu { matris: MatrisSatiri[]; sartlar: SartSatiri[]; /** Döviz taslakta kur ne girilmiş ne finansta var: TL karşılığı bilinmez. */ kurYok: boolean }

const TL_SARTLARI: readonly string[] = ['toplam-tl', 'net', 'son-alis'];

export function teklifGorunumu(r: PurchaseRequest, taslak: TeklifTaslagi | null, firmaIdleri: readonly string[], fiyatGorur: boolean, hedef: Currency, bugun: string, set: Settings): TeklifGorunumu {
  if (!taslak) return { matris: teklifMatrisi(r, firmaIdleri, fiyatGorur, hedef), sartlar: teklifSartlari(r, firmaIdleri, fiyatGorur, bugun), kurYok: false };
  const c = taslak.sutun;
  const kur = kaydedilecekKur(c.currency, c.fxRate, set, c.date || todayStr());
  const q = { ...sutunTeklifi(c), fxRate: kur };
  const digerleri = (r.quotes ?? []).filter((x) => x.source === 'siparis' || (x.id !== c.qid && teklifFirmasi(x) !== taslak.firmaId));
  const damga = -2 * taslak.surum;
  const taslaksiz: PurchaseRequest = { ...r, quotes: digerleri, updatedAt: damga - 1 };
  // Fiyatı girilmemiş yeni teklif henüz teklif değildir: hücreler "Bekleniyor" kalır, karşılaştırmaya girmez.
  if (c.qid === null && !Object.keys(c.prices).length) return { matris: teklifMatrisi(taslaksiz, firmaIdleri, fiyatGorur, hedef), sartlar: teklifSartlari(taslaksiz, firmaIdleri, fiyatGorur, bugun), kurYok: false };
  const taslakli: PurchaseRequest = { ...r, quotes: [...digerleri, q], updatedAt: damga };
  const matris = teklifMatrisi(taslakli, firmaIdleri, fiyatGorur, hedef), sartlar = teklifSartlari(taslakli, firmaIdleri, fiyatGorur, bugun);
  if (kur !== null || liveRate(c.currency, set) !== null) return { matris, sartlar, kurYok: false };
  // Kur bilinmiyorsa 1 sayılıp ucuz görünmesin: işaretler ötekiler arasında verilir, taslağın yalnız kendi para birimindeki değerleri kalır.
  const f = taslak.firmaId;
  const mDiger = teklifMatrisi(taslaksiz, firmaIdleri, fiyatGorur, hedef), sDiger = teklifSartlari(taslaksiz, firmaIdleri, fiyatGorur, bugun);
  return {
    kurYok: true,
    matris: matris.map((m, i) => ({ ...m, hucreler: { ...mDiger[i]!.hucreler, [f]: { ...m.hucreler[f]!, tl: null, sonAlis: null, hedefFiyat: null, bugunBirim: null, enIyi: false, bugunEnIyi: false } } })),
    sartlar: sartlar.map((s, i) => {
      const h = s.hucreler[f];
      if (!h) return s;
      // Tutar satırlarında işaret TL ile verilir; gün, garanti gibi kura bağlı olmayan satırlar aynen kalır.
      if (TL_SARTLARI.includes(s.anahtar)) return { ...s, hucreler: { ...sDiger[i]!.hucreler, [f]: { metin: 'kur yok', enIyi: false } } };
      if (s.anahtar === 'nakliye') return { ...s, hucreler: { ...sDiger[i]!.hucreler, [f]: { ...h, enIyi: false } } };
      return s.anahtar === 'toplam' ? { ...s, hucreler: { ...s.hucreler, [f]: { metin: h.metin, enIyi: false } } } : s;
    }),
  };
}
