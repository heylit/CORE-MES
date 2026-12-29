import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, cokBuyuk, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  TASLAK_KOMUTU_EN_COK, taslakKomutu, type DegerlendirmeIstegi, type TaslakCevabi, type TaslakKomutu, type TaslakSatirKomutu, type TaslakSecimi, type TaslakUygulaCevabi,
} from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeBaslat, degerlendirmeYap } from './degerlendirme.ts';
import { HESAP_SURESI_EN_COK_MS } from './hesap-suresi.ts';
import { planaAlmaHesabi } from './plana-al.ts';
import { gorunum as okuyanGorunumu, kilitKaldirmaDenetimi, PLANLAMA_ANAHTARI, planlamaCalismasi, planlamaCalismasiVeGirdisi, planlamaYaz, planlamaYazmaDenetimi } from './planlama-servis.ts';
import * as sorgular from './sorgular.ts';
import {
  adimEkBitisi, araDegisiklikleri, dataVerOf, digerDegisiklikleri, dizImzasi, eksenOf, imza, kapasiteKomutuMu, kilitKaydi, komutAdi, komutUygula, oynat, planiDusur, secimeGore, uygulaKarari, veriYenilemesiMi,
  type AraDegisiklik, type AraYazma, type DizKomutu, type GorulenFark, type KilitKaydi, type SatirKomutu, type TaslakHesaplari, type TaslakImzasi, type TaslakSatiri as Satir,
} from './taslak-kurallar.ts';
import { tasimaHesabi } from './tasima.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { ayrintiyiSuz } from './maliyet-gizleme.ts';

// 3282 1d: kişinin taslağı. Akış: yetki (plan.yaz, uçta ve burada; satır yalnız çağıranın kimliğiyle okunur ve yazılır), taslak sürümü,
// komutlar güncel ortak çalışmaya sırayla oynatılır (taslak-kurallar.ts; taşıma ve plana alma hesapları burada verilir).
// Uygula ortak çalışmayı kilitler, kararı taslak-kurallar.ts uygulaKarari verir, yazılacak değer kaydın yazma yolundan yazılır.
const SAYFA = 'Kokpit';
const ESKI = 'Taslağınız başka bir sekmede değişti; sayfayı yenileyin.';
const BUYUK = 'Taslak çok büyüdü; bir kısmını uygulayıp yeniden deneyin.';

const HESAPLAR: TaslakHesaplari = { tasima: tasimaHesabi, planaAlma: planaAlmaHesabi };
// 3600: kilitleri kaldıran baştan kurma kilitleme yetkisi ister (plan.kilitle). Komut yazılırken ve Uygula'da denetlenir: yetki arada
// alınmış olabilir, istemcinin anahtarı yetmez.
export const KILIT_KALDIRMA_ISLEMI = 'plan.kilitle' as const;
const KILIT_KALDIRMA_YETKISIZ = 'Kilitleri kaldırarak baştan kurmak plan kilitleme yetkisi ister.';
const kilitKaldirir = (k: SatirKomutu): boolean => k.tur === 'yeniden-planla' && k.kilitKaldir === true;
// 3600 (Risk R7): başlamış işin kalanını dizmek yalnız yöneticidedir (plan.baslamis-diz; hiçbir role verilmez). Tek sabit, iki denetim yeri.
export const BASLAMIS_DIZME_ISLEMI = 'plan.baslamis-diz' as const;
const BASLAMIS_DIZME_YETKISIZ = 'Başlamış işlerin kalanını dizmek yönetici yetkisi ister (plan.baslamis-diz).';
const baslamisDizer = (k: SatirKomutu): boolean => k.tur === 'yeniden-planla' && k.baslamisDiz === true;
const kilitYetkisiDenetle = (kullanici: Kullanici, komutlar: readonly SatirKomutu[]): void => {
  if (komutlar.some(kilitKaldirir) && !islemVarMi(kullanici, KILIT_KALDIRMA_ISLEMI)) throw yetkiYok(KILIT_KALDIRMA_YETKISIZ);
  if (komutlar.some(baslamisDizer) && !islemVarMi(kullanici, BASLAMIS_DIZME_ISLEMI)) throw yetkiYok(BASLAMIS_DIZME_YETKISIZ);
};
const kisiOf = (kullanici: Kullanici, simdi: number) => ({ kim: kullanici.ad, sayfa: SAYFA, t: simdi, kilitYetkisi: islemVarMi(kullanici, KILIT_KALDIRMA_ISLEMI) });

// Satırları bu modül yazar; okurken yine de sözleşmeden geçer (dizme satırı kendi biçimiyle), bozuk satır oynatılmaz.
const nesneMi = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
function dizKomutu(x: Record<string, unknown>): DizKomutu | null {
  const { isler, plan, onceki, kilit, gorulen } = x;
  if (!Array.isArray(isler) || !isler.every((i) => typeof i === 'string') || !(plan === null || nesneMi(plan)) || !nesneMi(onceki)) return null;
  const { imza: i, n, dataVer } = onceki;
  if (typeof i !== 'string' || typeof n !== 'number' || typeof dataVer !== 'number') return null;
  const k: KilitKaydi = {};
  if (nesneMi(kilit)) for (const [id, y] of Object.entries(kilit)) if (nesneMi(y) && typeof y.S === 'number' && typeof y.o === 'number') k[id] = { m: y.m, S: y.S, o: y.o };
  return { tur: 'diz', isler: isler as string[], plan, onceki: { imza: i, n, dataVer }, ...(Object.keys(k).length > 0 ? { kilit: k } : {}), ...(gorulenMi(gorulen) ? { gorulen } : {}) };
}
// Bozuk fark okunmaz: sonraki komutlar görünümün planından hesaplanır.
const gorulenMi = (x: unknown): x is GorulenFark => nesneMi(x) && nesneMi(x.ops) && Object.values(x.ops).every((y) => y === null || nesneMi(y)) && (x.fail === undefined || Array.isArray(x.fail));
function satirlar(x: unknown): Satir[] {
  if (!Array.isArray(x)) return [];
  const l: Satir[] = [];
  for (const s of x as unknown[]) {
    if (!nesneMi(s)) continue;
    const k = s.komut;
    const komut: SatirKomutu | null = nesneMi(k) && k.tur === 'diz' ? dizKomutu(k) : ((r) => (r.success ? r.data : null))(taslakKomutu.safeParse(k));
    if (komut === null || typeof s.ne !== 'string' || typeof s.t !== 'number') continue;
    l.push({ komut, ne: s.ne, t: s.t, ...(typeof s.eksen === 'string' || s.eksen === null ? { eksen: s.eksen } : {}), ...(typeof s.bitis0 === 'number' ? { bitis0: s.bitis0 } : {}), ...(s.dizilmemis === true ? { dizilmemis: true as const } : {}) });
  }
  return l;
}
// Cevapta dizmenin planı, tabanı ve satırın oynatma alanları gösterilmez.
const disKomut = (k: SatirKomutu): TaslakSatirKomutu => (k.tur === 'diz' ? { tur: 'diz', isler: k.isler } : k);
const disSatir = (s: Satir, hata: string | null): { komut: TaslakSatirKomutu; ne: string; t: number; hata: string | null } => ({ komut: disKomut(s.komut), ne: s.ne, t: s.t, hata });
// Taslak satırını sunucu yazar; sınırı istemcinin gönderdiği kaydınkinden (1 MB) ayrıdır. 1500 işlik planda 30 dizme 4 MB tutar.
const TASLAK_AZAMI_BAYT = 4 * 1024 * 1024;
const taslakBuyukMu = (l: readonly Satir[]): boolean => Buffer.byteLength(JSON.stringify(l)) > TASLAK_AZAMI_BAYT;

// 5388: komutun yapılmayan bölümü (kilitli kaldığı için plandan çıkmayan emir).
const uyariAlani = (x: string | null | undefined): { uyari?: string } => (x == null ? {} : { uyari: x });

async function gorunum(db: Db, kullanici: Kullanici, t: sorgular.TaslakSatiri | null, simdi: number): Promise<TaslakCevabi> {
  const c = await planlamaCalismasi(db, kullanici, simdi);
  if (t === null || c.calisma === null) return { taslak: null, calisma: c.calisma, surum: c.surum };
  const l = satirlar(t.komutlar);
  const o = oynat(c.calisma, l, kisiOf(kullanici, simdi), HESAPLAR);
  return {
    taslak: { surum: t.surum, tabanSurum: t.tabanSurum, satirlar: l.map((s, i) => ({ ...disSatir(s, o.hatalar[i] ?? null), ...uyariAlani(o.uyarilar[i]) })) },
    calisma: o.deger as Record<string, unknown>, surum: c.surum,
  };
}

// Kişinin ekranında duran çalışma: taslağı yoksa ortak çalışmadır. surum ortak çalışmanındır.
export async function kisininCalismasi(db: Db, kullanici: Kullanici, simdi: number): Promise<{ calisma: Record<string, unknown> | null; surum: number | null }> {
  return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
}

export async function taslagim(db: Db, kullanici: Kullanici, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
}

const surumDenetle = (t: sorgular.TaslakSatiri | null, beklenen: number | null): void => {
  if ((t?.surum ?? null) !== beklenen) throw cakisma(ESKI);
};

// Komut güncel ortak çalışmaya, taslağın önceki komutlarından sonra uygulanabiliyorsa eklenir; uygulanamıyorsa yazılmaz, nedeni döner.
export async function taslakKomutuEkle(db: Db, kullanici: Kullanici, g: { taslakSurumu: number | null; komut: TaslakKomutu }, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  kilitYetkisiDenetle(kullanici, [g.komut]);
  const t = await sorgular.taslakOku(db, kullanici.id, true);
  surumDenetle(t, g.taslakSurumu);
  const c = await planlamaCalismasi(db, kullanici, simdi);
  if (c.calisma === null || c.surum === null) throw cakisma('Planlama çalışması yok; önce planı kurun.');
  const eski = t === null ? [] : satirlar(t.komutlar);
  if (eski.length >= TASLAK_KOMUTU_EN_COK) throw dogrulama(`Taslakta en çok ${String(TASLAK_KOMUTU_EN_COK)} değişiklik durur; önce uygulayın.`, 'komut');
  const o = oynat(c.calisma, eski, kisiOf(kullanici, simdi), HESAPLAR);
  const r = komutUygula(o.deger, g.komut, kisiOf(kullanici, simdi), HESAPLAR);
  if ('hata' in r) throw r.hata.tur === 'dogrulama' ? dogrulama(r.hata.ileti, r.hata.alan) : r.hata.tur === 'yetki' ? yetkiYok(r.hata.ileti) : cakisma(r.hata.ileti);
  if (!r.degisti) return gorunum(db, kullanici, t, simdi);
  // Adım uzadı: bildirildiği andaki planlı bitiş satırda saklanır; taslak sonradan oynatılırken o günkü bitişten yeniden hesaplanmaz.
  const bitis0 = g.komut.tur === 'adim-uzadi' ? adimEkBitisi(r.deger, g.komut.isId) : undefined;
  const komutlar: Satir[] = [...eski, { komut: g.komut, ne: komutAdi(g.komut, c.calisma), t: simdi, ...(kapasiteKomutuMu(g.komut) ? { eksen: eksenOf(c.calisma) } : {}), ...(bitis0 === undefined ? {} : { bitis0 }), ...(o.dizilmemis ? { dizilmemis: true as const } : {}) }];
  if (taslakBuyukMu(komutlar)) throw cokBuyuk(BUYUK);
  let yeniSurum: number | null;
  if (t === null) {
    const tabanImzasi: TaslakImzasi = imza(c.calisma);
    yeniSurum = await sorgular.taslakEkle(db, { kisiId: kullanici.id, tabanSurum: c.surum, tabanImzasi, komutlar });
  } else yeniSurum = await sorgular.taslakKomutlariYaz(db, { kisiId: kullanici.id, beklenenSurum: t.surum, komutlar });
  if (yeniSurum === null) throw cakisma(ESKI);
  // 3664: cevap, taslağın görünümüdür; görünüm yeni komutu az önce oynatılan önceki komutların üstüne bir kez uygulayarak kurulur
  // (çalışmanın yeniden okunması yüzlerce ms sürer). Aynı oynatma çağrısı hata verirse eski yoldan okunur.
  const yinelenen = komutUygula(o.deger, g.komut, kisiOf(kullanici, simdi), HESAPLAR, bitis0, true);
  if ('hata' in yinelenen) return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
  return {
    taslak: { surum: yeniSurum, tabanSurum: t === null ? c.surum : t.tabanSurum, satirlar: komutlar.map((s, i) => ({ ...disSatir(s, o.hatalar[i] ?? null), ...uyariAlani(i < eski.length ? o.uyarilar[i] : yinelenen.uyari) })) },
    calisma: yinelenen.deger as Record<string, unknown>, surum: c.surum,
  };
}

// Son komut taslaktan çıkar; taslak boşalırsa silinir.
export async function taslakGeriAl(db: Db, kullanici: Kullanici, g: { taslakSurumu: number }, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  const t = await sorgular.taslakOku(db, kullanici.id, true);
  surumDenetle(t, g.taslakSurumu);
  const l = satirlar(t!.komutlar).slice(0, -1);
  if (l.length === 0) await sorgular.taslakSil(db, kullanici.id, t!.surum);
  else if ((await sorgular.taslakKomutlariYaz(db, { kisiId: kullanici.id, beklenenSurum: t!.surum, komutlar: l })) === null) throw cakisma(ESKI);
  return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
}

export async function taslaktanVazgec(db: Db, kullanici: Kullanici, g: { taslakSurumu: number }, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  if (!(await sorgular.taslakSil(db, kullanici.id, g.taslakSurumu))) throw cakisma(ESKI);
  return gorunum(db, kullanici, null, simdi);
}

// 3733: taban ile şimdi arasındaki yazmalar, kaynaklarına ayrılmak için (taslak-kurallar.ts araDegisiklikleri). Fark yoksa okunmaz.
// Kişi yazmalarının önceki ve sonraki değeri geçmişten okunur; çoksa (her biri bütün çalışmadır) ya da taban sürümü geçmişten düşmüşse
// kaynaklar yazanlardan ve defterden, fark toplamdan kurulur.
const ARA_OKUMA_EN_COK = 12;
const nesneOf = (x: unknown): Record<string, unknown> => (nesneMi(x) ? x : {});
function izBasi(deger: unknown): { ne: string; ayrinti: string } | null {
  const iz = nesneOf(deger).iz;
  const x = Array.isArray(iz) ? iz[0] as unknown : null;
  return nesneMi(x) && typeof x.ne === 'string' ? { ne: x.ne, ayrinti: typeof x.ayrinti === 'string' ? x.ayrinti : '' } : null;
}
async function araOku(db: Db, kullanici: Kullanici, t: sorgular.TaslakSatiri, taban: TaslakImzasi, simdi: TaslakImzasi, l: readonly Satir[], cikarmaEki: unknown): Promise<AraDegisiklik[]> {
  const fark = digerDegisiklikleri(taban, simdi);
  if (fark.bos && !fark.kapasiteBilinmez && !fark.mesaiBilinmez) return [];
  const gecisler = await sorgular.planlamaGecisleri(db, PLANLAMA_ANAHTARI, t.tabanSurum);
  const eksik = gecisler.length > 0 && gecisler[0]!.surum !== t.tabanSurum;
  const defter = await sorgular.defterZamanlari(db, gecisler.map((g) => g.degisti));
  const ekKisiler = eksik && l.length > 0 ? await sorgular.defterKisileri(db, new Date(l[0]!.t)) : [];
  const ids = [...new Set([...gecisler.flatMap((g) => (g.degistirenKisiId === null ? [] : [g.degistirenKisiId])), ...ekKisiler.map((x) => x.kisiId)])];
  const adlar = await kisiAdlari(db, ids);
  const ad = (id: number | null): string => (id === null ? 'Bilinmiyor' : adlar.get(id) ?? 'Bilinmiyor');
  const yazmalar = gecisler.map((g, i): AraYazma & { onceSurum: number; sonraSurum: number | null } => ({
    kisiId: g.degistirenKisiId, kim: ad(g.degistirenKisiId), zaman: g.degisti, once: null, sonra: null,
    defter: defter.filter((x) => x.zaman === g.degisti), onceSurum: g.surum, sonraSurum: gecisler[i + 1]?.surum ?? null,
  }));
  const kisiYazmalari = yazmalar.filter((y) => !veriYenilemesiMi(y));
  if (!eksik && kisiYazmalari.length > 0 && kisiYazmalari.length <= ARA_OKUMA_EN_COK) {
    const surumler = [...new Set(kisiYazmalari.flatMap((y) => [y.onceSurum, ...(y.sonraSurum === null ? [] : [y.sonraSurum])]))];
    const degerler = new Map((await sorgular.planlamaGecmisDegerleri(db, PLANLAMA_ANAHTARI, surumler)).map((x) => [x.surum, x.deger]));
    const son = kisiYazmalari.some((y) => y.sonraSurum === null) ? (await sorgular.planlamaKaydi(db, PLANLAMA_ANAHTARI))?.deger : undefined;
    for (const y of kisiYazmalari) {
      const once = degerler.get(y.onceSurum);
      const sonra = y.sonraSurum === null ? son : degerler.get(y.sonraSurum);
      if (once === undefined || sonra === undefined) continue;
      // 5388: üst emir bağı kayıtta durmaz; alt emrin çıkarılmışlığı bugünkü bağla okunur.
      y.once = imza({ ...nesneOf(once), cikarmaEki }); y.sonra = imza({ ...nesneOf(sonra), cikarmaEki }); y.iz = izBasi(sonra);
    }
  }
  const ek: AraYazma[] = ekKisiler.map((x) => ({ kisiId: x.kisiId, kim: ad(x.kisiId), zaman: x.zaman, defter: [{ bekleyenId: 'defter', ne: x.ne, ayrinti: x.ayrinti }], once: null, sonra: null }));
  // 3947 (3853-K3): defter ve iz ayrıntısı ham geçmişten okunur; okuyanın göremediği para ayrıntısı burada düşer.
  const g = okuyanGorunumu(kullanici);
  const suzulmus = [...ek, ...yazmalar].map((y) => ({ ...y, defter: y.defter.map((d) => ayrintiyiSuz(d, g)), ...(y.iz ? { iz: ayrintiyiSuz(y.iz, g) } : {}) }));
  return araDegisiklikleri(taban, simdi, suzulmus, kullanici.id, eksik);
}

// Kişinin taslağı ortak çalışmaya uygulansa ne olurdu: yazmaz, bellekte oynatır. Uygulanamayan komutlar değere girmez, adıyla döner;
// taslagiUygula aynı durumda bütününü reddeder.
export async function taslakUygulanmisi(db: Db, kullanici: Kullanici, simdi: number): Promise<{ surum: number; komut: number; bozuk: { ne: string; hata: string }[]; secim: boolean; tasinan: string[]; calisma: Record<string, unknown> } | null> {
  const t = await sorgular.taslakOku(db, kullanici.id);
  if (t === null) return null;
  const c = await planlamaCalismasi(db, kullanici, simdi);
  if (c.calisma === null) return null;
  const l = satirlar(t.komutlar);
  const taban = t.tabanImzasi as TaslakImzasi;
  const o = oynat(c.calisma, l, kisiOf(kullanici, simdi), HESAPLAR);
  const k = uygulaKarari(c.calisma, taban, l, {}, kisiOf(kullanici, simdi), HESAPLAR, await araOku(db, kullanici, t, taban, imza(c.calisma), l, c.calisma.cikarmaEki));
  return {
    surum: t.surum, komut: l.length, secim: k.durum === 'secim', calisma: o.deger as Record<string, unknown>,
    tasinan: l.flatMap((s) => (s.komut.tur === 'tasi' ? [s.komut.isId] : [])),
    bozuk: l.flatMap((s, i) => (o.hatalar[i] == null ? [] : [{ ne: s.ne, hata: o.hatalar[i] }])),
  };
}

interface UygulaIstegi { taslakSurumu: number; calismaSurumu?: number; secimler?: Record<string, 'benim' | 'onun'> | undefined }
// Uygulanacak değerin kararı. Kilitsiz çağrı yalnız okur (gönderme önizlemesi).
async function uygulanacak(db: Db, kullanici: Kullanici, g: UygulaIstegi, simdi: number, kilitle: boolean) {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  const t = await sorgular.taslakOku(db, kullanici.id, kilitle);
  surumDenetle(t, g.taslakSurumu);
  const kilitli = kilitle ? await sorgular.planlamaSurumKilitle(db, PLANLAMA_ANAHTARI) : undefined;
  const c = await planlamaCalismasi(db, kullanici, simdi);
  const surum = kilitli === undefined ? c.surum : kilitli;
  // Gönderimde kişi listeyi görerek karar verir: görmediği yazma varsa birleştirilmez.
  if (surum === null || c.calisma === null || c.surum !== surum || (g.calismaSurumu !== undefined && g.calismaSurumu !== surum)) throw eskiSurum();
  kilitYetkisiDenetle(kullanici, satirlar(t!.komutlar).map((x) => x.komut));
  const taban = t!.tabanImzasi as TaslakImzasi;
  const l = satirlar(t!.komutlar);
  const ara = await araOku(db, kullanici, t!, taban, imza(c.calisma), l, c.calisma.cikarmaEki);
  const k = uygulaKarari(c.calisma, taban, l, g.secimler ?? {}, kisiOf(kullanici, simdi), HESAPLAR, ara);
  if (k.durum === 'bozuk') throw cakisma(k.ileti);
  return { k, surum, c, taslakSurumu: t!.surum };
}

// Uygula yapılsa ortak çalışmanın alacağı değer; hiçbir şey yazılmaz ve kilitlenmez. Retler Uygula'nınkidir (kilit kaldırma yetkisi dahil).
export async function taslakUygulanirsa(db: Db, kullanici: Kullanici, g: UygulaIstegi, simdi: number): Promise<TaslakSecimi | { durum: 'hazir'; calisma: Record<string, unknown> }> {
  const { k, c } = await uygulanacak(db, kullanici, g, simdi, false);
  if (k.durum === 'secim') return k;
  kilitKaldirmaDenetimi(kullanici, c.calisma, k.deger);
  return { durum: 'hazir', calisma: k.deger as Record<string, unknown> };
}

// Uygula (Risk K2): ortak çalışma bugünkü yazma işlemiyle (plan.yaz) ve kilitle yazılır. Çatışmanın seçimi eksikse yazılmaz, çatışmalar
// döner. Seçimden kalan komutlardan biri artık uygulanamıyorsa hiçbiri yazılmaz; kişi o komutu geri alır ya da taslaktan vazgeçer.
export async function taslagiUygula(db: Db, kullanici: Kullanici, g: UygulaIstegi, simdi: number = Date.now(), gonderim = false): Promise<TaslakUygulaCevabi> {
  const { k, surum, c, taslakSurumu } = await uygulanacak(db, kullanici, g, simdi, true);
  if (k.durum === 'secim') return k;
  let calismaSurumu = surum;
  if (k.deger !== c.calisma) {
    const y = await planlamaYaz(db, kullanici, { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: k.deger as Record<string, unknown>, beklenenSurum: surum }, gonderim);
    calismaSurumu = y.kayit.surum;
  }
  await sorgular.taslakSil(db, kullanici.id, taslakSurumu);
  return { durum: 'uygulandi', calismaSurumu, uygulanan: k.uygulanan, dusen: k.dusen, ...(k.uyarilar.length > 0 ? { uyarilar: k.uyarilar } : {}) };
}

// Araya giren değişikliğin seçimi yalnız kişinin taslağına yazılır; ortak çalışma değişmez. Dizmeler eski plana göredir ve düşer.
export async function taslakSecimiYaz(db: Db, kullanici: Kullanici, g: { taslakSurumu: number; calismaSurumu: number; secimler: Record<string, 'benim' | 'onun'> }, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  const t = await sorgular.taslakOku(db, kullanici.id, true);
  surumDenetle(t, g.taslakSurumu);
  const c = await planlamaCalismasi(db, kullanici, simdi);
  if (c.calisma === null || c.surum !== g.calismaSurumu) throw eskiSurum();
  const taban = t!.tabanImzasi as TaslakImzasi, yeniTaban = imza(c.calisma);
  const l = satirlar(t!.komutlar);
  const kalan = secimeGore(taban, yeniTaban, l, g.secimler, await araOku(db, kullanici, t!, taban, yeniTaban, l, c.calisma.cikarmaEki));
  if (kalan === null) throw cakisma('Plan bu arada yeniden değişti; seçimleri yenileyin.');
  const komutlar = kalan.filter((s) => s.komut.tur !== 'diz');
  if (komutlar.length === 0) await sorgular.taslakSil(db, kullanici.id, t!.surum);
  else if ((await sorgular.taslakTabaniYaz(db, { kisiId: kullanici.id, beklenenSurum: t!.surum, tabanSurum: g.calismaSurumu, tabanImzasi: yeniTaban, komutlar })) === null) throw cakisma(ESKI);
  return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
}

// 3282 1d-2 dizme (Risk 1d-2 K1-K4). Değerlendirme taslağın görünümünde, uç transaction'ının dışında işçide koşar (degerlendirme.ts, kişi
// başına tek iş). Plan-uygula sonucu yalnız bellekte, başlatan kişi ve taslağın o sürümü için tutulur; diz onu yeni bir istekte, taslak
// kilitliyken ve sürümü hâlâ aynıysa taslağa komut olarak yazar. Sonuç okunmazsa değerlendirme sonucu gibi silinir.
const DIZ_OMRU_MS = 5 * 60_000;
interface DizIsi { kisi: number; basla: number; taslakSurumu: number; isler: string[]; onceki: DizKomutu['onceki']; plan: Record<string, unknown> | null; bitis: number | null; eski: Satir[]; dizilmemis: boolean }
const dizler = new Map<string, DizIsi>();
// Hatayla biten değerlendirmenin dizmesi bitişsiz kalır; en uzun hesap süresinden (ayarın üst sınırı) sonra o da silinir; süren hesabınki silinmez.
const dizTemizle = (simdi: number): void => { for (const [k, d] of dizler) if (simdi - (d.bitis ?? d.basla + HESAP_SURESI_EN_COK_MS) > DIZ_OMRU_MS) dizler.delete(k); };
export function taslakDizleriniSifirla(): void { dizler.clear(); }

export async function taslakDegerlendirmesi(
  db: Db, kullanici: Kullanici, g: { taslakSurumu: number; istek: DegerlendirmeIstegi }, simdi: number = Date.now(), yap: typeof degerlendirmeYap = degerlendirmeYap,
): Promise<{ is: string; sureSn: number }> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  dizTemizle(simdi);
  const t = await sorgular.taslakOku(db, kullanici.id);
  surumDenetle(t, g.taslakSurumu);
  const { cevap: c, okunan } = await planlamaCalismasiVeGirdisi(db, kullanici, simdi);
  if (c.calisma === null || c.surum === null) throw cakisma('Planlama çalışması yok; önce planı kurun.');
  const l = satirlar(t!.komutlar);
  const o = oynat(c.calisma, l, kisiOf(kullanici, simdi), HESAPLAR);
  const d: DizIsi | null = g.istek.tur === 'plan-uygula'
    ? { kisi: kullanici.id, basla: simdi, taslakSurumu: t!.surum, isler: g.istek.isler.map(String), onceki: { imza: dizImzasi(o.deger, c.calisma), n: l.length, dataVer: dataVerOf(c.calisma) }, plan: null, bitis: null,
      eski: planiDusur(c.calisma, l, kisiOf(kullanici, simdi), HESAPLAR), dizilmemis: o.dizilmemis } : null;
  const r = await degerlendirmeBaslat(db, kullanici, { surum: c.surum, istek: g.istek }, simdi, yap, {
    calisma: o.deger,
    bitince: (s) => { if (d !== null && s.tur === 'plan-uygula') { d.plan = s.plan as Record<string, unknown>; d.bitis = Date.now(); } },
  }, okunan);
  if (d !== null) dizler.set(r.is, d);
  return r;
}

export async function taslakDiz(db: Db, kullanici: Kullanici, g: { taslakSurumu: number; is: string }, simdi: number = Date.now()): Promise<TaslakCevabi> {
  planlamaYazmaDenetimi(kullanici, PLANLAMA_ANAHTARI);
  dizTemizle(simdi);
  const d = dizler.get(g.is);
  if (d === undefined || d.kisi !== kullanici.id) throw bulunamadi('Dizme bulunamadı; yeniden dizin.');
  if (d.plan === null) throw cakisma('Plan hâlâ diziliyor; bitince yeniden deneyin.');
  const t = await sorgular.taslakOku(db, kullanici.id, true);
  surumDenetle(t, g.taslakSurumu);
  // Dizme başladıktan sonra taslağa komut eklendiyse ya da geri alındıysa sonuç o taslağın değildir (K2).
  if (t!.surum !== d.taslakSurumu) { dizler.delete(g.is); throw cakisma('Taslak dizme sürerken değişti; yeniden dizin.'); }
  // Yalnız son dizme planı taşır (boyut); öncekilerin planı düşer, yer farkı kalır (planiDusur). Taslağın sürümü aynı: satırlar da aynı.
  const { eski } = d;
  if (eski.length >= TASLAK_KOMUTU_EN_COK) throw dogrulama(`Taslakta en çok ${String(TASLAK_KOMUTU_EN_COK)} değişiklik durur; önce uygulayın.`, 'komut');
  const kilit = kilitKaydi(d.plan.ops);
  const komut: DizKomutu = { tur: 'diz', isler: d.isler, plan: d.plan, onceki: d.onceki, ...(Object.keys(kilit).length > 0 ? { kilit } : {}) };
  const komutlar: Satir[] = [...eski, { komut, ne: komutAdi(komut), t: simdi, ...(d.dizilmemis ? { dizilmemis: true as const } : {}) }];
  if (taslakBuyukMu(komutlar)) throw cokBuyuk(BUYUK);
  if ((await sorgular.taslakKomutlariYaz(db, { kisiId: kullanici.id, beklenenSurum: t!.surum, komutlar })) === null) throw cakisma(ESKI);
  dizler.delete(g.is);
  return gorunum(db, kullanici, await sorgular.taslakOku(db, kullanici.id), simdi);
}
