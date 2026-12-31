import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AdetOnizlemeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { emirAdediDegistiBildir, isEmirleriDegistiBildir } from './emir-olaylari.ts';
import { emirlerinMalzemeIhtiyaci } from './is-emri-servis.ts';
import { EMIR_YOK, acikEmirIhlali, adetDegisimIhlali, fazlaAcilisUyarisi } from './kurallar.ts';
import type { AdetDegisimDurumu } from './kurallar.ts';
import * as s from './sorgular.ts';
import type { UstEmirSatiri } from './sorgular.ts';

// 4474: başlamamış emrin adedi Islemler > "Adedi değiştir" ile değişir. Terminal yayını (arkon), emre çıkan malzeme, ayırma ve refakat
// kartı (stok), bağlı tedarik (satın alma) ve açık sevk kalemi (sevkiyat) bu modülün üstündedir; kablolama tek çözücüyle bağlar.
// Bağlı değilse o koşul yok sayılmaz: komut reddeder (bağsız sunucu adet değiştirmez).
export interface AdetCozuculeri {
  // Paketi yayında (terminalde) duran iş emirleri.
  terminaldekiAdimlar: (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlySet<number>>;
  // Emre teslim edilmiş, sarf edilmiş ya da zincirde duran malzeme var mı. kilit: malzemelerin ayırma kilidi önce alınır (komut).
  malzemeCiktiMi: (db: Db, emirId: number, malzemeIdleri: readonly number[], kilit: boolean) => Promise<boolean>;
  // Emre ayrılan (bütün statüler) malzeme başına, ondalık metin.
  ayrilanlar: (db: Db, emirId: number) => Promise<ReadonlyMap<number, string>>;
  refakatKartlari: (db: Db, emirId: number) => Promise<readonly { no: string; adet: number | null }[]>;
  tedarikler: (db: Db, emirId: number, isEmriIdleri: readonly number[]) => Promise<readonly { asama: 'talep' | 'siparis'; talepNo: string; siparisNo: string | null }[]>;
  acikSevkVar: (db: Db, emirId: number) => Promise<boolean>;
}
let cozuculer: AdetCozuculeri | null = null;
export function adetCozuculeriKaydet(c: AdetCozuculeri | null): AdetCozuculeri | null {
  const onceki = cozuculer;
  cozuculer = c;
  return onceki;
}
const BAGSIZ = 'Adet değişimi bu sunucuda bağlı değil.';
const YETKI = 'uretim-emirleri.duzenle' as const;

// 4895: sipariş adedi değişince aynı koşul ve uyarılar okunur. Yetki denetlemez; yalnız siparis-adedi.ts çağırır.
export function adetCozuculeri(): AdetCozuculeri {
  if (cozuculer === null) throw cakisma(BAGSIZ);
  return cozuculer;
}
export async function durumOku(db: Db, e: UstEmirSatiri, c: AdetCozuculeri, kilit: boolean, malzemeler: readonly number[]): Promise<AdetDegisimDurumu> {
  const adimlar = (await s.isEmirleriGetir(db, [e.id])).sort((a, b) => a.sira - b.sira);
  const ids = adimlar.map((i) => i.id);
  const sayilan = await s.islenenAdetleriGetir(db, ids);
  const fason = (await s.fasonHareketleriGetir(db, ids)).filter((h) => h.yon === 'gidis').reduce((t, h) => t + h.adet, 0);
  const terminalde = await c.terminaldekiAdimlar(db, ids);
  return {
    durum: e.durum, arsiv: e.arsiv, ustEmirId: e.ustEmirId, ustKayit: e.ustKayit,
    acikAltVar: (await s.altPartilerGetir(db, [e.id])).some((a) => acikEmirIhlali(a.durum, false) === null),
    takvimli: (await s.emrinTakvimSatiri(db, e.id)) !== null,
    baslamis: adimlar.some((i) => i.durum !== 'bekliyor') || [...sayilan.values()].some((x) => x.adet > 0),
    terminaldekiOp: adimlar.find((i) => terminalde.has(i.id))?.opNo ?? null,
    malzemeCikti: fason > 0 || await c.malzemeCiktiMi(db, e.id, malzemeler, kilit),
  };
}

const binde = (m: string): bigint => {
  const [t, k = ''] = m.split('.');
  const n = BigInt(t!.replace('-', '')) * 10000n + BigInt((k + '0000').slice(0, 4));
  return m.startsWith('-') ? -n : n;
};
const ondalik = (n: bigint): string => `${n < 0n ? '-' : ''}${String((n < 0n ? -n : n) / 10000n)}.${String((n < 0n ? -n : n) % 10000n).padStart(4, '0')}`;

// Pencerenin okuması: kilitsiz, yazmaz; engel komutla aynı kuraldan.
export async function adetOnizlemesi(db: Db, id: number, adet: number): Promise<AdetOnizlemeCevabi> {
  if (cozuculer === null) throw cakisma(BAGSIZ);
  const e = await s.ustEmirBul(db, id);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, [id], new Map([[id, adet]]));
  const eski = toplam((await emirlerinMalzemeIhtiyaci(db, [id])).get(id) ?? null);
  const yeni = toplam(ihtiyaclar.get(id) ?? null);
  const malzemeler = [...new Set([...eski.keys(), ...yeni.keys()])].sort((a, b) => a - b);
  const engel = adetDegisimIhlali(await durumOku(db, e, cozuculer, false, malzemeler));
  const kartlar = await malzemeOzetleri(db, malzemeler);
  const ayrilan = adet < e.adet ? await cozuculer.ayrilanlar(db, id) : new Map<number, string>();
  return {
    surum: e.surum, adet: e.adet, engel,
    ihtiyac: malzemeler.map((m) => {
      const k = kartlar.get(m);
      return { malzemeNo: m, kod: k?.kod ?? null, ad: k?.ad ?? null, birim: k?.birim ?? null, eski: ondalik(eski.get(m) ?? 0n), yeni: ondalik(yeni.get(m) ?? 0n) };
    }),
    uyarilar: engel !== null || adet === e.adet ? [] : await uyarilar(db, e, adet, cozuculer),
    planBayat: e.durum === 'planli',
    serbestKalan: [...ayrilan].flatMap(([m, miktar]) => {
      const fazla = binde(miktar) - (yeni.get(m) ?? 0n);
      return fazla > 0n ? [{ malzemeNo: m, kod: kartlar.get(m)?.kod ?? null, miktar: ondalik(fazla) }] : [];
    }).sort((a, b) => a.malzemeNo - b.malzemeNo),
  };
}

function toplam(satirlar: readonly { malzemeNo: number; brut: string }[] | null): Map<number, bigint> {
  const t = new Map<number, bigint>();
  for (const x of satirlar ?? []) t.set(x.malzemeNo, (t.get(x.malzemeNo) ?? 0n) + binde(x.brut));
  return t;
}

async function uyarilar(db: Db, e: UstEmirSatiri, adet: number, c: AdetCozuculeri): Promise<string[]> {
  if (e.siparisSatiriId === null) return bagUyarilari(db, e, adet, c);
  const satir = (await siparisSatiriOzetleri(db, [e.siparisSatiriId])).get(e.siparisSatiriId);
  const gelir = Number((await s.satirlarinGelirAdetleri(db, [e.siparisSatiriId]))[0]?.adet ?? 0);
  const u = satir === undefined ? null : fazlaAcilisUyarisi(Number(satir.miktar), Math.max(gelir - e.adet, 0), adet, e.emirTuru);
  return [...(u === null ? [] : [u]), ...await bagUyarilari(db, e, adet, c)];
}

export async function bagUyarilari(db: Db, e: UstEmirSatiri, adet: number, c: AdetCozuculeri): Promise<string[]> {
  const sonuc: string[] = [];
  const ids = (await s.isEmirleriGetir(db, [e.id])).map((i) => i.id);
  for (const t of await c.tedarikler(db, e.id, ids)) {
    sonuc.push(t.asama === 'siparis' && t.siparisNo !== null
      ? `Sipariş ${t.siparisNo} (talep ${t.talepNo}) değişmez; miktarı satın alma düzeltir.`
      : `Talep ${t.talepNo} değişmez; miktarı satın alma düzeltir.`);
  }
  for (const k of await c.refakatKartlari(db, e.id)) {
    if (k.adet !== null && k.adet > adet) sonuc.push(`Kart ${k.no} ${String(k.adet)} adet; iptal edip yeniden basın.`);
  }
  if (e.durum === 'planli') sonuc.push('Plan yeniden yapılana kadar makine payları eski adette kalır.');
  if (await c.acikSevkVar(db, e.id)) sonuc.push('Emrin açık sevk kalemi var; sevk adedini denetleyin.');
  return [...new Set(sonuc)];
}

// Komut: emir kilitlenir, sürüm denetlenir, koşullar kilitten sonra okunur (malzemelerin ayırma kilidiyle birlikte). Aynı adet hiçbir şey
// yazmaz. Adet, iz ve olaylar aynı işlemde: stok fazla ayırmayı çözer, plan "güncel değil" işareti alır; dinleyici reddi hepsini geri alır.
export async function adetDegistir(db: Db, kullanici: Kullanici, id: number, g: { adet: number; neden: string; surum: number }): Promise<void> {
  if (!islemVarMi(kullanici, YETKI)) throw yetkiYok();
  if (cozuculer === null) throw cakisma(BAGSIZ);
  const e = await s.ustEmirBul(db, id, true);
  if (e === null || e.malzemeNo === null) throw bulunamadi(EMIR_YOK);
  if (e.surum !== g.surum) throw eskiSurum();
  const ihtiyac = await emirlerinMalzemeIhtiyaci(db, [id], new Map([[id, Math.max(g.adet, e.adet)]]));
  const malzemeler = [...new Set((ihtiyac.get(id) ?? []).map((x) => x.malzemeNo))].sort((a, b) => a - b);
  const ihlal = adetDegisimIhlali(await durumOku(db, e, cozuculer, true, malzemeler));
  if (ihlal !== null) throw cakisma(ihlal);
  if (e.adet === g.adet) return;
  await adediYaz(db, e, { adet: g.adet, neden: g.neden, kisiId: kullanici.id });
}

// Kilitli ve koşulu denetlenmiş emrin adedi; yetki ve koşul denetlemez. ayrilanKalsin: malzemesi verilmiş emirde stok fazlayı çözmez,
// istasyondaki malzeme başka işe serbest görünürdü.
export async function adediYaz(db: Db, e: { id: number; adet: number; surum: number }, g: { adet: number; neden: string; kisiId: number; ayrilanKalsin?: boolean }): Promise<void> {
  if ((await s.adetYaz(db, e.id, g.adet, e.surum)) === null) throw eskiSurum();
  await s.adetDegisimiEkle(db, { emirId: e.id, eski: e.adet, yeni: g.adet, neden: g.neden, kisiId: g.kisiId, an: await s.anAl(db) });
  if (g.ayrilanKalsin !== true) await emirAdediDegistiBildir(db, { uretimEmriId: e.id, eskiAdet: e.adet, yeniAdet: g.adet, kisiId: g.kisiId });
  await isEmirleriDegistiBildir(db, { uretimEmriId: e.id, kisiId: g.kisiId });
}

// Emrin kayıt defteri için: adet değişimleri sırayla, kişi adıyla çağıran birleştirir.
export const emrinAdetDegisimleri = (db: Db, emirId: number) => s.adetDegisimleri(db, emirId);

// 4474 D3 (Risk U1): paket yayını iş emrinin üst emrini paylaşımlı kilitler. Adet komutu emri FOR UPDATE tuttuğu için yayın onun bitmesini
// bekler; önce giren yayın da kilidi işlem sonuna dek tuttuğundan adet komutu bekler ve koşulları yayından sonra okur (terminalde: 409).
// Terminal başlatma yayına bağlı olduğu için (kayıt kapısı, arkon isEmriYayinda) ayrıca kilit istemez.
export async function yayinIcinUstEmriKilitle(db: Db, isEmriId: number): Promise<void> {
  await s.isEmrininUstEmriniPaylas(db, isEmriId);
}
