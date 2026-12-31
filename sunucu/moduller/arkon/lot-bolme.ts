import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KontrolLotlariCevabi, KontrolLotuBolmeGovdesi } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { istasyonGetir } from '../istasyonlar/disari.ts';
import { adimdaOlcumVarMi } from '../kalite-merkezi/disari.ts';
import { canliPaylar } from '../plan/disari.ts';
import {
  adimHedefleri, adimKaydiVarMi, emriUstuyleKilitle, isEmriOzeti, kapanisSonuclari, kontrolLotlari, kontrolLotlariniAc, kontrolLotlariniBirlestir, uretimEmriOzetleri,
} from '../uretim-emirleri/disari.ts';
import { ILETILER, isEmriPaketKimligi, LOT_BOLME_ILETILERI, lotBolmeEngeli } from './kurallar.ts';
import { emirKilidiniDene, isEmirleriPaketIletisiGonder } from './servis.ts';
import * as sorgular from './sorgular.ts';

const EMIR_KILIDI_BEKLEME_MS = 3000;
interface AdimKimligi { uretimEmriId: number; isEmriId: number }
const kalitede = async (db: Db, istasyonId: number | null): Promise<boolean> => istasyonId !== null && (await istasyonGetir(db, istasyonId))?.tip === 'kalite';

// Kalite istasyonunda olmayan operasyonda null; istasyonu sonradan değişmiş bölünmüş operasyonun lotları birleştirilebilir. Kayıt, toplamı sıfırlanmış olsa da kayıttır: lotu bilinmeyen parça hiçbir lota yazılamaz.
export async function lotBolmeHali(db: Db, { uretimEmriId, isEmriId }: AdimKimligi): Promise<KontrolLotlariCevabi['bolme']> {
  const adim = await isEmriOzeti(db, isEmriId), emir = (await uretimEmriOzetleri(db, [uretimEmriId])).get(uretimEmriId);
  if (adim === null || emir === undefined || adim.uretimEmriId !== uretimEmriId || adim.istasyonId === null) return null;
  const lotlar = (await kontrolLotlari(db, [isEmriId])).get(isEmriId), paket = isEmriPaketKimligi(isEmriId);
  if (lotlar === undefined && !(await kalitede(db, adim.istasyonId))) return null;
  return {
    adet: (await adimHedefleri(db, [uretimEmriId])).get(isEmriId) ?? emir.adet, bolunmus: lotlar !== undefined, eksik: lotlar?.eksik ?? 0,
    engel: lotBolmeEngeli({
      kapandi: (await kapanisSonuclari(db, [uretimEmriId])).get(uretimEmriId) != null, emirDurumu: emir.durum, ustKayit: emir.ustKayit, adimDurumu: adim.durum,
      plandaBolunmus: (await canliPaylar(db, [isEmriId])).has(isEmriId),
      kayitVar: await adimKaydiVarMi(db, isEmriId) || await sorgular.adimPaketIziVarMi(db, paket) || await adimdaOlcumVarMi(db, isEmriId),
    }),
  };
}

// Sayım, hatalı ayırma, lot kararı ve ölçüm de emri kilitler: bölme onların ya öncesinde ya sonrasındadır.
async function bolmeyeHazirla(db: Db, y: AdimKimligi, gunluk: Gunluk): Promise<NonNullable<KontrolLotlariCevabi['bolme']>> {
  if (!(await emirKilidiniDene(db, y.uretimEmriId, EMIR_KILIDI_BEKLEME_MS, gunluk))) throw cakisma(ILETILER.emirMesgul);
  await emriUstuyleKilitle(db, y.uretimEmriId);
  await sorgular.surumKilitle(db, 'results', isEmriPaketKimligi(y.isEmriId));
  const hal = await lotBolmeHali(db, y);
  if (hal === null) throw cakisma(LOT_BOLME_ILETILERI.kalite);
  if (hal.engel !== null) throw cakisma(LOT_BOLME_ILETILERI[hal.engel]);
  return hal;
}

export async function kontrolLotlarinaBol(db: Db, kullanici: Kullanici, y: AdimKimligi, g: KontrolLotuBolmeGovdesi, gunluk: Gunluk): Promise<{ lotSayisi: number }> {
  const hal = await bolmeyeHazirla(db, y, gunluk);
  if (!(await kalitede(db, (await isEmriOzeti(db, y.isEmriId))?.istasyonId ?? null))) throw cakisma(LOT_BOLME_ILETILERI.kalite);
  if (hal.adet !== g.adet) throw cakisma(LOT_BOLME_ILETILERI.adetDegisti);
  await kontrolLotlariniAc(db, y.isEmriId, y.uretimEmriId, g.adetler, kullanici.id);
  await isEmirleriPaketIletisiGonder(db, y);
  return { lotSayisi: g.adetler.length };
}

export async function kontrolLotlariniTekLotYap(db: Db, y: AdimKimligi, gunluk: Gunluk): Promise<{ lotSayisi: number }> {
  const hal = await bolmeyeHazirla(db, y, gunluk);
  if (!hal.bolunmus) throw cakisma(LOT_BOLME_ILETILERI.bolunmemis);
  await kontrolLotlariniBirlestir(db, y.isEmriId);
  await isEmirleriPaketIletisiGonder(db, y);
  return { lotSayisi: 1 };
}
