import type { OkutCozCevabi, SepetSatiri, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kisiHedefiMi, type OkutHedefi } from './okut-akisi.ts';

// Okutarak bırakma (1919 a): hedef okutulunca bırakma formu açılır; ardından okutulan etiket o yere giden kalemleri seçer.
// İlk etiket okutması baştaki "hepsi seçili" durumunu bırakır, yalnız okutulanlar seçili kalır; sonrakiler seçime eklenir.
// Refakat kartı kartın satırını, lot etiketi o lotun satırlarını, malzeme etiketi o malzemenin satırlarını seçer.
export function okutulanSatirlar(satirlar: readonly SepetSatiri[], c: OkutCozCevabi): number[] {
  if (c.tur !== 'malzeme') return [];
  if (c.refakat) return satirlar.filter((s) => s.refakat?.id === c.refakat!.id).map((s) => s.id);
  return satirlar.filter((s) => s.malzemeId === c.malzeme.id && (c.parti === null || s.partiId === c.parti.id)).map((s) => s.id);
}

export interface BirakmaSecimi { secili: ReadonlySet<number>; okutuldu: boolean }
// Gideceği yer başka olan satır işaretsiz gelir: okutulan yere yanlışlıkla bırakılmasın. Tek satırda uyarı yeter, bırakmak serbesttir.
export function baskaYere(s: Pick<SepetSatiri, 'hedef'>, h: OkutHedefi): boolean {
  if (s.hedef == null) return false;
  const istasyonId = kisiHedefiMi(h) ? h.istasyon.id : h.istasyonId;
  return istasyonId !== null ? s.hedef.istasyonId !== istasyonId : kisiHedefiMi(h) || s.hedef.konumId !== h.konumId;
}
export const birakmaBasi = (satirlar: readonly SepetSatiri[], h: OkutHedefi): BirakmaSecimi =>
  ({ secili: new Set((satirlar.length === 1 ? satirlar : satirlar.filter((s) => !baskaYere(s, h))).map((s) => s.id)), okutuldu: false });
export function okutarakSec(d: BirakmaSecimi, ids: readonly number[]): BirakmaSecimi {
  if (ids.length === 0) return d;
  return { secili: new Set([...(d.okutuldu ? d.secili : []), ...ids]), okutuldu: true };
}

// Gideceği yer sepete girerken belli olan malzeme okutmadan, tek dokunuşla bırakılır; her yer bir kez, kalem sırasıyla.
export interface BilinenHedef { hedef: OkutHedefi; ids: number[] }
export function bilinenHedefler(satirlar: readonly SepetSatiri[], kutu: Pick<TeslimKutusuCevabi, 'araAlanlar'>): BilinenHedef[] {
  const yerler = new Map<number, BilinenHedef>();
  for (const s of satirlar) {
    const h = s.hedef;
    if (h == null) continue;
    const y = yerler.get(h.konumId) ?? {
      hedef: { konumId: h.konumId, kod: h.kod, ad: h.ad, istasyonId: h.istasyonId, tur: h.istasyonId !== null ? 'istasyon' as const : kutu.araAlanlar.some((a) => a.id === h.konumId) ? 'ara_alan' as const : 'raf_gozu' as const }, ids: [],
    };
    yerler.set(h.konumId, { ...y, ids: [...y.ids, s.id] });
  }
  return [...yerler.values()];
}
