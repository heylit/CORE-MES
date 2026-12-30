import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { istasyonAdlari, istasyondakiKisiler } from '../istasyonlar/disari.ts';
import { projeNo } from '../projeler/disari.ts';
import { adimBittiDinle, emirBittiDinle, fasonGidisiDuzeltildiDinle, fasonHareketiDinle } from './emir-olaylari.ts';
import { kymTipiId } from './is-emri-servis.ts';
import { acikEmirIhlali, disKontrolArdili, fasonMu, muayeneAdimiMi, otomatikMuayeneMi, siradakiIsEmri } from './kurallar.ts';
import { emirEpostaBilgisi } from './emir-acildi-bildirimi.ts';
import { tamamlananEmirEpostasi } from './emir-epostasi-kurallar.ts';
import { firmaMuayeneHesabi } from './kaynakta-muayene/hesap.ts';
import * as s from './sorgular.ts';

// 3596: gerçekleşen iş olayları Bildirim Merkezi'ne. Olaylar varsayılan kapalıdır (3478-2 a); açılınca bitiren kişi kendisi almaz.
// Bildirim komutla aynı işlemdedir: bitirme geri alınırsa bildirim de yazılmaz.

// Adım bitti: sıradaki adım terminalde bekliyorsa onun istasyonuna bugün atanmış kişilere. Sıradaki adım fasonsa, istasyonsuzsa
// ya da paralel adım zaten çalışıyorsa istasyon alıcısı yoktur; seçilen rol ve kişiler yine alır. Son adımda bu olay değil
// "emir tamamlandı" gider.
adimBittiDinle(async (db, olay) => {
  const adimlar = await s.isEmirleriGetir(db, [olay.uretimEmriId]);
  const biten = adimlar.find((a) => a.id === olay.isEmriId);
  const sonraki = siradakiIsEmri(adimlar);
  if (biten === undefined || sonraki === null) return;
  const emir = await s.ustEmirBul(db, olay.uretimEmriId);
  if (emir === null) return;
  const istasyonId = sonraki.durum === 'bekliyor' && !fasonMu(sonraki) ? sonraki.istasyonId : null;
  const istasyon = istasyonId === null ? null : (await istasyonAdlari(db, [istasyonId])).get(istasyonId) ?? null;
  await bildirimGonder(db, {
    tur: 'uretim-emirleri.adim-tamamlandi',
    kayitNo: emir.emirNo, baslik: `${emir.emirNo}: op ${biten.opNo} bitti, sıra op ${sonraki.opNo}`,
    metin: `${emir.parcaAd} (${emir.parcaNo}), ${biten.saglamAdet ?? 0} sağlam. Sıradaki adım: ${sonraki.ad}${istasyon === null ? '' : `, ${istasyon}`}.`,
    kisiler: istasyonId === null ? [] : (await istasyondakiKisiler(db, istasyonId)).map((k) => k.kisiId),
    haric: olay.kisiId, kaynakKimlik: `is-emri:${biten.id}`, yol: '/uretim-terminali',
  });
});

// Emir bitti (son adım, elle kapanış, hatalı parçanın dönüşü): planlamaya. Tekil anahtar emir başınadır: yeniden açılıp biten emir
// ikinci satır açmaz, var olan satır tekrar sayısını artırır.
// Hatalı parçası sonuçlanmamış emir tamamlanmış değildir (5439): bildirim ana emrindir ve son parça sonuçlanınca gider.
// Bekleyen parça planlamanın ayırdığı kolun içindeyse beklemesi biten birden çok emir olabilir: her birine ayrıca bakılır.
async function bekleyeniSonuclandi(db: Db, olay: { uretimEmriId: number; kisiId: number }, emirler: readonly number[]): Promise<void> {
  const analar = new Set<number>();
  // Partilere dağıtılmış emrin haberini partileri verir.
  for (const id of emirler) if (id === olay.uretimEmriId || (await s.ustEmirBul(db, id))?.ustKayit === false) analar.add(await s.hataliKolunEmri(db, id));
  for (const id of analar) await emirTamamlandi(db, { uretimEmriId: id, kisiId: olay.kisiId });
}
async function emirTamamlandi(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<void> {
  const emir = await s.ustEmirBul(db, olay.uretimEmriId);
  if (emir === null || emir.malzemeNo === null || emir.durum !== 'bitti' || (await s.bekleyenHatalilar(db, [emir.id])).length > 0) return;
  const { adet, saglamAdet } = (await s.kapanisToplami(db, emir.id))!;
  const proje = emir.projeId === null ? null : await projeNo(db, emir.projeId);
  await bildirimGonder(db, {
    tur: 'uretim-emirleri.emir-tamamlandi',
    kayitNo: emir.emirNo, baslik: `${emir.emirNo} tamamlandı: ${emir.parcaAd}`,
    metin: `${saglamAdet} / ${adet} sağlam${proje === null ? '' : `, proje ${proje}`}.`,
    haric: olay.kisiId, kaynakKimlik: `emir:${emir.id}`, yol: `/uretim-emirleri/${String(emir.id)}`,
    alanlar: { malzeme_kodu: emir.parcaNo, proje },
    eposta: { ayrinti: tamamlananEmirEpostasi(await emirEpostaBilgisi(db, emir, olay.kisiId), saglamAdet) },
  });
}
emirBittiDinle(async (db, olay) => { await bekleyeniSonuclandi(db, olay, [olay.uretimEmriId, ...await s.bekleyenUstler(db, olay.uretimEmriId)]); });
// Son bekleyen parça iptalle (kol iptali, arşiv) ya da hepsi hurda olan kolun bitmiş emre dönmesiyle de sonuçlanabilir. Bunları dinleyen
// kendini kaydetmez, kablolanır (ADR 0006).
export async function iptalleSonuclandi(db: Db, olay: { uretimEmriId: number; kisiId: number }): Promise<void> {
  await bekleyeniSonuclandi(db, olay, await s.bekleyenUstler(db, olay.uretimEmriId));
}
export async function birlesmeyleSonuclandi(db: Db, olay: { hedefEmirId: number; kisiId: number }): Promise<void> {
  await bekleyeniSonuclandi(db, { uretimEmriId: olay.hedefEmirId, kisiId: olay.kisiId }, [olay.hedefEmirId, ...await s.bekleyenUstler(db, olay.hedefEmirId)]);
}

// 3809: kaynağında muayene seçili fason adımın gidişi Kalite Merkezi'ne görevdir (muayene firmada yapılır, rapor yüklenip onaylanır).
// Görev muayene adımı başınadır: sonraki gidişler aynı görevi tazeler, kapanmışsa yeniden açar (5529); muayene bekleyen parça kalmayınca kapanır.
export const kaynaktaMuayeneKaynagi = (muayeneIsEmriId: number): string => `muayene:${String(muayeneIsEmriId)}`;
const MUAYENE_GOREVI = 'uretim-emirleri.kaynakta-muayene-bekliyor';
// Fason adımının muayene adımı ve muayene bekleyen adet; muayenesi yoksa null.
async function fasonunMuayenesi(db: Db, isEmriId: number): Promise<{ fason: s.IsEmriSatiri; muayene: s.IsEmriSatiri; bekleyen: number; emirNo: string; emirAcik: boolean } | null> {
  const fason = await s.isEmriBul(db, isEmriId);
  if (fason === null) return null;
  const adimlar = await s.isEmirleriGetir(db, [fason.uretimEmriId]);
  // 4298: rotadaki dış muayene adımı (tek öncülü bu fason) eski kontrol türünden bağımsız görevdir.
  const dis = disKontrolArdili(adimlar, fason);
  const muayene = dis !== undefined
    ? (muayeneAdimiMi(dis, await kymTipiId(db)) ? dis : undefined)
    : fason.kontrolTuru === 'kaynakta' ? adimlar.filter((a) => a.sira > fason.sira && otomatikMuayeneMi(a)).sort((a, b) => a.sira - b.sira)[0] : undefined;
  const emir = await s.ustEmirBul(db, fason.uretimEmriId);
  if (muayene === undefined || emir === null) return null;
  return { fason, muayene, bekleyen: (await firmaMuayeneHesabi(db, muayene, fason.id)).bekleyen, emirNo: emir.emirNo, emirAcik: acikEmirIhlali(emir.durum, emir.arsiv) === null };
}
const muayeneGoreviYaz = (db: Db, g: { fason: s.IsEmriSatiri; muayene: s.IsEmriSatiri; emirNo: string }, metin: string, haric: number | null): Promise<number> => bildirimGonder(db, {
  tur: MUAYENE_GOREVI, kayitNo: g.emirNo, baslik: `Kaynağında muayene: ${g.emirNo} · OP ${String(g.fason.opNo)}`.slice(0, 200), metin, haric, kaynakKimlik: kaynaktaMuayeneKaynagi(g.muayene.id),
});
// 5526: gidiş olmadan yeniden karar bekleyen parça (geri alınan karar, firmada yeniden işlenen ret) görevi yeniden açar. Kararı geri alan da alır:
// kararı yine o verebilir.
export async function muayeneGoreviniAc(db: Db, fasonIsEmriId: number): Promise<void> {
  const g = await fasonunMuayenesi(db, fasonIsEmriId);
  if (g === null || !g.emirAcik || g.bekleyen === 0) return;
  await muayeneGoreviYaz(db, g, `${String(g.bekleyen)} adet yeniden muayene bekliyor; kararı yazılır.`, null);
}
// Onaylanmış muayenede bekleyen kalmadıysa (firmada hasar yazıldı, sonraki gidiş ters edildi) görev karar beklemez. Tanımlı muayenede ilk karardan
// önce de: gidenin hepsi hasarlıysa karar verilecek parça yoktur.
const bekleyensizGoreviKapat = async (db: Db, g: { muayene: s.IsEmriSatiri; bekleyen: number }): Promise<void> => {
  if ((g.muayene.durum === 'tamam' || g.muayene.muayene !== null) && g.bekleyen === 0) await bildirimKapat(db, { tur: MUAYENE_GOREVI, kaynakKimlik: kaynaktaMuayeneKaynagi(g.muayene.id) });
};
fasonHareketiDinle(async (db, olay) => {
  const h = await s.fasonHareketiBul(db, olay.hareketId);
  const g = h === null ? null : await fasonunMuayenesi(db, h.isEmriId);
  if (h === null || g === null) return;
  if (h.yon !== 'gidis') { await bekleyensizGoreviKapat(db, g); return; }
  if (g.bekleyen === 0) return;
  await muayeneGoreviYaz(db, g, `${String(h.adet)} adet firmaya gitti; muayene raporu yüklenip onaylanır.`, olay.kisiId);
});

// 4410: gidişin tamamı ters edildi ve fason adımına giden kalmadıysa açık kaynağında muayene görevi "parça gitmedi" notuyla tazelenir
// (görev muayene onayıyla kapanır; kapatmak muayene kararını atlamak olurdu). Kısmi düzeltmede görev değişmez.
fasonGidisiDuzeltildiDinle(async (db, olay) => {
  const g = await fasonunMuayenesi(db, olay.isEmriId);
  if (g === null) return;
  if (g.muayene.durum === 'tamam') { await bekleyensizGoreviKapat(db, g); return; }
  if (g.bekleyen > 0) return;
  await muayeneGoreviYaz(db, g, 'Parça gitmedi: gidiş düzeltildi, firmada bu adımın parçası yok.', olay.kisiId);
});
