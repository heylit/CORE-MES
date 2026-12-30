import type { FormOzetSatiri } from '../../ortak/arayuz/index.ts';

// Tek kalemde "miktar", çok kalemde hangisi ya da kaçı olduğu yazar: yirmi kalemlik formda da tek satırdır.
export function kalemEksigi<S>(satirlar: readonly S[], eksik: (s: S) => boolean, ad: string, kalemdeki: string): FormOzetSatiri[] {
  const sira = satirlar.flatMap((s, i) => (eksik(s) ? [i + 1] : []));
  if (sira.length === 0) return [];
  return [{ ad: satirlar.length === 1 ? ad : sira.length === 1 ? `${String(sira[0])}. kalemin ${kalemdeki}` : `${String(sira.length)} kalemin ${kalemdeki}`, deger: null, zorunlu: true }];
}

// Kabulü kapatan eksik cümleyle yazar: tek kalemde "Giden malzemeyi seçin.", çok kalemde "2. kalemde giden malzemeyi seçin.".
export function kalemNedeni<S>(satirlar: readonly S[], eksik: (s: S) => boolean, cumle: string): string | null {
  const sira = satirlar.flatMap((s, i) => (eksik(s) ? [`${String(i + 1)}.`] : []));
  if (sira.length === 0) return null;
  return satirlar.length === 1 ? `${cumle[0]!.toLocaleUpperCase('tr-TR')}${cumle.slice(1)}` : `${sira.join(', ')} kalemde ${cumle}`;
}
