import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { duzeltmeHedefi } from '#paylasilan/sozlesme/vardiya.ts';
import type { DuzeltmeSatiri, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { geriAlmaDenetle, satirlariDenetle } from './duzeltme.ts';
import { tarihEkle } from './kurallar.ts';
import type { Duzen } from './kurallar.ts';
import { duzeniOku, vardiyaCevabi } from './servis.ts';
import * as s from './sorgular.ts';

// VR-36 (4931 D2a): "pazartesiden itibaren" değişecek vardiya düzeni. Kayıt ilk gününe dek bekler; okuma ve işleme servis.ts'tedir.
// Yazma ve iptalin ucu yoktur: plan motoru dönemleri okuyana dek (D2b) ileri tarih girilmez, yoksa motorun yerleştirdiği iş canlıya almada
// reddedilirdi.
const AZAMI_GUN = 366;

// Bugünkü komutla aynı yetki, kapsam ve kural. Aynı hedefin aynı günden geçerli bekleyen kaydının yerine geçer.
export async function ileriDegisiklikYaz(db: Db, kullanici: Kullanici, g: { ilkGun: string; satirlar: readonly DuzeltmeSatiri[] }): Promise<void> {
  await satirlariDenetle(db, kullanici, g.satirlar);
  const bugun = tarihEkle((await s.duzenGecmisiniKilitle(db)).dun, 1);
  if (g.ilkGun <= bugun) throw dogrulama('İlk gün en erken yarın olabilir.', 'ilkGun');
  if (g.ilkGun > tarihEkle(bugun, AZAMI_GUN)) throw dogrulama('İlk gün en çok bir yıl sonrası olabilir.', 'ilkGun');
  const yeni = new Set(g.satirlar.map(duzeltmeHedefi));
  const eski = (await s.duzenTablolari(db)).bekleyenler.filter((b) => b.ilkGun === g.ilkGun && yeni.has(duzeltmeHedefi(b.satir)));
  if (eski.length) await s.ileriKapat(db, eski.map((b) => b.id), 'iptal', kullanici.id);
  await s.ileriEkle(db, g.ilkGun, g.satirlar, kullanici.id);
}

// Günü gelen kayıt iptal edilemez: o günün üretimi yeni düzenle yürümüştür, düzeltme geçmiş düzeltmesiyle yapılır.
export async function ileriDegisiklikIptal(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<void> {
  const { dun } = await s.duzenGecmisiniKilitle(db);
  const k = await s.ileriDegisiklik(db, id);
  if (k === null) throw bulunamadi('Değişiklik bulunamadı.');
  await geriAlmaDenetle(db, kullanici, [k.satir]);
  if (k.durum !== 'bekliyor' || k.surum !== surum || k.ilkGun <= tarihEkle(dun, 1)) throw cakisma('Bu değişiklik artık beklemiyor.');
  await s.ileriKapat(db, [id], 'iptal', kullanici.id);
}

export interface IleriDuzenDonemi extends Pick<TakvimCevabi, 'vardiyalar' | 'matris' | 'kisiVardiyalari' | 'vardiyaGunleri' | 'departmanVardiyalari' | 'varsayilanVardiyaId'> {
  // Dönemin ilk günü; dönem sonraki dönemin ilk gününden önceki günde biter, sonuncusu açıktır.
  ilkGun: string;
}

const donemCevabi = (ilkGun: string, d: Duzen, surumler: ReadonlyMap<number, number>): IleriDuzenDonemi => ({
  ilkGun, vardiyalar: vardiyaCevabi(d, surumler), matris: [...d.matris], vardiyaGunleri: [...d.vardiyaGunleri], varsayilanVardiyaId: d.varsayilanVardiya,
  kisiVardiyalari: [...d.kisiVardiyasi].map(([kisiId, vardiyaId]) => ({ kisiId, vardiyaId })),
  departmanVardiyalari: [...d.departmanVardiyasi].map(([departmanNo, vardiyaId]) => ({ departmanNo, vardiyaId })),
});

// Bugünden sonra, en geç bitiş gününde başlayan dönemler; ilkinden önceki günler bugünkü düzendir.
export async function ileriDuzenDonemleri(db: Db, bitis: string): Promise<IleriDuzenDonemi[]> {
  const { ileri, surumler } = await duzeniOku(db);
  return ileri.filter((a) => a.ilkGun <= bitis).map((a) => donemCevabi(a.ilkGun, a.sonraki, surumler));
}
