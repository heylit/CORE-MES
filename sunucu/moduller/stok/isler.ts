import { isTanimi } from '#cekirdek/zamanlayici.ts';
import { bakilacakIslerIsi } from './bakilacak-isler.ts';
import { geceIsKarsilastirmasi } from './gece-karsilastirma.ts';
import { lotSayaclariIsi } from './lot-sayaclari.ts';
import { parcaSahibiIsi } from './pay-gece.ts';
import { sevkiyatAlaniUyarisi } from './servis/sevkiyat-alani-uyarisi.ts';
import { tutanGeceIsi } from './tutan-gece.ts';
import { bolumDeposuIsi, geceDefterKarsilastirmasi, rafKodGecisiIsi, suresiDolanTeslimleriIptal, donenlerinEksisiniKapat } from './servis.ts';

// Yolda süresi (Soru 133): süresi dolan teslim dakikada bir iptal olur; ayar boşsa iş bir şey yapmaz.
export const isler = [
  // 5415: fason işi haritaya dokunulmadan da açılıp kapanır.
  isTanimi({ ad: 'stok-sevkiyat-alani-uyarisi', aralikMs: 60_000, calis: async (db) => { await sevkiyatAlaniUyarisi(db); } }),
  isTanimi({ ad: 'stok-yolda-suresi', aralikMs: 60_000, calis: async (db) => { await suresiDolanTeslimleriIptal(db); } }),
  isTanimi({ ad: 'stok-donen-eksi', aralikMs: 60_000, calis: async (db) => { await donenlerinEksisiniKapat(db); } }),
  // Gece defter karşılaştırması (1692 a): saatte bir bakılır, günde bir kez karşılaştırılır.
  // 3177 b: güncellemeden sonra raf gözü konumları bir kez sıra numaralı koda geçer; geçiş kaydı yazıldıktan sonra iş yalnız bakar.
  isTanimi({ ad: 'stok-raf-kod-gecisi', aralikMs: 60_000, calis: async (db) => { await rafKodGecisiIsi(db); } }),
  // 4604: deposu olmayan bölüm kalmayınca iş yalnız okur.
  isTanimi({ ad: 'stok-bolum-deposu', aralikMs: 60_000, calis: async (db) => { await bolumDeposuIsi(db); } }),
  isTanimi({ ad: 'stok-defter-karsilastirma', aralikMs: 3_600_000, calis: async (db) => { await geceDefterKarsilastirmasi(db); } }),
  // 5202: gece günü başına bir kez hesaplar; sonuç bellekte olduğundan yeniden başlayan sunucu beklemeden hesaplar.
  isTanimi({ ad: 'stok-is-karsilastirma', aralikMs: 300_000, ilkGecikmeMs: 120_000, txDisi: (vt) => geceIsKarsilastirmasi(vt) }),
  // 5515: gece günü başına bir kez; sonuç bellektedir.
  isTanimi({ ad: 'stok-bakilacak-isler', aralikMs: 300_000, ilkGecikmeMs: 180_000, txDisi: (vt) => bakilacakIslerIsi(vt) }),
  // 5522: gece günü başına bir kez; sonuç bellektedir.
  isTanimi({ ad: 'stok-lot-sayaclari', aralikMs: 300_000, ilkGecikmeMs: 240_000, txDisi: (vt) => lotSayaclariIsi(vt) }),
  // 5563: tutulan parça kaydı aynı ayarla, gece günü başına bir kez işlenir ve karşılaştırılır; sonuç tablodadır.
  isTanimi({ ad: 'stok-tutan-kaydi', aralikMs: 300_000, ilkGecikmeMs: 270_000, txDisi: (vt, gunluk) => tutanGeceIsi(vt, gunluk) }),
  // 5247: durum satırı ayardan kurulur, gece karşılaştırılır, kaydı kapalı malzemeler açılır.
  isTanimi({ ad: 'stok-parca-sahibi', aralikMs: 300_000, ilkGecikmeMs: 30_000, txDisi: (vt, gunluk) => parcaSahibiIsi(vt, gunluk) }),
];
