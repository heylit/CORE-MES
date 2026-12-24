import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import * as s from './sorgular.ts';

// 4445: onaya giden plan taslağı canlıya alabilenlere görevdir; kararda (canlıya alma, geri gönderme), onaydan çekmede ve kardeş taslak
// canlıya alınıp kapanınca herkeste kapanır. Sonuç taslağı onaya gönderene gider; kararı veren kendisi almaz. Başlıkta taslak adı yoktur:
// ad serbest metindir, e-postaya (kayıt no) girmemeli (ADR 0015 md 6); ad uygulama içi metindedir.
const YOL = '/plan';
const kaynak = (id: number): string => String(id);

export async function onayBekliyorBildir(db: Db, id: number, ad: string, gonderenId: number): Promise<void> {
  await bildirimGonder(db, { tur: 'plan.taslak-onay-bekliyor', kayitNo: null, baslik: 'Onay bekleyen plan taslağı', metin: ad, yol: YOL, kaynakKimlik: kaynak(id), haric: gonderenId });
}

export async function onayBekliyorKapat(db: Db, id: number, kisiId: number, sonuc: 'onaylandi' | 'reddedildi' | 'geri-cekildi'): Promise<void> {
  await bildirimKapat(db, { tur: 'plan.taslak-onay-bekliyor', kaynakKimlik: kaynak(id), karar: { sonuc, kisiId } });
}

// Gönderen onay kaydından okunur; onaya hiç gitmemiş taslakta (sahip doğrudan canlıya alır) kimse yoktur, sonuç yazılmaz.
export async function onaySonucuBildir(db: Db, id: number, ad: string, sonuc: 'onaylandi' | 'geri-gonderildi', kararVeren: number): Promise<void> {
  await onayBekliyorKapat(db, id, kararVeren, sonuc === 'onaylandi' ? 'onaylandi' : 'reddedildi');
  const son = (await s.sonOnaylar(db, [id]))[0];
  if (son === undefined || son.gonderenKisiId === kararVeren) return;
  await bildirimGonder(db, {
    tur: sonuc === 'onaylandi' ? 'plan.taslak-onaylandi' : 'plan.taslak-geri-gonderildi',
    kayitNo: null, baslik: sonuc === 'onaylandi' ? 'Plan taslağın canlıya alındı' : 'Plan taslağın geri gönderildi', metin: ad, yol: YOL,
    // Her gönderim turu kendi sonucunu yazar: okunmamış eski sonuç yenisini yutmasın.
    kaynakKimlik: `${kaynak(id)}:${sonuc}:${son.gonderme}`, kisiler: [son.gonderenKisiId], haric: kararVeren,
  });
}
