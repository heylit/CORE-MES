import { MUSTERI_NCR_KAYNAGI, UYGUNSUZLUK_KAPALI, iadeKunyesi, tanimaEkle, type IadeNcrGirdisi } from './kurallar.ts';

// Müşteri şikâyeti parçadan önce açılmış olabilir (4892): dönen parça o kayda bağlanır, ikinci uygunsuzluk açılmaz.
type Govde = Record<string, unknown>;
const metin = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
// Kaydı iadenin kabulü ya da kararı açtıysa sistem onu sürdürür ve kapatır; elle açılmış şikâyetin kararı, miktarı ve kapanışı
// kalitecinindir: kayıt depodaki başka parçayı da tutuyor olabilir, sistem yalnız tanımına not düşer.
export const iadeninActigiMi = (kimlik: string): boolean => /^ncr-iade-\d+(-karar)?$/.test(kimlik);

const kod = (v: unknown): string => metin(v).toUpperCase();
// Parça nosu boş şikâyet her parçada seçilebilir; yazılıysa kartın koduyla aynı olmalıdır.
export const sikayetParcasiUyarMi = (govde: Govde, malzemeKod: string | null): boolean => kod(govde.parcaNo) === '' || kod(govde.parcaNo) === kod(malzemeKod);
const acikMi = (g: Govde): boolean => metin(g.durum) !== UYGUNSUZLUK_KAPALI;

export const SIKAYET_YOK = 'Seçilen müşteri şikâyeti bulunamadı; listeden yeniden seçin.';
export const SIKAYET_KAPALI = 'Seçilen müşteri şikâyeti kapatılmış; listeden yeniden seçin.';
export const SIKAYET_BASKA_PARCA = 'Seçilen müşteri şikâyeti başka parçanın; listeden yeniden seçin.';
export const SIKAYET_BASKA_MUSTERI = 'Seçilen şikâyet başka müşterinin iadesine bağlı; listeden yeniden seçin.';
// Kayıtta müşteri alanı yoktur; müşterisi yalnız ona bağlı iadelerden bilinir.
export function sikayetEngeli(govde: Govde | null, a: { malzemeKod: string | null; musteriFirmaId: number | null; bagliMusteriler: readonly number[] }): { ileti: string; yok: boolean } | null {
  if (govde === null || metin(govde.kaynak) !== MUSTERI_NCR_KAYNAGI) return { ileti: SIKAYET_YOK, yok: true };
  if (!acikMi(govde)) return { ileti: SIKAYET_KAPALI, yok: false };
  if (!sikayetParcasiUyarMi(govde, a.malzemeKod)) return { ileti: SIKAYET_BASKA_PARCA, yok: false };
  return a.bagliMusteriler.some((m) => m !== a.musteriFirmaId) ? { ileti: SIKAYET_BASKA_MUSTERI, yok: false } : null;
}

export const sikayeteBaglaGovdesi = (onceki: Govde, g: IadeNcrGirdisi): Govde => ({ ...onceki, tanim: tanimaEkle(onceki, `Müşteri iadesi geldi: ${iadeKunyesi(g)}`) });
export const sikayetNotu = (onceki: Govde, not: string): Govde => ({ ...onceki, tanim: tanimaEkle(onceki, not) });
