import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { ReworkIsi, ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import type { ReworkOnerisiOnaylaCevabi, ReworkOnerisiOnaylaYazimi } from '#paylasilan/sozlesme/rework-onerisi-onayi.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKaydiKilitle, onerilenReworkuUygula } from '../hatali-parca.ts';
import { islemDenetle, reworkAdimiYaz } from '../is-emri-servis.ts';
import { ONERI_YOK, oneriIhlali, REWORK_ONCEDEN_BASLAMIS } from '../kurallar.ts';
import * as ue from '../sorgular.ts';
import { geriDonduBildir, onayaDustuBildir, onayGoreviniKapat } from './bildirim.ts';
import { onerileriOzetle } from './ozet.ts';
import * as s from './sorgular.ts';

// Uygunsuzluk kaydı ile kurul kalite merkezinin, adım şartnamesi rotanındır; ikisi de bu modülü okur, bağ kablolamada kurulur. Onayın
// işleminde çağrılır: biri reddederse karar da yazılmaz.
export type ReworkUygulandiCozucusu = (db: Db, o: s.OneriSatiri, kayit: HataliKaydiOzeti) => Promise<void>;
let uygulandiCozucusu: ReworkUygulandiCozucusu | null = null;
export function reworkUygulandiCozucusuKaydet(c: ReworkUygulandiCozucusu | null): void { uygulandiCozucusu = c; }
export type ReworkSartnamesiCozucusu = (db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, g: { surum: number; sartnameler: ReworkOnerisiOnaylaYazimi['sartnameler'] }) => Promise<unknown>;
let sartnameCozucusu: ReworkSartnamesiCozucusu | null = null;
export function reworkSartnamesiCozucusuKaydet(c: ReworkSartnamesiCozucusu | null): void { sartnameCozucusu = c; }

const ozeti = async (db: Db, id: number): Promise<ReworkOnerisi> => (await onerileriOzetle(db, [(await s.oneriBul(db, id))!]))[0]!;

// Kalitenin kararı bütün retlerden geçtikten sonra (hataliKarariKurulaHazirla), kaydın kilidi altında çağrılır; yetkiyi çağıran arar.
// imzada: önce kurul imzalar, onayı planlamaya düşürür.
type YeniOneri = ReworkIsi & Pick<s.OneriSatiri, 'hataliKaydiId' | 'ciddiyet' | 'not' | 'ncrKimlik' | 'ncrNo' | 'kurulSonra' | 'onerenKisiId'>;
export async function reworkOner(db: Db, o: YeniOneri, durum: 'imzada' | 'bekliyor'): Promise<ReworkOnerisi> {
  const id = await s.oneriEkle(db, { ...o, durum });
  if (durum === 'bekliyor') await onayaDustuBildir(db, id);
  return ozeti(db, id);
}
const imzadaki = async (db: Db, hataliKaydiId: number): Promise<s.OneriSatiri | undefined> => (await s.kayitlarinOnerileri(db, [hataliKaydiId])).find((o) => o.durum === 'imzada');
// Kurul onayladı; öneri kaydı olmadan imzaya gitmiş eski kararda öneri boş işle açılır. Kaydı çağıran kilitlemiştir.
export async function reworkOnayaDusur(db: Db, eski: Omit<YeniOneri, keyof ReworkIsi>): Promise<void> {
  const o = await imzadaki(db, eski.hataliKaydiId);
  if (o === undefined) {
    await reworkOner(db, { ...eski, sartnameId: null, operasyonTipiId: null, aciklama: null }, 'bekliyor');
    return;
  }
  await s.oneriOnayaDusur(db, o.id);
  await onayaDustuBildir(db, o.id);
}
// Kurul reddetti ya da karar kuruldan geri çekildi.
export async function imzadakiOneriyiKapat(db: Db, hataliKaydiId: number, k: { durum: 'dustu' | 'geri_cekildi'; kisiId: number; neden: string }): Promise<void> {
  const o = await imzadaki(db, hataliKaydiId);
  if (o !== undefined) await s.oneriKapat(db, o.id, k);
}

// Kilit sırası kararınkidir: üst işler, hedef emir, hatalı kayıt, öneri.
async function kilitliOneri(db: Db, id: number, surum: number): Promise<s.OneriSatiri> {
  const ilk = await s.oneriBul(db, id);
  if (ilk === null) throw bulunamadi(ONERI_YOK);
  await hataliKaydiKilitle(db, ilk.hataliKaydiId);
  const o = (await s.oneriKilitle(db, id))!;
  const ihlal = oneriIhlali(o, surum);
  if (ihlal !== null) throw cakisma(ihlal);
  return o;
}

export async function oneriOku(db: Db, id: number): Promise<ReworkOnerisi> {
  if ((await s.oneriBul(db, id)) === null) throw bulunamadi(ONERI_YOK);
  return ozeti(db, id);
}

export async function oneriDuzelt(db: Db, kullanici: Kullanici, id: number, g: ReworkIsi & { surum: number }): Promise<ReworkOnerisi> {
  islemDenetle(kullanici, ['kalite-merkezi.onayla']);
  await kilitliOneri(db, id, g.surum);
  await s.oneriDuzelt(db, id, g);
  return ozeti(db, id);
}
export async function oneriGeriCek(db: Db, kullanici: Kullanici, id: number, g: { surum: number; neden: string | null }): Promise<ReworkOnerisi> {
  const kisiId = islemDenetle(kullanici, ['kalite-merkezi.onayla']);
  await kilitliOneri(db, id, g.surum);
  await s.oneriKapat(db, id, { durum: 'geri_cekildi', kisiId, neden: g.neden });
  await onayGoreviniKapat(db, id);
  return ozeti(db, id);
}
export async function oneriGeriVer(db: Db, kullanici: Kullanici, id: number, g: { surum: number; neden: string }): Promise<ReworkOnerisi> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  await kilitliOneri(db, id, g.surum);
  await s.oneriKapat(db, id, { durum: 'geri_verildi', kisiId, neden: g.neden });
  await geriDonduBildir(db, id, g.neden, kisiId);
  return ozeti(db, id);
}

// Karar önerenin, adım onaylayanındır. Karar uygulanınca hedef emrin sürümü değişmiş olabilir: ekrandaki hâli önerinin sürümü korur.
export async function oneriOnayla(db: Db, kullanici: Kullanici, id: number, g: ReworkOnerisiOnaylaYazimi): Promise<ReworkOnerisiOnaylaCevabi> {
  const kisiId = islemDenetle(kullanici, ['uretim-emirleri.adim-yaz']);
  const { oneri, sonuc } = await onerilenReworkuUygula(db, id, g.surum);
  const { hedefEmir, reworkIsEmriId } = sonuc.kayit;
  if (reworkIsEmriId === null) throw cakisma(ONERI_YOK);
  const surum = async (): Promise<number> => (await ue.ustEmirBul(db, hedefEmir.id))!.surum;
  // Karar gelmeden başlamış adım değişmez ama kararı engellemez: engellerse o parçaya rework hiç verilemez.
  const isYazildi = (await ue.isEmirleriGetir(db, [hedefEmir.id])).find((i) => i.id === reworkIsEmriId)?.durum === 'bekliyor';
  if (isYazildi) await reworkAdimiYaz(db, kullanici, hedefEmir.id, reworkIsEmriId, { ...g.adim, surum: await surum() });
  if (isYazildi && g.sartnameler.length > 0) await sartnameCozucusu?.(db, kullanici, hedefEmir.id, reworkIsEmriId, { surum: await surum(), sartnameler: g.sartnameler });
  await s.oneriKapat(db, id, { durum: 'acildi', kisiId, neden: null });
  await onayGoreviniKapat(db, id);
  await uygulandiCozucusu?.(db, oneri, sonuc.kayit);
  const uyari = [isYazildi ? null : REWORK_ONCEDEN_BASLAMIS, sonuc.uyari].filter((u) => u !== null).join(' ');
  return { oneri: await ozeti(db, id), hedefEmir, isYazildi, uyari: uyari === '' ? null : uyari };
}
