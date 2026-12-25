import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';

// 4886 D4a: form ve yönetim belgesi aynı numarayı taşıyamaz. İki modülün numara yazan her yolu işlemin başında aynı kilidi alır, sonra
// ötekinin tablosuna bakar. Belge merkezi bu modülü ithal ettiği için onun kaynağını kablolama verir; kayıtsızsa yalnız formlara bakılır.
export interface BelgeNumaralari {
  kullanilirMi: (db: Db, numara: string) => Promise<boolean>;
  basiyla: (db: Db, bas: string) => Promise<string[]>;
}
let belgeler: BelgeNumaralari | null = null;
export function belgeNumaralariKaydet(oku: () => BelgeNumaralari): () => void {
  const onceki = belgeler;
  belgeler = oku();
  return () => { belgeler = onceki; };
}

export const numaraKilidiAl = (db: Db): Promise<void> => islemKilidiAl(db, 'formlar.belge-numarasi');

export async function belgedeOlmasin(db: Db, numara: string, alan: string): Promise<void> {
  if (await belgeler?.kullanilirMi(db, numara) === true) throw dogrulama('Bu numara bir prosedür, talimat ya da başka bir yönetim belgesinde kullanılıyor.', alan);
}
export const belgeNumaralariBasiyla = async (db: Db, bas: string): Promise<string[]> => await belgeler?.basiyla(db, bas) ?? [];
