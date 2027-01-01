// Sağlam sayımın stoğa yansıması, SmartES açılış devri.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  type ParcaninAdimi,
  emrinBirlesmisKollari,
  isEmriOzeti,
  uretimEmriOzeti,
} from '../../uretim-emirleri/disari.ts';
import { serbestGiren } from '../gecen-karar-kurallar.ts';
import { kendiKararini } from '../red-paylari-kurallar.ts';
import {
  LOT_PARCASI_YERINDE_DEGIL,
  ayrilanEngeli,
  binde,
  bindenMetin,
  gkkBekleyenDonusEngeli,
  oncesiStoksuz,
  parcaninHammaddesi,
  sayimArtisPlani,
  sayimAzalisPlani,
  type UretimAdimPlani,
} from '../kurallar.ts';
import { eksiKapandiysaAdetYaz, kapananLotStogunuTasi } from './uretim-lotu.ts';
import * as sorgular from '../sorgular.ts';
import { fazlaGirisleriKaldir } from './donen-fazla.ts';
import { azalaninHurdasiniDus } from './donen-hurda.ts';
import {
  donenAilesiniKilitle,
  donenParcayiAl,
  type DonenSayimi,
  oncekiHaller,
  otekiSonAdimlarinSaglami,
  sayimaCevir,
  sayimdanGeriCevir,
} from './donen-parca.ts';
import { sayilanReddiniYaz } from './ayrilan-reddi.ts';
import { ayrilanlarinEksisiniKapat, hurdaninEksisiniKapat, ilerleyinceEksiyiKapat, sayilanlaGidisEksisiniKapat } from './eksi-kapat.ts';
import { oncekiKararUyarilari } from './girdi-uyarisi.ts';
import { azaltmadaDonenler } from './donen-girdi.ts';
import { donenleriGeriTasi, sartlisiniAyir, urunHalleri } from './izlenmeyen-urun.ts';
import { geriDonenAyirmayiSinirla } from './verilen.ts';
import { elleZinciri, sayilincaGidisEksisiniKapat } from './elle-payi.ts';
import { bakiyeDegistir, hareket, korumali, uretimPartisi } from './ortak.ts';
import { istasyonKonumuBul } from './teslim.ts';
import {
  adimBilgisi,
  adimPlaniKur,
  adimStatusu,
  dalliTasima,
  emrindekiKarsiligi,
  oncekiSayilan,
} from './adim-plani.ts';
import { azalanGirisSatirlari } from './azalis-kalitesi.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { kararKabulleri, uretimAdiminiGeriAl, uretimAdiminiYaz } from './adim-yazimi.ts';
import { ondenGelenKusur } from './bas-operasyon.ts';
import { artanPayiGecir } from './emir-kapanisi.ts';
import { adimParcasininEmirleri } from './uretim-hazirligi.ts';
import {
  hatalininAdimi,
  type HurdaDuzeltmesi,
  donenHurdasi,
  hurdayiYaz,
  hurdayiYerineKoy,
  kabulEksisiniKapat,
  kabulunPayiniYaz,
  kararBorclari,
  kararEksisiniKapat,
} from './hurda-yansimasi.ts';
import { kusurluGecisiYaz, sirasizinKalitesiniYaz, sirasizinSatirlariniKilitle } from './kusurlu-gecis.ts';
import { enAzi, kararsiz } from './miras.ts';
import { besledigiEmreAyir, karsiliksiziDus, SAYIMI_AZALDI, ustIstekiKirmizilar } from './rezerve.ts';
import { verileniGeriAl } from './alt-parca.ts';
import { uretimGirisiniDus } from './statu-cevirme.ts';
import { ilkParcaKaydi, olcumKaydi, tutmaHareketiniYaz } from './tutan.ts';
import { alinanKararlariniYaz } from './ust-ise-karar.ts';
import { sayilaniReddeden, sayimdaRedineYetistir, urunHesabi } from './urun-hesabi.ts';
import {
  type HurdaYansimasi,
  type KararBorclari,
  type KararBorcu,
  type SayimKarti,
  type DonenParca,
  type UretimYazimi,
  geriAlmaAdaylari,
  kararOpu,
  kartOnce,
  sayimKarti,
} from './yazim-tipleri.ts';

export interface UretimSayimiYansimasi {
  uretimEmriId: number; isEmriId: number | null; istasyonId: number; kisiId: number; fark: string; kaliteDurumu?: KaliteDurumu;
  // Bekleten sınır dışı ölçüm ayırmasıysa kimliği; yoksa adımın ilk parça kararıdır.
  ayirmaId?: number;
  refakatPartisiId?: number | null;
  kartSistemden?: true;
  // 4514 b: uretim-emirleri adımın stoğa yansıyanını sınırladıysa yazılacak fark ve adımın bu olaydan önce yansıyanı (adet). Varsa fark
  // ve sayımdan okunan önceki yerine bunlar kullanılır: (a) adım planının tamamı (sarf, çevirme, giriş) ve (b) yeni giriş aynı miktarı alır.
  stokFarki?: string; stokOncesi?: string;
  yalnizKendiLotu?: true;
  kaliteKarariLotu?: true;
  parcaninAdimi?: ParcaninAdimi;
  // 4883: anlamı SaglamSayimOlayi'ndaki gibidir.
  ayrilanDurdurmaz?: true;
  olcumleAyrilan?: true;
}
// Kararın sayımında kararı verilen parçanın kendisi düşer: bölünmüş işte lotun sağlamı öteki partiye ayrılmış görünür, sayım lotun kırmızısını alırdı.
// Bulunamadıysa ya da kendisi kırmızı kaldıysa bugünkü seçim sürer.
async function kararinParcasi(db: Db, konumId: number | null, plan: UretimAdimPlani, adim: { uretimEmriId: number; isEmriId: number }): Promise<{ donenler?: DonenParca[] }> {
  const c = plan.cevirme, kalemler = [...plan.sarflar.map((s) => ({ ...s, kaynak: s.statuId })), ...(c === null ? [] : [{ ...c, kaynak: c.kaynakStatuId }])];
  if (konumId === null) return {};
  const gelenler = (await sorgular.islemdeGelenler(db, konumId)).map((x) => ({ ...x, miktar: binde(x.miktar) }));
  const donenler: DonenParca[] = [], bakilan = new Set<string>();
  for (const k of kalemler) {
    const kendi = (x: { malzemeId: number; statuId: number | null }): boolean => x.malzemeId === k.malzemeId && x.statuId === k.kaynak, anahtar = `${String(k.malzemeId)}:${String(k.kaynak)}`;
    if (bakilan.has(anahtar)) continue;
    bakilan.add(anahtar);
    const gelen = gelenler.filter(kendi), adaylar = gelen.length > 0 ? gelen.filter((x) => kullanilir(x.kaliteDurumu)) : await reddedilmemisParca(db, konumId, k.malzemeId, k.kaynak, adim);
    if (adaylar.reduce((t, x) => t + x.miktar, 0n) >= k.miktar) donenler.push(...adaylar);
  }
  return donenler.length === 0 ? {} : { donenler };
}
const kullanilir = (k: KaliteDurumu): boolean => k === 'serbest' || k === 'sartli';
// Parça ayrı lota geçmemişse defterde izi yoktur. Kararı reddini kaldırmadıysa lotun kırmızısı parça ayrıldıktan sonra reddedilen ötekiler ya
// da başka nedenle kırmızı olanlardır; kendisi lotun kırmızı olmayan kısmındadır.
async function reddedilmemisParca(db: Db, konumId: number, malzemeId: number, statuId: number | null, adim: { uretimEmriId: number; isEmriId: number }): Promise<DonenParca[]> {
  const redler = (await sorgular.lotReddiKalanlari(db, konumId, [malzemeId], [adim.uretimEmriId, ...await adimParcasininEmirleri(db, adim.uretimEmriId, adim.isEmriId)])).filter((r) => r.statuId === statuId);
  const partiler = [...new Set(redler.flatMap((r) => r.partiId ?? []))], sonuc: DonenParca[] = [];
  for (const partiId of partiler) {
    for (const b of await sorgular.lotBakiyeleri(db, partiId)) {
      const kaliteDurumu = b.kaliteDurumu as KaliteDurumu;
      if (b.konumId === konumId && b.statuId === statuId && kullanilir(kaliteDurumu) && binde(b.miktar) > 0n) sonuc.push({ malzemeId, statuId, partiId, kaliteDurumu, miktar: binde(b.miktar) });
    }
  }
  return sonuc;
}
// Döner: sayım cevabına giden uyarı (yoksa null); sayım hiçbir uyarıda durmaz.
export async function uretimSayimiYansit(db: Db, g: UretimSayimiYansimasi): Promise<{ uyari: string | null }> {
  const yok = { uyari: null };
  const fark = binde(g.stokFarki ?? g.fark);
  if (fark === 0n) return yok;
  // 4514 b: sayımsız uzlaştırma (sayım farkı 0) adımın son kartına yazar; kart kapanmışsa önceki adımın sayımı reddedilmesin diye
  // kartsız sayım gibi emrin partisine düşer.
  const sayilan = binde(g.fark) === 0n
    ? await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId).catch(() => sayimKarti(db, g.uretimEmriId, null))
    : await sayimKarti(db, g.uretimEmriId, g.refakatPartisiId, g.kaliteKarariLotu === true, binde(g.fark) > 0n);
  const baslatma = g.isEmriId === null ? [] : await sorgular.baslatmaPartileri(db, g.isEmriId);
  const kart: SayimKarti = {
    ...sayilan, baslatma: baslatma.map((p) => p.id), baslatmadaOkutulan: baslatma.filter((p) => p.okutuldu).map((p) => p.id), ...(g.kartSistemden === true ? { sistemden: true as const } : {}),
    ...(g.yalnizKendiLotu === true && sayilan.id !== null && fark < 0n ? { yalniz: true as const } : {}),
  };
  const kalite: KaliteDurumu = g.kaliteDurumu ?? 'serbest';
  const bekletenKarar = kalite !== 'karar_bekliyor' ? null : g.ayirmaId === undefined ? ilkParcaKaydi(g.uretimEmriId, g.isEmriId) : olcumKaydi(g.ayirmaId);
  const emir = await emirOzeti(db, g.uretimEmriId);
  if (!emir) throw dogrulama('Üretim emri bulunamadı.', 'uretimEmriId');
  // Adımsız eski emrin kartı yok; mamul ve yarı mamul dışı kart stoğa üretimle girmez (üretim girişiyle aynı kural).
  if (emir.malzemeNo === null) return yok;
  const malzemeId = emir.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return yok;
  const adim = g.isEmriId === null ? null : await isEmriOzeti(db, g.isEmriId);
  // Kabulde sayım kalite adımınındır, parçanın geçtiği adım hatalı adımdır: plan, statü ve yer ondan okunur; hareket sayımın emrinde kalır.
  const parca = g.parcaninAdimi;
  const parcaEmri = parca?.uretimEmriId ?? g.uretimEmriId;
  const gecilen = parca === undefined ? adim : await isEmriOzeti(db, parca.isEmriId);
  const statuId = gecilen === null || adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: malzemeId, opNo: gecilen.opNo, uretimEmriId: parcaEmri });
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const aciklama = `${sorgular.URETIM_SAYIMI}${emir.emirNo}${adim ? ` · OP ${String(adim.opNo)}` : ''}${kararOpu(parca, gecilen?.opNo)}`;
  const okunan = g.isEmriId === null ? null : await adimBilgisi(db, parca?.isEmriId ?? g.isEmriId);
  const bilgi = okunan !== null && parca?.sonAdim === true ? { ...okunan, sonAdim: true } : okunan;
  // 4641 D3 (Risk D3 koşul 1-2): hatalı parçanın kalite ve rework adımının sağlam sayımı parçanın hâlini değiştirmez; artış da geri alma
  // da hareket yazmaz. Hurda sayımı (hurdaSayimiYansit) bugünkü gibi düşer. Kabulde tekrar adımı kalkar: parçayı hatalı adımdan geçiren
  // tek sayım kalite kararınınkidir, o yansır.
  if (bilgi?.zincirDisi === true) return yok;
  if (fark < 0n && bilgi?.sonAdim === true && parca === undefined) await verileniGeriAl(db, g.kisiId, { uretimEmriId: g.uretimEmriId, malzemeId, konumId, azalan: -fark });
  // 4514 b: sınırlı yansımada önceki, stoğa yansıyandır (artıda olaydan önceki, ekside sonraki; oncekiSayilan ile aynı anlam).
  // Kabulde önceki, hatalı adımın kendi sağlamıdır; kolda parça ayrı sayılır (kolun tekrar adımı gibi sıfırdan).
  const onceki = g.isEmriId === null || parcaEmri !== g.uretimEmriId ? 0n
    : parca !== undefined ? await oncekiSayilan(db, parcaEmri, parca.isEmriId, 'saglam', 0n)
    : g.stokOncesi !== undefined ? binde(g.stokOncesi) + (fark < 0n ? fark : 0n)
    : await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', fark);
  const sinir = g.stokFarki === undefined ? null : { once: onceki, sayimli: g.ayrilanDurdurmaz !== true };
  // Dallı kolda parça üst emirden gelir: plan kolun aynı adımından kurulur, elle verilenle açıklanan eksik orada bilinir (mirastaKabulEdilen).
  const kolunki = bilgi === null || parcaEmri === g.uretimEmriId || bilgi.onculOpNolari === null ? null : await emrindekiKarsiligi(db, g.uretimEmriId, bilgi);
  const azalaninAyirmasi = (): Promise<void> => karsiliksiziDus(db, g.kisiId, emir.besledigiEmirId, { malzemeId, konumId, miktar: -fark }, SAYIMI_AZALDI);
  const plan = bilgi === null ? null : await adimPlaniKur(db, kolunki?.uretimEmriId ?? parcaEmri, malzemeId, statuId, kolunki ?? bilgi, fark > 0n ? fark : -fark, onceki);
  if (plan !== null) {
    const y: UretimYazimi = { uretimEmriId: g.uretimEmriId, kisiId: g.kisiId, konumId, malzemeId, aciklama, kalite, ...(bekletenKarar === null ? {} : { bekletenKarar }), isEmriId: g.isEmriId, kart, uyarilar: new Set(), lotsuzDusen: new Set(), girisler: [], ...(g.isEmriId === null ? {} : { reddeden: () => sayilaniReddeden(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId! }) }), ...(parca === undefined ? {} : { parcaninAdimi: parca }), ...(g.olcumleAyrilan === true ? { olcumleAyrilan: true as const } : {}) };
    const z = bilgi === null ? null : await elleZinciri(db, g.uretimEmriId, malzemeId, parca === undefined ? bilgi : await emrindekiKarsiligi(db, g.uretimEmriId, bilgi));
    await korumali(async () => {
      if (fark > 0n) {
        if (g.isEmriId !== null && parca === undefined) await sirasizinSatirlariniKilitle(db, { uretimEmriId: g.uretimEmriId, konumId, hamlar: plan.sarflar.filter((x) => x.statuId === null && x.tasinan !== true).map((x) => x.malzemeId) });
        const ondenGelen = bilgi === null || g.isEmriId === null ? null : await ondenGelenKusur(db, bilgi, plan, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kalite, fark, sinir });
        const hesap = bilgi === null || g.isEmriId === null || parca !== undefined ? null : await urunHesabi(db, bilgi, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kalite, fark, sinir });
        await uretimAdiminiYaz(db, { ...y, ondenGelen, hesaptan: hesap?.kusur ?? null, ...(parca === undefined ? {} : await kararinParcasi(db, konumId, plan, { uretimEmriId: parcaEmri, isEmriId: parca.isEmriId })) }, plan, z);
        for (const ileti of hesap === null ? [] : await sayimdaRedineYetistir(db, hesap, g.kisiId)) y.uyarilar!.add(ileti);
        await sayilincaGidisEksisiniKapat(db, z, { kisiId: g.kisiId, urunNo: malzemeId, konumId, aciklama });
        return;
      }
      const ham = bilgi !== null && parca === undefined && oncesiStoksuz(bilgi) ? parcaninHammaddesi(plan) : undefined;
      const azaltmaDonusu = await azaltmadaDonenler(db, g, ham && { malzemeId: ham.malzemeId, adet: -fark, miktar: ham.miktar }), donen = azaltmaDonusu === undefined ? {} : { azaltmaDonusu };
      await geriDonenAyirmayiSinirla(db, g.uretimEmriId, async () => {
        const hurda: HurdaYansimasi = { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, istasyonId: g.istasyonId, kisiId: g.kisiId, fark: '0' };
        // Hatalı parçanın döndüğü adımda hurdanın yeri toplamdan bulunmuştur (reworkHurdalariniYerlestir); ikinci kez taşınmaz.
        const dondugu = parca === undefined && g.isEmriId !== null && bilgi !== null && await hatalininAdimi(db, g.isEmriId, bilgi) !== null;
        const duzeltme = parca === undefined && !dondugu ? await hurdayiYerineKoy(db, hurda, -fark, donen) : null;
        // İlk adımın girdisi hammaddedir: hatalının parçası önceki adımdan gelmediği için dönen, kararın payı değildir.
        const gelenVar = plan.cevirme?.tasinan === true || plan.sarflar.some((x) => x.tasinan === true);
        const kararlar: KararBorclari = parca !== undefined || g.isEmriId === null || bilgi === null || !gelenVar ? { adet: 0n, bekleyen: 0n, borclar: [] }
          : await kararBorclari(db, { ...hurda, isEmriId: g.isEmriId }, { opNo: bilgi.opNo, isEmriId: g.isEmriId, saglam: onceki, azalan: -fark });
        const { adet: borcAdedi, borclar } = kararlar;
        const kabuller = borclar.length === 0 || bilgi === null ? kararsiz : await kararKabulleri(db, y, plan, borclar, { opNo: bilgi.opNo, isEmriId: g.isEmriId, saglam: onceki, azalan: -fark });
        const kararDuzeltmeleri: { b: KararBorcu; adet: bigint; duzeltme: HurdaDuzeltmesi }[] = [];
        let kalanBorc = duzeltme === null ? borcAdedi : 0n;
        for (const b of borclar) {
          const adet = b.hurda < kalanBorc ? b.hurda : kalanBorc;
          const yerine = adet > 0n ? await hurdayiYerineKoy(db, b.sayim, adet, { karar: { birakan: g.uretimEmriId, eksi: false } }) : null;
          if (yerine !== null) { kararDuzeltmeleri.push({ b, adet, duzeltme: yerine }); kalanBorc -= adet; }
        }
        const kendiLotu = duzeltme === null || kart.yalniz === true ? {} : { kart: { ...kart, partiler: [...duzeltme.partiler, ...kart.partiler], once: [...duzeltme.partiler, ...(kart.once ?? kart.partiler)] } };
        const gelenler = await uretimAdiminiGeriAl(db, { ...y, ...kendiLotu, ...donen }, plan, z, { adet: -fark, kalan: onceki, durdurmaz: g.ayrilanDurdurmaz === true }, kararlar, kabuller);
        for (const [m, eksik] of duzeltme?.eksikler ?? []) {
          const gelen = gelenler.get(m) ?? 0n;
          if (gelen > 0n) duzeltme!.miktarlar.set(m, (duzeltme!.miktarlar.get(m) ?? 0n) + (gelen < eksik ? gelen : eksik));
        }
        if (duzeltme !== null && duzeltme.miktarlar.size > 0) {
          const azalan = -fark, sayilan = await oncekiSayilan(db, g.uretimEmriId, g.isEmriId!, 'hurda', 0n);
          // Yerine konan kadarı düşer: varsa eksiği hurda girilirken bildirilmiştir, azaltmada yinelenmez.
          await hurdayiYaz(db, { ...hurda, fark: bindenMetin(sayilan < azalan ? sayilan : azalan) }, { ...duzeltme, asama: 'yaz' });
        }
        // 5764: önceki operasyonun çıkışından eksiye yazılmış hurda, dönen parçadır (kararı ne olursa olsun): oradan yeniden düşer.
        if (parca === undefined && !dondugu && g.isEmriId !== null) {
          const yerine = await hurdayiYerineKoy(db, hurda, -fark, { karar: { birakan: g.uretimEmriId, eksi: true } });
          if (yerine !== null) await hurdayiYaz(db, { ...hurda, fark: bindenMetin(enAzi(await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'hurda', 0n), -fark)) }, { ...yerine, asama: 'yaz', yeniden: 'acildi' });
        }
        for (const [m, borc] of kabuller.borc) gelenler.set(m, enAzi(gelenler.get(m) ?? 0n, borc));
        for (const { b, adet, duzeltme: k } of kararDuzeltmeleri) {
          for (const [m, eksik] of k.eksikler) {
            const gelen = gelenler.get(m) ?? 0n, pay = gelen < eksik ? gelen : eksik;
            k.eksikler.set(m, pay);
            gelenler.set(m, gelen - pay);
          }
          await hurdayiYaz(db, { ...b.sayim, fark: bindenMetin(adet) }, { ...k, asama: 'yaz' });
        }
        for (const b of borclar) kalanBorc -= await kabulunPayiniYaz(db, { ...y, lotsuzDusen: y.lotsuzDusen! }, b, statuId, kalanBorc, gelenler);
        for (const b of borclar) {
          await kararEksisiniKapat(db, b, kalanBorc, g.uretimEmriId);
          await kabulEksisiniKapat(db, y, b, kalanBorc, statuId);
        }
        await kapananLotStogunuTasi(db, g.kisiId, g.uretimEmriId);
      });
      await artanPayiGecir(db, g);
      await eksiKapandiysaAdetYaz(db, g.uretimEmriId);
    });
    if (fark > 0n && bilgi?.sonAdim === true) await besledigiEmreAyir(db, g.kisiId, emir.besledigiEmirId, malzemeId, serbestGiren(y.girisler!));
    if (bilgi?.sonAdim === true) await azalaninAyirmasi();
    for (const kart of y.lotsuzDusen!) await ilerleyinceEksiyiKapat(db, g.kisiId, g.uretimEmriId, kart);
    // 5619: sayılmadan fasona giden parça istasyonda lotsuz eksi bırakır; sayım parçayı üretim lotuna yazdığından eksi kendiliğinden kapanmaz.
    if (fark > 0n && statuId !== null) await sayilanlaGidisEksisiniKapat(db, g.kisiId, g.uretimEmriId, { konumId, statuId });
    if (fark > 0n && statuId !== null) await hurdaninEksisiniKapat(db, g.kisiId, g.uretimEmriId, statuId);
    if (fark > 0n && statuId !== null) await ayrilanlarinEksisiniKapat(db, g.kisiId, g.uretimEmriId);
    if (fark > 0n) for (const ileti of [...await korumali(() => kusurluGecisiYaz(db, g)), ...await ustIstekiKirmizilar(db)]) y.uyarilar!.add(ileti);
    if (fark > 0n) for (const ileti of await korumali(() => sayilanReddiniYaz(db, g.kisiId, g.uretimEmriId, statuId))) y.uyarilar!.add(ileti);
    await korumali(() => alinanKararlariniYaz(db, g));
    if (fark > 0n) await korumali(() => sirasizinKalitesiniYaz(db, g));
    return { uyari: y.uyarilar!.size === 0 ? null : [...y.uyarilar!].join(' ') };
  }
  // 5235: önce hurda, sonra sağlamın düzeltmesi girildiyse sağlamdan çıkan parça zaten hurdadır; hurdanın düşmemiş payı şimdi düşer.
  const hurdasiniDus = async (): Promise<bigint> => {
    if (fark >= 0n || g.isEmriId === null || bilgi === null || parca !== undefined) return 0n;
    return korumali(() => azalaninHurdasiniDus(db, donenHurdasi(g.isEmriId!, malzemeId, konumId, statuId, emir.emirNo, bilgi.opNo, g), -fark));
  };
  // Girdisiz rotada ara adım ürün girmez: emrin ürünü rotanın sonunda çıkar; yoksa her adımın sayımı mamulü yeniden ekler.
  if (bilgi !== null && !bilgi.sonAdim) {
    await hurdasiniDus();
    return yok;
  }
  // 4335: üste birleşmiş kolun dönüşü (kolun partisinde) üstün son adımında alınır; geri alma ve azalış onu da görür.
  const emirler = [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)];
  const donen: DonenSayimi = { malzemeId, konumId, uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, bekletenKarar, statuId, kalite, aciklama, emirler, onceki: fark > 0n ? onceki : onceki - fark };
  if (bilgi?.sonAdim === true) {
    await donenAilesiniKilitle(db, emirler);
    if (g.isEmriId !== null) donen.onceki += await otekiSonAdimlarinSaglami(db, g.uretimEmriId, parca?.isEmriId ?? g.isEmriId);
  }
  const { girisler: hallere, kusur } = fark > 0n && g.isEmriId !== null && bilgi?.sonAdim === true && parca === undefined
    ? await urunHalleri(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, kalite, fark, sinir })
    : { girisler: [{ kalite, miktar: fark, ek: '' }], kusur: { bekleyen: 0n, red: 0n } };
  const girisler = fark > 0n && gecilen !== null && bilgi?.sonAdim === true ? await sartlisiniAyir(db, donen, parca?.isEmriId ?? gecilen.id, hallere) : hallere;
  const azaldi = fark < 0n && bilgi?.sonAdim === true && parca === undefined;
  const kendiGirisi = async (): Promise<bigint> => (azaldi ? binde(await sorgular.sayimGirisleri(db, malzemeId, emirler)) : 0n);
  const oncekiGiris = await kendiGirisi();
  await korumali(async () => {
    const istasyonda = async () => kartOnce(await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, emirler), kart);
    let bakiyeler = await istasyonda();
    if (fark > 0n) {
      if (bilgi?.sonAdim === true) {
        const bekleyen = binde(await sorgular.emrinKararBekleyeni(db, malzemeId, [g.uretimEmriId, ...await emrinBirlesmisKollari(db, g.uretimEmriId)]));
        if (bekleyen > 0n) throw cakisma(gkkBekleyenDonusEngeli(bekleyen));
      }
      let islenen = 0n;
      for (const x of girisler) {
        if (islenen > 0n) bakiyeler = await istasyonda();
        const plan = sayimArtisPlani(x.miktar, statuId, bakiyeler, x.kalite);
        for (const d of plan.donusumler) await sayimaCevir(db, g.kisiId, donen, { malzemeId, konumId, ...d, aciklama, uretimEmriId: g.uretimEmriId });
        // 3871 a: girdisiz rotada son adım önce emrin dönen parçasından düşer (fason dönüşü kabulde); yalnız kalanı yeni giriştir.
        // Adımsız (eski) emrin sayımı bu kurala girmez: fason adımı yoktur.
        const giris = plan.giris - (plan.giris > 0n && bilgi?.sonAdim === true
          ? await donenParcayiAl(db, g.kisiId, { ...donen, kalite: x.kalite, onceki: donen.onceki + islenen }, plan.giris, x.miktar - plan.giris) : 0n);
        if (giris > 0n) {
          const partiId = await uretimPartisi(db, { malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: kart.id, kisiId: g.kisiId });
          const miktar = bindenMetin(giris);
          const hareketId = await sorgular.hareketYaz(db, hareket({
            tur: 'giris', malzemeId, miktar, kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: statuId,
            hedefKaliteDurumu: x.kalite, girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, aciklama: `${aciklama}${x.ek}`,
          }));
          await bakiyeDegistir(db, { malzemeId, konumId, partiId, statuId, kaliteDurumu: x.kalite, fark: giris });
          if (bekletenKarar !== null && kendiKararini({ kalite: x.kalite, aciklama: x.ek })) await tutmaHareketiniYaz(db, { ...bekletenKarar, olay: 'tut', hareketId, kisiId: g.kisiId });
        }
        islenen += x.miktar;
      }
      return;
    }
    // 3888 a: son adımın geri alınan sayımı önce kabulden aldığı fason dönüşünü kabule geri taşır; kalanı eski yoldan düşer.
    const { geri, havuzda } = g.isEmriId !== null && bilgi?.sonAdim === true
      ? await donenleriGeriTasi(db, { isEmriId: g.isEmriId, kisiId: g.kisiId }, donen, -fark) : { geri: 0n, havuzda: false };
    if (geri === -fark) return;
    const duranlar = await azalanGirisSatirlari(db, { uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, konumId, kalite, ...(parca === undefined ? {} : { parcaninAdimi: parca }) }, { malzemeId, statuId }, emirler,
      { adet: -fark - geri, kalan: onceki, durdurmaz: false, istenen: -fark - geri });
    const kalanBakiyeler = geriAlmaAdaylari(duranlar.satirlar, kart);
    // 5231: dönen parça üst işin ya da işin kartsız lotundadır; yeni giriş sayımın lotundan düşer.
    if (havuzda) {
      const girisliler = await sorgular.sayimGirisliPartiler(db, malzemeId, emirler);
      kalanBakiyeler.sort((a, b) => Number(girisliler.includes(b.partiId)) - Number(girisliler.includes(a.partiId)));
    }
    const plan = sayimAzalisPlani(-fark - geri, statuId, kalanBakiyeler, await sorgular.netStatuDonusumleri(db, konumId, malzemeId, emirler, statuId), kalite, duranlar.kalite?.tavanlar);
    if (plan === null) {
      if (duranlar.kalite?.engel != null) throw dogrulama(ayrilanEngeli(bilgi?.opNo ?? null, duranlar.kalite.engel), 'saglamAdet');
      if (kart.yalniz === true) throw cakisma(LOT_PARCASI_YERINDE_DEGIL);
      // 5423: üst işin lotundaki parça partinin teslim toplamında görünmez; yanlış adet söylenmez.
      const edilen = binde(await sorgular.konumdanTeslimEdilen(db, konumId, g.uretimEmriId));
      throw dogrulama(`${edilen > 0n ? `${bindenMetin(edilen)} adet teslim edildi` : 'Sayılan parçanın bir bölümü bu istasyondan ayrıldı'}; sayı bunun altına düşürülemez.`, 'saglamAdet');
    }
    // 5420: önceki statüsüne dönen parça sayımdan önceki kalitesine de döner.
    for (const d of plan.donusumler) {
      const { haller, kalan } = await oncekiHaller(db, donen, { partiId: d.partiId, statuId: d.kaynakStatuId, kalite: d.kaynakKalite }, d.miktar, (x) => x === d.hedefStatuId);
      for (const k of [...haller, { kalite: d.hedefKalite, miktar: kalan }]) {
        if (k.miktar > 0n) await sayimdanGeriCevir(db, g.kisiId, donen, { malzemeId, konumId, ...d, hedefKalite: k.kalite, miktar: k.miktar, aciklama, uretimEmriId: g.uretimEmriId });
      }
    }
    for (const x of plan.geriAlinacaklar) await uretimGirisiniDus(db, g.kisiId, { malzemeId, konumId, uretimEmriId: g.uretimEmriId, ...x, aciklama });
  });
  const dusen = await hurdasiniDus();
  if (azaldi) {
    const sonuc = await korumali(async () => fazlaGirisleriKaldir(db, { malzemeId, uretimEmriId: g.uretimEmriId, kisiId: g.kisiId }, -fark - (oncekiGiris - await kendiGirisi()) - dusen));
    await azalaninAyirmasi();
    return sonuc;
  }
  if (fark > 0n && bilgi?.sonAdim === true) await besledigiEmreAyir(db, g.kisiId, emir.besledigiEmirId, malzemeId, serbestGiren(girisler));
  const uyarilar = await oncekiKararUyarilari(db, fark, kusur);
  return uyarilar.length === 0 ? yok : { uyari: uyarilar.join(' ') };
}
// 4531 D3c2: SmartES emrinin açılış devri. Ara adımın senkron açılışından önce üretilip ardılına geçmemiş parçası (adet: öncülün tabanı
// eksi bu adımın tabanı) stokta yoktur; bu adımın SmartES sayımı onu tüketemezse sayım yazılmaz (kart 3340). Devir, bu adımın tüketim
// planındaki taşınan kalemi (öncülün çıktısı ya da öncül statüsündeki taşınan malzeme; birim, bölen ve oran plandan) tüketmeden adımın
// istasyonuna giriş yazar. Hammadde (ilk adımın depodan gelen girdisi) ve adımın öteki girdileri devre girmez. Birleşmeli (birden çok
// öncüllü) adımda devir kurulmaz: false. Maliyet ve sarf yoktur; malzeme fişine (Logo) bağlanmaz.
export async function smartesAcilisDevri(db: Db, g: { uretimEmriId: number; isEmriId: number; istasyonId: number; adet: number; kisiId: number }): Promise<boolean> {
  if (g.adet <= 0) return true;
  const emir = await uretimEmriOzeti(db, g.uretimEmriId);
  if (!emir || emir.malzemeNo === null) return true;
  const malzemeId = emir.malzemeNo;
  const o = await malzemeOzeti(db, malzemeId);
  if (!o || (o.tur !== 'mamul' && o.tur !== 'yarimamul')) return true;
  const bilgi = await adimBilgisi(db, g.isEmriId);
  if (bilgi === null) return true;
  const dalli = await dalliTasima(db, malzemeId, bilgi, g.uretimEmriId);
  if (dalli !== null && dalli.kaynak.tur === 'birlesme') return false;
  const statuId = adimStatusu === null ? null : await adimStatusu(db, { malzemeNo: malzemeId, opNo: bilgi.opNo, uretimEmriId: g.uretimEmriId });
  const adet = BigInt(g.adet) * 1000n;
  const plan = await adimPlaniKur(db, g.uretimEmriId, malzemeId, statuId, bilgi, adet, await oncekiSayilan(db, g.uretimEmriId, g.isEmriId, 'saglam', 0n));
  if (plan === null) return true;
  const kalemler = [
    ...plan.sarflar.filter((x) => x.tasinan === true).map((x) => ({ malzemeId: x.malzemeId, statuId: x.statuId, miktar: x.miktar })),
    ...(plan.cevirme?.tasinan === true ? [{ malzemeId: plan.cevirme.malzemeId, statuId: plan.cevirme.kaynakStatuId, miktar: plan.cevirme.miktar }] : []),
  ].filter((x) => x.miktar > 0n);
  if (kalemler.length === 0) return true;
  const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
  const aciklama = `${sorgular.SMARTES_DEVRI} · emir ${emir.emirNo} · OP ${String(bilgi.opNo)}`;
  for (const k of kalemler) {
    const partiId = await uretimPartisi(db, { malzemeId: k.malzemeId, uretimEmriId: g.uretimEmriId, refakatPartisiId: null, kisiId: g.kisiId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: k.malzemeId, miktar: bindenMetin(k.miktar), kisiId: g.kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefStatuId: k.statuId,
      hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, aciklama, malzemeFissiz: true,
    }));
    await bakiyeDegistir(db, { malzemeId: k.malzemeId, konumId, partiId, statuId: k.statuId, kaliteDurumu: 'serbest', fark: k.miktar });
  }
  return true;
}
