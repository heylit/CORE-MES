import type { RolIstemcisi } from '../senaryo.ts';
import type { SunucuOkur } from './kural.ts';

type Kayit = Record<string, unknown>;
const AZAMI_SAYFA = 100;

export const dizi = (govde: unknown, alan: string): Kayit[] => {
  const l = typeof govde === 'object' && govde !== null ? (govde as Kayit)[alan] : undefined;
  if (!Array.isArray(l)) throw new Error(`cevapta '${alan}' listesi yok`);
  return l as Kayit[];
};

export const sunucuOkuru = (istemci: RolIstemcisi): SunucuOkur => async (yol) => {
  const c = await istemci.istek('GET', yol);
  if (c.durum !== 200) throw new Error(`GET ${yol}: ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 200)}`);
  return c.govde;
};

// Eksik okunan liste karşılaştırılmaz: sayfa sınırı aşılırsa hata atar.
export async function butunSayfalar(sunucu: SunucuOkur, yol: string): Promise<Kayit[]> {
  const hepsi: Kayit[] = [];
  for (let sayfa = 1; sayfa <= AZAMI_SAYFA; sayfa++) {
    const govde = await sunucu(`${yol}?sayfa=${String(sayfa)}&sayfaBoyu=200`);
    const satirlar = dizi(govde, 'satirlar');
    hepsi.push(...satirlar);
    const toplam = (govde as Kayit)['toplam'];
    if (satirlar.length === 0 || (typeof toplam === 'number' ? hepsi.length >= toplam : satirlar.length < 200)) return hepsi;
  }
  throw new Error(`${yol}: ${String(AZAMI_SAYFA)} sayfadan uzun`);
}
