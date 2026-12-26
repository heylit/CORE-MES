import type { RobotKarari, RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import type { DefterFarki, DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SaglikTonu } from './saglik-ozeti.ts';

export interface TestHukmu { ton: SaglikTonu; hukum: string; alt: string }
export type RobotKosusu = RobotSonucuCevabi['kosular'][number];

const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
export const sayiMetni = (n: number): string => SAYI.format(n);
export const miktar = (metin: string): string => SAYI.format(Number(metin));

// Gece işi saatte bir yoklar, günde bir denetler: bu süre geçtiyse en az bir gece atlanmıştır.
const ESKI_DENETIM_MS = 36 * 3_600_000;

// Yeşil yalnız çalışan sürümle yapılmış taze ve temiz denetimdir. Çalışan sürümün açılışı bilinmiyorsa yalnız yaşa bakılır.
export function stokHukmu(d: DefterFarklariCevabi, kurulumAn: string | null, simdi: number): TestHukmu {
  const k = d.karsilastirma;
  if (k !== null && k.farkSayisi > 0) return { ton: 'uyari', hukum: `${sayiMetni(k.farkSayisi)} uyuşmazlık`, alt: 'Stok, hareketlerin toplamını tutmuyor' };
  if (d.stokSatiri === 0) return { ton: 'pasif', hukum: 'Kayıt yok', alt: 'Denetlenecek stok kaydı yok' };
  if (k === null) return { ton: 'uyari', hukum: 'Denetlenmedi', alt: 'Stok sayıları hiç denetlenmedi' };
  const an = Date.parse(k.zaman);
  if (simdi - an > ESKI_DENETIM_MS) return { ton: 'uyari', hukum: 'Denetim eski', alt: 'Gece denetimi yapılmamış' };
  if (kurulumAn !== null && an < Date.parse(kurulumAn)) return { ton: 'uyari', hukum: 'Yineleyin', alt: 'Stok, kurulumdan sonra denetlenmedi' };
  return { ton: 'tamam', hukum: 'Tutuyor', alt: 'Stok sayıları hareketlerle uyuyor' };
}

export const buSurumunKosulari = (r: RobotSonucuCevabi): RobotKosusu[] => r.kosular.filter((k) => k.buSurum === true);
export const kosuSurumu = (k: RobotKosusu): string => k.commit?.slice(0, 7) ?? 'bilinmeyen';

export const KARAR_BILGISI: Record<RobotKarari, { ad: string; ton: SaglikTonu }> = {
  gecti: { ad: 'Geçti', ton: 'tamam' }, kaldi: { ad: 'Başarısız', ton: 'hata' }, denenmedi: { ad: 'Eksik denendi', ton: 'uyari' }, tamamlanmadi: { ad: 'Yarım kaldı', ton: 'uyari' },
};

export function robotHukmu(r: RobotSonucuCevabi): TestHukmu {
  if (r.hal === 'okunamadi') return { ton: 'pasif', hukum: 'Okunamadı', alt: 'Robot sonucu okunamadı' };
  const kosular = buSurumunKosulari(r);
  if (kosular.length === 0) return { ton: 'pasif', hukum: 'Sonuç yok', alt: 'Bu sürüm için robot sonucu yok' };
  const kalan = kosular.filter((k) => k.karar === 'kaldi').length;
  if (kalan > 0) return { ton: 'uyari', hukum: `${String(kalan)} deneme başarısız`, alt: 'Robot bu sürümde hata buldu' };
  if (kosular.some((k) => k.karar !== 'gecti')) return { ton: 'uyari', hukum: 'Eksik denendi', alt: 'Robotun bazı denemeleri bitmedi' };
  return { ton: 'tamam', hukum: 'Geçti', alt: 'Robotun bütün denemeleri geçti' };
}

export function kosuAciklamasi(k: RobotKosusu): string {
  if (k.karar === 'kaldi') return `${sayiMetni(k.dusenAdim)} ayrı adım düştü.`;
  if (k.karar === 'tamamlanmadi') return `${sayiMetni(k.beklenen)} senaryodan ${sayiMetni(k.biten)} bitti; kalanı denenmedi.`;
  if (k.karar === 'denenmedi') return k.gecti === 0 ? 'Hiçbir adım denenmedi.' : `${sayiMetni(k.denenmedi)} adım denenemedi.`;
  return k.araSira > 0 ? `${sayiMetni(k.araSira)} adım ara sıra düştü, yinelenince geçti.` : 'Beklendiği gibi.';
}
export const kosuSayilari = (k: RobotKosusu): string => `${sayiMetni(k.gecti)} geçti, ${sayiMetni(k.dustu)} başarısız`;
const TUR_ADLARI: Readonly<Record<string, string>> = {
  robot: 'Baştan sona iş akışı', tiklama: 'Ekranda tıklayan operatör', 'hata-yapan-insan': 'Hata yapan kişi', yerlesim: 'Sayfa düzeni', telefon: 'Telefon',
  zorlama: 'Zorlama: rastgele işler ve kesinti', 'zorlama-sinavi': 'Denetçinin sınavı',
};
// Listede olmayan tur kendi adıyla görünür: yeni tur ekrana yazılmadan kaybolmaz.
export const kosuAdi = ({ ad }: Pick<RobotKosusu, 'ad'>): string => (Object.hasOwn(TUR_ADLARI, ad) ? TUR_ADLARI[ad] ?? ad : ad);

export function farkMetni(f: Pick<DefterFarki, 'bakiye' | 'defter'>): string {
  // Miktarlar üç ondalıklıdır; ikilik kesir artığı yazılmaz.
  const fark = Math.round((Number(f.bakiye) - Number(f.defter)) * 1000) / 1000;
  return `${fark > 0 ? '+' : ''}${sayiMetni(fark)}`;
}
export const farkMalzemesi = (f: DefterFarki): string => f.malzemeAd ?? `Kart ${String(f.malzemeId)}`;
const KALITE_ADI: Readonly<Record<string, string>> = { karar_bekliyor: 'Kalite kararı bekliyor', sartli: 'Şartlı', red: 'Red' };
// Aynı rafta aynı lotun statüsü ya da kalitesi ayrı satırları karışmasın.
export const farkYeri = (f: DefterFarki): string => [
  f.konumKod === null ? `Konum ${String(f.konumId)}` : `Raf ${f.konumKod}`, f.lotNo === null ? 'Lotsuz' : `Lot ${f.lotNo}`,
  f.statuId === null ? null : `Statülü (${String(f.statuId)})`, f.kaliteDurumu === 'serbest' ? null : KALITE_ADI[f.kaliteDurumu] ?? f.kaliteDurumu,
].filter((x) => x !== null).join(' · ');
