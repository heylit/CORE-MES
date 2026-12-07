// Hücre içinde düzenlenen tablonun saf kuralları (4207 dilim 1): Excel panosunu çözme, başlıktan sütun eşleme,
// seçimli hücrede yazılanı seçeneğe eşleme ve klavyeyle hücreden hücreye geçiş. Ekran `DuzenlenirTablo.tsx`'tedir.

export type DuzenTuru = 'metin' | 'uzun' | 'sayi' | 'secim';

export interface DuzenSecenegi { deger: string; baslik: string }

export interface DuzenSutunu {
  anahtar: string;
  baslik: string;
  tur?: DuzenTuru;
  // Excel başlığında görülebilecek başka adlar ("Ölçüm Ekipmanı" için "Alet").
  esAdlar?: readonly string[];
  // `secim` sütununda yazarak süzülen liste; yazılan değer ya kod ya başlıkla eşlenir.
  secenekler?: readonly DuzenSecenegi[];
  // Kilitli sütun düzenlenmez ve klavyeyle gezerken atlanır.
  kilitli?: boolean;
  // `secim` sütunu açılır liste olarak çizilir (hücrede ok simgesi) ve açılınca listenin tamamı gelir; yazarak süzülmez (4270).
  acilir?: boolean;
}

export interface HucreKonumu { satir: number; sutun: number }
export type GecisYonu = 'alt' | 'ust' | 'sag' | 'sol';

// Virgül her zaman ondalıktır ("25,005"). Noktadan sonra tam üç hane ve virgül yoksa ("1.234", "1.000"): Türkçe Excel'de bin,
// çizimde ondalık olabilir. Kontrol planı limitinde bin kat sessiz hata olmasın diye sayı sayılmaz; ekran "belirsiz" der.
// Baştaki sıfır ("0.125") ondalıktır, belirsiz değil.
export function belirsizSayi(x: string): boolean {
  return /^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(x.trim().replace(/\s/g, ''));
}

// Kabul edilen: işaretli tam sayı, tek ayırıcılı ondalık ("12,5", "12.5"), binlik noktalı ("1.234.567", "1.234,5").
// Belirsiz, onaltılı ("0x10"), bilimsel ("1e3") ve öteki her şey NaN. Boş -> null.
export function sayiCoz(x: string): number | null {
  const t = x.trim().replace(/\s/g, '');
  if (t === '') return null;
  if (belirsizSayi(t)) return Number.NaN;
  if (/^[+-]?\d+(?:[.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.NaN;
}

// Excel panoya sekmeyle ayrılmış satır yazar; satır sonu içeren hücreyi çift tırnağa alır (içindeki tırnak ikilenir).
export function tsvCoz(metin: string): string[][] {
  const satirlar: string[][] = [];
  let satir: string[] = [];
  let hucre = '';
  let tirnak = false;
  const m = metin.replace(/\r\n?/g, '\n');
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if (tirnak) {
      if (c === '"' && m[i + 1] === '"') { hucre += '"'; i++; } else if (c === '"') tirnak = false; else hucre += c;
    } else if (c === '"' && hucre === '') tirnak = true;
    else if (c === '\t') { satir.push(hucre); hucre = ''; } else if (c === '\n') { satir.push(hucre); satirlar.push(satir); satir = []; hucre = ''; } else hucre += c;
  }
  if (hucre !== '' || satir.length > 0) { satir.push(hucre); satirlar.push(satir); }
  return satirlar.filter((s) => s.some((h) => h.trim() !== ''));
}

// Karşılaştırma için sade biçim: Türkçe harf ASCII'ye, boşluk ve noktalama atılır ("Ölçüm Ekipmanı" -> "olcumekipmani").
export const sade = (x: string): string => x.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o')
  .replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u').replace(/[^a-z0-9]/g, '');

// Başlık metninden sütun: önce başlık ya da eş adla tam eşleşme, sonra başlığın eş adla başlaması ("Alt Limit (LSL)").
export function basliktanSutun(baslik: string, sutunlar: readonly DuzenSutunu[]): string | null {
  const b = sade(baslik);
  if (b === '') return null;
  const adlar = sutunlar.map((s) => ({ s, adlar: [s.baslik, s.anahtar, ...(s.esAdlar ?? [])].map(sade).filter((a) => a !== '') }));
  const tam = adlar.find((x) => x.adlar.includes(b));
  if (tam) return tam.s.anahtar;
  const bas = adlar.find((x) => x.adlar.some((a) => a.length >= 3 && b.startsWith(a)));
  return bas ? bas.s.anahtar : null;
}

export interface YapistirmaEslemesi {
  // Başlık satırından eşlendiyse true; değilse sütunlar tablonun sırasıyla (kilitliler hariç) alındı.
  baslikli: boolean;
  // Tanınan sütunların anahtarları, yapıştırılan sırayla.
  sutunlar: string[];
  // Her satır: sütun anahtarı -> hücre metni (kırpılmış). Tanınmayan sütun yok sayılır.
  satirlar: Record<string, string>[];
  // İlk satırda iki başlık aynı sütuna eşlendiyse o sütunun başlığı: satır başlık sayılmadı, ekran bunu söyler.
  tekrarlanan: string[];
}

// İlk satırda en az iki sütun adı tanınırsa başlıktır ve sütunlar adla eşlenir; değilse tablonun düzenlenir sütun sırası kullanılır.
export function yapistirmaEsle(metin: string, sutunlar: readonly DuzenSutunu[]): YapistirmaEslemesi {
  const tablo = tsvCoz(metin);
  const ilk = tablo[0] ?? [];
  const eslesme = ilk.map((h) => basliktanSutun(h, sutunlar));
  const taninan = eslesme.filter((x) => x !== null);
  const tekrarlanan = [...new Set(taninan.filter((a, i) => taninan.indexOf(a) !== i))].map((a) => sutunlar.find((s) => s.anahtar === a)?.baslik ?? a);
  const baslikli = taninan.length >= 2 && tekrarlanan.length === 0;
  const sira: (string | null)[] = baslikli ? eslesme : sutunlar.filter((s) => !s.kilitli).map((s) => s.anahtar);
  const veri = baslikli ? tablo.slice(1) : tablo;
  const satirlar = veri.map((hucreler) => {
    const r: Record<string, string> = {};
    sira.forEach((a, i) => { if (a !== null) r[a] = (hucreler[i] ?? '').trim(); });
    return r;
  });
  return { baslikli, sutunlar: sira.filter((x): x is string => x !== null), satirlar, tekrarlanan };
}

// Seçimli hücrede yazılan ya da yapıştırılan metin: kod ya da başlıkla (sade biçimde) eşleşen seçeneğin değeri; boş -> ''; eşleşmezse null.
export function secenekEsle(metin: string, secenekler: readonly DuzenSecenegi[]): string | null {
  const m = sade(metin);
  if (m === '') return '';
  const s = secenekler.find((x) => sade(x.deger) === m) ?? secenekler.find((x) => sade(x.baslik) === m);
  return s ? s.deger : null;
}

// Hücrede gösterilecek metin: seçimli sütunda seçeneğin başlığı, eşleşmeyen değer olduğu gibi.
export function hucreMetni(s: DuzenSutunu, deger: string): string {
  if (s.tur !== 'secim' || deger === '') return deger;
  return s.secenekler?.find((x) => x.deger === deger)?.baslik ?? deger;
}

// Enter alt, Tab sağ (satır sonunda bir alt satırın ilk düzenlenir hücresi), Shift ile ters yön. Kilitli sütun atlanır.
// Tablonun dışına çıkılırsa null.
export function sonrakiKonum(k: HucreKonumu, yon: GecisYonu, satirSayisi: number, sutunlar: readonly DuzenSutunu[]): HucreKonumu | null {
  const acik = sutunlar.map((s, i) => (s.kilitli ? -1 : i)).filter((i) => i >= 0);
  if (acik.length === 0 || satirSayisi === 0) return null;
  if (yon === 'alt' || yon === 'ust') {
    const satir = k.satir + (yon === 'alt' ? 1 : -1);
    return satir < 0 || satir >= satirSayisi ? null : { satir, sutun: k.sutun };
  }
  if (yon === 'sag') {
    const sonraki = acik.find((i) => i > k.sutun);
    if (sonraki !== undefined) return { satir: k.satir, sutun: sonraki };
    return k.satir + 1 < satirSayisi ? { satir: k.satir + 1, sutun: acik[0]! } : null;
  }
  const onceki = [...acik].reverse().find((i) => i < k.sutun);
  if (onceki !== undefined) return { satir: k.satir, sutun: onceki };
  return k.satir > 0 ? { satir: k.satir - 1, sutun: acik[acik.length - 1]! } : null;
}

// Satır anahtarı -> değişen sütunlar (eklenen satırın bütün sütunları). Hücredeki değişiklik noktası buradan çizilir.
export function degisenHucreler<T>(taslak: readonly T[], sunucu: readonly T[], anahtar: (t: T) => string, sutunlar: readonly string[], oku: (t: T, s: string) => string):
Map<string, Set<string>> {
  const eski = new Map(sunucu.map((t) => [anahtar(t), t]));
  const sonuc = new Map<string, Set<string>>();
  for (const t of taslak) {
    const e = eski.get(anahtar(t));
    const d = new Set(sutunlar.filter((s) => e === undefined || oku(e, s) !== oku(t, s)));
    if (d.size > 0) sonuc.set(anahtar(t), d);
  }
  return sonuc;
}
