import type { Db } from '#cekirdek/db.ts';
import type { LogoSecimListeleriCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { kurGunu } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4172-2: formlardaki seçim listeleri ve günün kurları aynadan; Logo'ya istek atılmaz. Ayna boşsa liste boştur (uydurulmaz).
export async function secimListeleri(db: Db, tarih: string | null, simdi: Date): Promise<LogoSecimListeleriCevabi> {
  const kurlar = await s.sonKurlar(db, tarih ?? kurGunu(simdi));
  return {
    odemePlanlari: await s.kullanimdakiOdemePlanlari(db),
    masrafMerkezleri: await s.kullanimdakiMasrafMerkezleri(db),
    projeler: await s.kullanimdakiProjeler(db),
    dovizler: await s.kullanimdakiDovizler(db),
    kurlar: kurlar.map((k) => ({ dovizTuru: k.dovizTuru, kod: k.kod, tarih: k.tarih, kurlar: [k.kur1, k.kur2, k.kur3, k.kur4] })),
    okumalar: await s.okumaOzeti(db),
  };
}
