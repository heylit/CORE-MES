import type { Db } from '#cekirdek/db.ts';
import type { NcDurumu } from '#paylasilan/sozlesme/proses.ts';
import { parcaninProgramlari } from './sorgular.ts';

export interface NcProgramKunyesi { id: number; opNo: number; ad: string; surum: number; durum: NcDurumu; revizyonKodu: string | null }

// Değişiklik yönetimi konfigürasyonu (3827): parçanın kullanımdaki (eski olmayan) NC programları; yetki denetlemez, çağıran korur.
export async function parcaninNcProgramKunyeleri(db: Db, malzemeId: number): Promise<NcProgramKunyesi[]> {
  return (await parcaninProgramlari(db, malzemeId))
    .filter((p) => p.durum !== 'eski')
    .map(({ id, opNo, ad, surum, durum, revizyonKodu }) => ({ id, opNo, ad, surum, durum, revizyonKodu }));
}

// Projedeki APQP teslimatları parça proses dosyasının halkalarını okur; yetki denetlemez, çağıran korur.
export { parcaDosyasi } from './servis.ts';

// Kontrol planı (3970 a): Kalite Merkezi'ne kablolama ile bağlanır (kalite-merkezi bu modülü ithal edemez); yetki denetlemez.
export { pfmeaKontrolKaynagi, type PfmeaKontrolKaynagi } from './servis.ts';

// Değişiklik Yönetimi konfigürasyon kilidi (3998-3; 3998 b): onaylanmış NC sürümleri ve PFMEA yayınları (yeni önce); yetki denetlemez.
export { parcaninNcSurumleri, type NcSurumKaydi } from './sorgular.ts';
export { pfmeaYayinlari as parcaninPfmeaYayinlari, type YayinOzetKaydi as PfmeaYayinKaydi } from './sorgular.ts';
// ECO kapısı (3908): Değişiklik Yönetimi kablolamada bağlar.
export { prosesEcoKapisiKaydet, type ProsesEcoKapisi, type ProsesEcoKapisiGirdisi } from './servis.ts';
