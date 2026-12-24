import type { KuralSonucu } from './kural.ts';

const AZAMI_BULGU = 10;
const hucre = (m: string): string => m.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function denetimTablosu(sonuclar: readonly KuralSonucu[]): string {
  const satir = sonuclar.map((s) => `| ${s.no} | ${hucre(s.ad)} | ${s.sonuc} | ${String(s.denetlenen)} ${s.birim} | ${String(s.bulgular.length)} | ${hucre(s.ileti ?? '')} |`);
  const bulgu = sonuclar.filter((s) => s.bulgular.length > 0).flatMap((s) => [
    '', `### ${s.no} ${s.ad}`, '',
    ...s.bulgular.slice(0, AZAMI_BULGU).map((b) => `- ${b.yer}: beklenen ${b.beklenen}, gelen ${b.gelen}`),
    ...(s.bulgular.length > AZAMI_BULGU ? [`- ... ${String(s.bulgular.length - AZAMI_BULGU)} bulgu daha`] : []),
  ]);
  return ['| No | Kural | Sonuç | Denetlenen | Bulgu | Not |', '| --- | --- | --- | --- | --- | --- |', ...satir, ...bulgu, ''].join('\n');
}

// 0 hepsi geçti; 1 ihlal var; 2 ihlal yok ama denenmeyen ya da koşamayan kural var.
export const DENETCI_CIKIS = (s: readonly KuralSonucu[]): 0 | 1 | 2 =>
  s.some((x) => x.sonuc === 'ihlal') ? 1 : s.length === 0 || s.some((x) => x.sonuc !== 'gecti') ? 2 : 0;
