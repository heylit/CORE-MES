import type { SahteKopru } from './sahte-kopru.ts';

// 4172-4: sahte köprüde satış teklifi ve siparişi değişiklik uçları (YALNIZ test). Kurallar yardımcıdakinin özetidir (EkSatisDegisiklik.cs):
// siparişe dönmüş teklif satırı ve sevkli sipariş satırı değişmez; gövdede olmayan teklif satırı ret, sipariş satırı kapanır; sevkli sipariş
// iptal edilmez. Gövdeler `govdeler`e kaydedilir.
export interface SahteSatisSatiri { ref: number; kod: string; miktar: number; fiyat: number; kilit: string | null; kapali: boolean }
export interface SahteSatisBelgesi { durum: number; iptal: boolean; satirlar: SahteSatisSatiri[] }
export interface SahteDegisiklikVerisi {
  teklifler: Map<number, SahteSatisBelgesi>;
  siparisler: Map<number, SahteSatisBelgesi>;
  govdeler: { yontem: string; yol: string; govde: unknown }[];
}

const ret = (ileti: string) => ({ success: false, logicalRef: 0, error: ileti, validate: null });
const basari = (r: number) => ({ success: true, logicalRef: r, error: null, validate: null });

function degisebilirlik(b: SahteSatisBelgesi, belgeNedeni: string) {
  const kilitli = b.satirlar.filter((s) => s.kilit !== null).length;
  return {
    editable: !b.iptal,
    reason: b.iptal ? belgeNedeni : kilitli > 0 ? `${kilitli} satır değiştirilemez.` : null,
    lines: b.satirlar.map((s) => ({ logicalRef: s.ref, editable: s.kilit === null, reason: s.kilit })),
  };
}

type GovdeSatiri = { logicalRef?: number; masterCode: string; quantity: number; price: number };

// Gövdeyi uygular; ret iletisi ya da null.
function uygula(b: SahteSatisBelgesi, satirlar: GovdeSatiri[], teklif: boolean, kapatilacak: number[]): string | null {
  const verilen = new Set<number>();
  for (const s of satirlar) {
    if (s.logicalRef === undefined) continue;
    const m = b.satirlar.find((x) => x.ref === s.logicalRef);
    if (m === undefined) return `Logo satırı ${s.logicalRef} bu belgede yok.`;
    verilen.add(m.ref);
    if (m.kilit !== null && (m.kod !== s.masterCode || m.miktar !== s.quantity || m.fiyat !== s.price)) return `Logo satırı ${m.ref} ${m.kilit}; değiştirilemez.`;
  }
  if (teklif) {
    const eksik = b.satirlar.find((m) => !verilen.has(m.ref));
    if (eksik !== undefined) return `Logo satırı ${eksik.ref} gövdede yok; Logo'da teklif satırı silinmez.`;
  }
  for (const r of kapatilacak) {
    const m = b.satirlar.find((x) => x.ref === r);
    if (m === undefined) return `Kapatılacak Logo satırı ${String(r)} bu siparişte yok.`;
    if (verilen.has(r)) return `Logo satırı ${String(r)} hem kapatılacak hem başka yerde verilmiş.`;
    if (m.kilit !== null) return `Logo satırı ${String(r)} ${m.kilit}; kapatılamaz.`;
  }
  if (!teklif) {
    const bilinmeyen = b.satirlar.find((m) => !verilen.has(m.ref) && !kapatilacak.includes(m.ref) && m.kilit === null && !m.kapali);
    if (bilinmeyen !== undefined) return `Logo satırı ${String(bilinmeyen.ref)} gövdede yok; kapatılacaksa closeLines'ta verilmeli.`;
  }
  const eskiler = [...b.satirlar];
  let yeniRef = Math.max(0, ...b.satirlar.map((x) => x.ref)) + 1;
  for (const s of satirlar) {
    const m = s.logicalRef === undefined ? undefined : b.satirlar.find((x) => x.ref === s.logicalRef);
    if (m === undefined) b.satirlar.push({ ref: yeniRef++, kod: s.masterCode, miktar: s.quantity, fiyat: s.price, kilit: null, kapali: false });
    else if (m.kilit === null) Object.assign(m, { kod: s.masterCode, miktar: s.quantity, fiyat: s.price });
  }
  for (const m of eskiler) if (kapatilacak.includes(m.ref)) m.kapali = true;
  return null;
}

export function sahteSatisDegisiklikKur(s: SahteKopru): SahteDegisiklikVerisi {
  const veri: SahteDegisiklikVerisi = { teklifler: new Map(), siparisler: new Map(), govdeler: [] };
  s.ekUclar.push((i, yanit) => {
    const m = /^\/api\/(SalesOffer|SalesOrder)\/(\d+)(?:\/(status|editable|cancel))?$/.exec(i.yol);
    if (!m) return false;
    const teklif = m[1] === 'SalesOffer';
    const r = Number(m[2]);
    const ek = m[3];
    const uygunMu = (i.yontem === 'GET' && ek === 'editable') || (i.yontem === 'PUT' && ek === undefined)
      || (i.yontem === 'POST' && ((teklif && ek === 'status') || (!teklif && ek === 'cancel')));
    if (!uygunMu) return false;
    if (i.yontem !== 'GET') veri.govdeler.push({ yontem: i.yontem, yol: i.yol, govde: i.govde });
    const b = (teklif ? veri.teklifler : veri.siparisler).get(r);
    if (b === undefined) { yanit(404, ret(teklif ? 'Offer not found' : 'Order not found')); return true; }
    if (ek === 'editable') { yanit(200, degisebilirlik(b, teklif ? 'Teklif Logo\'da iptal edilmiş.' : 'Sipariş Logo\'da iptal edilmiş.')); return true; }
    const g = (i.govde ?? {}) as Record<string, unknown>;
    if (ek === 'status') {
      const d = g['status'];
      if (d !== 0 && d !== 1 && d !== 2 && d !== 4) { yanit(400, ret('status 0, 1, 2 ya da 4 olmalı.')); return true; }
      b.durum = d;
      yanit(200, basari(r));
      return true;
    }
    if (ek === 'cancel') {
      if (b.iptal) { yanit(200, basari(r)); return true; }
      const sevkli = b.satirlar.find((x) => x.kilit === 'sevk edilmiş' || x.kilit === 'faturalanmış');
      if (sevkli !== undefined) { yanit(200, ret(`Logo satırı ${sevkli.ref} ${sevkli.kilit}; sipariş iptal edilmez, kalan satırları kapatın.`)); return true; }
      b.iptal = true;
      yanit(200, basari(r));
      return true;
    }
    if (b.iptal) { yanit(200, ret('Belge Logo\'da iptal edilmiş; değiştirilmez.')); return true; }
    const h = uygula(b, Array.isArray(g['lines']) ? (g['lines'] as GovdeSatiri[]) : [], teklif, Array.isArray(g['closeLines']) ? (g['closeLines'] as number[]) : []);
    if (h !== null) { yanit(200, ret(h)); return true; }
    if (!teklif && (g['orderStatus'] === 1 || g['orderStatus'] === 4)) b.durum = g['orderStatus'];
    yanit(200, basari(r));
    return true;
  });
  return veri;
}
