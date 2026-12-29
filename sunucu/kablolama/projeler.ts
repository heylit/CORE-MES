import { msaOzeti, parcaninKontrolPlaniSurumleri, parcaninSonPpapDosyasi } from '../moduller/kalite-merkezi/disari.ts';
import * as logo from '../moduller/logo/disari.ts';
import { firmaOzeti } from '../moduller/musteri-tedarikci/disari.ts';
import * as projeler from '../moduller/projeler/disari.ts';
import { projeyeBagliDosyaVarMi } from '../moduller/ortak-dosyalar/disari.ts';
import { projedeMaliyetKaydiVarMi } from '../moduller/proje-maliyet/disari.ts';
import { onRotaOzeti, parcaDosyasi as prosesParcaDosyasi, parcaninPfmeaYayinlari } from '../moduller/proses/disari.ts';
import { projeyeBagliSatinAlmaVarMi } from '../moduller/satin-alma/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import { aksiyonuGoreveEsitle, projeyeBagliToplantiVarMi } from '../moduller/toplantilar/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';
import { type Zincir, firmaBilgisi, siparisBilgisi, siparisOku, esitle } from './ortak.ts';

async function projeZinciri(db: Db, id: number): Promise<Zincir | null> {
  const p = await projeler.projeGetir(db, id);
  if (p === null) return null;
  const f = p.firmaId === null ? null : await firmaOzeti(db, p.firmaId);
  const sp = p.siparisId === null ? null : await siparisOku(db, p.siparisId);
  return { tur: 'proje', firma: f === null ? null : firmaBilgisi(f), siparis: sp === null ? null : siparisBilgisi(sp), proje: { id: p.id, kod: p.kod, ad: p.ad } };
}
const projeEsitle = esitle(projeZinciri);

// 4612 a: silinen ya da bırakılan teklif projesi emre, satın almaya, maliyet kaydına, dosyaya ya da toplantıya bağlıysa arşive gitmez.
const projeBagi = async (db: Db, projeId: number) => (
  await uretimEmirleri.projeyeBagliEmirVarMi(db, projeId) || await projeyeBagliSatinAlmaVarMi(db, projeId) || await projedeMaliyetKaydiVarMi(db, projeId)
  || await projeyeBagliDosyaVarMi(db, projeId) || await projeyeBagliToplantiVarMi(db, projeId)
);

// `projeler` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function projelerBaglari(): Bag[] {
  return [
    bag('işe ayrılmış müşteri malı -> projenin müşterisi', projeler.musteriDegisimiKorumasiKaydet, stok.musterisiDegisirken),
    bag('emir, satın alma, maliyet, dosya ve toplantı bağı -> teklif projesi arşivi', projeler.projeBagCozucusuKaydet, projeBagi),
    // 3396 Risk K-A: biten, iptal edilen ya da silinen emrin açık hazırlık görevi kademe döngüsünde iptal olur.
    bag('emir durumu -> projeler hazırlık kademesi', projeler.kapaliEmirCozucusuKaydet, uretimEmirleri.hazirligiKapananEmirler),
    // 4020 c: projeden sipariş çıkarılırken kalemlerine bağlı emir aranır.
    bag('emre bağlı sipariş kalemleri -> projeden sipariş çıkarma', projeler.siparisEmirCozucusuKaydet, uretimEmirleri.emreBagliSiparisSatirlari),
    // 3458 (dilim 2): Görevleri dağıt projeye bağlı açık emirlere hazırlık görevi açar.
    bag('proje emirleri -> projeler görev dağıtımı', projeler.hazirlikHedefCozucusuKaydet, uretimEmirleri.projeninHazirlikHedefleri),
    // 3845 dilim 2: APQP teslimatları parçanın proses halkalarından okunur.
    bag('proses parça dosyası -> projeler APQP teslimatları', projeler.apqpParcaCozucusuKaydet, prosesParcaDosyasi),
    // 4205 D5: PFMEA satırının kanıtı parçanın son PFMEA yayınıdır (revizyon ve yayın günü).
    bag('proses PFMEA yayını -> projeler APQP kanıtı', projeler.apqpPfmeaCozucusuKaydet, async (db: Db, no: number) => {
      const y = (await parcaninPfmeaYayinlari(db, no))[0];
      return y === undefined ? null : { revizyon: String(y.revizyon), tarih: y.yayin.slice(0, 10) };
    }),
    // 4205 D5b: kontrol planı satırının kanıtı parçanın son kontrol planı yayınıdır (en büyük revizyon önce gelir).
    bag('kalite kontrol planı yayını -> projeler APQP kanıtı', projeler.apqpKontrolPlaniCozucusuKaydet, async (db: Db, no: number) => {
      const y = (await parcaninKontrolPlaniSurumleri(db, no)).surumler[0];
      return y === undefined ? null : { revizyon: String(y.revizyon), tarih: y.yayin.slice(0, 10) };
    }),
    // MSA satırının kanıtı parçanın etkin MSA çalışma sayısı ve son güncelleme günüdür (MSA'nın revizyonu yoktur; metin sayıyı taşır).
    bag('kalite MSA özeti -> projeler APQP kanıtı', projeler.apqpMsaCozucusuKaydet, async (db: Db, no: number) => {
      const m = await msaOzeti(db, no);
      return m === null ? null : { revizyon: `${String(m.calisma)} çalışma`, tarih: m.son.slice(0, 10) };
    }),
    // Proses akışı satırının ön rota (EBOM) kanıtı: parçanın en son ön rotası, sürüm ve durumuyla.
    bag('proses ön rota özeti -> projeler APQP kanıtı', projeler.apqpOnRotaCozucusuKaydet, onRotaOzeti),
    // 3975-2: APQP sekmesi parçanın Kalite PPAP dosyasını gösterir.
    bag('kalite PPAP dosyası -> projeler APQP parçası', projeler.apqpPpapCozucusuKaydet, parcaninSonPpapDosyasi),
    bag('toplantı görevi bitti ya da yeniden açıldı -> toplantı aksiyonu', projeler.toplantiGoreviDinle, aksiyonuGoreveEsitle),
    bag('proje açıldı -> ortak dosyalar proje klasörü', projeler.projeAcildiDinle, (db: Db, o: { projeId: number; kisiId: number }) => projeEsitle(db, o.kisiId, o.projeId)),
    bag('proje değişti -> ortak dosyalar proje klasörü', projeler.projeDegistiDinle, (db: Db, o: { projeId: number; kisiId: number }) => projeEsitle(db, o.kisiId, o.projeId)),
    // 3315 madde 7: proje kartı kaydedilince Logo'nun reddettiği proje yeniden sıraya girer.
    bag('proje değişti -> Logo proje kartı', projeler.projeDegistiDinle, (db: Db, o: { projeId: number }) => logo.logoProjesiDegisti(db, o.projeId, new Date())),
  ];
}
