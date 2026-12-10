import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiKullanimi, MalzemeKartiKullanimOkumasi } from '#paylasilan/malzeme-karti-kullanimi.ts';
import { ROTA_OKUMA_ISLEMLERI } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import { urunOzetleri } from './ortak.ts';

// 4359: Ürün ve rotalar sayfası ürünün rotalarını açar; sayfanın veri ucu (/rota/urunler/:urunId) ROTA_OKUMA_ISLEMLERI ister.
export const kartRotaYolu = (urunId: number): string => `/recete-rota/schema?urun=${String(urunId)}`;

// Kendi rotası olan kartın revizyon, adım, OP numarası, talimat, gerçekleşen süre ve patlatma izleri o rotanın parçasıdır
// (yabancı anahtarları ürünün rotasına ya da OP numarasına bağlı; sorgular.ts malzemeKartiIzleri).
export const KENDI_ROTA_IZLERI = ['Rota revizyonu', 'Rota adımı', 'Op numarası', 'Talimat', 'Talimat taslağı', 'Gerçekleşen süre', 'Rota patlatma'];

export async function malzemeKartiKullanimi(db: Db, kartNo: number): Promise<MalzemeKartiKullanimOkumasi> {
  const k = await s.kartRotaKullanimi(db, kartNo);
  const kullanim: MalzemeKartiKullanimi[] = [];
  const kapsananIzler: string[] = [];
  if (k.rota > 0) {
    kullanim.push({ tur: 'rota', adet: k.rota, ornekler: k.rotaAdlari.map((ad) => ({ etiket: ad, yol: kartRotaYolu(kartNo) })), okumaIslemleri: ROTA_OKUMA_ISLEMLERI });
    kapsananIzler.push(...KENDI_ROTA_IZLERI);
  }
  if (k.bilesenUrun > 0) {
    const urunler = await urunOzetleri(db, k.bilesenUrunleri);
    kullanim.push({
      tur: 'ürün rotasında bileşen', adet: k.bilesenUrun, okumaIslemleri: ROTA_OKUMA_ISLEMLERI,
      ornekler: k.bilesenUrunleri.map((id) => ({ etiket: urunler.get(id)?.stokKodu ?? `#${String(id)}`, yol: kartRotaYolu(id) })),
    });
    kapsananIzler.push('Rota bileşeni');
  }
  return { kullanim, kapsananIzler };
}
