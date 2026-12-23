import type { TelafiKipi } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';

// 4770 D4: SmartES'in saydığı adımda CORE'dan yazılan adet farkının (telafi) saf kuralları. Eksi adet CORE'un SmartES'ten az olduğunu söyler.
export interface AcikTelafi { id: number; adet: number; kapanan: number; kip: TelafiKipi; isaretli: boolean }
export interface TelafiPayi { telafiId: number; adet: number }

export const acikAdet = (t: Pick<AcikTelafi, 'adet' | 'kapanan'>): number => t.adet - t.kapanan;

// miktar ile aynı işaretli açık telafiler sırayla kapanır; kalan, telafinin karşılamadığı adettir.
export function telafiKapat(telafiler: readonly AcikTelafi[], miktar: number): { paylar: TelafiPayi[]; kalan: number } {
  const paylar: TelafiPayi[] = [];
  let kalan = miktar;
  for (const t of telafiler) {
    const acik = acikAdet(t);
    if (kalan === 0 || acik === 0 || Math.sign(acik) !== Math.sign(kalan)) continue;
    const pay = Math.sign(kalan) * Math.min(Math.abs(kalan), Math.abs(acik));
    paylar.push({ telafiId: t.id, adet: pay });
    kalan -= pay;
  }
  return { paylar, kalan };
}

// Kişinin toplamda yaptığı değişiklik üçe ayrılır: SmartES'in bugün saydığına yaklaşan kısım telafi değildir (SmartES onu bir daha
// göndermez); ters yöndeki açık telafi geri alınır; artan yeni telafidir. smartesFarki: SmartES'in CORE'dan fazlası (eksi: azı).
export function telafiAyir(degisim: number, smartesFarki: number, acik: readonly AcikTelafi[]): { geriAlinan: TelafiPayi[]; yeni: number } {
  const yaklasan = Math.sign(degisim) === Math.sign(smartesFarki) ? Math.sign(degisim) * Math.min(Math.abs(degisim), Math.abs(smartesFarki)) : 0;
  const sirali = [...acik].sort((a, b) => Number(a.kip === 'kalici') - Number(b.kip === 'kalici'));
  const { paylar, kalan } = telafiKapat(sirali, -(degisim - yaklasan));
  return { geriAlinan: paylar, yeni: kalan === 0 ? 0 : -kalan };
}

// SmartES'in yeni sayımından CORE'a yazılacak adet. Sonra girilecek denen telafi önce kapanır. Girilmeyecek denen, yalnız sayım adımın
// gelenini aşırıyorsa aşan kadar kapanır (fazla: kaç adet); aşmıyorsa yazılır ve aynı yöndeki ilk sayım işaretlenir, aynı parça mı bilinemez.
export function sayimdanDus(adet: number, acik: readonly AcikTelafi[], gelenAsimi: (kalan: number) => number): { paylar: TelafiPayi[]; yazilacak: number; fazla: number; isaretlenen: number[] } {
  const gelecek = telafiKapat(acik.filter((t) => t.kip === 'gelecek'), adet);
  const kalici = acik.filter((t) => t.kip === 'kalici' && Math.sign(acikAdet(t)) === Math.sign(gelecek.kalan));
  if (gelecek.kalan === 0 || kalici.length === 0) return { paylar: gelecek.paylar, yazilacak: gelecek.kalan, fazla: 0, isaretlenen: [] };
  const asan = gelecek.kalan > 0 ? Math.min(gelecek.kalan, gelenAsimi(gelecek.kalan)) : 0;
  const { paylar, kalan } = telafiKapat(kalici, asan);
  const yazilacak = gelecek.kalan - asan + kalan;
  return { paylar: [...gelecek.paylar, ...paylar], yazilacak, fazla: asan - kalan, isaretlenen: yazilacak === 0 ? [] : kalici.filter((t) => !t.isaretli).map((t) => t.id) };
}

export const TELAFI_KIP_SEC = 'Bu fark SmartES’e sonra girilecek mi, hiç girilmeyecek mi? Seçin.';
export const telafiBekle = (metin: string): string => `SmartES’ten gelen sayım CORE’a yazılmadan toplam değiştirilmez: ${metin}`;
