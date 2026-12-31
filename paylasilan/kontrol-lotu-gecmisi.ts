// 5682: kontrol lotlarına bölünmüş işin lot kararları sıkılık geçmişine operasyon başına tek kayıt girer; aksi hâlde beş lota bölmek beş emirlik
// geçmiş sayılırdı. İlk ret geçmişe hemen girer. Retsiz iş, bütün lotları kabul edilince son kararın yerinde girer; yarım kalan iş hiç girmez.
// sira: lotun karar anında ekranda yazan sırası; no terminal kartınındır ve ekranda yazılmaz.
export interface LotunIsi { isEmriId: number; no: number; sayi: number; sira?: number }
interface LotKaydi { karar?: unknown; tip?: unknown; yenidenSunum?: unknown; emirLotu?: unknown }

export function lotunIsi(d: unknown): LotunIsi | null {
  if (d === null || typeof d !== 'object') return null;
  const { isEmriId, no, sayi } = d as Record<string, unknown>;
  return typeof isEmriId === 'number' && typeof no === 'number' && typeof sayi === 'number' ? { isEmriId, no, sayi } : null;
}

// lotlar: karar sırasında. Bölünmemiş işin kaydı, yeniden başlatma ve yeniden sunum olduğu gibi kalır.
export function gecmiseGirenLotlar<T extends LotKaydi>(lotlar: readonly T[]): T[] {
  const isler = new Map<number, { kabul: Set<number>; girdi: boolean }>();
  return lotlar.filter((l) => {
    const lot = l.tip === 'reset' || l.yenidenSunum === true ? null : lotunIsi(l.emirLotu);
    if (lot === null) return true;
    const is = isler.get(lot.isEmriId) ?? { kabul: new Set<number>(), girdi: false };
    isler.set(lot.isEmriId, is);
    if (is.girdi) return false;
    if (l.karar === 'Kabul') is.kabul.add(lot.no);
    is.girdi = l.karar !== 'Kabul' || is.kabul.size >= lot.sayi;
    return is.girdi;
  });
}
