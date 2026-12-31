// Sayımda ve başlatmada girdi, kalite ve stok uyarıları.
import type { Db } from '#cekirdek/db.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import {
  emrinBirlesmisKollari,
  gorunurUyari,
  operatorUyarisiAcik,
  malzemeYokkenYazilir,
  uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import {
  type ElleVerilen,
  adetMiktari,
  binde,
  bindenMetin,
  istasyondanBeklenen,
  stoklanirMi,
} from '../kurallar.ts';
import { type GirdiKusuru, oncekiKararIletileri } from '../gecen-karar-kurallar.ts';
import { uygunsuzMalzemeIletisi } from '../alis-sirasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { uretimGirdiKaynaklari } from './girdi-kaynaklari.ts';
import { hurdaLotuMu, karantinaLotuMu } from '../uretim-lotu-kurallar.ts';
import { lotAdlari } from './baslatma-karti.ts';
import { adimParcasi } from './dis-akis.ts';
import { ortuluParcalar } from './lotsuz-eksi.ts';
import {
  type AdimBilgisi,
  type GelenParca,
  adimBilgisi,
  adimTasinani,
  dalliTasima,
  tasinanStatusu,
} from './adim-plani.ts';
import { girdiMaliUyarisi } from './musteri-mali.ts';
import { acikRezerveler } from './rezerve.ts';
import {
  adimParcasininEmirleri,
  akisAraAlanindaki,
  elleVerilenleriOku,
  emreDusenKaynaklar,
  emreDusenToplam,
} from './uretim-hazirligi.ts';

// Operatöre uyarı (kart #1289): sayım bu adımda stoktan malzeme düşemeyecekse nedeni; düşebilecekse null. Adımlı ürün emrinde girdisi
// hiç tanımlı değilse (taşınan da yok) sayım yalnız son adımda ürün girer; tanımlı girdi hiçbir yerde serbest değilse sarf yazılamaz.
// stokYok: yalnız stok eksikliği sorulur (sayımda; girdisiz uyarısı başlatmada bir kez söylenir).
export async function uretimGirdiUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number; stokYok?: boolean }): Promise<string | null> {
  const uyarilar = [
    await girdiStokUyarisi(db, g), await kaliteUyarisi(db, g), g.stokYok === true ? null : await girdiMaliUyarisi(db, g.uretimEmriId, g.isEmriId),
  ].filter((x): x is string => x !== null);
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}
// 135: red ve karar bekleyen parça üretimde durmaz, operatör her sayımda görür. Adımın parçası (numunedeki gibi) istasyonda red ya da
// karar bekliyorsa söylenir; o parçadan yapılan ürün de aynı durumu alır (138 a).
async function kaliteUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number }): Promise<string | null> {
  const konumId = await sorgular.kaliteBekleyenIstasyonKonumu(db, g.istasyonId);
  const parca = konumId === null ? null : await adimParcasi(db, g.uretimEmriId, g.isEmriId, 1n);
  if (konumId === null || parca === null) return null;
  const toplam = await sorgular.konumKaliteToplamlari(db, konumId, parca.malzemeId, parca.statuId);
  const red = toplam.find((x) => x.kaliteDurumu === 'red');
  const bekleyen = toplam.find((x) => x.kaliteDurumu === 'karar_bekliyor');
  const parcalar = [
    ...(red ? [`${bindenMetin(binde(red.miktar))} red`] : []),
    ...(bekleyen ? [`${bindenMetin(binde(bekleyen.miktar))} karar bekleyen`] : []),
  ];
  return parcalar.length === 0 || !(await operatorUyarisiAcik(db, 'istasyonda-red')) ? null : `Bu istasyonda ${parcalar.join(' ve ')} parça var; bu parçadan yapılan ürün de aynı durumu alır. Kalite kararını bekleyin.`;
}
// Sayılan parça önceki adımın kararını bekliyor, orada reddedilmiş (5401) ya da reddedilmiş bir parçanın ham maddesinden sayılmış (5487); hepsi binde.
export const oncekiKararUyarilari = async (db: Db, adet: bigint, kusur: GirdiKusuru, kirmizidan = 0n): Promise<string[]> =>
  (kusur.bekleyen + kusur.red + kirmizidan > 0n && await operatorUyarisiAcik(db, 'istasyonda-red') ? oncekiKararIletileri(adet, kusur, kirmizidan) : []);
// Sayan söylemeden sağlam lottan düşülen ham maddelerin (malzemeler), işe verilmiş uygunsuz lotu istasyonda duruyorsa. Hatalı parçanın lotu ham madde değildir.
export async function uygunsuzMalzemeUyarilari(db: Db, g: { uretimEmriId: number; konumId: number; malzemeler: readonly number[]; parcaninMalzemesi: number | null }): Promise<string[]> {
  if (g.malzemeler.length === 0 || !(await operatorUyarisiAcik(db, 'uygunsuz-malzeme'))) return [];
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const kartlar = (await sorgular.uygunsuzMalzemeliKartlar(db, { emirler, konumId: g.konumId, malzemeIdler: g.malzemeler }))
    .filter((k) => k.uretimLotNo === null || (!karantinaLotuMu(k.uretimLotNo) && !hurdaLotuMu(k.uretimLotNo)));
  const iletiler: string[] = [];
  for (const malzemeId of new Set(kartlar.map((k) => k.malzemeId))) {
    const buradaki = kartlar.filter((k) => k.malzemeId === malzemeId), adlar = await lotAdlari(db, buradaki);
    iletiler.push(uygunsuzMalzemeIletisi(buradaki.map((k, i) => ({ ad: adlar[i]!, red: k.red, bekleyen: k.bekleyen })), malzemeId === g.parcaninMalzemesi));
  }
  return iletiler;
}
// Adımın bir adetlik girdisi istasyondan beklenmiyor: elle verilen karşılıyor.
export const birAdetElleVerildi = (bilgi: AdimBilgisi, malzemeId: number, v: ElleVerilen | undefined): boolean => {
  const birAdet = bilgi.girdiler.filter((x) => x.malzemeNo === malzemeId).reduce((t, x) => t + adetMiktari(1000n, x.miktar), 0n);
  return birAdet > 0n && istasyondanBeklenen(birAdet, v) <= 0n;
};
async function girdiStokUyarisi(db: Db, g: { uretimEmriId: number; isEmriId: number | null; istasyonId: number; stokYok?: boolean }): Promise<string | null> {
  if (g.isEmriId === null) return null;
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return null;
  const urun = await malzemeOzeti(db, emir.malzemeNo);
  if (!urun || (urun.tur !== 'mamul' && urun.tur !== 'yarimamul')) return null;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return null;
  if (bilgi.tasinan === null && bilgi.girdiler.length === 0) {
    return g.stokYok === true ? null : gorunurUyari(db, 'rotada-girdi-yok', `OP ${String(bilgi.opNo)}: rotada girdi tanımlı değil; sayım stoktan malzeme düşmez. Reçete ve Rota'da ilk adıma girdi ekleyin.`);
  }
  const kartlar = await malzemeOzetleri(db, [...new Set(bilgi.girdiler.map((x) => x.malzemeNo))]);
  const konumId = (await sorgular.istasyonKonumu(db, g.istasyonId)) ?? 0;
  const elle = await elleVerilenleriOku(db, [g.uretimEmriId]);
  const yok: string[] = [];
  const teslimsiz: string[] = [];
  for (const m of new Set(bilgi.girdiler.map((x) => x.malzemeNo))) {
    const kart = kartlar.get(m);
    if (!stoklanirMi(kart?.tur ?? '')) continue;
    if (birAdetElleVerildi(bilgi, m, elle.girdi(g.uretimEmriId, m))) continue;
    const kollar = await emrinBirlesmisKollari(db, g.uretimEmriId);
    const kaynaklar = (await emreDusenKaynaklar(db, [{ malzemeId: m, statuId: null, emirler: [g.uretimEmriId, ...kollar], kaynaklar: await uretimGirdiKaynaklari(db, m, null, konumId, g.uretimEmriId, false, false, kollar) }]))[0]!;
    const ad = kart?.kod ?? kart?.ad ?? `#${String(m)}`;
    if (kaynaklar.every((k) => binde(k.serbest) <= 0n)) yok.push(ad);
    else if (!kaynaklar.some((k) => k.konumId === konumId && binde(k.serbest) > 0n)) teslimsiz.push(ad);
  }
  // 562 2 b: istasyona teslim edilmemiş girdi depodan düşülmez; kart 3340: sayım yazılmaz (4390: terminal satırı Uyarır iken istasyonda
  // eksiye düşer). Operatör bunu başlatmada ve sayımda görür.
  const eksiye = yok.length + teslimsiz.length > 0 && await malzemeYokkenYazilir(db);
  const uyarilar = [
    ...(await tasinanTeslimUyarisi(db, emir.malzemeNo, bilgi, g.uretimEmriId, g.isEmriId, konumId)),
    ...(yok.length === 0 || !(await operatorUyarisiAcik(db, 'girdi-stokta-yok')) ? [] : [`OP ${String(bilgi.opNo)}: girdi stokta yok (${yok.join(', ')}); ${eksiye ? 'malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer' : 'malzeme istasyona gelmeden sayım yazılmaz'}. Malzemeyi istasyona teslim ettirin.`]),
    ...(teslimsiz.length === 0 || !(await operatorUyarisiAcik(db, 'girdi-teslim')) ? [] : [`OP ${String(bilgi.opNo)}: girdi istasyona teslim edilmedi (${teslimsiz.join(', ')}); sayım depodan düşmez; ${eksiye ? 'teslim alınmadan sayılırsa istasyonda eksiye düşer' : 'teslim alınmadan sayım yazılmaz'}. Malzemeyi teslim alın.`]),
  ];
  return uyarilar.length === 0 ? null : uyarilar.join(' ');
}
// İş 558: önceki adımın parçası K2 ve 562 gereği yalnız bu istasyondan alınır. Teslim edilmemişse sayım
// yazılmaz (kart 3340); operatör başlatmada ve sayımda görür.
async function tasinanTeslimUyarisi(
  db: Db, malzemeNo: number, bilgi: AdimBilgisi, uretimEmriId: number, isEmriId: number | null, konumId: number,
): Promise<string[]> {
  const dalli = await dalliTasima(db, malzemeNo, bilgi, uretimEmriId);
  let gelenler: GelenParca[] = dalli?.gelenler ?? [];
  if (dalli === null) {
    const { oncekiOpNo, tasinan, cikti } = await adimTasinani(db, malzemeNo, bilgi, uretimEmriId);
    if (oncekiOpNo === null || tasinan === null) return [];
    const statuId = tasinanStatusu === null || (await cikti(oncekiOpNo)) !== null ? null : await tasinanStatusu(db, { malzemeNo, opNo: oncekiOpNo, uretimEmriId });
    if (statuId === 'acilmamis') return [];
    gelenler = [{ opNo: oncekiOpNo, malzemeId: tasinan.malzemeNo, statuId, miktar: tasinan.miktar }];
  }
  const uyarilar: string[] = [];
  if (!(await operatorUyarisiAcik(db, 'parca-teslim'))) return uyarilar;
  const elle = await elleVerilenleriOku(db, [uretimEmriId]);
  for (const p of gelenler) {
    const kart = await malzemeOzeti(db, p.malzemeId);
    if (!stoklanirMi(kart?.tur ?? '')) continue;
    if (istasyondanBeklenen(adetMiktari(1000n, p.miktar), elle.tasinan(uretimEmriId, p.malzemeId, p.statuId)) <= 0n) continue;
    const kollar = await adimParcasininEmirleri(db, uretimEmriId, isEmriId);
    const kaynaklar = await uretimGirdiKaynaklari(db, p.malzemeId, p.statuId, konumId, uretimEmriId, false, true, kollar);
    if (await emreDusenToplam(db, p.malzemeId, p.statuId, uretimEmriId, kollar, kaynaklar.filter((k) => k.konumId === konumId)) > 0n) continue;
    if (await akisAraAlanindaki(db, p.malzemeId, p.statuId, uretimEmriId, isEmriId, konumId) > 0n) continue;
    if ((await ortuluParcalar(db, [p.malzemeId]))({ malzemeId: p.malzemeId, konumId, statuId: p.statuId }, [uretimEmriId, ...kollar], 0n) > 0n) continue;
    // Önceki adım henüz parça çıkarmadıysa söylenecek bir şey yoktur: parça başka yerde durmalı, statülüde emre ayrılmış olmalı.
    const baskaYerde = (await uretimGirdiKaynaklari(db, p.malzemeId, p.statuId, konumId, uretimEmriId, true, false, kollar)).some((k) => binde(k.serbest) > 0n);
    if (!baskaYerde || (p.statuId !== null && ((await acikRezerveler(db, p.malzemeId, p.statuId)).get(uretimEmriId) ?? 0n) <= 0n)) continue;
    uyarilar.push(`OP ${String(bilgi.opNo)}: OP ${String(p.opNo)} parçası (${kart?.kod ?? kart?.ad ?? `#${String(p.malzemeId)}`}) bu istasyona teslim edilmedi; teslim alınmadan ${p.miras !== undefined ? 'sayılırsa stokta kalabilir' : await malzemeYokkenYazilir(db) ? 'sayılırsa istasyonda eksiye düşer' : 'sayım yazılmaz'}. Parçayı teslim alın.`);
  }
  return uyarilar;
}
