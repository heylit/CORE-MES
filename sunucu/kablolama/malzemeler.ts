import * as cncKurulum from '../moduller/cnc-kurulum/disari.ts';
import { malzemeKartiIzleri as degisiklikKartIzleri } from '../moduller/degisiklik-yonetimi/disari.ts';
import { malzemeKartiIzleri as finansKartIzleri } from '../moduller/finans/disari.ts';
import { malzemeKartiIzleri as istasyonKartIzleri } from '../moduller/istasyonlar/disari.ts';
import * as kaliteMerkezi from '../moduller/kalite-merkezi/disari.ts';
import * as logo from '../moduller/logo/disari.ts';
import { kartSahibiEngeliCozucusu, lotSahibiYazicisi, logoAcilisCozucusu, logoAynaOzetiCozucusu, logoCanliAramaCozucusu, logoBirimSetiCozucusu, logoEslemeYaziciCozucusu, logoKartAynasiCozucusu, logoKodCozucusu, logoKodKontroluCozucusu, logoTmiKodCozucusu, rotaRevizyonlariCozucusu, kartIzleriCozucusu, kartKullanimiCozucusu, kartOnayiDinleyicisi, logoKartiHazirDinleyicisi } from '../moduller/malzemeler/disari.ts';
import type { KartKullanimiOkuyucusu } from '../moduller/malzemeler/disari.ts';
import { malzemeKartiIzleri as markalamaKartIzleri } from '../moduller/markalama/disari.ts';
import { malzemeKartiIzleri as planKartIzleri, malzemeKartiKullanimi as planKartKullanimi } from '../moduller/plan/disari.ts';
import * as receteRota from '../moduller/recete-rota/disari.ts';
import { durumRevizyonlari, malzemeKartiIzleri as rotaKartIzleri, malzemeKartiKullanimi as rotaKartKullanimi } from '../moduller/rota/disari.ts';
import { malzemeKartiIzleri as satinAlmaKartIzleri, malzemeKartiKullanimi as satinAlmaKartKullanimi } from '../moduller/satin-alma/disari.ts';
import * as sevkiyat from '../moduller/sevkiyat/disari.ts';
import { malzemeKartiIzleri as siparisKartIzleri, malzemeKartiKullanimi as siparisKartKullanimi } from '../moduller/siparisler/disari.ts';
import * as stok from '../moduller/stok/disari.ts';
import * as uretimEmirleri from '../moduller/uretim-emirleri/disari.ts';
import type { Db } from '#cekirdek/db.ts';
import type { MalzemeKartiAnahtari, MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';
import type { Bag } from './bag.ts';
import { bag } from './bag.ts';

type KartIzleri = (db: Db, kartlar: readonly MalzemeKartiAnahtari[]) => Promise<MalzemeKartiIzi[]>;
// Arşiv (2114c): kartın izini tutan her modülün sayımı modül adıyla birleşir. Biri yoksa bağ eksik sayılır; eksik sayım kalıcı
// silmeye "bağı yok" dedirtirdi. Sayımlar sırayla koşar: aynı işlemin tek bağlantısını paylaşırlar.
function kartIzleriTopla(kaynaklar: Readonly<Record<string, KartIzleri | undefined>>) {
  const liste = Object.entries(kaynaklar);
  if (liste.some(([, sayim]) => typeof sayim !== 'function')) return undefined;
  return async (db: Db, kartlar: readonly MalzemeKartiAnahtari[]) => {
    const izler: (MalzemeKartiIzi & { modul: string })[] = [];
    for (const [modul, sayim] of liste) for (const iz of await sayim!(db, kartlar)) izler.push({ ...iz, modul });
    return izler;
  };
}

// 4359: silinemeyen kartın kullanıldığı yerler. Anahtar modülün iletideki adıdır ve kart izlerindeki adla aynı olmalı: okuyucusu olan
// modülün izi "diğer kayıtlar"da ikinci kez sayılmaz. Biri yoksa bağ eksik sayılır.
function kartKullanimiTopla(okuyucular: Readonly<Record<string, KartKullanimiOkuyucusu | undefined>>) {
  const liste = Object.entries(okuyucular);
  if (liste.some(([, oku]) => typeof oku !== 'function')) return undefined;
  const tam = Object.fromEntries(liste) as Record<string, KartKullanimiOkuyucusu>;
  return () => tam;
}

export const KART_IZI_KAYNAKLARI = {
  'Değişiklik yönetimi': degisiklikKartIzleri, 'Finans': finansKartIzleri, 'İstasyonlar': istasyonKartIzleri, 'Markalama': markalamaKartIzleri,
  'Plan': planKartIzleri, 'Satın alma': satinAlmaKartIzleri, 'Rota': rotaKartIzleri, 'Satış siparişleri': siparisKartIzleri,
  'CNC kurulum': cncKurulum.malzemeKartiIzleri, 'Kalite merkezi': kaliteMerkezi.malzemeKartiIzleri, 'Logo': logo.malzemeKartiIzleri,
  'Reçete-rota': receteRota.malzemeKartiIzleri, 'Sevkiyat': sevkiyat.malzemeKartiIzleri, 'Stok': stok.malzemeKartiIzleri,
  'Üretim emirleri': uretimEmirleri.malzemeKartiIzleri,
};
// Anahtarlar kart izlerindeki modül adlarıdır (testle denetlenir): okuyucunun kapsamadığı izler o adla "diğer kayıtlar"a girer.
export const KART_KULLANIMI_OKUYUCULARI = {
  'Rota': rotaKartKullanimi, 'Reçete-rota': receteRota.malzemeKartiKullanimi, 'Üretim emirleri': uretimEmirleri.malzemeKartiKullanimi,
  'Stok': stok.malzemeKartiKullanimi, 'Satın alma': satinAlmaKartKullanimi, 'Satış siparişleri': siparisKartKullanimi,
  'Plan': planKartKullanimi,
};

// `malzemeler` modülünün kancalarına bağlananlar (olayını dinleyenler, istediği çözücüler). Sıra aynı olayın dinleyici sırasıdır.
export function malzemelerBaglari(): Bag[] {
  return [
    bag('rota revizyonları -> malzemeler', rotaRevizyonlariCozucusu, durumRevizyonlari),
    bag('logo birim setleri -> malzemeler karşılık', logoBirimSetiCozucusu, logo.gecerliBirimSetiKodlari),
    bag('logo malzeme kodları -> malzemeler yeni stok kodu', logoKodCozucusu, logo.logodaKullanilanMalzemeKodlari),
    bag('logo malzeme aynası -> malzemeler Logo\'dan gelenler', logoKartAynasiCozucusu, logo.logodakiMalzemeKartlari),
    bag('logo canlı malzeme araması -> malzemeler seçici (4463)', logoCanliAramaCozucusu, logo.logodaMalzemeAra),
    bag('logo gönderim izi -> malzemeler Logo\'da pasife alma', logoAcilisCozucusu, logo.logodaTmiActi),
    bag('logo malzeme kodları -> malzemeler toplu ekleme (5370)', logoKodKontroluCozucusu, logo.logodakiMalzemeKodlari),
    bag('logo ayna özeti -> malzemeler Logo geçişi', logoAynaOzetiCozucusu, logo.logodakiMalzemeOzeti),
    bag('logo kod eşlemesi -> malzemeler Logo\'dan alma', logoEslemeYaziciCozucusu, logo.malzemeEslemesiYaz),
    bag('Logo kartı hazır -> bekleyen Logo belgeleri (4763)', logoKartiHazirDinleyicisi, logo.kartHazir),
    bag('logo kodundan TMI kodu -> malzemeler', logoTmiKodCozucusu, logo.tmiStokKodlari),
    bag('kart izleri -> malzemeler arşivi', kartIzleriCozucusu, kartIzleriTopla(KART_IZI_KAYNAKLARI)),
    bag('kart kullanımı -> malzemeler silme reddi', kartKullanimiCozucusu, kartKullanimiTopla(KART_KULLANIMI_OKUYUCULARI)),
    bag('stok ve ayırma -> malzemeler kart sahibi değişimi (5459)', kartSahibiEngeliCozucusu, stok.kartSahibiEngeli),
    bag('müşterinin kartı bizim malı da alınca lotların sahibi (5459)', lotSahibiYazicisi, stok.kartinLotlarinaSahipYaz),
    bag('stok açılış sayımı -> malzemeler kart onayı (4596)', kartOnayiDinleyicisi, stok.acilisBekleyenleriYaz),
  ];
}
