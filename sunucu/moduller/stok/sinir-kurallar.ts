// 5293: bölünmüş işte kardeşin istasyona getirdiğinden fazla aldığı düşülürken kolun aldığı, parçasını bıraktığı işin birimine sayılır. Hatalı
// ayrılan kol ayrıldığı işin, öteki kol üst işinin birimindedir; kolun kolu zincirle bulunur. Partilere dağıtılmış iş (üst kayıt) bağlamaz:
// bütün partiler tek birim olur, birinin fazlası ötekinin duran parçasında gizlenirdi.
export interface SinirUyesi { id: number; ustId: number | null; ustKayit: boolean; ayrildigiEmirId: number | null }
// emirler: miktarı sorulan emirler. Onların kolları ayrı kalır, kolun aldığı işin kendi parçasından düşer.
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
    return { emirId, birimId: emirler.includes(birim) ? birimId : birim };
  });
}
