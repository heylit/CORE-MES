import type { OnRotaMaddeleriCevabi, OnRotaMaddesiGirdisi } from '#paylasilan/sozlesme/proses-on-rota.ts';

// eBOM madde listesi (4187 a): ızgarada hücrede yazılan, Excel'den yapıştırılan satırlar. Sütunlar kullanıcının Excel tablosunun sırasıyla.
export type MaddeAlani = Exclude<keyof OnRotaMaddesiGirdisi, never>;
type Tur = 'metin' | 'tamsayi' | 'ondalik';
export interface MaddeSutunu { anahtar: MaddeAlani; baslik: string; tur: Tur; azami: number; zorunlu?: boolean; uzun?: boolean }

export const MADDE_SUTUNLARI: readonly MaddeSutunu[] = [
  { anahtar: 'kritiklik', baslik: 'Kritiklik', tur: 'tamsayi', azami: 99 },
  { anahtar: 'tur', baslik: 'Tür', tur: 'metin', azami: 120 },
  { anahtar: 'maddeNo', baslik: 'Madde', tur: 'tamsayi', azami: 9999, zorunlu: true },
  { anahtar: 'aciklama', baslik: 'Açıklama', tur: 'metin', azami: 2000, zorunlu: true, uzun: true },
  { anahtar: 'islemTuru', baslik: 'İşlem türü', tur: 'metin', azami: 120 },
  { anahtar: 'islem', baslik: 'İşlem', tur: 'metin', azami: 200 },
  { anahtar: 'adet', baslik: 'Adet', tur: 'ondalik', azami: 1_000_000 },
  { anahtar: 'stokOlculeri', baslik: 'Stok ölçüleri', tur: 'metin', azami: 120 },
  { anahtar: 'operasyon', baslik: 'Operasyon', tur: 'metin', azami: 200 },
  { anahtar: 'ayarDk', baslik: 'Ayar (dk)', tur: 'ondalik', azami: 99_999 },
  { anahtar: 'islemDk', baslik: 'İşlem (dk/ad)', tur: 'ondalik', azami: 99_999 },
  { anahtar: 'notlar', baslik: 'Notlar', tur: 'metin', azami: 1000, uzun: true },
  { anahtar: 'tezgah', baslik: 'Tezgâh', tur: 'metin', azami: 120 },
  { anahtar: 'standart', baslik: 'Standart', tur: 'metin', azami: 500 },
  { anahtar: 'talimat', baslik: 'Talimat', tur: 'metin', azami: 2000, uzun: true },
];

// Kritiklik düzeyi (4313 madde 1): seçim listesi; kayıtta sayı durur. Sunucu kuralı (kurallar.ts ON_ROTA_KRITIKLIKLERI) aynı listeyi tutar.
export const KRITIKLIKLER: readonly { deger: string; baslik: string }[] = [{ deger: '1', baslik: 'Kritik' }, { deger: '2', baslik: 'Önemli' }, { deger: '3', baslik: 'Standart' }];
export const kritiklikAdi = (deger: string): string | null => {
  const k = KRITIKLIKLER.find((x) => x.deger === deger.trim());
  return k === undefined ? null : `${k.deger} · ${k.baslik}`;
};
// Excel'den gelen "2", "Önemli" ya da "2 · Önemli" aynı düzeydir; tanınmayan yazı olduğu gibi kalır (hatalı hücre olur).
export function kritiklikCoz(x: string): string {
  const t = x.trim();
  const ad = KRITIKLIKLER.find((k) => k.baslik.toLocaleLowerCase('tr') === t.replace(/^\d+\s*·\s*/, '').toLocaleLowerCase('tr'));
  if (ad !== undefined) return ad.deger;
  const n = sayiCoz(t);
  return n !== null && Number.isInteger(n) ? String(n) : t;
}
// Kayıtlı eski serbest sayı (4-99) aynı satırda değişmeden duruyor: kayıt geçer, satırda uyarı (madde 3).
export function eskiKritiklik(t: MaddeTaslagi, kayitli: ReadonlyMap<string, string>): boolean {
  const k = t.kritiklik.trim();
  return k !== '' && kritiklikAdi(k) === null && kayitli.get(t.anahtar) === k;
}
export const kayitliKritiklikler = (sunucu: readonly MaddeTaslagi[]): ReadonlyMap<string, string> => new Map(sunucu.map((t) => [t.anahtar, t.kritiklik.trim()]));

// Tek tablo (4313 B) seçenekleri: listede olmayan eski yazı korunur (yazdıkça süzülen seçim), yalnız kritiklik listeye bağlıdır.
export const MADDE_TURLERI: readonly string[] = ['Malzeme', 'Ölçü', 'Uyarı', 'Dış operasyon', 'Kaplama', 'Markalama', 'Kalite'];
export const ISLEM_TURLERI: readonly string[] = ['Üretim', 'Dış operasyon', 'Markalama', 'Kalite'];
// Maddenin bağlı olduğu operasyon: "20", "OP 20" ve "op20" aynı OP'dir; başka yazı olduğu gibi döner.
export const opBagi = (x: string): string => x.trim().replace(/^op\s*/i, '');

// Ekranda düzenlenen satır: her hücre metindir (yarım yazılmış sayı da tutulur); `anahtar` madde no değişse de satırı izler.
export type MaddeTaslagi = { anahtar: string } & Record<MaddeAlani, string>;
export type MaddeHatalari = Partial<Record<MaddeAlani, string>>;

const ondalikGoster = (x: string | null): string => (x === null ? '' : String(Number(x)).replace('.', ','));

export function taslaktan(m: OnRotaMaddeleriCevabi['maddeler'][number], anahtar: string): MaddeTaslagi {
  return {
    anahtar, maddeNo: String(m.maddeNo), kritiklik: m.kritiklik === null ? '' : String(m.kritiklik), tur: m.tur ?? '', aciklama: m.aciklama,
    islemTuru: m.islemTuru ?? '', islem: m.islem ?? '', adet: ondalikGoster(m.adet), stokOlculeri: m.stokOlculeri ?? '', operasyon: m.operasyon ?? '',
    ayarDk: ondalikGoster(m.ayarDk), islemDk: ondalikGoster(m.islemDk), notlar: m.notlar ?? '', tezgah: m.tezgah ?? '', standart: m.standart ?? '', talimat: m.talimat ?? '',
  };
}

export function bosTaslak(anahtar: string, maddeNo: number): MaddeTaslagi {
  const t = Object.fromEntries(MADDE_SUTUNLARI.map((s) => [s.anahtar, ''])) as Record<MaddeAlani, string>;
  return { ...t, anahtar, maddeNo: String(maddeNo) };
}

// Türkçe Excel ondalık virgül yazar ("12,5"; binlik noktayla "1.234,5"); virgülsüz nokta ondalıktır.
export function sayiCoz(x: string): number | null {
  const t = x.trim().replace(/\s/g, '');
  if (t === '') return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : Number.NaN;
}

function hucreHatasi(s: MaddeSutunu, deger: string): string | undefined {
  const t = deger.trim();
  if (t === '') return s.zorunlu ? `${s.baslik} boş olamaz.` : undefined;
  if (s.anahtar === 'kritiklik') return kritiklikAdi(t) === null ? `Kritiklik listede yok (${t}): 1 Kritik, 2 Önemli ya da 3 Standart seçin.` : undefined;
  if (s.tur === 'metin') return t.length > s.azami ? `${s.baslik} en çok ${String(s.azami)} karakter.` : undefined;
  const n = sayiCoz(t);
  if (n === null || Number.isNaN(n)) return `${s.baslik} sayı olmalı.`;
  if (s.tur === 'tamsayi' && (!Number.isInteger(n) || n < 1 || n > s.azami)) return `${s.baslik} 1-${String(s.azami)} arası tam sayı olmalı.`;
  if (s.tur === 'ondalik') {
    if (n > s.azami) return `${s.baslik} çok büyük.`;
    if (s.anahtar === 'adet' ? n <= 0 : n < 0) return s.anahtar === 'adet' ? 'Adet sıfırdan büyük olmalı.' : `${s.baslik} eksi olamaz.`;
  }
  return undefined;
}

// Satırın hücre hataları ve listedeki tekrar eden madde numarası (sunucu da reddeder; ekran kaydetmeden gösterir). Kayıtlı eski
// kritiklik değişmedikçe hata değildir (eskiKritiklik uyarısı).
export function hatalar(liste: readonly MaddeTaslagi[], kayitli: ReadonlyMap<string, string> = new Map()): Map<string, MaddeHatalari> {
  const sonuc = new Map<string, MaddeHatalari>();
  const sayac = new Map<string, number>();
  for (const t of liste) sayac.set(t.maddeNo.trim(), (sayac.get(t.maddeNo.trim()) ?? 0) + 1);
  for (const t of liste) {
    const h: MaddeHatalari = {};
    for (const s of MADDE_SUTUNLARI) {
      const e = s.anahtar === 'kritiklik' && eskiKritiklik(t, kayitli) ? undefined : hucreHatasi(s, t[s.anahtar]);
      if (e !== undefined) h[s.anahtar] = e;
    }
    if (h.maddeNo === undefined && (sayac.get(t.maddeNo.trim()) ?? 0) > 1) h.maddeNo = `Madde ${t.maddeNo.trim()} tekrar ediyor.`;
    if (Object.keys(h).length > 0) sonuc.set(t.anahtar, h);
  }
  return sonuc;
}

const metinYaz = (x: string): string | null => (x.trim() === '' ? null : x.trim());

// Hatasız taslağın gövdesi (hatalı listede çağrılmaz).
export function govdeye(t: MaddeTaslagi): OnRotaMaddesiGirdisi {
  return {
    maddeNo: sayiCoz(t.maddeNo) ?? 0, kritiklik: sayiCoz(t.kritiklik), tur: metinYaz(t.tur), aciklama: t.aciklama.trim(), islemTuru: metinYaz(t.islemTuru),
    islem: metinYaz(t.islem), adet: sayiCoz(t.adet), stokOlculeri: metinYaz(t.stokOlculeri), operasyon: metinYaz(t.operasyon), ayarDk: sayiCoz(t.ayarDk),
    islemDk: sayiCoz(t.islemDk), notlar: metinYaz(t.notlar), tezgah: metinYaz(t.tezgah), standart: metinYaz(t.standart), talimat: metinYaz(t.talimat),
  };
}

// Kaydet düğmesindeki sayı: eklenen, silinen ve hücresi değişen madde başına bir (aynı satırda birden çok hücre tek değişiklik).
export function degisiklikSayisi(liste: readonly MaddeTaslagi[], sunucu: readonly MaddeTaslagi[]): number {
  const eski = new Map(sunucu.map((t) => [t.anahtar, t]));
  const kalan = new Set(liste.map((t) => t.anahtar));
  const degisen = liste.filter((t) => { const e = eski.get(t.anahtar); return e === undefined || MADDE_SUTUNLARI.some((s) => e[s.anahtar] !== t[s.anahtar]); }).length;
  return degisen + sunucu.filter((t) => !kalan.has(t.anahtar)).length;
}

export function sonrakiNo(liste: readonly MaddeTaslagi[]): number {
  const enBuyuk = liste.reduce((a, t) => { const n = sayiCoz(t.maddeNo); return n !== null && Number.isInteger(n) ? Math.max(a, n) : a; }, 0);
  return Math.min(enBuyuk + 1, 9999);
}

// Seçilenlerin kopyası listenin sonuna, sıradaki numaralarla.
export function kopyala(liste: readonly MaddeTaslagi[], secili: readonly MaddeTaslagi[], yeniAnahtar: () => string): MaddeTaslagi[] {
  const no = sonrakiNo(liste);
  return [...liste, ...secili.map((t, i) => ({ ...t, anahtar: yeniAnahtar(), maddeNo: String(Math.min(no + i, 9999)) }))];
}

/* ---------------- Excel'den yapıştırma ---------------- */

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

const sade = (x: string): string => x.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
  .replace(/[^a-z0-9]/g, '');

// Başlık metninden sütun: Excel tablosundaki uzun adlar ("TAHMİNİ AYAR SÜRESİ(DK)") de tanınır.
export function basliktanAlan(baslik: string): MaddeAlani | null {
  const b = sade(baslik);
  if (b === '') return null;
  if (b.includes('ayar')) return 'ayarDk';
  if (b.includes('islemsure') || b.includes('islemdk')) return 'islemDk';
  if (b.startsWith('islemtur')) return 'islemTuru';
  if (b.startsWith('kritik')) return 'kritiklik';
  if (b.startsWith('stok')) return 'stokOlculeri';
  if (b.startsWith('tezgah')) return 'tezgah';
  const tam: Record<string, MaddeAlani> = {
    tur: 'tur', madde: 'maddeNo', maddeno: 'maddeNo', aciklama: 'aciklama', islem: 'islem', adet: 'adet', operasyon: 'operasyon', not: 'notlar', notlar: 'notlar',
    standart: 'standart', talimat: 'talimat',
  };
  return tam[b] ?? null;
}

export interface Yapistirma { satirlar: MaddeTaslagi[]; baslikli: boolean; sutunlar: MaddeAlani[] }

// İlk satırda en az iki sütun adı tanınırsa başlıktır ve sütunlar adla eşlenir; değilse ızgaranın sırası kullanılır.
// Madde no'su boş satıra sıradaki numara verilir.
export function yapistir(metin: string, mevcut: readonly MaddeTaslagi[], yeniAnahtar: () => string): Yapistirma {
  const tablo = tsvCoz(metin);
  const ilk = tablo[0] ?? [];
  const eslesme = ilk.map(basliktanAlan);
  const baslikli = eslesme.filter((x) => x !== null).length >= 2;
  const sutunlar: (MaddeAlani | null)[] = baslikli ? eslesme : MADDE_SUTUNLARI.map((s) => s.anahtar);
  const veri = baslikli ? tablo.slice(1) : tablo;
  let no = sonrakiNo(mevcut);
  const satirlar = veri.map((hucreler) => {
    const t = bosTaslak(yeniAnahtar(), 0);
    sutunlar.forEach((a, i) => { if (a !== null) t[a] = a === 'kritiklik' ? kritiklikCoz(hucreler[i] ?? '') : (hucreler[i] ?? '').trim(); });
    if (t.maddeNo === '' || t.maddeNo === '0') { t.maddeNo = String(Math.min(no, 9999)); no += 1; }
    return t;
  });
  return { satirlar, baslikli, sutunlar: sutunlar.filter((x): x is MaddeAlani => x !== null) };
}
