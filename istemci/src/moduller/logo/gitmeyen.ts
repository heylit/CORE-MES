import type { GitmeyenBelgelerCevabi, GitmeyenNedeni, LogoGidenIzlemeDurumu } from '#paylasilan/sozlesme/logo.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';

export type GitmeyenBelge = GitmeyenBelgelerCevabi['belgeler'][number];

// Kişinin elinden iş gelen belge üstte: durdu, sonra eksik kart bekleyen.
const DURUM_SIRASI: readonly LogoGidenIzlemeDurumu[] = ['durdu', 'kart-bekliyor', 'proje-bekliyor', 'yeniden-denenecek', 'sirada'];
export const sirala = (belgeler: readonly GitmeyenBelge[]): GitmeyenBelge[] =>
  [...belgeler].sort((a, b) => DURUM_SIRASI.indexOf(a.durum) - DURUM_SIRASI.indexOf(b.durum));

// Sıradaki belge kendiliğinden gider; gitmeyen sayılmaz.
export const gitmeyenSayisi = (belgeler: readonly GitmeyenBelge[]): number => belgeler.filter((b) => b.durum !== 'sirada').length;

const DURDU_ADIMI: Readonly<Record<GitmeyenNedeni, string>> = {
  cari: 'Firmanın Logo cari kodunu denetleyin.',
  birim: 'Malzeme kartının birimini denetleyin.',
  kart: 'Malzeme kartının Logo\'da olduğunu denetleyin.',
  'hizmet-yonu': 'Hizmet kartında alış ya da satış yönünü seçin.',
  belirsiz: 'Logo\'ya yazılıp yazılmadığı bilinmiyor. Logo\'ya elle girmeyin; sistem yöneticisi kontrol eder.',
  diger: 'Logo belgeyi kabul etmedi. Ayrıntıyı sistem yöneticisi görür.',
};
const YONETICI_GONDERIR = 'Düzelince sistem yöneticisi yeniden gönderir.';
export function neYapmali(b: Pick<GitmeyenBelge, 'durum' | 'neden'>): string {
  if (b.neden === 'belirsiz') return DURDU_ADIMI.belirsiz;
  switch (b.durum) {
    case 'durdu': return b.neden === null || b.neden === 'diger' ? DURDU_ADIMI.diger : `${DURDU_ADIMI[b.neden]} ${YONETICI_GONDERIR}`;
    case 'kart-bekliyor': return 'Eksik kart Logo\'ya gidince belge kendiliğinden gider.';
    case 'proje-bekliyor': return 'Proje Logo\'ya gidince belge kendiliğinden gider.';
    case 'yeniden-denenecek': return 'Kendiliğinden yeniden denenir; bir şey yapmanız gerekmez.';
    case 'sirada': return 'Sırada; bir şey yapmanız gerekmez.';
  }
}
// Aynı kaydın birden çok belgesi (bir siparişin parçaları) aynı metinle durur; onları CORE no ayırır.
export const altMetni = (b: GitmeyenBelge, hepsi: readonly GitmeyenBelge[]): string => (b.kayit === null ? [`CORE no ${String(b.no)}`]
  : [b.belgeAdi, b.kayit.firma, b.kayit.tarih === null ? null : tarihMetni(b.kayit.tarih),
    hepsi.some((x) => x !== b && x.belgeAdi === b.belgeAdi && x.kayit?.no === b.kayit?.no) ? `CORE no ${String(b.no)}` : null]).filter((p) => p !== null).join(' · ');
