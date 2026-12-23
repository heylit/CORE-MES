import type { BaskilarCevabi, Bekleyen, Bulunan, KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { KAYIT_BASLIKLARI } from './kayit-secimi.ts';

export type Baski = BaskilarCevabi['baskilar'][number];
// Basılacak seçim: tek türün bir ya da çok kaydı. bekleyen: Basılacaklar'dan geldi (basınca "az önce basıldı mı" sorulur, listeden düşürülebilir).
export interface Secili { tur: KayitTuru; idler: number[]; baslik: string; ayrinti: string; bekleyen: Bekleyen | null; adet: number | null }
export interface Satir extends Secili { anahtar: string; zaman: string | null; durum: { ton: 'not' | 'hata'; metin: string } | null; baski: Baski | null; basildi: boolean }

// Bugünse yalnız saat, değilse gün ve saat.
export function kisaZaman(z: string, simdi: Date = new Date()): string {
  const an = new Date(z);
  const [gun = '', saat = ''] = tesisSaati(an).split(' ');
  return tesisGunu(an) === tesisGunu(simdi) ? saat : `${gun.slice(8, 10)}.${gun.slice(5, 7)} ${saat}`;
}
export const kayitOzeti = (b: readonly string[], n: number): string => (b.length === 0 ? `${String(n)} kayıt` : `${b.slice(0, 3).join(', ')}${n > 3 ? ` +${String(n - 3)}` : ''}`);
const kim = (b: Baski): string => [b.kisi, b.yazici ?? 'bu bilgisayar'].filter(Boolean).join(', ');

// Kaydın çıkmayan son basımı: bekleyenin neden hâlâ listede olduğunu söyler. Defter yeniden eskiye sıralıdır.
function sorun(b: Bekleyen, baskilar: readonly Baski[]): Satir['durum'] {
  const son = baskilar.find((x) => x.kayitTuru === b.tur && x.kayitIdler.includes(b.id));
  if (son === undefined || (son.sonuc !== 'hata' && son.dusum === null)) return null;
  return { ton: 'hata', metin: son.sonuc === 'hata' ? `${kisaZaman(son.zaman)} basılamadı: ${son.hata ?? 'yazıcı hata verdi'}` : `${kisaZaman(son.zaman)} çıkmadı` };
}
export const bekleyenSatiri = (b: Bekleyen, baskilar: readonly Baski[]): Satir => ({
  anahtar: `${b.tur}-${String(b.id)}`, tur: b.tur, idler: [b.id], baslik: b.baslik, ayrinti: b.ayrinti, bekleyen: b, adet: null, zaman: b.zaman, durum: sorun(b, baskilar), baski: null, basildi: false,
});
export function bulunanSatiri(k: Bulunan, bekleyenler: readonly Bekleyen[]): Satir {
  const b = bekleyenler.find((x) => x.tur === k.tur && x.id === k.id) ?? null;
  return {
    anahtar: `${k.tur}-${String(k.id)}`, tur: k.tur, idler: [k.id], baslik: k.baslik, ayrinti: k.ayrinti, bekleyen: b, adet: null, zaman: null, baski: null,
    durum: k.basim === null ? null : { ton: 'not', metin: `Son basım ${kisaZaman(k.basim)}` }, basildi: b === null && k.basim !== null,
  };
}
// Deneme ve eski (emir düzeyi) baskının kaydı yoktur: yeniden basılamaz, listede de yer almaz.
export const basilanSatirlari = (baskilar: readonly Baski[]): Satir[] => baskilar.flatMap((b) => {
  if (b.kayitTuru === null || b.kayitIdler.length === 0) return [];
  const cikmadi = b.dusum !== null || b.sonuc === 'hata';
  return [{
    anahtar: `baski-${String(b.id)}`, tur: b.kayitTuru, idler: b.kayitIdler, baslik: kayitOzeti(b.kayitBasliklari ?? [], b.kayitSayisi), ayrinti: `${String(b.adet * b.kayitSayisi)} etiket · ${kim(b)}`,
    bekleyen: null, adet: b.adet, zaman: b.zaman, baski: b, basildi: true,
    durum: cikmadi ? { ton: 'hata' as const, metin: b.sonuc === 'hata' ? `Basılamadı: ${b.hata ?? 'yazıcı hata verdi'}` : 'Çıkmadı' } : null,
  }];
});

// Gruplar başlıkların sırasındadır: malzemeyle gezen etiketler önce, seyrek basılan yer ve raf etiketleri sonda.
const SIRA = Object.keys(KAYIT_BASLIKLARI) as KayitTuru[];
export function turlereAyir(l: readonly Satir[]): { tur: KayitTuru; satirlar: Satir[] }[] {
  return SIRA.map((tur) => ({ tur, satirlar: l.filter((s) => s.tur === tur) })).filter((g) => g.satirlar.length > 0);
}
// Gönderilen etiket sayısı; mal kabulde kayıt başına lot sayısı bilinmiyorsa null (sayı uydurulmaz).
export function etiketSayisi(l: readonly Secili[], adet: number, koli: number | null): number | null {
  let n = 0;
  for (const s of l) {
    if (s.bekleyen === null && s.tur === 'mal-kabul') return null;
    n += s.bekleyen?.etiketSayisi ?? s.idler.length;
  }
  return n * adet * (koli ?? 1);
}
