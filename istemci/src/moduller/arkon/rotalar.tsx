import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { ArkonAyriSayfa, ArkonYeni } from './yeni/ArkonYeni.tsx';
import { TerminalBildirimleri } from './yeni/operator/terminal-bildirimleri.tsx';
import './cikis-temizligi.ts';

// 3688: "Hazırlık durumu" sayfası kalktı; matris Üretim Hazırlık listesinde ve Adım Durumu'ndadır. Eski adres ve yer imleri Adım Durumu'na gider.
const HazirlikDurumuAdresi = () => <Navigate replace to="/adim-durumu" />;
// 4487: kalkan sayfaların adresi yeni sayfanın sekmesine gider; sorgu ve işaret korunur (sunucu bildirimleri eski adresi verir).
export const TASINAN_ADRESLER: Readonly<Record<string, string>> = {
  '/arkon/pano': '/arkon/uretim?bolum=tablo', '/arkon/planlama': '/arkon/uretim?bolum=kuyruk', '/kuyruk': '/arkon/uretim?bolum=kuyruk',
  '/arkon/anomali': '/arkon/raporlar?bolum=sapmalar', '/arkon/bakim': '/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=bakim',
  '/arkon/kalite': '/arkon/hazirlik', '/arkon/tmi-yansimalari': '/arkon/raporlar?bolum=aktarim',
};
export function tasinanAdres(yol: string, arama: string, isaret: string): string | null {
  const hedef = TASINAN_ADRESLER[yol];
  if (hedef === undefined) return null;
  const [y, s] = hedef.split('?') as [string, string?];
  const birlesik = new URLSearchParams(arama);
  for (const [a, d] of new URLSearchParams(s)) birlesik.set(a, d);
  const sorgu = birlesik.toString();
  return `${y}${sorgu === '' ? '' : `?${sorgu}`}${isaret}`;
}
function TasinanAdres() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={tasinanAdres(pathname, search, hash) ?? '/arkon'} />;
}
// 4485: terminal sayfasının iletileri (köprününkiler dahil) terminalin yüzen bildirimlerinde.
const YeniTerminal = () => <TerminalBildirimleri><ArkonAyriSayfa sayfa="operator" /></TerminalBildirimleri>;

// Eski çerçevenin adresleri (`<kök>/eski/...`) kalktı (1418, karar 1392 a); yer imleri aynı yolun yeni adresine gider, sorgu ve işaret korunur.
export const ESKI_KOKLER = ['/arkon', '/kuyruk', '/uretim-terminali'] as const;
export const eskiAdresinYenisi = (adres: string): string => {
  const kok = ESKI_KOKLER.find((k) => adres === `${k}/eski` || adres.startsWith(`${k}/eski/`));
  return kok === undefined ? adres : kok + adres.slice(`${kok}/eski`.length);
};
function EskiAdres() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={{ pathname: eskiAdresinYenisi(pathname), search, hash }} />;
}

export const rotalar: ModulRotasi[] = [
  // Yalın /arkon rolüne göre Pano'yu ya da Üretim Terminali'ni açar.
  { yol: '/arkon', ekran: ArkonYeni },
  // Operatör menüde gezip döndüğünde terminal yeniden kurulmaz, yarım iş yerinde kalır.
  { yol: '/uretim-terminali', ekran: YeniTerminal, kalici: true },
  { yol: '/uretim-terminali/eski', ekran: EskiAdres },
  { yol: '/kuyruk', ekran: TasinanAdres },
  { yol: '/kuyruk/eski', ekran: EskiAdres },
  // Sabit yollar /arkon/:sayfa'dan önce eşlenir.
  { yol: '/arkon/tmi-yansimalari', ekran: TasinanAdres },
  ...['pano', 'planlama', 'anomali', 'bakim', 'kalite'].map((s) => ({ yol: `/arkon/${s}`, ekran: TasinanAdres })),
  { yol: '/arkon/hazirlik-matrisi', ekran: HazirlikDurumuAdresi },
  { yol: '/arkon/eski', ekran: EskiAdres },
  { yol: '/arkon/eski/:sayfa', ekran: EskiAdres },
  { yol: '/arkon/eski/:sayfa/:kimlik', ekran: EskiAdres },
  { yol: '/arkon/:sayfa', ekran: ArkonYeni },
  { yol: '/arkon/:sayfa/:kimlik', ekran: ArkonYeni },
];
