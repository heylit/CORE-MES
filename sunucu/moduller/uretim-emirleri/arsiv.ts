import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, eskiSurum } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { ArsivOnizlemeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { emirIptalBildir } from './emir-olaylari.ts';
import { ONERI_ARSIV_NEDENI, EMIR_YOK, acikEmirIhlali, arsivFirmasizFasonda, arsivIhlali, arsivUyarilari } from './kurallar.ts';
import { kararSayaclari } from './servis.ts';
import { emirlerinOnerileriniDusur } from './rework-onerisi/bildirim.ts';
import { bekleyenOneriSayisi } from './rework-onerisi/sorgular.ts';
import * as s from './sorgular.ts';
import { ustKaydiKapat } from './ust-kayit.ts';
import { iptaldeUstuKilitle, iptalKolunAdediniDus } from './is-emri-servis.ts';
import { smartesYazariyla } from './smartes-kaynagi.ts';
import { smartesKapanisEngeli } from './smartes-kapanis.ts';
import { acikCalismalar, enIleriSaglam, fasondaKalanlar } from './sorgular/arsiv/sorgular.ts';
import { acilmamisTelafi } from './telafi.ts';
import type { UstEmirSatiri } from './sorgular.ts';

// 2721 3/3: kim arşive alır; önizleme de aynı yetkiyle okunur.
export const ARSIV_YETKISI = 'uretim-emirleri.iptal' as const;

// 2721: başlamış emir silinmez, arşive alınır. Önizleme ile komut aynı durumu okur: ekranın gösterdiği engel komutun reddidir.
// 2731 b: kararsız hatalı kaydın açtığı kol engel değildir; emirle birlikte arşive gider, kararı arşivde verilir.
export async function arsivDurumu(db: Db, e: UstEmirSatiri, kilit: boolean) {
  const adimlar = await s.isEmirleriGetir(db, [e.id]);
  const hatalilar = await s.hataliKayitlariGetir(db, { acik: true, emirId: e.id });
  const acikKollar = (await s.altPartilerGetir(db, [e.id])).filter((k) => k.ustEmirId === e.id && acikEmirIhlali(k.durum, false) === null);
  const hataliKolu = new Set(hatalilar.filter((h) => h.uretimEmriId === e.id && h.hedefEmirId !== e.id).map((h) => h.hedefEmirId));
  const hataliKollari = acikKollar.filter((k) => hataliKolu.has(k.id)).map((k) => k.id);
  const acikKolVar = acikKollar.some((k) => !hataliKolu.has(k.id));
  const fasonda = await fasondaKalanlar(db, e.id);
  const fasondaAdet = fasonda.reduce((t, f) => t + f.adet, 0);
  const firmasiz = fasonda.find((f) => adimlar.some((a) => a.id === f.isEmriId && a.fasonFirmasiz));
  const engel = await smartesKapanisEngeli(db, e, kilit)
    ?? arsivIhlali({ durum: e.durum, arsiv: e.arsiv, baslamisAdimVar: adimlar.some((a) => a.durum !== 'bekliyor'), acikKolVar, smartesKaynakli: e.smartesYonetiyor })
    ?? (firmasiz === undefined ? null : arsivFirmasizFasonda(firmasiz.opNo, firmasiz.adet));
  return { adimlar, fasonda, fasondaAdet, hataliAcik: hatalilar.length, hataliKollari, acikKolSayisi: acikKollar.length, engel };
}

async function ustEmir(db: Db, id: number, kilit: boolean): Promise<UstEmirSatiri> {
  const e = await s.ustEmirBul(db, id, kilit);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  return e;
}

export async function arsivOnizleme(db: Db, id: number): Promise<ArsivOnizlemeCevabi> {
  const e = await ustEmir(db, id, false);
  const { adimlar, fasonda, fasondaAdet, hataliAcik, hataliKollari, engel } = await arsivDurumu(db, e, false);
  const calismalar = await acikCalismalar(db, id);
  const adlar = await kisiAdlari(db, calismalar.flatMap((c) => c.kisiIdleri));
  const calisan = calismalar.map((c) => {
    const adim = adimlar.find((a) => a.id === c.isEmriId) ?? null;
    const kisiler = c.kisiIdleri.map((k) => adlar.get(k) ?? null).filter((x): x is string => x !== null);
    return { opNo: adim?.opNo ?? null, ad: adim?.ad ?? null, operator: kisiler.length === 0 ? null : kisiler.join(', ') };
  });
  const hurda = (await s.hurdaToplamlariGetir(db, [id]))[0]?.hurda ?? 0;
  const saglam = await enIleriSaglam(db, id);
  const kararBekleyen = (await kararSayaclari(db, [id])).get(id)?.kararBekliyor ?? 0;
  const fasondakiler = fasonda.map((f) => ({ opNo: f.opNo, adet: f.adet }));
  return {
    surum: e.surum, calisan, saglam: saglam?.adet ?? null, hurda, kararBekleyen, fasonda: fasondakiler, hataliAcik, engel,
    uyarilar: arsivUyarilari({ calisan: calisan.map((c) => ({ opNo: c.opNo, operator: c.operator })), saglam, hurda, kararBekleyen, fasondaAdet, hataliAcik, acilmamisTelafi: await acilmamisTelafi(db, id), reworkOnerisi: await bekleyenOneriSayisi(db, [id, ...hataliKollari]) }),
  };
}

// Tek transaction (uç): açık kullanım ve katılım "duraklat" ile kapanır (duruş sayılmaz, terminalden düşer), süren iş emri "iptal" olur, sayım ve tüketim kalır;
// emir iptal olur ve iptal olayı yayılır (stok rezerveyi kaldırır, açık depo isteklerini iptal eder); kapanış açılır.
export async function arsiveAl(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<void> {
  // 4282: partinin arşivi üst kaydı kapatabilir; kilit sırası öteki kapanış yollarıyla aynı (önce üst kayıt).
  await iptaldeUstuKilitle(db, id);
  const e = await ustEmir(db, id, true);
  if (e.surum !== surum) throw eskiSurum();
  const { engel, hataliKollari } = await arsivDurumu(db, e, true);
  if (engel !== null) throw cakisma(engel);
  // 4677: kapıdan geçen SmartES emri senkronun işaretiyle yazılır.
  if (e.smartesYonetiyor) await smartesYazariyla(db, () => arsivle(db, kullanici, e, hataliKollari));
  else await arsivle(db, kullanici, e, hataliKollari);
}

// Kapıları çağıran denetler. kapanis: hiç başlamamış emrin kapanışı yoktur.
export async function arsivle(db: Db, kullanici: Pick<Kullanici, 'id'>, e: UstEmirSatiri, hataliKollari: readonly number[], kapanis = true): Promise<void> {
  const id = e.id;
  const an = await s.anAl(db);
  for (const c of await acikCalismalar(db, id)) {
    await s.olayEkle(db, id, kullanici.id, c.istasyonId, 'duraklat', null, an, c.isEmriId);
  }
  await s.emrinKullanimlariniKapat(db, id, kullanici.id, an);
  await s.emrinKatilimlariniKapat(db, id, an);
  await s.emrinSurenIsEmirleriniIptalEt(db, id, an);
  if ((await s.ustIptalYaz(db, id, e.surum)) === null) throw eskiSurum();
  await emirIptalBildir(db, { uretimEmriId: id, kisiId: kullanici.id });
  // Hatalı kolu yalnız kalite kararını bekler (adımı başlamamış): kökten sonra kilitlenir (küçük kimlik önce), kendi kapanışı açılmaz.
  for (const kolId of hataliKollari) {
    const kol = await s.ustEmirBul(db, kolId, true);
    if (kol === null || (await s.ustIptalYaz(db, kolId, kol.surum)) === null) throw eskiSurum();
    await emirIptalBildir(db, { uretimEmriId: kolId, kisiId: kullanici.id });
  }
  await emirlerinOnerileriniDusur(db, [id, ...hataliKollari], kullanici.id, ONERI_ARSIV_NEDENI);
  await iptalKolunAdediniDus(db, e);
  if (kapanis) await s.kapanisAc(db, id);
  await ustKaydiKapat(db, id);
}
