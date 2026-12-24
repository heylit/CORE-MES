import type { Db } from '#cekirdek/db.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import * as sorgular from './sorgular.ts';

const OKUMA = { 'proje-bitis': sorgular.takvimProjeleri, 'kilometre-tasi': sorgular.takvimTaslari } as const;

// TAK-1 (4872 madde 29 a): kapanan projenin taşı da kapanmış sayılır; yoksa Takvim'de sonsuza dek gecikmiş görünürdü.
export async function projeTakvimKayitlari(db: Db, kaynak: keyof typeof OKUMA, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const satirlar = await OKUMA[kaynak](db, baslangic, bitis);
  const firmalar = await firmaAdlari(db, satirlar.flatMap((s) => (s.firma_id === null ? [] : [s.firma_id])));
  return satirlar.map((s) => ({
    kaynak, kimlik: s.tas_id === null ? String(s.proje_id) : `${String(s.proje_id)}-${String(s.tas_id)}`, tarih: s.tarih, no: s.kod,
    baslik: s.tas_ad === null ? s.ad : `${s.tas_ad} · ${s.ad}`, ilgili: s.firma_id === null ? null : firmalar.get(s.firma_id) ?? null,
    durum: s.bitti ? 'Tamamlandı' : s.tas_id === null ? 'Aktif' : 'Bekliyor', bitti: s.bitti,
  }));
}
