import { acikNumuneIstekleri as arkonAcikNumuneIstekleri, adimKapilari as arkonAdimKapilari, yenidenIlkParcaAnlari as arkonYenidenIlkParcaAnlari } from '../moduller/arkon/disari.ts';
import { kontrolPlaniKapisi as degisiklikKontrolPlaniKapisi, malzemeninDegisiklikleri } from '../moduller/degisiklik-yonetimi/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import {
  parcaDosyasi as prosesParcaDosyasi, parcaninPfmeaYayinlari as prosesPfmeaYayinlari, pfmeaKontrolKaynagi as prosesPfmeaKontrolKaynagi,
} from '../moduller/proses/disari.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

// `kalite-merkezi` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function kaliteMerkeziBaglari(): Bag[] {
  return [
    bag('arkon periyodik numune kapısı -> kalite ilk parça kararı', kaliteMerkezi.adimKapilariCozucusuKaydet, arkonAdimKapilari),
    bag('arkon yeniden ilk parça isteği -> kalite ilk parça raporu', kaliteMerkezi.yenidenIlkParcaCozucusuKaydet, arkonYenidenIlkParcaAnlari),
    bag('arkon açık numune istekleri -> kalite ölçüm işleri', kaliteMerkezi.acikIstekCozucusuKaydet, arkonAcikNumuneIstekleri),
    bag('değişiklik ECO kapısı -> kontrol planı yayını', kaliteMerkezi.kontrolPlaniKapisiKaydet, degisiklikKontrolPlaniKapisi),
    bag('proses PFMEA -> kalite kontrol planı', kaliteMerkezi.pfmeaKaynagiCozucusu, prosesPfmeaKontrolKaynagi),
    bag('proses parça dosyası -> kalite PPAP dosyası', kaliteMerkezi.ppapProsesCozucusuKaydet, prosesParcaDosyasi),
    bag('proses PFMEA yayınları -> kalite PPAP dosyası', kaliteMerkezi.ppapPfmeaCozucusuKaydet, prosesPfmeaYayinlari),
    bag('değişiklik kayıtları -> kalite PPAP öğe 2', kaliteMerkezi.ppapDegisiklikCozucusuKaydet, malzemeninDegisiklikleri),
  ];
}
