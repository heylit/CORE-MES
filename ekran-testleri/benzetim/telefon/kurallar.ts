import type { Olcum } from './olcum.ts';

// Taban, bugün bilinen kusurların listesidir: tur yalnız yeni kusuru ve artan sayıyı bildirir. Düzelen kusur tabandan silinir;
// silinmeyen satır turda "artık yok" diye söylenir, taban eskiyip yeni kusuru örtmez.
export interface Taban { kusurlar: string[]; kucuk: Record<string, number>; dokunus: Record<string, number> }
export interface Bulgu { anahtar: string; tur: 'kirmizi' | 'sari'; ileti: string }

export function sayfaKusurlari(yer: string, o: Olcum, gorunmeyen: readonly string[] = []): Bulgu[] {
  const b = (kural: string, oge: string, ileti: string): Bulgu => ({ anahtar: `${kural}|${yer}${oge === '' ? '' : `|${oge}`}`, tur: 'kirmizi', ileti });
  return [
    ...(o.tasma > 1 ? [b('tasma', '', `sayfa ${String(o.tasma)} px yana taşıyor`)] : []),
    ...o.ustUste.map((x) => b('ust-uste', x, `düğmeler üst üste: ${x}`)),
    ...o.asili.map((x) => b('asili', x, `sabit düğme alanın üstünde asılı: ${x}`)),
    ...gorunmeyen.map((x) => b('gorunmez', x, `kaydırmadan görünmüyor: ${x}`)),
    // Kaydırınca açılan öğe kusur değildir; sayısı raporda durur ki artışı görülsün.
    ...(o.seritAltinda > 0 ? [{ anahtar: `serit|${yer}`, tur: 'sari' as const, ileti: `widget şeridi ${String(o.seritAltinda)} öğenin üstünde, kaydırınca açılıyor` }] : []),
  ];
}

export function artanlar(tur: 'kucuk' | 'dokunus', yer: string, sayi: number, taban: Taban): Bulgu[] {
  // Sıfır olan yer tabana yazılmaz; hiç ölçülmemiş yer de ilk koşuda sarı görünür ve tabana alınır.
  const eski = taban[tur][yer] ?? 0;
  if (sayi <= eski) return [];
  const ne = tur === 'kucuk' ? '40 pikselden küçük dokunma hedefi' : 'işi bitiren dokunuş';
  return [{ anahtar: `${tur}|${yer}`, tur: 'sari', ileti: `${ne} ${String(eski)} iken ${String(sayi)}` }];
}

export const yeniKusurlar = (bulunan: readonly Bulgu[], taban: Taban): Bulgu[] => bulunan.filter((b) => !taban.kusurlar.includes(b.anahtar));

// Yalnız bu turda gerçekten ölçülen yerlerin satırı "artık yok" sayılır.
export function duzelenler(bulunan: readonly Bulgu[], olculen: ReadonlySet<string>, taban: Taban): string[] {
  const var_ = new Set(bulunan.map((b) => b.anahtar));
  return taban.kusurlar.filter((k) => olculen.has(k.split('|')[1] ?? '') && !var_.has(k));
}
