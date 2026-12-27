// Yeni iş (958 a, 5104 D4): kaynağı olmayan araç işi. Yeri kayıtlı firma ya da elle yazılan adrestir; adres haritada işaretlenince
// sevkiyat noktası olur ve aynı adrese yazılmış öteki işler de o noktayı alır.
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { hizliIsGovdesi } from '#paylasilan/sevkiyat-is.ts';
import { isGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { ElleKalemGovdesi, TumIsSatiri, YerGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { firmaVarMi } from '../musteri-tedarikci/disari.ts';
import { elleKalemIhlalleri, OTOMATIK_DURAK_SURESI, yerIsaretlemeIhlali } from './kurallar.ts';
import { bekleyeniIseCevir, bekleyenleriListele, noktaEkle } from './servis.ts';
import * as sorgu from './sorgular.ts';
import { kalemSatiri, type Yazan } from './tum-isler.ts';

type Girdi = ElleKalemGovdesi & { yerMetni: string | null; kilogram: number | null };

// Dönüş günü verilirse bağlı geliş kalemi de açılır.
export async function elleKalemAc(db: Db, yazan: Yazan, g: Girdi): Promise<number[]> {
  const ihlal = elleKalemIhlalleri(g);
  if (ihlal.length) throw dogrulama(ihlal[0]!.ileti, ihlal[0]!.alan, ihlal);
  if (g.firmaId !== null) {
    const f = await firmaVarMi(db, g.firmaId);
    if (!f.aktif) throw dogrulama(f.var ? 'Firma artık pasif; başka firma seçin.' : 'Firma bulunamadı.', 'firmaId');
  }
  const noktaId = g.yerMetni === null ? null : await sorgu.adliNokta(db, g.yerMetni);
  const yerVar = noktaId !== null || (g.firmaId !== null && (await sorgu.firmaNoktalari(db, [g.firmaId])).has(g.firmaId));
  // Ağırlık işin alanıdır. Yeri bilinmeyen ya da firmanın taşıdığı kalem işe çevrilmez; ağırlığı açıklamada durur, kaybolmaz.
  const iseCevrilir = g.kilogram !== null && yerVar && g.tasima === 'biz';
  const aciklama = g.kilogram === null || iseCevrilir ? g.aciklama : `${g.aciklama} · ${String(g.kilogram).replace('.', ',')} kg`;
  const ortak = {
    kaynak: 'elle', uretimEmriId: null, fasonHareketId: null, talepId: null, firmaId: g.firmaId, yerMetni: g.yerMetni, noktaId, malzemeNo: g.malzemeNo, adet: g.adet,
    isId: null, elleTuru: g.tur, aciklama, serbest: { tasima: g.tasima, yer: 'tum-isler', kisiId: yazan.kisiId, erken: null },
  } as const;
  const ilk = (await sorgu.bekleyenEkle(db, { ...ortak, yon: g.yon, istenenTarih: g.istenenTarih }))!;
  const donus = g.donusTarihi === null ? null : (await sorgu.bekleyenEkle(db, { ...ortak, yon: 'gelis', istenenTarih: g.donusTarihi, gidisBekleyenId: ilk.id }))!;
  if (iseCevrilir) {
    const b = (await bekleyenleriListele(db)).find((x) => x.id === ilk.id)!;
    await bekleyeniIseCevir(db, ilk.id, isGovdesi.parse({ ...hizliIsGovdesi(b, g.istenenTarih)!, agirlikKilogram: g.kilogram }));
  }
  return donus === null ? [ilk.id] : [ilk.id, donus.id];
}

export async function yerIsaretle(db: Db, id: number, g: YerGovdesi): Promise<TumIsSatiri> {
  await sorgu.ayniYerdekileriKilitle(db, id);
  const k = await sorgu.bekleyenKilitle(db, id);
  if (k === null || k.kaldirildi !== null) throw bulunamadi('Kalem bulunamadı.');
  const ihlal = yerIsaretlemeIhlali(k);
  if (ihlal !== null) throw cakisma(ihlal);
  if (await sorgu.fabrikaAdiMi(db, k.yerMetni!)) throw cakisma('Yazılan ad fabrikanın adıdır, ikinci kez işaretlenmez. İşi kaldırıp adresi farklı adla yazın.');
  const noktaId = await sorgu.adliNokta(db, k.yerMetni!) ?? (await noktaEkle(db, {
    ad: k.yerMetni!, tur: 'diger', enlem: g.enlem, boylam: g.boylam, adres: null, durakSuresiDakika: OTOMATIK_DURAK_SURESI, firmaId: null, adresId: null,
  })).id;
  await sorgu.yerinNoktasiniYaz(db, k.yerMetni!, noktaId);
  return kalemSatiri(db, id);
}
