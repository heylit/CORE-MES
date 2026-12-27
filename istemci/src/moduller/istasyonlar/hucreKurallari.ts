import type { DuzenSecenegi } from '../../ortak/arayuz/index.ts';

// Modülün tablolarında hücreden yazmanın ortak kuralları: seçim değerleri, kod ve ad sınırları, geçersiz değerin iletisi.
export type HucreKomutSonucu = { tur: 'gonder'; yol: string; govde: unknown; islendi?: (cevap: unknown) => void } | { tur: 'hata'; ileti: string };

export const hata = (ileti: string): { tur: 'hata'; ileti: string } => ({ tur: 'hata', ileti });
export const LISTEDEN = 'Listeden seçin; yazdığınız kayıt bulunamadı.';

// Seçim hücresi yazılanı seçeneğin değeriyle de eşler; çıplak kimlik verilirse "5" yazan 5 numaralı kaydı seçmiş olurdu.
export const kimlikDegeri = (id: number) => `kimlik-${String(id)}`;
export const kimligi = (deger: string): number | null => (/^kimlik-\d+$/.test(deger) ? Number(deger.slice(7)) : null);
export const AKTIFLIK: readonly DuzenSecenegi[] = [{ deger: 'aktif', baslik: 'Aktif' }, { deger: 'pasif', baslik: 'Pasif' }];

// Aynı adı taşıyan iki kayıt listede ayrılmazsa yazılan ad hep ilkini seçer.
const ayrik = (l: readonly { id: number; ad: string }[]): DuzenSecenegi[] => {
  const sayi = new Map<string, number>();
  for (const x of l) sayi.set(x.ad, (sayi.get(x.ad) ?? 0) + 1);
  return l.map((x) => ({ deger: kimlikDegeri(x.id), baslik: (sayi.get(x.ad) ?? 0) > 1 ? `${x.ad} (${String(x.id)})` : x.ad }));
};
// Pasif kayıt yalnız bir satırda duruyorsa listededir ki hücre adını yazsın; yeniden seçilmesini yazma kuralı geri çevirir.
export const kullanilabilir = <T extends { id: number; aktif: boolean }>(l: readonly T[], kullanilan: ReadonlySet<number | null>, ad: (t: T) => string) =>
  ayrik(l.filter((x) => x.aktif || kullanilan.has(x.id)).map((x) => ({ id: x.id, ad: `${ad(x)}${x.aktif ? '' : ' (pasif)'}` })));

export function kunye(sutun: 'kod' | 'ad', deger: string): { alan: Record<string, string> } | { ileti: string } {
  const ad = sutun === 'kod' ? 'Kod' : 'Ad';
  const sinir = sutun === 'kod' ? 24 : 120;
  if (deger === '') return { ileti: `${ad} boş olamaz.` };
  if (deger.length > sinir) return { ileti: `${ad} en çok ${String(sinir)} karakter olabilir.` };
  return { alan: { [sutun]: deger } };
}
