import { kilitliMi } from '../kurallar.ts';
import type { KmKayit, KmKoleksiyonu } from '../tipler.ts';

export type KilitKarari = 'ac' | 'yasak';

// Tamamlanmış kayıt (sonuçlu muayene, kararlı lot) kilitlidir; sunucu kimse için değiştirmez (KM-K89). Düzeltme yeni kayıtla yapılır.
export function kilitKarari(kol: KmKoleksiyonu, kayit: KmKayit | null | undefined): KilitKarari {
  return kayit && kilitliMi(kol, kayit) ? 'yasak' : 'ac';
}

// Yazma yetkilisi kilitli kaydı açınca düzenleme yerine belgesini görür; nedeni belgenin üstünde yazar, baskıya girmez.
export function KilitNotu() {
  return <p className="tc-km-soluk">Kayıt kapalı; değiştirilemez.</p>;
}
