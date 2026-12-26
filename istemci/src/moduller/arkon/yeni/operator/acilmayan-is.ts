import { bolunmusMu } from '../../../../../../arkon/web/src/data/parca.ts';
import { tmiBekletme } from '../../../../../../arkon/web/src/data/bekleyen-emir.ts';
import { tmiBitti } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { operatoreAcik, tmiPlani, yayinda } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import type { Is, Pkg, Result } from './tipler.ts';
import { gercekSonuc, tmiIsEmriId } from './kurallar.ts';

// İstenen iş terminalin listesinde yoksa gerçek nedeni. Adım isteği (`isEmriId`) yalnız o adıma, emir isteği emrin bitmemiş ilk adımına bakar.
export type ArananIs = { isEmriId: number } | { emirId: number };
export type AcilmamaNedeni =
  | { neden: 'bitti' | 'gonderilmedi' | 'planda-yok' | 'plan-yeri-farkli' | 'bekletiliyor' | 'bilinmiyor' }
  | { neden: 'baska-istasyon'; istasyon: string };

const paketId = (a: ArananIs): string => ('isEmriId' in a ? `tmi-ie-${String(a.isEmriId)}` : `tmi-ue-${String(a.emirId)}`);
// Paylaşılmış işte paket adı pay ekiyle biter (`tmi-ie-<id>-p2`).
const kimligiMi = (a: ArananIs, id: string): boolean => id === paketId(a) || ('isEmriId' in a && id.startsWith(`${paketId(a)}-p`));
const arananMi = (a: ArananIs, p: Pkg): boolean => kimligiMi(a, p.id) || ('emirId' in a ? tmiEmirId(p) === a.emirId : tmiIsEmriId(p) === a.isEmriId);
const opNo = (p: Pkg): number => (p.tmi as { opNo?: number } | null | undefined)?.opNo ?? 0;

export function acilmayanIs(
  aranan: ArananIs, g: { istasyon: string; isler: readonly Is[]; paketler: readonly Pkg[]; sonuclar: Readonly<Record<string, Result>> },
): AcilmamaNedeni {
  const sonuc = (p: Pkg) => gercekSonuc(g.sonuclar[p.id], p);
  const bitti = (p: Pkg): boolean => tmiBitti(p as { tmi?: { bitti?: unknown } }) || sonuc(p)?.state === 'done'
    || g.isler.some((x) => x.pkg?.id === p.id && x.state === 'done');
  const bilinen = new Map([...g.isler.flatMap((x) => (x.pkg ? [x.pkg] : [])), ...g.paketler].filter((p) => arananMi(aranan, p)).map((p) => [p.id, p]));
  // Bölünmüş işin bütün paketi operatöre düşmez; payı varsa karar payındır.
  const hepsi = [...bilinen.values()];
  const paylar = hepsi.filter((p) => !bolunmusMu(p));
  const eslesen = paylar.length > 0 ? paylar : hepsi;
  const acik = eslesen.filter((p) => !bitti(p));
  if (acik.length === 0) {
    // Biten adımın paketini sunucu artık vermez; sonucu kalır.
    return { neden: eslesen.length > 0 || Object.values(g.sonuclar).some((r) => r.state === 'done' && kimligiMi(aranan, r.id)) ? 'bitti' : 'bilinmiyor' };
  }
  const p = acik.sort((a, b) => opNo(a) - opNo(b) || Number(operatoreAcik(b)) - Number(operatoreAcik(a)))[0]!;
  if (!yayinda(p) || bolunmusMu(p)) return { neden: 'gonderilmedi' };
  if (!operatoreAcik(p)) return { neden: tmiPlani(p)?.canli ? 'plan-yeri-farkli' : 'planda-yok' };
  if (tmiBekletme(p) !== null && (sonuc(p)?.state ?? 'queued') === 'queued') return { neden: 'bekletiliyor' };
  return p.machine && p.machine !== g.istasyon ? { neden: 'baska-istasyon', istasyon: p.machine } : { neden: 'bilinmiyor' };
}

const ILETILER: Readonly<Record<Exclude<AcilmamaNedeni['neden'], 'baska-istasyon'>, string>> = {
  bitti: 'Bu iş bitmiş.',
  gonderilmedi: 'Bu iş henüz terminale gönderilmemiş; Üretim Hazırlık göndermeli.',
  'planda-yok': 'Bu iş canlı planda değil; Planlama plana almalı.',
  'plan-yeri-farkli': 'Bu işin plandaki yeri emirdekinden farklı; Planlama düzeltmeli.',
  bekletiliyor: 'Emir bekletiliyor.',
  bilinmiyor: 'Bu iş listede bulunamadı; ekranı yenileyin.',
};
export function acilmamaIletisi(n: AcilmamaNedeni, istasyonAdi: (kod: string) => string): string {
  if (n.neden !== 'baska-istasyon') return ILETILER[n.neden];
  const ad = istasyonAdi(n.istasyon);
  return ad ? `Bu iş ${ad} istasyonunda (${n.istasyon})` : `Bu iş ${n.istasyon} istasyonunda`;
}
