// Plana al (4316 K2-K8): Sevk planı haftasındaki "Plana alınacak" kalemler tek komutla bir güne iş olur. Kural kopyalanmaz (K7):
// serbest bırakma (erken çıkış ve gerekçe izi dahil) tum-isler.ts'in, işe çevirme servis.ts'in, iş gövdesi Hazırla adımıyla ortak
// paylasilan/sevkiyat-is.ts'in işlevidir. Uç tek işlemdedir: bir kalemin reddi bütün komutu geri alır (K6).
import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import { hizliIsGovdesi } from '#paylasilan/sevkiyat-is.ts';
import { isGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { PlanaAlCevabi, PlanaAlGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { planDegistirilebilir } from './kurallar.ts';
import { bekleyeniIseCevir, bekleyenleriListele } from './servis.ts';
import { emirlerinSatisSatirlari, fazlaSevkDenetle, kalemlerinSatisSatirlari, satisSatirlariniKilitle } from './fazla-sevk.ts';
import { takvimSatirininKalemi } from '../siparisler/disari.ts';
import { ustKayitPartileri } from '../uretim-emirleri/disari.ts';
import * as sorgu from './sorgular.ts';
import { serbestBirak } from './tum-isler.ts';
import type { Yazan } from './tum-isler.ts';

export const FIRMA_TASIYOR = 'Bu kalemi firma taşıyor; önce Sevkiyat işlerinden taşımayı değiştirin.';
export const ONAYLI_GUN = 'Bu günün planı onaylı; plana almak için önce onayı kaldırın ya da başka gün seçin.';
export const GECMIS_GUN = 'Geçmiş güne plana alınmaz.';
export const ADAY_DEGIL = 'Kalem artık plana alınacak durumda değil; listeyi yenileyin.';

export async function planaAl(db: Db, yazan: Yazan, govde: PlanaAlGovdesi, verilenBugun?: string): Promise<PlanaAlCevabi> {
  const tarih = govde.tarih;
  if (tarih < (verilenBugun ?? await sorgu.bugun(db))) throw gecersiz(GECMIS_GUN);
  // Gün planı kilitlenir: onay bu komutla aynı anda koşmaz. Bütünü onaylı eski güne iş açılmaz (K4, K6); araç onaylı güne açılır, iş araç bekler.
  const plan = await sorgu.planKilitle(db, tarih);
  if (plan !== null && !planDegistirilebilir(plan.onaylandi)) throw gecersiz(ONAYLI_GUN);

  await anahtarSatirlariniKilitle(db, govde.anahtarlar);

  // Ürün anahtarının (emir) kök kalemi varsa serbest bırakma o kalemi yazar; o da aynı denetimden geçer (K5, K8; Risk D3 m1):
  // firma taşımalı kök kalem 'biz'e çevrilmez, işli kök kalem ikinci işe dönmez.
  const kokler = new Map<string, number>();
  // Emir numarası sırasıyla kilitlenir: ters sırada gelen iki istek birbirini kilitlemez.
  const urunler = govde.anahtarlar.filter((a) => a.startsWith('urun:')).sort((x, y) => Number(x.slice(5)) - Number(y.slice(5)));
  for (const a of urunler) {
    const kok = await sorgu.urunKokKalemi(db, Number(a.slice(5)));
    if (kok !== null) kokler.set(a, kok.id);
  }
  const kalemIdOf = (a: string): number | undefined => (a.startsWith('kalem:') ? Number(a.slice(6)) : kokler.get(a));
  // Var olan kalemler önce kilitlenir, durumları kilitten sonra okunur (K5): aynı kalemi iki istek iki işe çeviremez.
  const kalemIdleri = govde.anahtarlar.flatMap((a) => { const id = kalemIdOf(a); return id === undefined ? [] : [id]; });
  const kilitli = new Map((await sorgu.kalemleriKilitle(db, kalemIdleri)).map((k) => [k.id, k]));
  const birakilacak: string[] = [];
  const birakilmis: number[] = [];
  for (const a of govde.anahtarlar) {
    const kalemId = kalemIdOf(a);
    if (kalemId === undefined) { birakilacak.push(a); continue; }
    const k = kilitli.get(kalemId);
    if (k === undefined || k.kaldirildi !== null || k.isId !== null || k.depoZamani !== null) throw cakisma(ADAY_DEGIL);
    if (k.tasima === 'firma') throw gecersiz(FIRMA_TASIYOR);
    // Serbest bırakılmış (sevke gönderilmiş) kalem yeniden bırakılmaz; yalnız işe çevrilir.
    if (k.serbestZamani !== null) birakilmis.push(k.id); else birakilacak.push(a);
  }
  const birakis = birakilacak.length === 0 ? { kalemIdleri: [], uyarilar: [] } : await serbestBirak(db, yazan, { anahtarlar: birakilacak, tasima: 'biz', erkenGerekce: govde.erkenGerekce ?? null });
  const yeni = birakis.kalemIdleri;

  const liste = new Map((await bekleyenleriListele(db)).map((b) => [b.id, b]));
  const isIdleri: number[] = [];
  const noktasiz: number[] = [];
  const iseGiren: number[] = [];
  for (const id of [...birakilmis, ...yeni]) {
    const b = liste.get(id);
    // Hazır olmayan kalem gerekçesiz bırakılmaz (serbestBirak reddeder); listede yoksa çıkamaz demektir.
    if (b === undefined) throw cakisma(ADAY_DEGIL);
    const is = hizliIsGovdesi(b, tarih);
    // K3: noktasız firmanın kalemi serbest kalır (bekleme listesinde uyarıyla görünür), iş açılmaz.
    if (is === null) { noktasiz.push(id); continue; }
    isIdleri.push((await bekleyeniIseCevir(db, id, isGovdesi.parse(is))).id);
    iseGiren.push(id);
  }
  // 4819: bütün kalemlerin fazlası birlikte sorulur; onaysız fazlada hiçbir kalem yazılmaz.
  await fazlaSevkDenetle(db, yazan.kisiId, iseGiren, govde.fazlaOnayi);
  const uyarilar = birakis.uyarilar;
  return uyarilar.length > 0 ? { isIdleri, noktasiz, uyarilar } : { isIdleri, noktasiz };
}

// Satış satırları kalemlerden önce kilitlenir (fazla-sevk.ts). Üst kaydın partileri başka satıra bağlı olabilir; açılan partiler de kilitlenir.
async function anahtarSatirlariniKilitle(db: Db, anahtarlar: readonly string[]): Promise<void> {
  const kimlikler = (tur: string): number[] => anahtarlar.flatMap((a) => (a.startsWith(`${tur}:`) ? [Number(a.slice(tur.length + 1))] : []));
  const satirlar = kimlikler('siparis');
  for (const id of kimlikler('takvim')) {
    const satirId = await takvimSatirininKalemi(db, id);
    if (satirId !== null) satirlar.push(satirId);
  }
  const emirler = kimlikler('urun');
  const partiler = [...(await ustKayitPartileri(db, emirler)).values()].flat();
  satirlar.push(...await emirlerinSatisSatirlari(db, [...emirler, ...partiler]), ...await kalemlerinSatisSatirlari(db, kimlikler('kalem')));
  await satisSatirlariniKilitle(db, satirlar);
}
