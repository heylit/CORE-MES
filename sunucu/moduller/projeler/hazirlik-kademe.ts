import type { Db } from '#cekirdek/db.ts';
import type { KademeGecmisiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { bildirimKapat, kayitKademeGecmisi, type KademeKaydi } from '../bildirim/disari.ts';
import { kisilerinIslemleri, rollerdekiKisiler } from '../kisiler/disari.ts';
import * as sorgular from './sorgular.ts';
import type { TakipGorevi } from './sorgular.ts';

// 3396 a, 3405 a: yapılmayan hazırlık görevi kademe kademe sertleşir. Motor bildirim modülündedir (ortak kademeli uyarı); bu dosya
// açık hazırlık görevlerini kaynak olarak verir. Görev biter, kontrole düşer ya da iptal edilirse listeden çıkar: motor kademe
// bildirimlerini kapatır. Kademe türleri ve kaynak kimliği (`<görev>:k<kademe>`) 3396'nınkidir: kişi tercihleri ve açık bildirimler sürer.

const KADEME_TURLERI = ['projeler.hazirlik-hatirlatma', 'projeler.hazirlik-gecikti', 'projeler.hazirlik-yoneticiye', 'projeler.hazirlik-devret'] as const;
const GOREV_YOLU = '/proje-gorevlerim' as const;
const tarihMetni = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;

async function kisiVeRol(db: Db, kisiler: readonly (number | null)[], roller: readonly (number | null)[]): Promise<number[]> {
  const rolIdleri = roller.filter((x): x is number => x !== null);
  return [...new Set([...kisiler.filter((x): x is number => x !== null), ...await rollerdekiKisiler(db, rolIdleri)])];
}

// 3396 Risk K-A: emir durumu üretim emirlerindedir (bu modülün üstü); bağı kablolama.ts kurar. Çözücü kapalı (biten, iptal edilen
// ya da artık olmayan) emirlerin kimliklerini verir. Bağlı değilse emir kapanışı görevi kapatmaz.
export type KapaliEmirCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<ReadonlySet<number>>;
let kapaliEmirler: KapaliEmirCozucusu | null = null;
export const kapaliEmirCozucusuKaydet = (c: KapaliEmirCozucusu | null): void => { kapaliEmirler = c; };

// Emri kapanan görev iptal olur ve kademe bildirimleri kapanır: biten ya da iptal edilen emrin hazırlığı için kimse darlanmaz.
// Kontroldeki görev de kapanır: takip listesinde olmasa da kontrol eden onu beklemesin.
export async function kapananEmirlerinGorevleri(db: Db): Promise<number> {
  if (kapaliEmirler === null) return 0;
  const emirli = await sorgular.emreBagliAcikHazirliklar(db);
  if (emirli.length === 0) return 0;
  const kapali = await kapaliEmirler(db, [...new Set(emirli.map((g) => g.hazirlik_emri_id))]);
  let kapanan = 0;
  for (const g of emirli) {
    if (!kapali.has(g.hazirlik_emri_id)) continue;
    if ((await sorgular.hazirlikGoreviniKapat(db, g.id)) === null) continue;
    await bildirimKapat(db, { tur: 'projeler.gorev-kontrol-bekliyor', kaynakKimlik: String(g.id) });
    await kademeBildirimleriniKapat(db, g.id);
    kapanan += 1;
  }
  return kapanan;
}

// 3576: emir iptal olayıyla, aynı işlemde: iptal edilen emrin açık hazırlık görevleri hemen kapanır (15 dakikalık iş yedek kalır).
// Kapanış davranışı yukarıdakiyle aynıdır; hata iptali geri alır.
export async function emirIptalHazirlikKapat(db: Db, olay: { uretimEmriId: number }): Promise<void> {
  for (const g of await sorgular.emirlerinAcikHazirliklari(db, [olay.uretimEmriId])) {
    if ((await sorgular.hazirlikGoreviniKapat(db, g.id)) === null) continue;
    await bildirimKapat(db, { tur: 'projeler.gorev-kontrol-bekliyor', kaynakKimlik: String(g.id) });
    await kademeBildirimleriniKapat(db, g.id);
  }
}
// 4391 (kullanıcı karar metni; Risk k5, k6): emir partilere dağıtılıp üst kayıt olunca (4282) açık hazırlık görevleri, dağıtımla aynı
// işlemde, her partiye kopyalanır ve üst kayıtta kapanır. Eşleme OP numarasıyladır (kablolama verir: üst kaydın iş emri -> partinin).
// İş emrine bağlı görev yalnız eşi olan partiye; adımlı görevde yalnız eşi olan adımlar, hiçbiri yoksa o partiye kopya yok. Hiçbir
// partiye kopyalanamayan görev üst kayıtta açık kalır (kaybolmaz, k6). Biten ve iptal görev taşınmaz. Hata dağıtımı geri alır.
export interface DagitimHazirlikTasima {
  ustEmirId: number;
  kisiId: number;
  partiler: readonly { emirId: number; emirNo: string; adimEsi: ReadonlyMap<number, number> }[];
}
export async function dagitimHazirlikTasi(db: Db, g: DagitimHazirlikTasima): Promise<number> {
  let tasinan = 0;
  const gerekce = `Partilere dağıtıldı: ${g.partiler.map((p) => p.emirNo).join(', ')}`.slice(0, 500);
  for (const gorev of await sorgular.emrinTasinacakHazirliklari(db, g.ustEmirId)) {
    let kopyalandi = false;
    for (const p of g.partiler) {
      const isEmriId = gorev.isEmriId === null ? null : p.adimEsi.get(gorev.isEmriId) ?? null;
      if (gorev.isEmriId !== null && isEmriId === null) continue;
      const adimlar = gorev.adimlar.flatMap((a) => (a.isEmriId === null ? [a] : p.adimEsi.has(a.isEmriId) ? [{ ...a, isEmriId: p.adimEsi.get(a.isEmriId)! }] : []));
      if (gorev.adimlar.some((a) => a.isEmriId !== null) && !adimlar.some((a) => a.isEmriId !== null)) continue;
      kopyalandi = true;
      const kopya = await sorgular.hazirlikGoreviKopyala(db, gorev.id, p.emirId, isEmriId, g.kisiId);
      if (kopya === null) continue;
      for (const [i, a] of adimlar.entries()) await sorgular.gorevAdimiKopyala(db, kopya.id, { ...a, sira: i + 1 });
    }
    if (!kopyalandi || (await sorgular.tasinanGoreviKapat(db, gorev.id, g.kisiId)) === null) continue;
    await sorgular.gorevOlayiEkle(db, gorev.id, 'iptal', g.kisiId, gerekce);
    await bildirimKapat(db, { tur: 'projeler.gorev-kontrol-bekliyor', kaynakKimlik: String(gorev.id) });
    await kademeBildirimleriniKapat(db, gorev.id);
    tasinan += 1;
  }
  return tasinan;
}

export async function emirlerinAcikHazirlikSayisi(db: Db, emirIdleri: readonly number[]): Promise<number> {
  return emirIdleri.length === 0 ? 0 : (await sorgular.emirlerinAcikHazirliklari(db, emirIdleri)).length;
}

// Kayıt no e-postaya girer: görev adı serbest metindir, girmez (Risk K3); ad yalnız uygulama içi metindedir.
// Kademe alıcıları: K2-K3 yapan (kişi ya da rol), K4 kontrol eden ve ayardaki rol (motor ekler), K5 yedek kontrol eden de.
// Kayda bağlı alıcı yoksa görev dağıtanlar alır: gecikme kimsesiz kalmasın (Risk K-B).
async function kayit(db: Db, g: TakipGorevi, yedekler: readonly number[], donemli = false): Promise<KademeKaydi> {
  return {
    kayit: donemli ? `${String(g.id)}:${g.plan_bitis}` : String(g.id), no: `Görev #${String(g.id)}`, baslik: `${g.ad} · son gün ${tarihMetni(g.plan_bitis)}`, yol: GOREV_YOLU, sonGun: g.plan_bitis,
    yapanlar: g.sorumlu_kisi_id !== null ? [g.sorumlu_kisi_id] : await kisiVeRol(db, [], [g.yapan_rol_id]),
    yoneticiler: await kisiVeRol(db, [g.kontrol_kisi_id], [g.kontrol_rol_id]),
    devralanlar: await kisiVeRol(db, [g.yedek_kontrol_kisi_id], [g.yedek_kontrol_rol_id]),
    yedekler,
  };
}

export async function hazirlikKademeKayitlari(db: Db): Promise<KademeKaydi[]> {
  const gorevler = await sorgular.takipGorevleri(db);
  if (gorevler.length === 0) return [];
  const dagitanlar = [...(await kisilerinIslemleri(db))].filter(([, i]) => i.includes('projeler.hazirlik-dagit')).map(([k]) => k);
  const l: KademeKaydi[] = [];
  for (const g of gorevler) l.push(await kayit(db, g, dagitanlar));
  return l;
}

// 3405: hazırlık dışındaki proje görevi. Kayıt son günü taşır: son gün uzatılınca yeni dönem başlar, eski kademe bildirimleri kapanır.
// Kayda bağlı alıcı yoksa görev yazanlar alır.
// 4025 A5: geçerli kapının açık şartı aynı kaynağa ("Proje görevi") girer: son gün yaklaşınca ve geçince sorumluya, sonra kapı
// yetkililerine. Kayıt "s" önekiyle görevlerden ayrılır; şart kapanınca ya da kapısı yeniden açılınca listeden çıkar, motor kapatır.
export async function projeGoreviKademeKayitlari(db: Db): Promise<KademeKaydi[]> {
  const gorevler = await sorgular.takipProjeGorevleri(db);
  const sartlar = await sorgular.acikKapiSartlari(db, null);
  if (gorevler.length === 0 && sartlar.length === 0) return [];
  const islemler = [...(await kisilerinIslemleri(db))];
  const sahipler = (islem: string) => islemler.filter(([, i]) => i.includes(islem as never)).map(([k]) => k);
  const yazanlar = sahipler('projeler.gorev-yaz');
  const l: KademeKaydi[] = [];
  for (const g of gorevler) l.push(await kayit(db, g, yazanlar, true));
  const kapicilar = sahipler('projeler.apqp-kapi');
  for (const s of sartlar) {
    l.push({
      // Kayıt no e-postaya girer: şart metni serbest metindir, girmez (Risk K3).
      kayit: `s${String(s.id)}:${s.son_gun}`, no: `${s.proje_kod} Kapı ${String(s.faz)} şart ${String(s.sira)}`,
      baslik: `${s.proje_kod} · Kapı ${String(s.faz)} şartı: ${s.metin} · son gün ${tarihMetni(s.son_gun)}`, yol: GOREV_YOLU, sonGun: s.son_gun,
      sahip: s.sorumlu_id, yapanlar: [s.sorumlu_id], yoneticiler: kapicilar, yedekler: kapicilar,
    });
  }
  return l;
}

// 3588: proje düzeyi kademe. Kayıt bitişi taşır: bitiş uzatılınca yeni dönem başlar, eski kademe bildirimleri kapanır. Kayıt no proje kodudur.
// Sorumlu alanı olmadığından K2-K3 projeyi açana, yoksa projeyi yazanlara gider; K4 proje durumunu ayarlayanlara.
export async function projeBitisKademeKayitlari(db: Db): Promise<KademeKaydi[]> {
  const projeler = await sorgular.takipProjeleri(db);
  if (projeler.length === 0) return [];
  const islemler = [...await kisilerinIslemleri(db)];
  const sahipler = (islem: string) => islemler.filter(([, i]) => i.includes(islem as never)).map(([k]) => k);
  const yazanlar = sahipler('projeler.yaz');
  const ustler = sahipler('projeler.statu-ayar');
  return projeler.map((p) => ({
    kayit: `${String(p.id)}:${p.bitis}`, no: p.kod, baslik: `${p.kod} · ${p.ad} · bitiş ${tarihMetni(p.bitis)}`, yol: `/projeler/${String(p.id)}` as const, sonGun: p.bitis,
    sahip: p.olusturan_id, yapanlar: yazanlar, yoneticiler: ustler, yedekler: yazanlar,
  }));
}

// Görev bitince, kontrole düşünce ya da iptal edilince açık kademe bildirimleri hemen kapanır (motor bir sonraki turda takibi siler).
export async function kademeBildirimleriniKapat(db: Db, gorevId: number): Promise<void> {
  for (const [i, tur] of KADEME_TURLERI.entries()) await bildirimKapat(db, { tur, kaynakKimlik: `${String(gorevId)}:k${String(i + 2)}` });
}

export async function kademeGecmisi(db: Db, gorevId: number): Promise<KademeGecmisiCevabi> {
  return { kademeler: await kayitKademeGecmisi(db, 'projeler.hazirlik', String(gorevId)) };
}
