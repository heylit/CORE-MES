import { api } from './api.ts';
import { sorguMetni, type SuzgecDegeri } from './liste-durumu.ts';

export interface ListeSayfasi<S> { satirlar: readonly S[]; toplam: number | null; sayfa: number; sayfaBoyu: number }

// CSV süzgece uyan bütün satırları alır, yalnız ekrandaki sayfayı değil: sayfalar sırayla okunur. Sunucu taşan sayfayı son sayfaya
// çektiği için uygulanan sayfa istenenden farklıysa liste bitmiştir. Üst sınır tarayıcıyı korur.
export const CSV_AZAMI_SATIR = 20_000;
export async function butunSayfalar<S>(oku: (sayfa: number) => Promise<ListeSayfasi<S>>): Promise<{ satirlar: S[]; kesik: boolean }> {
  const satirlar: S[] = [];
  for (let sayfa = 1; ; sayfa += 1) {
    const c = await oku(sayfa);
    if (c.sayfa !== sayfa) return { satirlar, kesik: false };
    satirlar.push(...c.satirlar);
    if (c.satirlar.length < c.sayfaBoyu || (c.toplam !== null && satirlar.length >= c.toplam)) return { satirlar, kesik: false };
    if (satirlar.length >= CSV_AZAMI_SATIR) return { satirlar, kesik: true };
  }
}

// Ortak liste sözleşmesindeki ucun bir sayfası, sunucunun üst sınır boyuyla. `sorgu`daki sayfa ve boy yok sayılır.
export const listeSayfasi = <S>(yol: string, sorgu: Record<string, SuzgecDegeri | undefined>) => (sayfa: number): Promise<ListeSayfasi<S>> =>
  api.get<ListeSayfasi<S>>(`${yol}${sorguMetni({ ...sorgu, sayfa, sayfaBoyu: 200 })}`);

export const tumSatirlar = <S>(yol: string, sorgu: Record<string, SuzgecDegeri | undefined>): Promise<{ satirlar: S[]; kesik: boolean }> =>
  butunSayfalar(listeSayfasi<S>(yol, sorgu));
