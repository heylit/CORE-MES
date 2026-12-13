import { satisTeklifListesiOku } from './degisen-sozlesmesi.ts';
import type { KopruIstemcisi } from './kopru.ts';
import type { LogoDonemi } from './logodan-alma-kurallari.ts';
import { satisSiparisiListesiYolu, satisSiparisiSayfasiniAyikla } from './satis-siparisi-sozlesmesi.ts';

// 4428: yardımcının o an yazdığı ve okuduğu Logo firması ve dönemi (yardımcı ayarı). Gönderim ve içerik cevabı bunu taşımaz; liste zarfı taşır:
// en büyük imleçle istenen boş sayfa yalnız zarfı getirir. Okunamazsa null (bağ dönemsiz yazılır, eşleşme bağ anına bakar).
const EN_BUYUK_IMLEC = 2147483647;
const HERHANGI_GUN = '2000-01-01';

export async function logoYeriOku(kopru: KopruIstemcisi, tur: 'siparis' | 'teklif'): Promise<LogoDonemi | null> {
  try {
    if (tur === 'teklif') {
      const r = await satisTeklifListesiOku(kopru, EN_BUYUK_IMLEC, HERHANGI_GUN);
      return r.tur === 'basarili' ? { firma: r.veri.firma, donem: null } : null;
    }
    const r = await kopru.ekOku(satisSiparisiListesiYolu(EN_BUYUK_IMLEC, HERHANGI_GUN, null), satisSiparisiSayfasiniAyikla);
    return r.tur === 'basarili' ? { firma: r.veri.firma, donem: r.veri.donem } : null;
  } catch {
    return null;
  }
}
