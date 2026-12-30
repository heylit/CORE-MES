// 5525: canlıya yazılmayan işler köklerine toplanır. Kök, işin öncüllerine doğru yerleşmesini kendi eksiği engelleyen en yakın adımdır; onu
// bekleyenler ayrı satır olmaz. Satır emir ve kök başınadır: kök başka emirdeyse o emrin bekleyenleri kendi satırındadır.
export interface YazilmayanAdim {
  id: number; emirId: number; opNo: number;
  // Yerleşmeyi bekleyen öncülleri; işin kendi nedeni varsa boştur.
  bekledikleri: readonly number[];
}
export interface YazilmayanSatir { emirId: number; kok: number; bekleyenOplar: number[] }

// yazilmayan: listesi istenen işler. adimlar zincirde geçilenleri de taşır (süren öncül gibi); kök olmadıkça satır açmazlar.
export function yazilmayanSatirlari(adimlar: ReadonlyMap<number, YazilmayanAdim>, yazilmayan: readonly number[]): YazilmayanSatir[] {
  const kokler = new Map<number, number>();
  // Döngüdeki işin kökü yoktur; her biri kendi satırında kalır.
  const kokOf = (bas: number): number => {
    const yol: number[] = [];
    let x = bas;
    while (!kokler.has(x)) {
      yol.push(x);
      const sonraki = adimlar.get(x)?.bekledikleri.find((o) => adimlar.has(o));
      if (sonraki === undefined) { kokler.set(x, x); break; }
      if (yol.includes(sonraki)) { for (const y of yol.slice(yol.indexOf(sonraki))) kokler.set(y, y); break; }
      x = sonraki;
    }
    for (const y of yol.reverse()) if (!kokler.has(y)) kokler.set(y, kokler.get(adimlar.get(y)!.bekledikleri.find((o) => adimlar.has(o))!)!);
    return kokler.get(bas)!;
  };
  const satirlar = new Map<string, YazilmayanSatir>();
  for (const id of yazilmayan) {
    const i = adimlar.get(id);
    if (i === undefined) continue;
    const kok = kokOf(id), anahtar = `${String(i.emirId)}|${String(kok)}`;
    const satir = satirlar.get(anahtar) ?? { emirId: i.emirId, kok, bekleyenOplar: [] };
    if (id !== kok) satir.bekleyenOplar.push(i.opNo);
    satirlar.set(anahtar, satir);
  }
  return [...satirlar.values()].map((s) => ({ ...s, bekleyenOplar: s.bekleyenOplar.sort((a, b) => a - b) }));
}
