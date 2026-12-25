import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat } from '../../bildirim/disari.ts';
import type { RevizyonSatiri } from '../sorgular.ts';
import { urunOzetleri } from './ortak.ts';

// 4445: onaya giden rota revizyonu onaylayabilenlere görevdir (gönderen hariç); onay ya da geri göndermeyle herkeste kapanır. Sonuç
// revizyonu onaya gönderene gider, kararı veren kendisi almaz; onayla birlikte ya da sonra yürürlüğe alma ikinci sonuç yazmaz. Stok kodu
// ve ad yalnız uygulama içi metindedir: başlık sabittir, e-postaya kayıt no olarak girmez (ADR 0015 md 6). Geri gönderme nedeni girmez.
const YOL = '/rota/operasyonlar';
const BEKLIYOR = 'rota.revizyon-onay-bekliyor';

async function metin(db: Db, r: RevizyonSatiri): Promise<string> {
  const u = (await urunOzetleri(db, [r.malzemeId])).get(r.malzemeId);
  return u === undefined ? `Rev ${r.harf}` : `${u.stokKodu} ${u.ad} · Rev ${r.harf}`;
}

export async function onayBekliyorBildir(db: Db, r: RevizyonSatiri, gonderenId: number): Promise<void> {
  await bildirimGonder(db, {
    tur: BEKLIYOR, kayitNo: null, baslik: 'Onay bekleyen rota revizyonu', metin: await metin(db, r), yol: YOL, kaynakKimlik: String(r.id), haric: gonderenId,
  });
}

// r komuttan önce okunmuş satırdır: gönderen ve gönderme anı geri göndermede silinse de elde kalır.
export async function onaySonucuBildir(db: Db, r: RevizyonSatiri, sonuc: 'onaylandi' | 'geri-gonderildi', kararVeren: number): Promise<void> {
  await bildirimKapat(db, { tur: BEKLIYOR, kaynakKimlik: String(r.id), karar: { sonuc: sonuc === 'onaylandi' ? 'onaylandi' : 'reddedildi', kisiId: kararVeren } });
  if (r.gonderenKisiId === null || r.gonderenKisiId === kararVeren) return;
  await bildirimGonder(db, {
    tur: sonuc === 'onaylandi' ? 'rota.revizyon-onaylandi' : 'rota.revizyon-geri-gonderildi',
    kayitNo: null, baslik: sonuc === 'onaylandi' ? 'Rota revizyonun onaylandı' : 'Rota revizyonun geri gönderildi', metin: await metin(db, r), yol: YOL,
    // Her gönderim turu kendi sonucunu yazar: okunmamış eski sonuç yenisini yutmasın.
    kaynakKimlik: `${String(r.id)}:${sonuc}:${r.gonderme ?? ''}`, kisiler: [r.gonderenKisiId], haric: kararVeren,
  });
}
