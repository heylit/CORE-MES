import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, yetkiYok } from '#cekirdek/hata.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { CizimKopyasiCevabi } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kisininSecebildigiCizimler } from '../belge-merkezi/disari.ts';
import { toplantiKlasorunaDosyaEkle } from '../ortak-dosyalar/disari.ts';
import { CIZIM_KAYNAK_YOK, CIZIM_YOK, KOPYA_ACIK, kopyaDosyaAdi, kopyaKaydi, kopyaYazilirMi } from './kurallar.ts';
import { kilitli } from './servis.ts';
import * as s from './sorgular.ts';

// İçerik çağıranın yüklediği PDF'tir (ozet; Ortak Dosyalar dosya modülünden denetler). Klasör düzeyine takılmaz: yetki bu ucun
// toplantilar.yaz ve çizim okuma işlemidir (formlar 4102-5 kalıbı).
export async function cizimKopyasiYaz(
  db: Db, k: Kullanici, id: number, cizimId: number, ozet: string, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<CizimKopyasiCevabi> {
  const t = await kilitli(db, k, id);
  if ((await kisininSecebildigiCizimler(db, k, null)) === null) throw yetkiYok(CIZIM_KAYNAK_YOK);
  if (!kopyaYazilirMi(t.durum)) throw cakisma(KOPYA_ACIK);
  const cizimler = await s.cizimler(db, id);
  const c = cizimler.find((x) => x.id === cizimId);
  if (c === undefined) throw bulunamadi(CIZIM_YOK);
  const gun = tesisGunu(new Date(t.baslangic));
  const dosyaAdi = kopyaDosyaAdi({ gun, baslik: t.baslik }, c, cizimler);
  const r = await toplantiKlasorunaDosyaEkle(db, k, { toplantiId: id, tarih: gun, baslik: t.baslik, kayit: kopyaKaydi(await s.ilgililer(db, id)) }, { ad: dosyaAdi, ozet }, denetimEki);
  await s.cizimKopyasiEkle(db, id, cizimId, { ...r, dosyaAdi }, k.id);
  return { cizimId, klasorId: r.klasorId, dosyaAdi, surumSirasi: r.surumSirasi };
}
