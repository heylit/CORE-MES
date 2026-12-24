import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { duzeltmeHedefi } from '#paylasilan/sozlesme/vardiya.ts';
import type { IleriDegisiklikGovdesi, IleriIptalGovdesi, IleriListesi, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { geriAlmaDenetle, satirGosterimi, satirlariDenetle } from './duzeltme.ts';
import { duzenFarki, tarihEkle } from './kurallar.ts';
import type { Duzen } from './kurallar.ts';
import { duzenDonemleriniOku, duzenFarkiniDuyur, duzeniOku, vardiyaCevabi } from './servis.ts';
import * as s from './sorgular.ts';

// VR-36 (4931 D2a): "pazartesiden itibaren" değişecek vardiya düzeni. Kayıt ilk gününe dek bekler; okuma ve işleme servis.ts'tedir.
const AZAMI_GUN = 366;

// Uygulanamayan kayıt listede bu kadar kalır.
const ISLENEMEYEN_GUN = 30;
const ISLENEMEYEN_SINIRI = 200;

// Bugünkü komutla aynı yetki, kapsam ve kural. Aynı hedefin aynı günden geçerli bekleyen kaydının yerine geçer.
export async function ileriDegisiklikYaz(db: Db, kullanici: Kullanici, g: IleriDegisiklikGovdesi): Promise<void> {
  await satirlariDenetle(db, kullanici, g.satirlar);
  const bugun = tarihEkle((await s.duzenGecmisiniKilitle(db)).dun, 1);
  if (g.ilkGun <= bugun) throw dogrulama('İlk gün en erken yarın olabilir.', 'ilkGun');
  if (g.ilkGun > tarihEkle(bugun, AZAMI_GUN)) throw dogrulama('İlk gün en çok bir yıl sonrası olabilir.', 'ilkGun');
  const once = await duzenDonemleriniOku(db);
  const { bekleyenler, okunamayanlar } = await s.duzenTablolari(db);
  // Okunamayan kaydın hedefi de okunamaz; aynı hedefe yazılacak yeni kaydın önünde durmasın.
  await s.ileriKapat(db, okunamayanlar.map((x) => x.id), 'islenemedi', kullanici.id);
  const yeni = new Set(g.satirlar.map(duzeltmeHedefi));
  const eski = bekleyenler.filter((b) => b.ilkGun === g.ilkGun && yeni.has(duzeltmeHedefi(b.satir)));
  await s.ileriKapat(db, eski.map((b) => b.id), 'iptal', kullanici.id);
  await s.ileriEkle(db, g.ilkGun, g.satirlar, kullanici.id);
  await duzenFarkiniDuyur(db, once);
}

// Verilen satırların hepsi iptal edilir ya da hiçbiri. Günü gelen kayıt iptal edilemez: o günün üretimi yeni düzenle yürümüştür, düzeltme
// geçmiş düzeltmesiyle yapılır.
export async function ileriDegisiklikIptal(db: Db, kullanici: Kullanici, { kayitlar }: IleriIptalGovdesi): Promise<void> {
  const { dun } = await s.duzenGecmisiniKilitle(db);
  const idler = kayitlar.map((k) => k.id);
  const bulunan = await s.ileriDegisiklikler(db, idler);
  if (bulunan.length < idler.length) throw bulunamadi('Değişiklik bulunamadı.');
  await geriAlmaDenetle(db, kullanici, bulunan.flatMap((k) => (k.satir === null ? [] : [k.satir])));
  const okunan = new Map(kayitlar.map((k) => [k.id, k.surum]));
  if (bulunan.some((k) => k.satir === null || k.durum !== 'bekliyor' || k.surum !== okunan.get(k.id) || k.ilkGun <= tarihEkle(dun, 1))) throw cakisma('Bu değişiklik artık beklemiyor.');
  const once = await duzenDonemleriniOku(db);
  await s.ileriKapat(db, idler, 'iptal', kullanici.id);
  await duzenFarkiniDuyur(db, once);
}

// Bekleyenler ilk gün sırasıyla, sonra son günlerde uygulanamayanlar. Günü gelip uygulanan kayıt artık bugünkü düzendir, listede yoktur.
// Birlikte yazılan satırlar (aynı kişi, ilk gün ve an) tek kayıttır.
export async function ileriListesi(db: Db, kullanici: Kullanici): Promise<IleriListesi> {
  const { gunuGelen, ileri, okunamayanlar } = await duzeniOku(db);
  type Satir = s.CozulmusIleri & { durum: 'bekliyor' | 'islenemedi'; uygulanir: boolean };
  const satirlar: Satir[] = [
    ...ileri.flatMap((a) => [...a.gecerli, ...a.gecersiz].sort((x, y) => x.id - y.id).map((k): Satir => ({ ...k, durum: 'bekliyor', uygulanir: a.gecerli.includes(k) }))),
    ...[...gunuGelen.flatMap((a) => a.gecersiz), ...okunamayanlar, ...await s.islenemeyenler(db, ISLENEMEYEN_GUN, ISLENEMEYEN_SINIRI)].map((k): Satir => ({ ...k, durum: 'islenemedi', uygulanir: false })),
  ];
  if (satirlar.length === 0) return { degisiklikler: [] };
  const g = await satirGosterimi(db, kullanici, satirlar.flatMap((k) => (k.satir === null ? [] : [k.satir])), satirlar.map((k) => k.yazanId));
  const gruplar = new Map<string, Satir[]>();
  for (const k of satirlar) {
    const anahtar = [k.durum, k.ilkGun, k.yazanId, k.yazildi].join(' ');
    gruplar.set(anahtar, [...(gruplar.get(anahtar) ?? []), k]);
  }
  return {
    degisiklikler: [...gruplar.values()].flatMap((l) => {
      const gorunen = l.filter((k) => (k.satir === null ? g.tesisYazar : g.gorunur(k.satir)));
      const [ilk] = gorunen;
      if (ilk === undefined) return [];
      return [{
        ilkGun: ilk.ilkGun, yazan: g.kisiAdi(ilk.yazanId), yazildi: ilk.yazildi, durum: ilk.durum,
        satirlar: gorunen.map((k) => ({ id: k.id, surum: k.surum, satir: k.satir, hedefAd: k.satir === null ? null : g.hedefAdi(k.satir), uygulanir: k.uygulanir })),
        iptalEdilebilir: ilk.durum === 'bekliyor' && g.hepsiniYazar(l.flatMap((k) => (k.satir === null ? [] : [k.satir]))),
      }];
    }),
  };
}

export interface PlanDuzeni extends Pick<TakvimCevabi, 'vardiyalar' | 'matris' | 'kisiVardiyalari' | 'vardiyaGunleri' | 'departmanVardiyalari' | 'varsayilanVardiyaId'> {
  // Düzenin geçerli olduğu ilk gün; sonraki dönemin ilk gününden önceki günde biter, sonuncusu açıktır.
  ilkGun: string;
}

const planDuzeni = (ilkGun: string, d: Duzen, surumler: ReadonlyMap<number, number>): PlanDuzeni => ({
  ilkGun, vardiyalar: vardiyaCevabi(d, surumler), matris: [...d.matris], vardiyaGunleri: [...d.vardiyaGunleri], varsayilanVardiyaId: d.varsayilanVardiya,
  kisiVardiyalari: [...d.kisiVardiyasi].map(([kisiId, vardiyaId]) => ({ kisiId, vardiyaId })),
  departmanVardiyalari: [...d.departmanVardiyasi].map(([departmanNo, vardiyaId]) => ({ departmanNo, vardiyaId })),
});

// Planın okuduğu düzenler, tek anlık görüntüden: bugün; dün (yalnız çalışma saati bugünkünden farklıysa, dün başlayıp bugüne sarkan gece
// vardiyası için; geçmiş düzeltmeleri dahil) ve bugünden sonra başlayan dönemler.
export async function planDuzenleri(db: Db): Promise<{ bugun: string; bugunku: PlanDuzeni; dunku: PlanDuzeni | null; ileri: PlanDuzeni[] }> {
  const { bugun, bugunku, dunku, ileri, surumler } = await duzenDonemleriniOku(db);
  return {
    bugun, bugunku: planDuzeni(bugun, bugunku, surumler),
    dunku: duzenFarki(dunku, bugunku) === null ? null : planDuzeni(tarihEkle(bugun, -1), dunku, surumler),
    ileri: ileri.map((d) => planDuzeni(d.ilkGun, d.duzen, surumler)),
  };
}
