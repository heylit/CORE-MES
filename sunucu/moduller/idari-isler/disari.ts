import type { Db } from '#cekirdek/db.ts';
import type { AracUyarisi, DemirbasTuru } from '#paylasilan/sozlesme/idari-isler.ts';
import { aracEngeli, aracUyarilari, demirbasNo, type AracEngeli } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

export interface AcikZimmet {
  demirbasId: number;
  demirbasNo: string;
  tur: DemirbasTuru;
  markaModel: string | null;
  seriNo: string | null;
  verilis: string | null;
}

// 244 a (İK işten çıkış uyarısı IK-74 ve kişi sayfası): kişilerin iade edilmemiş zimmetleri, kisi.id ile. Zimmeti olmayan kişi haritada
// yoktur. Kişiye bağlanmamış (İK'dan kişisiz taşınmış) zimmet burada görünmez; İdari İşler ekranında "kişiye bağlanmamış" uyarısıyla
// bağlanır. Yetki ve kapsam çağıranın ucundadır.
export async function kisilerinAcikZimmetleri(db: Db, kisiIdleri: number[]): Promise<Map<number, AcikZimmet[]>> {
  const benzersiz = [...new Set(kisiIdleri)];
  const harita = new Map<number, AcikZimmet[]>();
  if (benzersiz.length === 0) return harita;
  for (const s of await sorgular.kisilerinAcikZimmetleri(db, benzersiz)) {
    const liste = harita.get(s.kisi_id) ?? [];
    liste.push({ demirbasId: s.demirbas_id, demirbasNo: demirbasNo(s.demirbas_id), tur: s.tur, markaModel: s.marka_model, seriNo: s.seri_no, verilis: s.verilis });
    harita.set(s.kisi_id, liste);
  }
  return harita;
}
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';

export type { AracEngeli };
export interface AracUygunlugu { engel: AracEngeli | null; uyarilar: AracUyarisi[] }

// 5104: aracın verilen gün başka işe verilip verilemeyeceği. Görevin amacı, yeri ve kişisi dışarı çıkmaz. Olmayan araç haritada yoktur.
export async function aracUygunluklari(db: Db, idler: number[], gun: string, bugun: string): Promise<Map<number, AracUygunlugu>> {
  if (idler.length === 0) return new Map();
  const gorevde = new Set(await sorgular.gorevdekiAraclar(db, idler, gun, bugun));
  return new Map((await sorgular.araclariGetir(db, idler)).map((a) => [a.id, {
    engel: aracEngeli(a.durum, gorevde.has(a.id), gun, bugun),
    uyarilar: aracUyarilari({ durum: a.durum, km: a.km, sonrakiBakimKm: a.sonraki_bakim_km, muayeneTarihi: a.muayene_tarihi, sigortaTarihi: a.sigorta_tarihi }, gun),
  }]));
}

// 5104: eşleme listesi; plaka, marka ve pasifliği dışında alan verilmez.
export async function aracSecenekleri(db: Db): Promise<{ id: number; plaka: string; markaModel: string | null; pasif: boolean }[]> {
  return (await sorgular.araclariGetir(db, null)).map((a) => ({ id: a.id, plaka: a.plaka, markaModel: a.marka_model, pasif: a.durum === 'pasif' }));
}

// 5276: aracın sevkiyattaki onaylı günleri görev onaylanırken uyarılır; sevkiyat ters bağla gelir (sunucu/kablolama/idari-isler.ts).
export { sevkiyatGunuCozucusuKaydet } from './servis.ts';
