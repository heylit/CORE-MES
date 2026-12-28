// 5104 Araca ver: Sevkiyat işleri tablosundan ya da haritadan seçilen işler tek komutla bir araca girer; araç verilmezse çözücü dağıtır.
// Kalemin serbest bırakılması ve işe çevrilmesi plana-al.ts'indir. Uç tek işlemdedir: bir işin reddi bütün komutu geri alır.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { AracaVerGovdesi, GunPlaniCevabi, IsTuru } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracAcikOlmali } from './arac-bagi.ts';
import { aracaKoy, aracaVermeEngeli, araDonusleriTemizle, type PlanRotasiGirdisi } from './kurallar.ts';
import { planaAl } from './plana-al.ts';
import { aracDondu, aracOnayli, aractakiIsler, coz, cozucuIsNo, DONMUS_ARAC, ONAYLI_ARAC, gunPlani, gunVerisi, isDurumlariniPlanaEsitle, planYazmayaAc, atlananAraclar, type GunVerisi, type HaritaKaynagi } from './servis.ts';
import * as sorgu from './sorgular.ts';
import type { Yazan } from './tum-isler.ts';

export const FABRIKASIZ_DAGITIM = 'Fabrikanın konumu girilmemiş; işler kendiliğinden dağıtılamıyor. Aracı seçerek verin.';
export const HARITASIZ_DAGITIM = 'Harita paketi yüklü değil; işler kendiliğinden dağıtılamıyor. Aracı seçerek verin.';
export const NOKTASIZ = 'Seçilen işlerden birinin haritada yeri yok; önce yerini işaretleyin ya da Noktalar sayfasında tanımlayın.';

export async function aracaVer(db: Db, yazan: Yazan, tarih: string, govde: AracaVerGovdesi, kaynak: HaritaKaynagi, verilenBugun?: string): Promise<GunPlaniCevabi> {
  const bugun = verilenBugun ?? await sorgu.bugun(db);
  if (tarih < bugun) throw gecersiz('Geçmiş günün aracına iş verilmez.');
  const plan = await planYazmayaAc(db, tarih, govde.surum, govde.amac);
  const secilen = new Set(govde.isIdleri);
  let uyarilar: string[] = [];
  if (govde.anahtarlar.length > 0) {
    if (!yazan.yetkili('sevkiyat.is-yaz')) throw yetkiYok('Sevke gönderilmemiş işi araca vermek için sevkiyat işi yazma yetkisi gerekir.');
    const c = await planaAl(db, yazan, { anahtarlar: govde.anahtarlar, tarih, erkenGerekce: null, fazlaOnayi: govde.fazlaOnayi }, bugun);
    if (c.noktasiz.length > 0) throw gecersiz(NOKTASIZ);
    for (const id of c.isIdleri) secilen.add(id);
    uyarilar = c.uyarilar ?? [];
  }
  const yerlesemeyen = await isleriYerlestir(db, plan, govde, secilen, kaynak);
  const cevap = await gunPlani(db, tarih, kaynak);
  return { ...cevap, yerlesemeyen, ...(uyarilar.length > 0 ? { uyarilar } : {}) };
}
// Kilitli planın aracına işleri yerleştirir; secilen, govde.isIdleri ile bu komutta açılan işlerdir. ileriden: aracaVermeEngeli.
export async function isleriYerlestir(
  db: Db, plan: sorgu.PlanSatiri, govde: Pick<AracaVerGovdesi, 'isIdleri' | 'aracId' | 'amac'>, secilen: ReadonlySet<number>, kaynak: HaritaKaynagi, ileriden = false,
): Promise<GunPlaniCevabi['yerlesemeyen']> {
  const { tarih } = plan;
  // Kimlik sırasıyla kilitlenir: aynı işleri ters sırada isteyen iki komut birbirini kilitlemez.
  for (const id of [...govde.isIdleri].sort((a, b) => a - b)) {
    const engel = aracaVermeEngeli(await sorgu.isKilitle(db, id), tarih, ileriden);
    if (engel !== null) throw cakisma(engel);
  }
  await sorgu.isleriBaskaGundenAl(db, plan.id, govde.isIdleri);
  await sorgu.havuzIsleriniGuneCek(db, govde.isIdleri, tarih);

  const v = await gunVerisi(db, tarih, plan);
  const hedef = v.araclar.find((a) => a.id === govde.aracId);
  if (govde.aracId !== null && hedef === undefined) throw gecersiz('Araç aktif değil ya da yok.');
  if (govde.aracId !== null && aracOnayli(v, govde.aracId)) throw gecersiz(aracDondu(v, govde.aracId) ? DONMUS_ARAC : ONAYLI_ARAC);
  if (hedef !== undefined) aracAcikOlmali(hedef, v.idari);
  const isler = v.isler.filter((i) => secilen.has(i.id)).map((i) => ({ id: i.id, tur: i.tur as IsTuru, noktaId: i.birakisNoktasiId ?? i.alisNoktasiId }));
  if (isler.length !== secilen.size) throw cakisma('Seçilen işlerden biri artık araca verilecek durumda değil; listeyi yenileyin.');
  const kalan = v.rotalar.map((r) => (aracOnayli(v, r.aracId) ? r : { ...r, ogeler: araDonusleriTemizle(r.ogeler.filter((o) => 'araDonus' in o || !secilen.has(o.isId))) }));
  const c = await cozucuyle({ ...v, rotalar: kalan }, secilen, govde, kaynak);
  if (c === null && govde.aracId === null) throw gecersiz(v.fabrika ? HARITASIZ_DAGITIM : FABRIKASIZ_DAGITIM);
  let rotalar = c?.rotalar ?? kalan;
  const yerlesen = new Set(rotalar.filter((r) => !aracOnayli(v, r.aracId)).flatMap((r) => r.ogeler.flatMap((o) => ('araDonus' in o ? [] : [o.isId]))));
  // Kişi aracı seçtiyse sığmayan iş de o araca girer: karar kişinindir, aşımı plan uyarısı ve onay engeli söyler.
  if (govde.aracId !== null) {
    const noktalar = new Map(v.isler.map((i) => [i.id, i.birakisNoktasiId ?? i.alisNoktasiId]));
    for (const i of isler.filter((x) => !yerlesen.has(x.id))) rotalar = aracaKoy(rotalar, i, govde.aracId, (id) => noktalar.get(id) ?? null);
  }
  await sorgu.planRotalariniYaz(db, plan.id, tarih, rotalar.filter((r) => r.ogeler.length > 0 || r.kilitli));
  await isDurumlariniPlanaEsitle(db, plan);
  await sorgu.planSurumunuArtir(db, plan.id, govde.amac);
  return govde.aracId === null ? c?.yerlesemeyen ?? [] : [];
}

// Araçlarda duran işlere ve sıralarına dokunmadan seçilenleri en uygun yere koyar. Günün seçilmeyen havuz işleri hesaba girmez.
// Araç seçildiyse öteki araçlar kapalıdır ve işin sabit aracı kişinin seçimini bozmaz.
async function cozucuyle(v: GunVerisi, secilen: ReadonlySet<number>, govde: Pick<AracaVerGovdesi, 'aracId' | 'amac'>, kaynak: HaritaKaynagi): Promise<{ rotalar: PlanRotasiGirdisi[]; yerlesemeyen: { isId: number; neden: string }[] } | null> {
  const paket = v.fabrika === null ? null : await kaynak();
  if (paket === null) return null;
  // Teslim edilemeyip dönen iş eski durağında yazılıdır ama araçta değildir; seçilmeden başka araca girmez.
  const rotadaki = new Set(v.rotalar.flatMap((r) => aractakiIsler(v, r.aracId)));
  const girer = (i: { id: number }): boolean => rotadaki.has(i.id) || secilen.has(i.id);
  const isler = v.isler.filter(girer).map((i) => (govde.aracId !== null && secilen.has(i.id) ? { ...i, sabitAracId: null } : i));
  const kilitliler = new Set(v.rotalar.filter((r) => r.kilitli).map((r) => r.aracId));
  const atlanan = govde.aracId === null ? atlananAraclar(v) : { idler: [], nedeni: (neden: string) => neden };
  const kapali = v.araclar.map((a) => a.id).filter((id) => aracOnayli(v, id) || (govde.aracId === null ? kilitliler.has(id) || atlanan.idler.includes(id) : id !== govde.aracId));
  const [sonuc] = await coz(paket, { ...v, isler, kapali: [...v.kapali, ...v.isler.filter((i) => !girer(i))] }, [govde.amac], 'yerlestir', kapali);
  if (sonuc === undefined) throw new Error('Rota çözücüsü sonuç vermedi.');
  const cozulen = new Map(sonuc.rotalar.map((r): [number, PlanRotasiGirdisi['ogeler']] => [Number(r.arac), r.duraklar.map((d) => (d.is === null ? { araDonus: true } : { isId: cozucuIsNo(d.is), alis: d.alis }))]));
  const eski = new Map(v.rotalar.map((r) => [r.aracId, r]));
  // Çözücü noktası pasif işi rotadan düşürür; yeni iş almayan aracın satırı olduğu gibi kalır ki iş kaybolmasın.
  const rotalar = v.araclar.map((a): PlanRotasiGirdisi => {
    const once = eski.get(a.id) ?? { aracId: a.id, kilitli: kilitliler.has(a.id), ogeler: [] }, yeni = cozulen.get(a.id) ?? [];
    if (aracOnayli(v, a.id) || !yeni.some((o) => 'isId' in o && secilen.has(o.isId))) return once;
    const gelen = new Set(yeni.flatMap((o) => ('isId' in o ? [o.isId] : [])));
    return { ...once, ogeler: araDonusleriTemizle([...yeni, ...once.ogeler.filter((o) => 'isId' in o && !gelen.has(o.isId))]) };
  });
  return { rotalar, yerlesemeyen: sonuc.atanamayan.filter((a) => secilen.has(Number(a.is))).map((a) => ({ isId: Number(a.is), neden: atlanan.nedeni(a.neden) })) };
}
