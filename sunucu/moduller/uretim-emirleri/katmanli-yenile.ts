import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { bagliTablolariSay, yerAdi } from '#cekirdek/kullanim-yerleri.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { ADIMIN_KAYITLARI } from './alt-parca-ekle.ts';
import { acikFasonSiparisleri, adimTaleplerineKilit } from './birlestirme-baglari.ts';
import { bagliMuayeneler, dogrudanAltPartiler, dugumluAdimlar, elleEzilenler, emirlerinMalzemeIhtiyaci, girdiDenetle, gonderimiKaldi, isEmirleriniYenile, sayiYaz, verilmisParcaliIsler, type DugumEsleri, type IsEmriGirdisi } from './is-emri-servis.ts';
import { kontrolLotluAdimlar } from './kontrol-lotu.ts';
import { acikEmirIhlali, fasonMu, katmanliRotayiEmreCevir, otomatikKontrolMu } from './kurallar.ts';
import { smartesEmriEngeli } from './smartes-kaynagi.ts';
import * as s from './sorgular.ts';

// 5693: hiç başlamamış çok katmanlı emre yürürlükteki rotaların uygulanması. Patlatma ve düğüm eşlemesi rota modülünde kurulur; emrin durumu,
// uygulanamama nedeni ve adımların yazılması buradadır.

export interface KatmanliEmir {
  surum: number; malzemeNo: number; emirTuru: s.UstEmirSatiri['emirTuru']; patlatmaId: number; kaynakRevizyonId: number;
  // Emirde rota adımı olan düğümler.
  dugumler: Set<string>;
}
// Tek katmanlı emirde null. kilitle: adımlara bağlı satın alma talepleri, sonra emir satırı işlem boyunca kilitlenir (sipariş yolu da talepten başlar).
export async function katmanliEmir(db: Db, emirId: number, kilitle: boolean): Promise<KatmanliEmir | null> {
  if (kilitle && (await s.emrinPatlatmasi(db, emirId)) !== null) await adimTaleplerineKilit(db, (await s.isEmirleriGetir(db, [emirId])).map((i) => i.id));
  const e = await s.ustEmirBul(db, emirId, kilitle);
  if (e === null) throw bulunamadi('Üretim emri bulunamadı.');
  const patlatmaId = await s.emrinPatlatmasi(db, emirId);
  if (patlatmaId === null || e.malzemeNo === null || e.kaynakRotaRevizyonId === null) return null;
  const rotadan = new Set((await s.isEmirleriGetir(db, [emirId])).filter((i) => i.tur === 'rota').map((i) => i.id));
  return {
    surum: e.surum, malzemeNo: e.malzemeNo, emirTuru: e.emirTuru, patlatmaId, kaynakRevizyonId: e.kaynakRotaRevizyonId,
    dugumler: new Set((await s.dugumleriGetir(db, [emirId])).filter((d) => rotadan.has(d.isEmriId)).map((d) => d.dugum)),
  };
}

const uygulanmaz = (neden: string): string => `${neden} için rota uygulanmaz.`;
// Silinen adımla giden ama engel olmayanlar: plan yeniden kurulur, plandan açılan dış işlem belgesi adımın kendisidir (elle açılanı ayrıca okunur).
const YENIDEN_KURULAN = new Set(['plan_yerlesimi', 'plan_yerlesim_parcasi', 'plan_fason_donusu', 'plan_senaryo_fason_donusu', 'uretim_emirleri_dis_islem_emri']);
export const SILINEN_ADIMDA_ENGEL: readonly string[] = ADIMIN_KAYITLARI.filter((t) => !YENIDEN_KURULAN.has(t));
const iletisi = async (is: () => unknown): Promise<string | null> => {
  try { await is(); return null; } catch (h) { if (h instanceof UygulamaHatasi) return h.message; throw h; }
};

// Emre rota neden uygulanmaz (ilk neden); uygulanabiliyorsa null. Pencere ve yazma aynı işlevi kullanır.
export async function katmanliYenilemeEngeli(db: Db, emirId: number, girdi: { isEmirleri: readonly IsEmriGirdisi[]; esler: ReadonlyMap<string, string> }): Promise<string | null> {
  const e = await s.ustEmirBul(db, emirId);
  if (e === null) throw bulunamadi('Üretim emri bulunamadı.');
  const acik = acikEmirIhlali(e.durum, e.arsiv) ?? await iletisi(() => smartesEmriEngeli(db, emirId, e.smartesYonetiyor));
  if (acik !== null) return acik;
  if (e.ustKayit || e.ustEmirId !== null || dogrudanAltPartiler(await s.altPartilerGetir(db, [emirId]), emirId).length > 0) return uygulanmaz('Emir bölündüğü ya da partilere dağıtıldığı');
  const altlar = (await s.besleyenEmirler(db, emirId)).filter((x) => x.durum !== 'iptal');
  if (altlar.length > 0) return uygulanmaz(`Alt parçası ${altlar.map((x) => x.emirNo).join(', ')} emrinde ayrıca üretildiği`);
  const adimlar = [...await s.isEmirleriGetir(db, [emirId])].sort((a, b) => a.sira - b.sira);
  const op = (id: number) => `OP ${String(adimlar.find((i) => i.id === id)!.opNo)}`;
  const baslayan = adimlar.find((i) => i.durum !== 'bekliyor');
  if (baslayan !== undefined) return uygulanmaz(`${op(baslayan.id)} başladığı`);
  const idler = adimlar.map((i) => i.id);
  const girilen = (await s.girilmisParcalar(db, idler)).find((x) => x.adet !== 0);
  if (girilen !== undefined) return uygulanmaz(`${op(girilen.isEmriId)} adımına parça girildiği`);
  // Başka işten verilen artan parça verildiği rotanın hâlindedir; yeni rotada yeri kalmayabilir.
  const [verilen] = (await verilmisParcaliIsler(db, emirId, adimlar)).keys();
  if (verilen !== undefined) return uygulanmaz(`${op(verilen)} adımına başka işten parça verildiği`);
  const fasonlar = adimlar.filter(fasonMu).map((i) => i.id);
  if (fasonlar.length > 0) {
    const [siparis] = await acikFasonSiparisleri(db, fasonlar);
    if (siparis !== undefined) return uygulanmaz(`${op(siparis[0])} adımının açık fason siparişi (${siparis[1].join(', ')}) olduğu`);
    const hareketler = await s.fasonHareketleriGetir(db, fasonlar);
    const giden = fasonlar.find((id) => gonderimiKaldi(hareketler.filter((h) => h.isEmriId === id)));
    if (giden !== undefined) return uygulanmaz(`${op(giden)} fasona gönderildiği`);
  }
  const elle = adimlar.find((i) => i.tur !== 'rota' && !otomatikKontrolMu(i));
  if (elle !== undefined) return uygulanmaz(`${op(elle.id)} emre elle eklendiği`);
  const [muayene] = await bagliMuayeneler(db, idler);
  if (muayene !== undefined) return uygulanmaz(`${op(muayene)} adımının muayene randevusu ya da kararı olduğu`);
  const [isaretli] = await s.isaretliListeliler(db, idler);
  if (isaretli !== undefined) return uygulanmaz(`${op(isaretli)} adımının kontrol listesi işaretlendiği`);
  const [elleMadde] = await s.elleMaddeSayilari(db, idler);
  if (elleMadde !== undefined) return uygulanmaz(`${op(elleMadde[0])} adımının hazırlık listesine elle madde eklendiği`);
  const yeni = await emreCevir(db, emirId, adimlar, girdi);
  const eksik = await iletisi(() => { girdiDenetle(yeni); });
  if (eksik !== null) return `${eksik} Rota uygulanmaz.`;
  const kalan = new Set(yeni.map((x) => x.opNo));
  const belgeli = new Set(await s.elleAcilanDisIslemEmirleri(db, idler));
  const lotlu = await kontrolLotluAdimlar(db, idler);
  for (const i of adimlar.filter((x) => x.tur === 'rota' && !kalan.has(x.opNo))) {
    const kayit = await bagliTablolariSay(db, { tablo: 'uretim_emirleri_is_emri', sutun: 'id', deger: i.id, haric: ['emir_adimi'], ayrica: SILINEN_ADIMDA_ENGEL });
    const yerler = new Set([...kayit.map((x) => yerAdi(x.tablo)), ...(belgeli.has(i.id) ? [yerAdi('uretim_emirleri_dis_islem_emri')] : []), ...(lotlu.has(i.id) ? ['kontrol lotları'] : [])]);
    if (yerler.size > 0) return uygulanmaz(`${op(i.id)} yeni rotada olmadığı ve üstünde kayıt (${[...yerler].join(', ')}) bulunduğu`);
  }
  return null;
}

const MALZEME_KONTROLU = 'Malzeme ihtiyacı değişti; ayrılan, istenen ve teslim edilen malzemeyi kontrol edin.';
async function ihtiyaci(db: Db, emirId: number): Promise<Map<number, number>> {
  const t = new Map<number, number>();
  for (const x of (await emirlerinMalzemeIhtiyaci(db, [emirId])).get(emirId) ?? []) t.set(x.malzemeNo, (t.get(x.malzemeNo) ?? 0) + Number(x.brut));
  return t;
}

async function emreCevir(db: Db, emirId: number, adimlar: readonly s.IsEmriSatiri[], girdi: { isEmirleri: readonly IsEmriGirdisi[]; esler: ReadonlyMap<string, string> }): Promise<IsEmriGirdisi[]> {
  const dugumler = new Map((await s.dugumleriGetir(db, [emirId])).map((d) => [d.isEmriId, d]));
  const baglar = new Map((await s.isEmriOperasyonlari(db, adimlar.map((i) => i.id))).map((x) => [x.isEmriId, x]));
  return katmanliRotayiEmreCevir(dugumluAdimlar(adimlar, dugumler, baglar), girdi.isEmirleri, girdi.esler);
}

// Pencerenin onaydan önce gösterdiği satırlar: elle verilmiş hangi değer rotadakiyle değişir. Yazmaz.
export async function katmanliEzilenler(
  db: Db, emirId: number, g: { isEmirleri: readonly IsEmriGirdisi[]; dugumler: DugumEsleri; eskiRota: (revizyonId: number) => Promise<IsEmriGirdisi[]> },
): Promise<string[]> {
  const adimlar = await s.isEmirleriGetir(db, [emirId]), dugumler = new Map((await s.dugumleriGetir(db, [emirId])).map((d) => [d.isEmriId, d]));
  const rota = await emreCevir(db, emirId, adimlar, { isEmirleri: g.isEmirleri, esler: g.dugumler.esler });
  const l = await elleEzilenler(db, adimlar.filter((i) => i.tur === 'rota'), rota, (id) => g.dugumler.eskiRevizyonlar.get(dugumler.get(id)?.dugum ?? '') ?? null, g.eskiRota);
  const parcasi = new Map([...dugumler.values()].map((d) => [d.opNo, d.malzemeNo]));
  const kartlar = await malzemeOzetleri(db, l.flatMap((x) => parcasi.get(x.opNo) ?? []));
  return l.map((x) => { const no = parcasi.get(x.opNo); return `${no === undefined ? '' : `${kartlar.get(no)?.kod ?? `#${String(no)}`} `}OP ${String(x.opNo)}: ${x.metin}`; });
}

// Emri kilitler, koşulları kilit altında yeniden denetler ve adımları yeni patlatmaya geçirir. adimlar: rotadan gelen adımların düğümü ve rotadaki
// numarası (şartname ve ekipman onunla bağlanır). degisenler satırı, adımın parçasının koduyla başlar.
export async function katmanliEmriYenile(
  db: Db, kullanici: Kullanici, emirId: number,
  g: { surum: number; kaynakRotaRevizyonId: number; patlatmaId: number; isEmirleri: IsEmriGirdisi[]; dugumler: DugumEsleri; eskiRota: (revizyonId: number) => Promise<IsEmriGirdisi[]> },
): Promise<{ degisenler: string[]; uyari: string | null; adimlar: { id: number; dugum: string; kaynakOpNo: number }[] }> {
  if (await katmanliEmir(db, emirId, true) === null) throw cakisma('Bu emir çok katmanlı değil.');
  const engel = await katmanliYenilemeEngeli(db, emirId, { isEmirleri: g.isEmirleri, esler: g.dugumler.esler });
  if (engel !== null) throw cakisma(engel);
  const once = await s.dugumleriGetir(db, [emirId]);
  const ihtiyacOnce = await ihtiyaci(db, emirId);
  const { degisenler } = await isEmirleriniYenile(db, kullanici, emirId, g);
  const rotadan = new Set((await s.isEmirleriGetir(db, [emirId])).filter((i) => i.tur === 'rota').map((i) => i.id));
  const sonra = (await s.dugumleriGetir(db, [emirId])).filter((d) => rotadan.has(d.isEmriId));
  const parcasi = new Map([...once, ...sonra].map((d) => [d.opNo, d.malzemeNo]));
  const ihtiyac = await ihtiyaci(db, emirId);
  const degisenIhtiyac = [...new Set([...ihtiyacOnce.keys(), ...ihtiyac.keys()])].filter((m) => Math.abs((ihtiyacOnce.get(m) ?? 0) - (ihtiyac.get(m) ?? 0)) > 1e-6);
  const kartlar = await malzemeOzetleri(db, [...parcasi.values(), ...degisenIhtiyac]);
  const kodu = (no: number): string => kartlar.get(no)?.kod ?? `#${String(no)}`;
  return {
    degisenler: [...degisenler.map((x) => {
      const no = parcasi.get(Number(/^OP (\d+)(?!\d|,)/.exec(x)?.[1]));
      return no === undefined ? x : `${kodu(no)} ${x}`;
    }),
    ...degisenIhtiyac.map((m) => `${kodu(m)} ihtiyacı ${sayiYaz(ihtiyacOnce.get(m) ?? 0)} → ${sayiYaz(ihtiyac.get(m) ?? 0)}`)],
    // Ayırma, istek ve teslim emre ya da kalan adıma bağlıdır; kendiliğinden değişmez.
    uyari: degisenIhtiyac.length === 0 ? null : MALZEME_KONTROLU,
    adimlar: sonra.map((d) => ({ id: d.isEmriId, dugum: d.dugum, kaynakOpNo: d.kaynakOpNo })),
  };
}
