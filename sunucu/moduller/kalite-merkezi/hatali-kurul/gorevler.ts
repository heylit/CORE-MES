import type { Db } from '#cekirdek/db.ts';
import { HATALI_KARAR_ADLARI } from '#paylasilan/hatali-formu.ts';
import { HATALI_KURUL_BIRIM_ADLARI, type HataliKurulBirimi } from '#paylasilan/sozlesme/hatali-kurul-sabitleri.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import { emrinTelafileri } from '../../uretim-emirleri/disari.ts';
import { kurulBirimleri, type HataliKurulBirimDurumu } from './kurallar.ts';
import type { KurulKaydi } from './sorgular.ts';

const imzaKimligi = (kurulId: number, birim: HataliKurulBirimi): string => `${String(kurulId)}:${birim}`;
const imzaGoreviniKapat = (db: Db, kurulId: number, birim: HataliKurulBirimi): Promise<number> =>
  bildirimKapat(db, { tur: 'kalite-merkezi.kurul-imza-bekliyor', kaynakKimlik: imzaKimligi(kurulId, birim) });
export const redGoreviniKapat = (db: Db, kurulId: number): Promise<number> =>
  bildirimKapat(db, { tur: 'kalite-merkezi.kurul-ret-kabulu-bekliyor', kaynakKimlik: String(kurulId) });
export async function imzaGorevleriniKapat(db: Db, k: Pick<KurulKaydi, 'id' | 'ciddiyet'>): Promise<void> {
  for (const birim of kurulBirimleri(k.ciddiyet)) await imzaGoreviniKapat(db, k.id, birim);
}

const kararMetni = (k: KurulKaydi, h: HataliKaydiOzeti): string => `${HATALI_KARAR_ADLARI[k.karar]}: ${String(h.adet)} adet, ${k.ciddiyet}`;
const alicilar = (s: HataliKurulBirimDurumu): readonly number[] => (s.hal === 'bekliyor' ? s.yetkililer : s.hal === 'yetkilisiz' ? s.yerineImzalayanlar : []);

// Görev, imzalayabilecek kişiler değişen birimde yenilenir: imzalanan birim kapanır, sırası gelen açılır, imzalayan başka birimin de
// yetkilisiyse o birimin görevi kalanlara geçer. Değişmeyen birimin görevi olduğu gibi durur.
export async function imzaGorevleriniEsitle(
  db: Db, k: KurulKaydi, h: HataliKaydiOzeti, once: readonly HataliKurulBirimDurumu[], sonra: readonly HataliKurulBirimDurumu[],
): Promise<void> {
  for (const s of sonra) {
    const eski = once.find((x) => x.birim === s.birim);
    const kisiler = alicilar(s);
    if (eski !== undefined && eski.hal === s.hal && alicilar(eski).join() === kisiler.join()) continue;
    if (eski !== undefined && alicilar(eski).length > 0) await imzaGoreviniKapat(db, k.id, s.birim);
    if (kisiler.length === 0) continue;
    const ad = HATALI_KURUL_BIRIM_ADLARI[s.birim];
    await bildirimGonder(db, {
      tur: 'kalite-merkezi.kurul-imza-bekliyor', kayitNo: h.uretimEmri.emirNo, baslik: `${h.uretimEmri.emirNo}: ${kararMetni(k, h)}`,
      metin: s.hal === 'bekliyor' ? `${ad} imzanızı bekliyor.` : `${ad} biriminde yetkili kişi yok; birimin yerine gerekçe yazarak imzalayın.`,
      yol: `/onaylar?kurul=${String(k.id)}`, kaynakKimlik: imzaKimligi(k.id, s.birim), kisiler,
    });
  }
}

export async function redKabuluIste(db: Db, k: KurulKaydi, h: HataliKaydiOzeti, neden: string, kisiler: readonly number[]): Promise<void> {
  await bildirimGonder(db, {
    tur: 'kalite-merkezi.kurul-ret-kabulu-bekliyor', kayitNo: h.uretimEmri.emirNo, baslik: `${h.uretimEmri.emirNo}: uygulanmış karar reddedildi`,
    metin: `${kararMetni(k, h)}. Ret gerekçesi: ${neden}`, yol: `/onaylar?kurul=${String(k.id)}`, kaynakKimlik: String(k.id), kisiler,
  });
}

const kayitYolu = (h: HataliKaydiOzeti): `/${string}` => `/kalite-merkezi/hatali-parcalar?ac=${String(h.id)}`;
// Kararı yazana sonuç. Etiket sökme, kart basımı ve telafi kararın uygulandığı anda söylenir; son imzacı bunları yapmaz, yazan yapar.
export async function onayiBildir(db: Db, k: KurulKaydi, h: HataliKaydiOzeti, uyari: string | null, telafiAcar: boolean, yapan: number): Promise<void> {
  await bildirimGonder(db, {
    tur: 'kalite-merkezi.kurul-karari-onaylandi', kayitNo: h.uretimEmri.emirNo, baslik: `${h.uretimEmri.emirNo}: ${kararMetni(k, h)} onaylandı`,
    metin: ['İmzalar tamamlandı.', uyari, telafiAcar ? 'Eksik kalan adet için kayıttan telafi emri açabilirsiniz.' : null].filter((x) => x !== null).join(' '),
    yol: kayitYolu(h), kaynakKimlik: String(k.id), kisiler: [k.yazanKisiId], haric: yapan,
  });
}
export async function retiBildir(db: Db, k: KurulKaydi, h: HataliKaydiOzeti, neden: string, yapan: number): Promise<void> {
  await bildirimGonder(db, {
    tur: 'kalite-merkezi.kurul-karari-reddedildi', kayitNo: h.uretimEmri.emirNo, baslik: `${h.uretimEmri.emirNo}: ${kararMetni(k, h)} reddedildi`,
    metin: neden, yol: kayitYolu(h), kaynakKimlik: String(k.id), kisiler: [k.yazanKisiId], haric: yapan,
  });
}

export async function telafiyiBildir(db: Db, k: KurulKaydi, h: HataliKaydiOzeti): Promise<void> {
  if (k.karar !== 'hurda' && k.karar !== 'red') return;
  const acik = (await emrinTelafileri(db, h.uretimEmri.id)).filter((t) => t.durum !== 'iptal');
  if (acik.length === 0) return;
  await bildirimGonder(db, {
    tur: 'kalite-merkezi.telafili-karar-dondu', kayitNo: h.uretimEmri.emirNo, baslik: `${h.uretimEmri.emirNo}: ${HATALI_KARAR_ADLARI[k.karar].toLocaleLowerCase('tr')} kararı geri döndü`,
    metin: `Açık telafi emri: ${acik.map((t) => t.emirNo).join(', ')}. ${String(h.adet)} adet yeniden karar bekliyor.`, yol: `/uretim-emirleri/${String(h.uretimEmri.id)}`, kaynakKimlik: String(k.id),
  });
}
