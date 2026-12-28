import type { DunyaAdi } from './diziler.ts';
import type { Tetik } from './kopya.ts';

// Denetçinin sınavı (T32): koda bilerek konan 31 hata. Hepsi sınavdan önce yazılmıştır; yakalanmayan silinmez, adıyla raporlanır.
// Yalnız atılacak bir çalışma ağacında uygulanır, hiçbir dala itilmez (`sinav.ts`).
export interface Bozma {
  no: string;
  // Kırmızı vermesi beklenen kural. Başka kuralın kırmızısı bu bozmayı yakalamış sayılmaz.
  kural: string;
  ne: string;
  dosya: string;
  // Dosyada bu metinden sonraki ilk `bul`; ikisi de yoksa bozma eskimiştir ve denenmedi yazılır.
  sonra: string;
  bul: string;
  yerine: string;
  // Hangi zorlama yakalamalı: rastgele diziler ya da kesinti deneyleri.
  yol: 'dizi' | 'kesinti';
  // Denendiği özel fabrika (`dunyalar.ts`); yoksa üretim.
  dunya?: DunyaAdi;
  // Ürünün kendi veritabanı bekçisi bu bozmayı komutu reddederek durdurur; denetçi sınanabilsin diye kopyada bekçi kapatılır.
  kapaliTetikler?: readonly Tetik[];
}

const BEKCI: readonly Tetik[] = [{ tablo: 'stok_bakiye', ad: 'stok_bakiye_defter_esit' }, { tablo: 'stok_hareketi', ad: 'stok_hareketi_defter_esit' }];
const SERVIS = 'sunucu/moduller/stok/servis';
const DIS = 'sunucu/moduller/stok/servis/dis-akis.ts';
const EKSI = 'sunucu/moduller/stok/servis/eksi-kapat.ts';
const HAREKET = 'sunucu/moduller/stok/servis/hareket.ts';
const BAKIYE = 'sunucu/moduller/stok/sorgular/bakiye/sorgular.ts';

export const BOZMALAR: readonly Bozma[] = [
  { no: 'B01', kural: 'K2', yol: 'dizi', kapaliTetikler: BEKCI, dosya: `${SERVIS}/teslim-komutlari.ts`, ne: 'Teslim alınan parça hedefe bir eksik yazılır', sonra: 'export async function teslimiKapat', bul: 'kaliteDurumu: q, fark: binde(miktar), ilkGiris', yerine: 'kaliteDurumu: q, fark: binde(miktar) - 1000n, ilkGiris' },
  { no: 'B02', kural: 'K2', yol: 'dizi', kapaliTetikler: BEKCI, dosya: `${SERVIS}/rezerve.ts`, ne: 'Sayılan parça ham hâlinden düşmez', sonra: 'async function statuTasi(', bul: 'kaliteDurumu: kq, fark: -d.miktar }', yerine: 'kaliteDurumu: kq, fark: 0n }' },
  { no: 'B03', kural: 'K3', yol: 'dizi', dosya: `${SERVIS}/hurda-yansimasi.ts`, ne: 'Hurda sayılan parça stoktan düşmez', sonra: 'export async function hurdaSayimiYansit(', bul: 'if (fark === 0n) return yok;', yerine: 'if (fark >= 0n) return yok;' },
  { no: 'B04', kural: 'K2', yol: 'dizi', kapaliTetikler: BEKCI, dosya: DIS, ne: 'Firmaya giden parça firmanın stoğuna yazılmaz', sonra: 'async function yariParcayiTasi(', bul: 'kaliteDurumu: hedefKalite, fark: tasinan,', yerine: 'kaliteDurumu: hedefKalite, fark: 0n,' },
  { no: 'B05', kural: 'K4', yol: 'dizi', dosya: 'sunucu/moduller/stok/kurallar/adim-plani.ts', ne: 'Parça başına hammadde yarım hesaplanır', sonra: 'export function adetMiktari(', bul: 'return tavan(o + adetBinde) - tavan(o);', yerine: 'return (tavan(o + adetBinde) - tavan(o)) / 2n;' },
  { no: 'B06', kural: 'K16', yol: 'dizi', dosya: HAREKET, ne: 'Geri alınan hareket parçayı eski adımına döndürmez', sonra: 'export async function tersCevir(', bul: 'const ks = h.hedefStatuId, hs = h.kaynakStatuId;', yerine: 'const ks = h.hedefStatuId, hs = h.hedefStatuId;' },
  { no: 'B07', kural: 'K5', yol: 'dizi', dosya: `${SERVIS}/hurda-yansimasi.ts`, ne: 'Hurdanın yarısı istasyonda kalır', sonra: 'async function hurdaHmDus(', bul: 'let kalan = miktar;', yerine: 'let kalan = miktar / 2n;' },
  { no: 'B08', kural: 'K1', yol: 'dizi', dosya: `${SERVIS}/teslim-komutlari.ts`, ne: 'Teslim gelince emrin eksisi kapanmaz (4748)', sonra: 'export async function teslimiKapat', bul: 'if (eksi !== null) await eksiyiKapat(', yerine: 'if (eksi !== null && t.no === \'\') await eksiyiKapat(' },
  { no: 'B09', kural: 'K1', yol: 'dizi', dosya: EKSI, ne: 'Kapanan eksi yine lotsuz yazılır', sonra: 'async function cikisiLotla(', bul: '[[lotla, t.partiId],', yerine: '[[lotla, null],' },
  { no: 'B10', kural: 'K8', yol: 'dizi', dosya: DIS, ne: 'Depodan sevk kaleminden bir eksik çıkar', sonra: 'async function urunDepoCikisi(', bul: 'sevkSeciminiYaz(db, kisiId, secim, {', yerine: 'sevkSeciminiYaz(db, kisiId, secim.map((b, i) => (i === 0 && b.alinan > 1000n ? { ...b, alinan: b.alinan - 1000n } : b)), {' },
  { no: 'B11', kural: 'K14', yol: 'dizi', dosya: `${SERVIS}/emir-kapanisi.ts`, ne: 'Biten emrin malzeme isteği açık kalır', sonra: 'async function emrinIstekleriniKapat(', bul: 'if (istekListeEngeli(i) !== null ||', yerine: 'if (i.id > 0 || istekListeEngeli(i) !== null ||' },
  { no: 'B12', kural: 'K6', yol: 'dizi', dosya: `${SERVIS}/rezerve.ts`, ne: 'Başka emre ayrılan parça gönderilebilir', sonra: 'export async function rezerveyiAsmasin(', bul: 'await sorgular.rezerveKilidi(db, malzemeId);', yerine: 'if (miktar > 0n) return;' },
  { no: 'B13', kural: 'K6', yol: 'dizi', dosya: `${SERVIS}/girdi-secimi.ts`, ne: 'Sayım, ortak istasyonda başka emrin parçasını da düşer (4719)', sonra: 'async function emrinAdaylari(', bul: 'const dusen = (', yerine: 'if (statuId !== undefined) return [...satirlar];\n  const dusen = (' },
  { no: 'B14', kural: 'K15', yol: 'dizi', kapaliTetikler: BEKCI, dosya: `${SERVIS}/teslim-komutlari.ts`, ne: 'Karar bekleyen parça taşınınca serbest olur', sonra: 'export async function teslimiKapat', bul: 'kaynakKaliteDurumu: q, hedefKaliteDurumu: q,', yerine: "kaynakKaliteDurumu: q, hedefKaliteDurumu: 'serbest'," },
  { no: 'B15', kural: 'K13', yol: 'dizi', dosya: 'sunucu/moduller/stok/servis/giris.ts', ne: 'Mal kabul belgesine stoğa girenden bir fazla yazılır', sonra: 'const teslim = siparisSatirId === null ? null', bul: 'sira: i + 1, malzemeId, miktar, partiId: parti', yerine: 'sira: i + 1, malzemeId, miktar: bindenMetin(binde(miktar) + 1000n), partiId: parti' },
  { no: 'B16', kural: 'K7', yol: 'dizi', dosya: DIS, ne: 'Firmaya gönderilenin yarısı taşınır (4757)', sonra: 'async function yariParcayiTasi(', bul: 'let kalan = d.miktar;', yerine: 'let kalan = d.miktar / 2n;' },
  { no: 'B17', kural: 'K7', yol: 'dizi', dosya: DIS, ne: 'Fason gidişi düzeltilince stok firmada kalır', sonra: 'export async function fasonGidisiDuzeltildiYansit(', bul: 'if (miktar <= 0n) return;', yerine: 'if (miktar >= 0n) return;' },
  { no: 'B18', kural: 'K7', yol: 'dizi', dosya: DIS, ne: 'Firmaya giden parça emre bağlanmaz', sonra: 'async function yariParcayiTasi(', bul: 'hedefKaliteDurumu: hedefKalite, uretimEmriId: d.uretimEmriId,', yerine: 'hedefKaliteDurumu: hedefKalite, uretimEmriId: null,' },
  { no: 'B19', kural: 'TEKRAR', yol: 'kesinti', dosya: 'sunucu/moduller/istek-kimligi/sorgular.ts', ne: 'Aynı istek ikinci kez gelince yeniden uygulanır', sonra: 'export async function anahtarEkle(', bul: 'return satir !== null;', yerine: 'return satir !== undefined;' },
  { no: 'B20', kural: 'K2', yol: 'kesinti', kapaliTetikler: BEKCI, dosya: BAKIYE, ne: 'Stok satırı kilitlenmeden okunur; aynı anda iki sayımdan biri kaybolur', sonra: 'export const bakiyeKilitle =', bul: 'AND b.kalite_durumu = $5 FOR UPDATE OF b`', yerine: 'AND b.kalite_durumu = $5`' },
  { no: 'B21', kural: 'K8', yol: 'dizi', dunya: 'sevk', dosya: 'sunucu/moduller/siparisler/siparis-adedi-kurallar.ts', ne: 'Sipariş adedi sevk edilenin altına indirilebilir (SIP-79)', sonra: 'export function sevkAltReddi(', bul: 'if (d.yeni >= cikan) return null;', yerine: 'if (d.yeni >= 0) return null;' },
  { no: 'B22', kural: 'K8', yol: 'dizi', dunya: 'sevk', dosya: DIS, ne: 'Depo çıkışı geri alınınca ilk parti stoğa dönmez', sonra: 'export async function depoCikisiniGeriAlYap(', bul: 'depoCikisAciklamasi(kalemId, emir.emirNo), RED_EKI))', yerine: 'depoCikisAciklamasi(kalemId, emir.emirNo), RED_EKI).then((l) => l.slice(1)))' },
  { no: 'B23', kural: 'K20', yol: 'dizi', dunya: 'alis', dosya: 'sunucu/moduller/satin-alma/servis.ts', ne: 'Tedarikçiye iade edilen mal siparişten düşmez (4829)', sonra: 'export async function iadeHazirla(', bul: 'yaz: dusum === null ? null :', yerine: 'yaz: dusum !== undefined ? null :' },
  { no: 'B24', kural: 'K20', yol: 'dizi', dunya: 'alis', dosya: 'sunucu/moduller/stok/servis/giris.ts', ne: 'Reddedilen malın yarısı karantinada kalır', sonra: 'export async function redCikisi(', bul: 'let kalan = binde(g.miktar);', yerine: 'let kalan = binde(g.miktar) / 2n;' },
  { no: 'B25', kural: 'K20', yol: 'dizi', dunya: 'alis', dosya: 'sunucu/moduller/stok/servis/giris.ts', ne: 'Siparişten fazla gelen mal sorulmadan alınır (4820)', sonra: 'async function kabulAsiminiDenetle(', bul: 'if (teslimler.length === 0) return [];', yerine: 'if (teslimler.length >= 0) return [];' },
  { no: 'B26', kural: 'K20', yol: 'dizi', dunya: 'alis', dosya: 'sunucu/moduller/satin-alma/servis.ts', ne: 'Düzeltilen kabulün eski teslimi siparişte kalır', sonra: 'export async function teslimleriGeriAl(', bul: 'miktar: ters(n.net), stokMiktar:', yerine: 'miktar: n.net, stokMiktar:' },
  { no: 'B27', kural: 'K19', yol: 'dizi', dunya: 'plan', dosya: 'sunucu/moduller/plan/kurallar.ts', ne: 'Planda üst üste binen iki iş çakışma sayılmaz (PL-01)', sonra: 'export const cakisirMi =', bul: 'a.baslangic < b.bitis && b.baslangic < a.bitis;', yerine: 'a.bitis < a.baslangic && b.bitis < b.baslangic;' },
  { no: 'B28', kural: 'K21', yol: 'dizi', dunya: 'finans', dosya: 'sunucu/moduller/finans/servis.ts', ne: 'Kasadan içindekinden fazla para çıkar', sonra: 'async function kasaEksiyeDusmez(', bul: 'if (hata) throw gecersiz(hata);', yerine: 'if (hata && h === null) throw gecersiz(hata);' },
  { no: 'B29', kural: 'K21', yol: 'dizi', dunya: 'finans', dosya: 'sunucu/moduller/finans/servis.ts', ne: 'Karşılıksız çekin tahsilatı iptal edilmez (FNS-25)', sonra: "case 'karsiliksiz':", bul: 'for (const o of odemeler) await', yerine: "for (const o of odemeler) if (o.yontem === 'ciro') await" },
  { no: 'B30', kural: 'K21', yol: 'dizi', dunya: 'finans', dosya: 'sunucu/moduller/finans/servis.ts', ne: 'Aynı güne bölünen ödeme ikinci kişinin onayından kaçar (3673)', sonra: 'async function gunToplami(', bul: 'await sorgular.gununOdemeleri(db, firmaId, tarih)', yerine: '[]' },
  { no: 'B31', kural: 'K21', yol: 'kesinti', dunya: 'finans', dosya: 'sunucu/moduller/finans/servis.ts', ne: 'Aynı anda girilen iki ödeme birbirini görmeden onay sınırını aşar', sonra: 'async function firmaGunuKilitle(', bul: 'if (firmaId === null) return;', yerine: 'if (firmaId === null || gunler.length > 0) return;' },
  { no: 'B32', kural: 'K22', yol: 'dizi', dunya: 'depo', dosya: 'sunucu/moduller/stok/servis/teslim.ts', ne: 'İstasyonun eksik aldığı isteğin kalanı açılmaz', sonra: 'export async function kalaniAc(', bul: 'if (miktar === null ||', yerine: 'if (miktar !== null ||' },
  { no: 'B33', kural: 'K22', yol: 'dizi', dunya: 'depo', dosya: 'sunucu/moduller/stok/kurallar/teslim.ts', ne: 'Tamamı yoldaki istek ikinci kez gönderilir (4746)', sonra: 'export function istekliTeslimEngeli(', bul: 'teslim.kalan <= 0n', yerine: 'teslim.kalan <= -1000000n' },
  { no: 'B34', kural: 'K22', yol: 'dizi', dunya: 'depo', dosya: `${SERVIS}/teslim-komutlari.ts`, ne: 'Malı alınan istek depocunun listesinde açık kalır', sonra: 'async function istegiTeslimlerleKapat(', bul: 'if (binde(t.yolda) > 0n ||', yerine: 'if (binde(t.yolda) >= 0n ||' },
  { no: 'B35', kural: 'K22', yol: 'kesinti', dunya: 'depo', dosya: `${SERVIS}/teslim-komutlari.ts`, ne: 'İstek kilitlenmez; aynı anda iki depocu aynı isteği gönderir (STK-H3)', sonra: '// İstek kilitlenir: aynı isteğe', bul: 'istekBul(db, istekId, true)', yerine: 'istekBul(db, istekId)' },
];

// Bozulmuş metin; yer bulunamazsa null (kod değişmiş, bozma eskimiş).
export function bozulmus(metin: string, b: Pick<Bozma, 'sonra' | 'bul' | 'yerine'>): string | null {
  const bas = metin.indexOf(b.sonra);
  const yer = bas < 0 ? -1 : metin.indexOf(b.bul, bas);
  return yer < 0 ? null : metin.slice(0, yer) + b.yerine + metin.slice(yer + b.bul.length);
}
