// 5416: depodan araçla gönderimin sevkiyat yarısı. Her adım Sevkiyat ekranının kendi işlevidir; araç, şoför ve onay kuralı burada yeniden yazılmaz.
// Hepsi stok çıkışıyla tek işlemdedir (stok/servis/aracla-gonderim.ts). Kilit sırası: plan, iş, emir, satış satırı, kalem, stok.
import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { hizliIsGovdesi } from '#paylasilan/sevkiyat-is.ts';
import { isGovdesi, type Amac } from '#paylasilan/sozlesme/sevkiyat.ts';
import { isleriYerlestir } from './araca-ver.ts';
import type { GonderimHedefi } from './depo-gonderimi.ts';
import { aracaVermeEngeli, ARACLA_YETKISI, BASKA_ARACTA_ONAYLI, depodanGonderilebilir, depoIhlali, DEPO_SERBEST_ISLEMI, ELLE_BURADAN_GITMEZ, HARITADA_YERI_YOK, KALEM_ISI_DEGISTI, NOKTASI_PASIF, YOLDAKI_ARAC } from './kurallar.ts';
import { seferiYaz, yeniSeferAc } from './sefer.ts';
import { bekleyeniBol, bekleyeniIseCevir, bekleyenleriListele, onayYaz, planYazmayaAc, type HaritaKaynagi } from './servis.ts';
import * as sorgu from './sorgular.ts';
import { gonderimKalemi, kilitliKalem, serbestBirak, type Yazan } from './tum-isler.ts';

export interface AraclaSatiri extends GonderimHedefi { gorulenIsId: number | null; adet: number | null }
export interface AraclaIstegi { tarih: string; aracId: number; soforKisiId: number; cikisSaati: string | null; surum: number | null; yeniSefer: boolean; satirlar: readonly AraclaSatiri[] }
export interface AraclaKilidi { plan: sorgu.PlanSatiri; isler: ReadonlyMap<number, sorgu.IsSatiri> }
export interface AraclaYuku { sira: number; kalemId: number; isId: number }

// Planın bugünkü seferinde araçta duran işler; götürülemeyen iş araçta değildir.
async function aractakiler(db: Db, planId: number, aracId: number): Promise<{ arac: sorgu.PlanAraciSatiri | null; isIdleri: number[] }> {
  const arac = (await sorgu.planAraclari(db, planId)).find((a) => a.aracId === aracId) ?? null;
  if (arac === null) return { arac, isIdleri: [] };
  const birakilan = new Set((await sorgu.planSonuclari(db, planId)).filter((s) => s.aracId === aracId && s.seferNo === arac.seferNo && s.sonuc === 'yapilamadi').map((s) => s.isId));
  const isler = (await sorgu.planDuraklari(db, planId)).flatMap((d) => (d.aracId === aracId && d.seferNo === arac.seferNo && d.isId !== null && !birakilan.has(d.isId) ? [d.isId] : []));
  return { arac, isIdleri: [...new Set(isler)] };
}

// Plan ile araçtaki ve seçilen bütün işler kilitlenir: onay araçtaki öteki işleri de yazar.
export async function araclaKilitle(db: Db, yazan: Yazan, g: AraclaIstegi, verilenBugun?: string): Promise<AraclaKilidi> {
  if (!yazan.yetkili('sevkiyat.plan-yaz') || !yazan.yetkili('sevkiyat.onayla')) throw yetkiYok(ARACLA_YETKISI);
  if (g.tarih < (verilenBugun ?? await sorgu.bugun(db))) throw gecersiz('Geçmiş günün aracıyla gönderilmez.');
  const plan = await planYazmayaAc(db, g.tarih, g.surum, ((await sorgu.planGetir(db, g.tarih))?.amac ?? 'sure') as Amac);
  const kalemler = await sorgu.kalemlerGetir(db, g.satirlar.flatMap((s) => (s.kalemId === null ? [] : [s.kalemId])));
  const isler = await sorgu.isleriKilitle(db, [...new Set([...(await aractakiler(db, plan.id, g.aracId)).isIdleri, ...kalemler.flatMap((k) => (k.isId === null ? [] : [k.isId]))])]);
  return { plan, isler: new Map(isler.map((i) => [i.id, i])) };
}

// Satırlar tek tek hazırlanır ve biri reddedilince ötekiler sürer: kişi bütün nedenleri birlikte görür. Ret varsa çağıran işlemi geri alır.
export async function araclaYukleriHazirla(db: Db, yazan: Yazan, { plan, isler }: AraclaKilidi, g: AraclaIstegi): Promise<{ yukler: AraclaYuku[]; engeller: Map<number, string>; uyarilar: string[] }> {
  const duran = new Set((await aractakiler(db, plan.id, g.aracId)).isIdleri), pasif = new Set((await sorgu.noktalariGetir(db)).filter((n) => !n.aktif).map((n) => n.id));
  const engeller = new Map<number, string>(), uyarilar: string[] = [], hazir: { sira: number; kalemId: number; isId: number | null }[] = [];
  const sirali = g.satirlar.map((s, sira) => ({ ...s, sira })).sort((a, b) => (a.kalemId ?? 0) - (b.kalemId ?? 0));
  for (const s of sirali) {
    const sonuc = await kayitNoktasi(db, async () => {
      const kalemId = s.kalemId ?? await birak(db, yazan, s.birak!, uyarilar);
      const { k, asama } = await kilitliKalem(db, kalemId), is = k.isId === null ? null : isler.get(k.isId);
      if (k.isId !== s.gorulenIsId || is === undefined) throw cakisma(KALEM_ISI_DEGISTI);
      const gonderim = gonderimKalemi(k, asama);
      if (gonderim.elle) throw gecersiz(ELLE_BURADAN_GITMEZ);
      if (!depodanGonderilebilir(gonderim)) throw cakisma(depoIhlali({ yon: k.yon, asama }, 'cikis') ?? KALEM_ISI_DEGISTI);
      if (is !== null && !duran.has(is.id)) {
        if (is.durum === 'yolda') throw cakisma(BASKA_ARACTA_ONAYLI((await sorgu.islerinAyrintilari(db, [is.id]))[0]?.aracAd ?? 'başka araç'));
        const engel = aracaVermeEngeli(is, g.tarih, true);
        if (engel !== null) throw cakisma(engel);
        if (pasif.has(is.birakisNoktasiId ?? is.alisNoktasiId ?? 0)) throw gecersiz(NOKTASI_PASIF);
      }
      if (k.tasima !== 'biz') await sorgu.tasimaYaz(db, k.id, 'biz', 'depo', yazan.kisiId);
      // Yalnız giden adet işe girer; kalan, işsiz satır olarak depoda bekler.
      const bolunur = is === null && (k.kaynak === 'urun' || k.kaynak === 'siparis') && k.adet !== null && s.adet !== null && s.adet < Number(k.adet);
      return { sira: s.sira, kalemId: bolunur ? (await bekleyeniBol(db, k.id, { adet: String(s.adet) })).yeniId : k.id, isId: k.isId };
    });
    if (sonuc.tamam) hazir.push(sonuc.deger); else engeller.set(s.sira, sonuc.hata.message);
  }
  const liste = hazir.some((x) => x.isId === null) ? new Map((await bekleyenleriListele(db)).map((b) => [b.id, b])) : new Map<number, never>();
  const yukler: AraclaYuku[] = [];
  for (const x of hazir) {
    const b = liste.get(x.kalemId), govde = b === undefined ? null : hizliIsGovdesi(b, g.tarih);
    if (x.isId !== null) yukler.push({ ...x, isId: x.isId });
    else if (govde === null) engeller.set(x.sira, b === undefined ? KALEM_ISI_DEGISTI : HARITADA_YERI_YOK);
    else yukler.push({ ...x, isId: (await bekleyeniIseCevir(db, x.kalemId, isGovdesi.parse(govde))).id });
  }
  return { yukler: yukler.sort((a, b) => a.sira - b.sira), engeller, uyarilar: [...new Set(uyarilar)] };
}
// Bırakma gönderebilen kişinin de işidir; erken çıkış izni bu yolda yoktur (depo-gonderimi.ts).
async function birak(db: Db, yazan: Yazan, anahtar: string, uyarilar: string[]): Promise<number> {
  const c = await serbestBirak(db, { kisiId: yazan.kisiId, yetkili: (i) => i === DEPO_SERBEST_ISLEMI || yazan.yetkili(i) }, { anahtarlar: [anahtar], tasima: 'biz' }, 'depo');
  uyarilar.push(...c.uyarilar);
  return c.kalemIdleri[0]!;
}

// Aracı doldurur, şoförü ve saati yazar, onaylar. Onaylı araca yük eklenince onay kaldırılmaz, yenilenir: ilk onayın anı ve kişisi ile o onaydaki
// işler olduğu gibi kalır, yalnız eklenen iş onaylanır. Yola çıkmış araca yük eklenmez.
export async function araciHazirla(db: Db, yazan: Yazan, { plan }: AraclaKilidi, g: AraclaIstegi, isIdleri: readonly number[], kaynak: HaritaKaynagi, verilen?: { bugun: string; simdi: number }): Promise<string[]> {
  const surum = async (): Promise<number> => (await sorgu.planGetir(db, g.tarih))!.surum;
  if (g.yeniSefer) await yeniSeferAc(db, g.tarih, g.aracId, plan.surum, verilen);
  const { arac, isIdleri: duran } = await aractakiler(db, plan.id, g.aracId), eklenen = isIdleri.filter((id) => !duran.includes(id));
  if (arac !== null && arac.yolaCikis !== null) throw gecersiz(YOLDAKI_ARAC);
  // Yeni seferin önerilen çıkışı, saat yazılmadıysa kalır.
  const cikisSaati = g.cikisSaati ?? (g.yeniSefer ? arac?.cikisSaati ?? null : null), onayli = arac !== null && arac.onaylandi !== null;
  const seferi = async () => { await seferiYaz(db, yazan, g.tarih, g.aracId, { surum: await surum(), soforKisiId: g.soforKisiId, cikisSaati }, kaynak); };
  if (onayli && eklenen.length === 0) {
    if (arac.soforKisiId !== g.soforKisiId || arac.cikisSaati !== cikisSaati) await seferi();
    return [];
  }
  const ilk = onayli ? await sorgu.onayiYenilemeyeAc(db, plan.id, g.aracId) : null;
  if (eklenen.length > 0) await isleriYerlestir(db, plan, { isIdleri: eklenen, aracId: g.aracId, amac: plan.amac as Amac }, new Set(eklenen), kaynak, true);
  await seferi();
  return onayYaz(db, g.tarih, await surum(), kaynak, yazan.kisiId, g.aracId, ilk === null ? null : { ilk, eskiIsler: duran });
}
