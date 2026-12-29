import { basamakFiyati, evaluate, hedefKuru, itemCost, vsLast } from './calc.ts';
import { parseNum } from './util.ts';
import { teklifFirmasi } from './teklif-listesi.ts';
import type { Currency, PurchaseRequest, Quote } from './tipler.ts';

// 4418: teklif toplama sayfasının kalem x tedarikçi tablosu ve aşaması. Saf hesap; fiyat görmeyende fiyat alanları boştur (sıfır yazılmaz).
// tl: döviz teklifte birim fiyatın TL karşılığı (TL teklifte null); sonAlis: net birim fiyatın son alışa göre yüzdesi (D9).
// fiyat talep miktarında geçerli birim fiyattır (kademeli teklifte düştüğü basamak, 3181); basamak o basamağın eşiği, yoksa null.
// 4510: hedefFiyat birim fiyatın karşılaştırma para birimindeki karşılığı (teklif aynı para birimindeyse null); bugunBirim iskonto,
// avans ve vade sonrası bugünkü birim maliyet, karşılaştırma para biriminde (karar hesabının itemCost'u, aynı kurla); bugunEnIyi en
// düşük bugünkü birim maliyet. Karşılaştırma kuru yoksa ikisi de null (kur uydurulmaz).
export interface MatrisHucresi {
  teklif: Quote | null; fiyat: number | null; paraBirimi: string | null; terminGun: number | null; enIyi: boolean; secili: boolean; tl: number | null; sonAlis: number | null; basamak: number | null;
  /** Alınacak miktarın (en az miktar dahil) tutarı, teklif para biriminde, iskontosuz. */
  tutar: number | null;
  /** Teklifin en az miktarı talepten büyükse o miktar; tutar onunladır. */
  enAz: number | null;
  hedefFiyat: number | null; bugunBirim: number | null; bugunEnIyi: boolean; faizYok: boolean;
  // 4508: bu firmanın seçimli teklif isteği kalemi içermiyor; hücre "İstenmedi", fiyat girişi kapalı. Yalnız gösterimdir: tek tedarikçi
  // uygunluğu ve maliyet kıyası talebin bütün kalemlerine göre kalır (calc.ts evaluate).
  istenmedi: boolean;
}
export interface MatrisSatiri { kalemId: string; ad: string; miktar: string; birim: string; hucreler: Record<string, MatrisHucresi> }

export function teklifMatrisi(r: PurchaseRequest, firmaIdleri: readonly string[], fiyatGorur: boolean, hedef: Currency = 'TRY'): MatrisSatiri[] {
  const teklifler = (r.quotes ?? []).filter((q) => q.source !== 'siparis');
  const a = r.award;
  const ev = fiyatGorur ? evaluate(r) : null;
  const hk = ev ? hedefKuru(r, hedef, ev.set) : null;
  return (r.items ?? []).map((k) => {
    const hucreler: Record<string, MatrisHucresi> = {};
    for (const f of firmaIdleri) {
      const q = teklifler.find((x) => teklifFirmasi(x) === f) ?? null;
      const istek = (r.rfqs ?? []).find((x) => x.supplierId === f);
      const istenmedi = !!istek?.items && !istek.items.includes(k.id);
      const p = q?.prices[k.id];
      const secili = !!q && !!a && (a.mode === 'split' ? a.splits?.[k.id] === q.id : a.quoteId === q.id);
      const gecerli = fiyatGorur && q && p !== undefined && p > 0 ? basamakFiyati(q, k.id, parseNum(k.qty) || 0) : null;
      const fiyat = gecerli?.unit ?? null;
      const x = q && ev ? ev.all.find((y) => y.q.id === q.id) : undefined;
      const net = x && fiyat !== null ? itemCost(x, k) : null;
      const tl = x && fiyat !== null && q?.currency !== 'TRY' ? fiyat * x.c.rate : null;
      // Teklif zaten seçilen para birimindeyse bölen teklifin kendi kuru: vadesiz, iskontosuz kalemde bugünkü maliyet birim fiyata eşit.
      const bolen = x && q?.currency === hedef ? x.c.rate : hk;
      const hedefFiyat = x && fiyat !== null && hk !== null && q?.currency !== hedef ? (fiyat * x.c.rate) / hk : null;
      const bugunBirim = net !== null && bolen !== null ? net / bolen : null;
      hucreler[f] = { teklif: q, fiyat, paraBirimi: q?.currency ?? null, terminGun: q?.leadDays ?? null, enIyi: false, secili, tl, sonAlis: net === null ? null : vsLast(r, k, net)?.pct ?? null, basamak: gecerli?.tier ?? null, tutar: gecerli?.line ?? null, enAz: gecerli?.alinan ?? null,
        hedefFiyat, bugunBirim, bugunEnIyi: false, faizYok: x?.c.faizYok ?? false, istenmedi };
    }
    // Karar hesabıyla aynı kur (x.c.rate; tl alanı): bugünkü maliyetle iki farklı kur kullanılmaz (4510 Risk 3).
    const tl = (h: MatrisHucresi) => (h.fiyat === null ? null : h.teklif?.currency === 'TRY' ? h.fiyat : h.tl);
    const enDusuk = Math.min(...Object.values(hucreler).flatMap((h) => tl(h) ?? []));
    for (const h of Object.values(hucreler)) h.enIyi = tl(h) !== null && tl(h) === enDusuk && Object.values(hucreler).filter((x) => tl(x) !== null).length > 1;
    // Ekrandaki hassasiyette (kuruş) karşılaştırılır: yuvarlanınca eşit görünen iki değerden biri etiket almaz, ikisi de alır.
    const kurus = (n: number) => Math.round(n * 100);
    const bugunler = Object.values(hucreler).flatMap((h) => (h.bugunBirim === null ? [] : [kurus(h.bugunBirim)]));
    const enDusukBugun = Math.min(...bugunler);
    for (const h of Object.values(hucreler)) h.bugunEnIyi = bugunler.length > 1 && new Set(bugunler).size > 1 && h.bugunBirim !== null && kurus(h.bugunBirim) === enDusukBugun;
    return { kalemId: k.id, ad: k.name, miktar: String(k.qty), birim: k.unit, hucreler };
  });
}

export const PARA_ADI: Record<Currency, string> = { TRY: 'TL', USD: 'USD', EUR: 'EUR', GBP: 'GBP' };
/** Bugünkü birim maliyetin altındaki not: neye göre hesaplandığı (vade, avans), faiz yoksa vadenin katılmadığı. */
export function faizsizNotu(q: Quote, faizYok: boolean): string {
  const girilen = parseNum(q.payDays), gun = girilen ?? 0, avans = parseNum(q.advancePct) ?? 0;
  if (faizYok) return 'vade katılmadı: faiz yok';
  if (girilen === null && avans < 100) return 'vade girilmedi, peşin sayıldı';
  if (gun <= 0 || avans >= 100) return 'peşin; iskonto dahil';
  return `${String(gun)} gün vade${avans > 0 ? `, %${String(avans)} avans` : ''}; iskonto dahil`;
}

export const TOPLAMA_ASAMALARI = ['Tedarikçi seç', 'Gönder', 'Fiyat topla', 'Seç', 'Onay', 'Sipariş'] as const;
// 4450: tedarikçi eklenmiş ama hiçbirine form ya da e-posta gitmemişse ve teklif yoksa şimdiki adım Gönder'dir.
export function toplamaAsamasi(r: PurchaseRequest, onaylandi: boolean): number {
  const teklif = (r.quotes ?? []).filter((q) => q.source !== 'siparis').length;
  const istek = (r.rfqs ?? []).length + teklif;
  const sorulan = (r.rfqs ?? []).filter((x) => x.sentAt).length + teklif;
  if (r.status === 'ordered' || r.status === 'received') return TOPLAMA_ASAMALARI.length;
  if (r.status === 'approval') return onaylandi ? 5 : 4;
  if (r.status === 'eval') return 3;
  return istek === 0 ? 0 : sorulan === 0 ? 1 : 2;
}
