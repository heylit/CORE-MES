import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { hedefMotorAyari } from './motor-ayari.ts';
import { calismayaMotorAyari } from './motor-ayari-kurallar.ts';
import { kisiTezgahiCoz } from './girdi/kaynaklar-kurallar.ts';
import { planAni } from './planlama-kurallar.ts';
import { hedef, istasyonKisiVardiyasiz, surenOncul, istasyonPasif, makineYok, seciliMakineYok, yetkinKisiYok, NEDEN_OLCULEMEDI, sureBos, yerlesmemeNedeni, zamanNedeni, type YerlesmemeNedeni, type ZamanAdayi } from './planlanamama-kurallar.ts';
import { cozumHazirligi, type EkAdim, type PlanBenzetimi } from './plan-girdisi.ts';
import { hazirlaVeCoz, type MotorDurumu, type MotorPlani } from './plan-motoru.ts';
import { hesapSuresiMs } from './hesap-suresi.ts';
import { planCozumKaynagi } from './planlama-servis.ts';
import { baglantiyiYokla } from './sorgular.ts';
import type { PlanMotoruCozucusu, PlanMotoruIstegi } from './servis.ts';

// ADR 0018 karar 5: plan modülünün planMotoruCozucusu kaydının karşılığı. Girdiyi bu modül kurar (planlama sayfasının çalışması, Reçete ve
// Rota kaydı ve sunucunun güncel emir, rota ve kaynakları); motor aramasız koşar: 'sabit' kuyruktaki tezgâh sırasını korur, 'yeni' sırayı ve
// tezgâhı kuraldan kurar (motor yerleşimi ve hızlı deneme; kuyruğun tezgâhı adaylara eklenir).
// Motorun yerleştiremediği iş yerlesmeyen'dedir, nedeni nedenler'de (981 a-1): plan onu yerleşmemiş bırakır, ötekiler yazılır. Vardiyası
// tanımsız tezgâhın işi vardiyasiz'dadır (168 b): plan onu uyarıyla boş bırakır, komutu durdurmaz.
// 3724: aynı oturumun turları (servis.ts kol turu) girdiyi bir kez okur ve tek süre sınırını paylaşır: plan kilidi altındaki işlem
// en çok plan hesap süresi (Sistem Ayarları, 4299 a) çözüm bekler. Çözüm sürerken bağlantı sorgusuz kalmaz (canliTut): boşta işlem sınırı işlemi kesmez.
export const sunucuPlanCozucusu: PlanMotoruCozucusu = async (db: Db, istek: PlanMotoruIstegi) => {
  const oturum = istek.oturum ?? {};
  let sureMs = oturumSuresi.get(oturum);
  if (sureMs === undefined) { sureMs = await hesapSuresiMs(db); oturumSuresi.set(oturum, sureMs); }
  const sonAn = oturum.sonAn ??= Date.now() + sureMs;
  const anahtar = `${String(istek.simdi.getTime())}|${String(istek.taslakId)}`;
  if (oturum.girdi?.anahtar !== anahtar) oturum.girdi = { anahtar, deger: await cozumKaynagi(db, istek) };
  const kaynak = oturum.girdi.deger as CozumKaynagi;
  return canliTut(db, coz(kaynak, { ...istek, sonAn, sureMs }));
};
type CozumKaynagi = Parameters<typeof coz>[0];
// Oturumun turları ayarı bir kez okur: tur arasında ayar değişse de iletideki süre ve sınır aynı kalır.
const oturumSuresi = new WeakMap<object, number>();

// Hesap sürerken bağlantı aralıkla sorgulanır; hesap bitince süren yoklama beklenir, bağlantı sonraki sorguya boş döner. Yoklama hatası
// (işlem kesildi) hesabın sonucunu bekletmez, sonraki sorguda yüzeye çıkar. 5 sn: varsayılan boşta işlem sınırının (30 sn) çok altı.
export const YOKLAMA_ARALIGI_MS = 5_000;
export async function canliTut<T>(db: Db, is: Promise<T>, araMs: number = YOKLAMA_ARALIGI_MS): Promise<T> {
  let suren: Promise<void> = Promise.resolve();
  const sayac = setInterval(() => { suren = suren.then(() => baglantiyiYokla(db)).catch(() => undefined); }, araMs);
  try { return await is; } finally { clearInterval(sayac); await suren; }
}
async function cozumKaynagi(db: Db, istek: PlanMotoruIstegi): Promise<CozumKaynagi> {
  const kaynak = await planCozumKaynagi(db, istek.simdi.getTime());
  // Girdi güncel motor ayarıyla gelir; taslak kendi sürümüyle dizilir (774 a).
  const { degerler } = await hedefMotorAyari(db, istek.taslakId);
  return { ...kaynak, calisma: calismayaMotorAyari(kaynak.calisma, degerler) };
}

// 686 a: ek adım alanı plan modülünün isteğine ayrıca girer; çözücü alanı olan ve olmayan isteği aynı okur.
export async function coz(
  kaynak: { calisma: unknown; kayit: unknown; kaynak: Parameters<typeof cozumHazirligi>[0]['kaynak'] },
  istek: PlanMotoruIstegi & { ekAdimlar?: readonly EkAdim[]; sonAn?: number; sureMs?: number } & PlanBenzetimi,
  cozucu: typeof hazirlaVeCoz = hazirlaVeCoz,
): Promise<Awaited<ReturnType<PlanMotoruCozucusu>> & { vardiyasiz: string[]; malzemeBekleyen: string[]; nedenler: Record<string, YerlesmemeNedeni> }> {
  // 1952 iş 2b: paralel bölme yalnız motor önerisindedir ('yeni'); sabit kip kuyruğun tezgâh sırasını korur, pay oraya sığmaz.
  const calisma = istek.kip === 'yeni' ? kaynak.calisma : bolmesiz(kaynak.calisma);
  const hazirlik = cozumHazirligi({
    ...kaynak,
    calisma,
    kaynak: sanalAdimAdetleriyle(kaynak.kaynak, istek.sanalEmirler),
    istek: {
      simdi: istek.simdi.toISOString(), kuyruklar: istek.kuyruklar, sabitler: istek.sabitler,
      ...(istek.kisiKuyruklari?.length ? { kisiKuyruklari: istek.kisiKuyruklari.map((q) => ({ kisiId: q.kisiId, anahtarlar: [...q.anahtarlar] })) } : {}),
      ...(istek.kisiAdaylari?.length ? { kisiAdaylari: istek.kisiAdaylari.map((x) => ({ anahtar: x.anahtar, kisiIdler: [...x.kisiIdler] })) } : {}),
      ...(istek.kisiSabitleri?.length ? { kisiSabitleri: istek.kisiSabitleri.map((x) => ({ ...x })) } : {}),
      calisanlar: istek.calisanlar.map((c) => ({ anahtar: c.anahtar, makineId: c.makineId, baslangic: c.baslangic, sayimAni: c.sayimAni, kalanVerimliDk: c.kalanVerimliDk })),
      ...(istek.ekMesai ? { ekMesai: istek.ekMesai.map((e) => ({ makineId: e.makineId, gun: e.gun, vardiyaId: e.vardiyaId, ...(e.personelId == null ? {} : { personelId: e.personelId }) })) } : {}),
      ...(istek.baglar ? { baglar: istek.baglar.map((x) => ({ anahtar: x.anahtar, oncul: x.oncul })) } : {}),
      ...(istek.ekAdimlar ? { ekAdimlar: istek.ekAdimlar.map((e) => ({ ...e })) } : {}),
      ...(istek.fasonBekleme ? { fasonBekleme: istek.fasonBekleme.map((x) => ({ anahtar: x.anahtar, gun: x.gun, ...(x.muayeneGun === undefined ? {} : { muayeneGun: x.muayeneGun }) })) } : {}),
      ...(istek.sanalEmirler ? { sanalEmirler: istek.sanalEmirler.map((x) => ({ ...x })) } : {}),
      ...(istek.emirDegisiklikleri ? { emirDegisiklikleri: istek.emirDegisiklikleri.map((x) => ({ ...x })) } : {}),
      ...(istek.kapaliMakineler ? { kapaliMakineler: [...istek.kapaliMakineler] } : {}),
      ...(istek.kapaliGunler ? { kapaliGunler: [...istek.kapaliGunler] } : {}),
    },
  });
  const { girdi: g, plan } = await cozucu({ hazirlik, kip: istek.kip, olcu: true, ...(istek.sonAn === undefined ? {} : { sonAn: istek.sonAn }) }, istek.sureMs);
  if (g === null) throw cakisma('Sunucu plan motoru planlama sayfasının çalışma kaydı olmadan plan kuramaz. Planlama sayfasını açıp bir kez kaydedin.');
  const yerlesmeyen = [...g.yerlesmeyen];
  const nedenler: Record<string, YerlesmemeNedeni> = Object.fromEntries(g.yerlesmeyen.map((a) => [a, ROTADA_YOK]));
  const vardiyasiz = [...g.vardiyasiz];
  const malzemeBekleyen: string[] = [];
  const kisiYerlesimleri: KisiYerlesimi[] = [];
  if (plan === null) return { yerlesimler: [], yerlesmeyen, vardiyasiz, malzemeBekleyen, nedenler };
  const basarisiz = new Set((plan.fail ?? []).map(String));
  const gelmeyen = new Set(plan.olcu?.gelmeyen ?? []);
  const vardiyasizSuren = new Set((plan.vardiyasizSuren ?? []).filter((id) => !vardiyasiz.includes(g.kimlik[id] ?? '')));
  const neden = (id: string): MotorNedeni | undefined => (plan.failNeden ?? {})[id];
  // Motorun 'zaman' nedeni aday tezgâhların ölçüsüyle ayrılır; ölçüyü iş parçacığı yerleşmeyen iş varken alır (3724), burada yalnız okunur.
  const zamanli = new Set([...basarisiz].filter((id) => neden(id)?.kod === 'zaman' || neden(id) === undefined));
  let olcum: Record<string, ZamanOlcumu | null> | null = null;
  const zaman = (id: string): ZamanOlcumu | null => { olcum ??= zamanOlcumu(plan); return zamanli.has(id) ? olcum[id] ?? null : null; };
  const yerlesimler: { anahtar: string; makineId: number; baslangic: string; bitis: string }[] = [];
  const parcaliYerlesimler: ParcaliYerlesim[] = [];
  for (const id of g.sira) {
    const r = plan.ops[id];
    const anahtar = g.kimlik[id]!;
    const paylar = payKimlikleri(plan.ops, id);
    if (paylar.length > 1) {
      if (basarisiz.has(id) && gelmeyen.has(id.slice(0, id.lastIndexOf('.')))) { malzemeBekleyen.push(anahtar); continue; }
      const adetler = payAdetleri(g.st, id, paylar.length);
      const parcalar = paylar.map((p, n) => ({ p, n, r: plan.ops[p] })).flatMap(({ p, n, r: x }) => {
        if (x === undefined || basarisiz.has(p) || !Number.isFinite(x.S) || !Number.isFinite(x.C) || adetler === null) return [];
        const m = String(x.m), kisiId = kisiIdOf(m), makineId = m.startsWith(KISI_TEZGAHI) ? null : Number(m);
        if (!Number.isInteger(kisiId ?? makineId)) return [];
        return [{ no: n + 1, adet: adetler[n]!, makineId, kisiId, baslangic: planAni(g.baslangic, x.S), bitis: planAni(g.baslangic, x.C) }];
      });
      if (parcalar.length !== paylar.length) {
        yerlesmeyen.push(anahtar);
        nedenler[anahtar] = yerlesmemeNedeniOf(g, id, (p) => plan.ops[p] !== undefined && !basarisiz.has(p), neden(id), kaynak.kaynak, zaman, vardiyasizSuren);
        continue;
      }
      parcaliYerlesimler.push({ anahtar, parcalar });
      continue;
    }
    const kisiId = r === undefined ? null : kisiIdOf(String(r.m));
    const makineId = r === undefined || String(r.m).startsWith(KISI_TEZGAHI) ? NaN : Number(r.m);
    if (basarisiz.has(id) && gelmeyen.has(id.slice(0, id.lastIndexOf('.')))) { malzemeBekleyen.push(anahtar); continue; }
    if (r === undefined || basarisiz.has(id) || !(Number.isInteger(makineId) || Number.isInteger(kisiId)) || !Number.isFinite(r.S) || !Number.isFinite(r.C)) {
      yerlesmeyen.push(anahtar);
      nedenler[anahtar] = yerlesmemeNedeniOf(g, id, (p) => plan.ops[p] !== undefined && !basarisiz.has(p), neden(id), kaynak.kaynak, zaman, vardiyasizSuren);
      continue;
    }
    const yer = { anahtar, baslangic: planAni(g.baslangic, r.S), bitis: planAni(g.baslangic, r.C) };
    if (kisiId !== null) kisiYerlesimleri.push({ ...yer, kisiId });
    else yerlesimler.push({ ...yer, makineId });
  }
  // Kişi yeri yalnız varsa döner: kişi kuyruğu olmayan istek ve sonuç eskisi gibidir.
  return {
    yerlesimler, yerlesmeyen, vardiyasiz, malzemeBekleyen, nedenler, ...(kisiYerlesimleri.length > 0 ? { kisiYerlesimleri } : {}),
    ...(parcaliYerlesimler.length > 0 ? { parcaliYerlesimler } : {}),
  };
}

type ParcaliYerlesim = NonNullable<Awaited<ReturnType<PlanMotoruCozucusu>>['parcaliYerlesimler']>[number];
// Motorun paylarının kimliği: ilk pay adımın kimliği, ötekiler "~2", "~3" ekiyle (engine.js compile). Tek kimlik bölünmemiş adımdır.
function payKimlikleri(ops: Record<string, unknown>, id: string): string[] {
  const l = [id];
  while (ops[`${id}~${String(l.length + 1)}`] !== undefined) l.push(`${id}~${String(l.length + 1)}`);
  return l;
}
// Payın adedi motorun bölmesindeki gibidir: adımın adedi (opAdet, yoksa siparişin adedi) eşit bölünür, kalan ilk paylara. Adet okunamazsa null.
function payAdetleri(st: MotorDurumu, id: string, n: number): number[] | null {
  const D = st['D'] as { opAdet?: Record<string, unknown>; siparisler?: { id: unknown; adet: unknown }[] } | undefined;
  const sip = String(id.slice(0, id.lastIndexOf('.')));
  const ham = D?.opAdet?.[id] ?? D?.siparisler?.find((x) => String(x.id) === sip)?.adet;
  const adet = Number(ham);
  if (ham == null || !Number.isInteger(adet) || adet < n) return null;
  return Array.from({ length: n }, (_, p) => Math.floor(adet / n) + (p < adet % n ? 1 : 0));
}
// Çalışmanın bölme ayarı kapatılır; çağıranın nesnesi değişmez.
function bolmesiz(calisma: unknown): unknown {
  if (typeof calisma !== 'object' || calisma === null) return calisma;
  const c = calisma as { param?: Record<string, unknown> };
  return { ...c, param: { ...(c.param ?? {}), bolmeKip: 'kapali' } };
}

// 1527: sanal emrin (deneme emri) adım adetleri kaynak okumasının adimAdetleri'ne gerçek emirdeki anahtarla ("emir no|OP no") eklenir;
// motor dal adımını (1257 a) gerçek emirdeki gibi okur, çarpanı kendisi uygulamaz. Çağıranın nesnesi değişmez.
export function sanalAdimAdetleriyle<K extends { durum: unknown; ek: unknown } | null>(kaynak: K, sanalEmirler: PlanBenzetimi['sanalEmirler']): K {
  const ek = Object.fromEntries((sanalEmirler ?? []).flatMap((e) => Object.entries(e.adimAdetleri ?? {}).map(([op, n]) => [`${e.no}|${op}`, n])));
  if (kaynak === null || Object.keys(ek).length === 0 || typeof kaynak.durum !== 'object' || kaynak.durum === null) return kaynak;
  const durum = kaynak.durum as { adimAdetleri?: Record<string, number> | null };
  return { ...kaynak, durum: { ...durum, adimAdetleri: { ...(durum.adimAdetleri ?? {}), ...ek } } };
}

// 1888 b: kişinin el tezgâhı motorda bu önekle durur (motor/emirler.js kisiTezgahi); 4300: kisi-<kişi>-<istasyon> da kişinindir.
const KISI_TEZGAHI = 'kisi-';
const kisiIdOf = (m: string): number | null => (m.startsWith(KISI_TEZGAHI) ? kisiTezgahiCoz(m)?.kisiId ?? NaN : null);
type KisiYerlesimi = NonNullable<Awaited<ReturnType<PlanMotoruCozucusu>>['kisiYerlesimleri']>[number];
// Motorda karşılığı olmayan kuyruk işi: adım ürünün yürürlükteki rotasında yok (983 b), emir ya da ürünü okunamadı.
const ROTADA_YOK = yerlesmemeNedeni('rotada-yok', 'Adım ürünün yürürlükteki rotasında ya da emirlerde bulunamadı.');
// Öncülü yerleşmeyen iş bekler (981 a-1): öncül kuyrukta yerleşmedi ya da motorda tezgâhı yok (pasif makine, kişi kaynağı).
// Kaynakta adayı boşaltan sebep (adayNedeni) önce gelir: kuyruğun tezgâhı adaylara eklendiğinden pasif makinedeki iş motorda 'aday'
// değil 'zaman' çıkar, gerçek sebep yine kaynaktadır. 2780: 'zaman' aday tezgâhların ölçüsüyle tek nedene iner (zamanNedeni).
function yerlesmemeNedeniOf(
  g: { oncul: Record<string, string[]>; kimlik: Record<string, string> }, id: string, yerlesti: (p: string) => boolean,
  neden: MotorNedeni | undefined, kaynak: AdayKaynagi | null, zaman: (id: string) => ZamanOlcumu | null, vardiyasizSuren: ReadonlySet<string>,
): YerlesmemeNedeni {
  const p = (g.oncul[id] ?? []).find((x) => !yerlesti(x));
  if (p === undefined) {
    const ayrinti = neden?.kod !== 'oncul' && g.kimlik[id] !== undefined ? adayNedeni(kaynak, g.kimlik[id]) : null;
    if (ayrinti !== null) return ayrinti;
    if (neden?.kod === 'aday') return yerlesmemeNedeni('bilinmiyor', 'Sunucu motoru adım için aday tezgâh bulamadı; nedeni ölçülemedi.');
    const z = neden?.kod === 'oncul' ? null : zaman(id);
    return z === null ? NEDEN_OLCULEMEDI : zamanNedeni(z);
  }
  const a = g.kimlik[p];
  if (a !== undefined && vardiyasizSuren.has(p)) return surenOncul(a.replace('|', ' OP '));
  return yerlesmemeNedeni('oncul', a === undefined ? 'Önceki adım yerleşmedi.' : `Önceki adım (${a.replace('|', ' OP ')}) yerleşmedi.`);
}

type MotorNedeni = NonNullable<MotorPlani['failNeden']>[string];
// Aday tezgâhların ufuktaki ölçüsü motorun derlemesindendir (plan-motoru.ts olc): açık saat vardiya takvimi, tatil ve kapalı gündür
// (workIn); işçi kısıtı checkUse'un kalıcı ret koşuludur (yetkin kişi, grup ve toplam personel ufkun hiçbir diliminde yok).
type ZamanOlcumu = Parameters<typeof zamanNedeni>[0];
function zamanOlcumu(plan: Pick<MotorPlani, 'fail' | 'olcu' | 'buyumeKesildi'>): Record<string, ZamanOlcumu | null> {
  const o = plan.olcu;
  if (o === undefined) return {};
  return Object.fromEntries((plan.fail ?? []).map((ham, n) => {
    const x = o.olculer[n] ?? null;
    if (x === null) return [String(ham), null];
    const adaylar: ZamanAdayi[] = x.adaylar.map((a) => ({ makine: hedef('makine', a.m, a.ad), acikSaat: a.acikSaat, sureSaat: a.sureSaat, personelYok: a.personelYok, kisi: a.kisi, blok: a.blok, ayarci: a.ayarci }));
    return [String(ham), { ufukGun: x.ufukGun, malzemeHazirSaat: x.malzemeHazirSaat, adaylar, takvimSinirda: o.sinirda, buyumeKesildi: plan.buyumeKesildi === true }];
  }));
}

// Kaynak okumasının (planlama sayfasının çerçeve biçimi) adayı belirleyen alanları; motor/girdi.js rrCevir ve rrKaynagiCevir aynı alanları okur.
export interface AdayKaynagi { durum: unknown; ek: unknown }
interface KaynakAdimi { opNo?: unknown; stationId?: unknown; machineId?: unknown; fasonId?: unknown; proc?: unknown; chg?: unknown; cycle?: unknown; alts?: unknown; altTimes?: unknown }
const bosSure = (x: unknown): boolean => x === null || x === undefined || x === '' || !Number.isFinite(Number(x));
// B-2482-32: motorun 'aday' nedeni ("işi yapabilecek tezgâh ya da fasoncu yok") için kaynaktaki sebep. Sıra: adımın işlem süresi boş (1737 c:
// süresiz aday plana girmez), insanlı istasyonda vardiyası olan yetkin kişi yok (1952), istasyonun aktif makinesi yok. Adım ya da emir
// kaynakta bulunamazsa ya da üçü de değilse null: motorun genel metni yazılır.
export function adayNedeni(kaynak: AdayKaynagi | null, anahtar: string): YerlesmemeNedeni | null {
  const d = (kaynak?.durum ?? null) as {
    routes?: Record<string, { steps?: KaynakAdimi[] }>; stations?: { id: string; name?: string; code?: string; aktif?: boolean }[];
    machines?: { id?: string; stationId: string; aktif?: boolean }[]; people?: { id: string; active?: boolean; skills?: string[] }[];
    emirler?: { orders?: { no: string; itemId: string }[] };
  } | null;
  const ek = (kaynak?.ek ?? null) as { insanliIstasyonlar?: unknown[]; takvim?: { kisiVardiyasi?: Record<string, string>; donemler?: { kisiVardiyasi?: Record<string, string> }[] } | null } | null;
  const ayrac = anahtar.lastIndexOf('|');
  const no = anahtar.slice(0, ayrac), opNo = Number(anahtar.slice(ayrac + 1));
  const emir = d?.emirler?.orders?.find((o) => o.no === no);
  const adim = emir === undefined ? undefined : (d?.routes?.[emir.itemId]?.steps ?? []).find((s) => Number(s.opNo) === opNo);
  if (adim === undefined || typeof adim.stationId !== 'string' || adim.stationId === '') return null;
  const altSure = (g: string): unknown => ((adim.altTimes ?? {}) as Record<string, { cycle?: unknown } | undefined>)[g]?.cycle;
  const alternatifler = Array.isArray(adim.alts) ? (adim.alts as string[]).filter((g) => !bosSure(altSure(g))) : [];
  // Ana istasyonun süresi motor/girdi.js rrCevir'in kuralıdır (2701): işlem ya da değişim süresi; işlem alanı olmayan kayıtta çevrim.
  const anaSureli = !bosSure(adim.proc) || !bosSure(adim.chg) || (adim.proc === undefined && !bosSure(adim.cycle));
  const istasyon = d?.stations?.find((x) => x.id === adim.stationId);
  const ist = hedef('istasyon', adim.stationId, istasyon?.name ?? istasyon?.code ?? adim.stationId);
  if (!anaSureli && alternatifler.length === 0) return sureBos(ist);
  if (istasyon !== undefined && istasyon.aktif === false && ist !== null) return istasyonPasif(ist);
  const insanli = new Set((ek?.insanliIstasyonlar ?? []).map(String));
  if (insanli.has(adim.stationId)) {
    // 4931: vardiyası ileri dönemde başlayan kişi de adaydır.
    const vardiyalar = [ek?.takvim, ...(ek?.takvim?.donemler ?? [])].map((y) => y?.kisiVardiyasi ?? {});
    const yetkin = (d?.people ?? []).filter((k) => k.active !== false && (k.skills ?? []).map(String).includes(adim.stationId as string));
    if (yetkin.some((k) => vardiyalar.some((v) => !!v[k.id]))) return null;
    if (ist === null) return null;
    return yetkin.length === 0 ? yetkinKisiYok(ist) : istasyonKisiVardiyasiz(ist);
  }
  const makineVar = istasyon !== undefined && (d?.machines ?? []).some((m) => m.stationId === adim.stationId && m.aktif !== false);
  if (makineVar && ist !== null && typeof adim.machineId === 'string' && !(d?.machines ?? []).some((m) => m.id === adim.machineId && m.aktif !== false)) return seciliMakineYok(ist);
  return makineVar || ist === null ? null : makineYok(ist);
}
