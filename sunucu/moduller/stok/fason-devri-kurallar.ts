// 5415: bırakılıp depo teslim almamış adedin saf kuralı. Adet saklanmaz; bırakma, alma, geri çekme ve stok hareketlerinden işlem sırasıyla
// izlenir. Sıra önemlidir: sayımda düşen parça, aynı satıra sonradan yazılan parçayla geri canlanmaz.
export interface IzlenenDevir { id: number; satir: string; miktar: bigint; hareketSirasi: number; islem: string; an: number; uretimEmriId: number; isinPayi: bigint }
export interface IzlenenOlay { id: number; devirId: number; miktar: bigint; hareketSirasi: number; islem: string; an: number }
// Bir işlemin satırdaki net etkisi, hareketin üretim emri başına; sira o emrin satırdaki son hareketidir.
export interface SatirIslemi { satir: string; islem: string; sira: number; net: bigint; uretimEmriId: number | null }

// Devirler eskiden yeniye verilir; sığmayan kısım en yeni kayıttan düşer, en eski kayıt önce dolar.
export function sigdir(aciklar: Map<number, bigint>, sirali: readonly number[], sinir: bigint): void {
  let kalan = sinir > 0n ? sinir : 0n;
  for (const id of sirali) {
    const a = aciklar.get(id) ?? 0n;
    const m = a < kalan ? a : kalan;
    aciklar.set(id, m);
    kalan -= m;
  }
}

interface Adim { sira: number; an: number; yeni: IzlenenDevir[]; olaylar: IzlenenOlay[]; net: bigint; emirler: Map<number | null, bigint> }
// bakiyeler: satırın bugünkü miktarı, bütün kaliteleri toplanmış. Bakiye her işlemin sonunda ölçülür: geri alıp yeniden yazan işlemin
// ara değeri kaydı düşürmez.
export function acikMiktarlar(devirler: readonly IzlenenDevir[], olaylar: readonly IzlenenOlay[], islemler: readonly SatirIslemi[], bakiyeler: ReadonlyMap<string, bigint>): Map<number, bigint> {
  const acik = new Map<number, bigint>();
  for (const satir of new Set(devirler.map((d) => d.satir))) {
    const buradaki = devirler.filter((d) => d.satir === satir).sort((a, b) => a.id - b.id);
    const adimlar = new Map<string, Adim>();
    // Hareketsiz kayıt, gördüğü son hareketin hemen ardındadır; aynı hareketi görenler yazıldıkları anla sıralanır.
    const adim = (islem: string, sira: number, an = 0): Adim => {
      const a = adimlar.get(islem) ?? { sira: 0, an: 0, yeni: [], olaylar: [], net: 0n, emirler: new Map<number | null, bigint>() };
      a.sira = Math.max(a.sira, sira);
      a.an = Math.max(a.an, an);
      adimlar.set(islem, a);
      return a;
    };
    for (const d of buradaki) adim(d.islem, d.hareketSirasi + 0.5, d.an).yeni.push(d);
    for (const o of olaylar) if (buradaki.some((d) => d.id === o.devirId)) adim(o.islem, o.hareketSirasi + 0.5, o.an).olaylar.push(o);
    for (const i of islemler) {
      if (i.satir !== satir) continue;
      const a = adim(i.islem, i.sira);
      a.net += i.net;
      a.emirler.set(i.uretimEmriId, (a.emirler.get(i.uretimEmriId) ?? 0n) + i.net);
    }
    const sirali = [...adimlar.values()].sort((a, b) => a.sira - b.sira || a.an - b.an);
    let bakiye = (bakiyeler.get(satir) ?? 0n) - sirali.reduce((t, a) => t + a.net, 0n);
    const kimlikler: number[] = [];
    // İşin satırdaki kendi parçası, en çok: ortak lotta başka işin parçası onun bırakmasını ayakta tutmaz. Emri yazılmamış azalma kimin olduğu
    // bilinmediğinden yalnız satırın bakiyesiyle sınırlar.
    const paylar = new Map<number, bigint>();
    for (const a of sirali) {
      bakiye += a.net;
      const sahipsiz = a.emirler.get(null) ?? 0n;
      for (const [emir, pay] of paylar) { const p = pay + (a.emirler.get(emir) ?? 0n) + (sahipsiz > 0n ? sahipsiz : 0n); paylar.set(emir, p > 0n ? p : 0n); }
      for (const d of a.yeni) {
        acik.set(d.id, d.miktar);
        kimlikler.push(d.id);
        const p = paylar.get(d.uretimEmriId) ?? 0n;
        paylar.set(d.uretimEmriId, p > d.isinPayi ? p : d.isinPayi);
      }
      for (const o of a.olaylar) { const k = (acik.get(o.devirId) ?? 0n) - o.miktar; acik.set(o.devirId, k > 0n ? k : 0n); }
      for (const [emir, pay] of paylar) sigdir(acik, buradaki.filter((d) => d.uretimEmriId === emir && kimlikler.includes(d.id)).map((d) => d.id), pay);
      sigdir(acik, kimlikler, bakiye);
    }
  }
  return acik;
}

// Alınan adedin devirlere dağılımı: en eski bırakma önce kapanır.
export function devirlereDagit<T extends { id: number; acik: bigint }>(devirler: readonly T[], miktar: bigint): { devir: T; miktar: bigint }[] {
  const sonuc: { devir: T; miktar: bigint }[] = [];
  let kalan = miktar;
  for (const devir of [...devirler].sort((a, b) => a.id - b.id)) {
    const m = devir.acik < kalan ? devir.acik : kalan;
    if (m <= 0n) continue;
    sonuc.push({ devir, miktar: m });
    kalan -= m;
  }
  return sonuc;
}

// Bırakılan parçanın basılacak etiketi: elde açık etiket varsa yalnız eksik kalan basılır. bekleyen: aynı satırda bırakılmış, alınmamış öteki parça.
export function basilacakEtiket(g: { birakilan: bigint; bekleyen: bigint; acikEtiket: bigint }): bigint {
  const eksik = g.birakilan + g.bekleyen - g.acikEtiket;
  return eksik <= 0n ? 0n : eksik < g.birakilan ? eksik : g.birakilan;
}

// Götürülen, deponun teslim almadığı parça stokta satırındadır, elde değildir. Satır onun altına inecekse kişi uyarılır; zaten altındaysa
// ya da artıyorsa işlem o parçaya dokunmuyordur.
export const goturuleneUzanirMi = (g: { bakiye: bigint; azalan: bigint; goturulen: bigint }): boolean => g.goturulen > 0n && g.azalan > 0n && g.bakiye - g.azalan < g.goturulen;

// Üretim akışındaki devir satırının nedeni: alınanın eksiği ve etiketin okutulup okutulmadığı kişinin yazdığından önce gelir.
export function devirNedeni(d: { durum: string; eksikAdet: number; neden: string | null }): string | null {
  const parcalar = [
    d.durum === 'alindi_elle' ? 'Etiketi okutulmadı' : null,
    d.eksikAdet > 0 ? [`${String(d.eksikAdet)} adet eksik`, d.neden].filter((x) => x !== null).join(': ') : d.neden,
  ].filter((x) => x !== null);
  return parcalar.length === 0 ? null : parcalar.join(' · ');
}
