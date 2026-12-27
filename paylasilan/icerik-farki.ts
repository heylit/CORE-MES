// 4952: donmuş iki içeriğin farkı, eski ve yeni değeriyle. İçerik bölümlere ayrılır (başlık, takım satırı, hata zinciri); bölümler kimlikle
// eşlenir. Bölümün her alanı karşılaştırılır: içeriğe sonradan eklenen ve burada adı olmayan alan kendi adıyla yazılır, kaybolmaz. Eski
// içerikte hiç bulunmayan alanın eski değeri bilinmez, "Kayıtta yok" yazılır.

export interface FarkSatiri { yer: string | null; alan: string; eski: string | null; yeni: string | null }
export interface FarkBolumu { kimlik: string; yer: string | null; alanlar: Readonly<Record<string, unknown>> }
// Karşılaştırması kimliğiyle, görünümü metniyle olan değer: kod adları, makine ve kart kimlikleri, numarası yeniden dizilen operasyon.
export class AdliDeger {
  readonly kimlik: unknown;
  readonly metin: string;
  constructor(kimlik: unknown, metin: string) { this.kimlik = kimlik; this.metin = metin; }
}
export const kodAdi = (adlar: Readonly<Record<string, string>>, kod: unknown): AdliDeger | null =>
  (kod === null || kod === undefined ? null : new AdliDeger(kod, adlar[String(kod)] ?? String(kod)));

// jsonb ve seçilen sütun sırası anlam taşımaz; nesne anahtarları sıralanır, olmayan alan boş sayılır.
export const kanonik = (d: unknown): string => JSON.stringify(d ?? null, (_k, v: unknown) =>
  (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v ?? null));

// Sayı virgülle yazılır ve sondaki sıfırları düşer; içinde sayıdan başka bir şey olan metin değişmez.
export function sadeMetin(d: unknown): string {
  if (typeof d === 'object') return kanonik(d);
  const metin = String(d);
  if (!/^-?\d+(\.\d+)?$/.test(metin)) return metin;
  return (metin.includes('.') ? metin.replace(/\.?0+$/, '') : metin).replace('.', ',');
}

// Metin yazıldığı gibi kalır: "1.10" revizyonu ya da "12.50" adlı program sayı değildir. Veritabanından metin olarak gelen ölçü ve süre
// alanlarını çağıran `sayiAlanlari` ile söyler.
function alanMetni(d: unknown, sayi: boolean): string | null {
  const sade = (x: unknown): string => (typeof x === 'string' && !sayi ? x : sadeMetin(x));
  if (d === null || d === undefined || d === '' || (Array.isArray(d) && d.length === 0)) return null;
  if (d instanceof AdliDeger) return d.metin;
  if (typeof d === 'boolean') return d ? 'Evet' : 'Hayır';
  return Array.isArray(d) ? d.map(sade).join(', ') : sade(d);
}
const karsilastirma = (d: unknown): string => kanonik(d instanceof AdliDeger ? d.kimlik : d);

// Kimliği yinelenen bölümler sırasıyla eşlenir.
function kimlikle(bolumler: readonly FarkBolumu[]): Map<string, FarkBolumu> {
  const sonuc = new Map<string, FarkBolumu>();
  const sayac = new Map<string, number>();
  for (const b of bolumler) {
    const kacinci = sayac.get(b.kimlik) ?? 0;
    sayac.set(b.kimlik, kacinci + 1);
    sonuc.set(`${b.kimlik}#${String(kacinci)}`, b);
  }
  return sonuc;
}

export function icerikFarki(eski: readonly FarkBolumu[], yeni: readonly FarkBolumu[], adlar: Readonly<Record<string, string>>, sayiAlanlari: readonly string[] = []): FarkSatiri[] {
  const [eskiler, yeniler] = [kimlikle(eski), kimlikle(yeni)];
  const satirlar: FarkSatiri[] = [];
  for (const [kimlik, y] of yeniler) {
    const e = eskiler.get(kimlik);
    if (e === undefined) { satirlar.push({ yer: y.yer, alan: 'Satır', eski: null, yeni: 'Eklendi' }); continue; }
    for (const alan of new Set([...Object.keys(y.alanlar), ...Object.keys(e.alanlar)])) {
      if (karsilastirma(e.alanlar[alan]) === karsilastirma(y.alanlar[alan])) continue;
      const metin = (d: unknown) => alanMetni(d, sayiAlanlari.includes(alan));
      satirlar.push({ yer: y.yer, alan: adlar[alan] ?? alan, eski: alan in e.alanlar ? metin(e.alanlar[alan]) : 'Kayıtta yok', yeni: metin(y.alanlar[alan]) });
    }
  }
  for (const [kimlik, e] of eskiler) if (!yeniler.has(kimlik)) satirlar.push({ yer: e.yer, alan: 'Satır', eski: null, yeni: 'Çıkarıldı' });
  return satirlar;
}
