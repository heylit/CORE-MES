import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { ozetliKilitAl } from '#cekirdek/kilit.ts';
import type { SmartesKapatmaCevabi, SmartesKapatmaDurumu, SmartesKapatmaIslemi, SmartesKapatmaOnizlemesi } from '#paylasilan/sozlesme/smartes-kapatma.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import { emirAcilmaAni, emirAdimlari, emirNolari, isEmriOzetleri, smartesKaynakliEmirler } from '../../uretim-emirleri/disari.ts';
import { gideniKilitle, kopukBaglar } from '../elle-esleme/sorgular.ts';
import type { SmartesIstemcisi } from '../istemci.ts';
import { type AynaSatiri, aynaSatiriOku, ESLESMEMIS_ILETISI, eskiBicimOzetMi, ILERLEME_METODU, uretilenParametreleri } from '../kurallar.ts';
import { baglantiDurumu, hataMetni, okumaCagrisi } from '../servis.ts';
import { alimGrubuKilidi, gidenSatirlari } from '../sorgular.ts';
import { BASKASINDA, pasifEngeli, silmeEngeli, silmePencereleri } from './kurallar.ts';
import { atilmisSilme, baskasindaMi, eslenmisMi, gidenAcilisi, hareketler, kapatmaYaz, sonKapatmalar } from './sorgular.ts';

const GUN = 86_400_000;
// WorkordersList kaydı planlanan başlangıcıyla süzer: geçmişe ve geleceğe planlanmış iş de görülsün.
const GERI_MS = 730 * GUN;
const ILERI_MS = 365 * GUN;
const ALINMIS = 'SmartES\'ten alınan emrin işi buradan kapatılmaz.';

export interface Hedef { isEmriId: number; no: string; smartesId: number | null; kopuk: boolean }
// Adımın SmartES'teki işi: kabul edilmiş gönderim, yoksa bağı koparılmış ve yerine yenisi gitmemiş kayıt.
export async function hedefler(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, Hedef>> {
  const kopuk = await kopukBaglar(db, isEmriIdleri);
  const l = new Map([...kopuk].map(([isEmriId, k]): [number, Hedef] => [isEmriId, { isEmriId, no: k.smartesNo, smartesId: k.smartesId, kopuk: true }]));
  for (const g of await gidenSatirlari(db, isEmriIdleri)) {
    if (g.ozet !== null || g.durum !== 'hata') l.set(g.isEmriId, { isEmriId: g.isEmriId, no: g.smartesIsEmriNo, smartesId: g.smartesId, kopuk: false });
  }
  return l;
}

// Numarayı taşıyan bütün SmartES kayıtları, üretilen adedi hatalı dahil; okunamazsa nedeni.
export async function kayitlariOku(istemci: SmartesIstemcisi, no: string, simdi: Date, oku: SmartesIstemcisi['liste']): Promise<AynaSatiri[] | string> {
  const p = uretilenParametreleri({ ad: 'WorkOrderNo', deger: no }, new Date(simdi.getTime() - GERI_MS), new Date(simdi.getTime() + ILERI_MS), true);
  const r = await okumaCagrisi(istemci, ILERLEME_METODU, p, simdi, oku);
  if (r.tur !== 'basarili') return `SmartES okunamadı: ${hataMetni(r)}`;
  const l = r.deger.map((x) => aynaSatiriOku(x, new Map()));
  // Kimliği ya da numarası okunamayan satır hangi iş olduğunu gizler: yok sayılırsa "tek kayıt" ya da "silindi" yanlış olurdu.
  return l.includes(null) ? 'SmartES okunamadı: kaydın kimliği ya da numarası okunamadı' : l.flatMap((x) => (x !== null && x.no === no ? [x] : []));
}

// Kaydın üretimsiz olduğunu göstermek için okunacak pencereler. Kaydı CORE açtıysa emir açılmadan önce var olamaz.
export async function omurPencereleri(db: Db, isEmriId: number, uretimEmriId: number, simdi: Date): Promise<{ bas: Date; son: Date }[] | null> {
  return silmePencereleri(await gidenAcilisi(db, isEmriId) ?? await emirAcilmaAni(db, uretimEmriId), simdi);
}

export async function kapatmaOnizle(db: Db, emirId: number, istemci: SmartesIstemcisi | null, simdi: Date = new Date()): Promise<SmartesKapatmaOnizlemesi> {
  const emirNo = (await emirNolari(db, [emirId])).get(emirId);
  if (emirNo === undefined) throw bulunamadi('Üretim emri bulunamadı.');
  if ((await smartesKaynakliEmirler(db, [emirId])).has(emirId)) throw cakisma(ALINMIS);
  const emrin = (await emirAdimlari(db, [emirId])).sort((a, b) => a.opNo - b.opNo);
  const hedef = await hedefler(db, emrin.map((a) => a.isEmriId));
  const hareket = await hareketler(db, [...hedef.values()].map((h) => h.no));
  const acik = baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) === 'acik';
  let okunamadi: string | null = istemci === null || !acik ? 'SmartES bağlantısı kapalı' : null;
  const adimlar: SmartesKapatmaOnizlemesi['adimlar'] = [];
  for (const a of emrin) {
    const h = hedef.get(a.isEmriId);
    if (h === undefined) continue;
    // Bir okuma düştüyse ötekiler de beklenmez: aynı servis.
    const okunan = istemci === null || okunamadi !== null ? null : await kayitlariOku(istemci, h.no, simdi, istemci.anlik);
    if (typeof okunan === 'string') okunamadi = okunan;
    const hal = { kayitlar: typeof okunan === 'string' ? null : okunan, smartesId: h.smartesId, baskasinda: await baskasindaMi(db, h) };
    const elle = await eslenmisMi(db, h);
    adimlar.push({
      isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, smartesNo: h.no, kopuk: h.kopuk, uretilen: hal.kayitlar?.length === 1 ? hal.kayitlar[0]!.uretilen : null,
      calisiyor: hareket.get(h.no)?.suren === true, pasifEngeli: pasifEngeli(hal),
      silmeEngeli: silmeEngeli({ ...hal, isEmriId: a.isEmriId, elle, hareket: hareket.has(h.no), pencere: await omurPencereleri(db, a.isEmriId, emirId, simdi) !== null, silmeAtilmis: await atilmisSilme(db, h) !== null }),
    });
  }
  return { emirId, emirNo, okunamadi, adimlar };
}

export interface KapatmaIstegi { islem: SmartesKapatmaIslemi; adimlar: readonly { isEmriId: number; no: string }[]; gerekce: string | null }
export type IstenenKapatma = { emirNo: string; opNo: number; smartesNo: string };
// Yalnız istek yazar, hepsi ya da hiçbiri. SmartES'teki koşullar istek koşarken yeniden okunur (tur.ts).
export async function kapatmaIste(db: Db, kisiId: number, k: KapatmaIstegi, istemci: SmartesIstemcisi | null): Promise<SmartesKapatmaCevabi & { satirlar: IstenenKapatma[] }> {
  if (baglantiDurumu(await sistemAyariOku(db, 'smartes.baglanti'), istemci) !== 'acik') throw cakisma('SmartES bağlantısı kapalı; iş kapatılamaz.');
  const ozetler = await isEmriOzetleri(db, k.adimlar.map((a) => a.isEmriId));
  const alinan = await smartesKaynakliEmirler(db, [...new Set([...ozetler.values()].map((o) => o.uretimEmriId))]);
  // Bağ koparma ve eşlemeyle aynı kilit: istek yazılırken adım başka kayda geçemez.
  for (const no of [...new Set(k.adimlar.map((a) => a.no))].sort()) await ozetliKilitAl(db, alimGrubuKilidi(no));
  const satirlar: IstenenKapatma[] = [];
  for (const { isEmriId, no } of [...k.adimlar].sort((a, b) => a.isEmriId - b.isEmriId)) {
    const o = ozetler.get(isEmriId);
    if (o === undefined) throw bulunamadi('İş emri bulunamadı.');
    if (alinan.has(o.uretimEmriId)) throw cakisma(ALINMIS);
    const ad = `${o.emirNo} OP ${String(o.opNo)}`;
    const g = await gideniKilitle(db, isEmriId);
    if (g !== null && eskiBicimOzetMi(g.eskiBicimOzeti)) throw cakisma(`${ad}: ${ESLESMEMIS_ILETISI}.`);
    const h = (await hedefler(db, [isEmriId])).get(isEmriId);
    if (h === undefined) throw cakisma(`${ad}: SmartES'te işi yok.`);
    if (h.no !== no) throw cakisma(`${ad}: adım artık SmartES'teki ${h.no} kaydına bağlı; sayfayı yenileyin.`);
    if (await baskasindaMi(db, h)) throw cakisma(`${ad}: ${BASKASINDA}.`);
    if (k.islem === 'sil' && await eslenmisMi(db, h)) throw cakisma(`${ad}: iş SmartES'te açılmış, CORE silmez; bağı koparın ya da pasife alın.`);
    if (!await kapatmaYaz(db, { isEmriId, islem: k.islem, no, gerekce: k.gerekce }, kisiId)) throw cakisma(`${ad}: SmartES'e giden bir işlem sırada; sonucunu bekleyin.`);
    satirlar.push({ emirNo: o.emirNo, opNo: o.opNo, smartesNo: no });
  }
  return { istenen: satirlar.length, satirlar };
}

export async function kapatmaDurumu(db: Db, emirId: number): Promise<SmartesKapatmaDurumu> {
  const op = new Map((await emirAdimlari(db, [emirId])).map((a) => [a.isEmriId, a.opNo]));
  return { adimlar: (await sonKapatmalar(db, [...op.keys()])).map((x) => ({ ...x, opNo: op.get(x.isEmriId)! })) };
}
