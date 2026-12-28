import { adetMiktari, tasinanAdet, binde, bindenMetin, yuvarlamaPayi } from './kurallar.ts';

// 5010: emre elle verilen malzemenin (üretime sarf) bölünen işe geçen payı. Saf hesap; miktarlar binde.
export interface EllePayi { kaynakEmirId: number; hedefEmirId: number; malzemeId: number; statuId: number | null; geri: boolean; miktar: bigint }

const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Emrin (üste ya da kardeşine katılmış kollarıyla tek birim) payları, parçanın geçtiği hâl başına (statü, null: hammadde): gelen, bölündüğü
// işlerden net aldığı; giden, kendinden bölünenlere net verdiği. Birimin içindeki satırlar sayılmaz: katılan kolun payı artık birimindir.
export function birimPaylari(emirler: readonly number[], paylar: readonly EllePayi[]): { gelen: Map<number | null, bigint>; giden: Map<number | null, bigint> } {
  const icinde = new Set(emirler);
  const gelen = new Map<number | null, bigint>(), giden = new Map<number | null, bigint>();
  const ekle = (m: Map<number | null, bigint>, s: number | null, x: bigint) => { m.set(s, (m.get(s) ?? 0n) + x); };
  for (const p of paylar) {
    const k = icinde.has(p.kaynakEmirId), h = icinde.has(p.hedefEmirId);
    if (k === h) continue;
    if (p.geri) ekle(h ? giden : gelen, p.statuId, -p.miktar);
    else ekle(h ? gelen : giden, p.statuId, p.miktar);
  }
  return { gelen, giden };
}
export const payToplami = (paylar: ReadonlyMap<number | null, bigint>): bigint => [...paylar.values()].reduce((t, x) => t + x, 0n);

// Adetle sayılan malzeme bölünen işlere tam parça olarak geçer. Reçetede bir ürüne bütün parça düşmüyorsa (bir çubuktan çok parça) binde birle
// bölünür: tam sayıya inen pay ilk partileri malzemesiz bırakırdı. Fire payı ve partinin büyüklüğü karara girmez, kesirli ihtiyaç bütün parçayı
// bölmez. birUrunluk: malzemenin bu işlerin reçetesindeki bir ürünlük miktarları.
export const tamBolunur = (birim: string | null, birUrunluk: readonly string[]): boolean =>
  birim?.toLocaleLowerCase('tr') === 'adet' && birUrunluk.every((m) => Number.isInteger(Number(m)));

// Bölmede stoktan beklenen önce bölünür, elle payı parçanın ihtiyacından kalandır: iki ayrı yuvarlama bir partide 0,001 eksik bırakırdı.
// ayrica: ana işte kalan ihtiyaç (kolda; stoktaki parça önce kola gider). Elle verilenin ihtiyacı aşan kısmı ana işte kalır.
// Pay tamSayi ise bütün parçadır (tamBolunur); hiçbir parça ihtiyacını aşan pay almaz. Yuvarlamadan artan sondan başa birer birim verilir.
export function ellePaylariBol(
  g: { ihtiyaclar: readonly bigint[]; agirliklar: readonly number[]; elle: bigint; ayrica: bigint; tamSayi: boolean },
): { elle: bigint; stok: bigint }[] {
  const toplam = g.ihtiyaclar.reduce((t, x) => t + x, 0n);
  const stok = enAzi(toplam, sifirdan(toplam + g.ayrica - sifirdan(g.elle)));
  const agirlik = g.agirliklar.reduce((t, a) => t + BigInt(a), 0n);
  const adim = g.tamSayi ? 1000n : 1n;
  const paylar = g.ihtiyaclar.map((n, i) => (agirlik <= 0n ? 0n : enAzi(n, ((stok * BigInt(g.agirliklar[i] ?? 0)) / agirlik / adim) * adim)));
  let artan = stok - paylar.reduce((t, x) => t + x, 0n);
  while (artan > 0n) {
    for (let i = paylar.length - 1; i >= 0 && artan > 0n; i -= 1) {
      const ek = enAzi(enAzi(adim, artan), g.ihtiyaclar[i]! - paylar[i]!);
      paylar[i] = paylar[i]! + ek;
      artan -= ek;
    }
  }
  return paylar.map((s, i) => ({ elle: g.ihtiyaclar[i]! - s, stok: s }));
}

// Planlamanın "emre verilen"i: net sarf, bölmede geçen payla (bölünende artı, bölündüğü işte eksi); toplam değişmez.
export function emreVerilenler(
  sarflar: readonly { emirId: number; malzemeId: number; miktar: string }[], paylar: readonly { emirId: number; malzemeId: number; miktar: string }[],
): { emirId: number; malzemeId: number; miktar: string }[] {
  const sonuc = new Map(sarflar.map((s) => [`${String(s.emirId)}:${String(s.malzemeId)}`, { emirId: s.emirId, malzemeId: s.malzemeId, miktar: s.miktar }]));
  for (const p of paylar) {
    const anahtar = `${String(p.emirId)}:${String(p.malzemeId)}`;
    sonuc.set(anahtar, { emirId: p.emirId, malzemeId: p.malzemeId, miktar: bindenMetin(binde(sonuc.get(anahtar)?.miktar ?? '0') + binde(p.miktar)) });
  }
  return [...sonuc.values()];
}

// Miktar kaynaklardan sırayla, her birinden en çok verebileceği kadar alınır.
export function siraylaAl(miktar: bigint, kaynaklar: readonly { emirId: number; olan: bigint }[]): { emirId: number; miktar: bigint }[] {
  let kalan = sifirdan(miktar);
  return kaynaklar.flatMap((k) => {
    const al = enAzi(kalan, sifirdan(k.olan));
    kalan -= al;
    return al > 0n ? [{ emirId: k.emirId, miktar: al }] : [];
  });
}
// 5020: stokta bulunan, istenen adede yetmiyorsa elle verilenden eklenecek miktar. Yalnız adedi tamamlayan kadar eklenir: tam adet etmeyen
// elle verilen işte kalır, stokta sahipsiz küsurat bırakmaz. Kesirli birimde sayım bir binde kadar fazla çekmiş olabilir (yuvarlamaPayi).
// ortak: olanın üst işlerde duran, öteki partilerin de alacağı kısmı; digerleri: onlara ondan gerekecek. Hepsi ayrı ayrı yukarı yuvarlanınca
// ortak kısım yetmiyorsa parti adedini bozmayan bir bindeyi almaz; yoksa yuvarlamalar birikir, son partinin parçası fasona gidemez (5087).
// Partinin kendi payıyla tamamlanan adet ötekilerden bir şey almaz, kısılmaz: kısılırsa dönüşten sonra bir binde eksik kalır (5101).
export function elleTamamlama(g: { adet: bigint; birim: string; mevcut: bigint; olan: bigint; onceki?: bigint; ortak?: bigint; digerleri?: bigint }): bigint {
  const n = tasinanAdet(g.mevcut + sifirdan(g.olan), Number(g.adet / 1000n), g.birim, g.onceki, 1);
  const tam = sifirdan(adetMiktari(BigInt(n) * 1000n, g.birim, 1, g.onceki) - g.mevcut);
  const ortak = g.ortak ?? 0n;
  const ortaktan = sifirdan(tam - sifirdan(g.olan - ortak));
  const kisa = ortaktan > 0n && (g.digerleri ?? 0n) > 0n && ortaktan + (g.digerleri ?? 0n) > ortak ? yuvarlamaPayi(g.birim, 1) : 0n;
  return enAzi(sifirdan(g.olan), sifirdan(tam - kisa));
}
// 5070: bütünüyle dağıtılmış ana işin sayımda kullandığından iptal edilmemiş partilere ve ana işin hurda ve redlerine (kayip) düşen (kalan) ile partilere
// doğrudan verilip onun yerini tutan (partilerde). Adetler binde. artan: partiye verilip kendi ihtiyacından artan; her parti yalnız kendi
// payı kadarını karşılar, fazlası öteki partinin eksiğini kapatmaz. Pay yukarı yuvarlanır: partilere bölünen küsurat karşılıksız kalmaz.
export interface Parti { adet: bigint; iptal: boolean; artan: bigint; altlar: readonly Parti[] }
export function partilerdeKalan(g: { kullanilan: bigint; kayip: bigint; partiler: readonly Parti[]; tamSayi: boolean }): { kalan: bigint; partilerde: bigint } {
  const adet = (l: readonly Parti[], hepsi: boolean): bigint => l.reduce((t, p) => t + (hepsi || !p.iptal ? p.adet : 0n) + adet(p.altlar, hepsi), 0n);
  const toplam = g.kayip + adet(g.partiler, true);
  if (toplam <= 0n) return { kalan: g.kullanilan, partilerde: 0n };
  const adim = g.tamSayi ? 1000n : 1n;
  const pay = (a: bigint): bigint => ((g.kullanilan * a + toplam * adim - 1n) / (toplam * adim)) * adim;
  const karsilanan = (l: readonly Parti[]): bigint => l.reduce((t, p) => {
    const altta = karsilanan(p.altlar);
    return t + altta + enAzi(sifirdan(p.artan), sifirdan(pay(adet([p], false)) - altta));
  }, 0n);
  return { kalan: g.kullanilan * (g.kayip + adet(g.partiler, false)) / toplam, partilerde: karsilanan(g.partiler) };
}
// 5024: bu işlemde geri alınabilecek miktar; bütün parçayla sayılan malzemede (tamBolunur) tam sayıya iner.
function enCokMetni(miktar: bigint, birim: string | null, tamSayi: boolean): string {
  const enCok = tamSayi ? (sifirdan(miktar) / 1000n) * 1000n : sifirdan(miktar);
  return enCok === 0n ? 'geri alınamaz' : `en çok ${bindenMetin(enCok)}${birim === null ? '' : ` ${birim}`} geri alınabilir`;
}
export const ellePayiKullanildi = (g: { kullananlar: readonly { emirNo: string; miktar: string }[]; enCok: bigint; birim: string | null; tamSayi: boolean }): string =>
  `Bu malzeme bölünen işlerin sayımında kullanıldı (${g.kullananlar.map((k) => `${k.emirNo}: ${k.miktar}`).join(', ')}); ${enCokMetni(g.enCok, g.birim, g.tamSayi)}. Önce o işin sayımını azaltın ya da miktarı kullanılan kadar bırakacak biçimde düzeltin.`;
export function elleSayimdaKullanildi(g: { kullanilan: bigint; enCok: bigint; birim: string | null; tamSayi: boolean; iptal: boolean; dagitilmis: boolean }): string {
  const ilk = `Bu malzemenin ${bindenMetin(g.kullanilan)}${g.birim === null ? '' : ` ${g.birim}`} kadarı sayımda kullanıldı; ${enCokMetni(g.enCok, g.birim, g.tamSayi)}.`;
  if (!g.iptal && g.dagitilmis) return `${ilk} İş partilere dağıtılmış: lot yanlışsa önce doğrusu partilere verilir, sonra bu çıkış geri alınır.`;
  return g.iptal ? ilk : `${ilk} Lot yanlışsa önce doğrusu verilir, sonra bu çıkış geri alınır; fazla sayıldıysa önce sayım geri alınır.`;
}
