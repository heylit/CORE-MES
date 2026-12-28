import { useQueries } from '@tanstack/react-query';
import type { LogodakiDurum, LogodakiHal, LogoRozetCevabi, LogoRozetDurumu, LogoRozetTuru } from '#paylasilan/sozlesme/logo.ts';
import { api } from '../veri/api.ts';
import { zamanMetni } from '../veri/zaman-metni.ts';
import type { RozetTonu } from './Rozet.tsx';
import { AyrintiliRozet } from './AyrintiliRozet.tsx';
import './logo-rozeti.css';

// 3344: belgenin Logo'ya gidiş rozeti; liste, ayrıntı ve Bağlantı izleme aynı ad ve ton tablosunu kullanır.
export const LOGO_DURUM_ADI: Record<LogoRozetDurumu, string> = {
  logoda: 'Logo\'da', sirada: 'Sırada', 'yeniden-denenecek': 'Yeniden denenecek', 'kart-bekliyor': 'Kart bekliyor', 'proje-bekliyor': 'Proje bekliyor',
  durdu: 'Durdu', gonderilmeyecek: 'Logo\'ya gönderilmeyecek',
};
export const LOGO_DURUM_TONU: Record<LogoRozetDurumu, RozetTonu> = {
  logoda: 'tamam', sirada: 'pasif', 'yeniden-denenecek': 'uyari', 'kart-bekliyor': 'bilgi', 'proje-bekliyor': 'bilgi', durdu: 'hata', gonderilmeyecek: 'pasif',
};
// 4635: Logo'daki belgenin son okunan hali; "Logo'da" rozetinin yerine yazılır. Satış siparişi ve teklifinde dolar.
const LOGODAKI_HAL: Record<LogodakiHal, { ad: string; kisa: string; ton: RozetTonu }> = {
  acik: { ad: 'Logo\'da açık', kisa: 'Açık', ton: 'tamam' }, kismi: { ad: 'Logo\'da kısmi sevk', kisa: 'Kısmi sevk', ton: 'bilgi' }, kapandi: { ad: 'Logo\'da kapandı', kisa: 'Kapandı', ton: 'tamam' },
  iptal: { ad: 'Logo\'da iptal', kisa: 'İptal', ton: 'pasif' }, yok: { ad: 'Logo\'da silinmiş', kisa: 'Silinmiş', ton: 'pasif' }, oneri: { ad: 'Logo\'da öneri', kisa: 'Öneri', ton: 'bilgi' },
  'sevk-edilemez': { ad: 'Logo\'da sevk edilemez', kisa: 'Sevk edilemez', ton: 'uyari' }, 'teklif-oneri': { ad: 'Logo\'da öneri', kisa: 'Öneri', ton: 'bilgi' },
  'onay-bekliyor': { ad: 'Logo\'da onay bekliyor', kisa: 'Onay bekliyor', ton: 'bilgi' }, onaylanmadi: { ad: 'Logo\'da onaylanmadı', kisa: 'Onaylanmadı', ton: 'pasif' }, onaylandi: { ad: 'Logo\'da onaylandı', kisa: 'Onaylandı', ton: 'tamam' },
};
// Karar ya da sevk bekleyen hal bitmiş gibi okunmasın: rozette onay işareti yok.
const BEKLEYEN_HAL: ReadonlySet<LogodakiHal> = new Set(['oneri', 'sevk-edilemez', 'teklif-oneri', 'onay-bekliyor']);
export type LogoRozetBilgisi = LogoRozetCevabi['durumlar'][number];
export const logoRozetAdi = (b: LogoRozetBilgisi): string => (b.durum === 'logoda' && b.logodaki ? LOGODAKI_HAL[b.logodaki.hal].ad : LOGO_DURUM_ADI[b.durum]);
const logodakiAyrinti = (d: LogodakiDurum | null): string[] => (d === null ? ['Logo\'daki hali bilinmiyor.'] : [
  ...(d.farkli ? ['CORE\'daki durumdan farklı.'] : []),
  ...(d.oneri > 0 ? [`${String(d.oneri)} satır öneri.`] : []),
  ...(d.sevkEdilemez > 0 ? [`${String(d.sevkEdilemez)} satır sevk edilemez.`] : []),
  ...(d.okuma === null ? [] : [`Son okuma ${zamanMetni(d.okuma)}; Logo'da sonradan değişmiş olabilir.`]),
]);
const GONDERILMEZ = 'Logo\'ya gönderilmez';

const ISTEK_BOYU = 200;
// Görünen satırların rozeti; sunucu bir istekte en çok 200 kimlik alır, daha uzun sayfa birkaç istekle sorulur. Okunamazsa `hata` döner,
// ekran "Okunamadı" yazar: rozetin olmaması "Logo'ya gönderilmez" demektir, okuma hatasıyla karışmasın.
export function useLogoRozetleri(tur: LogoRozetTuru, idler: readonly number[], etkin = true): { durum: (id: number) => LogoRozetBilgisi | null; hata: boolean; hazir: boolean } {
  const tekil = [...new Set(idler)].sort((a, b) => a - b);
  const parcalar = Array.from({ length: Math.ceil(tekil.length / ISTEK_BOYU) }, (_, i) => tekil.slice(i * ISTEK_BOYU, (i + 1) * ISTEK_BOYU).join(','));
  const sorgular = useQueries({ queries: parcalar.map((kimlikler) => ({
    queryKey: ['logo', 'rozet', tur, kimlikler],
    queryFn: () => api.get<LogoRozetCevabi>(`/logo/belge-durumlari?tur=${tur}&id=${kimlikler}`),
    enabled: etkin,
    staleTime: 30_000,
  })) });
  const harita = new Map(sorgular.flatMap((q) => q.data?.durumlar ?? []).map((d) => [d.id, d]));
  return { durum: (id) => harita.get(id) ?? null, hata: sorgular.some((q) => q.isError), hazir: sorgular.length > 0 && sorgular.every((q) => q.data !== undefined) };
}

// 5126: proje kodu yazılamamış belge uyarır; projesi beklenen belge bitmiş (yeşil) okunmasın, Logo'daki halin kendi uyarısı korunur.
const logodaUyarir = (b: LogoRozetBilgisi): boolean => b.durum === 'logoda' && (b.logodaki?.farkli === true || b.projeNotu?.sorun === true);
export function logoRozetTonu(b: LogoRozetBilgisi): RozetTonu {
  if (logodaUyarir(b)) return 'uyari';
  const halTonu = b.durum === 'logoda' && b.logodaki ? LOGODAKI_HAL[b.logodaki.hal].ton : LOGO_DURUM_TONU[b.durum];
  return b.durum === 'logoda' && b.projeNotu !== undefined && halTonu === 'tamam' ? 'bilgi' : halTonu;
}

// Listede rozet; ayrıntı başlığında `baslik` ile "Logo: Durdu" biçimi (yalnız "Durdu" belgenin kendi durumu gibi okunur).
// `kisa`: sütunun adı zaten "Logo"; Logo'daki hal "Logo'da" önekini almaz.
export function LogoRozeti({ bilgi, hata = false, baslik = false, kisa = false }: { bilgi: LogoRozetBilgisi | null; hata?: boolean; baslik?: boolean; kisa?: boolean }) {
  if (hata) return <span className="tc-logo-rozet-yok">Okunamadı</span>;
  if (bilgi === null) return baslik ? null : <span className="tc-logo-rozet-yok" title={GONDERILMEZ} aria-label={GONDERILMEZ}>—</span>;
  const logodaki = bilgi.durum === 'logoda' ? bilgi.logodaki ?? null : null;
  const ad = kisa && logodaki !== null ? LOGODAKI_HAL[logodaki.hal].kisa : logoRozetAdi(bilgi);
  const not = bilgi.durum === 'logoda' ? bilgi.projeNotu : undefined;
  const satirlar = [...(bilgi.logodaki === undefined ? [] : logodakiAyrinti(logodaki)), ...(bilgi.kayitNo === null ? [] : [`Logo kayıt ${bilgi.kayitNo}`])];
  const ipucu = bilgi.durum === 'logoda' ? satirlar.join(' ') : bilgi.neden;
  const ayrinti = not === undefined ? ipucu : <><span className="tc-logo-rozet-not">{not.metin}</span>{ipucu}</>;
  const simge = bilgi.durum === 'logoda' ? (logodaUyarir(bilgi) ? 'alert' : not !== undefined || (logodaki !== null && BEKLEYEN_HAL.has(logodaki.hal)) ? undefined : 'check') : bilgi.durum === 'durdu' ? 'alert' : undefined;
  // 4468: neden ekranda yazılmaz (satırı uzatır); rozete basınca açılır, dokunmatikte de okunur.
  return (
    <span className="tc-logo-rozet">
      <AyrintiliRozet ton={logoRozetTonu(bilgi)} metin={baslik && bilgi.durum !== 'logoda' && bilgi.durum !== 'gonderilmeyecek' ? `Logo: ${ad}` : ad}
        baslik="Logo durumu" {...(simge ? { simge } : {})} {...(ayrinti ? { ayrinti } : {})} />
    </span>
  );
}

// Liste hücresi: yalnız rozet; neden rozete basınca açılır (4468, eskiden altında iki satır yazılırdı).
export function LogoRozetHucresi({ bilgi, hata }: { bilgi: LogoRozetBilgisi | null; hata: boolean }) {
  return (
    <span className="tc-logo-rozet-hucre">
      <LogoRozeti bilgi={bilgi} hata={hata} kisa />
    </span>
  );
}
