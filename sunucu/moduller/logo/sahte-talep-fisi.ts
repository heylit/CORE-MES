import type { SahteKopru } from './sahte-kopru.ts';

// 4172-3: yardımcının talep fişi uçları gibi (EkTalep.cs). Fişler sahte köprünün `talepler` haritasından okunur (AddRich ile açılanlar).
// bulmaHatasi doluyken bulma 500 döner; durumlar numara başına STATUS (yoksa 1); guncellemeler gelen UpdateRich gövdeleri; yabancilar'daki
// numaralar Logo'da elle açılmış başka içerikli fiş gibi döner (malzeme kodu ve miktar farklı).
export interface SahteTalep {
  durumlar: Map<string, number>;
  guncellemeler: Record<string, unknown>[];
  bulmaHatasi: boolean;
  yabancilar: Set<string>;
}

export function sahteTalepFisiKur(s: SahteKopru): SahteTalep {
  const t: SahteTalep = { durumlar: new Map(), guncellemeler: [], bulmaHatasi: false, yabancilar: new Set() };
  // Satırın kodu ve miktarı o numarayla gelen son AddRich gövdesinden (yoksa HM-DEN-0000n, 3).
  const gonderilen = (no: string): Record<string, unknown>[] => {
    const g = s.istekler.filter((i) => i.yontem === 'POST' && i.yol === '/api/DemandFiche/AddRich')
      .map((i) => (i.govde ?? {}) as Record<string, unknown>).filter((b) => b['number'] === no).at(-1);
    return Array.isArray(g?.['lines']) ? (g['lines'] as Record<string, unknown>[]) : [];
  };
  const satirlar = (k: { satirlar: number[] }, no: string) => {
    const g = gonderilen(no);
    return k.satirlar.map((ref, i) => ({
      logicalRef: ref, lineNo: i + 1,
      itemCode: t.yabancilar.has(no) ? `HM-YAB-0000${String(i + 1)}` : (g[i]?.['itemCode'] ?? `HM-DEN-0000${String(i + 1)}`),
      amount: t.yabancilar.has(no) ? 7 : (g[i]?.['amount'] ?? 3), meetAmount: 0, status: t.durumlar.get(no) ?? 1,
    }));
  };
  s.ekUclar.push((i, yanit) => {
    const bul = /^\/api\/DemandFiche\/find\/(.+)$/.exec(i.yol);
    if (i.yontem === 'GET' && bul) {
      if (t.bulmaHatasi) { yanit(500, { success: false, logicalRef: 0, error: 'Yardımcıda beklenmeyen hata (ORN).', validate: null }); return true; }
      const no = bul[1] ?? '';
      const k = s.talepler.get(no);
      if (!k) { yanit(200, { found: false }); return true; }
      yanit(200, { found: true, logicalRef: k.ref, number: no, date: '2026-10-12', status: t.durumlar.get(no) ?? 1, projectCode: null, lines: satirlar(k, no).reverse() });
      return true;
    }
    if (i.yontem === 'GET' && i.yol === '/api/DemandFiche/list') {
      if (!i.sorgu.get('from')) { yanit(400, { success: false, logicalRef: 0, error: 'from zorunlu', validate: null }); return true; }
      const son = Number(i.sorgu.get('since') ?? '0');
      const data = [...s.talepler.entries()].filter(([, k]) => k.ref > son).sort((a, b) => a[1].ref - b[1].ref)
        .map(([no, k]) => ({ logicalRef: k.ref, number: no, date: '2026-10-12', status: t.durumlar.get(no) ?? 1, projectCode: null, lineCount: k.satirlar.length, totalAmount: 3 * k.satirlar.length }));
      yanit(200, { data, next: null });
      return true;
    }
    if (i.yontem === 'POST' && i.yol === '/api/DemandFiche/UpdateRich') {
      const g = (i.govde ?? {}) as Record<string, unknown>;
      t.guncellemeler.push(g);
      const no = typeof g['number'] === 'string' ? g['number'] : '';
      const k = s.talepler.get(no);
      if (!k) { yanit(400, { success: false, logicalRef: 0, error: 'Talep fişi Logo\'da yok.', validate: null }); return true; }
      yanit(200, { success: true, logicalRef: k.ref, error: null, validate: null, fiche: { logicalRef: k.ref, number: no, lines: satirlar(k, no) } });
      return true;
    }
    const durum = /^\/api\/DemandFiche\/(.+)\/status$/.exec(i.yol);
    if (i.yontem === 'POST' && durum) {
      const no = durum[1] ?? '';
      const k = s.talepler.get(no);
      const deger = (i.govde as Record<string, unknown> | null)?.['status'];
      if (!k || (deger !== 0 && deger !== 1)) { yanit(400, { success: false, logicalRef: 0, error: 'Durum yazılamadı.', validate: null }); return true; }
      t.durumlar.set(no, deger);
      yanit(200, { success: true, logicalRef: k.ref, error: null, validate: null });
      return true;
    }
    return false;
  });
  return t;
}
