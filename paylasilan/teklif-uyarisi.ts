// Teklif sürümü verilirken ve müşteri kabulü kaydedilirken gözden kaçan iki hal: birim fiyatı 0 olan kalem ve geçmiş geçerlilik tarihi.
// Engel değildir (bedelsiz kalem, geç kaydedilen kabul olabilir); gerekçe yazılarak devam edilir. Ekran ve sunucu aynı kuralı sorar.
export const TEKLIF_GEREKCESI_EN_COK = 200;
export const TEKLIF_GEREKCESI_GEREKIR = 'Devam etmek için gerekçe yazın.';

export function teklifUyarilari(g: { fiyatlar: readonly string[]; gecerlilik: string | null; bugun: string }): string[] {
  const sifir = g.fiyatlar.filter((f) => f.trim() !== '' && Number(f) === 0).length;
  return [
    ...(sifir > 0 ? [`${String(sifir)} kalemin birim fiyatı 0.`] : []),
    ...(gecerlilikGecti(g.gecerlilik, g.bugun) ? ['Geçerlilik tarihi geçmiş.'] : []),
  ];
}
// Geçerlilik günü dahildir; tarihler YYYY-AA-GG biçimindedir.
export const gecerlilikGecti = (gecerlilik: string | null, bugun: string): boolean => gecerlilik !== null && gecerlilik !== '' && gecerlilik < bugun;

// Gerekçe teklifin notuna sürüm numarasıyla yazılır; numara, sonraki sürümde eski gerekçenin görünmesini önler.
type Asama = 'verildi' | 'kabul edildi';
const bas = (surumNo: number): string => `Sürüm ${String(surumNo)} uyarıyla `;
const NOT_EN_COK = 500;
export function gerekceNotu(surumNo: number, asama: Asama, gerekce: string, onceki: string | null): string {
  const yeni = `${bas(surumNo)}${asama}. Gerekçe: ${gerekce}`;
  const ikisi = surumunGerekcesi(onceki, surumNo) === null ? yeni : `${onceki ?? ''}\n${yeni}`;
  return ikisi.length <= NOT_EN_COK ? ikisi : yeni;
}
export const surumunGerekcesi = (not: string | null, surumNo: number): string | null => (not !== null && not.startsWith(bas(surumNo)) ? not : null);
