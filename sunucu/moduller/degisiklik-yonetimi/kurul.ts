import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { IMZA_ANLAMLARI, KURUL_BILDIRIM_TURLERI, KURUL_BIRIMLERI, KURUL_BIRIM_ADLARI, RET_GEREKCESI_ILETISI, YERINE_GEREKCESI_ILETISI, YERINE_IMZA_ANLAMLARI } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { CcbGovdesi, KurulBirimi, KurulSatiri } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisiAdlari, kisilerinVerilenIslemleri, kisininRolleri, rollerdekiKisiler, rollerVeBayraklari } from '../kisiler/disari.ts';
import { kendiTalebiMi, kurulDurumu, kurulHakki, kurulImzaEngeli, kurulSonucu } from './kurallar.ts';
import type { KurulBirimDurumu, KurulKisisi, KurulKonuTuru } from './kurallar.ts';
import { kurulImzalari, kurulImzasiEkle } from './sorgular.ts';

// Dört birim imzası (4952) iki konuda aynı işler: değişiklik talebi ve değişiklik emri olmadan yürürlüğe giren revizyonun kaydı. acanKisiId
// görevler ayrılığının kişisidir: talebi açan ya da revizyonu yürürlüğe alan. acik: konu şu an imza bekliyor mu.
export interface KurulKonusu { tur: KurulKonuTuru; id: number; acanKisiId: number; acik: boolean }
export interface KurulBildirimi { kayitNo: string; baslik: string; yol: `/${string}` }

export const yoneticiMi = async (db: Db, kullanici: Kullanici): Promise<boolean> => (await kisininRolleri(db, kullanici.id)).some((r) => r.yonetici);
// Yönetici rolündeki kişiler: birimin ya da görevin yetkilisi yoksa iş onlara düşer.
export const yoneticiler = async (db: Db): Promise<number[]> =>
  rollerdekiKisiler(db, (await rollerVeBayraklari(db)).filter((r) => r.yonetici).map((r) => r.id));

export async function kurulKisisi(db: Db, kullanici: Kullanici): Promise<KurulKisisi> {
  return { id: kullanici.id, sistemYoneticisi: await yoneticiMi(db, kullanici), islemler: kullanici.islemler };
}

// Konular aynı türdendir. Yetkililer yalnız kurul beklerken okunur; kapanmış kurulda imzalar yeter.
export async function kurulOku(db: Db, konular: readonly KurulKonusu[]): Promise<Map<number, KurulBirimDurumu[]>> {
  const ilk = konular[0];
  if (ilk === undefined) return new Map();
  const imzalar = await kurulImzalari(db, ilk.tur, konular.map((t) => t.id));
  const yetkiler = konular.some((t) => t.acik) ? await kisilerinVerilenIslemleri(db) : new Map<number, Islem[]>();
  return new Map(konular.map((t) => [t.id, kurulDurumu({ ...t, imzalar: imzalar.filter((i) => i.konuId === t.id), yetkiler })]));
}
export const konununKurulu = async (db: Db, t: KurulKonusu): Promise<KurulBirimDurumu[]> => (await kurulOku(db, [t])).get(t.id) ?? [];

// Kurula hiç gitmemiş ve kapanmış konuda kutu yoktur.
export async function kurulCevabi(db: Db, t: KurulKonusu, kullanici: Kullanici): Promise<KurulSatiri[] | null> {
  const satirlar = await konununKurulu(db, t);
  if (!t.acik && satirlar.every((x) => x.imza === null)) return null;
  const kisi = await kurulKisisi(db, kullanici);
  const adlar = await kisiAdlari(db, satirlar.flatMap((x) => (x.imza === null ? [] : [x.imza.kisiId])));
  return satirlar.map((x) => ({
    birim: x.birim, hal: x.hal, hakkim: kurulHakki(x, kisi, t.acanKisiId),
    imza: x.imza === null ? null : {
      kisiId: x.imza.kisiId, kisiAdi: adlar.get(x.imza.kisiId) ?? null, zaman: x.imza.zaman, aciklama: x.imza.aciklama, yerine: x.imza.yerine,
    },
  }));
}

// İki konunun kimlikleri çakışabilir; bildirimin kaynağı türü de taşır.
const kaynakKimligi = (t: Pick<KurulKonusu, 'tur' | 'id'>): string => (t.tur === 'talep' ? String(t.id) : `yururluk-${String(t.id)}`);
const bildirimiKapat = (db: Db, t: Pick<KurulKonusu, 'tur' | 'id'>, birim: KurulBirimi): Promise<number> =>
  bildirimKapat(db, { tur: KURUL_BILDIRIM_TURLERI[birim], kaynakKimlik: kaynakKimligi(t) });
export async function kurulBildirimleriniKapat(db: Db, t: Pick<KurulKonusu, 'tur' | 'id'>): Promise<void> {
  for (const b of KURUL_BIRIMLERI) await bildirimiKapat(db, t, b);
}

// Alıcı birimin o an imzalayabilen yetkilileridir; yetkilisi yoksa konuyu açan dışındaki sistem yöneticileri.
export async function kurulBildirimleriAc(db: Db, t: KurulKonusu, b: KurulBildirimi, satirlar: readonly KurulBirimDurumu[]): Promise<void> {
  const yerineImzalayanlar = !satirlar.some((x) => x.hal === 'yetkilisiz') ? [] : (await yoneticiler(db)).filter((id) => !kendiTalebiMi(t.acanKisiId, id));
  for (const x of satirlar) {
    if (x.hal !== 'bekliyor' && x.hal !== 'yetkilisiz') continue;
    const ad = KURUL_BIRIM_ADLARI[x.birim];
    await bildirimGonder(db, {
      tur: KURUL_BILDIRIM_TURLERI[x.birim], kayitNo: b.kayitNo, baslik: b.baslik,
      metin: x.hal === 'bekliyor' ? `${ad} imzanızı bekliyor.` : `${ad} biriminde yetkili kişi yok; birimin yerine gerekçe yazarak imzalayın.`,
      yol: b.yol, kaynakKimlik: kaynakKimligi(t), yalnizKisiler: true, kisiler: x.hal === 'bekliyor' ? x.yetkililer : yerineImzalayanlar,
    });
  }
}

export interface KurulImzaSonucu {
  sonuc: 'onay' | 'ret' | null; imzalayan: string; anlam: string; aciklama: string | null;
}

// DY-36: birim imzası. Çağıran konuyu kilitlemiş ve imzaya açık olduğunu görmüştür; yetkililer ve imzalar kilitten sonra okunur. Kurul
// sürüyorsa yalnız imzalanan birimin bildirimi kapanır, sonuçlandıysa dördü de.
export async function kurulImzala(db: Db, kullanici: Kullanici, t: KurulKonusu, b: KurulBildirimi, g: CcbGovdesi): Promise<KurulImzaSonucu> {
  const kurul = await konununKurulu(db, t);
  const kisi = await kurulKisisi(db, kullanici);
  const engel = kurulImzaEngeli(kurul, g.birim, kisi, t.acanKisiId, t.tur);
  if (engel !== null) throw engel.tur === 'cakisma' ? cakisma(engel.ileti) : yetkiYok(engel.ileti);
  const yerine = kurul.some((x) => x.birim === g.birim && kurulHakki(x, kisi, t.acanKisiId) === 'yerine');
  const aciklama = g.aciklama ?? null;
  // Gerekçesiz ret izlenemez; ekranın zorunlu alanı tek başına yetmez.
  if (aciklama === null && g.karar === 'ret') throw dogrulama(RET_GEREKCESI_ILETISI, 'aciklama');
  if (aciklama === null && yerine) throw dogrulama(YERINE_GEREKCESI_ILETISI, 'aciklama');
  await kurulImzasiEkle(db, t.tur, t.id, { birim: g.birim, karar: g.karar, kisiId: kullanici.id, aciklama, yerine });
  const sonuc = kurulSonucu(await kurulImzalari(db, t.tur, [t.id]));
  if (sonuc !== null) await kurulBildirimleriniKapat(db, t);
  else {
    await bildirimiKapat(db, t, g.birim);
    // İmzalayan başka bir birimin de yetkilisiydi: o birimin görevi kalan yetkililere, kalmadıysa sistem yöneticisine geçer.
    const etkilenen = new Set(kurul.filter((x) => x.birim !== g.birim && x.yetkililer.includes(kullanici.id)).map((x) => x.birim));
    if (!yerine && etkilenen.size > 0) {
      for (const birim of etkilenen) await bildirimiKapat(db, t, birim);
      await kurulBildirimleriAc(db, t, b, (await konununKurulu(db, t)).filter((x) => etkilenen.has(x.birim)));
    }
  }
  return {
    sonuc, aciklama, imzalayan: `${KURUL_BIRIM_ADLARI[g.birim]}${yerine ? ' yerine, birimde yetkili yok' : ''}`,
    anlam: yerine ? YERINE_IMZA_ANLAMLARI[g.karar] : IMZA_ANLAMLARI[g.karar === 'ret' ? 'ccb_ret' : 'ccb_birim_onayi'],
  };
}
