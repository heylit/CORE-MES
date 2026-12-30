// 5682: bir balonun hangi ölçümleri geçerlidir. Düzeltme yeni ölçümdür: sırası yazılı ölçüm yerini aynı parçanın (sıra ve parti) sonraki
// ölçümüne bırakır, başka parçanınkine değil. Sırası yazılmamış ölçümün hangi parçanın olduğu bilinmez; ayrı parça sayılmaz, balonun sonraki her
// ölçümüne yerini bırakır. Sunucunun kararları, ilk parça denetimi ve ekran bu tek kuralı okur; SQL karşılığı `DUSENDEN_SONRA`'dır.
export interface SiraliOlcum { id: number; balonId: number; zaman: string; parcaSirasi: number | null; parti: number | null }

const sonrakiOnce = (a: SiraliOlcum, b: SiraliOlcum): number => Date.parse(b.zaman) - Date.parse(a.zaman) || b.id - a.id;

export function gecerliOlcumler<T extends SiraliOlcum>(olcumler: readonly T[]): T[] {
  const goruldu = new Set<string>();
  return [...olcumler].sort(sonrakiOnce).filter((o) => {
    const balon = String(o.balonId);
    const parca = `${balon}|${String(o.parcaSirasi)}|${String(o.parti)}`;
    const gecerli = !goruldu.has(o.parcaSirasi === null ? balon : parca);
    goruldu.add(balon).add(parca);
    return gecerli;
  });
}

// Balonu tek ölçümle gösteren yer: bir parçada sınır dışı kalan ölçü, başka parçanın uygun ölçüsüyle örtülmez.
export function balonOlcumleri<T extends SiraliOlcum & { uygun: boolean }>(olcumler: readonly T[]): Map<number, T> {
  const son = new Map<number, T>();
  for (const o of gecerliOlcumler(olcumler)) {
    const onceki = son.get(o.balonId);
    if (onceki === undefined || (onceki.uygun && !o.uygun)) son.set(o.balonId, o);
  }
  return son;
}
