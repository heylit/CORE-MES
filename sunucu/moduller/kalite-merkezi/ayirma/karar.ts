import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KmAyirmaKarariCevabi, KmAyirmaKarariGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import { hurdaNedenleriniListele } from '../../durus-nedenleri/disari.ts';
import { ayrilanOnayiniYansit, bekleyeniTutanUygunsuzluklar, OLCUM_KARARI, parcaKalitesiniCevir } from '../../stok/disari.ts';
import { adimGecisi, type AyrilanSatiri, ayrilaniHataliKaydet, ayrilanSatirlari, ayrilaniSonuclandir, isEmriOzeti, olcumAyirmasiOkumasi } from '../../uretim-emirleri/disari.ts';
import { ayrilanNcrAc, uygunsuzlukDurumlari } from '../servis.ts';
import { AYRILAMADI, ayirmaKarariIhlali, lotlaraGoreKes, lotToplamlari } from './kurallar.ts';
import { ayirmayiKilitle, hataliYolu, yerindekiParca } from './servis.ts';
import * as sorgular from './sorgular.ts';

const KAPANACAK_YOK = 'Kapatılacak ayrılmamış parça yok.';
const LOT_SECILMELI = 'Ayrılan parça birden çok lotta; kararın lotu seçilmeli.';
const NEDEN_YOK = 'Hatalı nedeni bulunamadı.';
const ilerlemis = (yerinde: number): string =>
  `Yerinde ${String(yerinde)} parça var; kalanı ilerlemiş. İlerlemiş parçanın hatası bulunduğu adımda yazılır; sonra burada "sağlam" denip karar kapatılır.`;

// Bekleyen parça yerinde yoksa ilerlemiştir ya da uygunsuzluktadır; uygunsuzluktaki, kaydı kapanınca yeniden kararını bekler.
async function yerindeYok(db: Db, uretimEmriId: number, isEmriId: number, yerinde: number): Promise<string> {
  const tutan = await uygunsuzlukDurumlari(db, await bekleyeniTutanUygunsuzluklar(db, uretimEmriId, isEmriId));
  const acik = tutan.filter((u) => u.acik);
  const nolar = (acik.length > 0 ? acik : tutan).map((u) => u.no).join(', ');
  if (acik.length > 0) return `Parça uygunsuzlukta (${nolar}); önce uygunsuzluk kapatılmalı.`;
  return tutan.length > 0 ? `Parça kapanmış uygunsuzlukta (${nolar}) kırmızı kaldı; önce yeni uygunsuzlukla bırakılmalı.` : ilerlemis(yerinde);
}

const yoldaVar = (yolda: number): string => `${String(yolda)} parça yolda; kararı teslim alınınca verilir.`;

const topla = (l: readonly { adet: number }[]): number => l.reduce((t, x) => t + x.adet, 0);
// İlk üretilenden başlanır: önce üretilen önce ilerler.
function ilkler(satirlar: readonly AyrilanSatiri[], adet: number): AyrilanSatiri[] {
  let kalan = adet;
  return satirlar.flatMap((s) => {
    const n = Math.min(kalan, s.adet);
    kalan -= n;
    return n === 0 ? [] : [{ ...s, adet: n }];
  });
}
const kartlar = (satirlar: readonly AyrilanSatiri[]) => lotToplamlari(satirlar.map((x) => ({ ...x, gecmis: false })));

export async function ayirmaKarari(db: Db, kullanici: Kullanici, ayirmaId: number, g: KmAyirmaKarariGovdesi): Promise<KmAyirmaKarariCevabi> {
  const a = await ayirmayiKilitle(db, ayirmaId);
  const satirlar = await ayrilanSatirlari(db, ayirmaId);
  const acik = topla(satirlar);
  const yaz = (k: Omit<sorgular.KararYazisi, 'ayirmaId' | 'kisiId' | 'gerekce'>) => sorgular.kararEkle(db, { ayirmaId, kisiId: kullanici.id, gerekce: g.gerekce ?? null, ...k });
  const cevap = { uyari: null, ncr: null, hedefEmir: null };
  if (g.karar === 'incelendi') {
    if (a.kapandi || (a.neden === null && a.kalan.length === 0)) throw cakisma(KAPANACAK_YOK);
    await yaz({ karar: 'incelendi', adet: null });
    return { ...cevap, karar: 'incelendi', acik };
  }
  if (g.refakatPartisiId === undefined && kartlar(satirlar).length > 1 && (g.karar === 'hatali' || g.adet < acik)) throw dogrulama(LOT_SECILMELI, 'refakatPartisiId');
  const lotun = g.refakatPartisiId === undefined ? satirlar : satirlar.filter((s) => s.refakatPartisiId === g.refakatPartisiId);
  const ihlal = ayirmaKarariIhlali(topla(lotun), g.adet);
  if (ihlal !== null) throw cakisma(ihlal);
  const secilen = ilkler(lotun, g.adet);
  // Ayrılan satırı olan denemenin işi ve makinesi doludur.
  const { uretimEmriId } = a, isEmriId = a.isEmriId!, makineId = a.makineId!;
  const kalite = { uretimEmriId, isEmriId, kisiId: kullanici.id, kartlar: kartlar(secilen), enCok: g.adet };
  if (g.karar === 'saglam') {
    const yerinde = topla((await yerindekiParca(db, a, lotun)).kartlar);
    const cevrilen = await ayrilanOnayiniYansit(db, { ...kalite, ayirmaId, gecis: await adimGecisi(db, uretimEmriId), aciklama: `${OLCUM_KARARI} (balon ${String(a.balonNo)}): kalite sağlam dedi` });
    // Yoldaki parçanın kalitesi çevrilemez; sağlam denseydi teslimden sonra kararı soracak yer kalmazdı. Sonraki adımın kullandığı ise açılır.
    const kullanilan = Math.max(0, topla(lotun) - yerinde - cevrilen.yolda);
    if (cevrilen.yolda > 0 && g.adet - topla(cevrilen.kartlar) > kullanilan) throw cakisma(yoldaVar(cevrilen.yolda));
    await ayrilaniSonuclandir(db, { uretimEmriId, isEmriId, ayirmaId, kisiId: kullanici.id, karar: 'saglam', satirlar: secilen });
    await yaz({ karar: 'saglam', adet: g.adet });
    return { ...cevap, karar: 'saglam', acik: acik - g.adet, uyari: cevrilen.uyari };
  }
  const neden = (await hurdaNedenleriniListele(db, { yalnizAktif: true })).find((n) => n.kod === g.hurdaNedeniKodu);
  if (neden === undefined) throw dogrulama(NEDEN_YOK, 'hurdaNedeniKodu');
  const yerinde = topla((await yerindekiParca(db, a, secilen)).kartlar);
  if (yerinde < g.adet) throw cakisma(await yerindeYok(db, uretimEmriId, isEmriId, yerinde));
  const okuma = await olcumAyirmasiOkumasi(db, isEmriId, makineId, []);
  if (okuma.kapanisTamam) throw cakisma(AYRILAMADI.emirKapandi);
  if (hataliYolu(okuma) === 'hatali') {
    const h = await ayrilaniHataliKaydet(db, kullanici, { uretimEmriId, isEmriId, makineId, ayirmaId, hurdaNedeniKodu: neden.kod, aciklama: g.gerekce ?? null, satirlar: secilen });
    await yaz({ karar: 'hatali', adet: g.adet, hataliKaydiId: h.kayitId });
    return { ...cevap, karar: 'hatali', acik: acik - g.adet, uyari: h.uyari, hedefEmir: h.hedefEmir,
      etiketler: [{ tur: 'hatali-parca', id: h.kayitId, ad: h.karantinaLotu?.lotNo ?? h.hedefEmir.emirNo }] };
  }
  const parca = await parcaKalitesiniCevir(db, { ...kalite, ayirmaId, kaynak: 'karar_bekliyor', hedef: 'red', aciklama: `${OLCUM_KARARI} (balon ${String(a.balonNo)}): kalite reddetti` });
  // Adet kilitten sonra yeniden okunur; bu arada giden parça reddedilmez.
  if (topla(parca.kartlar) < g.adet) throw cakisma(await yerindeYok(db, uretimEmriId, isEmriId, topla(parca.kartlar)));
  await ayrilaniSonuclandir(db, { uretimEmriId, isEmriId, ayirmaId, kisiId: kullanici.id, karar: 'red', satirlar: lotlaraGoreKes(secilen.map((x) => ({ ...x, gecmis: false })), parca.kartlar).map(({ gecmis: _, ...x }) => x) });
  const sira = (await sorgular.kararlar(db, ayirmaId)).length + 1;
  const ncr = await ayrilanNcrAc(db, kullanici, {
    kimlik: `ncr-ayirma-${String(ayirmaId)}-${String(sira)}`, uretimEmriId, opNo: (await isEmriOzeti(db, isEmriId))?.opNo ?? okuma.opNo, balonNo: a.balonNo, kritik: a.kritik,
    adet: g.adet, neden: `${neden.kod} ${neden.ad}`, not: g.gerekce ?? null, hareketIdler: parca.hareketIdler,
  });
  await yaz({ karar: 'red', adet: g.adet, ncrKimlik: ncr.kimlik });
  return { ...cevap, karar: 'red', acik: acik - g.adet, ncr };
}
