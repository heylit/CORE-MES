import type { ArkonEkranOzellikleri } from '../sayfalar.ts';
import { KuyrukSayfasi } from './PlanKuyrugu.tsx';

// A3: Sıra, iş panosu ve Üretim Anomalisi Üretim sayfasının sekmesidir (merkez/Merkezler.tsx); burada yalnız ayrı Kuyruk sayfası kalır.
export function Kuyruk(_o: ArkonEkranOzellikleri) { return <KuyrukSayfasi />; }

// Öteki parçaların kullandığı bileşenler (PARCA-SOZLESMESI.md): A4 iş merkezi süzgecini ve sayfa çerçevesini kullanır.
export {
  Cip, IsMerkeziSuzgeci, VardiyaTanimsiz, IstasyonSecimi, SayfaCercevesi, Secmeli, csvIndir, dosyaIndir, gunlugeYaz, useSoyle, useYerelSecim, useYetkiDenetimi,
  type Soyle,
} from './ortak.tsx';
export { PlanCipi } from './PlanKuyrugu.tsx';
export { cagrilariTopla, oeeOrtami, csvMetni, csvDosyaAdi, yeniKimlik, GUNLER, type Cagri, type CsvHucresi, type Renk } from './kurallar.ts';
