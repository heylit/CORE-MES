import type { Db } from '#cekirdek/db.ts';
import { adimGecisi, type DonenParca } from '../../uretim-emirleri/disari.ts';
import { DONEN_PARCA_BEKLER, DONEN_PARCA_RETI, type DonenHaller, ONCEKI_KARARI_BEKLER } from '../gecen-karar-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { hesabinPayi } from './aile-payi.ts';
import { disaridanGirenler, type Hal, halleriKilitle, isinHalleri, stoklaUzlastir } from './isin-halleri.ts';
import { serbestteniCevir } from './isin-payi.ts';
import { enAzi } from './miras.ts';
import type { AzaltmaDonusu, DonenHali, DonenKarari } from './yazim-tipleri.ts';

type Adetler = Omit<DonenHaller, 'gec'>;
// adet, miktar: azaltılan sayım ve hepsinin ham maddesi, elle verilen içinde.
interface DonenHammadde { malzemeId: number; adet: bigint; miktar: bigint }
const toplami = (h: Adetler): number => h.serbest + h.bekleyen + h.red;

// 5401: sayısı ya da hurdası azaltılan adımdan dönen parçaların bugünkü kararı: parça önceki adımın kararını beklerken ilerlemiş, karar o ilerideyken
// verilmiş olabilir. Bekleyenin mi sağlamın mı ilerlediğini stok söyler; azaltma stoğa yazılmadan, satırlar kilitliyken okunur. Bekleyen ya da
// reddedilmiş parçası ilerlememiş işte okunmaz. ham (5487): parça bu adımda, önündeki stoksuz adımlardan sonra başlıyorsa ham maddesi.
export async function azaltmadaDonenler(db: Db, { uretimEmriId, isEmriId }: { uretimEmriId: number; isEmriId: number | null }, ham?: DonenHammadde): Promise<AzaltmaDonusu | undefined> {
  if (isEmriId === null) return undefined;
  const ilerledi = await sorgular.kusurluIlerlediMi(db, uretimEmriId, ONCEKI_KARARI_BEKLER);
  if (!ilerledi && ham === undefined) return undefined;
  const gecis = await adimGecisi(db, uretimEmriId, { verilmisler: true, sayimda: true, azaltmaBekler: true });
  if (!ilerledi && gecis === null) return undefined;
  const sahip = await hesabinPayi(db, uretimEmriId, gecis), haller = gecis === null ? [] : await isinHalleri(db, gecis, null);
  if (gecis !== null) await halleriKilitle(db, haller);
  const stok = gecis === null ? [] : await stoklaUzlastir(db, sahip, gecis, haller);
  // Karar parça ilerideyken verilmişse: kararını bekleyen malzemeyle yapılmış olabilecek parça, hâl hâl.
  const gecti = gecis?.gecKarar.onay === true || gecis?.gecKarar.ret === true;
  const malzemesiBekleyen = gecis === null || !gecti ? [] : (await disaridanGirenler(db, { sahip, isEmriId: null, haller, gecis })).bekleyen;
  const alinan = { serbest: 0, bekleyen: 0, red: 0 };
  let sartsiz = true, donen: readonly DonenParca[] | undefined, konan: readonly DonenParca[] = [];
  // İşin stoktaki bekleyen ve kırmızı parçası, adetle; geri dönen eklenir, azaltılan adımdan alınan fazlasi'nda düşülür.
  const adedi = (h: Hal, miktar: bigint): number => h.olcek.adede(miktar * 1000n) / 1000;
  const stokta = { bekleyen: stok.reduce((t, x) => t + x.pay.bekleyen, 0), red: stok.reduce((t, x) => t + x.pay.red, 0) }, azalan = haller.find((h) => gecis !== null && h.adimlar.includes(gecis.asilAdim(isEmriId)));
  const alinanAdet = (h: keyof typeof alinan): number => (azalan === undefined ? 0 : adedi(azalan, BigInt(Math.round(alinan[h]))));
  // Alınanın verilen adedi, miktarla. Hepsiyse alınanın kendisidir: yuvarlamadan artan ayrı satır olmaz.
  const alinaninMiktari = (h: 'bekleyen' | 'red', adet: number): bigint => (azalan === undefined || adet <= 0 ? 0n : adet > alinanAdet(h) - 0.5 ? BigInt(Math.round(alinan[h])) : azalan.miktari(BigInt(Math.round(adet)) * 1000n));
  // Hesaptakinden fazla (eksiyse: eksik) duran. Adetler adımdan adıma değişiyorsa bilinmez.
  const fazlasi = (h: 'bekleyen' | 'red'): number => (azalan === undefined || gecis?.birebir() !== true ? 0
    : Math.round(stokta[h] - alinanAdet(h) - [...gecis.yerler(), ...donen ?? konan].reduce((t, x) => (x.hal === h ? t + x.adet : t), 0)));
  // Serbest yazılmış çıkıştan dönen (teslim alınmadan ya da ara adımı atlanarak sayılmış) parça bekliyor ya da reddedilmişse yerinde serbest duran o hâle
  // geçer. İşin o hâldeki parçası stokta eksik değilse geçmez: ara adımı atlanan parça iki yerde görünür.
  const tamamla = (hal: Hal): DonenKarari['tamamla'] => async (y, gelen, gelmeyen) => {
    for (const [h, hedef, aciklama] of [['red', 'red', DONEN_PARCA_RETI], ['bekleyen', 'karar_bekliyor', DONEN_PARCA_BEKLER]] as const) {
      stokta[h] += adedi(hal, gelen[h]);
      const miktar = gelmeyen[h] <= 0n ? 0n : enAzi(gelmeyen[h], hal.miktari(BigInt(Math.max(0, -fazlasi(h))) * 1000n));
      if (miktar <= 0n) continue;
      await serbestteniCevir(db, hal, hedef, { kisiId: y.kisiId, sahip, miktar, tutan: null, aciklama: `${aciklama} · ${y.aciklama}`.slice(0, 200) });
      stokta[h] += adedi(hal, miktar);
    }
  };
  const hali = (l: () => readonly DonenParca[]): DonenHali => ({ malzemeId, statuId }) => {
    const burasi = haller.find((h) => h.malzemeId === malzemeId && h.statuId === statuId);
    // İşin adımından gelmeyen (malzeme, fasondan dönen) parça yazıldığı gibi döner.
    if (gecis === null ? statuId === null : burasi === undefined) return null;
    const parcalar = l(), toplam = (hal: DonenParca['hal']): number => parcalar.reduce((t, d) => (d.hal === hal && burasi?.adimlar.includes(d.adim) === true ? t + d.adet : t), 0);
    // Son satır bu adımın değilse (önceki adımın azalması zincirle geldi) dönen, adımdan alınanın hâlindedir. Malzemesinin kararını da bekliyor
    // olabilecek parça da öyle: hesap yalnız adımların kararını bilir.
    const malzemesinde = burasi !== undefined && malzemesiBekleyen[haller.indexOf(burasi)]! > 0, alindigiGibi = parcalar.length === 0 || (malzemesinde && toplami(alinan) > 0);
    const adetler = alindigiGibi ? alinan : { serbest: toplam('serbest'), bekleyen: toplam('bekleyen'), red: toplam('red') };
    // Adımdan serbest alınan hiçbir kararı beklemiyordu: kararını katılmış kolda ya da uygunsuzluk kapanışında almıştır.
    const cozulmus = gecis !== null && sartsiz && alinan.serbest > 0 && alinan.serbest === toplami(alinan);
    if (toplami(adetler) <= 0) return null;
    return {
      ...adetler, ...(alindigiGibi || burasi === undefined ? {} : { miktar: burasi.miktari(BigInt(Math.round(toplami(adetler) * 1000))) }),
      ...(!malzemesinde && gecis?.kalanKarar() === 'yok' ? { kararBitti: true as const } : {}),
      ...(alindigiGibi && !malzemesinde ? { bilinmez: true as const } : {}),
      gec: { serbest: cozulmus || (gecti && (!malzemesinde || toplami(alinan) > 0)), red: gecis?.gecKarar.ret === true },
      tamamla: burasi === undefined ? async () => undefined : tamamla(burasi),
    };
  };
  const donenleri = (): readonly DonenParca[] => (donen ??= gecis?.azaltmadanDonen(isEmriId, toplami(alinan) > 0 ? alinan : null) ?? []);
  // Stoksuz adıma dönen parçanın ham maddesi: reddedilmişinki kırmızı döner; bekleyeninki çıktığı gibidir, kararı ham maddesinde aranmaz.
  const hammaddesi = ({ adet, miktar }: DonenHammadde): DonenKarari | null => {
    const parcalar = donenleri(), butun = Number(adet) / 1000, toplam = toplami(alinan);
    const red = Math.min(butun, parcalar.length > 0 ? parcalar.reduce((t, d) => (d.hal === 'red' ? t + d.adet : t), 0) : toplam <= 0 ? 0 : alinan.red * butun / toplam);
    return { serbest: butun - red, bekleyen: 0, red, miktar, ham: true, gec: { serbest: false, red: false }, tamamla: async () => undefined };
  };
  return {
    alindi: (kalite, miktar) => {
      alinan[kalite === 'karar_bekliyor' ? 'bekleyen' : kalite === 'red' ? 'red' : 'serbest'] += Number(miktar);
      sartsiz &&= kalite !== 'sartli';
    },
    hali: (x) => (ham !== undefined && gecis !== null && x.malzemeId === ham.malzemeId && x.statuId === null ? hammaddesi(ham) : hali(donenleri)(x)),
    fazla: () => {
      if (gecis?.birebir() !== true || donenleri().length === 0) return null;
      const miktari = (h: 'bekleyen' | 'red'): bigint => alinaninMiktari(h, Math.min(0, fazlasi(h)) + alinanAdet(h));
      return { bekleyen: miktari('bekleyen'), red: miktari('red') };
    },
    yerineKonan: (adet) => hali(() => (konan = gecis?.yerineKonan(isEmriId, Number(adet) / 1000) ?? [])),
  };
}
