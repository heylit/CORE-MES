import { yururluktekiParcaRevizyonlari } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as etiketMerkezi from '../moduller/etiket-merkezi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import * as logo from '../moduller/logo/disari.ts';
import * as receteRota from '../moduller/recete-rota/disari.ts';
import { girmeyenBitmisler, yazilamayanSayimNedenleri } from '../moduller/smartes/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `stok` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function stokBaglari(): Bag[] {
  return [
    bag('depo çıkışı fason gidişi -> üretim emirleri', stok.fasonGidisYaziciKaydet, uretimEmirleri.fasonGidisYaz),
    bag('açık NCR partileri -> stok sevki', stok.acikNcrPartiCozucusu, kaliteMerkezi.acikNcrPartileri),
    bag('açık NCR kırmızısının lotları -> stok lot reddinin kalkması (5385)', stok.acikKaydinKirmizisiCozucusu, (db, partiler, bosalan) => kaliteMerkezi.acikKaydinKirmizisi(db, partiler, '', undefined, bosalan)),
    bag('Hurda ile kapanmış NCR kaydının saydığı kırmızı -> stok lot reddinin kalkması (5565)', stok.kapaliKaydinSaydigiCozucusu, kaliteMerkezi.kapaliKaydinSaydigi),
    bag('karantina defteri -> stok, kırmızı parçanın uygunsuzluğu (5383)', stok.karantinaSahibiCozucusu, kaliteMerkezi.karantinaSahipleri),
    bag('uygunsuzluk sürerken verilen karar -> karantina defteri (5383)', stok.karantinaDefteriYazicisi, kaliteMerkezi.karantinaDefterineYaz),
    bag('elle geri alınan çıkışın malzemesi -> lotun açık uygunsuzluğu (5488)', stok.geriDonenAyiricisi, kaliteMerkezi.geriDoneniAyir),
    bag('lot numarasıyla yazılmış uygunsuzluklar -> stok bakılacak işler (5515)', stok.lotUygunsuzluklariCozucusu, kaliteMerkezi.lotUygunsuzluklari),
    bag('müşteri iadesi -> kalite uygunsuzluğu (4892)', stok.musteriIadesiDinle, kaliteMerkezi.musteriIadesiYansit),
    bag('açık müşteri şikâyetleri -> stok iade kabulü (4892)', stok.acikSikayetCozucusu, kaliteMerkezi.acikSikayetler),
    bag('iadenin bağlandığı şikâyet -> stok mal kabul ayrıntısı (4892)', stok.iadeSikayetBagiCozucusu, kaliteMerkezi.sikayetBaglari),
    bag('kararı bekleyen müşteri iadesi -> karantinadan elle çıkış (4892)', stok.iadeKarariBekleyenCozucusu, kaliteMerkezi.iadeKarariBekleyenPartiler),
    bag('GKK özeti -> stok rafa yerleştir işi', stok.rafaGkkOzetiCozucusu, kaliteMerkezi.girisOzetleri),
    bag('adım statüsü çözücüsü -> stok', stok.adimStatusuCozucusu, receteRota.adimStatusu),
    bag('adım çıktısı çözücüsü -> stok', stok.adimCiktisiCozucusu, receteRota.adimCiktisi),
    bag('adım çözümü toplu okuması -> stok', stok.adimCozumuHazirlayicisi, receteRota.sayimCozumunuHazirla),
    bag('adım çözümü çağrı belleği -> stok', stok.adimCozumuKapsami, receteRota.sayimCozumKapsaminda),
    bag('statü listesi -> stok', stok.statuListesiCozucusu, receteRota.receteRotaStatuleri),
    bag('süreçteki malzeme -> stok karşılaştırması (4967)', stok.surecKaynagiCozucusu, receteRota.statuluKarsilastirmaKaynagi),
    bag('parça revizyonu -> stok partisi', stok.parcaRevizyonuCozucusu, yururluktekiParcaRevizyonlari),
    bag('logo durumu -> stok malzeme fişi', stok.malzemeFisiLogoCozucusu, logo.malzemeFisiLogoDurumlari),
    bag('SmartES devreye almada girilmeyen bitmiş parça -> stok üretim girişi sınırı (4760)', stok.girmeyenBitmisCozucusu, girmeyenBitmisler),
    bag('SmartES\'in yazılamayan sayımları -> stok lot takibi sayaçları (5522)', stok.yazilamayanSayimCozucusu, yazilamayanSayimNedenleri),
    bag('logo durumu -> stok devreye alma fişi (4760)', stok.devreyeLogoCozucusu, logo.devreyeFisiDurumlari),
    bag('bekleyen logo gönderimi -> stok devreye alma fişi (4760)', stok.devreyeLogoVazgecici, logo.devreyeFisiIstegindenVazgec),
    bag('logo ambar stok aynası -> stok açılış sayımı farkı (4596)', stok.acilisLogoAynaCozucusu, logo.logoAmbarStokAynasi),
    bag('etiket basımı -> stok açılış sayımı basılmamış etiket (4596 M10)', stok.acilisBasimCozucusu, etiketMerkezi.acilisBasilmisSatirlar),
    bag('etiket basımı -> stok üretim lotunun malzeme kartı basıldı mı (4706)', stok.malzemeKartiBasimCozucusu, etiketMerkezi.kartiBasilmisLotlar),
    bag('etiket basımı -> stok terminaldeki hatalı parçanın etiketi basıldı mı (5346)', stok.hataliEtiketHaliCozucusu, etiketMerkezi.hataliParcaEtiketHalleri),
  ];
}
