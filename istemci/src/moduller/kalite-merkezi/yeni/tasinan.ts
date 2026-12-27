import type { Islem } from '#paylasilan/islemler.ts';
import { KALIBRASYON_YOLU } from './sekmeler.ts';
import { YENI_KAYIT, type KmGecis, type KmGorunum } from './tipler.ts';

const ALET_KIMLIGI = /^kal-(\d+)$/;
const YETKILER = '/personel/sistem-yetkileri';

// Kaydı başka sayfada duran görünümün oradaki yeri (4877); eski adres ve bağlantılar aynı kaydı açar. O sayfayı açamayan kişi yönlenmez,
// buradaki salt okunur görünümü kullanır. Ölçü Aletleri'nde karşılığı olmayan eski cihaz varsa (`eskiCihazVar`) liste de burada kalır.
export function tasinanYer(gorunum: KmGorunum, gecis: KmGecis | null, gorur: (islem: Islem) => boolean, eskiCihazVar: boolean): string | null {
  if (gorunum === 'kullanicilar') return gorur('kisiler.rol-yonet') ? YETKILER : null;
  if (gorunum !== 'cihazlar' || !gorur('sayfa.kalibrasyon')) return null;
  if (gecis?.ac === undefined) return eskiCihazVar ? null : KALIBRASYON_YOLU;
  if (gecis.ac === YENI_KAYIT) return `${KALIBRASYON_YOLU}?yeni=1`;
  const alet = ALET_KIMLIGI.exec(gecis.ac)?.[1];
  return alet === undefined ? null : `${KALIBRASYON_YOLU}?alet=${alet}`;
}
