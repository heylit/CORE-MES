import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import { cakisma, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { CanliyaAlOnizlemesiCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaCanliyaAlGovdesi, CalismaGeriAlCevabi, CalismaGonderCevabi, CalismaGonderGovdesi, CalismaGonderSonucu, CalismaTaslagiCevabi, CalismaTaslagiGovdesi, CanliFarkiCevabi, GondermeOnizlemesiSonucu, TabanVeCanliCevabi, TaslakSecimi, TaslaktanCalismayaCevabi, TaslaktanCalismayaGovdesi } from '#paylasilan/sozlesme/planlama.ts';
import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { emirDilimi, isEmriPlanBilgileri } from '../uretim-emirleri/disari.ts';
import { calismaTaslagiYaz, canliSira, tabanPlani, taslakYerlesimleriOku } from './disari.ts';
import { baslamamisUyarisi, ekAdimlariKat, ekAdimMi, hedefsizCalismaIsi, yazilmayanUyarilari, yazilmazCalisanIs, calismaDurdurulanlari, calismaEkMesaisi, calismaElleSirasi, kaymaNedeni, planAni, type KaymaAdimi, type YerindeIs, type CalismaIsi, calismaElleBolmeleri, calismaFarki, farkYerleri, saatiDegisenler, canliSaatFarki, calismaIsleri, calismaKilitAnlari, calismaKilitleri, calismaKuyruklari, durdurmaBekleyenler, eskiPlanUyarisi, istasyonElleIsleri, planEskiligi, type PlanEskiligi, yazimAni, yakinsamadiUyarisi, kimlikEmireCevir, motorAnahtarlari, taslaktanCalismaya as kuralTaslaktanCalismaya, type TaslakYeri, opMetni, payOf } from './planlama-kurallar.ts';
import { IS_EMRI_YOK } from './planlanamama-kurallar.ts';
import { saklanmayanKayitDegeri } from './motor-ayari-kurallar.ts';
import { calismaPlani, type CalismaPlani } from './plan-girdisi.ts';
import { kilitKaldirmaDenetimi, PLANLAMA_ANAHTARI, planlamaCalismasi, planlamaGirdisi, planlamaYaz, planlamaYazmaDenetimi } from './planlama-servis.ts';
import { acikEkAdimlar, canliyaAl, canliyaAlOnizlemesi, gunSonu, motorNumaralariOku, onayaGonder, oncultenBekleyenler, plan as planOku, plandanDonusYaz, planlanacakIsler } from './servis.ts';
import { taslagiUygula, taslakUygulanirsa, taslakUygulanmisi } from './taslak.ts';
import * as sorgular from './sorgular.ts';
import type { YerlesimSatiri } from './sorgular.ts';
import { cikmaKarari, cikmayanUyarilari, geriKoy } from './cikarma-kurallar.ts';

// Çalışma planı plan modülünün diliyle (499 a, 503 a, 505 a, 506 a). Çeviri sayfanınkidir (motor/calisma.betik); kaynak okuması çağıranın
// yetkisiyledir (planlama çalışması ucundaki gibi). Okumalar yazmaz.

// taslakli: kaydın yerine okunacak çalışma (kişinin taslağı uygulanmış, henüz yazılmamış).
async function calismaOku(db: Db, kullanici: Kullanici, simdi: number, taslakli?: Record<string, unknown>): Promise<{ surum: number | null; plan: CalismaPlani | null; kilitler: Set<string>; kilitAnlari: Map<string, number>; elleBol: ReturnType<typeof calismaElleBolmeleri>; durdurulan: string[]; elleSira: Set<string>; istasyonElle: Set<string> }> {
  const okunan = await planlamaGirdisi(db, kullanici);
  const k = okunan.girdi === null || taslakli === undefined ? okunan : { ...okunan, girdi: { ...okunan.girdi, calisma: taslakli } };
  const motorPlani = k.girdi === null ? null : calismaPlani({ ...k.girdi, bugun: tesisGunu(simdi) }, simdi);
  // 3615: motorun kimliği rotanın numarasıyla gelir; plan modülü ve ekran işi emrin numarasıyla bilir.
  let plan = motorPlani;
  if (motorPlani !== null && Object.keys(motorPlani.kimlik).length > 0) {
    const acik = await planlanacakIsler(db, { taslakDahil: true });
    const esle = motorAnahtarlari(acik, await motorNumaralariOku(db, acik));
    const emrin = new Map([...esle].map(([emir, motor]) => [motor, emir]));
    plan = {
      ...motorPlani, kimlik: kimlikEmireCevir(motorPlani.kimlik, esle),
      cikarilan: motorPlani.cikarilan.map((x) => ({ ...x, anahtar: emrin.get(x.anahtar) ?? x.anahtar })), cikanSuren: motorPlani.cikanSuren.map((a) => emrin.get(a) ?? a),
    };
  }
  const ayar = plan?.ayar ?? null;
  return {
    surum: k.surum, plan,
    kilitler: calismaKilitleri(ayar),
    kilitAnlari: plan === null ? new Map<string, number>() : calismaKilitAnlari(ayar, plan.baslangic, plan.kimlik),
    elleBol: calismaElleBolmeleri(ayar),
    durdurulan: calismaDurdurulanlari(ayar),
    elleSira: calismaElleSirasi(ayar),
    istasyonElle: istasyonElleIsleri(ayar, motorPlani?.ops ?? []),
  };
}

// B-2482-14: işin adım adedi (dal ve kol adediyle), anahtar emir no|OP no; pay adetleri bunu aşmaz.
const adimAdetleri = (l: readonly { emirNo: string; opNo: number; adet: number; adimAdedi?: number }[]): Map<string, number> =>
  new Map(l.map((i) => [`${i.emirNo}|${i.opNo}`, i.adimAdedi ?? i.adet]));
// Sahada çalışan adımlar; durdurulmuş adım çalışan sayılmaz, kalanı yeniden planlanır.
const calisanAdimlar = (l: readonly { emirNo: string; opNo: number; durum: string; adimDurumu?: string }[]): Set<string> =>
  new Set(l.filter((i) => i.durum === 'basladi' && i.adimDurumu === 'calisiyor').map((i) => `${i.emirNo}|${i.opNo}`));
// 4741: ek adımlar emirden okunur; bağlam okuması pahalı olduğundan yalnız ek adım varsa.
const ekAdimlarla = async (db: Db, kullanici: Kullanici, acik: readonly { tur?: string }[], yazilacak: CalismaIsi[], plan: Pick<CalismaPlani, 'baslangic' | 'ekAdimlar' | 'cikarilan'>, simdi: number): Promise<CalismaIsi[]> =>
  (acik.some((i) => (i.tur ?? 'rota') !== 'rota')
    ? ekAdimlariKat(yazilacak, (await acikEkAdimlar(db, kullanici)).filter((e) => e.yazilir && !yazilacak.some((i) => i.anahtar === e.anahtar) && !plan.cikarilan.some((c) => c.anahtar === e.anahtar)),
      (simdi - Date.parse(planAni(plan.baslangic, 0))) / 3_600_000, new Map(plan.ekAdimlar.map((e) => [e.anahtar, e.S])))
    : yazilacak);
// Çalışmadaki işin kullanıcının tanıdığı adı (4836): "<emir no> OP <no>"; pay kendi adımının adını alır. Açık emirlerde karşılığı yoksa null.
export async function isinAdi(db: Db, kullanici: Kullanici, isId: string, simdi: number): Promise<string | null> {
  const anahtar = (await calismaOku(db, kullanici, simdi)).plan?.kimlik[payOf(isId)?.kok ?? isId];
  return anahtar === undefined ? null : opMetni(anahtar);
}
// Yerinde kalan aileninkiler dışında, plandan çıkan işler.
const cikanAnahtarlar = (p: CalismaPlani, cikmayan: readonly { aile: string; neden: string }[]): Set<string> => {
  const kalan = new Set(cikmayan.filter((x) => x.neden === 'kilitli').map((x) => x.aile));
  return new Set(p.cikarilan.filter((c) => !kalan.has(c.aile)).map((c) => c.anahtar));
};
const nesneOf = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null && !Array.isArray(x) ? x as Record<string, unknown> : {});
const tersKimlik = (p: CalismaPlani | null): Map<string, string> => new Map(Object.entries(p?.kimlik ?? {}).map(([k, a]) => [a, k]));
// Canlıdaki parçalar: bölünmüş işte her parça, değilse satırın kendisi.
const parcalari = (y: YerlesimSatiri) => (y.parcalar && y.parcalar.length > 0 ? y.parcalar : [y]);

const planOkurMu = (k: Kullanici) => islemVarMi(k, 'plan.oku') || islemVarMi(k, 'plan.yaz');

export async function canliFarki(db: Db, kullanici: Kullanici, simdi: number = Date.now(), taslakla = false): Promise<CanliFarkiCevabi> {
  if (!planOkurMu(kullanici)) throw yetkiYok('Canlı planla farkı görmek plan okuma yetkisi de ister.');
  // Taslak plan.yaz ile yazılır; yazamayanın taslağı yoktur, fark ortak plandandır.
  const t = taslakla && islemVarMi(kullanici, 'plan.yaz') ? await taslakUygulanmisi(db, kullanici, simdi) : null;
  const { surum, plan, elleBol, durdurulan } = await calismaOku(db, kullanici, simdi, t?.calisma);
  if (surum === null || plan === null || plan.ops === null) return null;
  const acik = await planlanacakIsler(db, { taslakDahil: true });
  const anahtarlar = new Map(acik.map((i) => [i.id, `${i.emirNo}|${i.opNo}`]));
  const { planSurumu, yerlesimler } = await canliSira(db, [...anahtarlar.keys()]);
  const canli = new Map<string, { kaynak: YerlesimSatiri['kaynak']; baslangic: string }[]>();
  for (const y of yerlesimler) {
    const a = anahtarlar.get(y.isEmriId);
    if (a === undefined) continue;
    canli.set(a, [...(canli.get(a) ?? []), ...parcalari(y).map((p) => ({ kaynak: p.kaynak, baslangic: p.baslangic.toISOString() }))]);
  }
  const adetler = adimAdetleri(acik);
  const { yazilacak, yazilamaz, dokunulmaz } = calismaIsleri(plan.ops, plan.kimlik, new Set(anahtarlar.values()), elleBol, adetler);
  const tumu = await ekAdimlarla(db, kullanici, acik, yazilacak, plan, simdi);
  const ters = tersKimlik(plan);
  // Planlamacının durdurup kalanını taşıdığı iş farktır: operatör durdurunca canlıya geçer (3414-7 a).
  const durdurulanlar = new Set(durdurulan.map((id) => plan.kimlik[id]));
  const calisanlar = new Set([...calisanAdimlar(acik)].filter((a) => !durdurulanlar.has(a)));
  let kiyaslanan = tumu.filter((i) => !hedefsizCalismaIsi(i, adetler) && !yazilmazCalisanIs(i, calisanlar, canli.get(i.anahtar)?.length ?? 0));
  // Öncülü yerleşmediği için yazılmayan iş de fark değildir; bağlam okuması pahalı olduğundan yalnız canlıda yeri olmayan iş varsa bakılır.
  if (kiyaslanan.some((i) => !canli.has(i.anahtar))) {
    const kimlikler = new Map([...anahtarlar].map(([id, a]) => [a, id]));
    const idleri = (l: Iterable<string>) => [...new Set([...l].flatMap((a) => kimlikler.get(a) ?? []))];
    const bekleyen = await oncultenBekleyenler(db, kullanici, idleri(kiyaslanan.map((i) => i.anahtar)), idleri(canli.keys()));
    kiyaslanan = kiyaslanan.filter((i) => canli.has(i.anahtar) || !bekleyen.has(kimlikler.get(i.anahtar)!));
  }
  // Yayının katmadığı ek adımın (kilitli, çalışan...) canlıda yerinin olması "eksik" değildir: çalışmada hiç yoktur.
  // 5388: planlamacının çıkardığı iş canlıya alınınca kalkar; okuyanın kaldıramayacağı canlı kilit yerinde kalır, gönderilecek fark değildir.
  const kilitliYer = new Set(yerlesimler.filter((y) => y.kilitli || y.dondurulmus).map((y) => anahtarlar.get(y.isEmriId)));
  const cikma = cikmaKarari(plan.cikarilan.filter((c) => canli.has(c.anahtar)).map((c) => ({ ...c, isEmriId: 0, basladi: false, sabit: kilitliYer.has(c.anahtar) })), islemVarMi(kullanici, 'plan.kilitle'));
  const cikan = new Set(cikma.silinecek.map((c) => c.anahtar)), kalanCikan = new Set(cikma.kalan.map((c) => c.is.anahtar));
  const ekAdimlar = acik.filter((i) => (i.tur ?? 'rota') !== 'rota').map((i) => anahtarlar.get(i.id)!).filter((a) => !cikan.has(a));
  const f = calismaFarki(kiyaslanan, new Set([...dokunulmaz, ...calisanlar, ...ekAdimlar, ...kalanCikan]), canli, (a) => ters.get(a) ?? null, plan.baslangic);
  const ayni = f.isler.length === 0;
  const yayindan = (t === null || t.komut === 0) && await sorgular.calismaSonYayindan(db, PLANLAMA_ANAHTARI);
  // Canlıya alınmış planın saatleri canlının kendi dizişinden ayrılabilir; gönderilecek değişiklik yokken fark sayılmaz.
  const isler = [...f.isler, ...(taslakla && !yayindan ? saatiDegisenler(kiyaslanan, new Set(f.isler.map((x) => x.anahtar)), canli, plan.baslangic, simdi, new Set(t?.tasinan)) : [])];
  return {
    planSurumu, ayni, yayinda: ayni && yayindan, guncel: plan.guncel, tasinan: f.tezgah + f.sira, tezgah: f.tezgah, sira: f.sira, yeni: f.yeni, eksik: f.eksik,
    isler: isler.map((x) => ({
      ...x, ...(x.k !== null && ekAdimMi(x.k) ? { k: null } : {}), ...(taslakla ? farkYerleri(x.anahtar, kiyaslanan, canli, plan.baslangic) : {}),
    })), yazilamaz,
    ...(cikan.size + kalanCikan.size > 0 ? { cikarilan: { isler: [...cikan], kilitli: [...new Set(cikma.kalan.map((c) => c.is.aile))] } } : {}),
    ...(taslakla ? { gonderme: { calismaSurumu: surum, taslakSurumu: t?.surum ?? null, komut: t?.komut ?? 0, bozuk: t?.bozuk ?? [], secim: t?.secim ?? false } } : {}),
  };
}

export async function tabanVeCanli(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<TabanVeCanliCevabi> {
  const emirler = await emirDilimi(db);
  const emirNo = new Map(emirler.map((e) => [e.id, e.emirNo]));
  const taban = await tabanPlani(db, { uretimEmriIdleri: emirler.map((e) => e.id) });
  const acik = await planlanacakIsler(db, { taslakDahil: true });
  for (const i of acik) emirNo.set(i.uretimEmriId, i.emirNo);
  const idler = [...new Set([...taban.map((t) => t.isEmriId), ...acik.map((i) => i.id)])];
  const bilgi = await isEmriPlanBilgileri(db, idler);
  const { planSurumu, yerlesimler } = await canliSira(db, idler);
  const canli = new Map(yerlesimler.map((y) => [y.isEmriId, y]));
  const tabani = new Map(taban.map((t) => [t.isEmriId, t]));
  const ters = tersKimlik(islemVarMi(kullanici, 'plan.planlama-oku') ? (await calismaOku(db, kullanici, simdi)).plan : null);
  const isler: TabanVeCanliCevabi['isler'] = [];
  for (const id of idler) {
    const b = bilgi.get(id);
    const no = b === undefined ? undefined : emirNo.get(b.uretimEmriId);
    const t = tabani.get(id);
    const c = canli.get(id);
    if (b === undefined || no === undefined || (t === undefined && c === undefined)) continue;
    const anahtar = `${no}|${b.opNo}`;
    isler.push({
      k: ters.get(anahtar) ?? null, anahtar, isEmriId: id, uretimEmriId: b.uretimEmriId,
      taban: t === undefined ? null : { kaynak: t.kaynak, baslangic: new Date(t.baslangic).toISOString(), bitis: new Date(t.bitis).toISOString(), planSurumu: t.planSurumu },
      canli: c === undefined ? null : {
        kaynak: c.kaynak, baslangic: c.baslangic.toISOString(), bitis: c.bitis.toISOString(),
        parcalar: (c.parcalar ?? []).map((p) => ({ no: p.no, adet: p.adet, kaynak: p.kaynak, baslangic: p.baslangic.toISOString(), bitis: p.bitis.toISOString() })),
      },
    });
  }
  isler.sort((x, y) => x.uretimEmriId - y.uretimEmriId || x.anahtar.localeCompare(y.anahtar, 'tr') || x.isEmriId - y.isEmriId);
  return { planSurumu, isler };
}

// 503 a: kayıtlı çalışma planı kişiye yeni plan taslağına yazılır. İzin, sürüm ve kuyruk denetimi plan modülünündür (calismaTaslagiYaz);
// burada yalnız çalışma kaydının okunan sürümü denetlenir. Yazılacak iş yoksa taslak açılmaz. Stüdyo yetkisi çeviriden önce de aranır:
// yetkisiz kişinin kaynak okuması kısıtlıdır, "yazılacak iş yok" demek yanıltır.
export const calismaTaslagi = async (db: Db, kullanici: Kullanici, g: CalismaTaslagiGovdesi, simdi: number = Date.now()): Promise<CalismaTaslagiCevabi> =>
  (await taslagaCevir(db, kullanici, g, simdi)).cevap;

// taslakli: kişinin taslağı uygulanmış çalışma; verilirse kayıt yerine o çevrilir (önizleme).
// takilan: yazımın üst sınırında öncülünden önce kalan adımın iletisi (4821); taslakta uyarıdır, onaya ve canlıya gitmeyi durdurur.
// eski: başlama saati geçmiş, başlamamış işler (4857); onaya ve canlıya gitmeyi durdurur, önizleme söyler.
async function taslagaCevir(db: Db, kullanici: Kullanici, g: CalismaTaslagiGovdesi, simdi: number, taslakli?: Record<string, unknown>): Promise<{ cevap: CalismaTaslagiCevabi; takilan: string | null; eski: PlanEskiligi | null; saatFarki: () => Promise<CanliyaAlOnizlemesiCevabi['saatFarki']> }> {
  if (!islemVarMi(kullanici, 'plan.studyo') || !islemVarMi(kullanici, 'plan.yaz')) throw yetkiYok('Plan taslağı yazmak plan stüdyosu ve plan yazma yetkisi ister.');
  const { surum, plan, kilitler, kilitAnlari, elleBol, durdurulan, elleSira, istasyonElle } = await calismaOku(db, kullanici, simdi, taslakli);
  if (surum !== g.calismaSurumu) throw eskiSurum();
  if (plan === null || plan.ops === null) throw cakisma('Çalışmada plan yok; önce planı kurup kaydedin.');
  const acik = await planlanacakIsler(db, { taslakDahil: true });
  const anahtarlar = new Set(acik.map((i) => `${i.emirNo}|${i.opNo}`));
  const { yazilacak, yazilamaz, uyarilar } = calismaIsleri(plan.ops, plan.kimlik, anahtarlar, elleBol, adimAdetleri(acik));
  // 3414-7 a: durdurulup kalanı taşınan iş sahada hâlâ sürüyorsa canlıda yeri değişmez (plan modülü çalışan işi atlar); iş adıyla söylenir.
  const calisanlar = calisanAdimlar(acik);
  uyarilar.push(...durdurmaBekleyenler(durdurulan, plan.kimlik, calisanlar));
  if (yazilacak.length === 0 && plan.cikarilan.length === 0) throw cakisma('Plana yazılacak iş yok: sunucuda iş emri ve makinesi olan, bitmemiş iş gerekir.');
  const ek = calismaEkMesaisi(plan.baslangic, plan.ekMesai);
  const isler = await ekAdimlarla(db, kullanici, acik, yazilacak, plan, simdi);
  const an = yazimAni(simdi, plan.baslangic, isler);
  uyarilar.push(...baslamamisUyarisi(an, plan.baslangic, yazilacak, kilitler, calisanlar));
  const { kuyruklar, sabitler } = calismaKuyruklari(plan.baslangic, isler, an, kilitler, new Set(elleBol.keys()), elleSira, istasyonElle);
  const y = await calismaTaslagiYaz(db, kullanici, {
    ad: g.ad, kuyruklar, calismaSurumu: surum, ...(g.planSurumu === undefined ? {} : { planSurumu: g.planSurumu }), ekMesai: ek.satirlar, sabitler, kilitAnlari, simdi: an, cikarilan: plan.cikarilan,
  });
  const fasonDonusu = await plandanDonusYaz(db, y.taslak.id, plan, (saat) => Date.parse(planAni(plan.baslangic, saat)), simdi, calisanlar, cikanAnahtarlar(plan, y.cikmayan));
  const suren = plan.cikanSuren.filter((a) => calisanlar.has(a));
  uyarilar.push(...cikmayanUyarilari([...y.cikmayan, ...suren.map((a) => ({ ad: opMetni(a), aile: a, neden: 'basladi' as const }))]));
  uyarilar.push(...yazilmayanUyarilari(y.yerlesmeyen ?? []));
  const takilan = y.yakinsamadi === undefined ? null : yakinsamadiUyarisi(y.yakinsamadi);
  if (takilan !== null) uyarilar.push(takilan);
  const yazilmayanlar = [...y.yazilmayanlar, ...yazilamaz.filter((a) => !anahtarlar.has(a)).map((a) => {
    const [emirNo = null, op] = a.includes('|') ? a.split('|') : [];
    return { emirNo, emirId: null, kokOp: op === undefined ? null : Number(op), isEmriId: null, kokTur: null, neden: IS_EMRI_YOK.metin, nedenKodu: IS_EMRI_YOK.kod, hedef: null, bekleyenOplar: [] };
  })];
  const cevap = {
    taslak: y.taslak, yazilan: y.yazilan, atlanan: y.atlanan, yazilamaz, ekMesai: { yazilan: y.ekMesai.yazilan, atlanan: y.ekMesai.atlanan + ek.yazilamaz },
    ...(uyarilar.length > 0 ? { uyarilar } : {}), ...(y.itilen ? { itilen: y.itilen } : {}), ...(yazilmayanlar.length > 0 ? { yazilmayanlar } : {}),
  };
  // Yalnız önizleme okur; yazımdan hemen sonra, aynı işlemde çağrılır.
  const saatFarki = async () => {
    const adetler = adimAdetleri(acik), no = new Map(acik.map((i) => [i.id, `${i.emirNo}|${i.opNo}`]));
    const yazilanlar = new Map((await taslakYerlesimleriOku(db, kullanici, y.taslak.id)).yerlesimler.flatMap((x) => {
      const a = no.get(x.isEmriId);
      return a === undefined ? [] : [[a, { baslangic: Date.parse(x.baslangic), bitis: Date.parse(x.bitis) }] as const];
    }));
    const f = canliSaatFarki(
      isler.filter((i) => !hedefsizCalismaIsi(i, adetler)), yazilanlar, plan.baslangic, new Set([...calisanlar, ...(y.itilen ?? []).map((x) => `${x.emirNo}|${String(x.opNo)}`)]),
      new Map(acik.map((i) => [`${i.emirNo}|${i.opNo}`, { emirNo: i.emirNo, opNo: i.opNo, termin: i.teslim, terminSonu: i.teslim === null ? null : gunSonu(i.teslim) }])), fasonDonusu,
    );
    return f.isler.length + f.emirler.length > 0 ? f : undefined;
  };
  return { cevap, takilan, eski: planEskiligi(simdi, an, plan.baslangic, yazilacak, kilitler, calisanlar), saatFarki };
}

// 3308-5 a: çalışma planı tek komutla onaya gider ya da canlıya alınır. Plan taslağı yalnız taşıyıcıdır; yazma, onaya gönderme ve canlıya
// alma çağıranın tek işlemindedir, yetki ve kurallar o adımların kendisindedir. Biri reddederse işlem geri alınır: onaya gitmemiş ya da
// canlıya alınamamış taslak geride kalmaz.
// 4838: taslakla gelen istekte kişinin taslağı aynı işlemde ortak çalışmaya yazılır, plan çıkan sürümden gönderilir. Taslaksız istek de
// çalışma kaydını kilitler: gönderim sürerken biten bir yazma canlıya gitmeden "canlıda" görünmesin.
async function taslagiKat<G extends CalismaGonderGovdesi>(db: Db, kullanici: Kullanici, g: G, simdi: number): Promise<TaslakSecimi | { durum: 'hazir'; g: G; uygulama?: CalismaGonderCevabi['uygulama'] }> {
  if (g.taslak === undefined) {
    await sorgular.planlamaSurumKilitle(db, PLANLAMA_ANAHTARI);
    return { durum: 'hazir', g };
  }
  const u = await taslagiUygula(db, kullanici, { taslakSurumu: g.taslak.surum, calismaSurumu: g.calismaSurumu, secimler: g.taslak.secimler }, simdi, true);
  if (u.durum === 'secim') return u;
  return {
    durum: 'hazir', g: { ...g, calismaSurumu: u.calismaSurumu },
    uygulama: { uygulanan: u.uygulanan, dusen: u.dusen, oncekiSurum: g.calismaSurumu, calismaSurumu: u.calismaSurumu },
  };
}

export const calismayiOnayaGonder = (db: Db, kullanici: Kullanici, istek: CalismaGonderGovdesi, simdi: number = Date.now()): Promise<CalismaGonderSonucu> =>
  onayaGotur(db, kullanici, istek, simdi, false);

async function onayaGotur(db: Db, kullanici: Kullanici, istek: CalismaGonderGovdesi, simdi: number, yayin: boolean): Promise<CalismaGonderSonucu> {
  const h = await taslagiKat(db, kullanici, istek, simdi);
  if (h.durum === 'secim') return h;
  const { g } = h;
  // Taslak yazması ortak kilit alır, canlıya alma tek kilit ister: aynı işlemde yükseltmek iki yayını birbirine kilitlerdi. Çalışma kaydının
  // kilidi her gönderimde önce alınır; sıra değişse onaya gönderen ile canlıya alan birbirini beklerdi.
  if (yayin) await sorgular.planSurumu(db, 'tek');
  const { cevap: y, takilan, eski } = await taslagaCevir(db, kullanici, g, simdi);
  if (eski !== null) throw cakisma(eskiPlanUyarisi(eski));
  if (takilan !== null) throw cakisma(takilan);
  const senaryolar = await onayaGonder(db, kullanici, y.taslak.id, { surum: y.taslak.surum, not: g.not ?? null });
  return { ...y, taslak: { id: y.taslak.id, surum: taslakSurumu(senaryolar, y.taslak) }, senaryolar, ...(h.uygulama ? { uygulama: h.uygulama } : {}) };
}

export async function calismayiCanliyaAl(db: Db, kullanici: Kullanici, g: CalismaCanliyaAlGovdesi, simdi: number = Date.now()): Promise<CalismaGonderSonucu> {
  const y = await onayaGotur(db, kullanici, g, simdi, true);
  if ('durum' in y) return y;
  const { uyarilar: kalan, ...senaryolar } = await canliyaAl(db, kullanici, y.taslak.id, canliyaAlSecenekleri(y.taslak.surum, g));
  const uyarilar = [...new Set([...y.uyarilar ?? [], ...kalan ?? []])];
  return { ...y, taslak: { id: y.taslak.id, surum: taslakSurumu(senaryolar, y.taslak) }, senaryolar, ...(uyarilar.length > 0 ? { uyarilar } : {}) };
}

// 3669: çalışma planı gönderilmeden önce sunucunun yazacağı yerleşim önizlenir: komutla aynı taslak yazımı yapılır, sıra denetimi okunur ve
// bütün yazılar ara noktaya geri alınır (taslak, onay, canlı hiçbir şey kalmaz). Yazma hatası (sürüm, yetki, yazılacak iş yok) olduğu gibi döner.
export async function calismaOnizlemesi(db: Db, kullanici: Kullanici, istek: CalismaGonderGovdesi, simdi: number = Date.now()): Promise<GondermeOnizlemesiSonucu> {
  // Taslak bellekte uygulanır: önizleme sürerken ortak çalışma kilitlenmez, başkasının kaydı beklemez.
  const h = istek.taslak === undefined ? null : await taslakUygulanirsa(db, kullanici, { taslakSurumu: istek.taslak.surum, calismaSurumu: istek.calismaSurumu, secimler: istek.taslak.secimler }, simdi);
  if (h?.durum === 'secim') return h;
  const sonuc: { plan: CalismaPlani | null; deger: CanliyaAlOnizlemesiCevabi | null; itilen: CalismaTaslagiCevabi['itilen']; saatFarki: CanliyaAlOnizlemesiCevabi['saatFarki']; uyarilar: string[]; yazilmayanlar: CalismaTaslagiCevabi['yazilmayanlar']; eski: PlanEskiligi | null; yazim: Awaited<ReturnType<typeof planOku>> | null } = { plan: null, deger: null, itilen: undefined, saatFarki: undefined, uyarilar: [], yazilmayanlar: undefined, eski: null, yazim: null };
  const r = await kayitNoktasi(db, async () => {
    const { cevap: y, eski, saatFarki } = await taslagaCevir(db, kullanici, istek, simdi, h?.calisma);
    sonuc.saatFarki = await saatFarki();
    sonuc.eski = eski;
    // İhlalin nedeni de taslaklı planın saatinden yazılır.
    sonuc.plan = (await calismaOku(db, kullanici, simdi, h?.calisma)).plan;
    sonuc.itilen = y.itilen;
    sonuc.uyarilar = y.uyarilar ?? [];
    sonuc.yazilmayanlar = y.yazilmayanlar;
    sonuc.deger = await canliyaAlOnizlemesi(db, kullanici, y.taslak.id);
    if (sonuc.deger.ihlaller.some((i) => !i.kilitli)) sonuc.yazim = await planOku(db, kullanici, y.taslak.id);
    throw cakisma('Önizleme yazılmaz; yazılanlar geri alınır.');
  });
  if (sonuc.deger !== null) {
    const calismaPlani = sonuc.plan;
    const ters = tersKimlik(calismaPlani);
    const k = (emirNo: string, opNo: number) => ters.get(`${emirNo}|${String(opNo)}`) ?? null;
    const { ihlaller, oneri } = sonuc.deger;
    const neden = ihlalNedeni(calismaPlani, sonuc.yazim, k);
    return {
      ...sonuc.deger, planEskidi: sonuc.eski,
      ihlaller: ihlaller.map((i) => ({
        ...i, k: k(i.emirNo, i.opNo), oncul: i.oncul === null ? null : { ...i.oncul, k: k(i.oncul.emirNo, i.oncul.opNo) },
        ...(i.kilitli || sonuc.yazim === null ? {} : { neden: neden(i.emirNo, i.opNo) }),
      })),
      oneri: oneri === null ? null : { ...oneri, adimlar: oneri.adimlar.map((a) => ({ ...a, k: k(a.emirNo, a.opNo) })) },
      ...(sonuc.itilen?.length ? { itilen: sonuc.itilen.map((x) => ({ ...x, k: k(x.emirNo, x.opNo) })) } : {}),
      ...(sonuc.saatFarki ? { saatFarki: sonuc.saatFarki } : {}),
      ...(sonuc.yazilmayanlar ? { yazilmayanlar: sonuc.yazilmayanlar } : {}),
      ...(sonuc.uyarilar.length > 0 ? { uyarilar: [...new Set([...sonuc.uyarilar, ...sonuc.deger.uyarilar ?? []])] } : {}),
    };
  }
  if (!r.tamam) throw r.hata;
  throw new Error('Önizleme sonuç vermedi.');
}

// 3793 3a: kilitsiz ihlalin kaynağı yazımdan (önizlemede yazılıp geri alınan taslak) ve Kokpit'in saatlerinden okunur.
function ihlalNedeni(p: CalismaPlani | null, yazim: Awaited<ReturnType<typeof planOku>> | null, k: (emirNo: string, opNo: number) => string | null) {
  return (emirNo: string, opNo: number) => {
    if (p === null || yazim === null || p.ops === null) return null;
    const ops = p.ops;
    const kokpit = (id: string | null): number | null => {
      const l = id === null ? [] : ops.filter((o) => o.id === id || o.id.startsWith(`${id}~`)).map((o) => o.S);
      return l.length === 0 ? null : Math.min(...l.map((S) => Date.parse(planAni(p.baslangic, S))));
    };
    const anahtar = (x: { tur: string; id: number }) => `${x.tur}:${String(x.id)}`;
    const ad = new Map(yazim.kaynaklar.map((x) => [anahtar(x), x.kod ?? x.ad]));
    const adimlar: KaymaAdimi[] = yazim.yerlesimler.filter((y) => y.emirNo === emirNo).map((y) => ({
      opNo: y.opNo, kokpit: kokpit(k(y.emirNo, y.opNo)), canli: { kaynak: anahtar(y.parcalar?.[0]?.kaynak ?? y.kaynak), baslangic: Date.parse(y.baslangic) },
    }));
    const yerinde: YerindeIs[] = yazim.yerlesimler.filter((y) => y.emirNo !== emirNo && (y.durum === 'basladi' || y.kilitli || y.dondurulmus)).flatMap((y) =>
      (y.parcalar?.length ? y.parcalar : [y]).map((x) => ({
        emirNo: y.emirNo, opNo: y.opNo, kaynak: anahtar(x.kaynak), kaynakAdi: ad.get(anahtar(x.kaynak)) ?? anahtar(x.kaynak), baslangic: Date.parse(x.baslangic), bitis: Date.parse(x.bitis),
        neden: y.durum === 'basladi' ? 'sahada' as const : y.kilitli ? 'kilitli' as const : 'dondurulmus' as const,
      })));
    return kaymaNedeni(opNo, adimlar, yerinde);
  };
}

// Canlıya alma adımına giden seçenekler: 4 saat gerekçesi, başlayan işi sabitleme ve görülen kapalı saat listesi komuttan aynen geçer; "canlı değişti" hiç kabul edilmez.
export const canliyaAlSecenekleri = (surum: number, g: Pick<CalismaCanliyaAlGovdesi, 'dortSaatGerekcesi' | 'baslayanlar' | 'kapaliSaatKabul'>): Parameters<typeof canliyaAl>[3] => ({
  surum, cakismalariKabul: false, dortSaatGerekcesi: g.dortSaatGerekcesi, ...(g.baslayanlar ? { baslayanlar: g.baslayanlar } : {}),
  ...(g.kapaliSaatKabul ? { kapaliSaatKabul: g.kapaliSaatKabul } : {}),
});

const taslakSurumu = (l: { senaryolar: readonly { id: number; surum: number }[] }, t: { id: number; surum: number }): number =>
  l.senaryolar.find((x) => x.id === t.id)?.surum ?? t.surum;

// 507 3 a: plan taslağının yerleşimleri ve kilitleri kayıtlı çalışmaya yazılır (503'ün tersi). Yazma kaydın kendi yazma yolundan geçer
// (sürüm, boyut, plan.yaz denetimi, geçmiş); taslağı okumak plan okuma yetkisi ister. Sürümler okunanla aynı olmalı.
export async function taslaktanCalismaya(db: Db, kullanici: Kullanici, g: TaslaktanCalismayaGovdesi, simdi: number = Date.now()): Promise<TaslaktanCalismayaCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  const t = await taslakYerlesimleriOku(db, kullanici, g.taslakId, g.taslakSurumu);
  // 5557: yerler okunan çalışmanın üstüne yazılır; kayıttaki çalışma eski rotanın anahtarlarını taşıyabilir (atolye-komutlari.ts uygula gibi).
  const { calisma, surum: oncekiSurum } = await planlamaCalismasi(db, kullanici, simdi);
  if (calisma === null || oncekiSurum === null || oncekiSurum !== g.calismaSurumu) throw eskiSurum();
  const { plan } = await calismaOku(db, kullanici, simdi);
  const anahtarlar = new Map((await planlanacakIsler(db, { taslakDahil: true })).map((i) => [i.id, `${i.emirNo}|${i.opNo}`]));
  const ters = tersKimlik(plan);
  const yerler: TaslakYeri[] = [];
  const atlanan: string[] = [];
  for (const y of t.yerlesimler) {
    const anahtar = anahtarlar.get(y.isEmriId);
    if (anahtar === undefined) continue;
    const k = ters.get(anahtar);
    if (k === undefined) { atlanan.push(anahtar); continue; }
    yerler.push({
      k, anahtar, kaynak: y.kaynak, baslangic: y.baslangic, bitis: y.bitis, kilitli: y.kilitli,
      ...(y.parcalar ? { parcalar: y.parcalar } : {}),
    });
  }
  const r = kuralTaslaktanCalismaya(calisma, yerler);
  if (r === null) throw cakisma('Çalışmada plan ya da başlangıç günü yok; önce planı kurup kaydedin.');
  // 5388: taslakta yeri olan çıkarılmış emir plana döner. Üst emir bağı kayıtta durmaz, okunan çalışmadan alınır.
  const cikma = cikarmaOku(calisma);
  const donen = geriKoy({ ...r.deger, cikarmaEki: nesneOf(calisma).cikarmaEki }, yerler.filter((y) => cikma.cikan(y.k)).map((y) => y.k.slice(0, y.k.lastIndexOf('.'))));
  const deger = donen === null ? r.deger : { ...r.deger, w: donen.w };
  const yazilan = await planlamaYaz(db, kullanici, { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum: g.calismaSurumu });
  return { calismaSurumu: yazilan.kayit.surum, oncekiSurum, yazilan: r.yazilan, kilitli: r.kilitli, atlanan: [...atlanan, ...r.atlanan] };
}

// 508 2 a: çalışma kaydı geçmişteki bir önceki sürümüne döner (geçmiş 242 a, son 50 sürüm). Okunan sürümden sonra başka yazma olduysa
// eski sürüm (409). Dönüş de bir yazmadır: geri alınan sürüm geçmişe düşer, ikinci geri alma onu getirir. Geçmişteki sürüm saklanmayan alanları
// (genel gider 2601 a, brüt 2728 a) taşıyabilir: yazma yolundaki gibi çıkarılır.
export async function calismaGeriAl(db: Db, kullanici: Kullanici, calismaSurumu: number): Promise<CalismaGeriAlCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  const mevcut = await sorgular.planlamaSurumKilitle(db, PLANLAMA_ANAHTARI);
  if (mevcut !== calismaSurumu) throw eskiSurum();
  const onceki = await sorgular.planlamaSonGecmis(db, PLANLAMA_ANAHTARI);
  if (onceki === null) throw cakisma('Geri alınacak önceki sürüm yok.');
  await kilitKaldirmaDenetimi(db, kullanici, (await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI))?.deger, onceki.deger);
  const k = await sorgular.planlamaKaydiGuncelle(db, { anahtar: PLANLAMA_ANAHTARI, bicim: onceki.bicim, deger: saklanmayanKayitDegeri(onceki.bicim, onceki.deger), kisiId: kullanici.id });
  return { calismaSurumu: k!.surum, donulenSurum: onceki.surum };
}
