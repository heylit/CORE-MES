// Müşteri iadesinin saf kuralları (4892): iade müşterisiyle ve geldiği sevkle bağlanır; bir sevkten gidenden çok parça dönemez.
import type { IadeNedeni } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin } from './kurallar.ts';

export const IADE_NEDENI_ADI: Readonly<Record<IadeNedeni, string>> = {
  hatali: 'Hatalı', nakliye_hasari: 'Nakliye hasarı', yanlis_fazla: 'Yanlış ya da fazla gönderim', diger: 'Diğer',
};
// Yanlış ya da fazla gönderilen parça kusurlu sayılmaz; kontrolde kusur çıkarsa kaydı kalite kararı açar.
export const uygunsuzlukAcilirMi = (neden: IadeNedeni): boolean => neden !== 'yanlis_fazla';

export interface IadeGirdisi { neden: IadeNedeni; sevkHareketId: number | null; aciklama?: string | null | undefined }
export const IADE_MUSTERISI_GEREK = 'Müşteri iadesinde müşteriyi seçin; form eskiyse sayfayı yenileyin.';
export const IADE_BILGISI_GEREK = 'Müşteri iadesinde iade nedenini ve parçanın geldiği sevki seçin; form eskiyse sayfayı yenileyin.';
export const IADE_BILGISI_YALNIZ_IADEDE = 'Müşteri ve iade bilgisi yalnız müşteri iadesinde yazılır.';
export const iadeMusterisiEngeli = (tur: string, musteriFirmaId: number | null): string | null =>
  tur === 'iade' ? (musteriFirmaId === null ? IADE_MUSTERISI_GEREK : null) : musteriFirmaId === null ? null : IADE_BILGISI_YALNIZ_IADEDE;
export function iadeBilgisiEngeli(tur: string, iade: IadeGirdisi | null): { ileti: string; alan: 'iade' | 'iade.aciklama' } | null {
  if (tur !== 'iade') return iade === null ? null : { ileti: IADE_BILGISI_YALNIZ_IADEDE, alan: 'iade' };
  if (iade === null) return { ileti: IADE_BILGISI_GEREK, alan: 'iade' };
  if (iade.aciklama != null) return null;
  if (iade.sevkHareketId === null) return { ileti: 'Sevk bulunamadıysa açıklama yazın (nereden geldiği, etiketindeki bilgi).', alan: 'iade.aciklama' };
  return iade.neden === 'diger' ? { ileti: '"Diğer" nedeninde açıklama yazın.', alan: 'iade.aciklama' } : null;
}

// Sevk çıkışının açıklamasındaki kalem ya da iş (depo çıkışı ve eski ürün sevki); elle ve toplamayla yazılan sevkte ikisi de null.
const DEPO_CIKISI = /^Depo çıkışı · kalem (\d+) · (?:emir|satış siparişi satırı) /;
const URUN_SEVKI = /^Ürün sevki · iş (\d+) · emir .+ · teslim edildi/;
export function sevkinKalemi(aciklama: string | null): { kalemId: number | null; isId: number | null } {
  const kalem = DEPO_CIKISI.exec(aciklama ?? ''), is = URUN_SEVKI.exec(aciklama ?? '');
  return { kalemId: kalem ? Number(kalem[1]) : null, isId: is ? Number(is[1]) : null };
}

export const iadeKalani = (giden: string, iadeEdilen: string): string => {
  const k = binde(giden) - binde(iadeEdilen);
  return bindenMetin(k > 0n ? k : 0n);
};
export const iadeSiniriAsimi = (kalan: string, miktar: string): string | null =>
  (binde(miktar) <= binde(kalan) ? null : binde(kalan) === 0n ? 'Bu sevkin tamamı daha önce iade alınmış.' : `Bu sevkten en çok ${kalan} iade alınabilir; ötesi başka sevkten geldiyse ayrı kalem girin.`);
export const IADE_KARARI_KALITENIN = 'Bu parça müşteri iadesidir ve kalite kararını bekliyor; hurdasını ve çıkışını Kalite Merkezi verir.';
export const IADE_SEVKI_YOK = 'Seçilen sevk bu malzemenin sevk çıkışı değil; listeden yeniden seçin.';
export const IADE_SEVKI_GERI_ALINMIS = 'Seçilen sevk geri alınmış; listeden yeniden seçin.';
export const IADE_SEVKI_BASKA_MUSTERI = 'Seçilen sevk bu müşteriye yapılmamış.';
export const iadeliSevkEngeli = (iadeNolari: readonly string[]): string | null =>
  (iadeNolari.length === 0 ? null : `Bu sevkten iade alınmış (${iadeNolari.join(', ')}); sevk geri alınmaz. Önce iade belgesini düzeltin.`);
