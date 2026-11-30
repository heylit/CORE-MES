import type { Db } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import * as sorgular from '../sorgular.ts';
import type { TalimatKunyesi } from '../sorgular.ts';

// Talimat okuma defteri (3968 a): iş emri başına bir kez, işi başlatan kişi onaylar; talimat yeni sürüme geçerse yeniden sorulur.
// Künye uretim_emirleri'nin iş emrine sabitlediği talimattır (isEmriTalimatKunyesi); çağıran verir. Yetki denetlemez, çağıran korur.

export type { TalimatKunyesi };

export async function talimatOkunduYaz(db: Db, kisiId: number, g: { isEmriId: number; talimat: TalimatKunyesi }): Promise<void> {
  const id = (await sorgular.talimatKimlikleri(db, [{ ...g.talimat, anahtar: 0 }])).get(0);
  if (id === undefined) throw gecersiz('İş emrinin talimat sürümü rotada bulunamadı.');
  await sorgular.talimatOkumasiYaz(db, id, g.isEmriId, kisiId);
}

// Bu iş emrinde talimat (bu sürümüyle) henüz kimse tarafından okunmadıysa true: kapı iş emri başınadır, Hazırlık sütunuyla aynı ölçü
// (3968 a). Talimatı çözülemeyen künye okunmuş sayılmaz (başlatma kapısı açılmaz).
export async function talimatOkunmamisMi(db: Db, isEmriId: number, talimat: TalimatKunyesi): Promise<boolean> {
  const id = (await sorgular.talimatKimlikleri(db, [{ ...talimat, anahtar: 0 }])).get(0);
  return id === undefined ? true : !(await sorgular.talimatOkunduMu(db, id, isEmriId));
}

// Üretim Hazırlık sütunu: iş emri başına ilk okuma (kişi, an). Talimatı olmayan (null) iş emri haritada yoktur ("gerekmez").
export async function talimatOkumaDurumlari(db: Db, isler: readonly { isEmriId: number; talimat: TalimatKunyesi | null }[]):
  Promise<Map<number, { tamam: boolean; kisiId: number | null; an: string | null }>> {
  const talimatli = isler.flatMap((x) => (x.talimat === null ? [] : [{ ...x.talimat, anahtar: x.isEmriId }]));
  const kimlik = await sorgular.talimatKimlikleri(db, talimatli);
  const okumalar = await sorgular.talimatOkumalari(db, talimatli.flatMap((x) => {
    const t = kimlik.get(x.anahtar);
    return t === undefined ? [] : [{ isEmriId: x.anahtar, talimatId: t }];
  }));
  const ilk = new Map(okumalar.map((o) => [o.isEmriId, o]));
  return new Map(talimatli.map((x) => {
    const o = ilk.get(x.anahtar);
    return [x.anahtar, o === undefined ? { tamam: false, kisiId: null, an: null } : { tamam: true, kisiId: o.kisiId, an: o.an }];
  }));
}
