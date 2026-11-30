import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { RfqToplantilariCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { RFQ_YOK } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4001-7: RFQ sayfası RFQ'ya bağlı toplantıları listeler. Toplantılar bu modülü ithal eder (RFQ konu özeti); bu modül onları
// ithal etseydi modüller döngüye girerdi (ADR 0006). Karşılık kablolama.ts'te kaydedilir; toplantı modülü kişinin görebildiğini döner.
export type RfqToplantiCozucusu = (db: Db, k: Kullanici, rfqId: number) => Promise<RfqToplantilariCevabi['toplantilar']>;

let cozucu: RfqToplantiCozucusu | null = null;
export function rfqToplantiCozucusuKaydet(c: RfqToplantiCozucusu | null): void { cozucu = c; }

// Uç RFQ okuma kapısının arkasındadır (Risk 2 3904-3 N1). Kayıtsızsa (toplantı modülü yüklenmemiş) liste boştur: okuma yolu.
export async function rfqToplantilari(db: Db, k: Kullanici, rfqId: number): Promise<RfqToplantilariCevabi> {
  if ((await sorgular.rfqGetir(db, rfqId)) === null) throw bulunamadi(RFQ_YOK);
  return { toplantilar: cozucu === null ? [] : await cozucu(db, k, rfqId) };
}
