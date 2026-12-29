// 5104 D3: aracın o günkü şoförü, çıkış saati ve yola çıkışı. Uçlar tek işlemdedir; hepsi planı kilitler ve sürümünü sınar.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { Amac, GunPlaniCevabi, SeferGovdesi, SoforlerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { izinliKisiler } from '../ik/disari.ts';
import { kisiSecenekleri } from '../kisiler/disari.ts';
import { aracAcikOlmali, idariDurumlar } from './arac-bagi.ts';
import { cikisSaatiIhlali, planDegistirilebilir, saattenDakika, surumGuncel, yeniSeferCikisi, yeniSeferEngeli, yolaCikisEngeli } from './kurallar.ts';
import { durakSaatleri, gunPlani, gunPlaniCevabi, gunVerisi, planYazmayaAc, soforleriDenetle, type HaritaKaynagi } from './servis.ts';
import * as sorgu from './sorgular.ts';
import type { Yazan } from './tum-isler.ts';
import { saatMetni } from './yol-agi.ts';

export const ARAC_YOLDA = 'Araç yola çıkmış; şoför ve çıkış saati değişmez. Yanlış basıldıysa önce yola çıkışı geri alın.';

export const SONUCLU_ARACTA_GERI = 'Araçta sonucu girilmiş iş var; önce sonuçları geri alın. Malı gelip kapanan işin sonucu geri alınmaz: kalan işlere "Yapılamadı" yazıp yeni sefer açın.';

export const SONUCLU_ARACTA_SAAT = 'Araçta sonucu girilmiş iş var; çıkış saati değişmez.';

// Etkin kişiler: yalnız kimlik, ad ve o gün izinli ya da raporlu olduğu; izin türü verilmez.
export async function soforler(db: Db, tarih: string): Promise<SoforlerCevabi> {
  const yok = new Set(await izinliKisiler(db, tarih));
  const liste = (await kisiSecenekleri(db)).map((k) => ({ id: k.id, ad: k.ad, yok: yok.has(k.id) }));
  const calisan = new Set(liste.flatMap((k) => (k.yok ? [] : [k.id])));
  return { soforler: liste, sonSoforler: (await sorgu.sonSoforler(db)).filter((s) => calisan.has(s.kisiId)) };
}

export const seferYaz = async (db: Db, yazan: Yazan, tarih: string, aracId: number, govde: SeferGovdesi, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> =>
  await seferiYaz(db, yazan, tarih, aracId, govde, kaynak) ?? gunPlani(db, tarih, kaynak);
// Yazdığı plan zaten hesaplandıysa onu döner; null: plan yeniden okunur.
export async function seferiYaz(db: Db, yazan: Yazan, tarih: string, aracId: number, govde: SeferGovdesi, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi | null> {
  const arac = (await sorgu.araclariGetir(db)).find((a) => a.id === aracId);
  if (!arac) throw gecersiz('Araç bulunamadı.');
  const plan = await sorgu.planKilitle(db, tarih), onceki = plan === null ? undefined : (await sorgu.planAraclari(db, plan.id)).find((a) => a.aracId === aracId);
  // Bütünü onaylı eski günde planda olmayan araç da kapalıdır; taslak sayılmaz.
  const onayli = plan !== null && (plan.onaylandi !== null || (onceki?.onaylandi ?? null) !== null);
  if (!yazan.yetkili(onayli ? 'sevkiyat.onayla' : 'sevkiyat.plan-yaz')) throw yetkiYok(onayli ? 'Onaylı araçta şoförü ya da saati değiştirmek için plan onaylama yetkisi gerekir.' : 'Şoför seçmek için sevk planı yazma yetkisi gerekir.');
  if (govde.soforKisiId !== null && govde.soforKisiId !== onceki?.soforKisiId && !(await kisiSecenekleri(db)).some((k) => k.id === govde.soforKisiId)) throw gecersiz('Şoför aktif değil ya da yok.');
  const ihlal = govde.cikisSaati === null ? null : cikisSaatiIhlali(govde.cikisSaati, arac);
  if (ihlal !== null) throw gecersiz(ihlal);
  if (govde.cikisSaati !== null && govde.cikisSaati !== onceki?.cikisSaati && (onceki?.seferNo ?? 1) > 1) {
    const donus = (await gunVerisi(db, tarih, plan)).oncekiDonus.get(aracId);
    if (donus !== undefined && saattenDakika(govde.cikisSaati)! < donus) throw gecersiz(`${arac.ad} önceki seferinden yaklaşık ${saatMetni(donus)} saatinde dönüyor; daha erken çıkılmaz.`);
  }
  if (!onayli) {
    if (!arac.aktif) throw gecersiz('Araç aktif değil.');
    const taslak = await planYazmayaAc(db, tarih, govde.surum, (plan?.amac ?? 'sure') as Amac);
    await sorgu.seferYaz(db, taslak.id, aracId, govde.soforKisiId, govde.cikisSaati);
    await sorgu.planSurumunuArtir(db, taslak.id, taslak.amac);
    return null;
  }
  if (!surumGuncel(plan.surum, govde.surum)) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  if (onceki === undefined) throw gecersiz('Araç bu günün onaylı planında yok.');
  if (onceki.yolaCikis !== null) throw gecersiz(ARAC_YOLDA);
  if (govde.soforKisiId === null) throw gecersiz('Onaylı araç şoförsüz kalamaz; başka şoför seçin.');
  if (govde.cikisSaati !== onceki.cikisSaati && await sorgu.aractaSonucVarMi(db, plan.id, [aracId])) throw gecersiz(SONUCLU_ARACTA_SAAT);
  await sorgu.onayliSeferYaz(db, plan.id, aracId, govde.soforKisiId, govde.cikisSaati);
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  const v = await gunVerisi(db, tarih, await sorgu.planGetir(db, tarih)), cevap = await gunPlaniCevabi(v, kaynak);
  const engel = soforleriDenetle(v, cevap.rotalar, [aracId]), rota = cevap.rotalar.find((r) => r.aracId === aracId)!;
  if (engel.length) throw gecersiz(engel.join(' '));
  if (govde.cikisSaati === onceki.cikisSaati) return cevap;
  // Saat değişince durak saatleri onaydaki gibi yeniden yazılır; kurala uymayan saat onaylı plana girmez.
  if (rota.hesap === null) throw gecersiz('Harita paketi yüklü değil; varış saatleri hesaplanamıyor, çıkış saati değişmez.');
  if (!rota.hesap.kurallaraUygun) throw gecersiz(`${arac.ad} bu saatte çıkarsa rotasında kural ihlali oluyor.`);
  await sorgu.tahminiSaatleriYaz(db, plan.id, durakSaatleri([rota]));
  return null;
}

async function onayliAracKilitle(db: Db, tarih: string, aracId: number, surum: number) {
  const plan = await sorgu.planKilitle(db, tarih);
  if (!surumGuncel(plan?.surum ?? null, surum)) throw cakisma('Plan bu arada değiştirildi; ekranı yenileyip yeniden deneyin.');
  const arac = (await sorgu.planAraclari(db, plan!.id)).find((a) => a.aracId === aracId);
  if (!arac) throw gecersiz('Araç bu günün planında yok.');
  return { plan: plan!, arac };
}
export async function yolaCikti(db: Db, kisiId: number, tarih: string, aracId: number, surum: number, kaynak: HaritaKaynagi, verilenBugun?: string): Promise<GunPlaniCevabi> {
  const { plan, arac } = await onayliAracKilitle(db, tarih, aracId, surum);
  if (tarih > (verilenBugun ?? await sorgu.bugun(db))) throw gecersiz('Araç günü gelmeden yola çıkmış sayılmaz.');
  const engel = yolaCikisEngeli({
    onayli: arac.onaylandi !== null, isVar: (await sorgu.planDuraklari(db, plan.id)).some((d) => d.aracId === aracId && d.seferNo === arac.seferNo && d.isId !== null),
    soforVar: arac.soforKisiId !== null, yolda: arac.yolaCikis !== null, depoBekleyen: await sorgu.aracinDepoBekleyeni(db, plan.id, aracId),
  });
  if (engel !== null) throw gecersiz(engel);
  await sorgu.yolaCikisYaz(db, plan.id, aracId, kisiId);
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  return gunPlani(db, tarih, kaynak);
}
export async function yolaCikisiGeriAl(db: Db, tarih: string, aracId: number, surum: number, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  const { plan, arac } = await onayliAracKilitle(db, tarih, aracId, surum);
  if (arac.yolaCikis === null) throw gecersiz('Araç yola çıkmamış.');
  if (await sorgu.aractaSonucVarMi(db, plan.id, [aracId])) throw gecersiz(SONUCLU_ARACTA_GERI);
  await sorgu.yolaCikisYaz(db, plan.id, aracId, null);
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  return gunPlani(db, tarih, kaynak);
}

// Dönen araç aynı gün yeniden çıkar: ilk sefer olduğu gibi kalır, yenisi aynı şoförle boş ve onaysız açılır. simdi: günün başından dakika (testin sabit saati).
export async function yeniSefer(db: Db, tarih: string, aracId: number, surum: number, kaynak: HaritaKaynagi, verilen?: { bugun: string; simdi: number }): Promise<GunPlaniCevabi> {
  await yeniSeferAc(db, tarih, aracId, surum, verilen);
  return gunPlani(db, tarih, kaynak);
}
export async function yeniSeferAc(db: Db, tarih: string, aracId: number, surum: number, verilen?: { bugun: string; simdi: number }): Promise<void> {
  const { plan, arac } = await onayliAracKilitle(db, tarih, aracId, surum);
  const bugun = verilen?.bugun ?? await sorgu.bugun(db), tanim = (await sorgu.araclariGetir(db)).find((a) => a.id === aracId)!;
  if (tarih < bugun) throw gecersiz('Geçmiş güne yeni sefer açılmaz.');
  if (!planDegistirilebilir(plan.onaylandi)) throw gecersiz('Bu günün onayı bütün araçlara birlikte verilmiş; yeni sefer açılmaz.');
  if (!tanim.aktif) throw gecersiz('Araç aktif değil.');
  aracAcikOlmali(tanim, await idariDurumlar(db, [tanim], tarih));
  const sonuclu = new Set((await sorgu.planSonuclari(db, plan.id)).filter((s) => s.aracId === aracId && s.seferNo === arac.seferNo).map((s) => s.isId));
  const isler = new Set((await sorgu.planDuraklari(db, plan.id)).flatMap((d) => (d.aracId === aracId && d.seferNo === arac.seferNo && d.isId !== null ? [d.isId] : [])));
  const engel = yeniSeferEngeli({ yolda: arac.yolaCikis !== null, sonucsuz: [...isler].filter((id) => !sonuclu.has(id)).length });
  if (engel !== null) throw gecersiz(engel);
  await sorgu.seferEkle(db, plan.id, arac);
  const donus = (await gunVerisi(db, tarih, plan)).oncekiDonus.get(aracId);
  const cikis = tarih === bugun && donus !== undefined ? yeniSeferCikisi(verilen?.simdi ?? await sorgu.simdikiDakika(db), donus, tanim) : null;
  if (cikis !== null) await sorgu.seferYaz(db, plan.id, aracId, arac.soforKisiId, cikis);
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
}
export async function yeniSeferiKaldir(db: Db, tarih: string, aracId: number, surum: number, kaynak: HaritaKaynagi): Promise<GunPlaniCevabi> {
  const { plan, arac } = await onayliAracKilitle(db, tarih, aracId, surum);
  if (arac.seferNo === 1) throw gecersiz('Araçta kaldırılacak yeni sefer yok.');
  if ((await sorgu.planDuraklari(db, plan.id)).some((d) => d.aracId === aracId && d.seferNo === arac.seferNo)) throw gecersiz('Yeni seferde iş var; önce işleri araçtan alın.');
  await sorgu.seferSil(db, plan.id, aracId, arac.seferNo);
  await sorgu.planSurumunuArtir(db, plan.id, plan.amac);
  return gunPlani(db, tarih, kaynak);
}
