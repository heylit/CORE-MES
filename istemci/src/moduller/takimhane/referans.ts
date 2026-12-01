import type { ReferansTakimi } from '../cnc-kurulum/disari.ts';
import type { TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import type { KutuphaneSatiri } from './kutuphane.ts';

// ISO 513 iş malzemesi grupları; renkleri tasarım değişkenindedir (takimhane.css).
export const ISO_GRUPLARI = [
  { k: 'P', ad: 'Çelik' }, { k: 'M', ad: 'Paslanmaz' }, { k: 'K', ad: 'Döküm' },
  { k: 'N', ad: 'Demir dışı' }, { k: 'S', ad: 'Süper alaşım' }, { k: 'H', ad: 'Sertleştirilmiş' },
] as const;

export interface ReferansSuzgeci {
  ara: string;
  cins: string;
  tur: string;
  takimMalzemesi: string;
  kaplama: string;
  // Seçilen gruplar: takım hepsine uygun olmalıdır.
  iso: readonly string[];
  capEnAz: number | null;
  capEnCok: number | null;
}
export const BOS_SUZGEC: ReferansSuzgeci = { ara: '', cins: '', tur: '', takimMalzemesi: '', kaplama: '', iso: [], capEnAz: null, capEnCok: null };

const kucuk = (m: string) => m.toLocaleLowerCase('tr');
export function referansSuz(liste: readonly ReferansTakimi[], f: ReferansSuzgeci): ReferansTakimi[] {
  const parcalar = kucuk(f.ara).replace(/[øØ]/g, 'ø').split(/\s+/).filter(Boolean);
  return liste.filter((r) => {
    if (f.cins && r.cins !== f.cins) return false;
    if (f.tur && r.tur !== f.tur) return false;
    if (f.takimMalzemesi && r.takimMalzemesi !== f.takimMalzemesi) return false;
    if (f.kaplama && r.kaplama !== f.kaplama) return false;
    if (f.iso.some((g) => !r.isoGruplari.includes(g))) return false;
    if (f.capEnAz !== null && (r.cap === null || r.cap < f.capEnAz)) return false;
    if (f.capEnCok !== null && (r.cap === null || r.cap > f.capEnCok)) return false;
    if (parcalar.length === 0) return true;
    const metin = kucuk([r.ad, r.kod, r.tur, r.cins, r.norm, r.kaplama, r.takimMalzemesi, r.kullanim].join(' '));
    return parcalar.every((p) => metin.includes(p));
  });
}

// Süzgeç seçenekleri listenin kendisinden (boş değer ve "—" hariç), Türkçe sıralı.
export function secenekler(liste: readonly ReferansTakimi[], alan: 'cins' | 'tur' | 'takimMalzemesi' | 'kaplama', f?: Pick<ReferansSuzgeci, 'cins'>): string[] {
  const kaynak = alan === 'tur' && f?.cins ? liste.filter((r) => r.cins === f.cins) : liste;
  return [...new Set(kaynak.map((r) => r[alan]).filter((d) => d !== '' && d !== '—'))].sort((a, b) => a.localeCompare(b, 'tr'));
}

// Referans kalemin stok kartı (kütüphane kimliğiyle bağlı); yoksa null: kayıt atölyenin stoğu değildir.
export function kartHaritasi(takimlar: readonly TakimSatiri[]): Map<string, TakimSatiri> {
  const m = new Map<string, TakimSatiri>();
  for (const t of takimlar) if (t.kutuphaneKimligi !== null) m.set(t.kutuphaneKimligi, t);
  return m;
}

// Kart açma penceresi kütüphane satırı bekler; referans kalem aynı kimlik ve raf anahtarıyla satıra çevrilir.
export const kutuphaneSatiriOlarak = (r: ReferansTakimi, takim: TakimSatiri | null): KutuphaneSatiri => ({
  anahtar: `r:${r.kimlik}`, raf: `${r.cins} · ${r.tur}`, rafAnahtari: r.raf, kimlik: r.kimlik, ad: r.ad, kod: r.kod, takim, ornek: false,
});

// Stok listesinde kartı açılmış referans kalemler kendi türünün rafında durur (yoksa "bağlı değil" sayılırdı).
export function kartliReferansRaflari(liste: readonly ReferansTakimi[], takimlar: readonly TakimSatiri[], bilinen: ReadonlySet<string>) {
  const kartli = kartHaritasi(takimlar);
  const raflar = new Map<string, { anahtar: string; baslik: string; kalemler: { kimlik: string; ad: string; kod: string | null; ornek: boolean }[] }>();
  for (const r of liste) {
    if (!kartli.has(r.kimlik) || bilinen.has(r.kimlik)) continue;
    const baslik = `Referans · ${r.tur}`;
    const raf = raflar.get(baslik) ?? { anahtar: r.raf, baslik, kalemler: [] };
    raf.kalemler.push({ kimlik: r.kimlik, ad: r.ad, kod: r.kod, ornek: false });
    raflar.set(baslik, raf);
  }
  return [...raflar.values()];
}

export const sayiMetni = (x: number | null): string | null => (x === null ? null : String(x).replace('.', ','));
