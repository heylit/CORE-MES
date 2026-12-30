import { acikNumuneIstekleri as arkonAcikNumuneIstekleri, adimTerminalHalleri as arkonAdimTerminalHalleri, adimKapilari as arkonAdimKapilari, isEmirleriPaketIletisiGonder as arkonPaketIletisi, yenidenIlkParcaAnlari as arkonYenidenIlkParcaAnlari } from '../moduller/arkon/disari.ts';
import { belgeKapisi, malzemeninDegisiklikleri } from '../moduller/degisiklik-yonetimi/disari.ts';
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
    bag('arkon adımın terminal hâli -> kalite emir sayfası', kaliteMerkezi.adimTerminalCozucusuKaydet, arkonAdimTerminalHalleri),
    bag('emre özel numune planı değişti -> arkon terminal ekranı', kaliteMerkezi.emirPlaniDegistiKaydet, arkonPaketIletisi),
    bag('değişiklik ECO kapısı -> kontrol planı yayını', kaliteMerkezi.kontrolPlaniKapisiKaydet, belgeKapisi),
    bag('proses PFMEA -> kalite kontrol planı', kaliteMerkezi.pfmeaKaynagiCozucusu, prosesPfmeaKontrolKaynagi),
    bag('proses parça dosyası -> kalite PPAP dosyası', kaliteMerkezi.ppapProsesCozucusuKaydet, prosesParcaDosyasi),
    bag('proses PFMEA yayınları -> kalite PPAP dosyası', kaliteMerkezi.ppapPfmeaCozucusuKaydet, prosesPfmeaYayinlari),
    bag('değişiklik kayıtları -> kalite PPAP öğe 2', kaliteMerkezi.ppapDegisiklikCozucusuKaydet, malzemeninDegisiklikleri),
  ];
}
