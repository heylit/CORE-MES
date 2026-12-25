import type { Db } from '#cekirdek/db.ts';
import { gecersiz, bulunamadi, dogrulama } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import { AZAMI_SORU_LISTESI } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import type { Soru, SoruListeleriCevabi, SoruListesiCevabi, SoruListesiSatiri } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import { departmanlar } from './kaynaklar.ts';
import * as sorgular from './sorgular.ts';
import type { ListeKaydi, SurumKaydi } from './sorgular.ts';

const LISTE_YOK = 'Soru listesi bulunamadı.';
const KISITLAR = {
  denetim_hazirlik_soru_listesi_ad_tek: { ileti: 'Bu adda bir soru listesi var.', alan: 'ad' },
  denetim_hazirlik_soru_listesi_departman: { ileti: 'Departman bulunamadı.', alan: 'departmanNo' },
};

const ozet = (v: SurumKaydi | undefined) => (v === undefined ? null : { no: v.no, soruSayisi: v.soruSayisi, yayim: v.yayim });
function satir(l: ListeKaydi, surumler: readonly SurumKaydi[], adlar: ReadonlyMap<number, string>): SoruListesiSatiri {
  const bul = (d: SurumKaydi['durum']) => surumler.find((v) => v.listeId === l.id && v.durum === d);
  return {
    id: l.id, ad: l.ad, aktif: l.aktif, surum: l.surum, yayinda: ozet(bul('yayinda')), taslak: ozet(bul('taslak')),
    // İptal edilmiş departman listeden düşer; bağ kalır, adı bilinmez.
    departman: l.departmanNo === null ? null : { no: l.departmanNo, ad: adlar.get(l.departmanNo) ?? 'Kapanmış departman' },
  };
}

export async function soruListeleri(db: Db): Promise<SoruListeleriCevabi> {
  const [liste, dep] = [await sorgular.listeKayitlari(db), await departmanlar(db)];
  const surumler = await sorgular.guncelSurumler(db, liste.map((l) => l.id));
  const adlar = new Map(dep.map((d) => [d.no, d.ad]));
  return { listeler: liste.map((l) => satir(l, surumler, adlar)), departmanlar: dep.map((d) => ({ no: d.no, ad: d.ad })) };
}

export async function soruListesi(db: Db, id: number): Promise<SoruListesiCevabi> {
  const l = await sorgular.listeKaydi(db, id);
  if (l === null) throw bulunamadi(LISTE_YOK);
  const surumler = await sorgular.guncelSurumler(db, [id]);
  const oku = async (d: SurumKaydi['durum']): Promise<Soru[]> => {
    const v = surumler.find((x) => x.durum === d);
    return v === undefined ? [] : sorgular.sorular(db, v.id);
  };
  const adlar = new Map((await departmanlar(db)).map((d) => [d.no, d.ad]));
  return { ...satir(l, surumler, adlar), yayindakiSorular: await oku('yayinda'), taslakSorular: await oku('taslak') };
}

// Denetim yalnız kullanılan listenin yayındaki sürümüyle planlanır ve başlar.
export async function yayindakiListeler(db: Db): Promise<{ id: number; ad: string; departmanNo: number | null }[]> {
  const liste = (await sorgular.listeKayitlari(db)).filter((l) => l.aktif);
  const yayinda = new Set((await sorgular.guncelSurumler(db, liste.map((l) => l.id))).filter((v) => v.durum === 'yayinda').map((v) => v.listeId));
  return liste.filter((l) => yayinda.has(l.id)).map(({ id, ad, departmanNo }) => ({ id, ad, departmanNo }));
}
export const yayindakiSurum = async (db: Db, listeId: number): Promise<number | null> =>
  (await sorgular.guncelSurumler(db, [listeId])).find((v) => v.durum === 'yayinda')?.id ?? null;

async function departmaniDenetle(db: Db, no: number | null): Promise<void> {
  if (no !== null && !(await departmanlar(db)).some((d) => d.no === no)) throw dogrulama('Departman bulunamadı.', 'departmanNo');
}

export async function soruListesiAc(db: Db, kisiId: number, g: { ad: string; departmanNo: number | null }): Promise<SoruListesiCevabi> {
  await departmaniDenetle(db, g.departmanNo);
  await sorgular.listeAcmaKilidi(db);
  if (await sorgular.listeSayisi(db) >= AZAMI_SORU_LISTESI) throw gecersiz(`En çok ${String(AZAMI_SORU_LISTESI)} soru listesi açılır.`);
  const id = await kisitKorumali(KISITLAR, () => sorgular.listeEkle(db, { ...g, kisiId }));
  await sorgular.taslakAc(db, id);
  return soruListesi(db, id);
}

const surumlu = (db: Db, id: number, guncelle: () => Promise<{ id: number } | null>) =>
  surumluGuncelle({ guncelle, varMi: async () => (await sorgular.listeKaydi(db, id)) !== null, bulunamadiIletisi: LISTE_YOK });

export async function soruListesiDuzenle(
  db: Db, id: number, g: { ad: string; departmanNo: number | null; aktif: boolean; surum: number },
): Promise<SoruListesiCevabi> {
  // Kapanmış departmana bağlı liste, departmanı değişmeden düzenlenebilir.
  if ((await sorgular.listeKaydi(db, id))?.departmanNo !== g.departmanNo) await departmaniDenetle(db, g.departmanNo);
  await surumlu(db, id, () => kisitKorumali(KISITLAR, () => sorgular.listeGuncelle(db, id, g.surum, g)));
  return soruListesi(db, id);
}

export async function soruTaslagiKaydet(db: Db, id: number, g: { sorular: readonly Soru[]; surum: number }): Promise<SoruListesiCevabi> {
  await surumlu(db, id, () => sorgular.listeSurumunuIlerlet(db, id, g.surum));
  const taslak = (await sorgular.guncelSurumler(db, [id])).find((v) => v.durum === 'taslak');
  await sorgular.taslagiYaz(db, taslak?.id ?? await sorgular.taslakAc(db, id), g.sorular);
  return soruListesi(db, id);
}

export async function soruListesiYayimla(db: Db, kisiId: number, id: number, surum: number): Promise<SoruListesiCevabi> {
  await surumlu(db, id, () => sorgular.listeSurumunuIlerlet(db, id, surum));
  const taslak = (await sorgular.guncelSurumler(db, [id])).find((v) => v.durum === 'taslak');
  if (taslak === undefined || taslak.soruSayisi === 0) throw gecersiz('Yayımlanacak soru yok. Önce taslağa soru yazıp kaydedin.');
  await sorgular.taslagiYayimla(db, id, taslak.id, kisiId);
  return soruListesi(db, id);
}
