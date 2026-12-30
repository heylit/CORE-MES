import { backend, canWrite, FIRMA_KARTLARI, retNedeni, S, saveRequest, settings, yazimSonucu } from './store.ts';
import { kaydedilecekKur } from './calc.ts';
import { teklifKilidi } from './teklif-kilidi.ts';
import { taslakHatasi } from './teklif-yazimi.ts';
import type { PurchaseRequest } from './tipler.ts';
import { topluKayit, type TopluSutun } from './toplu-teklif.ts';
import { toast } from './ui.ts';
import { todayStr, uid } from './util.ts';

export const firmaKartAdi = (id: string): string => S.suppliers[id]?.name ?? FIRMA_KARTLARI.find((f) => f.id === id)?.ad ?? '';
/** `kimlikler`: verilen taslakların sırasıyla teklif kimlikleri (yeni teklifinki kayıtta doğar). */
/** `kurEksik`: teklif gününün kuru finansta yok, teklife yazılmalı; form Kur kutusunu işaretler. */
export type KayitSonucu = { hata: string; kurEksik?: boolean } | { hata: null; talep: PurchaseRequest; kimlikler: (string | null)[] };

/** Taslaklar tek yazımda kaydedilir: biri reddedilirse hiçbiri yazılmaz, ekran yazılanı tutar ve nedeni gösterir. */
export async function teklifleriKaydet(r: PurchaseRequest, taslaklar: readonly TopluSutun[], ad: (sutun: number) => string = () => ''): Promise<KayitSonucu> {
  if (!canWrite()) return { hata: 'Teklif yazma yetkiniz yok.' };
  const kilit = taslaklar.map((c) => teklifKilidi(r, c.qid)).find((x) => x !== null);
  if (kilit) return { hata: kilit };
  const set = settings(), h = taslakHatasi(taslaklar, set, ad);
  if (h !== null) return { hata: h };
  const k = topluKayit(r, taslaklar, set, S.suppliers, firmaKartAdi), eski = new Set(r.quotes.map((q) => q.id)), yeniler = k.talep.quotes.filter((q) => !eski.has(q.id)).map((q) => q.id);
  const kimlikler = taslaklar.map((c) => c.qid ?? (Object.keys(c.prices).length ? yeniler.shift() ?? null : null));
  if (!k.eklenen && !k.guncellenen) return { hata: null, talep: r, kimlikler };
  saveRequest(k.talep, k.gunluk);
  if (!(await yazimSonucu('requests', r.id))) {
    const neden = retNedeni('requests', r.id);
    if (neden === null) return { hata: 'Teklif kaydedilemedi. Yazdıklarınız duruyor; güncel teklifi kontrol edip yeniden kaydedin.' };
    // Kuru finanstan yalnız sunucu arar; bulamazsa ilk o söyler. Neden kursuz döviz teklifindeyken kuru anlatıyorsa kutu da işaretlenir.
    const kurEksik = / kuru yok;/.test(neden) && taslaklar.some((c) => kaydedilecekKur(c.currency, c.fxRate, set, c.date || todayStr()) === null);
    return { hata: `Teklif kaydedilemedi: ${neden.replace(/\.?$/, '.')} Yazdıklarınız duruyor.`, ...(kurEksik ? { kurEksik } : {}) };
  }
  // PDF, teklif sunucuya yazıldıktan sonra ona bağlanır.
  for (const x of k.pdfEkleri) void backend.teklifEkiBagla(r.id, x.qid, uid(), { ozet: x.pdf.ozet, dosyaAdi: x.pdf.ad }).then((l) => { if (l) toast('PDF teklife eklendi'); });
  return { hata: null, talep: S.requests[r.id] ?? k.talep, kimlikler };
}
