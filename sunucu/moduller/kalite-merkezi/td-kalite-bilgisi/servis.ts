import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KmKaliteBilgisiCevabi, KmKaliteBilgisiGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-kalite-bilgisi.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { ILETILER, eskiKayittanKaliteBilgisi, kaliteBilgisiniDuzenle, tasinanAlanlarDegisiyor, tedarikciFirmaKimligi, tedarikciFirmasiMi } from '../kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4524 D3 (karar 1 a): tedarikçinin kalite bilgisi firma kartında okunur ve yazılır. Yazma bugünkü tedarikçi kaydı yetkisiyle
// (kalite-merkezi.onayla); uç bunu ister. Firma tedarikçi ya da iki yönlü olmalı.
export async function oku(db: Db, kullanici: Kullanici, firmaId: number): Promise<KmKaliteBilgisiCevabi> {
  const b = await sorgular.bilgi(db, firmaId);
  const kisiAdi = b?.kisiId == null ? null : (await kisiAdlari(db, [b.kisiId])).get(b.kisiId) ?? null;
  return {
    bilgi: b === null ? null : { ...b, kisiAdi },
    eskiKayitlar: await sorgular.eskiKayitlar(db, firmaId),
    yazabilir: islemVarMi(kullanici, 'kalite-merkezi.onayla'),
  };
}

export async function kaydet(db: Db, kullanici: Kullanici, firmaId: number, g: KmKaliteBilgisiGovdesi): Promise<KmKaliteBilgisiCevabi> {
  const f = await firmaOzeti(db, firmaId);
  if (f === null || !tedarikciFirmasiMi(f)) throw dogrulama(ILETILER.kaliteBilgisiTedarikci, 'firmaId');
  const { surum, ...alanlar } = g;
  const a = kaliteBilgisiniDuzenle(alanlar);
  const yeni = surum === null ? await sorgular.ekle(db, firmaId, a, kullanici.id) : await sorgular.guncelle(db, firmaId, a, kullanici.id, surum);
  if (yeni === null) throw cakisma(ILETILER.kaliteBilgisiSurum);
  return oku(db, kullanici, firmaId);
}

// Genel kayıt yazmasından önce: kopyalanan eski kaydın taşınan alanları değişmez (409).
export async function eskiKaydiDenetle(db: Db, kimlik: string, onceki: Record<string, unknown> | null, govde: Record<string, unknown>): Promise<void> {
  if (onceki === null || tasinanAlanlarDegisiyor(onceki, govde).length === 0) return;
  if (await sorgular.kopyalandiMi(db, kimlik)) throw cakisma(ILETILER.kaliteBilgisiTasindi);
}

// Genel kayıt yazmasından sonra: kopyalanmamış eski kayıt bir firmaya bağlandıysa kalite bilgisi o firmaya geçer. Firmanın satırı zaten
// varsa değerler birleştirilmez (firma kartındaki geçerli kalır); kayıt yine de kaynağa yazılır ve salt okunur olur.
export async function eskiKaydiBagla(db: Db, kimlik: string, govde: Record<string, unknown>, kisiId: number): Promise<void> {
  const firmaId = tedarikciFirmaKimligi(govde);
  if (typeof firmaId !== 'number' || (await sorgular.kopyalandiMi(db, kimlik))) return;
  const f = await firmaOzeti(db, firmaId);
  if (f === null || !tedarikciFirmasiMi(f)) return;
  if (!(await sorgular.satirVarMi(db, firmaId))) await sorgular.ekle(db, firmaId, eskiKayittanKaliteBilgisi(govde), kisiId, 'gecis');
  await sorgular.kaynakEkle(db, kimlik, firmaId);
}
