import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { arsivDurumu, arsivle } from './arsiv.ts';
import { onFarklari } from './devreye-alma-kurallar.ts';
import { EMIR_YOK } from './kurallar.ts';
import type { KopmaEngeli } from '#paylasilan/sozlesme/smartes-devralma.ts';
import type { DevralmaKaydi } from './smartes-devralma.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import * as s from './sorgular.ts';

// 4850: SmartES emrinin bağını koparıp aynı işi baştan almanın üretim emri tarafı: engeller, eski emrin arşivi ve iki emrin bağı. Kuyruğu, aynayı
// ve yeni emri smartes modülü yazar; hepsi aynı işlemdedir.

// Eski emrin adımları önünde duran ara parçası. eksik: emrin görünen ama kullanılabilir stokta bulunmayan kısmı. gecmisler: son kullanma tarihi geçmiş
// lottan çıkacak kısım.
export interface KopmaAraParcasi {
  isEmriId: number; oncekiOpNo: number; ad: string; statu: string | null; miktar: string; birim: string | null; eksik: string | null; gecmisler: { lotNo: string | null; miktar: string }[];
}
export interface KopmaAraParcaIstegi { uretimEmriId: number; onler: { isEmriId: number; oncekiOpNo: number; istasyonId: number | null }[] }
// engeller: emre bağlı açık sipariş, fason işi ve sevk edilmiş ürün; kaybolanlar: emir kapanınca kalkan ayırma ve depo istekleri. Sahipleri bu modülü okuduğu için
// kablolamada bağlanır.
export interface KopmaCozuculeri {
  engeller: (db: Db, g: { uretimEmriId: number; isEmriIdleri: readonly number[] }) => Promise<KopmaEngeli[]>;
  kaybolanlar: (db: Db, uretimEmriId: number) => Promise<string[]>;
  araParca: (db: Db, g: KopmaAraParcaIstegi) => Promise<KopmaAraParcasi[]>;
  araParcaCikar: (db: Db, g: KopmaAraParcaIstegi & { kisiId: number }) => Promise<void>;
}
let cozuculer: KopmaCozuculeri | null = null;
export function kopmaCozuculeriKaydet(c: KopmaCozuculeri | null): void { cozuculer = c; }
const bagli = (): KopmaCozuculeri => {
  if (cozuculer === null) throw new Error('Bağ koparma çözücüleri bağlı değil.');
  return cozuculer;
};

const opListesi = (l: readonly { opNo: number }[]): string => l.map((x) => `OP ${String(x.opNo)}`).join(', ');
export const KOPMA_KARARSIZ = 'Kararı verilmemiş hatalı parça var; önce Kalite Merkezi\'nde karar verin.';
export const KOPMA_KOLLU = 'Emrin açık kolu ya da partisi var; önce onları bitirin, birleştirin ya da iptal edin.';
export const KOPMA_KOL = 'Emir başka emrin kolu; bağı koparılamaz.';
export const KOPMA_SIPARISLI = 'Emir satış siparişine bağlı; bağı koparılamaz.';
export const kopmaCalisan = (l: readonly { opNo: number }[]): string => `CORE'da başlatılmış iş sürüyor (${opListesi(l)}); önce terminalden duraklatın ya da bitirin.`;
export const kopmaFasonda = (l: readonly { opNo: number; adet: number }[]): string => `Fasonda parça var (${l.map((x) => `OP ${String(x.opNo)}: ${String(x.adet)}`).join(', ')}); önce dönüşünü yazın.`;
export const kopmaEksikAraParca = (x: KopmaAraParcasi): string =>
  `OP ${String(x.oncekiOpNo)} çıktısının ${x.eksik ?? ''}${x.birim === null ? '' : ` ${x.birim}`} kadarı kullanılabilir stokta değil (yolda, karantinada ya da başka emre ayrılmış); önce yerine getirin.`;

// Yeni emrin açılış lotunda son kullanma tarihi yoktur; koparan bunu görmeden iz kaybolmasın.
export const kopmaGecmisLotlar = (x: KopmaAraParcasi): string[] => x.gecmisler.map((l) =>
  `OP ${String(x.oncekiOpNo)} çıktısı ${x.ad}: ${l.miktar}${x.birim === null ? '' : ` ${x.birim}`}, son kullanma tarihi geçmiş ${l.lotNo ?? ''} lotundan; yeni emrin lotunda tarih yazmaz.`.replace('  ', ' '));

async function onler(db: Db, emirId: number): Promise<KopmaAraParcaIstegi> {
  const adimlar = (await s.isEmirleriGetir(db, [emirId])).sort((a, b) => a.sira - b.sira);
  return { uretimEmriId: emirId, onler: onFarklari(adimlar, new Map()).map((f) => ({ isEmriId: f.adim.id, oncekiOpNo: f.oncul.opNo, istasyonId: f.adim.istasyonId ?? f.oncul.istasyonId })) };
}

export interface KopmaDurumu { engeller: KopmaEngeli[]; kaybolanlar: string[]; araParcalar: KopmaAraParcasi[]; hataliKollari: number[]; baslamis: boolean }
export async function kopmaDurumu(db: Db, k: DevralmaKaydi, kilit: boolean): Promise<KopmaDurumu> {
  const emirId = k.emir.id;
  const e = await s.ustEmirBul(db, emirId, kilit);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const d = await arsivDurumu(db, e, kilit);
  // Fason adımın istasyonu yoktur; giden parçası fasondaAdet ile durdurur.
  const calisan = k.adimlar.filter((a) => a.suruyor && !a.smartes && a.istasyonId !== null);
  const araParcalar = await bagli().araParca(db, await onler(db, emirId));
  const eksik = araParcalar.find((x) => x.eksik !== null);
  return {
    engeller: [
      ...(calisan.length > 0 ? [{ metin: kopmaCalisan(calisan), yer: 'terminal' as const }] : []), ...(d.hataliAcik > 0 ? [{ metin: KOPMA_KARARSIZ, yer: 'kalite' as const }] : []), ...(e.ustEmirId !== null ? [{ metin: KOPMA_KOL, yer: null }] : []),
      ...(e.siparisSatiriId !== null || e.siparisPartiId !== null || e.siparisTakvimId !== null ? [{ metin: KOPMA_SIPARISLI, yer: null }] : []),
      ...(d.acikKolSayisi > 0 ? [{ metin: KOPMA_KOLLU, yer: null }] : []), ...(d.fasondaAdet > 0 ? [{ metin: kopmaFasonda(d.fasonda), yer: 'fason' as const }] : []),
      ...await bagli().engeller(db, { uretimEmriId: emirId, isEmriIdleri: k.adimlar.map((a) => a.id) }), ...(eksik === undefined ? [] : [{ metin: kopmaEksikAraParca(eksik), yer: 'stok' as const }]),
    ],
    kaybolanlar: [...await bagli().kaybolanlar(db, emirId), ...araParcalar.flatMap(kopmaGecmisLotlar)], araParcalar, hataliKollari: d.hataliKollari, baslamis: k.adimlar.some((a) => a.durum !== 'bekliyor'),
  };
}

// Emir devralmaOku ile kilitlenmiş, kopmaDurumu engelsiz olmalıdır. Ara parça stoktan çıkar, adımların SmartES bağı sökülür, emir arşive alınır;
// sayımlar, sarf ve bitmiş parça yerinde kalır. Döner: sökülen bağ (adım -> SmartES satırı).
export async function emriBirak(db: Db, kisiId: number, k: DevralmaKaydi, d: KopmaDurumu): Promise<Map<number, number>> {
  const emirId = k.emir.id;
  await bagli().araParcaCikar(db, { ...await onler(db, emirId), kisiId });
  return smartesYazariyla(db, async () => {
    const baglar = await s.smartesBaglariniSok(db, emirId);
    await arsivle(db, { id: kisiId }, (await s.ustEmirBul(db, emirId, true))!, d.hataliKollari, d.baslamis);
    return baglar;
  });
}
export async function kopmayiYaz(db: Db, g: s.KopmaKaydi & { zaman: Date; adimlar: readonly s.KopmaAdimi[] }): Promise<void> {
  await smartesYazariyla(db, () => s.esitlemeAniYaz(db, g.yeniEmirId, g.zaman));
  await s.kopmaYaz(db, g);
}
