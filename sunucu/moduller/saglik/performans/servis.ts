import { istekBoyutlari, istekSayaclari } from '#cekirdek/istek-olcumu.ts';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { BILINMEYEN_EKRAN, MENU_SAYFALARI, ekranKalibi } from '#paylasilan/ekran-yollari.ts';
import type { AcilmayanSayfalarCevabi, PerformansAyrintisi, PerformansCevabi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { EKRAN_ACILIS_SAKLAMA_GUN } from '../ekran-acilis.ts';
import { acilmayanSayfalar, ekranOlcusu, hizSatirlari, kayitSuresi, ucAnligi, ucFarki, ucOlcusu, type UcOlcusu } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export const UC_OLCUSU_ISI = 'saglik-uc-olcusu';
export const UC_OLCUSU_ARALIGI_MS = 60_000;
export const UC_OLCUSU_SAKLAMA_GUN = 90;
const GUN_SAYISI = 14;
const SURUM_EN_COK = 5;
// Bir vardiya kullanılmamış sürüm, daha uzun kullanılmışı varken karşılaştırmaya alınmaz.
const EN_AZ_KULLANIM_SAATI = 8;

// Sürecin artan sayaçlarını saatlik satıra ekler. Yazılamayan tur kaybolmaz: taban yalnız yazınca ilerler, sonraki tur ikisini birden yazar.
export class UcOlcusuYazici {
  private taban: readonly UcOlcusu[] = [];
  private readonly anlik: () => UcOlcusu[];
  // Sürüm okunmadan yazılmaz: ölçü sürümsüz kalırdı.
  private readonly surum: () => { hazir: boolean; commit: string | null };
  private readonly simdi: () => Date;

  constructor(
    surum: () => { hazir: boolean; commit: string | null },
    anlik: () => UcOlcusu[] = () => ucAnligi(istekSayaclari(), istekBoyutlari()),
    simdi: () => Date = () => new Date(),
  ) {
    this.anlik = anlik;
    this.surum = surum;
    this.simdi = simdi;
  }

  async tur(vt: Pick<Veritabani, 'tx'>): Promise<void> {
    const { hazir, commit } = this.surum();
    if (!hazir) return;
    const [anlik, simdi] = [this.anlik(), this.simdi()];
    await vt.tx(async (db) => {
      await sorgular.ucSaatineEkle(db, simdi, commit, ucFarki(this.taban, anlik));
      await sorgular.suresiGecenUcSaatleriniSil(db, simdi, UC_OLCUSU_SAKLAMA_GUN);
    });
    this.taban = anlik;
  }
}

export async function performans(db: Db, tur: PerformansTuru, commit: string | null): Promise<PerformansCevabi> {
  const kaynak = tur === 'uc' ? sorgular.UC_KAYNAGI : sorgular.EKRAN_KAYNAGI;
  const calisan = await sorgular.surumOlcumu(db, kaynak, commit);
  const onceki = await sorgular.oncekiSurum(db, kaynak, commit, EN_AZ_KULLANIM_SAATI);
  const oku = async (c: string | null) => (tur === 'uc'
    ? (await sorgular.ucToplamlari(db, c)).map((u) => ({ yontem: u.yontem, yol: u.yol, olcu: ucOlcusu(u) }))
    : (await sorgular.ekranToplamlari(db, c)).map((e) => ({ yontem: null, yol: e.yol, olcu: ekranOlcusu(e) })));
  return { calisan, onceki, satirlar: calisan === null ? [] : hizSatirlari(await oku(commit), onceki === null ? [] : await oku(onceki.commit)) };
}

export async function performansAyrintisi(db: Db, s: { tur: PerformansTuru; yontem?: string | undefined; yol: string }, simdi: Date): Promise<PerformansAyrintisi> {
  const bugun = tesisGunu(simdi);
  const surum = ({ commit, yayin, ilkOlcum, sonOlcum }: sorgular.SurumOlcumuHam) => ({ commit, yayin, ilkOlcum, sonOlcum });
  if (s.yontem !== undefined) {
    const uc = { yontem: s.yontem, yol: s.yol };
    return {
      gunler: (await sorgular.ucGunleri(db, uc, bugun, GUN_SAYISI)).map((g) => ({ gun: g.gun, olcu: ucOlcusu(g) })),
      surumler: (await sorgular.ucSurumleri(db, uc, SURUM_EN_COK)).map((v) => ({ ...surum(v), olcu: ucOlcusu(v) })),
    };
  }
  return {
    gunler: (await sorgular.ekranGunleri(db, s.yol, bugun, GUN_SAYISI)).map((g) => ({ gun: g.gun, olcu: ekranOlcusu(g) })),
    surumler: (await sorgular.ekranSurumleri(db, s.yol, SURUM_EN_COK)).map((v) => ({ ...surum(v), olcu: ekranOlcusu(v) })),
  };
}

// O andan beri ekran kaç kez açıldı ya da uca kaç istek geldi; ölçülemiyorsa null.
export async function kullanimSayisi(db: Db, s: { tur: string; sayfa: string | null; uc: string | null }, beri: string): Promise<number | null> {
  if (s.tur === 'ekran') {
    if (s.sayfa === null || s.sayfa === BILINMEYEN_EKRAN) return null;
    return (await sorgular.acilanRotalar(db, beri)).filter((r) => ekranKalibi(r.yol) === s.sayfa).reduce((t, r) => t + r.sayi, 0);
  }
  const uc = s.tur === 'sunucu' ? /^([A-Z]+) (\/.*)$/.exec(s.uc ?? '') : null;
  return uc === null ? null : sorgular.ucKullanimi(db, { yontem: uc[1] ?? '', yol: uc[2] ?? '' }, beri);
}

export async function acilmayanSayfalarListesi(db: Db, simdi: Date): Promise<AcilmayanSayfalarCevabi> {
  const kayit = await sorgular.acilisKaydi(db);
  if (kayit === null) return { kayit: null, sayfaSayisi: MENU_SAYFALARI.length, satirlar: [] };
  const acilan = (await sorgular.acilanRotalar(db, kayit.ilk)).map((r) => ekranKalibi(r.yol));
  return {
    kayit: kayitSuresi({ tabloAcildi: new Date(kayit.tabloAcildi), ilk: new Date(kayit.ilk) }, simdi, EKRAN_ACILIS_SAKLAMA_GUN),
    sayfaSayisi: MENU_SAYFALARI.length, satirlar: acilmayanSayfalar(MENU_SAYFALARI, acilan),
  };
}
