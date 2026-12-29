import { type Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import type { ToplamaAcKomutu, ToplamaAyrintiCevabi, ToplamalarListesi, ToplamaOzeti } from '#paylasilan/sozlesme/stok.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { emirNolari, lotBirlesmesiIcinEmirleriKilitle } from '../../uretim-emirleri/disari.ts';
import { malzemeOzeti, malzemeOzetleri } from '../../malzemeler/disari.ts';
import { binde, bindenMetin, cikisOnerisi, partiEtiketi, rotaSirala, ISTEK_GECIS_KAYNAKLARI, istekListeEngeli, adimMiktarEngeli, istekKarsilamalari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { IstekHam } from '../sorgular.ts';
import { hataliyiKoru } from './hatali-koruma.ts';
import { emirsizSevkDenetle, sahibininIsineVer } from './musteri-mali.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { dusumDenetle, eksiKaliteDenetle } from './hareket.ts';
import { belgeNo, korumali, adlar, emirNoDe, emirNoHaritasi, elleHedefKonumu, konumAcikKilitle, bakiyeDegistir, siraliKilitle, hareket, sktBugun } from './ortak.ts';
import { emriKapananIstekMi, ISTASYON_ISTEGI, kalaniAc, istekIstasyonlari, istekKapsaminiDenetle, istasyonKonumuBul, toplamaHedefiGoster, type IstekKisisi } from './teslim.ts';
import { rezerveyiAsmasin } from './uretim.ts';
import { LOT_HEDEFI_ISTASYON, LOT_KARISIK_LISTE } from '../uretim-lotu-kurallar.ts';
import { kapaliIslerinLotlari } from './kendi-lotu.ts';
import { hazirliktaDogur, lotluIstekMi } from './uretim-lotu.ts';

// ---- Toplama (DEP-42 rota, DEP-56 adım toplanınca çıkış) -----------------------------------------------------------------
async function toplamaOzetleriCevir(db: Db, l: readonly sorgular.ToplamaHam[]): Promise<ToplamaOzeti[]> {
  const ad = await kisiAdlari(db, [...new Set(l.flatMap((t) => (t.kapatanKisiId === null ? [t.kisiId] : [t.kisiId, t.kapatanKisiId])))]);
  const kartlar = await malzemeOzetleri(db, [...new Set(l.flatMap((t) => (t.ilkMalzemeId === null ? [] : [t.ilkMalzemeId])))]);
  return l.map(({ kisiId, kapatanKisiId, ilkMalzemeId, ilkIstenen, ...t }) => {
    const kart = ilkMalzemeId === null ? undefined : kartlar.get(ilkMalzemeId);
    const tek = t.malzemeSayisi === 1;
    return {
      ...t, kisiAd: ad.get(kisiId) ?? null, kapatanKisiAd: kapatanKisiId === null ? null : ad.get(kapatanKisiId) ?? null,
      malzemeAd: kart?.ad ?? kart?.kod ?? null, istenen: tek ? ilkIstenen : null, birim: tek ? kart?.birim ?? null : null,
    };
  });
}
// Hazırlık listesi (toplama ve istek birleşik): kalemler elle ya da isteklerden gelir. İstekleri karşılayan liste bir teslim
// yerine toplanır; istekler listeye bağlanır ve hazırlanıyor olur.
async function toplamaHedefiCoz(db: Db, hedef: NonNullable<ToplamaAcKomutu['hedef']>): Promise<number> {
  if ('istasyonId' in hedef) return istasyonKonumuBul(db, Number(hedef.istasyonId), 'hedef');
  const k = await elleHedefKonumu(db, Number(hedef.konumId), 'hedef');
  if (k.tur === 'istasyon') throw dogrulama('İstasyonu istasyon olarak seçin.', 'hedef');
  return k.id;
}
export async function toplamaAc(db: Db, k: Kullanici, g: ToplamaAcKomutu): Promise<ToplamaAyrintiCevabi> {
  const istekIdler = [...new Set((g.istekIdler ?? []).map(Number))];
  if (istekIdler.length > 0 && !islemVarMi(k, 'stok.transfer')) throw yetkiYok();
  if (istekIdler.length > 0 && !g.hedef) throw dogrulama('İstekleri karşılayan liste bir teslim yerine toplanır; teslim yerini seçin.', 'hedef');
  const istekler: IstekHam[] = [];
  for (const [i, id] of istekIdler.entries()) {
    const x = await sorgular.istekBul(db, id, true);
    if (!x) throw dogrulama('Malzeme isteği bulunamadı.', `istekIdler.${i}`);
    await istekKapsaminiDenetle(db, k, x.istasyonId);
    if (!ISTEK_GECIS_KAYNAKLARI.teslim.includes(x.durum)) throw cakisma(`${x.no} kapandı; listeye alınamaz.`);
    if (x.durum === 'hazirlandi') throw cakisma(`${x.no} hazırlandı; listeye alınamaz.`);
    if (x.kaynakIstasyonId !== null) throw cakisma(`${x.no}: ${ISTASYON_ISTEGI}`);
    const engel = istekListeEngeli(x);
    if (engel) throw cakisma(engel);
    if (x.uretimEmriId !== null) await sahibininIsineVer(db, x.malzemeId, x.uretimEmriId);
    istekler.push(x);
  }
  // 4620 D2: lotlu istek (emre bağlı HM/YM, emir akışta) depoda hazırlanır, lot liste bitince doğar; eski akış istekleriyle karışmaz.
  let lotlu = 0;
  for (const x of istekler) if (await lotluIstekMi(db, k.id, x, true)) lotlu += 1;
  if (lotlu > 0 && lotlu < istekler.length) throw dogrulama(LOT_KARISIK_LISTE, 'istekIdler');
  if (lotlu > 0 && g.hedef && 'istasyonId' in g.hedef) throw dogrulama(LOT_HEDEFI_ISTASYON, 'hedef');
  const hedef = g.hedef ? await toplamaHedefiCoz(db, g.hedef) : null;
  if (hedef !== null) await istekKapsaminiDenetle(db, k, await sorgular.konumIstasyonu(db, hedef));
  // İstasyonlu istek yalnız kendi istasyonuna toplanır (lotlu istek depoya); yolda teslimi olan istek ikinci kez taşınmasın diye listeye alınmaz (kart #1410).
  for (const [i, x] of istekler.entries()) {
    const yer = x.istasyonId === null || lotlu > 0 ? null : await sorgular.istasyonKonumu(db, x.istasyonId);
    if (yer !== null && hedef !== null && yer !== hedef) throw dogrulama(`${x.no} başka istasyonun isteği; liste o istasyona toplanmalı.`, `istekIdler.${i}`);
    if (await sorgular.yoldaTeslimVarMi(db, x.id)) throw cakisma(`${x.no} için yolda bir teslim var; alınınca ya da reddedilince listeye alınır.`);
  }
  // Elle girilen kalemde aynı malzeme iki kez olamaz; isteklerin miktarı aynı malzemenin kalemine eklenir.
  const istenen = new Map<number, bigint>();
  for (const [i, x] of g.kalemler.entries()) {
    if (istenen.has(x.malzemeId)) throw dogrulama('Aynı malzeme listede iki kez var; miktarı birleştirin.', `kalemler.${i}.malzemeId`);
    if (!(await malzemeOzeti(db, x.malzemeId))) throw dogrulama('Malzeme kartı bulunamadı.', `kalemler.${i}.malzemeId`);
    istenen.set(x.malzemeId, binde(x.miktar));
  }
  if (hedef === null) await emirsizSevkDenetle(db, [...istenen.keys()].map((malzemeId) => ({ malzemeId, partiId: null })));
  for (const x of istekler) istenen.set(x.malzemeId, (istenen.get(x.malzemeId) ?? 0n) + binde(x.miktar));
  // Listenin satırı tek işe bağlı değildir: müşterinin partisi yalnız kalemi isteyen bütün işler onunsa önerilir.
  const elle = new Set(g.kalemler.map((x) => x.malzemeId));
  const isteyenler = (malzemeId: number): (number | null)[] => [...(elle.has(malzemeId) ? [null] : []), ...istekler.filter((x) => x.malzemeId === malzemeId).map((x) => x.uretimEmriId)];
  const plan: { malzemeId: number; konumId: number; partiId: number | null; miktar: string }[] = [];
  const kalemler: { malzemeId: number; istenen: string; eksik: string }[] = [];
  for (const [malzemeId, miktar] of istenen) {
    // Hazırlanmış üretim lotlarının partileri toplanmaz (Risk madde 11 notu 2); kapanmış işin depoda kalanı lotlu isteğe toplanır (5594).
    const tum = (await sorgular.serbestBakiyeler(db, malzemeId)).filter((x) => x.konumId !== hedef);
    const lotPartileri = await sorgular.uretimLotuPartileri(db, tum.flatMap((x) => (x.partiId === null ? [] : [x.partiId])));
    const kapaliIsin = lotlu > 0 ? await kapaliIslerinLotlari(db, tum.map((x) => ({ ...x, malzemeId }))) : () => null;
    const b = tum.filter((x) => x.partiId === null || !lotPartileri.has(x.partiId) || kapaliIsin({ ...x, malzemeId }) !== null);
    const isler = isteyenler(malzemeId), isaret = await oneriIsaretleri(db, b, isler);
    const isaretle = (x: (typeof b)[number]): ReturnType<typeof isaret> => isler.map((e) => isaret(x, e)).find((y) => y.onerilmez === true) ?? isaret(x, isler[0] ?? null);
    const o = cikisOnerisi(b.map((x) => ({ ...isaretle(x), bakiyeId: x.id, konumId: x.konumId, konumKod: x.konumKod, konumTur: x.konumTur, partiId: x.partiId, partiEtiketi: null, miktar: x.miktar, ilkGiris: x.ilkGiris, sonKullanma: x.sonKullanma })), bindenMetin(miktar), sktBugun());
    const karsilanan = o.oneriler.reduce((t, x) => t + binde(x.miktar), 0n);
    kalemler.push({ malzemeId, istenen: bindenMetin(miktar), eksik: bindenMetin(miktar - karsilanan) });
    for (const x of o.oneriler) plan.push({ malzemeId, konumId: x.konumId, partiId: x.partiId, miktar: x.miktar });
  }
  const rota = new Map((await sorgular.konumRotaBilgisi(db, [...new Set(plan.map((p) => p.konumId))])).map((r) => [r.id, r]));
  const sirali = rotaSirala(plan.map((p) => { const r = rota.get(p.konumId)!; return { ...p, konumKod: r.kod, rafKod: r.rafKod, bolmeNo: r.bolmeNo, katNo: r.katNo }; }));
  const id = await korumali(async () => {
    const t = await sorgular.toplamaAc(db, await belgeNo(db, 'stok.toplama-no', 'stok_toplama'), g.ad, k.id);
    for (const x of kalemler) await sorgular.toplamaKalemiYaz(db, t, x.malzemeId, x.istenen, x.eksik);
    for (const [i, a] of sirali.entries()) await sorgular.toplamaAdimiYaz(db, { toplamaId: t, sira: i + 1, malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, miktar: a.miktar });
    if (hedef !== null) { await konumAcikKilitle(db, hedef); await sorgular.toplamaHedefiYaz(db, t, hedef); }
    for (const x of istekler) {
      if (!(await sorgular.toplamaIstegiBagla(db, t, x.id))) throw cakisma(`${x.no} başka bir listede; yenileyin.`);
      if (x.durum !== 'hazirlaniyor' && !(await sorgular.istekGecir(db, x.id, x.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.hazirla, durum: 'hazirlaniyor', karsilanan: null, kapatanKisiId: null }))) {
        throw cakisma(`${x.no} değişti; yenileyin.`);
      }
    }
    return t;
  });
  return toplamaAyrintisi(db, id);
}
export async function toplamaAyrintisiGor(db: Db, k: IstekKisisi, id: number): Promise<ToplamaAyrintiCevabi> {
  await toplamaKapsaminiDenetle(db, k, id);
  return toplamaAyrintisi(db, id);
}
// Teslim yeri istasyon olan liste, istasyonu kişinin kapsamındaysa görünür ve işlenir; teslim yeri istasyon olmayan liste kapsamsızdır.
async function toplamaKapsaminiDenetle(db: Db, k: IstekKisisi, toplamaId: number): Promise<void> {
  await istekKapsaminiDenetle(db, k, (await sorgular.toplamaHedefi(db, toplamaId))?.istasyonId ?? null);
}
export async function toplamaAyrintisi(db: Db, id: number): Promise<ToplamaAyrintiCevabi> {
  const t = await sorgular.toplamaBul(db, id);
  if (!t) throw bulunamadi('Toplama listesi bulunamadı.');
  const kalemler = await sorgular.toplamaKalemleri(db, id);
  const adimlar = await sorgular.toplamaAdimlari(db, id);
  const ad = await adlar(db, kalemler.map((k) => k.malzemeId));
  const nolar = await emirNoHaritasi(db, adimlar.map((a) => a.partiEmirId));
  return {
    toplama: (await toplamaOzetleriCevir(db, [t]))[0]!,
    kalemler: kalemler.map((k) => ({ ...k, malzemeAd: ad.get(k.malzemeId) ?? null, istenen: bindenMetin(binde(k.istenen)), eksik: bindenMetin(binde(k.eksik)) })),
    adimlar: adimlar.map((a) => ({
      id: a.id, sira: a.sira, malzemeId: a.malzemeId, malzemeAd: ad.get(a.malzemeId) ?? null, konumId: a.konumId, konumKod: a.konumKod, partiId: a.partiId,
      partiEtiketi: a.partiId === null ? null : partiEtiketi({ lotNo: a.lotNo, tedarikciPartiNo: a.tedarikciPartiNo, dokumNo: a.dokumNo, uretimEmriId: a.partiEmirId }, emirNoDe(nolar, a.partiEmirId)),
      miktar: bindenMetin(binde(a.miktar)), toplandi: a.hareketId !== null, hareketId: a.hareketId, toplanan: a.toplanan === null ? null : bindenMetin(binde(a.toplanan)),
    })),
    hedef: await toplamaHedefiGoster(db, id),
    istekler: (await sorgular.toplamaIstekleri(db, id)).map((i) => ({
      id: i.id, no: i.no, malzemeId: i.malzemeId, miktar: bindenMetin(binde(i.miktar)), karsilanan: i.karsilanan === null ? null : bindenMetin(binde(i.karsilanan)), durum: i.durum,
    })),
  };
}
export async function toplamaListesi(db: Db, k: IstekKisisi, s: ToplamalarListesi): Promise<SayfaliListe<ToplamaOzeti>> {
  const istasyonlar = await istekIstasyonlari(db, k);
  const l = await sayfaliListe(s, { say: () => sorgular.toplamaSay(db, s.durum, istasyonlar), satirlar: (d) => sorgular.toplamalar(db, s.durum, s, d, istasyonlar) });
  return { ...l, satirlar: await toplamaOzetleriCevir(db, l.satirlar) };
}
// Adım toplanınca hedefli listede mal o gözden hedefe taşınır, hedefsiz listede gözden sevk çıkışı yazılır. Miktar kısmi olabilir
// (STK-H2). Liste sürümü artar, iki kişi aynı adımı toplayamaz.
export async function adimTopla(db: Db, k: IstekKisisi, toplamaId: number, adimId: number, g: { surum: number; miktar?: string | undefined; eksiOnay?: boolean | undefined }): Promise<ToplamaAyrintiCevabi> {
  const kisiId = k.id;
  const t = await sorgular.toplamaBul(db, toplamaId, true);
  if (!t) throw bulunamadi('Toplama listesi bulunamadı.');
  await toplamaKapsaminiDenetle(db, k, toplamaId);
  if (t.durum !== 'topluyor') throw cakisma('Liste kapandı; adım toplanamaz.');
  await surumluGuncelle({ guncelle: () => sorgular.toplamaSurumu(db, toplamaId, g.surum), varMi: () => sorgular.toplamaVarMi(db, toplamaId), bulunamadiIletisi: 'Toplama listesi bulunamadı.' });
  const a = await sorgular.adimBul(db, toplamaId, adimId);
  if (!a) throw bulunamadi('Adım bulunamadı.');
  if (a.hareketId !== null) throw cakisma('Bu adım zaten toplandı.');
  const miktar = bindenMetin(binde(g.miktar ?? a.miktar));
  const engel = adimMiktarEngeli(a.miktar, miktar);
  if (engel) throw dogrulama(engel, 'miktar');
  const hedef = await sorgular.toplamaHedefi(db, toplamaId);
  // Kapanıştan önce açılmış listenin hedefi fason konumu olabilir.
  if (hedef !== null) await elleHedefKonumu(db, hedef.konumId, 'hedef');
  await siraliKilitle(db, a, ...(hedef === null ? [] : [{ ...a, konumId: hedef.konumId }]));
  await korumali(async () => {
    const b = await sorgular.bakiyeKilitle(db, a.malzemeId, a.konumId, a.partiId);
    await hataliyiKoru(db, { malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, statuId: null, kaliteDurumu: 'serbest' }, binde(miktar), 'alınamaz', hedef?.konumId ?? null);
    await eksiKaliteDenetle(db, a, b?.miktar ?? '0', miktar, hedef === null ? 'cikis' : 'gonderme');
    const onayliEksi = dusumDenetle(b?.miktar ?? '0', miktar, g.eksiOnay === true);
    if (hedef === null) {
      await emirsizSevkDenetle(db, [a]);
      await rezerveyiAsmasin(db, a.malzemeId, null, null, binde(miktar), { parti: a.partiId });
    }
    const ortak = { malzemeId: a.malzemeId, miktar, kisiId, partiId: a.partiId, partiSecimi: a.partiId === null ? null : 'en_eski' as const, kaynakKonumId: a.konumId, onayliEksi, aciklama: `Toplama ${t.no}` };
    const h = await sorgular.hareketYaz(db, hedef === null
      ? hareket({ ...ortak, tur: 'cikis', cikisNedeni: 'sevk' })
      : hareket({ ...ortak, tur: 'transfer', hedefKonumId: hedef.konumId }));
    await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: a.konumId, partiId: a.partiId, fark: -binde(miktar) });
    if (hedef !== null) await bakiyeDegistir(db, { malzemeId: a.malzemeId, konumId: hedef.konumId, partiId: a.partiId, fark: binde(miktar), ilkGiris: b?.ilkGiris ?? null });
    await sorgular.adimToplandi(db, adimId, h);
  });
  return toplamaAyrintisi(db, toplamaId);
}
// ST4 a: listeyi açan ya da `stok.toplama` işlemi olan başka biri kapatır (yetki uçta); kapatan kişi listede tutulur.
// Biten listede toplanan, bağlı isteklere dağıtılır ve karşılanan istek teslim olur (STK-H4); karşılanmayan istek listeden çıkar,
// açık kalır. İptal edilen listenin istekleri listeden çıkar. Emri bu arada kapanan istek açık kalmaz, iptal olur (4927). 4620 D2: lotlu istek teslim değil hazırlandı olur ve karşılanan miktar
// toplanan adımlardan üretim lotu doğurur (madde 11a); lotlu liste depoda biter, hedefsiz lotlu liste olmaz.
export async function toplamaKapat(db: Db, k: IstekKisisi, id: number, g: { surum: number; durum: 'bitti' | 'iptal' }): Promise<ToplamaAyrintiCevabi> {
  const kisiId = k.id;
  const t = await sorgular.toplamaBul(db, id, true);
  if (t) await toplamaKapsaminiDenetle(db, k, id);
  if (t && t.durum !== 'topluyor') throw cakisma('Liste zaten kapalı.');
  await surumluGuncelle({ guncelle: () => sorgular.toplamaKapat(db, id, g.surum, g.durum, kisiId), varMi: () => sorgular.toplamaVarMi(db, id), bulunamadiIletisi: 'Toplama listesi bulunamadı.' });
  // Emir önce, istek sonra: emir iptali de bu sırayla kilitler. Kalan istek açılırken emir yeniden kilitlenir; ters sıra kilitlenmeye düşer.
  const emirler = new Set((await sorgular.toplamaIstekleri(db, id)).flatMap((i) => (i.uretimEmriId === null ? [] : [i.uretimEmriId])));
  await lotBirlesmesiIcinEmirleriKilitle(db, [...emirler]);
  const acik = (await sorgular.toplamaIstekleri(db, id, true)).filter((i) => ISTEK_GECIS_KAYNAKLARI.teslim.includes(i.durum));
  const dusenler: IstekHam[] = [];
  const listedenCikar = async (i: IstekHam) => {
    await sorgular.toplamaIstekBaginiSil(db, i.id);
    if (!(await emriKapananIstekMi(db, i.uretimEmriId))) return;
    if (!(await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.iptal, durum: 'iptal', karsilanan: null, kapatanKisiId: kisiId }))) throw cakisma(`${i.no} değişti; yenileyin.`);
    dusenler.push(i);
  };
  const cevap = async (): Promise<ToplamaAyrintiCevabi> => {
    const nolar = await emirNolari(db, dusenler.flatMap((i) => (i.uretimEmriId === null ? [] : [i.uretimEmriId])));
    return { ...await toplamaAyrintisi(db, id), dusenIstekler: dusenler.map((i) => ({ no: i.no, emirNo: nolar.get(i.uretimEmriId!) ?? null })) };
  };
  if (g.durum === 'iptal') {
    for (const i of acik) await listedenCikar(i);
  } else if (acik.length > 0) {
    const toplanan = new Map<number, bigint>();
    for (const a of await sorgular.toplamaAdimlari(db, id)) if (a.toplanan !== null) toplanan.set(a.malzemeId, (toplanan.get(a.malzemeId) ?? 0n) + binde(a.toplanan));
    const karsilama = istekKarsilamalari(acik, new Map([...toplanan].map(([m, b]) => [m, bindenMetin(b)])));
    const lotIstekleri: { istekId: number; malzemeId: number; uretimEmriId: number; karsilanan: bigint }[] = [];
    for (const i of acik) {
      const karsilanan = karsilama.get(i.id);
      if (karsilanan === undefined) { await listedenCikar(i); continue; }
      const lotlu = await lotluIstekMi(db, kisiId, i, false);
      if (lotlu) lotIstekleri.push({ istekId: i.id, malzemeId: i.malzemeId, uretimEmriId: i.uretimEmriId!, karsilanan: binde(karsilanan) });
      if (!(await sorgular.istekGecir(db, i.id, i.surum, { kaynaklar: ISTEK_GECIS_KAYNAKLARI.teslim, durum: lotlu ? 'hazirlandi' : 'teslim', karsilanan, kapatanKisiId: lotlu ? null : kisiId }))) {
        throw cakisma(`${i.no} değişti; yenileyin.`);
      }
      await kalaniAc(db, i, karsilanan);
    }
    if (lotIstekleri.length > 0) {
      const hedef = await sorgular.toplamaHedefi(db, id);
      if (hedef === null) throw cakisma('Üretim lotu hazırlığı bir depo konumunda biter; listenin teslim yeri yok.');
      const adimlar = (await sorgular.toplamaAdimlari(db, id)).flatMap((a) => (a.toplanan === null ? [] : [{ adimId: a.id, malzemeId: a.malzemeId, partiId: a.partiId, toplanan: binde(a.toplanan) }]));
      const doganlar = await hazirliktaDogur(db, kisiId, { konumId: hedef.konumId, adimlar, istekler: lotIstekleri });
      return { ...await cevap(), acilanKartlar: doganlar.map((l) => ({ id: l.id, etiket: l.lotNo, uretimLotu: true as const })) };
    }
  }
  return cevap();
}
