// 5818: satışın her iade için verdiği "yenisi gönderilecek mi" kararı ve iadenin kabulünde, düzeltilmesinde, geri gönderilmesinde siparişe yansıması.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, onayGerekli } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { adetBirimiMi } from '#paylasilan/fazla-miktari.ts';
import type { SiparisIadeKarariGovdesi, SiparisIadeleriCevabi, SiparisIadesiSatiri } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { siparisSatirlariniKilitle } from '../siparis-adedi.ts';
import { siparisDegistiBildir } from '../siparis-olaylari.ts';
import { kalemler as siparisKalemleri, kalemleriGetir, siparisiAcan, siparisKilitle, siparisleriGetir, takvimleriGetir } from '../sorgular.ts';
import { grupla, IADE_KARARI_DEGISTI, iadeHali, iadeKarariReddi, kalemKalani, tasinanKarar, type KalemIadesi } from './kurallar.ts';
import { iadeleriHesapla, kalemIadeleri, kararHali, type SiparisIadesi } from './okuma.ts';
import * as sorgular from './sorgular.ts';
import { acikYerineEmirleri, yerineEmriAc, yerineEmriAcabilir, yerineKilidi, yerineUretimleri } from './yerine-uretim.ts';

export async function siparisIadeleri(db: Db, kullanici: Kullanici, siparisId: number): Promise<SiparisIadeleriCevabi> {
  const [siparis] = await siparisleriGetir(db, [siparisId]);
  if (siparis === undefined) throw bulunamadi('Sipariş bulunamadı.');
  const satirlar = await siparisKalemleri(db, siparisId);
  const iadeler = await kalemIadeleri(db, satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzeme_no })));
  const iadeli = satirlar.filter((k) => iadeler.has(k.id));
  const takvimler = await takvimleriGetir(db, iadeli.map((k) => k.id));
  const kartlar = await malzemeOzetleri(db, iadeli.map((k) => k.malzeme_no));
  const uretimler = await yerineUretimleri(db, iadeli, iadeler, siparis.durum === 'onayli');
  const kisiler = await kisiAdlari(db, [...new Set([...iadeler.values()].flatMap((k) => k.iadeler.flatMap((x) => x.kararlar.map((y) => y.kisiId))))]);
  return {
    gonderilebilir: siparis.durum === 'onayli', emirAcabilir: yerineEmriAcabilir(kullanici),
    kalemler: iadeli.map((k) => {
      const i = iadeler.get(k.id)!;
      return {
        satirId: k.id, birim: kartlar.get(k.malzeme_no)?.birim ?? null, giden: i.giden, ...kalemKalani(Number(k.miktar), i.giden, i),
        donen: i.donen, bekleyen: i.bekleyen, gonderilecek: i.gonderilecek, yerineBekleyen: i.yerineBekleyen, uretim: uretimler.get(k.id) ?? null,
        iadeler: i.iadeler.map(({ iade, eski, kararlar }): SiparisIadesiSatiri => ({
          malKabulSatiriId: iade.malKabulSatiriId, malKabulId: iade.malKabulId, malKabulNo: iade.malKabulNo, an: iade.an, lotNo: iade.lotNo,
          teslimSira: takvimler.find((t) => t.id === iade.takvimId)?.sira ?? null, neden: iade.neden, aciklama: iade.aciklama,
          miktar: iade.miktar, geriGonderilen: iade.geriGonderilen, ...iadeHali({ miktar: iade.miktar, geriGonderilen: iade.geriGonderilen, karar: kararHali(kararlar[0]) }),
          eski: eski && kararlar.length === 0,
          kararlar: kararlar.map((y) => ({ id: y.id, gonderilecek: Number(y.gonderilecek), gonderilmeyecek: Number(y.gonderilmeyecek), neden: y.neden, aciklama: y.aciklama, kisi: kisiler.get(y.kisiId) ?? null, an: y.an })),
        })),
      };
    }),
  };
}

const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
export async function iadeKarariVer(db: Db, kullanici: Kullanici, siparisId: number, g: SiparisIadeKarariGovdesi): Promise<SiparisIadeleriCevabi> {
  if (g.emirAdedi !== undefined) await yerineKilidi(db, siparisId);
  const siparis = await siparisKilitle(db, siparisId);
  if (siparis === null) throw bulunamadi('Sipariş bulunamadı.');
  const satirlar = await siparisKalemleri(db, siparisId);
  await siparisSatirlariniKilitle(db, kullanici, siparisId, satirlar.map((k) => k.id));
  const iadeler = await kalemIadeleri(db, satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzeme_no })));
  const kalem = satirlar.find((k) => iadeler.get(k.id)?.iadeler.some((x) => x.iade.malKabulSatiriId === g.malKabulSatiriId));
  if (kalem === undefined) throw bulunamadi('İade bulunamadı; belgesi düzeltilmiş olabilir.');
  const once = iadeler.get(kalem.id)!;
  const kayit = once.iadeler.find((x) => x.iade.malKabulSatiriId === g.malKabulSatiriId)!;
  const son = kayit.kararlar[0];
  if ((son?.id ?? null) !== g.sonKararId) throw cakisma(IADE_KARARI_DEGISTI);
  const birim = (await malzemeOzetleri(db, [kalem.malzeme_no])).get(kalem.malzeme_no)?.birim ?? null;
  const yeni = { gonderilecek: Number(g.gonderilecek), gonderilmeyecek: Number(g.gonderilmeyecek), neden: Number(g.gonderilmeyecek) > 0 ? g.neden : null, aciklama: g.aciklama };
  const ret = iadeKarariReddi(yeni, {
    donen: iadeHali({ miktar: kayit.iade.miktar, geriGonderilen: kayit.iade.geriGonderilen, karar: null }).donen, tam: adetBirimiMi(birim ?? 'adet'), birim, kapali: siparis.durum !== 'onayli',
  });
  if (ret !== null) throw dogrulama(ret.mesaj, ret.alan);
  const baslangic = yeni.gonderilecek > 0 && son !== undefined && Number(son.gonderilecek) > 0 ? son.baslangic : null;
  const fazla = (i: KalemIadesi): number => kalemKalani(Number(kalem.miktar), once.giden, i).fazla;
  const sonra = iadeleriHesapla(once.iadeler.map((x) => (x !== kayit ? x : {
    ...x, kararlar: [{ id: 0, malKabulSatiriId: g.malKabulSatiriId, siparisSatiriId: kalem.id, gonderilecek: g.gonderilecek, gonderilmeyecek: g.gonderilmeyecek, neden: yeni.neden, aciklama: null, baslangic, kisiId: kullanici.id, an: '' }],
  })), once.sevkler);
  if (fazla(sonra) > fazla(once) && g.gorulenFazla !== fazla(sonra)) {
    throw onayGerekli(`Bu kararla ${sayi(fazla(sonra))} ${birim ?? 'adet'} fazla görünecek: siparişten çok gönderilmiş olacak.`, { iadeFazlasi: fazla(sonra) });
  }
  await sorgular.iadeKarariYaz(db, { malKabulSatiriId: g.malKabulSatiriId, siparisSatiriId: kalem.id, ...yeni, baslangic, kisiId: kullanici.id });
  const acilanEmir = g.emirAdedi === undefined ? null
    : await yerineEmriAc(db, kullanici, { kalem, iade: sonra, kararAdedi: yeni.gonderilecek, gorulenAdet: g.emirAdedi, onayli: siparis.durum === 'onayli' });
  await siparisDegistiBildir(db, { siparisId, kullanici });
  await iadeIsiniGuncelle(db, kullanici.id, siparisId, false);
  return { ...await siparisIadeleri(db, kullanici, siparisId), ...(acilanEmir === null ? {} : { acilanEmir }) };
}

// Karar bekleyen iadesi olan siparişin tek işi vardır: siparişi açana gider, bütün iadelerin kararı verilince ya da iade kalkınca kapanır.
async function iadeIsiniGuncelle(db: Db, kisiId: number, siparisId: number, yeniIade: boolean): Promise<void> {
  const [siparis] = await siparisleriGetir(db, [siparisId]);
  if (siparis === undefined || siparis.durum === 'iptal') return;
  const satirlar = await siparisKalemleri(db, siparisId);
  const iadeler = await kalemIadeleri(db, satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzeme_no })));
  const bekleyenler = satirlar.flatMap((k) => { const b = iadeler.get(k.id)?.bekleyen ?? 0; return b > 0 ? [{ k, b }] : []; });
  if (bekleyenler.length === 0) {
    await bildirimKapat(db, { tur: 'siparisler.iade-karari-bekliyor', kaynakKimlik: String(siparisId), karar: { sonuc: 'onaylandi', kisiId } });
    return;
  }
  const acan = yeniIade ? await siparisiAcan(db, siparisId) : null;
  if (acan === null) return;
  const kartlar = await malzemeOzetleri(db, bekleyenler.map(({ k }) => k.malzeme_no));
  await bildirimGonder(db, {
    tur: 'siparisler.iade-karari-bekliyor', kayitNo: siparis.no, baslik: `İade kararı bekleyen sipariş: ${siparis.no}`,
    metin: `${bekleyenler.map(({ k, b }) => `Kalem ${String(k.sira)}: ${sayi(b)} ${kartlar.get(k.malzeme_no)?.birim ?? 'adet'} iade geldi`).join('; ')}. Yenisi gönderilecek mi?`,
    yol: `/siparisler/${String(siparisId)}`, kaynakKimlik: String(siparisId), kisiler: [acan],
  });
}
const siparisleri = async (db: Db, iadeler: readonly SiparisIadesi[]): Promise<number[]> =>
  [...new Set((await kalemleriGetir(db, [...new Set(iadeler.map((x) => x.satirId))])).map((k) => k.siparis_id))].sort((a, b) => a - b);

export async function iadeKabulEdildi(db: Db, kullanici: Pick<Kullanici, 'id'>, iadeler: readonly SiparisIadesi[]): Promise<void> {
  for (const id of await siparisleri(db, iadeler)) await iadeIsiniGuncelle(db, kullanici.id, id, true);
}

// Düzeltilen belgenin kararı, aynı sevke bağlı yeni satırlara taşınır; yeni adede sığmayan kısım düşer. Aynı sevkten iki lot varsa sırayla dağılır.
export async function iadeDuzeltildi(db: Db, kullanici: Pick<Kullanici, 'id'>, eski: readonly SiparisIadesi[], yeni: readonly SiparisIadesi[]): Promise<void> {
  const kararlar = grupla(await sorgular.iadeKararlari(db, eski.map((x) => x.malKabulSatiriId)), (k) => k.malKabulSatiriId);
  const bos = new Map(yeni.map((x) => [x, x.miktar]));
  for (const e of eski) {
    const k = kararlar.get(e.malKabulSatiriId)?.[0];
    if (k === undefined) continue;
    let kalan = { gonderilecek: Number(k.gonderilecek), gonderilmeyecek: Number(k.gonderilmeyecek) };
    for (const y of yeni.filter((x) => x.satirId === e.satirId && x.takvimId === e.takvimId)) {
      const yer = bos.get(y)!;
      if (yer <= 0 || kalan.gonderilecek + kalan.gonderilmeyecek <= 0 || yer < y.miktar) continue;
      const t = tasinanKarar(kalan, yer);
      kalan = t.kalan;
      bos.set(y, 0);
      await sorgular.iadeKarariYaz(db, {
        malKabulSatiriId: y.malKabulSatiriId, siparisSatiriId: y.satirId, gonderilecek: t.gonderilecek, gonderilmeyecek: t.gonderilmeyecek,
        neden: t.gonderilmeyecek > 0 ? k.neden : null, aciklama: k.aciklama, baslangic: t.gonderilecek > 0 ? k.baslangic : null, kisiId: k.kisiId,
      });
    }
  }
  for (const siparisId of await siparisleri(db, [...eski, ...yeni])) {
    await siparisDegistiBildir(db, { siparisId, kullanici });
    await iadeIsiniGuncelle(db, kullanici.id, siparisId, yeni.length > 0);
  }
}

// Kalite iadeyi müşteriye geri gönderdi: o adet yine müşteridedir, yenisi istenmez. Verilmiş "gönderilecek" kararı düştüyse siparişi açan öğrenir.
export async function iadeGeriGonderildi(db: Db, kullanici: Pick<Kullanici, 'id'>, once: readonly SiparisIadesi[], sonra: readonly SiparisIadesi[]): Promise<void> {
  const kararlar = grupla(await sorgular.iadeKararlari(db, sonra.map((x) => x.malKabulSatiriId)), (k) => k.malKabulSatiriId);
  const dusen = sonra.flatMap((x) => {
    const [k, e] = [kararHali(kararlar.get(x.malKabulSatiriId)?.[0]), once.find((o) => o.malKabulSatiriId === x.malKabulSatiriId)];
    const fark = e === undefined ? 0 : iadeHali({ ...e, karar: k }).gonderilecek - iadeHali({ ...x, karar: k }).gonderilecek;
    return fark > 0 ? [{ satirId: x.satirId, fark }] : [];
  });
  for (const siparisId of await siparisleri(db, sonra)) {
    await siparisDegistiBildir(db, { siparisId, kullanici });
    await iadeIsiniGuncelle(db, kullanici.id, siparisId, false);
    const satirlar = (await siparisKalemleri(db, siparisId)).flatMap((k) => dusen.filter((d) => d.satirId === k.id).map((d) => ({ k, fark: d.fark })));
    const [acan, [siparis]] = [await siparisiAcan(db, siparisId), await siparisleriGetir(db, [siparisId])];
    if (satirlar.length === 0 || acan === null || siparis === undefined) continue;
    const kartlar = await malzemeOzetleri(db, satirlar.map(({ k }) => k.malzeme_no));
    const emirler = await acikYerineEmirleri(db, satirlar.map(({ k }) => k.id));
    await bildirimGonder(db, {
      tur: 'siparisler.iade-yerine-gonderim-dustu', kayitNo: siparis.no, baslik: `İade müşteriye geri gönderildi: ${siparis.no}`,
      metin: `${satirlar.map(({ k, fark }) => `Kalem ${String(k.sira)}: ${sayi(fark)} ${kartlar.get(k.malzeme_no)?.birim ?? 'adet'}`).join('; ')} için yenisi artık beklenmiyor.${emirler.length === 0 ? '' : ` Yerine açılmış ${emirler.join(', ')} duruyor; gerekmiyorsa iptal edin.`}`,
      yol: `/siparisler/${String(siparisId)}`, kaynakKimlik: String(siparisId), kisiler: [acan], haric: kullanici.id,
    });
  }
}
