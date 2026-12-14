import type { HazirlikMaddeTanimi, HazirlikSablonuCevabi, HazirlikSablonuYazGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { GONDERME_MADDELERI, type GondermeMaddesi } from '#paylasilan/sozlesme/gonderme-kurallari.ts';

// 4076-2: hazırlık şablonu tek tabloda (satır operasyon türü, sütun hazırlık maddesi). Türler önerilen liste adıyla gruplanır; grup satırı
// gruptaki bütün türleri birlikte değiştirir. Kayıt değişen her türe kendi beklenen sürümüyle ayrı yeni sürüm yazar (uç tür başınadır).
export type Tur = HazirlikSablonuCevabi['turler'][number];
export type Madde = Pick<HazirlikMaddeTanimi, 'kod' | 'ad' | 'durduran'> & { operasyonGruplari?: readonly string[] | null };
// Tür anahtarı → madde kodu → gerekli mi. Yalnız kişinin dokunduğu türler tutulur; geri kalanı sunucudaki şablondur.
export type Isaretler = Readonly<Record<string, Readonly<Record<string, boolean>>>>;

export const VARSAYILAN_GRUP = 'Varsayılan';
export const turAnahtari = (t: Pick<Tur, 'operasyonTipiId'>): string => (t.operasyonTipiId === null ? 'varsayilan' : String(t.operasyonTipiId));

// Operasyona özgü madde yalnız kendi grubundaki türde geçerlidir (sunucu da aynı kuralı uygular, 3948).
export const grupIcinde = (m: Madde, t: Pick<Tur, 'grup'>): boolean => (m.operasyonGruplari ?? null) === null || (t.grup !== null && (m.operasyonGruplari ?? []).includes(t.grup));
// Şablonda satırı olmayan madde, grubundaysa gerekli sayılır.
export const ilkHal = (m: Madde, t: Tur): boolean => t.satirlar.find((s) => s.madde === m.kod)?.gerekli ?? grupIcinde(m, t);
export const hal = (m: Madde, t: Tur, isaret: Isaretler): boolean => isaret[turAnahtari(t)]?.[m.kod] ?? ilkHal(m, t);
// Durduran madde yalnız müdürün kaydında kapanır; müdür değilse açılabilir ama kapatılamaz.
export const kilitli = (m: Madde, t: Tur, isaret: Isaretler, durduranAcabilir: boolean): boolean => m.durduran && !durduranAcabilir && hal(m, t, isaret);
export const oneridekiHal = (m: Madde, t: Tur, durduranAcabilir: boolean): boolean =>
  t.oneri === null ? ilkHal(m, t) : (!t.oneri.gerekmez.includes(m.kod) && grupIcinde(m, t)) || (m.durduran && !durduranAcabilir);

export interface Grup { ad: string; turler: Tur[] }
export function gruplar(turler: readonly Tur[]): Grup[] {
  const g: Grup[] = [];
  for (const t of turler) {
    const ad = t.oneri?.ad ?? VARSAYILAN_GRUP;
    const var_ = g.find((x) => x.ad === ad);
    if (var_ === undefined) g.push({ ad, turler: [t] }); else var_.turler.push(t);
  }
  return g;
}

// Arama tür adında ya da grup adında geçer; grup adı eşleşirse bütün türleri görünür.
export function gruplariSuz(g: readonly Grup[], arama: string): Grup[] {
  const a = arama.trim().toLocaleLowerCase('tr');
  if (a === '') return [...g];
  return g.flatMap((x) => {
    if (x.ad.toLocaleLowerCase('tr').includes(a)) return [x];
    const turler = x.turler.filter((t) => t.ad.toLocaleLowerCase('tr').includes(a));
    return turler.length === 0 ? [] : [{ ad: x.ad, turler }];
  });
}

// Grup sütununun hâli: maddenin geçerli olduğu türlerin hepsi gerekli, hiçbiri, ya da karışık; hiçbir türde geçerli değilse null.
export type GrupHali = 'hepsi' | 'hic' | 'karisik';
export function grupHali(m: Madde, turler: readonly Tur[], isaret: Isaretler): GrupHali | null {
  const ilgili = turler.filter((t) => grupIcinde(m, t));
  if (ilgili.length === 0) return null;
  const sayi = ilgili.filter((t) => hal(m, t, isaret)).length;
  return sayi === ilgili.length ? 'hepsi' : sayi === 0 ? 'hic' : 'karisik';
}

// Türlere aynı değeri yazar; madde geçerli olmayan ve kilitli (kapatılamayan durduran) türde değişmez.
export function isaretle(isaret: Isaretler, turler: readonly Tur[], m: Madde, deger: boolean, durduranAcabilir: boolean): Isaretler {
  const yeni: Record<string, Readonly<Record<string, boolean>>> = { ...isaret };
  for (const t of turler) {
    if (!grupIcinde(m, t)) continue;
    if (!deger && kilitli(m, t, isaret, durduranAcabilir)) continue;
    yeni[turAnahtari(t)] = { ...yeni[turAnahtari(t)], [m.kod]: deger };
  }
  return yeni;
}

// Önerileni yükle: türlerin bütün maddeleri öneriye göre işaretlenir (yazılmaz; kişi bakıp kaydeder).
export function oneriYukle(isaret: Isaretler, turler: readonly Tur[], maddeler: readonly Madde[], durduranAcabilir: boolean): Isaretler {
  const yeni: Record<string, Readonly<Record<string, boolean>>> = { ...isaret };
  for (const t of turler) {
    if (t.oneri === null) continue;
    yeni[turAnahtari(t)] = Object.fromEntries(maddeler.map((m) => [m.kod, oneridekiHal(m, t, durduranAcabilir)]));
  }
  return yeni;
}

export interface Kayit {
  tur: Tur;
  // Şablondan farklı madde sayısı (şablonu olmayan türde dokunulan bütün türler yazılır, sayı yine farktır).
  fark: number;
  // Bu kayıtta yeni kapanan durduran madde: gerekçe zorunludur.
  durduranKapanan: string[];
  govde: Omit<HazirlikSablonuYazGovdesi, 'gerekce'>;
}
// 4471: gönderirken eksik bilgi maddeleri tür başına üç hâllidir: gerekli, gerekmez ya da satırsız (null: işin türünün kuralı; resim yalnız
// talaşlıda, plan yalnız muayenede vb.). Hazırlık maddelerinden ayrı tutulur: satırsız hâl "gerekli" sayılmaz.
export type GondermeHali = boolean | null;
export type GondermeIsaretleri = Readonly<Record<string, Readonly<Partial<Record<GondermeMaddesi, GondermeHali>>>>>;
export const gondermeIlkHali = (m: GondermeMaddesi, t: Tur): GondermeHali => t.satirlar.find((s) => s.madde === m)?.gerekli ?? null;
export const gondermeHali = (m: GondermeMaddesi, t: Tur, g: GondermeIsaretleri): GondermeHali => {
  const k = g[turAnahtari(t)];
  return k !== undefined && m in k ? (k[m] ?? null) : gondermeIlkHali(m, t);
};
export function gondermeIsaretle(g: GondermeIsaretleri, t: Tur, m: GondermeMaddesi, deger: GondermeHali): GondermeIsaretleri {
  return { ...g, [turAnahtari(t)]: { ...g[turAnahtari(t)], [m]: deger } };
}

// Kaydedilecek türler: dokunulmuş ve ya şablonu olmayan (ilk sürüm) ya da şablondan farklı olan. Sürüm bütün satırları taşır: gönderme
// satırları da yeniden yazılır (yazılmazsa yeni sürümde düşerdi).
export function kaydedilecekler(turler: readonly Tur[], maddeler: readonly Madde[], isaret: Isaretler, gonderme: GondermeIsaretleri = {}): Kayit[] {
  return turler.flatMap((t) => {
    const k = isaret[turAnahtari(t)];
    const gk = gonderme[turAnahtari(t)];
    if ((k === undefined && gk === undefined) || maddeler.length === 0) return [];
    const fark = maddeler.filter((m) => hal(m, t, isaret) !== ilkHal(m, t)).length
      + GONDERME_MADDELERI.filter((m) => gondermeHali(m, t, gonderme) !== gondermeIlkHali(m, t)).length;
    if (fark === 0 && t.surum !== null) return [];
    const ilk = new Map(t.satirlar.map((s) => [s.madde, s]));
    const satir = (madde: string, gerekli: boolean) => ({ madde, gerekli, rolId: ilk.get(madde)?.rolId ?? null, gun: ilk.get(madde)?.gun ?? 0 });
    return [{
      tur: t,
      fark,
      durduranKapanan: maddeler.filter((m) => m.durduran && ilkHal(m, t) && !hal(m, t, isaret)).map((m) => m.kod),
      govde: {
        satirlar: [
          ...maddeler.map((m) => satir(m.kod, hal(m, t, isaret))),
          ...GONDERME_MADDELERI.flatMap((m) => { const h = gondermeHali(m, t, gonderme); return h === null ? [] : [satir(m, h)]; }),
        ],
        beklenenSurum: t.surum,
      },
    }];
  });
}
