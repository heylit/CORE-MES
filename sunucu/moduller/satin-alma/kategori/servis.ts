import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { AcilabilirKategori, KategoriAyarlariCevabi, KategoriYazimi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { TalepTuru } from '#paylasilan/sozlesme/satin-alma.ts';
import { siradakiNumara, sistemAyariOku } from '../../ayarlar/disari.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { izinliKisiler } from '../../ik/disari.ts';
import { islemleriTasiyanRoller, kisiAdlari, kisilerinIslemleri, kisininRolleri, rolIslemiVar, rollerVeBayraklari } from '../../kisiler/disari.ts';
import { genelProjeHazirla, genelProjeOzeti } from '../../projeler/disari.ts';
import { ISLEM } from '../kurallar.ts';
import { bugun, kategoriKalemleriOku, talepNoVarMi } from '../sorgular.ts';
import {
  KATEGORI_ILETILERI, acabilirMi, gorevHedefi, hepsiniAcarMi, kategoriBul, kategoriSecimiReddi, kategoriTuruReddi, kategoriYazimiReddi, genelProjeKategorisi, onKodu, yeniEskiAdlar,
  type KategoriKurali, type KategoriReddi, type TalepAcan,
} from './kurallar.ts';
import * as s from './sorgular.ts';

const talepAcan = async (db: Db, k: Kullanici): Promise<TalepAcan> =>
  ({ hepsiniAcar: hepsiniAcarMi(k), rolIdleri: new Set((await kisininRolleri(db, k.id)).map((r) => r.id)) });
function reddet(red: KategoriReddi): void {
  if (red !== null) throw red.tur === 'yetki' ? yetkiYok(red.ileti) : dogrulama(red.ileti, 'kategori');
}

// Talep açılırken: kategori zorunlu, kişiye açık ve talebin türüne uygun olmalı.
export async function acilisKategorisiniDenetle(db: Db, k: Kullanici, ad: string | null, tur: TalepTuru | null, rolSorma = false): Promise<void> {
  const kurallar = await s.kategoriKurallariOku(db);
  reddet(kategoriSecimiReddi(kurallar, ad, await talepAcan(db, k), rolSorma));
  const turRed = tur === null ? null : kategoriTuruReddi(kategoriBul(kurallar, ad), tur);
  if (turRed !== null) throw dogrulama(turRed, 'kategori');
}
// Kategori yazılmadan gelen açılış yolunun (fason, plan ön talebi, idari talep) hazır kategorisi; kapatılmışsa talep kategorisiz açılır.
export async function hazirKategori(db: Db, onKod: 'DOP' | 'URT' | 'IDR'): Promise<string | null> {
  return (await s.kategoriKurallariOku(db)).find((k) => k.onKod === onKod && !k.kapali)?.ad ?? null;
}
export async function talepOnKodu(db: Db, ad: string | null): Promise<string> {
  return onKodu(ad === null ? [] : await s.kategoriKurallariOku(db), ad);
}

// Projesi seçilmemiş talebin yazılacağı yıllık genel proje; kategorisi proje istiyorsa null.
export async function kategorininGenelProjesi(db: Db, kisiId: number, ad: string | null): Promise<number | null> {
  const genel = genelProjeKategorisi(await talepOnKodu(db, ad));
  return genel === null ? null : genelProjeHazirla(db, kisiId, genel);
}

// Talep 1. onayı (planlama) ister mi; kuralı olmayan ya da kategorisiz talep ister.
export const planlamaOnayiIster = async (db: Db, ad: string | null): Promise<boolean> => kategoriBul(await s.kategoriKurallariOku(db), ad)?.planlamaOnayi ?? true;

const adi = (adlar: ReadonlyMap<number, string>, id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);
export async function acilabilirKategoriler(db: Db, k: Kullanici): Promise<{ kategoriler: AcilabilirKategori[]; acilamaNedeni: string | null }> {
  const kisi = await talepAcan(db, k);
  const acik = (await s.kategoriKurallariOku(db)).filter((x) => acabilirMi(x, kisi));
  const adlar = await kisiAdlari(db, acik.flatMap((x) => (x.sorumluKisiId === null ? [] : [x.sorumluKisiId])));
  const kategoriler: AcilabilirKategori[] = [];
  for (const x of acik) {
    const genel = genelProjeKategorisi(x.onKod);
    kategoriler.push({
      onKod: x.onKod, ad: x.ad, aciklama: x.aciklama, tur: x.tur, sorumlu: adi(adlar, x.sorumluKisiId),
      siradakiNo: await siradakiNumara(db, 'satin-alma.talep-no', { alanlar: { ONKOD: x.onKod }, varMi: (no) => talepNoVarMi(db, no) }),
      genelProje: genel === null ? null : await genelProjeOzeti(db, genel),
    });
  }
  return { kategoriler, acilamaNedeni: acik.length === 0 ? KATEGORI_ILETILERI.hicYok : null };
}
// Talebin kategorisinin sorumlusu; kuralı ya da sorumlusu olmayan kategori haritada yoktur.
export async function kategoriSorumlulari(db: Db, adlar: readonly (string | null)[]): Promise<Map<string, { id: number; ad: string }>> {
  const istenen = [...new Set(adlar.flatMap((x) => (x === null ? [] : [x])))];
  if (istenen.length === 0) return new Map();
  const kurallar = await s.kategoriKurallariOku(db);
  const bulunan = istenen.flatMap((ad) => { const id = kategoriBul(kurallar, ad)?.sorumluKisiId ?? null; return id === null ? [] : [{ ad, id }]; });
  const kisiler = await kisiAdlari(db, bulunan.map((x) => x.id));
  return new Map(bulunan.map((x) => [x.ad, { id: x.id, ad: kisiler.get(x.id) ?? `Kişi #${String(x.id)}` }]));
}

// ---- Yeni talep görevi
type GorevliTalep = { id: string; no: string; kategori?: string | null | undefined };
const GOREV_TURU = 'satin-alma.talep-acildi' as const;
const gorevOlayi = (t: GorevliTalep) => ({
  tur: GOREV_TURU, kayitNo: t.no, baslik: `${t.no}: yeni satın alma talebi`, yol: `/satin-alma/talepler?talep=${encodeURIComponent(t.id)}`, kaynakKimlik: t.id,
} as const);
async function gorevSecici(db: Db): Promise<(ad: string | null | undefined) => number | null> {
  const [kurallar, izinliler, islemler] = [await s.kategoriKurallariOku(db), new Set(await izinliKisiler(db, await bugun(db))), await kisilerinIslemleri(db)];
  return (ad) => gorevHedefi(kategoriBul(kurallar, ad), (id) => !izinliler.has(id) && (islemler.get(id) ?? []).includes(ISLEM.yaz));
}
// Sorumlu, talebi açan ya da onaylayan kişinin kendisi olsa da görevi alır; genel gönderimde yapan almaz, ama başka alıcı yoksa o da alır.
async function gorevGonder(db: Db, t: GorevliTalep, hedef: number | null, yapan: number | null): Promise<void> {
  if (hedef !== null && await bildirimGonder(db, { ...gorevOlayi(t), yalnizKisiler: true, kisiler: [hedef] }) > 0) { await s.gorevYaz(db, t.id, hedef); return; }
  if (await bildirimGonder(db, { ...gorevOlayi(t), haric: yapan }) === 0) await bildirimGonder(db, gorevOlayi(t));
  await s.gorevYaz(db, t.id, null);
}
// Satın almanın kendi açtığı talep zaten işlemdedir: görev yalnız sorumlusu başka biriyse düşer.
export async function talepGoreviniAc(db: Db, t: GorevliTalep, kim: { acan: number; yapan: number }): Promise<void> {
  const hedef = (await gorevSecici(db))(t.kategori);
  if ((hedef === null || hedef === kim.acan) && await rolIslemiVar(db, kim.acan, ISLEM.yaz)) return;
  await gorevGonder(db, t, hedef, kim.yapan);
}
export async function talepGoreviniKapat(db: Db, talepId: string): Promise<void> {
  await bildirimKapat(db, { tur: GOREV_TURU, kaynakKimlik: talepId });
  await s.gorevSil(db, talepId);
}
// Talebi açan satın almacı görevi kapatır; sorumlusuna düşmüş görevi yalnız görevi alan kapatır, bakan başkası değil.
export async function talepGoreviGoruldu(db: Db, talepId: string, kisiId: number): Promise<void> {
  const alanlar = await s.gorevAlanlari(db, talepId);
  if (alanlar.length === 0 || alanlar.includes(null) || alanlar.includes(kisiId)) await talepGoreviniKapat(db, talepId);
}
// Görev beklerken sorumlu izne çıkar ya da sorumlu değişirse görev yenisine de düşer; aynı kişiye ikinci kez gitmez.
export async function bekleyenGorevleriDevret(db: Db): Promise<number> {
  const acik = await s.acikGorevler(db);
  if (acik.length === 0) return 0;
  const hedefi = await gorevSecici(db);
  let sayi = 0;
  for (const t of acik) {
    const hedef = hedefi(t.kategori);
    if (t.kisiler.includes(hedef) || t.kisiler.includes(null)) continue;
    await gorevGonder(db, t, hedef, null);
    sayi += 1;
  }
  return sayi;
}

// ---- Satın alma ayarları > Talep kategorileri
export async function kategoriAyarlari(db: Db): Promise<KategoriAyarlariCevabi> {
  const kurallar = await s.kategoriKurallariOku(db);
  const kalemler = new Map((await kategoriKalemleriOku(db)).map((x) => [x.ad, x.kalem]));
  const kuralAdlari = new Set(kurallar.flatMap((k) => [k.ad, ...k.eskiAdlar]));
  const acan = new Set(await islemleriTasiyanRoller(db, [ISLEM.talepAc]));
  const hepsi = new Set([...await islemleriTasiyanRoller(db, [ISLEM.yaz]), ...await islemleriTasiyanRoller(db, [ISLEM.onayla])]);
  const secili = new Set(kurallar.flatMap((k) => [...k.rolIdleri]));
  const roller = (await rollerVeBayraklari(db)).filter((r) => !r.yonetici);
  const yazanlar = [...await kisilerinIslemleri(db)].filter(([, l]) => l.includes(ISLEM.yaz)).map(([id]) => id);
  const kisiler = [...new Set([...yazanlar, ...kurallar.flatMap((k) => [k.sorumluKisiId, k.yedekKisiId]).filter((x): x is number => x !== null)])];
  const adlar = await kisiAdlari(db, kisiler);
  return {
    kategoriler: kurallar.map(({ eskiAdlar: _e, ...k }) => ({ ...k, rolIdleri: [...k.rolIdleri], butceKalemi: kalemler.get(k.ad) ?? null })),
    eskiAdlar: [...kalemler].filter(([ad]) => !kuralAdlari.has(ad)).map(([ad, butceKalemi]) => ({ ad, butceKalemi })),
    roller: roller.filter((r) => secili.has(r.id) || (acan.has(r.ad) && !hepsi.has(r.ad))).map(({ id, ad }) => ({ id, ad })),
    hepsiniAcanRoller: roller.filter((r) => hepsi.has(r.ad)).map((r) => r.ad),
    kisiler: kisiler.map((id) => ({ id, ad: adlar.get(id) ?? `Kişi #${String(id)}` })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
    onKodNumarada: (await sistemAyariOku(db, 'satin-alma.talep-no')).includes('{ONKOD}'),
  };
}
async function yazimiDenetle(db: Db, g: KategoriYazimi, eski: KategoriKurali | null, kurallar: readonly KategoriKurali[]): Promise<void> {
  const red = kategoriYazimiReddi(g, kurallar.filter((k) => k !== eski));
  if (red !== null) throw dogrulama(red.ileti, red.alan);
  // Zaten yazılı kişinin yetkisi sonradan alınmışsa kategorinin öteki alanları yine kaydedilir.
  const yeniler = ([['sorumluKisiId', g.sorumluKisiId], ['yedekKisiId', g.yedekKisiId]] as const)
    .filter((x): x is readonly ['sorumluKisiId' | 'yedekKisiId', number] => x[1] !== null && x[1] !== eski?.sorumluKisiId && x[1] !== eski?.yedekKisiId);
  if (yeniler.length > 0) {
    const islemler = await kisilerinIslemleri(db);
    const yetkisiz = yeniler.find(([, id]) => !(islemler.get(id) ?? []).includes(ISLEM.yaz));
    if (yetkisiz !== undefined) throw dogrulama(KATEGORI_ILETILERI.sorumluYetkisiz((await kisiAdlari(db, [yetkisiz[1]])).get(yetkisiz[1]) ?? `Kişi #${String(yetkisiz[1])}`), yetkisiz[0]);
  }
}
const yazilirken = <T>(is: () => Promise<T>): Promise<T> => kisitKorumali({
  satin_alma_kategori_rolu_rol_id_fkey: { ileti: KATEGORI_ILETILERI.rolYok, alan: 'rolIdleri' },
}, is);

export async function kategoriEkle(db: Db, g: KategoriYazimi & { onKod: string }): Promise<KategoriAyarlariCevabi> {
  await s.kategoriYazmaKilidi(db);
  const kurallar = await s.kategoriKurallariOku(db);
  if (kurallar.some((k) => k.onKod === g.onKod)) throw cakisma(KATEGORI_ILETILERI.onKodVar(g.onKod));
  await yazimiDenetle(db, g, null, kurallar);
  await yazilirken(async () => {
    await s.kategoriEkle(db, g.onKod, g);
    await s.kategoriRolleriniYaz(db, g.onKod, g.rolIdleri);
  });
  if (g.butceKalemi !== null) await s.butceKalemiYaz(db, g.ad, g.butceKalemi);
  return kategoriAyarlari(db);
}
// Ad değişince eski talepler eski adı taşır; ad eski adlara yazılır, bütçe kalemi yeni ada geçer.
export async function kategoriKaydet(db: Db, onKod: string, g: KategoriYazimi & { surum: number }): Promise<KategoriAyarlariCevabi> {
  await s.kategoriYazmaKilidi(db);
  const kurallar = await s.kategoriKurallariOku(db);
  const eski = kurallar.find((k) => k.onKod === onKod) ?? null;
  if (eski !== null) await yazimiDenetle(db, g, eski, kurallar);
  await yazilirken(async () => {
    await surumluGuncelle({
      guncelle: () => s.kategoriGuncelle(db, onKod, g.surum, g, eski === null ? [] : yeniEskiAdlar(eski, g.ad)), varMi: () => Promise.resolve(eski !== null),
      bulunamadiIletisi: KATEGORI_ILETILERI.yok,
    });
    await s.kategoriRolleriniYaz(db, onKod, g.rolIdleri);
  });
  if (eski !== null && eski.ad !== g.ad) await s.kategoriAdiniBirak(db, eski.ad);
  await s.butceKalemiYaz(db, g.ad, g.butceKalemi);
  return kategoriAyarlari(db);
}
export async function eskiKategoriKalemiYaz(db: Db, ad: string, kalem: AlimKalemi | null): Promise<KategoriAyarlariCevabi> {
  const kayitli = (await kategoriAyarlari(db)).eskiAdlar.some((x) => x.ad === ad);
  if (!kayitli) throw dogrulama(KATEGORI_ILETILERI.yok, 'ad');
  await s.butceKalemiYaz(db, ad, kalem);
  return kategoriAyarlari(db);
}
