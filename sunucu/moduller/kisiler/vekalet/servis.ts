import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import type { Vekalet, VekaletlerCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { vekaletDurumu } from './kurallar.ts';
import * as s from './sorgular.ts';

const YONETICI = 'satin-alma.ayar';
const ONAY = 'satin-alma.onayla';

function vekaletCikisi(v: s.VekaletSatiri, bugun: string, iptalYetkisi: (v: s.VekaletSatiri) => boolean): Vekalet {
  const durum = vekaletDurumu({ baslangic: v.baslangic, bitis: v.bitis, iptal: v.iptalZamani !== null }, bugun);
  return {
    id: v.id, veren: { id: v.verenId, ad: v.verenAdi }, vekil: { id: v.vekilId, ad: v.vekilAdi }, baslangic: v.baslangic, bitis: v.bitis,
    aciklama: v.aciklama, durum, tanimlayanAdi: v.tanimlayanAdi, olusturma: v.olusturma,
    iptal: v.iptalZamani === null ? null : { kisiAdi: v.iptalEdenAdi ?? '', zaman: v.iptalZamani, not: v.iptalNotu },
    surum: v.surum, iptalEdebilir: (durum === 'planli' || durum === 'etkin') && iptalYetkisi(v),
  };
}

// KIS-V4/V6: yönetici bütün vekaletleri görür ve iptal eder; öteki kişi yalnız verdiği ve aldığını görür, verdiğini iptal eder.
export async function vekaletler(db: Db, k: Kullanici, bugun: string = tesisGunu(Date.now())): Promise<VekaletlerCevabi> {
  const yonetici = k.islemler.includes(YONETICI);
  const satirlar = await s.vekaletleriListele(db, yonetici ? null : k.id);
  return {
    vekaletler: satirlar.map((v) => vekaletCikisi(v, bugun, (x) => yonetici || x.verenId === k.id)),
    yeniVerebilir: yonetici || k.islemler.includes(ONAY),
    herkesAdina: yonetici,
    benId: k.id,
  };
}
