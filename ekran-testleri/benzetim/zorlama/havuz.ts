// Aynı anda en çok `isci` iş koşar; sonuçlar girdinin sırasıyla döner.
export async function havuzda<T, S>(isler: readonly T[], isci: number, kos: (is: T, isci: number, sira: number) => Promise<S>): Promise<S[]> {
  const sonuc: S[] = new Array<S>(isler.length);
  let siradaki = 0;
  await Promise.all(Array.from({ length: Math.min(isci, isler.length) }, async (_, n) => {
    while (siradaki < isler.length) {
      const sira = siradaki;
      siradaki += 1;
      sonuc[sira] = await kos(isler[sira] as T, n, sira);
    }
  }));
  return sonuc;
}
