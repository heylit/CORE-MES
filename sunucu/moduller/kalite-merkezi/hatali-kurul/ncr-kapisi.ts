import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { hataliKayitlari } from '../../uretim-emirleri/disari.ts';
import { DOF_KOLEKSIYONU, KAYNAK_EMIR_ALANI, UYGUNSUZLUK_KOLEKSIYONU, kapanmisKayitMi } from '../kurallar.ts';
import { redGoreviniKapat } from './gorevler.ts';
import { KURUL_ILETILERI, ciddiyetYukselir } from './kurallar.ts';
import { ncrKurullari } from './sorgular.ts';

type Govde = Record<string, unknown>;

// Hatalı parça kararının uygunsuzluk kaydı: kurulu sürerken ya da reddi çözülmemişken kapanmaz ve silinmez (açık kayıt sevki durdurur);
// ciddiyeti karardan sonra yükselmez. Yazma kilidi altında çağrılır. yeni null ise silmedir.
export async function hataliNcrDenetle(db: Db, kimlik: string, onceki: Govde | null, yeni: Govde | null): Promise<void> {
  if (onceki === null) return;
  const kapanir = !kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, onceki) && (yeni === null || kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, yeni));
  if (!kapanir && (yeni === null || !ciddiyetYukselir(onceki.ciddiyet, yeni.ciddiyet, null))) return;
  const kurullar = await ncrKurullari(db, kimlik);
  if (kapanir && kurullar.some((k) => k.cozulmemis)) throw cakisma(KURUL_ILETILERI.ncrKurulda);
  if (yeni === null || !ciddiyetYukselir(onceki.ciddiyet, yeni.ciddiyet, kurullar.at(-1)?.ciddiyet ?? null)) return;
  if (kurullar.length > 0 || await hataliKararininNcrsiMi(db, kimlik, onceki)) throw cakisma(KURUL_ILETILERI.ciddiyetYukselmez);
}

export async function hataliKararininNcrsiMi(db: Db, kimlik: string, govde: Govde): Promise<boolean> {
  const emirId = govde[KAYNAK_EMIR_ALANI];
  return typeof emirId === 'number' && (await hataliKayitlari(db, { acik: false, emirId, kararli: true })).some((k) => k.ncrKimlik === kimlik);
}

// Uygulanmış karar reddedilmişti: bağlı DÖF kapanınca ret çözülür, kabul görevi kalkar.
export async function dofKapaninca(db: Db, koleksiyon: string, onceki: Govde | null, yeni: Govde): Promise<void> {
  if (koleksiyon !== DOF_KOLEKSIYONU || typeof yeni.ncrRef !== 'string' || kapanmisKayitMi(koleksiyon, onceki) || !kapanmisKayitMi(koleksiyon, yeni)) return;
  for (const k of await ncrKurullari(db, yeni.ncrRef)) if (k.kip === 'gec' && k.hal === 'reddedildi') await redGoreviniKapat(db, k.id);
}
