import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { IadeSikayeti } from '#paylasilan/sozlesme/stok.ts';
import { iadeSatirlari, type IadeUygunsuzlugu, type MusteriIadesiOlayi } from '../stok/disari.ts';
import { iadeninActigiMi, sikayeteBaglaGovdesi, sikayetEngeli, sikayetNotu } from './iade-sikayeti-kurallar.ts';
import { MUSTERI_NCR_KAYNAGI, UYGUNSUZLUK_KAPALI, UYGUNSUZLUK_KOLEKSIYONU, iadeNcrDuzeltmeGovdesi, iadeNcrGovdesi, iadeNcrKimligi, kapanmisKayitMi, type IadeNcrGirdisi } from './kurallar.ts';
import { girisDurumlari, ncrNo, sistemNcrYaz, yeniNcrNo } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4892: müşteri iadesinin uygunsuzluğu. Stok mal kabul ve düzeltmeyle aynı işlemde çağırır (bağ kablolamada).

// Uygunsuzluğa bağlı, düzeltilmemiş iade satırları ve müşterileri; düzeltilen belgenin satırı sayılmaz.
async function bagliMusteriler(db: Db, ncrKimlik: string): Promise<{ satirlar: number[]; musteriler: number[] }> {
  const satirlar = [...(await girisDurumlari(db, await sorgular.ncrninIadeSatirlari(db, ncrKimlik))).keys()];
  return { satirlar, musteriler: [...(await iadeSatirlari(db, satirlar)).values()].flatMap((x) => (x.musteriFirmaId === null ? [] : [x.musteriFirmaId])) };
}

async function sikayeteBagla(db: Db, kullanici: Kullanici, s: IadeUygunsuzlugu, girdi: IadeNcrGirdisi, kimlik: string): Promise<void> {
  // Kilit okumadan önce alınır: seçilen şikâyet o anda kapatılıyorsa sıra bekler ve kapalı görülür.
  await sorgular.yazmaKilidi(db);
  const [k] = await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, [kimlik]);
  const engel = sikayetEngeli(k?.govde ?? null, { malzemeKod: s.malzemeKod, musteriFirmaId: s.musteriFirmaId, bagliMusteriler: (await bagliMusteriler(db, kimlik)).musteriler });
  if (engel?.yok || k === undefined) throw dogrulama(engel!.ileti, 'satirlar');
  if (engel) throw cakisma(engel.ileti);
  await sistemNcrYaz(db, kullanici, { ...k, govde: sikayeteBaglaGovdesi(k.govde, girdi) });
}

async function duzeltmeyiYansit(db: Db, kullanici: Kullanici, olay: Extract<MusteriIadesiOlayi, { tur: 'duzeltildi' }>): Promise<void> {
  const baglar = await sorgular.iadeBaglari(db, olay.satirIdler);
  if (baglar.length === 0) return;
  await sorgular.yazmaKilidi(db);
  for (const k of await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, baglar.map((b) => b.ncrKimlik))) {
    if (kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, k.govde)) continue;
    // Elle açılmış şikâyet de, başka iadesi süren kayıt da düzeltmeyle kapanmaz.
    const surer = !iadeninActigiMi(k.kimlik) || (await bagliMusteriler(db, k.kimlik)).satirlar.length > 0;
    const govde = surer ? sikayetNotu(k.govde, `İade belgesi düzeltildi: ${olay.eskiNo}, yeni belge ${olay.yeniNo}.`) : iadeNcrDuzeltmeGovdesi(k.govde, olay);
    await sistemNcrYaz(db, kullanici, { ...k, govde });
  }
}

export async function musteriIadesiYansit(db: Db, kullanici: Kullanici, olay: MusteriIadesiOlayi): Promise<void> {
  if (olay.tur === 'duzeltildi') return duzeltmeyiYansit(db, kullanici, olay);
  for (const s of olay.satirlar) {
    const girdi: IadeNcrGirdisi = {
      ...s, sevk: s.sevk === null ? null : { gun: tesisGunu(Date.parse(s.sevk.zaman)), asilLot: s.sevk.partiEtiketi, siparisNo: s.sevk.siparisNo, irsaliyeNo: s.sevk.irsaliyeNo, emirNo: s.sevk.emirNo },
    };
    const kimlik = s.sikayetKimligi ?? iadeNcrKimligi(s.malKabulSatirId);
    if (s.sikayetKimligi !== null) await sikayeteBagla(db, kullanici, s, girdi, kimlik);
    else await sistemNcrYaz(db, kullanici, { kimlik, govde: iadeNcrGovdesi(girdi, await yeniNcrNo(db), kullanici.ad, tesisGunu(Date.now())), surum: null });
    await sorgular.iadeBagiYaz(db, { malKabulSatirId: s.malKabulSatirId, ncrKimlik: kimlik, kisiId: kullanici.id });
  }
}

const yazi = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const TANIM_SINIRI = 160;
// Mal kabul formunun listesi: parçası uyanlar üstte, aynı grupta yenisi önde. Yetkiyi çağıran (stok ucu) korur.
export async function acikSikayetler(db: Db, a: { malzemeKod: string | null; musteriFirmaId: number; haricSatirIdler: readonly number[] }): Promise<IadeSikayeti[]> {
  const haric = new Set(a.haricSatirIdler.map(iadeNcrKimligi));
  const l: { parcali: boolean; sikayet: IadeSikayeti }[] = [];
  for (const k of await sorgular.acikKaynakliNcrler(db, MUSTERI_NCR_KAYNAGI, UYGUNSUZLUK_KAPALI, a.malzemeKod)) {
    if (haric.has(k.kimlik)) continue;
    const { musteriler } = await bagliMusteriler(db, k.kimlik);
    if (sikayetEngeli(k.govde, { ...a, bagliMusteriler: musteriler }) !== null) continue;
    const tanim = yazi(k.govde.tanim) ?? '', parcaNo = yazi(k.govde.parcaNo);
    l.push({ parcali: parcaNo !== null, sikayet: {
      kimlik: k.kimlik, no: ncrNo(k.kimlik, k.govde), tarih: yazi(k.govde.tarih), parcaNo, miktar: typeof k.govde.miktar === 'number' ? k.govde.miktar : null,
      tanim: tanim.length > TANIM_SINIRI ? `${tanim.slice(0, TANIM_SINIRI)}…` : tanim, musteriBelli: musteriler.length > 0,
    } });
  }
  return l.sort((x, y) => Number(y.parcali) - Number(x.parcali)).map((x) => x.sikayet);
}

// Kabulün kendi açtığı kayıt seçim değildir; düzeltme formu yalnız seçilmiş şikâyeti taşır.
export async function sikayetBaglari(db: Db, satirIdler: readonly number[]): Promise<Map<number, { kimlik: string; no: string }>> {
  const baglar = (await sorgular.iadeBaglari(db, satirIdler)).filter((b) => b.ncrKimlik !== iadeNcrKimligi(b.malKabulSatirId));
  const kayitlar = new Map((await sorgular.kayitlar(db, UYGUNSUZLUK_KOLEKSIYONU, baglar.map((b) => b.ncrKimlik))).map((k) => [k.kimlik, ncrNo(k.kimlik, k.govde)]));
  return new Map(baglar.flatMap((b) => { const no = kayitlar.get(b.ncrKimlik); return no === undefined ? [] : [[b.malKabulSatirId, { kimlik: b.ncrKimlik, no }] as const]; }));
}
