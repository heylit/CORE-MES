import type { OnayTalebi } from '#paylasilan/sozlesme/finans.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { tl } from '../bicim.ts';

// 3971: ikinci kişi onayının ekran kuralları (saf). Kapı ve yetki sunucudadır; ekran yalnız düğmeyi gösterir ya da gizler.
const HEDEF_ADLARI: readonly [RegExp, string][] = [
  [/^odeme:ekle$/, 'Ödeme'],
  [/^belge:ekle$/, 'Peşin ya da çekli gider belgesi'],
  [/^cek:ekle$/, 'Verilen çek'],
  [/^cek:\d+:ciro$/, 'Çek cirosu'],
  [/^cek:\d+:iptal$/, 'Çek iptali'],
  [/^cek:\d+:geri-al$/, 'Ciro geri alma'],
  [/^cek:\d+:karsiliksiz$/, 'Karşılıksız çek'],
  [/^duzenli:\d+:odendi$/, 'Düzenli ödeme'],
  [/^belge:\d+:iptal$/, 'Belge iptali'],
  [/^odeme:\d+:iptal$/, 'Ödeme iptali'],
  [/^dagilim:\d+:iptal$/, 'Dağıtım iptali'],
  [/^mahsup:\d+:iptal$/, 'Mahsup iptali'],
  [/^virman:\d+:iptal$/, 'Virman iptali'],
  [/^hesap:\d+:esitle$/, 'Bakiye eşitleme'],
];
export const hedefAdi = (hedef: string): string => HEDEF_ADLARI.find(([d]) => d.test(hedef))?.[1] ?? hedef;

export const DURUM_ADI: Record<OnayTalebi['durum'], string> = {
  bekliyor: 'Karar bekliyor', onaylandi: 'Onaylandı', reddedildi: 'Reddedildi', kullanildi: 'Uygulandı', vazgecildi: 'Vazgeçildi',
};
export const DURUM_TONU: Record<OnayTalebi['durum'], RozetTonu> = {
  bekliyor: 'uyari', onaylandi: 'bilgi', reddedildi: 'hata', kullanildi: 'tamam', vazgecildi: 'pasif',
};

// Sınıra aynı gün aynı firmaya giden ödemeler birlikte sayılır; karar veren, bölünmüş ödemeyi görsün.
export function ayniGunMetni(t: Pick<OnayTalebi, 'ayrinti'>): string | null {
  const { ayniGunTl, ayniGunTalepTl } = t.ayrinti;
  const parcalar = [ayniGunTl && `aynı gün ödenen ${tl(Number(ayniGunTl))}`, ayniGunTalepTl && `aynı gün açık öteki talepler ${tl(Number(ayniGunTalepTl))}`].filter(Boolean);
  return parcalar.length === 0 ? null : `Bu firmaya ${parcalar.join(', ')}`;
}

// Kayda yazılacak iptal nedeni, gerekçeyle aynıysa yinelenmez.
export const iptalNedeniMetni = (t: Pick<OnayTalebi, 'ayrinti' | 'gerekce'>): string | null =>
  t.ayrinti.iptalNedeni === null || t.ayrinti.iptalNedeni === t.gerekce ? null : `İptal nedeni: ${t.ayrinti.iptalNedeni}`;

export type OnayEylemi = 'onayla' | 'reddet' | 'vazgec' | 'uygula';
// Onaylayan kendi talebine karar veremez (sunucu ve veritabanı da reddeder); uygulamak ve vazgeçmek yalnız talep edenindir.
export function onayEylemleri(t: Pick<OnayTalebi, 'durum' | 'talepEdenId'>, benimId: number | null, onaylayabilir: boolean): OnayEylemi[] {
  const benim = benimId !== null && t.talepEdenId === benimId;
  if (t.durum === 'bekliyor') return [...(onaylayabilir && !benim ? (['onayla', 'reddet'] as const) : []), ...(benim ? (['vazgec'] as const) : [])];
  if (t.durum === 'onaylandi' && benim) return ['uygula', 'vazgec'];
  return [];
}

// Açık talepler üstte (karar bekleyen, sonra uygulanmayı bekleyen), sonuçlananlar altta; her grupta yeniden eskiye.
const SIRA: Record<OnayTalebi['durum'], number> = { bekliyor: 0, onaylandi: 1, reddedildi: 2, kullanildi: 2, vazgecildi: 2 };
export const onaySirasi = (talepler: readonly OnayTalebi[]): OnayTalebi[] =>
  [...talepler].sort((a, b) => SIRA[a.durum] - SIRA[b.durum] || b.talepZamani.localeCompare(a.talepZamani));

export const acikTalepSayisi = (talepler: readonly OnayTalebi[]): number => talepler.filter((t) => t.durum === 'bekliyor' || t.durum === 'onaylandi').length;
