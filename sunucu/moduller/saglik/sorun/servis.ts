import { vtUlasilamadi, type Db, type Veritabani } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { UygulamaHatasi, bulunamadi, cakisma, eskiSurum } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { kisininAdimlari } from '#cekirdek/istek-izleme.ts';
import type { IsHatasi, SayiUyusmazligi, SunucuHatasi } from '#cekirdek/sorun-bildirimi.ts';
import type { KapanisBaglami } from '#cekirdek/surec.ts';
import type { SorunTuru } from '#paylasilan/sorun-degerleri.ts';
import type { SorunAyrintisi, SorunDurumGovdesi, SorunPaketi, SorunPaketiSecimi, SorunSatiri, SorunlarCevabi, SorunlarSorgusu, SurumlerCevabi } from '#paylasilan/sozlesme/sorun.ts';
import { SURUM_LISTESI_EN_COK } from '#paylasilan/sozlesme/sorun.ts';
import { bilinenUcMu } from '#cekirdek/uc.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { calisanSurumuAc, surumBilgisiOku, type SurumBilgisi } from './calisan-surum.ts';
import { kullanimSayisi } from '../performans/servis.ts';
import { adimlarlaGorulme, calisanSurumdenMi, duzeltmeVarMi, eylemSonucu, gecerliEylemler, gizliTurler, gorulunceDegisim, isGorulmesi, kurulumBittiMi, sayiGorulmesi, sunucuGorulmesi, yokEsigi } from './kurallar.ts';
import type { CalisanSurum, Gorulme } from './kurallar.ts';
import { surecKuyrugu, type BekleyenSorun, type SorunKuyrugu } from './kuyruk.ts';
import { stokUyusmazligi } from './stok-uyusmazligi.ts';
import { gelistirmePaketi, iletiParcala, paketOrnegi } from './paket.ts';
import * as sorgular from './sorgular.ts';

export const SORUN_SAKLAMA_GUN = 90;
export const SORUN_YAZIM_TURU_MS = 10_000;
const GUN_MS = 86_400_000;

type SorunGunlugu = Pick<Gunluk, 'hata'>;

const BILINMEYEN_SURUM: CalisanSurum = { commit: null, yayin: null, commitler: null, ilkAcilis: null };

// Görülmeyi üreten sürümün ekranda yazan adı: kurulumun adı, yoksa commit'in başı; bilinmiyorsa null.
async function surumAdi(db: Db, g: Gorulme, c: CalisanSurum): Promise<string | null> {
  if (calisanSurumdenMi(g, c)) return c.yayin ?? c.commit?.slice(0, 7) ?? null;
  if (typeof g.derleme === 'string') return null;
  const { commit, ad } = g.derleme;
  return (commit === null ? null : await sorgular.yayinAdi(db, commit) ?? commit.slice(0, 7)) ?? ad;
}

// Liste doluysa en eski kapanmış sorun yer açar; hepsi açıksa yeni sorun yazılmaz (false).
async function yerAc(db: Db): Promise<boolean> {
  return await sorgular.sorunSayisi(db) < sorgular.SORUN_EN_COK || await sorgular.enEskiKapaliyiSil(db);
}

export async function sorunuYaz(db: Db, parmakIzi: string, b: BekleyenSorun, c: CalisanSurum): Promise<boolean> {
  const surum = await surumAdi(db, b.son, c);
  const onceki = await sorgular.parmaktanKilitle(db, parmakIzi);
  if (onceki === null && !await yerAc(db)) return false;
  const bugun = tesisGunu(b.sonAn);
  const id = onceki?.id ?? await sorgular.sorunEkle(db, b.son, b, surum);
  const calisanMi = b.derlemeler.some((g) => calisanSurumdenMi(g, c));
  if (onceki !== null) await sorgular.sorunSay(db, id, b, surum, calisanMi ? bugun : null);
  const bugunkuKez = await sorgular.gunuSay(db, id, bugun, b.kez);
  await sorgular.kisileriYaz(db, id, [...b.kisiler]);
  await sorgular.ornekYaz(db, id, b.son, surum);
  if (onceki === null) return true;
  const degisim = gorulunceDegisim(onceki, { calisanMi, bugun, bugunkuKez }, c);
  if (degisim !== null) await sorgular.durumYaz(db, id, degisim, { kisiId: null, an: b.sonAn, bugun });
  return true;
}

// Yeni sürüm açılınca: düzeltmesi bu sürümde olan (ya da olabilecek) sorun izlenmeye başlar.
export async function surumAcilinca(db: Db, c: CalisanSurum, simdi: Date): Promise<number> {
  let gecen = 0;
  for (const s of await sorgular.kurulumBekleyenler(db)) {
    if (!kurulumBittiMi(s, c)) continue;
    await sorgular.durumYaz(db, s.id, { durum: 'izleniyor', surumSorusu: false, izlemeBaslar: true }, { kisiId: null, an: simdi, bugun: tesisGunu(simdi) });
    gecen += 1;
  }
  return gecen;
}

// Günde bir: düzeltmeyi içeren sürüm çalışıyorsa izlenen gün artar. Eski sürüme dönülen ve sunucunun kapalı olduğu gün sayılmaz.
export async function izlenenGunuSay(db: Db, c: CalisanSurum, simdi: Date): Promise<number> {
  const bugun = tesisGunu(simdi);
  const idler = (await sorgular.izlenenler(db, bugun)).filter((s) => ['var', 'olabilir'].includes(duzeltmeVarMi(s, c))).map((s) => s.id);
  await sorgular.izlenenGunuArtir(db, idler, bugun);
  return idler.length;
}

export class SorunYazici {
  private surum: CalisanSurum | null = null;
  private izlenenGun: string | null = null;
  private readonly kuyruk: SorunKuyrugu;
  private readonly surumOku: () => Promise<SurumBilgisi>;
  private readonly simdi: () => Date;

  constructor(kuyruk: SorunKuyrugu = surecKuyrugu, surumOku: () => Promise<SurumBilgisi> = () => surumBilgisiOku(), simdi: () => Date = () => new Date()) {
    this.kuyruk = kuyruk;
    this.surumOku = surumOku;
    this.simdi = simdi;
  }

  // İlk tur okuyana kadar bilinmiyordur: durum değişmez, yalnız sayılır.
  calisan(): CalisanSurum {
    return this.surum ?? BILINMEYEN_SURUM;
  }

  surumOkundu(): boolean {
    return this.surum !== null;
  }

  async tur(vt: Pick<Veritabani, 'tx'>, gunluk: SorunGunlugu, hepsi = false): Promise<void> {
    const simdi = this.simdi();
    if (this.surum === null) {
      const bilgi = await this.surumOku();
      this.surum = await vt.tx(async (db) => {
        const c = await calisanSurumuAc(db, bilgi, simdi);
        await surumAcilinca(db, c, simdi);
        return c;
      });
    }
    const c = this.surum;
    // Kuyruk önce yazılır: gece yarısından önce görülen sorun, görülmeden geçmiş gün sayılmaz.
    await this.kuyruguYaz(vt, c, gunluk, hepsi);
    const bugun = tesisGunu(simdi);
    if (this.izlenenGun === bugun) return;
    await vt.tx((db) => izlenenGunuSay(db, c, simdi));
    this.izlenenGun = bugun;
  }

  private async kuyruguYaz(vt: Pick<Veritabani, 'tx'>, c: CalisanSurum, gunluk: SorunGunlugu, hepsi: boolean): Promise<void> {
    for (const { parmakIzi } of this.kuyruk.siradakiler(this.simdi().getTime(), hepsi)) {
      const b = this.kuyruk.al(parmakIzi);
      if (b === null) continue;
      try {
        if (!await vt.tx((db) => sorunuYaz(db, parmakIzi, b, c))) this.kuyruk.dustu(b.kez);
        this.kuyruk.yazildi(parmakIzi, this.simdi().getTime());
      } catch (hata) {
        // Bağlantı yoksa ya da havuz doluysa sayı korunur, sonraki turda yazılır. Yazılamayan kayıt yeni sorun açmaz.
        if (vtUlasilamadi(hata) || (hata instanceof UygulamaHatasi && hata.durum >= 500)) {
          this.kuyruk.geriKoy(parmakIzi, b);
          return;
        }
        this.kuyruk.dustu(b.kez);
        gunluk.hata('Sorun kaydı yazılamadı', hata);
      }
    }
  }
}

export const surecYazici = new SorunYazici();

export const sunucuHatasiniKuyrugaEkle = (h: SunucuHatasi): void => {
  const g = sunucuGorulmesi(h, new Date());
  surecKuyrugu.ekle(h.kisiId === null ? g : adimlarlaGorulme(g, kisininAdimlari(h.kisiId, g.an.getTime())));
};
export const isHatasiniKuyrugaEkle = (h: IsHatasi): void => { surecKuyrugu.ekle(isGorulmesi(h, new Date())); };
export const sayiUyusmazliginiKuyrugaEkle = (u: SayiUyusmazligi): void => { surecKuyrugu.ekle(sayiGorulmesi(u, new Date())); };
export const sorunKapanisKancasi = (b: KapanisBaglami): Promise<void> => surecYazici.tur(b.vt, { hata: (ileti, err) => { b.gunluk.error({ err }, ileti); } }, true);

// ---- Okuma ----
const satir = ({ tur, ...s }: sorgular.SorunHam): SorunSatiri => ({ ...s, tur: tur as SorunTuru });

export async function sorunlarListesi(db: Db, sorgu: SorunlarSorgusu, gizli: sorgular.Gizli, simdi: Date, kuyruk: SorunKuyrugu = surecKuyrugu): Promise<SorunlarCevabi> {
  const { suzgec, ara } = sorgu;
  const liste = await sayfaliListe(sorgu, {
    say: () => sorgular.sorunAdedi(db, suzgec, ara, gizli), satirlar: (d) => sorgular.sorunlariOku(db, suzgec, ara, gizli, tesisGunu(simdi), d),
  });
  const n = await sorgular.sorunSayilari(db, new Date(simdi.getTime() - GUN_MS), gizli);
  return {
    ...liste, satirlar: liste.satirlar.map(satir), sayilar: { acik: n.acik, geri: n.geri, bekleyen: n.bekleyen, bakilacak: n.bakilacak }, son24Saat: n.son24Saat,
    kaydedilemeyen: kuyruk.kaydedilemeyen, dolu: n.hepsi >= sorgular.SORUN_EN_COK && n.kapali === 0,
  };
}

export async function acikSorunSayisi(db: Db, islemler: readonly string[]): Promise<number> {
  return sorgular.sorunAdedi(db, 'acik', '', gizliTurler(islemler));
}

export async function surumler(db: Db, c: CalisanSurum, gizli: sorgular.Gizli): Promise<SurumlerCevabi> {
  const beri = c.ilkAcilis === null ? { geriGelen: null, duzelen: null } : await sorgular.surumdenBeri(db, c.ilkAcilis, gizli);
  return { calisan: c.commit, ...beri, satirlar: await sorgular.surumleriOku(db, SURUM_LISTESI_EN_COK, gizli) };
}

export async function sorunAyrintisi(db: Db, id: number, gizli: sorgular.Gizli, simdi: Date): Promise<SorunAyrintisi> {
  const s = await sorgular.sorunOku(db, id, tesisGunu(simdi), gizli);
  if (s === null) throw bulunamadi('Sorun kaydı bulunamadı.');
  const { durumAn, ...kayit } = s;
  return {
    ...kayit, tur: s.tur as SorunTuru, eylemler: gecerliEylemler(s), ornekler: await sorgular.ornekleriOku(db, id),
    kullanim: s.durum === 'izleniyor' && durumAn !== null ? await kullanimSayisi(db, s, durumAn) : null,
  };
}

export async function sorunPaketi(db: Db, id: number, secim: SorunPaketiSecimi, gizli: sorgular.Gizli, simdi: Date): Promise<SorunPaketi> {
  const s = await sorunAyrintisi(db, id, gizli, simdi);
  const ad = iletiParcala(paketOrnegi(s)?.ileti ?? '').kisit;
  const kisit = ad !== null && await sorgular.semaAdiMi(db, ad) ? ad : null;
  return gelistirmePaketi(s, secim, { bilinenUcMu, kisit, ...(s.neden === 'stok-defter' ? { stok: await stokUyusmazligi(db) } : {}) });
}

// ---- Kişinin eylemi ----
async function kilitliSorun(db: Db, id: number, surum: number, gizli: sorgular.Gizli): Promise<sorgular.SorunKaydi> {
  const s = await sorgular.sorunuKilitle(db, id, gizli);
  if (s === null) throw bulunamadi('Sorun kaydı bulunamadı.');
  if (s.surum !== surum) throw eskiSurum();
  return s;
}

export interface SorunYazani { kisiId: number; gizli: sorgular.Gizli }

export async function sorunDurumuYaz(db: Db, id: number, g: SorunDurumGovdesi, { kisiId, gizli }: SorunYazani, simdi: Date, c: CalisanSurum): Promise<SorunAyrintisi> {
  const s = await kilitliSorun(db, id, g.surum, gizli);
  const commit = g.eylem === 'duzeltildi' ? g.commit : null;
  const degisim = eylemSonucu(s, g.eylem, c, simdi, commit);
  if (degisim === null) throw cakisma('Sorunun bugünkü durumunda bu işlem yapılamaz. Sayfayı yenileyin.');
  const bugun = tesisGunu(simdi);
  const gunler = g.eylem === 'yok-say' ? await sorgular.gunToplami(db, id, bugun) : null;
  await sorgular.durumYaz(db, id, degisim, {
    kisiId, an: simdi, bugun,
    ...(g.eylem === 'duzeltildi' ? { duzeltmeCommit: commit } : {}),
    ...(g.eylem === 'yok-say' ? { not: g.neden } : {}),
    ...(gunler === null ? {} : { yok: { esik: yokEsigi(gunler.toplam), taban: gunler.bugun } }),
  });
  return sorunAyrintisi(db, id, gizli, simdi);
}

export async function sorunNotuYaz(db: Db, id: number, g: { surum: number; not: string }, gizli: sorgular.Gizli, simdi: Date): Promise<SorunAyrintisi> {
  await kilitliSorun(db, id, g.surum, gizli);
  await sorgular.notYaz(db, id, g.not);
  return sorunAyrintisi(db, id, gizli, simdi);
}

export const sorunTemizligi = (db: Db, simdi: Date): Promise<{ ornek: number; sorun: number }> => sorgular.suresiGecenSorunlariSil(db, simdi, SORUN_SAKLAMA_GUN);
