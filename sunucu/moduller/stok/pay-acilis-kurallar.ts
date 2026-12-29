import type { Pay, PayAilesi, PayYeri } from './pay-kurallar.ts';

// 5247: eski stokun parçası hangi işin. Ekranın o an gösterdiği yazılır: hesap ekranların kullandığı paylaşımdan gelir, burada satırlara dağıtılır. Bulunamayan
// parça sahipsiz kalır, iş uydurulmaz.
export interface AcilisGirdisi {
  // Hâli yazılan bakiye satırları, çıkış sırasıyla. lotEmriId: lotun işi.
  satirlar: readonly (PayYeri & { lotEmriId: number | null; miktar: bigint })[];
  // Lotu kimsenin olmayan serbest satırın bölmesi; başka işin eksisinin gizlediği parça dahil.
  bolme: readonly (PayYeri & { emirId: number; miktar: bigint })[];
  sartli: readonly (PayYeri & { emirId: number; miktar: bigint })[];
  // Kolun, üstünün lotunda duran parçası.
  ustLotunda: readonly { statuId: number; emirId: number; miktar: bigint }[];
  // Kapanmış işlerin satırda duran parçası, önce kapanan önde.
  artanlar: (y: PayYeri) => readonly { emirId: number; miktar: bigint }[];
  // Başka işin onayla götürdüğü parça satırın bakiyesinden düşer, kapanmış işin orada duran parçasını gizler; bakiye satırı hiç kalmamış olabilir.
  gizlenenler: readonly (PayYeri & { emirId: number; miktar: bigint })[];
  // Lotsuz serbest satırda açık eksi; satırın bakiyesi o kadar parçayı gizler.
  eksiler: readonly { konumId: number; statuId: number; emirId: number; miktar: bigint }[];
  // Eksisi olan işin serbest satırlardaki hareket neti.
  eksililerinNetleri: readonly (PayYeri & { emirId: number; miktar: bigint })[];
  // Reddedilen ya da karar bekleyen satırda işlerin hareket neti, artı olanlar.
  kapaliKaliteNetleri: readonly (PayYeri & { emirId: number; miktar: bigint })[];
  ayrilanlar: readonly { statuId: number; emirId: number; miktar: bigint }[];
  ustleri: (emir: number) => readonly number[];
}
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (a: bigint): bigint => (a > 0n ? a : 0n);
export const payYerNo = (y: PayYeri): string => [y.konumId, y.partiId, y.statuId, y.kaliteDurumu].join(':');
const yeri = (y: PayYeri): PayYeri => ({ konumId: y.konumId, partiId: y.partiId, statuId: y.statuId, kaliteDurumu: y.kaliteDurumu });
const kullanilir = (y: PayYeri): boolean => y.kaliteDurumu === 'serbest' || y.kaliteDurumu === 'sartli';

export function acilisPaylari(g: AcilisGirdisi): Pay[] {
  const yerler = new Map<string, { yer: PayYeri; bakiye: bigint; lotEmriId: number | null; paylar: Map<number, bigint> }>();
  const satir = (y: PayYeri) => {
    const no = payYerNo(y), s = yerler.get(no) ?? { yer: yeri(y), bakiye: 0n, lotEmriId: null, paylar: new Map<number, bigint>() };
    yerler.set(no, s);
    return s;
  };
  const payi = (y: PayYeri, emirId: number): bigint => satir(y).paylar.get(emirId) ?? 0n;
  const ekle = (y: PayYeri, emirId: number, m: bigint): void => { if (m !== 0n) satir(y).paylar.set(emirId, payi(y, emirId) + m); };
  const bosta = (y: PayYeri): bigint => [...satir(y).paylar.values()].reduce((t, m) => t - m, satir(y).bakiye);
  for (const x of g.satirlar) { const s = satir(x); s.bakiye += x.miktar; s.lotEmriId = x.lotEmriId; }
  for (const x of [...g.bolme, ...g.sartli]) ekle(x, x.emirId, x.miktar);
  const lotlular = g.satirlar.filter((x) => x.lotEmriId !== null && x.miktar > 0n);
  const kollar = g.ustLotunda.map((k) => ({ ...k }));
  for (const x of lotlular.filter(kullanilir)) {
    let kalan = x.miktar;
    for (const k of kollar) {
      if (k.statuId !== x.statuId || k.miktar <= 0n || !g.ustleri(k.emirId).includes(x.lotEmriId!)) continue;
      const m = enAz(k.miktar, kalan);
      ekle(x, k.emirId, m);
      k.miktar -= m;
      kalan -= m;
    }
    ekle(x, x.lotEmriId!, kalan);
  }
  // Eksi, artandan önce yazılır: satırın gizlediği parça böylece boşta görünür. Bakiyesi sıfır olan satırda da ikisi yan yana durur.
  for (const e of g.eksiler) ekle({ ...e, partiId: null, kaliteDurumu: 'serbest' }, e.emirId, -e.miktar);
  for (const x of g.gizlenenler) satir(x);
  for (const { yer, lotEmriId } of [...yerler.values()]) {
    if (lotEmriId !== null || !kullanilir(yer)) continue;
    const artanlar = g.artanlar(yer).map((a) => ({ emirId: a.emirId, miktar: sifirdan(a.miktar - sifirdan(payi(yer, a.emirId))) }));
    let gizli = artanlar.reduce((t, a) => t + a.miktar, 0n) - sifirdan(bosta(yer));
    for (const e of g.gizlenenler) {
      if (gizli <= 0n) break;
      if (payYerNo(e) !== payYerNo(yer)) continue;
      const m = enAz(gizli, sifirdan(e.miktar + enAz(payi(yer, e.emirId), 0n)));
      ekle(yer, e.emirId, -m);
      gizli -= m;
    }
    for (const a of artanlar) ekle(yer, a.emirId, sifirdan(enAz(a.miktar, bosta(yer))));
  }
  // İşin eksisinin karşılığı olan parça başka yerde aynı işindir: ekran ikisini de göstermez, sonraki düzeltme parçayı kimsenin sayardı.
  for (const e of [...yerler.values()].flatMap((s) => [...s.paylar].flatMap(([emirId, m]) => (m < 0n ? [{ ...s.yer, emirId }] : [])))) {
    let kalan = -payi(e, e.emirId);
    for (const n of g.eksililerinNetleri) {
      if (kalan <= 0n) break;
      if (n.emirId !== e.emirId || n.statuId !== e.statuId || payYerNo(n) === payYerNo(e)) continue;
      const m = enAz(kalan, enAz(n.miktar - payi(n, n.emirId), bosta(n)));
      if (m <= 0n) continue;
      ekle(n, n.emirId, m);
      kalan -= m;
    }
  }
  const kapalilar = g.satirlar.filter((x) => !kullanilir(x) && x.miktar > 0n);
  for (const x of kapalilar) {
    // Netler bakiyeyi aşıyorsa parça iş yazılmadan çıkmıştır; işin kesin olan kadarı yazılır.
    const netler = g.kapaliKaliteNetleri.filter((n) => payYerNo(n) === payYerNo(x)), fazla = sifirdan(netler.reduce((t, n) => t + n.miktar, 0n) - bosta(x));
    for (const n of netler) ekle(x, n.emirId, sifirdan(n.miktar - fazla));
    if (x.lotEmriId !== null && bosta(x) > 0n) ekle(x, x.lotEmriId, bosta(x));
  }
  // Hatalı parçanın kolu: ayrılanının açıkta kalanı, reddedilen ya da karar bekleyen satırda geldiği işin adıyla duran parçadır.
  for (const r of g.ayrilanlar) {
    let eksik = [...yerler.values()].reduce((t, s) => { const m = s.yer.statuId === r.statuId ? s.paylar.get(r.emirId) ?? 0n : 0n; return m > 0n ? t - m : t; }, r.miktar);
    for (const x of kapalilar) {
      if (x.statuId !== r.statuId) continue;
      for (const u of g.ustleri(r.emirId)) {
        const m = enAz(payi(x, u), eksik);
        if (m <= 0n) continue;
        ekle(x, u, -m);
        ekle(x, r.emirId, m);
        eksik -= m;
      }
    }
  }
  return [...yerler.values()].flatMap(({ yer, paylar }) =>
    [...[...paylar].map(([emirId, miktar]): Pay => ({ ...yer, emirId, miktar })), { ...yer, emirId: null, miktar: bosta(yer) }].filter((p) => p.miktar !== 0n));
}

// Gece karşılaştırması: bugünkü ekran hesabı ile yazılı kayıt. 'farkli' dışındakilerin nedeni bilinir.
export const PAY_FARKI_SINIFLARI = ['yer', 'aile', 'sahipsiz', 'belirsiz', 'eksi', 'farkli'] as const;
export type PayFarkiSinifi = (typeof PAY_FARKI_SINIFLARI)[number];
export interface PayFarki { sinif: PayFarkiSinifi; statuId: number; satirlar: (PayYeri & { ekran: { emirId: number | null; miktar: bigint }[]; kayit: { emirId: number | null; miktar: bigint }[] })[] }
export interface PayKiyasi { satir: number; ayni: number; farklar: PayFarki[] }

export function payKiyasla(ekran: readonly Pay[], kayit: readonly Pay[], a: PayAilesi): PayKiyasi {
  type Dagilim = Map<number | null, bigint>;
  const grupla = (l: readonly Pay[]): Map<string, Dagilim> => {
    const m = new Map<string, Dagilim>();
    for (const p of l) {
      // Katılmış kolun parçası katıldığı işindir; kayıtta kolun adıyla durur.
      const emirId = p.emirId === null ? null : a.ana(p.emirId), d = m.get(payYerNo(p)) ?? new Map<number | null, bigint>();
      m.set(payYerNo(p), d.set(emirId, (d.get(emirId) ?? 0n) + p.miktar));
    }
    return m;
  };
  const yerler = new Map([...ekran, ...kayit].map((p) => [payYerNo(p), yeri(p)]));
  const [e, k] = [grupla(ekran), grupla(kayit)];
  const fark = (x: Dagilim, y: Dagilim): Map<number | null, bigint> =>
    new Map([...new Set([...x.keys(), ...y.keys()])].map((i) => [i, (x.get(i) ?? 0n) - (y.get(i) ?? 0n)] as const).filter(([, m]) => m !== 0n));
  const bos: Dagilim = new Map();
  const farkli = [...yerler].filter(([no]) => fark(e.get(no) ?? bos, k.get(no) ?? bos).size > 0);
  const topla = (g: ReadonlyMap<string, Dagilim>, statuId: number): Dagilim => {
    const t: Dagilim = new Map();
    for (const [no, y] of yerler) if (y.statuId === statuId) for (const [i, m] of g.get(no) ?? []) t.set(i, (t.get(i) ?? 0n) + m);
    return t;
  };
  const yaz = (d: Dagilim | undefined) => [...d ?? []].filter(([, m]) => m !== 0n).map(([emirId, miktar]) => ({ emirId, miktar }));
  const farklar = [...new Set(farkli.map(([, y]) => y.statuId))].map((statuId): PayFarki => {
    const satirlari = farkli.filter(([, y]) => y.statuId === statuId), [et, kt] = [topla(e, statuId), topla(k, statuId)], isler = fark(et, kt);
    const aileler = new Map<number | null, bigint>();
    for (const [i, m] of isler) { const kok = i === null ? null : a.kok(i); aileler.set(kok, (aileler.get(kok) ?? 0n) + m); }
    const eksili = satirlari.some(([no]) => [...e.get(no) ?? [], ...k.get(no) ?? []].some(([i, m]) => i !== null && m < 0n));
    const isli = [...aileler].flatMap(([i, m]) => (i === null || m === 0n ? [] : [m]));
    // sahipsiz: ekranın bilmediği işi kayıt bilir. belirsiz: kayıt parçayı kimsenin saymaz ya da kimin parçasının gittiğini bilmez.
    const sinif: PayFarkiSinifi = isler.size === 0 ? 'yer'
      : [...aileler.values()].every((m) => m === 0n) ? 'aile'
        : isli.every((m) => m > 0n) || satirlari.some(([no]) => (k.get(no)?.get(null) ?? 0n) < 0n) ? 'belirsiz'
          : isli.every((m) => m < 0n) ? 'sahipsiz'
            : eksili ? 'eksi' : 'farkli';
    return { sinif, statuId, satirlar: satirlari.map(([no, y]) => ({ ...y, ekran: yaz(e.get(no)), kayit: yaz(k.get(no)) })) };
  });
  return { satir: yerler.size, ayni: yerler.size - farkli.length, farklar };
}
