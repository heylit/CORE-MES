import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { KmGirisCevabi, KmGirisKaydi, KmIadeKarari, KmIadeKarariIstegi, KmIadeYenidenKontrolIstegi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { gkkBelgesi, girisKontroluUygula, type GirisKontroluSonucu } from '../stok/disari.ts';
import { gkkKarariBildir } from './gkk-bildirimi.ts';
import { hataliToplami, iadeKarariAsimi, iadeNcrSurdur, kararSatiriMetni, yenidenKontrolEngeli } from './iade-karari-kurallar.ts';
import { iadeninActigiMi, sikayetNotu } from './iade-sikayeti-kurallar.ts';
import { UYGUNSUZLUK_KOLEKSIYONU, girisNcrGovdesi, iadeNcrKimligi } from './kurallar.ts';
import { girisAciklamasi, girisCevabi, girisDurumlari, girisKaydi, iadeninAcikNcrsi, ncrNo, onayla, sistemNcrYaz, yeniNcrNo } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4892: müşteri iadesinin hatalı adedine adetli karar ve yeniden işlenenin yeniden kontrolü. Karar, stok hareketi ve uygunsuzluk aynı
// işlemdedir; biri yazılmazsa hiçbiri yazılmaz.
type Kararli = KmGirisKaydi & { iadeKarari: NonNullable<KmGirisKaydi['iadeKarari']> };
async function acikIade(db: Db, id: number): Promise<Kararli> {
  const k = await girisKaydi(db, id);
  if (k.iade !== true) throw cakisma('Adetli karar yalnız müşteri iadesinde verilir.');
  if (k.durum === 'gkk_bekliyor') throw cakisma('Önce giriş kontrolü (kabul ve hatalı miktar) verilir.');
  if (k.durum === 'kapandi' || !k.iadeKarari) throw cakisma('Bu iadenin kararı tamamlanmış.');
  return { ...k, iadeKarari: k.iadeKarari };
}

const STOK_SONUCU: Readonly<Record<KmIadeKarari, GirisKontroluSonucu | null>> = {
  kabul: 'serbest', sartli_kabul: 'sartli', yeniden_isle: null, hurda: 'hurda', geri_gonder: 'musteriye_iade',
};
const yazi = (m: string): string => m.replace(/\.0+$/, '').replace('.', ',');
type Uygunsuzluk = NonNullable<Awaited<ReturnType<typeof iadeninAcikNcrsi>>>;
// Uygunsuzluğa birden çok iade bağlı olabilir; kayıt hepsinin kararı bitince kapanır.
async function uygunsuzluguSurdur(db: Db, kullanici: Kullanici, ncr: Uygunsuzluk, ek: string, ciddiyet: string | null): Promise<void> {
  const satirlar = await sorgular.ncrninIadeSatirlari(db, ncr.kimlik);
  const bitti = [...(await girisDurumlari(db, satirlar)).values()].every((d) => d === 'kapandi');
  const hatali = hataliToplami((await sorgular.girisKararlari(db, satirlar)).map((x) => x.hataliMiktar));
  // Elle açılmış şikâyetin kararı ve kapanışı kalitecinindir; iadenin kararı yalnız not düşer.
  if (!iadeninActigiMi(ncr.kimlik)) {
    await sistemNcrYaz(db, kullanici, { ...ncr, govde: sikayetNotu(ncr.govde, ek) });
    return;
  }
  const govde = iadeNcrSurdur(ncr.govde, await sorgular.iadeKararlari(db, satirlar), { ek, ciddiyet, bitti, hatali });
  await onayla(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, ncr.kimlik, govde, ncr.surum, null, [], null);
}
// Kabulde kayıt açılmadıysa (yanlış ya da fazla gönderim) ilk karar açar.
async function uygunsuzlugu(db: Db, kullanici: Kullanici, k: KmGirisKaydi, ciddiyet: string): Promise<Uygunsuzluk> {
  const acik = await iadeninAcikNcrsi(db, k.malKabulSatirId);
  if (acik !== null) return acik;
  const kimlik = `${iadeNcrKimligi(k.malKabulSatirId)}-karar`;
  const no = await yeniNcrNo(db);
  const govde = {
    ...girisNcrGovdesi(
      { malKabulNo: k.malKabulNo, iade: true, malzemeKod: k.malzemeKod, malzemeAd: k.malzemeAd, partiEtiketi: k.partiEtiketi, tedarikciAdi: null, siparisNo: null, hataliMiktar: k.hataliMiktar ?? '0', gkkNot: null },
      { karar: 'red', ncrNo: no, ciddiyet, not: null }, kullanici.ad, tesisGunu(Date.now()),
    ), mrb: 'Karar bekliyor',
  };
  const { surum } = await onayla(db, kullanici, UYGUNSUZLUK_KOLEKSIYONU, kimlik, govde, null, null, [], null);
  return { kimlik, govde, surum };
}

async function bitinceBildir(db: Db, kullanici: Kullanici, belge: Awaited<ReturnType<typeof gkkBelgesi>>, id: number): Promise<void> {
  if (belge === null) return;
  const k = await girisKaydi(db, id);
  if (k.durum === 'kapandi') await gkkKarariBildir(db, kullanici, belge, k);
}

export async function iadeKarariVer(db: Db, kullanici: Kullanici, id: number, g: KmIadeKarariIstegi): Promise<KmGirisCevabi> {
  const belge = await gkkBelgesi(db, id);
  await sorgular.girisKilidi(db, id);
  const k = await acikIade(db, id);
  const asim = iadeKarariAsimi(g.satirlar.map((s) => s.miktar), k.iadeKarari.bekleyen);
  if (asim) throw cakisma(asim);
  const ncr = await uygunsuzlugu(db, kullanici, k, g.ciddiyet);
  const no = ncrNo(ncr.kimlik, ncr.govde);
  // Karar kayıttan önce yazılır: kaydın kapanışı bağlı iadenin kararının bittiğini arar.
  for (const s of g.satirlar) {
    await sorgular.iadeKarariYaz(db, { malKabulSatirId: id, asama: 'karar', karar: s.karar, miktar: s.miktar, saglam: null, hatali: null, irsaliyeNo: s.irsaliyeNo, not: s.not, ncrKimlik: ncr.kimlik, ncrNo: no, kisiId: kullanici.id });
  }
  const metin = g.satirlar.map((s) => kararSatiriMetni(s, k.birim)).join('\n');
  const ilk = k.iadeKarari.satirlar.length === 0 ? `Giriş kontrolü: ${yazi(k.hataliMiktar ?? '0')} ${k.birim ?? 'adet'} hatalı.${k.not === null ? '' : ` ${k.not}`}\n` : '';
  await uygunsuzluguSurdur(db, kullanici, ncr, `${ilk}${metin}`, g.ciddiyet);
  for (const s of g.satirlar) {
    const sonuc = STOK_SONUCU[s.karar];
    if (sonuc === null) continue;
    const irsaliye = s.irsaliyeNo === null ? '' : `İrsaliye ${s.irsaliyeNo}. `;
    await girisKontroluUygula(db, kullanici.id, { malKabulSatirId: id, partiId: k.partiId, kaynak: 'red', miktar: s.miktar, sonuc, aciklama: girisAciklamasi(k, `Kalite kararı ${no}`, `${irsaliye}${s.not}`) });
  }
  await bitinceBildir(db, kullanici, belge, id);
  return girisCevabi(db, id);
}

export async function iadeYenidenKontrol(db: Db, kullanici: Kullanici, id: number, g: KmIadeYenidenKontrolIstegi): Promise<KmGirisCevabi> {
  const belge = await gkkBelgesi(db, id);
  await sorgular.girisKilidi(db, id);
  const k = await acikIade(db, id);
  if (Number(k.iadeKarari.yenidenIslenen) <= 0) throw cakisma('Yeniden işlenen adet yok; önce "Yeniden işle" kararı verilir.');
  const engel = yenidenKontrolEngeli(g.saglam, g.hatali, k.iadeKarari.yenidenIslenen);
  if (engel) throw dogrulama(engel, 'saglam');
  const ncr = await uygunsuzlugu(db, kullanici, k, 'Majör');
  const no = ncrNo(ncr.kimlik, ncr.govde);
  await sorgular.iadeKarariYaz(db, { malKabulSatirId: id, asama: 'yeniden_kontrol', karar: null, miktar: null, saglam: g.saglam, hatali: g.hatali, irsaliyeNo: null, not: g.not, ncrKimlik: ncr.kimlik, ncrNo: no, kisiId: kullanici.id });
  await uygunsuzluguSurdur(db, kullanici, ncr, `Yeniden kontrol: ${yazi(g.saglam)} sağlam, ${yazi(g.hatali)} hatalı.${g.not === null ? '' : ` ${g.not}`}`, null);
  if (Number(g.saglam) > 0) {
    await girisKontroluUygula(db, kullanici.id, { malKabulSatirId: id, partiId: k.partiId, kaynak: 'red', miktar: g.saglam, sonuc: 'serbest', aciklama: girisAciklamasi(k, `Yeniden kontrol ${no}`, g.not) });
  }
  await bitinceBildir(db, kullanici, belge, id);
  return girisCevabi(db, id);
}
