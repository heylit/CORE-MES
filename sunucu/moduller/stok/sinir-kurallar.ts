// 5293: bölünmüş işte ailenin istasyona getirdiğinden fazla aldığı, sorulan işin payından bir kez düşülür. Sorulan işin kolları ayrı ayrı bakılır,
// ailenin geri kalanı tek birimdir: üyeleri ayrı bakılsaydı bir partinin fazlası ya da partiden ayrılmış parça her kardeşten yeniden düşerdi.
// Hatalı ayrılan kol ayrıldığı işin, öteki kol üst işinin koludur; kolun kolu zincirle bulunur. Partilere dağıtılmış işin (üst kayıt) partileri
// onun kolu sayılmaz.
export const KALAN_BIRIM = 0;
export interface SinirUyesi { id: number; ustId: number | null; ustKayit: boolean; ayrildigiEmirId: number | null }
// emirler: miktarı sorulan emirler.
export function sinirBirimleri(
  aile: readonly { emirId: number; birimId: number }[], uyeler: readonly SinirUyesi[], emirler: readonly number[],
): { emirId: number; birimId: number }[] {
  const uye = new Map(uyeler.map((x) => [x.id, x]));
  const birimi = new Map(aile.map((x) => [x.emirId, x.birimId]));
  const biraktigi = (id: number): number | null => {
    const x = uye.get(id);
    if (x === undefined) return null;
    if (x.ayrildigiEmirId !== null) return x.ayrildigiEmirId;
    return x.ustId === null || uye.get(x.ustId)?.ustKayit !== false ? null : x.ustId;
  };
  return aile.map(({ emirId, birimId }) => {
    const gorulen = new Set<number>();
    let birim = birimId;
    for (let is = biraktigi(birim); is !== null && !gorulen.has(birim); is = biraktigi(birim)) {
      gorulen.add(birim);
      birim = birimi.get(is) ?? is;
    }
    return { emirId, birimId: emirler.includes(birim) ? birimId : KALAN_BIRIM };
  });
}
