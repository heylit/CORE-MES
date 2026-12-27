import { useParams } from 'react-router-dom';
import type { ModulRotasi } from './kesif.ts';

// Bu parametre kayıt değil ekranın bölümüdür: bölüm değişince ekran, bölümün açtığı kayıtla birlikte kurulu kalır.
const BOLUM_PARAMETRELERI: ReadonlySet<string> = new Set(['gorunum', 'bolum', 'sayfa', 'calisma']);

export function kayitAnahtari(parametreler: Readonly<Record<string, string | undefined>>): string | undefined {
  const girdiler = Object.entries(parametreler);
  if (girdiler.length === 0 || girdiler.some(([ad]) => BOLUM_PARAMETRELERI.has(ad))) return undefined;
  return girdiler.map(([, deger]) => encodeURIComponent(deger ?? '')).join('/');
}

// Arama, bildirim ya da Geri aynı rotanın başka kaydına götürünce ekran yeniden kurulur. Kurulu kalsaydı önceki kayda yazılan ve
// seçilen yeni kayda gönderilir, süren kaydın cevabı da yeni kaydın sayfasına yazılırdı.
export function RotaEkrani({ rota }: { rota: ModulRotasi }) {
  const anahtar = kayitAnahtari(useParams());
  const Ekran = rota.ekran;
  return <Ekran key={rota.yanListe === true ? undefined : anahtar} />;
}
