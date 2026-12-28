import type { Db } from '#cekirdek/db.ts';
import { aramaEslesir, aramaMetni, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import { turkceKarsilastir } from '#paylasilan/siralama.ts';
import type { LogoBekleyenBelge } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaOzetleri } from '../musteri-tedarikci/disari.ts';
import * as sorgular from './sorgular.ts';
import { projeBilgileri } from './teklif-projesi.ts';

// 5045: sipariş ve teklif listesinin araması. Firma, proje ve malzemenin adı başka modüllerin tablosundadır: bu listelerde geçen kimliklerin
// adları sahibinden okunup burada eşlenir. Sahibin sınırlı araması kullanılmaz; sınırı aşan eşleşme kaydı listeden sessizce düşürürdü.
async function eslesenler(db: Db, tur: sorgular.AramaTuru, ara: string | undefined): Promise<number[] | null> {
  const aranan = aramaMetni(ara);
  if (aranan === null) return null;
  const aday = await sorgular.aramaAdaylari(db, tur);
  const firmalar = await firmaOzetleri(db, aday.firmalar);
  const projeler = await projeBilgileri(db, aday.projeler);
  const malzemeler = await malzemeOzetleri(db, aday.malzemeler);
  return sorgular.aramayaUyanlar(db, tur, {
    desen: icindeDeseni(aranan),
    firmalar: [...firmalar].filter(([, f]) => aramaEslesir(aranan, f.kod, f.ad)).map(([id]) => id),
    projeler: [...projeler.values()].filter((p) => aramaEslesir(aranan, p.kod, p.ad)).map((p) => p.id),
    malzemeler: [...malzemeler].filter(([, m]) => aramaEslesir(aranan, m.kod, m.ad)).map(([no]) => no),
  });
}

// Listede geçen projelerin kimlikleri, ekranda yazan ada göre sıralı (projeye göre sıralama).
export async function projeAdSirasi(db: Db, tur: sorgular.AramaTuru): Promise<number[]> {
  const projeler = [...(await projeBilgileri(db, (await sorgular.aramaAdaylari(db, tur)).projeler)).values()];
  return projeler.sort((a, b) => turkceKarsilastir(a.ad, b.ad) || turkceKarsilastir(a.kod, b.kod)).map((p) => p.id);
}

// Aramaya uyan kimlikler; null: arama yok, süzülmez.
export const eslesenSiparisler = (db: Db, ara: string | undefined): Promise<number[] | null> => eslesenler(db, 'siparis', ara);
export const eslesenTeklifler = (db: Db, ara: string | undefined): Promise<number[] | null> => eslesenler(db, 'teklif', ara);

// Sipariş no'su, müşteri sipariş no'su ya da müşterisi aramaya uyan siparişlerin satırları; ürün ve proje adı aranmaz (satırın kendisi
// uymadan bütün siparişin satırları gelirdi).
export async function siparisiUyanSatirlar(db: Db, ara: string): Promise<number[]> {
  const aranan = aramaMetni(ara);
  if (aranan === null) return [];
  const firmalar = await firmaOzetleri(db, (await sorgular.aramaAdaylari(db, 'siparis')).firmalar);
  const siparisler = await sorgular.aramayaUyanlar(db, 'siparis', {
    desen: icindeDeseni(aranan), projeler: [], malzemeler: [], firmalar: [...firmalar].filter(([, f]) => aramaEslesir(aranan, f.kod, f.ad)).map(([id]) => id),
  });
  return (await sorgular.siparislerinKalemleri(db, siparisler)).map((k) => k.id);
}

// Henüz sipariş ya da teklif olmamış Logo belgesi aynı kuralla aranır; CORE'da bağlı firmanın adı da listede göründüğü için aranır.
export function eslesenBelgeler(belgeler: readonly LogoBekleyenBelge[], ara: string | undefined): LogoBekleyenBelge[] {
  const aranan = aramaMetni(ara);
  if (aranan === null) return [...belgeler];
  return belgeler.filter((b) => [b.no, b.logoNo, b.musteriSiparisNo, b.coreFirma?.ad].some((m) => aramaEslesir(aranan, m))
    || aramaEslesir(aranan, b.cariKodu, b.cariAdi) || b.kalemler.some((k) => aramaEslesir(aranan, k.kod, k.ad)));
}
