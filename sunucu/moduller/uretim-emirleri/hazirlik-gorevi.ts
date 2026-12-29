import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  HazirlikCevabi, HazirlikDagitCevabi, HazirlikDagitGovdesi, HazirlikMatrisiCevabi, HazirlikProjesiGovdesi, HazirlikProjesiCevabi, HazirlikProjesiSecenekleri,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kisiAdlari, rolSecenekleri, rollerdekiKisiler } from '../kisiler/disari.ts';
import {
  hedefYerleri, hazirlikGerekmezleri, hazirlikGorevleri, hazirlikGorevleriAc, hazirlikIsEmriEklendi, hazirlikSablonlari, projeGetir, projeninHazirlikGorevleri, projeSecenekleri,
} from '../projeler/disari.ts';
import type { HazirlikHedefleri, HazirlikMaddeBilgisi, HazirlikPlani } from '../projeler/disari.ts';
import { gorunenIsEmirleri } from './gizli-adim.ts';
import { hazirliklar } from './hazirlik.ts';
import { gerekmezYazarMi } from './hazirlik-gerekmez.ts';
import { hazirlikMaddeTanimlari } from './hazirlik-maddeleri.ts';
import { UST_KAYIT_ISLEM, acikEmirIhlali, gorevinSistemHali } from './kurallar.ts';
import * as s from './sorgular.ts';

// 3396 a: emrin hazırlık görevleri projede açılır. Proje emrin projesi olabileceği gibi başka bir aktif proje de olabilir (emrin
// numarasına giren proje değişmez); görev emre ve iş emrine bağlıdır. Kapalı madde görev doğurmaz.
const EMIR_YOK = 'Üretim emri bulunamadı.';
// Adım işareti hücreyi yalnız görev açıkken bitirir: kontrol bekleyen görev bitirilirken adımlar işaretlenir ama hücre "kontrolde" kalır (Risk S1).
const ACIK_GOREV = new Set(['yapilacak', 'suruyor', 'bekliyor']);

async function acikMaddeler(db: Db): Promise<Map<string, HazirlikMaddeBilgisi>> {
  return new Map((await hazirlikMaddeTanimlari(db)).filter((m) => m.acik || m.durduran).map((m) => [m.kod, { ad: m.ad, isEmriDuzeyi: m.isEmriDuzeyi }]));
}

export async function emrinHazirlikGorevleriniAc(db: Db, kisiId: number, emirId: number, projeId: number, sablonId: number | null): Promise<number> {
  const e = await s.ustEmirBul(db, emirId, true);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const ihlal = acikEmirIhlali(e.durum, e.arsiv);
  if (ihlal !== null) throw cakisma(ihlal);
  // 4391: üst kayda (4282) hazırlık görevi açılmaz; partilerine açılır.
  if (e.ustKayit) throw cakisma(UST_KAYIT_ISLEM);
  const isEmirleri = (await s.isEmirleriGetir(db, [emirId])).map((i) => ({ id: i.id, opNo: i.opNo, operasyonTipiId: i.operasyonTipiId }));
  const r = await hazirlikGorevleriAc(db, kisiId, {
    projeId, sablonId, hedefler: [{ emriId: emirId, emirNo: e.emirNo, emirTuru: e.emirTuru, isEmirleri }], maddeler: await acikMaddeler(db),
    tarih: { baslangic: e.baslangic, bitis: e.teslim },
  });
  return r.eklenen;
}

// 3611: emre sonradan eklenen iş emri, emrin yeni biçimli açık hazırlık görevlerine adım olur (kontrolde ya da bitmiş görevde eski biçim tek görev).
export async function isEmriHazirligiEkle(db: Db, kisiId: number, emirId: number, isEmriId: number, opNo: number): Promise<number> {
  const e = await s.ustEmirBul(db, emirId, false);
  if (e === null) return 0;
  const ie = await s.isEmriBul(db, isEmriId);
  return hazirlikIsEmriEklendi(db, kisiId, { emriId: emirId, emirNo: e.emirNo, isEmriId, opNo, operasyonTipiId: ie?.operasyonTipiId });
}

export async function hazirlikProjesiKur(db: Db, kullanici: Kullanici, emirId: number, g: HazirlikProjesiGovdesi): Promise<HazirlikProjesiCevabi> {
  return { eklenen: await emrinHazirlikGorevleriniAc(db, kullanici.id, emirId, g.projeId, g.sablonId) };
}

export async function hazirlikProjesiSecenekleri(db: Db, emirId: number): Promise<HazirlikProjesiSecenekleri> {
  const e = await s.ustEmirBul(db, emirId, false);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const isEmirleri = (await s.isEmirleriGetir(db, [emirId])).map((i) => ({ id: i.id, opNo: i.opNo, operasyonTipiId: i.operasyonTipiId }));
  const maddeler = await acikMaddeler(db);
  const sablonlar = (await hazirlikSablonlari(db)).map((x) => {
    // 3611-1: kalemin emir türü ve operasyon süzgeci emre uymuyorsa o kalem görev doğurmaz; sayı ve özet süzülmüş hâlden gelir.
    const acik = x.kalemler.flatMap((k) => {
      const b = maddeler.get(k.madde);
      if (b === undefined) return [];
      const yer = hedefYerleri({ emirNo: e.emirNo, emirTuru: e.emirTuru, isEmirleri }, b.isEmriDuzeyi, false, k);
      return yer.length === 0 ? [] : [{ ...b, yer: yer.length, adim: yer.reduce((t, y) => t + y.adimlar.length, 0) }];
    });
    const tek = acik.filter((m) => !m.isEmriDuzeyi || isEmirleri.length === 0);
    const ie = acik.filter((m) => m.isEmriDuzeyi && isEmirleri.length > 0);
    const adimli = ie.filter((m) => m.adim > 0);
    const ayri = ie.filter((m) => m.adim === 0);
    const parcalar = [
      ...(adimli.length > 0 ? [`${adimli.map((m) => m.ad).join(', ')} (emir başına tek görev, ${String(Math.max(...adimli.map((m) => m.adim)))} iş emri adım)`] : []),
      ...(ayri.length > 0 ? [`${ayri.map((m) => m.ad).join(', ')} (iş emri başına görev)`] : []),
      ...(tek.length > 0 ? [`emir başına ${tek.map((m) => m.ad).join(', ')}`] : []),
    ];
    return { id: x.id, ad: x.ad, varsayilan: x.varsayilan, dogacak: acik.reduce((t, m) => t + m.yer, 0), ozet: parcalar.join(' ve ') };
  });
  return {
    emirNo: e.emirNo, emirProjeId: e.projeId, baslangic: e.baslangic, teslim: e.teslim,
    acikGorev: (await hazirlikGorevleri(db, [emirId])).length,
    projeler: (await projeSecenekleri(db)).map((p) => ({ id: p.id, kod: p.kod, ad: p.ad })),
    sablonlar,
  };
}

// --- Proje > Hazırlık (A) ---

const PROJE_YOK = 'Proje bulunamadı.';
type Atanan = { tur: 'kisi' | 'rol'; id: number; ad: string; kisiSayisi: number };

// Kişi ya da rol adları ve rolde kaç kişi olduğu (alıcı sayısı görünür; Risk K9).
async function atananCozucu(db: Db, kisiIdleri: readonly number[], rolIdleri: readonly number[]) {
  const kisiler = await kisiAdlari(db, [...new Set(kisiIdleri)]);
  const roller = new Map((await rolSecenekleri(db)).map((r) => [r.id, r.ad]));
  const sayilar = new Map<number, number>();
  for (const r of new Set(rolIdleri)) sayilar.set(r, (await rollerdekiKisiler(db, [r])).length);
  return (kisiId: number | null, rolId: number | null): Atanan | null => {
    if (kisiId !== null) return { tur: 'kisi', id: kisiId, ad: kisiler.get(kisiId) ?? 'Bilinmeyen kişi', kisiSayisi: 1 };
    if (rolId !== null) return { tur: 'rol', id: rolId, ad: roller.get(rolId) ?? 'Bilinmeyen rol', kisiSayisi: sayilar.get(rolId) ?? 0 };
    return null;
  };
}

export async function hazirlikMatrisi(db: Db, kullanici: Kullanici, projeId: number): Promise<HazirlikMatrisiCevabi> {
  const proje = await projeGetir(db, projeId);
  if (proje === null) throw bulunamadi(PROJE_YOK);
  // 3905-4 a: matriste yalnız kişinin görebildiği görevler hücre olur.
  const tumGorevler = await projeninHazirlikGorevleri(db, kullanici, projeId);
  // 4391: üst kayıt (4282) satır olmaz; hazırlığı partilerindedir. Yalnız açık görevi kalmışsa (adımı partide eşsiz) satırı görünür.
  const acikGorevli = new Set(tumGorevler.filter((g) => ACIK_GOREV.has(g.durum) || g.durum === 'kontrolde').map((g) => g.emriId));
  const gorunur = (e: { id: number; ustKayit: boolean }): boolean => !e.ustKayit || acikGorevli.has(e.id);
  const projeninEmirleri = (await s.ustEmirler(db, false, projeId)).filter(gorunur);
  const bilinen = new Set(projeninEmirleri.map((e) => e.id));
  const disaridan = [...new Set(tumGorevler.map((g) => g.emriId))].filter((id) => !bilinen.has(id));
  const emirler = [...projeninEmirleri.reverse(), ...(await s.ustEmirlerBul(db, disaridan)).filter(gorunur)];
  const emirIdleri = new Set(emirler.map((e) => e.id));
  const gorevler = tumGorevler.filter((g) => emirIdleri.has(g.emriId));
  const isEmirleri = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  const tanimlar = await hazirlikMaddeTanimlari(db);
  // 3642: işaretle iptal olan görev listede yoktur; işaretli madde sütunda ve hücrede görünsün diye kullanılan sayılır.
  const gerekmezler = await hazirlikGerekmezleri(db, emirler.map((e) => e.id));
  const gerekmezAdlari = await kisiAdlari(db, [...new Set(gerekmezler.map((x) => x.kisiId))]);
  const kullanilan = new Set([...gorevler.map((g) => g.madde), ...gerekmezler.map((x) => x.madde)]);
  const atanan = await atananCozucu(
    db,
    gorevler.flatMap((g) => [g.sorumluKisiId, g.kontrolKisiId]).filter((x): x is number => x !== null),
    gorevler.flatMap((g) => [g.yapanRolId, g.kontrolRolId]).filter((x): x is number => x !== null),
  );
  // Yalnız görevi olan emirlerin hazırlığı okunur: görevsiz emirde hücre yoktur. Emrin hazırlığı emir tarafında yalnız adımlı emri okuyana
  // açıktır (Risk 3430 K1); uç projeler.oku ister, bu yüzden emri okuyamayana sistem hâli gitmez.
  const emirOkur = ADIMLI_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i));
  const sistem = emirOkur ? await hazirliklar(db, [...new Set(gorevler.map((g) => g.emriId))]) : new Map<number, HazirlikCevabi>();
  return {
    proje: { id: proje.id, kod: proje.kod, ad: proje.ad, durum: proje.durum },
    dagitir: islemVarMi(kullanici, 'projeler.hazirlik-dagit') && proje.durum === 'aktif',
    gerekmezYazar: gerekmezYazarMi(kullanici) && proje.durum === 'aktif',
    maddeler: tanimlar.filter((m) => kullanilan.has(m.kod)).map((m) => ({ kod: m.kod, ad: m.ad, kisa: m.kisa, durduran: m.durduran, isEmriDuzeyi: m.isEmriDuzeyi })),
    emirler: emirler.map((e) => ({
      id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, adet: e.adet, acik: acikEmirIhlali(e.durum, e.arsiv) === null,
      isEmirleri: isEmirleri.filter((i) => i.uretimEmriId === e.id).map((i) => ({ id: i.id, opNo: i.opNo, ad: i.ad })),
    })),
    // 3611: yeni biçimli görevde (iş emirleri adım) her iş emri kendi hücresini alır; hücrenin durumu adımın işaretinden gelir, kapanmış görevde
    // görevin durumundandır. Eski biçimli görev (iş emri başına) olduğu gibi gelir; iki biçim birlikte okunur.
    gorevler: gorevler.flatMap((g) => (g.adimlar.length === 0 ? [{ ...g, isEmriId: g.isEmriId, adimIsareti: null as boolean | null }] : g.adimlar.map((a) => ({ ...g, isEmriId: a.isEmriId, adimIsareti: a.yapildi })))).map((g) => ({
      id: g.id, madde: g.madde, emriId: g.emriId, isEmriId: g.isEmriId, ad: g.ad, durum: g.adimIsareti === true && ACIK_GOREV.has(g.durum) ? 'bitti' : g.durum,
      onaylandi: g.onaylandi, planBitis: g.planBitis,
      gecikmeGun: g.adimIsareti === true ? null : g.gecikmeGun, yapan: atanan(g.sorumluKisiId, g.yapanRolId), kontrol: atanan(g.kontrolKisiId, g.kontrolRolId), surum: g.surum, kademe: g.kademe,
      sistem: gorevinSistemHali(sistem.get(g.emriId), g.madde, g.isEmriId),
    })),
    gerekmezler: gerekmezler.map((x) => ({ emriId: x.emriId, madde: x.madde, gerekce: x.gerekce, kisiAdi: gerekmezAdlari.get(x.kisiId) ?? null, an: x.an })),
  };
}

// Projenin açık emirlerine dağıtır. Alıcılar kişi ya da rol başına toplanır; toplam kişi rollerin üyeleriyle tekilleşir.
// 3458 (dilim 2): projeler'in Görevleri dağıt ekranı projeye bağlı açık emirleri ve açık maddeleri buradan alır (kablolama bağı).
// 4391: üst kayıt (4282) hedef olmaz; projeye bağlı partileri hedeftir.
export async function projeninHazirlikHedefleri(db: Db, projeId: number): Promise<HazirlikHedefleri> {
  const emirler = (await s.ustEmirler(db, false, projeId)).reverse().filter((e) => !e.ustKayit && acikEmirIhlali(e.durum, e.arsiv) === null);
  const isEmirleri = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  return {
    maddeler: await acikMaddeler(db),
    hedefler: emirler.map((e) => ({
      hedef: { emriId: e.id, emirNo: e.emirNo, emirTuru: e.emirTuru, isEmirleri: isEmirleri.filter((i) => i.uretimEmriId === e.id).map((i) => ({ id: i.id, opNo: i.opNo, operasyonTipiId: i.operasyonTipiId })) },
      tarih: { baslangic: e.baslangic, bitis: e.teslim },
    })),
  };
}

export async function hazirlikDagit(db: Db, kullanici: Kullanici, g: HazirlikDagitGovdesi): Promise<HazirlikDagitCevabi> {
  const proje = await projeGetir(db, g.projeId);
  if (proje === null) throw bulunamadi(PROJE_YOK);
  if (proje.durum !== 'aktif') throw dogrulama('Kapalı projede görev dağıtılmaz.', 'projeId');
  const emirler = (await s.ustEmirler(db, false, g.projeId)).reverse().filter((e) => !e.ustKayit && acikEmirIhlali(e.durum, e.arsiv) === null);
  const isEmirleri = await gorunenIsEmirleri(db, await s.isEmirleriGetir(db, emirler.map((e) => e.id)), (i) => i.uretimEmriId);
  const maddeler = await acikMaddeler(db);
  const plan: HazirlikPlani[] = [];
  let eklenen = 0;
  for (const e of emirler) {
    const r = await hazirlikGorevleriAc(db, kullanici.id, {
      projeId: g.projeId, sablonId: g.sablonId, maddeler, tarih: { baslangic: e.baslangic, bitis: e.teslim },
      hedefler: [{ emriId: e.id, emirNo: e.emirNo, emirTuru: e.emirTuru, isEmirleri: isEmirleri.filter((i) => i.uretimEmriId === e.id).map((i) => ({ id: i.id, opNo: i.opNo, operasyonTipiId: i.operasyonTipiId })) }],
    }, g.deneme);
    plan.push(...r.plan);
    eklenen += r.eklenen;
  }
  const atanan = await atananCozucu(db, plan.flatMap((p) => (p.yapanKisiId === null ? [] : [p.yapanKisiId])), plan.flatMap((p) => (p.yapanRolId === null ? [] : [p.yapanRolId])));
  const alicilar = new Map<string, Atanan & { gorevler: Map<string, number> }>();
  for (const p of plan) {
    const a = atanan(p.yapanKisiId, p.yapanRolId);
    if (a === null) continue;
    const anahtar = `${a.tur}:${String(a.id)}`;
    const k = alicilar.get(anahtar) ?? { ...a, gorevler: new Map<string, number>() };
    k.gorevler.set(p.madde, (k.gorevler.get(p.madde) ?? 0) + 1);
    alicilar.set(anahtar, k);
  }
  const kisiler = new Set([
    ...plan.flatMap((p) => (p.yapanKisiId === null ? [] : [p.yapanKisiId])),
    ...await rollerdekiKisiler(db, [...new Set(plan.flatMap((p) => (p.yapanRolId === null || p.yapanKisiId !== null ? [] : [p.yapanRolId])))]),
  ]);
  return {
    eklenen, gorevSayisi: plan.length, toplamKisi: kisiler.size,
    atanmamis: plan.filter((p) => p.yapanKisiId === null && p.yapanRolId === null).length,
    alicilar: [...alicilar.values()].map((a) => ({
      tur: a.tur, id: a.id, ad: a.ad, kisiSayisi: a.kisiSayisi,
      gorevler: [...a.gorevler].map(([madde, sayi]) => ({ madde, ad: maddeler.get(madde)?.ad ?? madde, sayi })),
    })),
  };
}
