import type { z } from 'zod';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { GecerliButce, yilButcesiHucreleriGovdesi, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { durumHesapla, eskidenHucreler, eskiGecerliler, gecisHatasi } from './kurallar.ts';
import type { AcikGecis, ButceHucresi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Birim İK departmanıdır; İK finansı okuyacağı için (departman bütçesi) finans onu ithal etmez, liste kablolamadan gelir.
export type BirimCozucusu = (db: Db) => Promise<{ no: number; ad: string }[]>;
let birimCozucusu: BirimCozucusu | null = null;
export const birimCozucusuKaydet = (c: BirimCozucusu | null): void => { birimCozucusu = c; };
export const birimler = async (db: Db): Promise<{ no: number; ad: string }[]> => (birimCozucusu === null ? [] : birimCozucusu(db));

const KISITLAR = {
  finans_yil_butcesi_tekil: 'Bu yılın bütçesi az önce açıldı; sayfa yenilendi.',
  finans_yil_butcesi_kilitli: 'Onaya gönderilmiş bütçenin tutarı değişmez; önce geri çekin.',
};
const korumali = <T>(is: () => Promise<T>): Promise<T> => kisitKorumali(KISITLAR, is);
export type YazmaSonucu = { id: number; surum: number };

const eskidenDolacaklar = async (db: Db, yil: number, dolu: readonly sorgular.HucreSatiri[]): Promise<ButceHucresi[]> => {
  const var_ = new Set(dolu.filter((h) => h.birimNo === null).map((h) => `${h.kalem}:${h.ay}`));
  return eskidenHucreler(yil, await sorgular.eskiButce(db)).filter((h) => !var_.has(`${h.kalem}:${h.ay}`));
};

export async function yilButcesi(db: Db, yil: number): Promise<YilButcesiCevabi> {
  const b = await sorgular.yilinSonSurumu(db, yil);
  const [olaylar, hucreler, acik] = [b ? await sorgular.olaylar(db, b.id) : [], b ? await sorgular.hucreler(db, b.id) : [], await birimler(db)];
  const adlar = await kisiAdlari(db, [...olaylar.map((o) => o.kisiId), ...(b ? [b.hazirlayanId] : [])]);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? null });
  const acikNolar = new Set(acik.map((x) => x.no));
  const kapanan = [...new Set(hucreler.flatMap((h) => (h.birimNo === null || acikNolar.has(h.birimNo) ? [] : [h.birimNo])))];
  return {
    yil,
    butce: b && {
      id: b.id, yil: b.yil, surumNo: b.surumNo, durum: durumHesapla(olaylar[0]?.islem ?? null), surum: b.surum, hazirlayan: kisi(b.hazirlayanId), olusturma: b.olusturma,
      olaylar: olaylar.map((o) => ({ islem: o.islem, kisi: kisi(o.kisiId), zaman: o.zaman, neden: o.neden })), hucreler,
    },
    birimler: [...acik.map((x) => ({ ...x, kapali: false })), ...kapanan.map((no) => ({ no, ad: `Kapatılmış departman (${no})`, kapali: true }))],
    eskidenDolacak: (await eskidenDolacaklar(db, yil, hucreler)).length,
  };
}

// Bütçe okuyan her ekran ve hesap buradan alır; geçerli sürümü ve eski tutarı başka yer seçmez.
export async function gecerliButce(db: Db, bugun: string): Promise<GecerliButce> {
  const yillar = await sorgular.onayliYillar(db);
  const satirlar = yillar.length === 0 ? [] : await sorgular.sirketToplamlari(db, yillar.map((y) => y.id));
  return {
    eski: eskiGecerliler(await sorgular.eskiButce(db), bugun).map((s) => ({ kategori: s.kategori, tutar: s.aylikTutar })),
    yillar: yillar.map(({ id, yil, surumNo, onay }) => ({ yil, surumNo, onay, satirlar: satirlar.filter((s) => s.butceId === id).map(({ kalem, ay, tutar }) => ({ kalem, ay, tutar })) })),
  };
}

export const yilButcesiAc = (db: Db, k: Kullanici, yil: number): Promise<YazmaSonucu> => korumali(async () => (await sorgular.butceAc(db, yil, k.id))!);

// Bütün yazmalar aynı kapıdan: satır kilidi, okunan sürüm, son olaydan hesaplanan durum.
async function kilitliButce(db: Db, id: number, surum: number) {
  const b = await sorgular.butceKilitle(db, id);
  if (b === null) throw bulunamadi('Bütçe bulunamadı.');
  if (b.surum !== surum) throw eskiSurum();
  return { ...b, durum: durumHesapla(await sorgular.sonOlay(db, id)) };
}
async function taslak(db: Db, id: number, surum: number) {
  const b = await kilitliButce(db, id, surum);
  if (b.durum !== 'taslak') throw gecersiz(KISITLAR.finans_yil_butcesi_kilitli);
  return b;
}
const surumArtir = async (db: Db, id: number, surum: number): Promise<YazmaSonucu> => {
  const s = await sorgular.surumArtir(db, id, surum);
  if (s === null) throw eskiSurum();
  return s;
};

export function hucreleriYaz(db: Db, k: Kullanici, id: number, g: z.output<typeof yilButcesiHucreleriGovdesi>): Promise<YazmaSonucu> {
  return korumali(async () => {
    await taslak(db, id, g.surum);
    const dolu = g.hucreler.flatMap((h) => (h.tutar === null ? [] : [{ ...h, tutar: h.tutar }])), bos = g.hucreler.filter((h) => h.tutar === null);
    // Kapatılmış departmanın tutarı boşaltılabilir, yenisi yazılmaz.
    if (dolu.length > 0 && g.birimNo !== null && !(await birimler(db)).some((b) => b.no === g.birimNo)) throw dogrulama('Bu departman yok ya da kapatılmış.', 'birimNo');
    if (dolu.length > 0) await sorgular.hucreleriYaz(db, id, g.birimNo, dolu, k.id);
    if (bos.length > 0) await sorgular.hucreleriSil(db, id, g.birimNo, bos);
    return surumArtir(db, id, g.surum);
  });
}

// Eski aylık bütçe "Şirket geneli"ne yazılır; girilmiş hücrenin üstüne yazmaz.
export function eskidenDoldur(db: Db, k: Kullanici, id: number, surum: number): Promise<YazmaSonucu> {
  return korumali(async () => {
    const b = await taslak(db, id, surum);
    const h = await eskidenDolacaklar(db, b.yil, await sorgular.hucreler(db, id));
    if (h.length === 0) throw gecersiz('Eski bütçeden doldurulacak boş hücre yok.');
    await sorgular.hucreleriYaz(db, id, null, h, k.id);
    return surumArtir(db, id, surum);
  });
}

export function durumDegistir(db: Db, k: Kullanici, id: number, surum: number, islem: AcikGecis, neden: string | null = null): Promise<YazmaSonucu> {
  return korumali(async () => {
    const b = await kilitliButce(db, id, surum);
    const hata = gecisHatasi(b.durum, islem, islem === 'gonder' ? (await sorgular.hucreler(db, id)).length : 0);
    if (hata !== null) throw gecersiz(hata);
    const s = await surumArtir(db, id, surum);
    await sorgular.olayYaz(db, id, islem, k.id, neden);
    return s;
  });
}
