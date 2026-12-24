// 5023: planlamanın "emre verilen"i, bölünme ağacı başına. Saf hesap; miktarlar binde.
// Ağacın toplamı elde olandır: yazılmış sarf ile işlenmiş hâlde emre ayrılan. Ağacın içinde her miktar, ham malzemeyi çeken emrindir: bölünen
// işin ilk adımını üst emir yapmıştır, ihtiyacı da üsttedir; malzemenin sonra hangi parçada durduğu ihtiyacı değiştirmez.
// birakilan: emir bitince kendiliğinden kalkan ayrılan. Eksik biten partinin yapılmayan parçasıdır, yeniden istenmez.
export interface AgacUyesi { id: number; ustId: number | null; cekilen: bigint; elde: bigint; birakilan: bigint; ihtiyac: bigint }

const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Toplam çekilenden azsa (ayrılanı kaldırılmış, sahipsiz kalmış) eksilen malzemeyi elinde tutmayandan düşülür; çoksa (işlenmiş stoktan ayrılmış)
// artan önce tutanın, sonra üstlerinin karşılanmamış ihtiyacına, kalanı tutana sayılır.
export function agactaVerilen(agac: readonly AgacUyesi[]): Map<number, bigint> {
  // Bırakılan önce kendi emrinin açığını kapatır; kardeşinin elle kaldırılan ayrılanını örtmesin.
  const uyeler = agac.map((u) => {
    const kendi = u.cekilen > u.elde ? enAzi(u.birakilan, u.cekilen - u.elde) : 0n;
    return { ...u, elde: u.elde + kendi, birakilan: u.birakilan - kendi };
  });
  const verilen = new Map(uyeler.map((u) => [u.id, u.cekilen]));
  const uye = new Map(uyeler.map((u) => [u.id, u]));
  let fark = uyeler.reduce((t, u) => t + u.elde - u.cekilen, 0n);
  if (fark < 0n) {
    fark += enAzi(-fark, uyeler.reduce((t, u) => t + u.birakilan, 0n));
    for (const u of [...uyeler].sort((a, b) => (a.elde - a.cekilen < b.elde - b.cekilen ? -1 : 1))) {
      const dusen = enAzi(-fark, u.cekilen > 0n ? u.cekilen : 0n);
      verilen.set(u.id, u.cekilen - dusen);
      fark += dusen;
    }
    return verilen;
  }
  for (const u of [...uyeler].sort((a, b) => (a.elde - a.cekilen > b.elde - b.cekilen ? -1 : 1))) {
    let artan = enAzi(fark, u.elde - u.cekilen);
    if (artan <= 0n) continue;
    fark -= artan;
    for (let x: AgacUyesi | undefined = u; x !== undefined && artan > 0n; x = x.ustId === null ? undefined : uye.get(x.ustId)) {
      const acik = x.ihtiyac - verilen.get(x.id)!;
      const ek = acik > 0n ? enAzi(artan, acik) : 0n;
      verilen.set(x.id, verilen.get(x.id)! + ek);
      artan -= ek;
    }
    verilen.set(u.id, verilen.get(u.id)! + artan);
  }
  return verilen;
}

// Malzemeyi çeken adım bitince karşılanmamış kısmı (fire payı, eksik sayılan parça) artık istenmez. Hiç çekilmemişse ihtiyaç durur: malzeme
// yazılmadan biten adımın eksiği gizlenmesin.
export const kapananIhtiyac = (bitenAdimIhtiyaci: bigint, bitenAdimdaCekilen: bigint, elle: bigint): bigint => {
  const acik = bitenAdimIhtiyaci - bitenAdimdaCekilen - elle;
  return bitenAdimdaCekilen > 0n && acik > 0n ? acik : 0n;
};

// 5038: malzemesi verilmiş işin yalnız yuvarlamadan kalan eksiği; ağacın fazlası bir kez dağıtılır. Fazladan büyük eksik gerçektir, hiç düşmez.
export function yuvarlamadanKapanan(uyeler: readonly { id: number; verilen: bigint; eksik: bigint }[], fazla: bigint): Map<number, bigint> {
  const sonuc = new Map<number, bigint>();
  let kalan = fazla;
  for (const u of uyeler) {
    if (u.verilen <= 0n || u.eksik <= 0n || u.eksik > kalan) continue;
    sonuc.set(u.id, u.eksik);
    kalan -= u.eksik;
  }
  return sonuc;
}
