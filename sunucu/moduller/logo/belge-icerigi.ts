import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { LogoBelgeIcerigi, LogoBelgeIcerigiCevabi, LogoBelgeIcerikTuru } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import type { KopruIstemcisi } from './kopru.ts';

// 4172-6: Logo belge içeriği okuması (yardımcı EkBelgeIcerigi.cs, GET /api/Document/{tur}/{ref}). Yalnız okur; "Logo: belge içeriği
// okuması" anahtarıyla açılır (varsayılan kapalı). Fiyatı göremeyen kişiye tutar alanları hiç dönmez (null).

export const BELGE_ICERIGI_AYARI = 'logo.belge-icerigi-okumasi';

const nesneMi = (d: unknown): d is Record<string, unknown> => d !== null && typeof d === 'object' && !Array.isArray(d);
const kayitNo = (d: unknown): number | null => (typeof d === 'number' && Number.isSafeInteger(d) && d > 0 ? d : null);
const tam = (d: unknown): number | null => (typeof d === 'number' && Number.isSafeInteger(d) ? d : null);
const metin = (d: unknown): string | null => (typeof d === 'string' && d.trim() !== '' ? d.trim() : null);
const tarih = (d: unknown): string | null => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null);
// Sayı ondalık metne çevrilir (üslü yazım sözleşmeye uymaz); sayı değilse null.
export function sayiMetni(d: unknown): string | null {
  if (typeof d !== 'number' || !Number.isFinite(d)) return null;
  const m = String(d);
  if (!m.includes('e')) return m;
  const k = d.toFixed(6).replace(/\.?0+$/, '');
  return /^-?\d+(\.\d+)?$/.test(k) ? k : null;
}

// Biçim dışı cevap null (okunamadı sayılır). Fiyat görünmüyorsa tutar alanları null.
export function belgeIceriginiAyikla(g: unknown, tur: LogoBelgeIcerikTuru, fiyat: boolean): LogoBelgeIcerigi | null {
  if (!nesneMi(g) || g['type'] !== tur || !Array.isArray(g['lines'])) return null;
  const ref = kayitNo(g['logicalRef']);
  if (ref === null) return null;
  const f = (d: unknown): string | null => (fiyat ? sayiMetni(d) : null);
  const satirlar: LogoBelgeIcerigi['satirlar'] = [];
  for (const s of g['lines'] as unknown[]) {
    if (!nesneMi(s)) return null;
    const r = kayitNo(s['logicalRef']);
    const miktar = sayiMetni(s['amount']);
    if (r === null || miktar === null) return null;
    satirlar.push({
      logoKayitNo: r, kod: metin(s['code']), ad: metin(s['name']), miktar, birim: metin(s['unitCode']),
      fiyat: f(s['price']), dovizFiyati: f(s['currencyPrice']), dovizTuru: tam(s['currencyType']), satirKuru: f(s['lineRate']), tutar: f(s['total']), kdvOrani: sayiMetni(s['vatRate']), karsilanan: sayiMetni(s['meetAmount']), siparisNo: metin(s['orderNo']),
      // 4667: tür yalnız yardımcı okuduğunu söylerse (lineTypeKnown) alınır; eski yardımcının sabit 0'ı malzeme sayılmaz.
      ...(tur === 'talep' ? { aciklama: metin(s['description']), satirTuru: g['lineTypeKnown'] === true ? tam(s['lineType']) : null } : {}),
    });
  }
  return {
    tur, logoKayitNo: ref, no: metin(g['number']), belgeNo: metin(g['docNumber']), tarih: tarih(g['date']), iptal: g['cancelled'] === true,
    cariKodu: metin(g['arpCode']), cariAdi: metin(g['arpName']), odemePlani: metin(g['paymentPlanCode']), projeKodu: metin(g['projectCode']),
    // 4540 (1): yalnız talepte; fişi açan Logo kullanıcısı (yardımcıda sistem veritabanı ayarı yoksa gelmez).
    ...(tur === 'talep' ? { olusturan: metin(g['createdBy']) } : {}),
    dovizTuru: tam(g['currencyType']), kur: f(g['rate']), brut: f(g['grossTotal']), iskonto: f(g['totalDiscounts']), kdv: f(g['totalVat']), net: f(g['netTotal']),
    satirlar,
  };
}

export async function belgeIcerigiAcik(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, BELGE_ICERIGI_AYARI)) === true;
}

export async function belgeIcerigiOku(
  vt: Pick<Veritabani, 'tx'>, kopru: KopruIstemcisi | null, tur: LogoBelgeIcerikTuru, ref: number, fiyat: boolean,
): Promise<LogoBelgeIcerigiCevabi> {
  const bos = { fiyatGorunur: fiyat, belge: null };
  if (!(await vt.tx(belgeIcerigiAcik))) return { durum: 'kapali', ileti: 'Logo belge içeriği okuması kapalı (Sistem Ayarları).', ...bos };
  if (kopru === null) return { durum: 'ortam-degiskeni-yok', ileti: 'Logo yardımcısının adresi tanımlı değil.', ...bos };
  // 404 belge yok demektir: bos değer null verilir; eski yardımcıda da uç yoktur, ikisi de "bulunamadı" olur (yazma yok, yanlış eylem doğmaz).
  const r = await kopru.ekOku<LogoBelgeIcerigi | null>(`/api/Document/${tur}/${String(ref)}`, (g) => belgeIceriginiAyikla(g, tur, fiyat), null);
  if (r.tur !== 'basarili') return { durum: 'hata', ileti: r.ileti, ...bos };
  if (r.veri === null) return { durum: 'yok', ileti: 'Belge Logo\'da bulunamadı.', ...bos };
  return { durum: 'tamam', ileti: null, fiyatGorunur: fiyat, belge: r.veri };
}
