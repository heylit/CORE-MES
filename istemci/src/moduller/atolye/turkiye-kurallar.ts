// 4707: Türkiye haritasının kuralları (saf): firmanın yeri, dışarıdaki işin özeti ve kutuların yerleşimi. Çizim ve veri yok.
import type { HaritaFirmasi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { DisFirma, DisFirmaIsi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import type { MakineDurumu } from '../../ortak/arayuz/index.ts';
import type { HaritaGorunumu } from '../../ortak/harita/Harita.tsx';

export interface Il { ad: string; orta: readonly number[] }
export type Suzgec = 'hepsi' | 'isli' | 'fason' | 'musteri' | 'tedarikci';
export interface Firma extends HaritaFirmasi { isler: readonly DisFirmaIsi[]; yaklasik: boolean }
export type YerliFirma = Firma & { enlem: number; boylam: number };

const HARF: Record<string, string> = { ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i' };
const sade = (m: string): string => m.trim().toLocaleLowerCase('tr').replace(/[ışğüöçâî]/g, (h) => HARF[h] ?? h);
// Yalnız tam il adı eşleşir; "Ankara/Ostim" gibi metin tahmin edilmez, firma "Konumu yok" listesine düşer.
export const ilBul = (il: string | null, iller: readonly Il[]): Il | null => (il === null ? null : iller.find((i) => sade(i.ad) === sade(il)) ?? null);

// İki okuma tek listede birleşir. Firma kartını okuyamayan kişide yalnız dışarıda işi olanlar vardır; pasif firma da yalnız işiyle gelir.
// Koordinatı olmayan firma il merkezinde "yaklaşık" durur; yurt dışındaki firma haritaya konmaz.
export function firmalariBirlestir(kayitli: readonly HaritaFirmasi[], disarida: readonly DisFirma[], iller: readonly Il[]): Firma[] {
  const isler = new Map(disarida.map((f) => [f.firmaId, f.isler]));
  const bilinen = new Set(kayitli.map((f) => f.id));
  const hepsi: HaritaFirmasi[] = [...kayitli, ...disarida.filter((f) => !bilinen.has(f.firmaId)).map((f) => (
    { id: f.firmaId, ad: f.ad, tur: f.tur, fason: f.fason, il: f.il, ilce: null, yurtDisi: f.yurtDisi, enlem: f.enlem, boylam: f.boylam }))];
  return hepsi.map((f) => {
    const il = f.enlem === null && !f.yurtDisi ? ilBul(f.il, iller) : null;
    return { ...f, isler: isler.get(f.id) ?? [], yaklasik: il !== null, enlem: il?.orta[1] ?? f.enlem, boylam: il?.orta[0] ?? f.boylam };
  });
}
export const yerliMi = (f: Firma): f is YerliFirma => f.enlem !== null && f.boylam !== null && !f.yurtDisi;

export function suzgectenGecer(f: Firma, s: Suzgec): boolean {
  if (s === 'hepsi') return true;
  if (s === 'isli') return f.isler.length > 0;
  return s === 'fason' ? f.fason : f.tur === s || f.tur === 'ikisi';
}
export const rolAdi = (f: Pick<Firma, 'tur' | 'fason'>): string =>
  f.fason ? 'Fason firma' : f.tur === 'musteri' ? 'Müşteri' : f.tur === 'tedarikci' ? 'Tedarikçi' : 'Müşteri ve tedarikçi';

export const gecikme = (f: Pick<Firma, 'isler'>): number => Math.max(0, ...f.isler.map((i) => i.gecikme ?? 0));
export const gunAy = (t: string): string => `${t.slice(8, 10)}.${t.slice(5, 7)}`;
const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
export const isMiktari = (i: Pick<DisFirmaIsi, 'miktar' | 'birim'>): string => `${sayi(Number(i.miktar))}${i.birim === null ? '' : ` ${i.birim}`}`;

// Firmada ve yoldaki miktar birim birim toplanır (kg ile adet toplanmaz). Gidecek parça bizdedir, katılmaz.
export function disaridakiMiktar(isler: readonly DisFirmaIsi[]): string {
  const m = new Map<string, number>();
  for (const i of isler) if (i.yer !== 'gidecek') m.set(i.birim ?? '', (m.get(i.birim ?? '') ?? 0) + Number(i.miktar));
  return [...m].map(([birim, n]) => `${sayi(n)}${birim === '' ? '' : ` ${birim}`}`).join(' · ');
}
// Durumun işi olan firmada anlamı vardır; işi olmayanda null.
export function disDurumu(f: Pick<Firma, 'isler'>): { durum: MakineDurumu; metin: string } | null {
  if (f.isler.length === 0) return null;
  const g = gecikme(f);
  if (g > 0) return { durum: 'durdu', metin: `${String(g)} gün geç` };
  const disari = f.isler.filter((i) => i.yer !== 'gidecek');
  if (disari.length === 0) return { durum: 'sirada', metin: 'Gidecek' };
  if (disari.every((i) => i.tur === 'sevkiyat')) return { durum: 'calisiyor', metin: 'Müşteriye yolda' };
  const donus = disari.flatMap((i) => (i.tur === 'fason' && i.tarih !== null ? [i.tarih] : [])).sort()[0];
  return { durum: 'calisiyor', metin: donus === undefined ? 'Dışarıda' : `Dönüş ${gunAy(donus)}` };
}

// ---- Yerleşim ----

export type KutuDurumu = MakineDurumu | 'bos';
export interface Kutu { anahtar: string; uyeler: YerliFirma[]; sol: number; ust: number; en: number; boy: number; baslik: string; alt: string; durum: KutuDurumu; yaklasik: boolean }
export interface Isaret { uyeler: YerliFirma[]; x: number; y: number }
export interface Yerlesim { kutular: Kutu[]; isaretler: Isaret[]; iller: { ad: string; x: number; y: number }[] }
type Dikdortgen = readonly [x0: number, y0: number, x1: number, y1: number];

const DAR_EN = 500;
const ISARET_ARALIGI = 24;
const KUTU_ARALIGI = 16;
const ISARET_YARICAPI = 7;
// Adı kutuya yazılacak kadar yaklaşılmış ölçek (km başına piksel); daha uzakta işi olmayan firma yalnız işarettir.
const AD_OLCEGI = 2.5;
const IL_ADI_AZAMI_OLCEK = 14;

export function kutuYazisi(u: readonly YerliFirma[], dar: boolean): Pick<Kutu, 'baslik' | 'alt' | 'durum'> {
  const isler = u.flatMap((f) => f.isler);
  const miktar = disaridakiMiktar(isler);
  if (u.length === 1) {
    const f = u[0]!, d = disDurumu(f);
    const alt = d === null ? '' : d.durum === 'durdu' ? d.metin : miktar === '' ? 'gidecek' : miktar;
    // Dar ekranda ikinci satır yalnız gecikende yazılır.
    return { baslik: f.ad, alt: dar && d?.durum !== 'durdu' ? '' : alt, durum: d?.durum ?? 'bos' };
  }
  const gec = u.filter((f) => gecikme(f) > 0).length;
  // Toplu kutu hangi ili topladığını yazar; aynı yerin ölçüye göre değişen sayısı iki ayrı doğru gibi okunmaz.
  const iller = [...new Set(u.map((f) => f.il ?? 'İli yazılmamış'))];
  return {
    baslik: iller.length > 1 ? `${iller[0]!} +${String(iller.length - 1)} il` : iller[0]!,
    alt: `${String(u.length)} firma${gec > 0 ? ` · ${String(gec)} geç` : miktar !== '' && !dar ? ` · ${miktar}` : ''}`,
    durum: gec > 0 ? 'durdu' : isler.length > 0 ? 'calisiyor' : 'bos',
  };
}

// Dışarıda işi olan firma adlı kutudur, geciken önce yerleşir; yerine sığmayan en yakın kutuya katılır, hiçbir firma kaybolmaz. İşi olmayan
// küçük işarettir, yakınlar tek sayıda toplanır. yazi: kök yazı boyunun 16 piksele oranı (yazı büyüyünce kutu da büyür).
export function yerlestir(g: HaritaGorunumu, firmalar: readonly YerliFirma[], fabrika: { enlem: number; boylam: number } | null, iller: readonly Il[], yazi: number): Yerlesim {
  const dar = g.en < DAR_EN;
  // Fabrikamızın etiketinin altında kalan firma görünmezdi; etiketin hemen altındaki işarette toplanır.
  const fabrikaYari = (dar ? 20 : 60) * yazi;
  const etiketAltinda = (f: YerliFirma): boolean => fabrika !== null && Math.abs(g.x(f.boylam) - g.x(fabrika.boylam)) < fabrikaYari + 12
    && g.y(f.enlem) > g.y(fabrika.enlem) - 34 * yazi - 12 && g.y(f.enlem) < g.y(fabrika.enlem) + 14;
  const x = (f: YerliFirma): number => g.x(etiketAltinda(f) ? fabrika!.boylam : f.boylam);
  const y = (f: YerliFirma): number => (etiketAltinda(f) ? g.y(fabrika!.enlem) + 14 : g.y(f.enlem));
  const dolu: Dikdortgen[] = [];
  if (fabrika !== null) { const fx = g.x(fabrika.boylam), fy = g.y(fabrika.enlem); dolu.push([fx - fabrikaYari, fy - 46 * yazi, fx + fabrikaYari, fy + 4]); }
  // Yakınlaştırma düğmelerinin altına kutu konmaz.
  dolu.push(g.en < 700 ? [g.en - 62, g.boy - 62, g.en, g.boy] : [g.en - 76, 0, g.en, 130]);
  const bos = (sol: number, ust: number, w: number, h: number): boolean => sol >= 4 && ust >= 4 && sol + w <= g.en - 4 && ust + h <= g.boy - 4
    && !dolu.some((q) => sol < q[2] + 3 && sol + w + 3 > q[0] && ust < q[3] + 3 && ust + h + 3 > q[1]);

  const gorunen = firmalar.filter((f) => x(f) > -10 && y(f) > -10 && x(f) < g.en + 10 && y(f) < g.boy + 10)
    .sort((a, b) => gecikme(b) - gecikme(a) || Number(b.isler.length > 0) - Number(a.isler.length > 0) || a.id - b.id);
  const isaretler: Isaret[] = [];
  for (const f of [...gorunen].reverse()) {
    const yakin = isaretler.find((q) => Math.hypot(q.x - x(f), q.y - y(f)) < ISARET_ARALIGI);
    if (yakin) yakin.uyeler.push(f); else isaretler.push({ uyeler: [f], x: x(f), y: y(f) });
  }
  for (const q of isaretler) {
    if (dar && q.uyeler.every((f) => f.isler.length === 0)) continue;
    const r = (q.uyeler.length > 1 ? 13 : ISARET_YARICAPI) * yazi;
    dolu.push([q.x - r, q.y - r, q.x + r, q.y + r]);
  }
  const sabit = dolu.length;

  const olcu = (k: Pick<Kutu, 'baslik' | 'alt'>): [en: number, boy: number] => [Math.max(k.baslik.length * 7.9, k.alt.length * 6.6) * yazi + 26, Math.round((k.alt === '' ? 24 : 38) * yazi)];
  const yerBul = (ox: number, oy: number, w: number, h: number): [number, number] | undefined => {
    const aday: [number, number][] = [];
    for (const d of dar ? [14, 26, 42, 58, 80, 104] : [14, 26, 42, 64, 88, 116]) {
      aday.push([ox - w / 2, oy - h - d], [ox + d, oy - h / 2], [ox - w - d, oy - h / 2], [ox - w / 2, oy + d], [ox + d, oy - h - d], [ox - w - d, oy - h - d], [ox + d, oy + d], [ox - w - d, oy + d]);
    }
    // Dar ekranda işaretin üstüne ortalanamayan kutu kenara yaslanır.
    if (dar) for (const d of [26, 48, 74, 104]) for (const kenar of [6, g.en - w - 6]) aday.push([kenar, oy - h - d], [kenar, oy + d]);
    return aday.find((q) => bos(q[0], q[1], w, h));
  };
  const kutuYap = (u: YerliFirma[], yer: (w: number, h: number) => [number, number] | undefined): Kutu | null => {
    const k = kutuYazisi(u, dar), [en, boy] = olcu(k), p = yer(en, boy);
    if (p === undefined) return null;
    dolu.push([p[0], p[1], p[0] + en, p[1] + boy]);
    return { ...k, anahtar: u.map((f) => f.id).join('-'), uyeler: u, sol: p[0], ust: p[1], en, boy, yaklasik: u.every((f) => f.yaklasik) };
  };
  const orta = (u: readonly YerliFirma[]): [number, number] => [u.reduce((t, f) => t + x(f), 0) / u.length, u.reduce((t, f) => t + y(f), 0) / u.length];

  const gruplar: YerliFirma[][] = [];
  for (const f of gorunen.filter((q) => q.isler.length > 0)) {
    const yakin = gruplar.find((u) => Math.hypot(x(u[0]!) - x(f), y(u[0]!) - y(f)) < KUTU_ARALIGI);
    if (yakin) yakin.push(f); else gruplar.push([f]);
  }
  let kutular: Kutu[] = [];
  while (gruplar.length > 0) {
    dolu.length = sabit;
    kutular = [];
    let sigmayan = -1;
    for (const [i, u] of gruplar.entries()) {
      const k = kutuYap(u, (w, h) => yerBul(...orta(u), w, h));
      if (k === null) { sigmayan = i; break; }
      kutular.push(k);
    }
    if (sigmayan === -1) break;
    if (gruplar.length === 1) { kutular = [kutuYap(gruplar[0]!, () => [8, 8])!]; break; }
    const [cikan] = gruplar.splice(sigmayan, 1);
    const uzaklik = (u: YerliFirma[]): number => Math.hypot(x(u[0]!) - x(cikan![0]!), y(u[0]!) - y(cikan![0]!));
    gruplar.reduce((a, b) => (uzaklik(b) < uzaklik(a) ? b : a)).push(...cikan!);
  }
  // Dar ekranda işi olmayan firma yalnız işarettir; adı basınca açılan kartta ve listededir.
  if (g.olcek > AD_OLCEGI && !dar) for (const q of isaretler) {
    if (q.uyeler.length > 1 || q.uyeler[0]!.isler.length > 0) continue;
    const ara = ISARET_YARICAPI * yazi + 4;
    const k = kutuYap(q.uyeler, (w, h) => ([[q.x + ara, q.y - h / 2], [q.x - w - ara, q.y - h / 2], [q.x - w / 2, q.y - h - ara]] as [number, number][]).find((p) => bos(p[0], p[1], w, h)));
    if (k !== null) kutular.push(k);
  }
  const adlar = g.olcek > IL_ADI_AZAMI_OLCEK ? [] : iller.flatMap((i) => {
    const ix = g.x(i.orta[0]!), iy = g.y(i.orta[1]!), w = i.ad.length * 6.5 * yazi, h = 16 * yazi;
    if (!bos(ix - w / 2, iy - h / 2, w, h)) return [];
    dolu.push([ix - w / 2, iy - h / 2, ix + w / 2, iy + h / 2]);
    return [{ ad: i.ad, x: ix, y: iy }];
  });
  return { kutular, isaretler, iller: adlar };
}

// Aynı yerdeki firmalar yaklaşarak ayrılmaz (yaklaşık 1 km); üstüne basılınca liste açılır.
export const ayniYerde = (u: readonly YerliFirma[]): boolean => u.every((f) => Math.hypot(f.enlem - u[0]!.enlem, f.boylam - u[0]!.boylam) < 0.01);
// Kendi fabrikasına odaklanma: yeterince yaklaşılmış ve fabrika ekranın ortasında.
export const FABRIKA_GIRIS_OLCEGI = 62;
export const fabrikayaOdakli = (g: HaritaGorunumu, f: { enlem: number; boylam: number }): boolean =>
  g.olcek >= FABRIKA_GIRIS_OLCEGI && Math.hypot(g.x(f.boylam) - g.en / 2, g.y(f.enlem) - g.boy / 2) < 90;
export function firmaAra(f: Firma, metin: string): boolean {
  const q = metin.trim().toLocaleLowerCase('tr');
  return q === '' || [f.ad, f.il, f.ilce, ...f.isler.flatMap((i) => [i.emirNo, i.malzeme, i.adim])].some((m) => m?.toLocaleLowerCase('tr').includes(q) ?? false);
}
// Listede geciken, sonra dışarıda işi olan, sonra ada göre.
export const listeSirasi = (a: Firma, b: Firma): number =>
  gecikme(b) - gecikme(a) || Number(b.isler.length > 0) - Number(a.isler.length > 0) || a.ad.localeCompare(b.ad, 'tr', { numeric: true });
