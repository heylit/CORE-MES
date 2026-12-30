import { evaluate, kiyaslanamaz, kurVar, odenecekNotlari, oncekiAlislar, planCost, supName } from './calc.ts';
import type { Atama } from './karar-matrisi.ts';
import { secilemezSatir } from './alternatif.ts';
import { birimTL, kalemGecikmesi } from './teklif-sutunlari.ts';
import { gecerliKosul } from './teklif-yazimi.ts';
import type { Currency, PurchaseRequest, RequestItem } from './tipler.ts';
import { addDays, fmtDate, todayStr } from './util.ts';

/** Seçimden doğacak tek sipariş: kim, kaç kalem, ne zaman, kaça. */
export interface OzetSiparisi {
  teklifId: string; ad: string; kalem: number; odenecek: number;
  /** Teklifin parası ve hesapta kullanılan kuru: sipariş bu parayla verilir. */
  birim: Currency; kur: number;
  /** Nakliye ve ek masraf (TL); başkasına ödenen de içindedir. */
  masraf: number;
  /** En geç gelecek kalemin günü; hiçbir kalemin termini yoksa null. */
  sonTeslim: string | null; gecikme: number; vade: string; teslimat: string;
}
export interface KararOzeti {
  kalem: number; odenecek: number; masraf: number;
  /** Başkasına ödenen kısım ve peşin değer. */
  notlar: string[];
  /** Son alışla kıyaslanabilen kalemlerde birim fiyat farkı (TL, nakliye hariç); kıyaslanacak alış yoksa null. */
  fark: number | null; yuzde: number | null; kiyasli: number;
  /** İhtiyaç tarihini kaçıran kalem sayısı, en uzun gecikme ve bunlardan kaçında hiçbir teklifin yetişmediği. */
  ihtiyac: string | null; geciken: number; enGec: number; caresiz: number;
  /** Teslim süresi yazılmamış kalem: yetişip yetişmediği bilinmez. */
  terminsiz: number;
  siparisler: OzetSiparisi[];
}

/** Karşılaştırılabilir son alış; başka birimden ya da kuru bilinmeyen alış kıyaslanmaz. */
const kiyasAlisi = (r: PurchaseRequest, it: RequestItem) => { const e = oncekiAlislar(r, it).at(-1); return e && e.unitTRY > 0 && kiyaslanamaz(it, e) === null ? e : null; };

/** Seçilen (ya da onaya giden) kalemlerin özeti; hesap karar tutarıyla aynı yerdendir. */
export function kararOzeti(r: PurchaseRequest, atama: Atama): KararOzeti {
  const ev = evaluate(r), satiri = (id: string | undefined) => ev.all.find((x) => x.q.id === id), secilen = r.items.filter((it) => satiri(atama[it.id]));
  const plan = planCost({ ...r, items: secilen }, ev.all, atama);
  const o: KararOzeti = { kalem: secilen.length, odenecek: plan.odenecek, notlar: odenecekNotlari(plan), masraf: 0, fark: null, yuzde: null, kiyasli: 0, ihtiyac: r.needDate || null, geciken: 0, enGec: 0, caresiz: 0, terminsiz: 0, siparisler: [] };
  let once = 0, simdi = 0;
  for (const it of secilen) {
    const x = satiri(atama[it.id])!, son = kiyasAlisi(r, it), net = kurVar(r, x.q) && (x.q.altResults?.[it.id]?.sonuc ?? 'ayni') === 'ayni' ? birimTL(x, it.id) : null, gec = kalemGecikmesi(r, x.q, it);
    if (son && net !== null) { once += son.unitTRY * (it.qty ?? 0); simdi += net * (it.qty ?? 0); o.kiyasli++; }
    if (gecerliKosul(x.q, it.id).lead === null) o.terminsiz++;
    if (gec === null) continue;
    o.geciken++; o.enGec = Math.max(o.enGec, gec);
    const yetisen = ev.elig.some((y) => y.q.prices[it.id] !== undefined && gecerliKosul(y.q, it.id).lead !== null && kalemGecikmesi(r, y.q, it) === null && kurVar(r, y.q) && !secilemezSatir(y.q, it.id));
    if (!yetisen) o.caresiz++;
  }
  if (o.kiyasli) { o.fark = simdi - once; o.yuzde = once ? ((simdi - once) / once) * 100 : null; }
  o.siparisler = plan.groups.map((g): OzetSiparisi => {
    const q = g.x.q, k = g.items.map((it) => gecerliKosul(q, it.id)), gun = k.flatMap((y) => (y.lead === null ? [] : [y.lead])), vade = k.map((y) => y.pay ?? 0), enAz = Math.min(...vade), enCok = Math.max(...vade);
    const masraf = (g.x.c.ship + g.x.c.other) * g.x.c.rate;
    return {
      teklifId: q.id, ad: supName(q), kalem: g.items.length, odenecek: g.odenecek, birim: q.currency, kur: g.x.c.rate, masraf: masraf >= 0.5 ? masraf : 0,
      sonTeslim: gun.length ? fmtDate(addDays(r.award?.orderDate || todayStr(), Math.max(...gun))) : null, gecikme: Math.max(0, ...g.items.map((it) => kalemGecikmesi(r, q, it) ?? 0)),
      vade: enCok === 0 ? 'Peşin' : enAz === enCok ? `${String(enCok)} gün` : `${String(enAz)}–${String(enCok)} gün`, teslimat: [...new Set(k.map((y) => y.term).filter(Boolean))].join('; '),
    };
  });
  o.masraf = o.siparisler.reduce((t, s) => t + s.masraf, 0);
  return o;
}
