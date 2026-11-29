import type { Uc } from '../../../belge-merkezi/disari.ts';

// Stüdyonun komut satırı (3846): yazılan kısa komut sabit sözlükle çözülür; dış servis ya da dil modeli yoktur (kurulum internetsiz).
// Anlaşılmayan komut tahminle uygulanmaz, örnekle geri döner. Yönler modelin (CAD) eksenine göredir, ekran açısına göre değil:
// yukarı +Z, aşağı -Z, sağa +X, sola -X, ileri +Y, geri -Y. Parça numarası ekrandaki numaradır (1'den başlar).

export type ParcaSecimi = { tur: 'liste'; parcalar: number[] } | { tur: 'hepsi' } | { tur: 'secili' };
export type Komut =
  | { tur: 'kayma'; secim: ParcaSecimi; vektor: Uc }
  | { tur: 'patlat'; oran: number }
  | { tur: 'sec'; secim: ParcaSecimi }
  | { tur: 'resim' }
  | { tur: 'geri-al' }
  | { tur: 'hata'; ileti: string };

export const KOMUT_ORNEKLERI = ['parça 3 yukarı 20', '3,5 sola 40', '2-6 birlikte geri 15', 'seçili +z 10', 'hepsini patlat', 'patlat 50', 'topla', 'seç 2-4', 'resim al', 'geri al'] as const;

const ANLASILMADI = `Komut anlaşılmadı. Örnek: ${KOMUT_ORNEKLERI.slice(0, 5).join(' · ')}`;

// Türkçe ve ASCII yazım aynı sayılır: "Yukarı", "YUKARI", "yukari".
export function sadelestir(metin: string): string {
  return metin.toLocaleLowerCase('tr')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a')
    .replace(/\s+/g, ' ').trim();
}

const YONLER: Readonly<Record<string, Uc>> = {
  yukari: [0, 0, 1], asagi: [0, 0, -1], saga: [1, 0, 0], sola: [-1, 0, 0], ileri: [0, 1, 0], geri: [0, -1, 0],
  '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1],
  'x+': [1, 0, 0], 'x-': [-1, 0, 0], 'y+': [0, 1, 0], 'y-': [0, -1, 0], 'z+': [0, 0, 1], 'z-': [0, 0, -1],
};
const DOLGU = new Set(['parca', 'parcayi', 'parcalari', 'p', 'birlikte', 've', 'mm', 'tasi', 'kaydir', 'git']);
const HEPSI = new Set(['hepsi', 'hepsini', 'tum', 'tumu', 'tumunu', 'butun']);
const SECILI = new Set(['secili', 'secilen', 'secilenler', 'secilenleri']);
const SAYI = /^\d+(?:[.,]\d+)?$/;
const sayi = (t: string): number => Number(t.replace(',', '.'));

// "3", "3,5,7", "2-6", "p3", "3 ve 4": 1'den başlayan ekran numaralarından 0'dan başlayan parça sırasına.
function parcaTopla(sozcukler: readonly string[], parcaSayisi: number): { parcalar: number[] } | { hata: string } {
  const set = new Set<number>();
  for (const s of sozcukler) {
    for (const parca of s.split(',').filter(Boolean)) {
      const m = /^p?(\d+)(?:-(\d+))?$/.exec(parca);
      if (!m) return { hata: ANLASILMADI };
      const bas = Number(m[1]);
      const son = m[2] === undefined ? bas : Number(m[2]);
      if (son < bas || son - bas > 200) return { hata: `"${parca}" aralığı geçersiz.` };
      for (let n = bas; n <= son; n++) {
        if (n < 1 || n > parcaSayisi) return { hata: `Modelde ${String(parcaSayisi)} parça var; ${String(n)}. parça yok.` };
        set.add(n - 1);
      }
    }
  }
  return { parcalar: [...set].sort((a, b) => a - b) };
}

function secimCoz(sozcukler: readonly string[], parcaSayisi: number): ParcaSecimi | { hata: string } {
  if (sozcukler.some((s) => HEPSI.has(s))) return { tur: 'hepsi' };
  const kalan = sozcukler.filter((s) => !DOLGU.has(s) && !SECILI.has(s));
  if (kalan.length === 0) return { tur: 'secili' };
  const r = parcaTopla(kalan, parcaSayisi);
  return 'hata' in r ? r : { tur: 'liste', parcalar: r.parcalar };
}

export function komutCoz(metin: string, parcaSayisi: number): Komut {
  const m = sadelestir(metin);
  if (m === '') return { tur: 'hata', ileti: ANLASILMADI };
  if (/^geri ?al$/.test(m) || m === 'geri') return { tur: 'geri-al' };
  if (/^(resim|foto|fotograf|ekran resmi) ?(al|cek)?$/.test(m)) return { tur: 'resim' };
  if (/^(topla|kapat|patlatmayi kapat|birlestir)$/.test(m)) return { tur: 'patlat', oran: 0 };
  const p = /^(?:(?:hepsini|tumunu|butun) )?patlat(?: %?(\d+(?:[.,]\d+)?))?$/.exec(m);
  if (p) return { tur: 'patlat', oran: p[1] === undefined ? 1 : Math.min(1, Math.max(0, sayi(p[1]) / 100)) };
  // Sayı ile parça listesi arasında boşluksuz virgül kalsın ("3, 5" = "3,5"); aralık tireleri de boşluksuz olsun ("2 - 6").
  const sozcukler = m.replace(/\s*,\s*/g, ',').replace(/(\d)\s*-\s*(\d)/g, '$1-$2').replace(/(\d)\s*mm\b/g, '$1 mm').split(' ');
  if (sozcukler[0] === 'sec') {
    const s = secimCoz(sozcukler.slice(1), parcaSayisi);
    return 'hata' in s ? { tur: 'hata', ileti: s.hata } : { tur: 'sec', secim: s };
  }
  const yi = sozcukler.findIndex((s) => s in YONLER);
  if (yi < 0) return { tur: 'hata', ileti: ANLASILMADI };
  const yon = YONLER[sozcukler[yi] ?? ''] ?? [0, 0, 0];
  if (sozcukler.slice(yi + 1).some((s) => s in YONLER)) return { tur: 'hata', ileti: 'Komutta tek yön olur; iki yön için iki komut yazın.' };
  // Mesafe yönün hemen arkasındaki sayıdır; önündeki sayı yalnız "mm" ile mesafe sayılır ("20 mm yukarı"),
  // yoksa parça numarasıdır: "parça 3 yukarı" mesafesiz komuttur, 3 mm kaydırma değil.
  let mi = SAYI.test(sozcukler[yi + 1] ?? '') ? yi + 1 : -1;
  if (mi < 0 && sozcukler[yi - 1] === 'mm' && SAYI.test(sozcukler[yi - 2] ?? '')) mi = yi - 2;
  if (mi < 0) return { tur: 'hata', ileti: 'Mesafe yazılmadı. Örnek: parça 3 yukarı 20' };
  const mm = sayi(sozcukler[mi] ?? '0');
  if (!(mm > 0) || mm > 2000) return { tur: 'hata', ileti: 'Mesafe 0 ile 2000 mm arasında olur.' };
  const parcaSozcukleri = sozcukler.filter((_, i) => i !== yi && i !== mi && !(i === mi + 1 && sozcukler[i] === 'mm'));
  const s = secimCoz(parcaSozcukleri, parcaSayisi);
  if ('hata' in s) return { tur: 'hata', ileti: s.hata };
  return { tur: 'kayma', secim: s, vektor: [yon[0] * mm, yon[1] * mm, yon[2] * mm] };
}

export const secimParcalari = (s: ParcaSecimi, adimdakiler: readonly number[], secili: readonly number[]): number[] =>
  s.tur === 'liste' ? s.parcalar : s.tur === 'hepsi' ? [...adimdakiler] : [...secili];

const yonAdi = (v: Uc): string => {
  const [x, y, z] = v;
  const e = Math.abs(x) > 0 ? (x > 0 ? 'sağa (+X)' : 'sola (-X)') : Math.abs(y) > 0 ? (y > 0 ? 'ileri (+Y)' : 'geri (-Y)') : z > 0 ? 'yukarı (+Z)' : 'aşağı (-Z)';
  return `${e} ${String(Math.round(Math.hypot(x, y, z) * 10) / 10)} mm`;
};

export const parcaAdlari = (parcalar: readonly number[]): string =>
  parcalar.length === 0 ? 'parça yok' : parcalar.length > 6 ? `${String(parcalar.length)} parça` : parcalar.map((p) => `Parça ${String(p + 1)}`).join(', ');

export const kaymaSonucu = (parcalar: readonly number[], v: Uc): string => `${parcaAdlari(parcalar)}: ${yonAdi(v)}.`;
