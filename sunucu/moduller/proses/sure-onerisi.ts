import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';

// Süre önerisi (4407, CAPP K3). İskelet: kart denetlenir, her tip için öneri boş döner (aday yok: "operasyon-yok"). Hesap D2'de.
export async function sureOnerileri(db: Db, _kullanici: Kullanici, malzemeNo: number, tipler: readonly number[]): Promise<SureOnerileriCevabi> {
  if (!(await malzemeOzetleri(db, [malzemeNo])).has(malzemeNo)) throw bulunamadi('Malzeme kartı bulunamadı.');
  return {
    benzer: 'tamam', adaySayisi: 0, tahmin: null,
    satirlar: tipler.map((t, sira) => ({ sira, operasyonTipiId: t, ayar: null, birim: null, neden: 'operasyon-yok' as const })),
  };
}
