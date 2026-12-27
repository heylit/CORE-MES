// Son ya da sonraki ayların etiketi ve anahtarı (yyyy-aa), uygulamadaki MONTHS ile.
const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export function aylar(adet: number, ileri = false, simdi = new Date()): { etiket: string; anahtar: string }[] {
  const out: { etiket: string; anahtar: string }[] = [];
  for (let i = 0; i < adet; i++) {
    const k = ileri ? i : adet - 1 - i;
    const d = new Date(simdi.getFullYear(), simdi.getMonth() + (ileri ? k : -k), 1);
    out.push({ etiket: `${AYLAR[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, anahtar: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` });
  }
  return out;
}
