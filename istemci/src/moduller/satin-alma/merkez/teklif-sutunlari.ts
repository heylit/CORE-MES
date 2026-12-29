import { kalemTermini, kurVar, supName, validity, type EvalRow } from './calc.ts';
import { talepRehberi } from './onayli-ekran.ts';
import { S } from './store.ts';
import { kararAtamasi } from './talep-ailesi.ts';
import { digerParcalar } from './aile.ts';
import { kayitsizMi, kisaFirmaAdi, teklifFirmasi, type FirmaSatiri } from './teklif-listesi.ts';
import type { PurchaseRequest, Quote, RequestItem } from './tipler.ts';
import { addDays, dayDiff, fmtDate, norm, todayStr } from './util.ts';

// Karşılaştırma tablosunun sütunu bir tekliftir: aynı firmanın iki para birimindeki teklifi iki sütundur, teklifi beklenen firma boş sütundur.
export interface TeklifSutunu { anahtar: string; firmaId: string; ad: string; /** Başlıkta duran ad: şirket türü düşer, uzun unvan kısalır. */ kisa: string; sira: number; q: Quote | null; f: FirmaSatiri }
/** Firmanın bu talepteki teklifleri, giriliş sırasıyla. */
export const teklifleri = (r: PurchaseRequest, firmaId: string): Quote[] => (r.quotes ?? []).filter((q) => q.source !== 'siparis' && teklifFirmasi(q) === firmaId);
export function teklifSutunlari(r: PurchaseRequest, firmalar: readonly FirmaSatiri[]): TeklifSutunu[] {
  return firmalar.flatMap((f): TeklifSutunu[] => {
    const l = teklifleri(r, f.firmaId);
    if (!l.length) return [{ anahtar: f.firmaId, firmaId: f.firmaId, ad: f.ad, kisa: kisaFirmaAdi(f.ad), sira: 0, q: null, f }];
    return l.map((q, i) => ({ anahtar: i ? `${f.firmaId}~${q.id}` : f.firmaId, firmaId: f.firmaId, ad: l.length > 1 ? `${f.ad} (${String(i + 1)})` : f.ad, kisa: `${kisaFirmaAdi(f.ad)}${l.length > 1 ? ` (${String(i + 1)})` : ''}`, sira: i, q, f }));
  });
}
/** Ayrılan parçada teklif kimlikleri yenidir; sütun aynı firmanın aynı sıradaki teklifidir. */
export const parcadakiTeklif = (p: PurchaseRequest, s: TeklifSutunu): Quote | null => teklifleri(p, s.firmaId)[s.sira] ?? null;

const masrafi = (q: Quote): number => (q.deliveryIncluded ? 0 : q.shipping || 0) + (q.otherCost || 0) + (q.thirdPartyCost ?? 0);
const kararda = (r: PurchaseRequest, q: Quote): boolean => r.status !== 'cancelled' && Object.values(kararAtamasi(r)).includes(q.id);
/**
 * Bölünen teklifin nakliyesi ve masrafı tek parçanın kararında sayılır (kural sunucunundur). Bu parçada sıfır görünen masrafın nerede olduğu;
 * oradaki karar kalktıysa ya da iki kararda iki ayrı masraf varsa `uyari`: tutar eksik ya da iki kez sayılmış olabilir.
 */
export function masrafYeri(r: PurchaseRequest, s: Pick<TeklifSutunu, 'firmaId' | 'sira' | 'q'>): { metin: string; uyari: boolean } | null {
  const q = s.q;
  if (!q) return null;
  for (const p of digerParcalar(r)) {
    const k = teklifleri(p, s.firmaId)[s.sira];
    // Bölündükten sonra yalnız bir parçada karta bağlanan firma: sunucu iki teklifi eşlemez, masrafı kişi karşılaştırır.
    if (!k && kararda(r, q) && p.quotes.some((x) => kayitsizMi(teklifFirmasi(x)) !== kayitsizMi(s.firmaId) && norm(supName(x)) === norm(supName(q)) && masrafi(x) + masrafi(q) > 0 && kararda(p, x))) {
      return { metin: `Nakliyesi ve masrafı ${p.no} talebindekiyle karşılaştırılamadı; elle bakın`, uyari: true };
    }
    if (!k || masrafi(k) === 0) continue;
    if (masrafi(q) === 0 && kararda(p, k)) return { metin: `Nakliyesi ve masrafı ${p.no} talebinde`, uyari: false };
    if (masrafi(q) === 0 && kararda(r, q)) return { metin: `Nakliyesi ve masrafı ${p.no} talebinde kaldı, oradaki karar kalktı; bu tutara girmedi`, uyari: true };
    if (masrafi(q) > 0 && masrafi(q) !== masrafi(k) && kararda(p, k) && kararda(r, q)) return { metin: `Nakliyesi ya da masrafı ${p.no} talebinde de var; aynı teslimatsa birinden çıkarın`, uyari: true };
  }
  return null;
}
/** Kararın tedarikçilerinde masrafı eksik ya da iki kez sayılmış olabilecekler; onaylayan ve siparişi veren görür. */
export const masrafUyarilari = (r: PurchaseRequest): string[] => (r.quotes ?? []).flatMap((q) => {
  const l = teklifleri(r, teklifFirmasi(q)), sira = l.indexOf(q);
  const m = sira < 0 ? null : masrafYeri(r, { firmaId: teklifFirmasi(q), sira, q });
  return m?.uyari ? [`${supName(q)}${l.length > 1 ? ` (${String(sira + 1)})` : ''}: ${m.metin}`] : [];
});

/** Birim fiyatın TL'si: iskontolar ve kur sonrası, vade ve nakliye hariç. Son alışla bu sayı kıyaslanır. */
export const birimTL = (x: EvalRow, kalemId: string): number | null => { const l = x.c.lines[kalemId]; return l ? l.unit * x.c.unitTRY : null; };
/** Kalemin bu teklifle ihtiyaç tarihini kaç gün kaçırdığı; kaçırmıyorsa ya da termin bilinmiyorsa null. */
export function kalemGecikmesi(r: PurchaseRequest, q: Quote, it: Pick<RequestItem, 'id'>): number | null {
  const g = kalemTermini(q, it.id);
  if (!r.needDate || g === null) return null;
  const d = dayDiff(r.needDate, addDays(r.award?.orderDate || todayStr(), g));
  return d > 0 ? d : null;
}
/** Tedarikçi kutusundaki uyarılar, önem sırasıyla; hiçbiri seçimi kendiliğinden engellemez (teknik uygunluk dışında). */
export function sutunUyarilari(r: PurchaseRequest, s: TeklifSutunu, bugun: string): string[] {
  const l: string[] = [], istek = r.rfqs?.find((x) => x.supplierId === s.firmaId);
  if (s.q) {
    const v = validity(s.q);
    if (s.q.compliant === false) l.push('Teknik şartlara uygun değil');
    if (v !== null && v < 0) l.push('Teklifin süresi doldu');
    else if (v !== null && v <= 5) l.push(`Teklif ${String(v)} gün geçerli`);
    if (!kurVar(r, s.q)) l.push(`${s.q.currency} kuru yok`);
  } else if (istek && s.f.sonGun !== null && s.f.sonGun < bugun) l.push(`Son gün ${fmtDate(s.f.sonGun)} geçti`);
  const m = masrafYeri(r, s);
  if (m) l.push(m.metin);
  if (istek?.yenidenGonderilecek) l.push('Yeniden gönderilecek');
  if (kayitsizMi(s.firmaId)) l.push('Kayıtlı değil');
  if (S.suppliers[s.firmaId]?.status === 'suspended') l.push('Askıda');
  const g = talepRehberi(r, s.firmaId);
  if (g) {
    if (g.sinif === 'sartli') l.push(`Şartlı onaylı: ${g.sartlar.join('; ')}`);
    l.push(...g.uyarilar);
    if (g.musteri && g.musteri.durum !== 'onayli') l.push(g.musteri.durum === 'onaysiz' ? `${g.musteri.ad}: onaysız` : g.musteri.durum === 'sartli' ? `${g.musteri.ad}: şartlı` : `${g.musteri.ad} onayı yok`);
  }
  return [...new Set(l)];
}

const SAPMA_KATI = 10;
/** Fiyat son alışın on katı ya da onda biriyse ondalık işareti yanlış okunmuş olabilir; engellemez, işaretler. */
export function fiyatSapmasi(tl: number | null, son: number | null): string | null {
  if (tl === null || son === null || tl <= 0 || son <= 0) return null;
  const kat = tl >= son ? tl / son : son / tl;
  return kat < SAPMA_KATI ? null : `Son alıştan ${String(Math.round(kat))} kat ${tl >= son ? 'yüksek' : 'düşük'}; ondalık işaretini kontrol edin`;
}
