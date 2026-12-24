import type { Db } from '#cekirdek/db.ts';
import type { NcDurumu } from '#paylasilan/sozlesme/proses.ts';
import type { OnRotaDurumu } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { ncSayilanDurum } from './kurallar.ts';
import { yerlestir } from './servis.ts';
import { malzemeninSonOnRotasi, parcaninProgramlari } from './sorgular.ts';

// opNo operasyonun bugünkü numarasıdır; operasyonu belirsiz ya da rotadan kalkmış programda null.
export interface NcProgramKunyesi { id: number; operasyonId: number | null; opNo: number | null; ad: string; surum: number; durum: NcDurumu; revizyonKodu: string | null }

// Değişiklik yönetimi konfigürasyonu (3827): parçanın kullanımdaki (eski olmayan) NC programları; operasyonu belirsiz program onaylı sayılmaz (4996); yetki denetlemez, çağıran korur.
export async function parcaninNcProgramKunyeleri(db: Db, malzemeId: number): Promise<NcProgramKunyesi[]> {
  const programlar = (await parcaninProgramlari(db, malzemeId)).filter((p) => p.durum !== 'eski');
  return (await yerlestir(db, programlar, () => malzemeId)).map(({ id, operasyonId, opNo, operasyonDurumu, ad, surum, durum, revizyonKodu }) =>
    ({ id, operasyonId, opNo: operasyonDurumu === 'rotada' ? opNo : null, ad, surum, durum: ncSayilanDurum(durum, operasyonDurumu), revizyonKodu }));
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

// Takım önerisi (4409): Takımhane kablolamada bağlar.
export { takimOkuyucusuKaydet, type TakimOkuyucusu } from './takim-onerisi.ts';

// Projeler APQP kanıtı (4205-D5b): parça kartının en son ön rotası, sürüm ve durumuyla; tarih tesis günü (YYYY-AA-GG). Ön rotası yoksa null.
// Yetki denetlemez, çağıran korur.
const ON_ROTA_DURUM_ADI: Readonly<Record<OnRotaDurumu, string>> = { taslak: 'taslak', onayli: 'onaylı', aktarildi: 'rotaya aktarıldı' };
export async function onRotaOzeti(db: Db, malzemeNo: number): Promise<{ revizyon: string; tarih: string } | null> {
  const r = await malzemeninSonOnRotasi(db, malzemeNo);
  return r === null ? null : { revizyon: `Sürüm ${String(r.surum)} (${ON_ROTA_DURUM_ADI[r.durum]})`, tarih: tesisGunu(new Date(r.guncelleme)) };
}
