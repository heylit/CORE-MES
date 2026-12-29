// Teklif kaleminin geçerli koşulu: kalemin kendi değeri, yoksa teklifin geneli. 0 gün peşindir, boş değildir.
export interface KosulluTeklif { vadeGun: number; fiyatlar: readonly { kalemId: string; vadeGun?: number | null | undefined }[] }

export const kalemVadesi = (q: { vadeGun: number }, f: { vadeGun?: number | null | undefined } | undefined): number => f?.vadeGun ?? q.vadeGun;
export const kalemTeslimSekli = (q: { teslimSekli: string }, f: { teslimSekli?: string | null | undefined } | undefined): string =>
  f?.teslimSekli ?? q.teslimSekli;

// Kalemlerin (verilirse yalnız o kalemlerin) farklı vadeleri, küçükten büyüğe. Kalemi olmayan teklifte genel vade.
export function teklifVadeleri(q: KosulluTeklif, kalemIdleri?: ReadonlySet<string>): number[] {
  const l = q.fiyatlar.filter((f) => kalemIdleri === undefined || kalemIdleri.has(f.kalemId)).map((f) => kalemVadesi(q, f));
  return l.length === 0 ? [q.vadeGun] : [...new Set(l)].sort((a, b) => a - b);
}
// "peşin", "30 gün", "30-60 gün", "peşin - 60 gün".
export function vadeAraligi(vadeler: readonly number[]): string {
  const [alt, ust] = [Math.min(...vadeler), Math.max(...vadeler)];
  if (ust === 0) return 'peşin';
  if (alt === ust) return `${String(ust)} gün`;
  return alt === 0 ? `peşin - ${String(ust)} gün` : `${String(alt)}-${String(ust)} gün`;
}
// Siparişin ödeme metni. Kalemlerin (masraf varsa genelin) vadesi farklıysa vade kalemlerde yazar; masrafınki genel vadedir.
export function odemeMetni(avans: number, genelVade: number, kalemVadeleri: readonly number[], masrafVar: boolean): string {
  if (avans >= 100) return '%100 avans';
  const bas = avans > 0 ? `%${String(Math.round(avans))} avans, kalan ` : '';
  const vadeler = new Set([...kalemVadeleri, ...(masrafVar ? [genelVade] : [])]);
  if (vadeler.size > 1) return `${bas || 'Vade '}kalemlerde yazdığı gibi${masrafVar ? `, nakliye ve masraf ${vadeAraligi([genelVade])}` : ''}`;
  const gun = [...vadeler][0] ?? genelVade;
  return gun > 0 ? `${bas}${String(gun)} gün vade` : bas ? `${bas}peşin` : 'Peşin';
}
// Belgede kalemin altına yazılan koşul: vade yalnız kalemler arasında fark varsa, teslimat türü yalnız kalemin kendininse.
export function kalemKosulSatirlari(
  q: { vadeGun: number }, f: { vadeGun?: number | null | undefined; teslimSekli?: string | null | undefined } | undefined, vadeFarkli: boolean,
): string[] {
  return [vadeFarkli ? `Vade: ${vadeAraligi([kalemVadesi(q, f)])}` : '', f?.teslimSekli ? `Teslimat: ${f.teslimSekli}` : ''].filter((x) => x !== '');
}
