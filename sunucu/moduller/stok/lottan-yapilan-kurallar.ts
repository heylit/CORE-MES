// 5838: reddedilen lottan yapılmış ürün (saf). Miktarlar binde tam sayıdır.
export interface AileSarfi { malzemeId: number; halden: boolean; lottan: bigint; hepsi: bigint; islenen: bigint | null }
export interface AileUrunu { yapilan: bigint; duran: bigint; kullanilabilir: bigint }
// adet: lottan yapılmış olabilecek ürünün, kullanılabilir duranı ve çıkmışı. enCok: ürün başka lottan da yapılmış, hangisi olduğu yazılı değil.
export interface LottanUrun { adet: number; enCok: boolean; stokta: number; cikmis: number }

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const yukari = (m: bigint): number => Number((m + 999n) / 1000n);

export function lottanUrun(sarflar: readonly AileSarfi[], urun: AileUrunu): LottanUrun | null {
  const cikmis = urun.yapilan > urun.duran ? urun.yapilan - urun.duran : 0n, soylenen = enAz(urun.yapilan, urun.kullanilabilir + cikmis);
  let enFazla = 0n;
  for (const malzemeId of new Set(sarflar.map((s) => s.malzemeId))) {
    // Operasyondan geçmiş parça tükenince üründür, oranı üründedir. Sonradan giren malzemenin oranı girdiği operasyonda sayılandadır.
    const yapilan = sarflar.filter((s) => s.malzemeId === malzemeId && s.hepsi > 0n).reduce((t, s) => {
      const olcu = s.halden ? urun.yapilan : (s.islenen ?? urun.yapilan) > urun.yapilan ? s.islenen! : urun.yapilan;
      return t + (olcu * s.lottan + s.hepsi - 1n) / s.hepsi;
    }, 0n);
    if (yapilan > enFazla) enFazla = yapilan;
  }
  const adet = enAz(enFazla, soylenen);
  if (adet <= 0n) return null;
  return { adet: yukari(adet), enCok: enFazla < urun.yapilan || sarflar.some((s) => s.lottan > 0n && s.lottan < s.hepsi), stokta: yukari(urun.kullanilabilir), cikmis: yukari(cikmis) };
}
