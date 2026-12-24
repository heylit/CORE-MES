import type { NcDurumu, NcKontrolu, NcOperasyonDurumu, ProsesNcProgrami, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';

export const NC_DURUM: Record<NcDurumu, { metin: string; ton: RozetTonu }> = {
  taslak: { metin: 'Taslak', ton: 'uyari' },
  dogrulandi: { metin: 'Doğrulandı', ton: 'bilgi' },
  onayli: { metin: 'Onaylı', ton: 'tamam' },
  eski: { metin: 'Eski', ton: 'pasif' },
};

export const NC_KONTROL: Record<NcKontrolu, string> = { heidenhain: 'Heidenhain', iso: 'ISO' };

export const TUM_REVIZYONLAR = 'Tüm revizyonlar';

const sayi = (x: string): number => Number(x);
export const dk = (x: string | null): string =>
  (x === null ? '—' : `${sayi(x).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} dk`);

// CAM çevrimi ile rotanın birim süresi farkı: "+0,7 dk"; biri yoksa ya da eşitse null.
export function sureFarki(cam: string | null, rota: string | null): string | null {
  if (cam === null || rota === null) return null;
  const f = Math.round((sayi(cam) - sayi(rota)) * 10) / 10;
  if (f === 0) return null;
  return `${f > 0 ? '+' : '−'}${Math.abs(f).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dk`;
}

type Yer = Pick<ProsesNcProgrami, 'operasyonId' | 'opNo' | 'operasyonDurumu' | 'kalkanAdi'>;

// Operasyonu belirsiz programın onayı başka operasyona verilmiş olabilir; sunucu gibi (4996) onaylı sayılmaz, onay bekleyenlerle listelenir.
export const sayilanDurum = (p: { durum: NcDurumu; operasyonDurumu: NcOperasyonDurumu | null }): NcDurumu =>
  (p.durum === 'onayli' && p.operasyonDurumu === 'belirsiz' ? 'dogrulandi' : p.durum);
export const durumRozeti = (p: { durum: NcDurumu; operasyonDurumu: NcOperasyonDurumu | null }): { metin: string; ton: RozetTonu } =>
  (sayilanDurum(p) === p.durum ? NC_DURUM[p.durum] : { metin: 'Yeniden onay gerekir', ton: 'uyari' });

export interface OperasyonGrubu { anahtar: string; op: ProsesOperasyonu | null; durum: NcOperasyonDurumu; baslik: string; programlar: ProsesNcProgrami[] }

// Rotadan kalkan operasyonun eski numarası bugün başka operasyonda olabilir, yazılmaz.
const disBaslik = (p: Yer): string =>
  (p.operasyonDurumu === 'kalkan' ? `Rotadan kalktı · ${p.kalkanAdi ?? 'adsız operasyon'}` : `Eski OP ${String(p.opNo)} · operasyonu belirsiz`);

// Liste operasyon sırasıyla: rotadaki fason olmayan her operasyon (programsız olan "program ekle" satırıyla), sonda rotadan kalkmış ve
// belirsiz kalmış programlar. Eşleme numarayla değil kimlikledir. Programlar sunucunun sırasıyla (eski olanlar sonda) kalır.
export function operasyonGruplari(operasyonlar: readonly ProsesOperasyonu[], programlar: readonly ProsesNcProgrami[]): OperasyonGrubu[] {
  const gruplar: OperasyonGrubu[] = operasyonlar.filter((o) => !o.fason).map((op) => ({
    anahtar: `op-${String(op.opNo)}`, op, durum: 'rotada', baslik: `OP ${String(op.opNo)} · ${op.ad}`,
    programlar: programlar.filter((p) => p.operasyonId !== null && p.operasyonId === op.operasyonId),
  }));
  const yerlesen = new Set(gruplar.flatMap((g) => g.programlar));
  const disarida = programlar.filter((p) => !yerlesen.has(p)).sort((a, b) => a.opNo - b.opNo);
  for (const p of disarida) {
    const anahtar = p.operasyonId === null ? `eski-${String(p.opNo)}` : `id-${String(p.operasyonId)}`;
    const grup = gruplar.find((g) => g.anahtar === anahtar);
    if (grup !== undefined) grup.programlar.push(p);
    else {
      // Fason yapılmış operasyon rotadadır ama listede satırı yoktur; programı adıyla sonda durur.
      const op = p.operasyonId === null ? null : operasyonlar.find((o) => o.operasyonId === p.operasyonId) ?? null;
      gruplar.push({ anahtar, op, durum: p.operasyonDurumu, baslik: op === null ? disBaslik(p) : `OP ${String(op.opNo)} · ${op.ad} · fason`, programlar: [p] });
    }
  }
  return gruplar;
}
