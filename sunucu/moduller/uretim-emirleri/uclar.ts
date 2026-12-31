import { yetkiYok } from '#cekirdek/hata.ts';
import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import {
  ADIMLI_OKUMA_ISLEMLERI, EMRIN_HATALILARI_OKUMA, HATALI_OKUMA_ISLEMLERI, adimCevabi, bitisiGeriAlCevabi, girenSiniriCevabi, bekletGovdesi, adimNotuGovdesi, talimatAtlamaGovdesi, talimatAtlamaCevabi, adimParametresi, adimTamamlaGovdesi, emirAyrintiCevabi, emirAyrintiSorgusu, emirCevabi,
  emirParametresi, izlemeListeCevabi, bitenEmirlerCevabi, bitenEmirlerSorgusu, adimliBitenlerCevabi, adimliBitenlerSorgusu,
  emirlerSorgusu, emirTopluGuncelleCevabi, emirTopluGuncelleGovdesi,
  adimKaynagiGovdesi, adimAdaylariGovdesi, isEmriDuzenleGovdesi, emirDuzenleGovdesi, uretimYeriGovdesi, fasonFirmalariCevabi, fasonFirmalariSorgusu, adimliEmirCevabi, adimliIptalGovdesi, iptalOnizlemeCevabi, adimliListeCevabi, adimliListeSorgusu, adimliOzetCevabi, fasonGidisGovdesi, kismiFasonGovdesi, kismiFasonCevabi, fasonGidisDuzeltCevabi, fasonGidisDuzeltGovdesi, fasonGidisDuzeltParametresi, siradakiFasonCevabi,
  asimlarCevabi, bolmeLotOnerisiCevabi, bolmeLotOnerisiGovdesi, emirTuruGovdesi, teslimBaglaGovdesi, terminOnerisiCevabi, terminOnerileriSorgusu, terminOnerileriCevabi, terminKarariGovdesi, fasonHareketiCevabi, isEmriParametresi, oncelikGovdesi, adetGovdesi, adetOnizlemeSorgusu, adetOnizlemeCevabi, ozetCevabi, partiBirlestirGovdesi, partiBolCevabi, partiBolGovdesi, partilereDagitCevabi, partilereDagitGovdesi, takvimPartileriCevabi, planaAlGovdesi,
  birlesmePlaniGovdesi, ekAdimGovdesi, ekAdimKaldirGovdesi, hazirlikCevabi, hazirlikMaddeleriCevabi, hazirlikMaddeParametresi, hazirlikMaddesiDegistirGovdesi, hazirlikMaddesiEkleGovdesi, hazirlikProjesiCevabi, hazirlikProjesiGovdesi, hazirlikProjesiSecenekleri, hazirlikMatrisiSorgusu, hazirlikMatrisiCevabi, talimatOkunduCevabi, talimatOkunduGovdesi, terminalSartnameleriCevabi, hazirlikDagitGovdesi, hazirlikDagitCevabi, hazirlikMuafiyetiGovdesi, hazirlikGerekmezCevabi, hazirlikGerekmezGovdesi, hazirlikGerekmezKaldirGovdesi, hazirlikOzetiCevabi, hazirlikOzetiSorgusu, refakatKartiCevabi, katilimCevabi, rotasizAdimDuzenleGovdesi, rotasizAdimEkleGovdesi, rotasizAdimSilGovdesi, rotasizEmirCevabi, rotasizEmirGovdesi, acilisSecenekleriCevabi, acilisSecenekleriSorgusu, makineDevralGovdesi, makineEkleGovdesi, adimPaylariCevabi, durusDagilimiCevabi, sonOlaylarCevabi, sonOlaylarSorgusu, gunlukUretimCevabi, panelSorgusu, sureOzetiCevabi,
  hataliCevabi, hataliGovdesi, hataliIptalAdayiCevabi, hataliIptalAdayiSorgusu, hataliIptalCevabi, hataliIptalParametresi, hataliListeCevabi, hataliListeSorgusu, terminalVardiyaCevabi, terminalVardiyaSorgusu, sikNedenlerCevabi, sikNedenlerSorgusu, reworkAdimiGovdesi,
  disIslemEmriAcGovdesi, disIslemEmriCevabi, disIslemEmriIptalGovdesi, disIslemEmriParametresi,
  adimDurumuCevabi, adimDurumuTerminalCevabi, adimMatrisiCevabi, adimMatrisiSorgusu, adimSonDurumGovdesi, emirStatuCevabi, emirStatuGovdesi, emirStatuKaldirGovdesi, sonDurumGecmisiCevabi, sonDurumGovdesi, statuTopluCevabi, statuTopluGovdesi, elleStatuGovdesi, elleStatuKaldirGovdesi, hazirlikElleEksikGovdesi, hazirlikOnayiGovdesi, hazirlikOnayiKaldirGovdesi, hazirlikTopluGovdesi, listeEkleGovdesi, listeKaldirGovdesi, opSablonFarkiGovdesi, opSablonFarkiKaldirGovdesi, opSablonFarklariCevabi, listeFotografiParametresi, listeIsaretleGovdesi,
  arsivOnizlemeCevabi, arsiveAlCevabi, arsiveAlGovdesi, emirKapatGovdesi, kapanisCevabi, kapanisGeriAcGovdesi, kapanisListeCevabi, kapanislarSorgusu, kapanisMuafGovdesi, kapanisOnayGovdesi, kapanisRetGovdesi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hazirlikOneriUygulaCevabi, hazirlikOneriUygulaGovdesi, hazirlikSablonTuruParametresi, hazirlikSablonuCevabi, hazirlikSablonuOzelCevabi, hazirlikSablonuOzelParametresi, hazirlikSablonuOzelYazGovdesi, hazirlikSablonuYazCevabi, hazirlikSablonuYazGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ADIM_DURUMU_OKUMA_ISLEMLERI, KAPANIS_OKUMA_ISLEMLERI, SAYIM_DUZELTME_ISLEMI, TERMINAL_KURALI_ISLEMI } from './kurallar.ts';
import { emrinTerminOnerisi, siparisinTerminOnerileri, terminKarariVer } from './termin-onerisi.ts';
import { adimDurumu, adimDurumuTerminal, adimMatrisi, adimSonDurumGecmisiOku, adimSonDurumYaz, emirStatuKaldir, emirStatuOku, emirStatuYaz, emirYazilariEkle, sonDurumGecmisiOku, sonDurumYaz, statuTopluYaz, elleStatuKaldir, elleStatuYaz, hazirlikElleEksik, hazirlikOnayKaldir, hazirlikOnayla, hazirlikTopluYaz, listeFotografi, listeIsaretle, listeMaddesiEkle, listeMaddesiKaldir, opSablonFarkiKaldirAkis, opSablonFarkiYazAkis } from './adim-durumu.ts';
import { aramaUclari } from './arama/uclar.ts';
import { isAcmaUclari } from './is-acma/uclar.ts';
import { reworkOnerisiUclari } from './rework-onerisi/uclar.ts';
import { alternatifSecimiUclari } from './alternatif-secimi/uclar.ts';
import { haftalikRaporUclari } from './haftalik-rapor/uclar.ts';
import { ogrenilenUclari } from './ogrenilenler/uclar.ts';
import { kartsizIzinAcikCevabi, kartsizIzinAcikSorgusu, kartsizIzinCevabi, kartsizIzinIsteGovdesi, kartsizIzinKararGovdesi, kartsizIzinParametresi } from '#paylasilan/sozlesme/kartsiz-izin.ts';
import { kartsizIzinAcik, kartsizIzinIptal, kartsizIzinIste, kartsizIzinKarari, kartsizIzinOku } from './kartsiz-izin.ts';
import { gecmisGeriAl, gecmisGir } from './gecmis-giris.ts';
import { elleDuzelt, elleDuzeltmeBilgisi, elleYenidenYaz, elleHareketGir, elleHareketSecenekleri, elleSiparisOkurMu } from './elle-hareket.ts';
import {
  elleDuzeltmeBilgisiCevabi, elleDuzeltmeGovdesi, elleYenidenYazGovdesi, elleDuzeltmeParametresi, elleHareketCevabi, elleHareketGovdesi, elleHareketSecenekleriCevabi,
} from '#paylasilan/sozlesme/elle-hareket.ts';
import { parcaRevizyonlari, parcaRevizyonuSec } from './parca-revizyonu.ts';
import { parcaRevizyonlariCevabi, parcaRevizyonlariSorgusu, parcaRevizyonuSecGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { telafiAcCevabi, telafiAcGovdesi, telafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { telafiAc, telafiDurumu } from './telafi.ts';
import { bekleyenIslerUclari } from './bekleyen-isler/uclar.ts';
import { kaynaktaMuayeneUclari } from './kaynakta-muayene/uclar.ts';
import { gecmisGeriAlGovdesi, gecmisGirisCevabi, gecmisGirisGovdesi, muayeneBelgeBaglaGovdesi, muayeneBelgeParametresi, muayeneBelgeleriCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { siparisAcilisiCevabi, siparisAcilisiGovdesi, siparisAcilisiParametresi, siparisAcilisiSonucu } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import { bolmeCozuculeri, siparisAcilisiDurumu, siparisAcilisiYap } from './siparis-acilisi.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Db } from '#cekirdek/db.ts';
import {
  alismaGecisleriCevabi, alismaGecisleriSorgusu, alismaKisiKartiCevabi, alismaKisiKartiGovdesi, terminalGecisGovdesi, terminalMaddeEtkiGovdesi,
  terminalMaddeParametresi, terminalMaddeSatiri, terminalOnAyarCevabi, terminalOnAyarGovdesi,
  terminalKuraliGovdesi, terminalKuraliParametresi, terminalKuraliSatiri, terminalKurallariCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { alismaGecisleri, alismaKisiKartiYaz, maddeEtkisiniDegistir, onAyarUygula, terminalGecisYaz, terminalKuraliniDegistir, terminalKurallari } from './terminal-kurallari.ts';
import * as isEmri from './is-emri-servis.ts';
import { fasonGidisDuzelt } from './fason-gidis-duzelt.ts';
import { emirleriTopluGuncelle } from './toplu-guncelle.ts';
import { ARSIV_YETKISI, arsiveAl, arsivOnizleme } from './arsiv.ts';
import { altlariylaIptal, iptalOnizleme } from './zincir-iptal.ts';
import { adetDegistir, adetOnizlemesi } from './adet-degisimi.ts';
import { dieAc, dieIptal, dieOku } from './dis-islem-emri.ts';
import { hataliIptalAdayi, hataliKaydet, hataliKaydiIptal, hataliKayitlari } from './hatali-parca.ts';
import { sikNedenler, terminalVardiyasi } from './terminal-vardiya.ts';
import { hazirlik, hazirliklar, muafiyetVer } from './hazirlik.ts';
import { GEREKMEZ_YETKISI, gerekmezIsaretle, gerekmezKaldir } from './hazirlik-gerekmez.ts';
import { hazirlikMaddeleri, hazirlikMaddesiDegistir, ozelHazirlikMaddesiEkle } from './hazirlik-maddeleri.ts';
import { SABLON_YAZMA_YETKISI, hazirlikOneriUygula, hazirlikSablonu, hazirlikSablonuOzel, hazirlikSablonuOzelSil, hazirlikSablonuOzelYaz, hazirlikSablonuYaz } from './hazirlik-sablonu.ts';
import { hazirlikDagit, hazirlikMatrisi, hazirlikProjesiKur, hazirlikProjesiSecenekleri as hazirlikProjesiSecenekleriAl } from './hazirlik-gorevi.ts';
import { emirKapat, kapanis, kapanisGeriAc, kapanislar, kapanisMuafTut, kapanisOnayla, kapanisReddet } from './kapanis.ts';
import {
  adimNotuYaz, adimTamamla, talimatAtlamaYaz, talimatOkunduKomutu, terminalSartnameleri, anaSayfaOzeti, asimlar, durusDagilimi, emirAyar, emirAyrintisi, emirBeklet, emirBekletmeKaldir, emirDuraklat, bitisiGeriAl, katil, katilimAyril, katilimDuraklat, katilimlar, makineDevral, baslatmaKartiniDenetle, sonOlaylar, adimPaylari, makineEkle,
  izlemeListesi, yeniKapananlar, bitenEmirler, gunlukUretim, isEmriSureOzeti, kararliMuayeneleriBitir,
} from './servis.ts';

const ADIMLI_OKUMA = { biri: ADIMLI_OKUMA_ISLEMLERI } as const;
// 3337-2 a: devralma işi başlatırsa terminal yolu sayılır: kart ya da yetkili gerekçesi aranır.
const devralKarti = (db: Db, kullanici: Kullanici, g: { refakatPartisiId?: number; kartsizGerekce?: string }) =>
  baslatmaKartiniDenetle(db, kullanici, { refakatPartisiId: g.refakatPartisiId ?? null, gerekce: g.kartsizGerekce ?? null });
// 288 a: ana sayfa sayılarını planı gören de okur; emir listesi ve ayrıntısı ADIMLI_OKUMA'da kalır.
const ADIMLI_OZET_OKUMA = { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'plan.oku'] } as const;
// Katılımları ve emrin ayrıntısını terminaldeki kişi de listeyi okuyan da görür.
const KATILIM_OKUMA = { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'terminal.uret'] } as const;
// Açık emir listesini Stok'un emir seçicisi ve Fabrika Haritası da okur; terminal listeyi kullanmaz, emirle işi olmayan rol okumaz.
const ADIM_DURUMU_OKUMA = { biri: ADIM_DURUMU_OKUMA_ISLEMLERI } as const;
const MUAYENE_BELGESI_YAZMA = { biri: ['uretim-emirleri.fason', 'kalite-merkezi.onayla'] } as const;
const LISTE_OKUMA = { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'sayfa.stok', 'sayfa.atolye'] } as const;

const emirUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri',
    yetki: LISTE_OKUMA,
    sorgu: emirlerSorgusu,
    cevap: izlemeListeCevabi,
    isle: async ({ db, kullanici, sorgu }) => {
      const liste = sorgu.bitenGun === undefined
        ? await izlemeListesi(db, sorgu.durum, sorgu.istasyonsuz === '1', sorgu.kapsam === 'hepsi')
        : await yeniKapananlar(db, sorgu.bitenGun, sorgu.istasyonsuz === '1');
      return { ...liste, emirler: await emirYazilariEkle(db, kullanici, liste.emirler) };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/bitenler',
    yetki: ADIMLI_OKUMA,
    sorgu: bitenEmirlerSorgusu,
    cevap: bitenEmirlerCevabi,
    isle: async ({ db, kullanici, sorgu }) => {
      const sayfa = await bitenEmirler(db, { durum: sorgu.durum ?? null, ara: sorgu.ara ?? null }, sorgu.istasyonsuz === '1', sorgu);
      return { ...sayfa, satirlar: await emirYazilariEkle(db, kullanici, sayfa.satirlar) };
    },
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id',
    yetki: KATILIM_OKUMA,
    parametre: emirParametresi,
    sorgu: emirAyrintiSorgusu,
    cevap: emirAyrintiCevabi,
    isle: ({ db, parametre, sorgu }) => emirAyrintisi(db, parametre.id, sorgu.isEmriId ?? null),
  }),
  // 3050 a: emri düzenleyebilen kişi bekletir ve bekletmeyi kaldırır (yeni yetki yok). Emrin durumu değişmez.
  // 3771 a: kartı olmayan operatör yetkiliyi çağırır; yetkili telefondan izin verir ya da reddeder. İzinle başlatma terminal yolundadır.
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/kartsiz-izin-iste',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    govde: kartsizIzinIsteGovdesi,
    cevap: kartsizIzinCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kartsizIzinIste(db, kullanici, parametre.id, govde),
  }),
  // Yalnız kişinin kendi kaydı döner: başkasının isteği bu uçtan görünmez.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/kartsiz-izin',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    sorgu: kartsizIzinAcikSorgusu,
    cevap: kartsizIzinAcikCevabi,
    isle: async ({ db, kullanici, parametre, sorgu }) => ({ izin: await kartsizIzinAcik(db, kullanici, parametre.id, sorgu.isEmriId ?? null) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/kartsiz-izinler/:izinId',
    yetki: { biri: ['terminal.uret', 'uretim-emirleri.kartsiz-baslat'] },
    parametre: kartsizIzinParametresi,
    cevap: kartsizIzinCevabi,
    isle: ({ db, kullanici, parametre }) => kartsizIzinOku(db, kullanici, parametre.izinId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/kartsiz-izinler/:izinId/karar',
    tekrarKorumali: true,
    yetki: 'uretim-emirleri.kartsiz-baslat',
    parametre: kartsizIzinParametresi,
    govde: kartsizIzinKararGovdesi,
    cevap: kartsizIzinCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kartsizIzinKarari(db, kullanici, parametre.izinId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/kartsiz-izinler/:izinId/iptal',
    tekrarKorumali: true,
    yetki: 'terminal.uret',
    parametre: kartsizIzinParametresi,
    cevap: kartsizIzinCevabi,
    isle: ({ db, kullanici, parametre }) => kartsizIzinIptal(db, kullanici, parametre.izinId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/beklet',
    yetki: 'uretim-emirleri.beklet',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: bekletGovdesi,
    cevap: emirAyrintiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => emirBeklet(db, kullanici.id, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/bekletme-kaldir',
    yetki: 'uretim-emirleri.beklet',
    tekrarKorumali: true,
    parametre: emirParametresi,
    cevap: emirAyrintiCevabi,
    isle: ({ db, kullanici, parametre }) => emirBekletmeKaldir(db, kullanici.id, parametre.id),
  }),
  // Ayar sıradaki işin ayarını başlatır; başlatma kapatır.
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/ayar',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    cevap: emirCevabi,
    isle: ({ db, kullanici, parametre }) => emirAyar(db, kullanici.id, parametre.id),
  }),
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/uretim-emirleri/:id/makine-devral',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    govde: makineDevralGovdesi,
    cevap: emirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => makineDevral(db, kullanici.id, parametre.id, govde.kullanimId, undefined, await devralKarti(db, kullanici, govde), govde.kuralGecisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/duraklat',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: emirParametresi,
    cevap: emirCevabi,
    isle: ({ db, kullanici, parametre }) => emirDuraklat(db, kullanici.id, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/adimlar/:adimId/tamamla',
    yetki: 'terminal.uret',
    parametre: adimParametresi,
    govde: adimTamamlaGovdesi,
    cevap: adimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => adimTamamla(db, kullanici.id, parametre.id, parametre.adimId, govde.tamam, govde.kanit, govde.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/adimlar/:adimId/not',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: adimParametresi,
    govde: adimNotuGovdesi,
    cevap: adimCevabi,
    isle: ({ db, kullanici, parametre, govde }) => adimNotuYaz(db, kullanici.id, parametre.id, parametre.adimId, govde.metin),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/talimat-atlama',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: talimatAtlamaGovdesi,
    cevap: talimatAtlamaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => talimatAtlamaYaz(db, kullanici.id, parametre.id, govde.eylem, govde.adimIdler, govde.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/talimat-okundu',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: talimatOkunduGovdesi,
    cevap: talimatOkunduCevabi,
    isle: ({ db, kullanici, parametre, govde }) => talimatOkunduKomutu(db, kullanici, parametre.id, govde.isEmriId),
  }),
  // 3983: emre sabitlenen işlem şartnamesi terminalde (salt okunur). Operatör Rota okumaz; kapsam talimat onayıyla aynıdır.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/is-emirleri/:isEmriId/sartnameler',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    cevap: terminalSartnameleriCevabi,
    isle: ({ db, kullanici, parametre }) => terminalSartnameleri(db, kullanici, parametre.id, parametre.isEmriId),
  }),
];

// İş emirli üretim emri (UE19). Yeni emir ve "emirlere uygula" rotanındır (ADR 0006: rota bu modülü çağırır, tersi değil).

const katilimUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/katilimlar',
    yetki: KATILIM_OKUMA,
    parametre: emirParametresi,
    cevap: katilimCevabi,
    isle: ({ db, parametre }) => katilimlar(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/katil',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katil(db, kullanici.id, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/katilim/duraklat',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katilimDuraklat(db, kullanici.id, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/katilim/ayril',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katilimAyril(db, kullanici.id, parametre.id),
  }),
];

const adimliUclar = [
  // Ana sayfa sayıları oturumla açılır; iş emirli liste sayıları yalnız listeyi okuyabilene verilir.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/ozet',
    yetki: 'oturum', sahiplik: 'yok',
    cevap: ozetCevabi,
    isle: ({ db, kullanici }) => anaSayfaOzeti(db, kullanici.id, ADIMLI_OKUMA.biri.some((i) => islemVarMi(kullanici, i))),
  }),
  // Yönetici paneli serileri: emir listesini okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/gunluk-uretim',
    yetki: ADIMLI_OKUMA,
    sorgu: panelSorgusu(30),
    cevap: gunlukUretimCevabi,
    isle: ({ db, sorgu }) => gunlukUretim(db, sorgu.gun),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/durus-dagilimi',
    yetki: ADIMLI_OKUMA,
    sorgu: panelSorgusu(14),
    cevap: durusDagilimiCevabi,
    isle: ({ db, sorgu }) => durusDagilimi(db, sorgu.gun),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/son-olaylar',
    yetki: ADIMLI_OKUMA,
    sorgu: sonOlaylarSorgusu,
    cevap: sonOlaylarCevabi,
    isle: ({ db, sorgu }) => sonOlaylar(db, sorgu.sonra ?? null, sorgu.sayi),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler',
    yetki: ADIMLI_OKUMA,
    sorgu: adimliListeSorgusu,
    cevap: adimliListeCevabi,
    isle: ({ db, sorgu }) => isEmri.adimliListe(db, sorgu.arsiv, sorgu.projeId ?? null, sorgu.kapsam === 'hepsi', sorgu.malzemeNo ?? null),
  }),
  // Ana sayfa kartları: listeyi okuyabilen ve planı gören sayılarını okur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/ozet',
    yetki: ADIMLI_OZET_OKUMA,
    cevap: adimliOzetCevabi,
    isle: ({ db }) => isEmri.adimliOzet(db),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/bitenler',
    yetki: ADIMLI_OKUMA,
    sorgu: adimliBitenlerSorgusu,
    cevap: adimliBitenlerCevabi,
    isle: ({ db, sorgu }) => isEmri.adimliBitenler(db, { durum: sorgu.durum ?? null, ara: sorgu.ara ?? null }, sorgu),
  }),
  // Adımı fasona alacak kişi firmayı seçer: emri yazan görür, müşteri ve tedarikçi yetkisi gerekmez.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/fason-firmalari',
    yetki: { biri: ['uretim-emirleri.duzenle', 'uretim-emirleri.adim-yaz'] },
    sorgu: fasonFirmalariSorgusu,
    cevap: fasonFirmalariCevabi,
    isle: async ({ db, sorgu }) => ({ firmalar: await isEmri.fasonFirmalari(db, sorgu.ara) }),
  }),
  // 3755: emir açma, seçim penceresi ve "Kartta yeni revizyon var" uyarısının parça (çizim) revizyonu listesi; emri okuyan ya da açabilen okur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/parca-revizyonlari',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'rota.emre-kopyala'] },
    sorgu: parcaRevizyonlariSorgusu,
    cevap: parcaRevizyonlariCevabi,
    isle: ({ db, sorgu }) => parcaRevizyonlari(db, sorgu.malzemeNo, sorgu.rotaRevizyonId ?? null, sorgu.emirId ?? null),
  }),
  // Üretim Hazırlık listesi (2227): paket kartındaki hazırlık çipi. Yetki ve cevap emir ayrıntısındaki hazırlıkla aynıdır.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/hazirlik-ozeti',
    yetki: ADIMLI_OKUMA,
    sorgu: hazirlikOzetiSorgusu,
    cevap: hazirlikOzetiCevabi,
    isle: async ({ db, sorgu }) => ({ emirler: [...(await hazirliklar(db, sorgu.emirler))].map(([emirId, hazirlik]) => ({ emirId, hazirlik })) }),
  }),
  // Adım Durumu matrisi (3604): okuma sayfayı görene, toplu yazma tek adımdakiyle aynı yetkiye. Sabit yollar `:id` yolundan önce durur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/adim-matrisi',
    yetki: ADIM_DURUMU_OKUMA,
    sorgu: adimMatrisiSorgusu,
    cevap: adimMatrisiCevabi,
    isle: ({ db, kullanici, sorgu }) => adimMatrisi(db, kullanici, sorgu.emirler ?? null),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/statu-toplu',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    govde: statuTopluGovdesi,
    cevap: statuTopluCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde, denetimEki }) => statuTopluYaz(db, kullanici, govde, denetimEki),
  }),
  // 4293: emir başına son durum notu; okuma Adım Durumu'nu görenle, yazma Adım Durumu'na yazanla aynı yetki (yeni yetki yok).
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/son-durum',
    yetki: ADIM_DURUMU_OKUMA,
    parametre: emirParametresi,
    cevap: sonDurumGecmisiCevabi,
    isle: ({ db, parametre }) => sonDurumGecmisiOku(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/son-durum',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: emirParametresi,
    govde: sonDurumGovdesi,
    cevap: sonDurumGecmisiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => sonDurumYaz(db, kullanici, parametre.id, govde),
  }),
  // 5656: emre elle yazılan durum ve adımın son durum notu; emir notuyla aynı okuma ve yazma yetkisi.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/elle-statu',
    yetki: ADIM_DURUMU_OKUMA,
    parametre: emirParametresi,
    cevap: emirStatuCevabi,
    isle: ({ db, parametre }) => emirStatuOku(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/elle-statu',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: emirParametresi,
    govde: emirStatuGovdesi,
    cevap: emirStatuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => emirStatuYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/elle-statu-kaldir',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: emirParametresi,
    govde: emirStatuKaldirGovdesi,
    cevap: emirStatuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => emirStatuKaldir(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/son-durum',
    yetki: ADIM_DURUMU_OKUMA,
    parametre: isEmriParametresi,
    cevap: sonDurumGecmisiCevabi,
    isle: ({ db, parametre }) => adimSonDurumGecmisiOku(db, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/son-durum',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: adimSonDurumGovdesi,
    cevap: sonDurumGecmisiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => adimSonDurumYaz(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // 3738 dilim 2: bir hazırlık maddesinin birçok adımda toplu elle işlemi; tek adımdaki üç uçla aynı yetki ve kural, kalem başına bağımsız karar.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/hazirlik-toplu',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    govde: hazirlikTopluGovdesi,
    cevap: statuTopluCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => hazirlikTopluYaz(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id',
    yetki: ADIMLI_OKUMA,
    parametre: emirParametresi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, parametre }) => ({ emir: await isEmri.adimliGorunum(db, parametre.id) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/refakat-karti',
    yetki: ADIMLI_OKUMA,
    parametre: emirParametresi,
    cevap: refakatKartiCevabi,
    isle: ({ db, parametre }) => isEmri.emirRefakatKarti(db, parametre.id),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/sure-ozeti',
    yetki: ADIMLI_OKUMA,
    parametre: isEmriParametresi,
    cevap: sureOzetiCevabi,
    isle: ({ db, parametre }) => isEmriSureOzeti(db, parametre.isEmriId, parametre.id),
  }),
  // Hazırlık durdurucuları (120-122 a, denetim #14): okuma emri görene; muafiyet yalnız müdüre (264 a).
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/hazirlik',
    // 3893: terminal başlatmadan önce eksik maddeyi gösterir (2068-1 a); katılım okuması gibi terminal.uret de okur.
    yetki: KATILIM_OKUMA,
    parametre: emirParametresi,
    cevap: hazirlikCevabi,
    isle: ({ db, parametre }) => hazirlik(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/hazirlik-muafiyeti',
    yetki: 'uretim-emirleri.hazirlik-muaf',
    parametre: emirParametresi,
    govde: hazirlikMuafiyetiGovdesi,
    cevap: hazirlikCevabi,
    isle: ({ db, kullanici, parametre, govde }) => muafiyetVer(db, kullanici, parametre.id, govde),
  }),
  // 3642: emirde gerekçeli "bu emirde gerekmez" işareti ve kaldırma; yetki tek yerden (hazirlik-gerekmez.ts).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/hazirlik-gerekmez',
    yetki: GEREKMEZ_YETKISI,
    parametre: emirParametresi,
    govde: hazirlikGerekmezGovdesi,
    cevap: hazirlikGerekmezCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => gerekmezIsaretle(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/hazirlik-gerekmez-kaldir',
    yetki: GEREKMEZ_YETKISI,
    parametre: emirParametresi,
    govde: hazirlikGerekmezKaldirGovdesi,
    cevap: hazirlikGerekmezCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => gerekmezKaldir(db, kullanici, parametre.id, govde),
  }),
  // 3396 a: hazırlık maddesi listesi. Okuma hazırlık ekranı olan işlemlerle (ad ve sıra, kayıt bilgisi yok); yazma
  // yalnız hazirlik-ayar. Durduran maddenin kapatılmasını hem kural hem kısıt reddeder.
  uc({
    yontem: 'GET',
    yol: '/hazirlik-maddeleri',
    // Emir hazırlığını okuyan, maddeleri ayarlayan, şablona hazırlık kalemi koyan ve dağıtan (ADR 0007 md 4: oturum ucu değil).
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'uretim-emirleri.hazirlik-ayar', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.oku'] },
    cevap: hazirlikMaddeleriCevabi,
    isle: ({ db, kullanici }) => hazirlikMaddeleri(db, kullanici),
  }),
  uc({
    yontem: 'POST',
    yol: '/hazirlik-maddeleri/:kod/degistir',
    yetki: 'uretim-emirleri.hazirlik-ayar',
    parametre: hazirlikMaddeParametresi,
    govde: hazirlikMaddesiDegistirGovdesi,
    cevap: hazirlikMaddeleriCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikMaddesiDegistir(db, kullanici, parametre.kod, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/hazirlik-maddeleri/ozel-ekle',
    yetki: 'uretim-emirleri.hazirlik-ayar',
    govde: hazirlikMaddesiEkleGovdesi,
    cevap: hazirlikMaddeleriCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => ozelHazirlikMaddesiEkle(db, kullanici, govde),
  }),
  // 3688: hazırlık şablonu operasyon türüne göre; yazma bugünkü şablon işlemidir (projeler.sablon-yaz).
  uc({
    yontem: 'GET',
    yol: '/hazirlik-sablonu',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'uretim-emirleri.hazirlik-ayar', 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.oku'] },
    cevap: hazirlikSablonuCevabi,
    isle: ({ db, kullanici }) => hazirlikSablonu(db, kullanici),
  }),
  uc({
    yontem: 'PUT',
    yol: '/hazirlik-sablonu/:tur',
    yetki: SABLON_YAZMA_YETKISI,
    parametre: hazirlikSablonTuruParametresi,
    govde: hazirlikSablonuYazGovdesi,
    cevap: hazirlikSablonuYazCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikSablonuYaz(db, kullanici, parametre.tur, govde),
  }),
  // 3948: önerilen listeyi aynı öneriyi alan, şablonu olmayan türlere yazar; yetki tür şablonuyla aynıdır.
  uc({
    yontem: 'POST',
    yol: '/hazirlik-sablonu/oneri-uygula',
    yetki: SABLON_YAZMA_YETKISI,
    govde: hazirlikOneriUygulaGovdesi,
    cevap: hazirlikOneriUygulaCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => hazirlikOneriUygula(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/hazirlik-sablonu-ozel',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'projeler.sablon-yaz', 'projeler.hazirlik-dagit', 'projeler.oku'] },
    parametre: emirParametresi,
    cevap: hazirlikSablonuOzelCevabi,
    isle: ({ db, parametre }) => hazirlikSablonuOzel(db, parametre.id),
  }),
  uc({
    yontem: 'PUT',
    yol: '/adimli-emirler/:id/hazirlik-sablonu-ozel/:madde',
    yetki: SABLON_YAZMA_YETKISI,
    parametre: hazirlikSablonuOzelParametresi,
    govde: hazirlikSablonuOzelYazGovdesi,
    cevap: hazirlikSablonuOzelCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikSablonuOzelYaz(db, kullanici, parametre.id, parametre.madde, govde),
  }),
  // "Şablona dön": emre özel farkı kaldırır.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/hazirlik-sablonu-ozel/:madde/sil',
    yetki: SABLON_YAZMA_YETKISI,
    parametre: hazirlikSablonuOzelParametresi,
    cevap: hazirlikSablonuOzelCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre }) => hazirlikSablonuOzelSil(db, kullanici, parametre.id, parametre.madde),
  }),
  // 3396 a: emir için hazırlık projesi kurulur, şablonun hazırlık kalemleri emir ya da iş emri başına görev olur (tekrarında çoğalmaz).
  // 3396 a (A): Proje > Hazırlık matrisi; okuma proje okuyana, dağıtma hazirlik-dagit işlemine.
  uc({
    yontem: 'GET',
    yol: '/hazirlik-matrisi',
    yetki: 'projeler.oku',
    sorgu: hazirlikMatrisiSorgusu,
    cevap: hazirlikMatrisiCevabi,
    isle: ({ db, kullanici, sorgu }) => hazirlikMatrisi(db, kullanici, sorgu.projeId),
  }),
  uc({
    yontem: 'POST',
    yol: '/hazirlik-matrisi/dagit',
    yetki: 'projeler.hazirlik-dagit',
    govde: hazirlikDagitGovdesi,
    cevap: hazirlikDagitCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => hazirlikDagit(db, kullanici, govde),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/hazirlik-projesi',
    yetki: 'projeler.hazirlik-dagit',
    parametre: emirParametresi,
    cevap: hazirlikProjesiSecenekleri,
    isle: ({ db, parametre }) => hazirlikProjesiSecenekleriAl(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/hazirlik-projesi',
    yetki: 'projeler.hazirlik-dagit',
    parametre: emirParametresi,
    govde: hazirlikProjesiGovdesi,
    cevap: hazirlikProjesiCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikProjesiKur(db, kullanici, parametre.id, govde),
  }),
  // Adım Durumu (2893): okuma emri görene, terminal okuması (2893-3 b) operatöre de; yazma yalnız müdür ve planlama rollerine (2893-1 a).
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/adim-durumu',
    yetki: ADIM_DURUMU_OKUMA,
    parametre: emirParametresi,
    cevap: adimDurumuCevabi,
    isle: ({ db, kullanici, parametre }) => adimDurumu(db, parametre.id, kullanici),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/adim-durumu/terminal',
    yetki: { biri: [...KATILIM_OKUMA.biri, 'sayfa.adim-durumu'] },
    parametre: emirParametresi,
    cevap: adimDurumuTerminalCevabi,
    isle: ({ db, parametre }) => adimDurumuTerminal(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/statu-yaz',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: elleStatuGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => elleStatuYaz(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/statu-kaldir',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: elleStatuKaldirGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre }) => elleStatuKaldir(db, kullanici, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/hazirlik-onayla',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: hazirlikOnayiGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikOnayla(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // 3322: elle "hazır değil" (iki yönlü elle durum); onay ve kaldırma ile aynı yetki ve aynı kilit.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/hazirlik-elle-eksik',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: hazirlikElleEksikGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikElleEksik(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/hazirlik-onay-kaldir',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: hazirlikOnayiKaldirGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => hazirlikOnayKaldir(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // 3249 b: hazırlık listesi aynı yazma işlemiyle (Risk K1); kapsam ve emir durumu denetimi öteki Adım Durumu yazmalarıyla aynı yoldan.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/liste-isaretle',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: listeIsaretleGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => listeIsaretle(db, kullanici, parametre.id, parametre.isEmriId, govde, denetimEki),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/liste-ekle',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: listeEkleGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => listeMaddesiEkle(db, kullanici, parametre.id, parametre.isEmriId, govde, denetimEki),
  }),
  // 3494-3 a: elle eklenen maddeyi kaldırır; rota talimatından gelen madde kaldırılmaz.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/liste-kaldir',
    yetki: 'uretim-emirleri.adim-durumu-yaz',
    parametre: isEmriParametresi,
    govde: listeKaldirGovdesi,
    cevap: adimDurumuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => listeMaddesiKaldir(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // 3741: şablon maddesini yalnız bu emrin bu operasyonunda gerekli / gerekmez yapar; emre özel farkla aynı yetki (tür şablonu ve emir farkı değişmez).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/sablon-farki',
    yetki: SABLON_YAZMA_YETKISI,
    parametre: isEmriParametresi,
    govde: opSablonFarkiGovdesi,
    cevap: opSablonFarklariCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => opSablonFarkiYazAkis(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // "Şablona dön": operasyon farkını kaldırır (defter yalnız eklenir).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/sablon-farki-kaldir',
    yetki: SABLON_YAZMA_YETKISI,
    parametre: isEmriParametresi,
    govde: opSablonFarkiKaldirGovdesi,
    cevap: opSablonFarklariCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => opSablonFarkiKaldirAkis(db, kullanici, parametre.id, parametre.isEmriId, govde),
  }),
  // Ofisten ya da terminalden eklenmiş liste fotoğrafı; Adım Durumu'nu okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/liste-fotografi/:adimId/:ozet',
    yetki: ADIM_DURUMU_OKUMA,
    parametre: listeFotografiParametresi,
    cevap: ikiliCevap,
    isle: ({ db, parametre }) => listeFotografi(db, parametre.id, parametre.adimId, parametre.ozet),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/plana-al',
    yetki: 'uretim-emirleri.plana-al',
    parametre: emirParametresi,
    govde: planaAlGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.planaAl(db, kullanici, parametre.id, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/adimli-emirler/:id/iptal',
    yetki: 'uretim-emirleri.iptal',
    parametre: emirParametresi,
    govde: adimliIptalGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      if (govde.altlariyla === true) await altlariylaIptal(db, kullanici, parametre.id, { surum: govde.surum, altEmirIdleri: govde.altEmirIdleri ?? [], talepler: govde.kapatilacakTalepler ?? [] });
      else await isEmri.adimliIptal(db, kullanici, parametre.id, govde.surum, govde.kapatilacakTalepler ?? []);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 3576: iptal penceresi alt emirleri, kapanacak hazırlık görevlerini ve uyarı talepleri okur; yetki iptalin kendisidir.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/iptal-onizleme',
    yetki: 'uretim-emirleri.iptal',
    parametre: emirParametresi,
    cevap: iptalOnizlemeCevabi,
    isle: ({ db, parametre }) => iptalOnizleme(db, parametre.id),
  }),
  // 2721: başlamış emir arşive alınır; önizleme ve komut aynı yetkiyle (2721 3/3), engel ikisinde de aynı kuraldan.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/arsiv-onizleme',
    yetki: ARSIV_YETKISI,
    parametre: emirParametresi,
    cevap: arsivOnizlemeCevabi,
    isle: ({ db, parametre }) => arsivOnizleme(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/arsive-al',
    yetki: ARSIV_YETKISI,
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: arsiveAlGovdesi,
    cevap: arsiveAlCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await arsiveAl(db, kullanici, parametre.id, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Excel ile var olan emirleri güncelleme (2627, 2704): satırlar tek kayıt komutlarından geçer; tek transaction, istek kimliği zorunlu.
  uc({ yontem: 'POST', yol: '/adimli-emirler/toplu-guncelle', yetki: 'uretim-emirleri.duzenle', tekrarKorumali: true, govde: emirTopluGuncelleGovdesi, cevap: emirTopluGuncelleCevabi, isle: ({ db, kullanici, govde }) => emirleriTopluGuncelle(db, kullanici, govde) }),
  // 163 a: başlamamış emrin önceliği senaryo açmadan değişir; eski ve yeni değer kim ve ne zamanla kayda girer.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/oncelik',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    govde: oncelikGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.oncelikDegistir(db, kullanici, parametre.id, govde.oncelik, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 4474: başlamamış, terminale gitmemiş, malzemesi çıkmamış emrin adedi nedenle değişir; ön izleme aynı kuralla engeli ve sonucu söyler.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/adet-onizleme',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    sorgu: adetOnizlemeSorgusu,
    cevap: adetOnizlemeCevabi,
    isle: ({ db, parametre, sorgu }) => adetOnizlemesi(db, parametre.id, sorgu.adet),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adet',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: adetGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await adetDegistir(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 3755: revizyonu seçilmemiş açık emre parça revizyonu sabitlenir; değer değişiklik defterine (emrin geçmişi) düşer.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/parca-revizyonu',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: parcaRevizyonuSecGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await parcaRevizyonuSec(db, kullanici, parametre.id, govde.revizyonId, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // UE-TB (3244 b): başlamamış emrin teslimi sipariş satırının güncel terminine yeniden bağlanır.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/teslim-bagla',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: teslimBaglaGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.teslimBagla(db, kullanici, parametre.id, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 3429-3 G: sipariş kaleminin termini emrin tesliminden farklıysa öneri; planlayıcı uygular ya da yoksayar.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/termin-onerisi',
    yetki: ADIMLI_OKUMA,
    parametre: emirParametresi,
    cevap: terminOnerisiCevabi,
    isle: async ({ db, parametre }) => ({ oneri: await emrinTerminOnerisi(db, parametre.id) }),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/termin-onerileri',
    yetki: ADIMLI_OKUMA,
    sorgu: terminOnerileriSorgusu,
    cevap: terminOnerileriCevabi,
    isle: async ({ db, sorgu }) => ({ oneriler: await siparisinTerminOnerileri(db, sorgu.siparisId) }),
  }),
  ...(['uygula', 'yoksay'] as const).map((karar) => uc({
    yontem: 'POST',
    yol: `/adimli-emirler/:id/termin-onerisi/${karar}`,
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: terminKarariGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await terminKarariVer(db, kullanici, parametre.id, govde, karar);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  })),
  // 3099: bölünmüş alt emrin türü sonradan değişir; eski ve yeni değer kim ve ne zamanla kayda girer.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/emir-turu',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    govde: emirTuruGovdesi,
    cevap: adimliEmirCevabi,
    tekrarKorumali: true,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.emirTuruDegistir(db, kullanici, parametre.id, govde.emirTuru, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Açılmış emirde başlamamış adım içeriye ya da fasona alınır (rota değişmez); kim ve ne zaman kaydedilir.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/uretim-yeri',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    govde: uretimYeriGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      await isEmri.uretimYeriDegistir(db, kullanici, parametre.id, govde, denetimEki);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adim-kaynagi',
    yetki: 'uretim-emirleri.duzenle',
    parametre: emirParametresi,
    govde: adimKaynagiGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.adimKaynagi(db, kullanici, parametre.id, govde.opNo, govde.kaynak, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 4549: bir operasyonda birden çok makine ya da kişi; liste bütün olarak yazılır (birincil adım kaynağıdır).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adim-adaylari',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: adimAdaylariGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.adimAdaylari(db, kullanici, parametre.id, govde.opNo, govde.adaylar, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 4549 D4: başlamamış iş emrinin adı, türü ve süreleri; emrin başlangıç, teslim ve açıklaması.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emri-duzenle',
    yetki: 'uretim-emirleri.adim-yaz',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: isEmriDuzenleGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.isEmriDuzenle(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/duzenle',
    yetki: 'uretim-emirleri.duzenle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: emirDuzenleGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.emirDuzenle(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Bölme yinelenirse parti iki kez bölünür: istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/bol',
    yetki: 'uretim-emirleri.bol-birlestir',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: partiBolGovdesi,
    cevap: partiBolCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const { altEmirId, ayriEmir } = await isEmri.partiyiBol(db, kullanici, parametre.id, govde, bolmeCozuculeri());
      // 5526: bekleyen parçanın hepsi kola gittiyse ana işin muayenesinde karar verilecek parça kalmamıştır.
      await kararliMuayeneleriBitir(db, kullanici.id, parametre.id);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), altEmirId, ayriEmir: ayriEmir === true };
    },
  }),
  // 4323 D3b: Bölme penceresinin varsayılan partileri (siparişin teslim takvimi); okuma, emri okuyan görür.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/takvim-partileri',
    yetki: ADIMLI_OKUMA,
    parametre: emirParametresi,
    cevap: takvimPartileriCevabi,
    isle: async ({ db, parametre }) => isEmri.takvimPartileri(db, parametre.id),
  }),
  // 5500: bölmenin lot önerisi; hiçbir şey yazmaz, bölmenin gövdesini taşır.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/bolme-lotlari',
    yetki: 'uretim-emirleri.bol-birlestir',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: bolmeLotOnerisiGovdesi,
    cevap: bolmeLotOnerisiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => isEmri.bolmeLotOnerisi(db, kullanici, parametre.id, govde, bolmeCozuculeri()),
  }),
  // 4282: bütün partiler tek istekte açılır; yinelenirse ikinci kez dağıtılmasın diye istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/partilere-dagit',
    yetki: 'uretim-emirleri.bol-birlestir',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: partilereDagitGovdesi,
    cevap: partilereDagitCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const sonuc = await isEmri.partilereDagit(db, kullanici, parametre.id, govde, bolmeCozuculeri());
      return { emir: await isEmri.adimliGorunum(db, parametre.id), ...sonuc };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/birlestir',
    yetki: 'uretim-emirleri.bol-birlestir',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: partiBirlestirGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.partileriBirlestir(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Ek adım yinelenirse kola iki adım girer: istek kimliği zorunludur (UE-PB4).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/ek-adim',
    yetki: 'uretim-emirleri.adim-yaz',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: ekAdimGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.ekAdimEkle(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // 4322 a: telafi emri (UE-TF-1..4). Okuma emir okumasıyla, açılış emir açma yetkisiyle; iki açılış yeri (emir sayfası, Kalite Merkezi) bu uçtur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/telafi',
    yetki: ADIMLI_OKUMA,
    parametre: emirParametresi,
    cevap: telafiDurumuCevabi,
    isle: ({ db, parametre }) => telafiDurumu(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/telafi-ac',
    yetki: 'uretim-emirleri.emir-ac',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: telafiAcGovdesi,
    cevap: telafiAcCevabi,
    isle: ({ db, kullanici, parametre, govde }) => telafiAc(db, kullanici, parametre.id, govde),
  }),
  // 3455-1: geçmiş adım girişi ve son girişin geri alınması; 3455-S2 a: yalnız yönetici (işlemin rol satırı yok).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/gecmis-giris',
    yetki: 'uretim-emirleri.gecmis-giris',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: gecmisGirisGovdesi,
    cevap: gecmisGirisCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const { uyari } = await gecmisGir(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), uyari };
    },
  }),
  // 4248 E1 (madde 3-4 a): Üretim akışında saatle üretim girişi; terminal komutlarından geçer, adım-yaz rollerinde.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/elle-hareket/secenekler',
    yetki: 'uretim-emirleri.uretim-ekle',
    cevap: elleHareketSecenekleriCevabi,
    isle: ({ db, kullanici }) => elleHareketSecenekleri(db, elleSiparisOkurMu(kullanici)),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/elle-hareket',
    yetki: 'uretim-emirleri.uretim-ekle',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: elleHareketGovdesi,
    cevap: elleHareketCevabi,
    isle: ({ db, kullanici, parametre, govde }) => elleHareketGir(db, kullanici, parametre.id, govde),
  }),
  // 4248 E1b: satırdaki Düzelt. Terminal sayımı ek olarak sayım düzeltme işlemini ister (sunucu satırın kaynağına göre denetler).
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/elle-duzeltme/:sayimId',
    yetki: 'uretim-emirleri.uretim-ekle',
    parametre: elleDuzeltmeParametresi,
    cevap: elleDuzeltmeBilgisiCevabi,
    isle: ({ db, kullanici, parametre }) => elleDuzeltmeBilgisi(db, kullanici, parametre.sayimId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/elle-duzeltme',
    yetki: 'uretim-emirleri.uretim-ekle',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: elleDuzeltmeGovdesi,
    cevap: elleHareketCevabi,
    isle: ({ db, kullanici, parametre, govde }) => elleDuzelt(db, kullanici, parametre.id, govde),
  }),
  // 4401 D2: Kaydı düzelt (eski sayım nötr + doğru elle giriş, tek işlem). Yetki Düzelt'inkidir; yol emri eski sayımın emridir.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/elle-yeniden-yaz',
    yetki: 'uretim-emirleri.uretim-ekle',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: elleYenidenYazGovdesi,
    cevap: elleHareketCevabi,
    isle: ({ db, kullanici, parametre, govde }) => elleYenidenYaz(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/gecmis-giris/geri-al',
    yetki: 'uretim-emirleri.gecmis-giris',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: gecmisGeriAlGovdesi,
    cevap: gecmisGirisCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const { uyari } = await gecmisGeriAl(db, kullanici, parametre.id, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), uyari };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/ek-adim-kaldir',
    yetki: 'uretim-emirleri.adim-yaz',
    parametre: emirParametresi,
    govde: ekAdimKaldirGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.ekAdimKaldir(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // E-1, 224: emir açma ekranlarının proje ve sipariş satırı seçenekleri; açma işlemlerinden biri yeter, servis yeniden denetler.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/acilis-secenekleri',
    yetki: { biri: ['uretim-emirleri.emir-ac', 'uretim-emirleri.rotasiz-ac', 'rota.emre-kopyala'] },
    sorgu: acilisSecenekleriSorgusu,
    cevap: acilisSecenekleriCevabi,
    isle: ({ db, kullanici, sorgu }) => isEmri.acilisSecenekleri(db, kullanici, sorgu.malzemeNo, sorgu.emirTuru),
  }),
  // 3272: sipariş onay penceresi ve "Proje ve emirler" kartı; siparişi okuyan da görür (fiyat yok).
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/siparis-acilisi/:siparisId',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'siparisler.oku', 'siparisler.onayla'] },
    parametre: siparisAcilisiParametresi,
    cevap: siparisAcilisiCevabi,
    isle: ({ db, kullanici, parametre }) => siparisAcilisiDurumu(db, kullanici, parametre.siparisId),
  }),
  // 3272: onaylı siparişin eksik projesi ve emirleri elle açılır (ayar kapalıyken ya da ayardan önce onaylanmış sipariş). Proje yazma
  // işlemi ayrıca aranır (3272-1 b).
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/siparis-acilisi/:siparisId/ac',
    yetki: { biri: ['uretim-emirleri.emir-ac', 'rota.emre-kopyala'] },
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: siparisAcilisiParametresi,
    govde: siparisAcilisiGovdesi,
    cevap: siparisAcilisiSonucu,
    isle: ({ db, kullanici, parametre, govde }) => siparisAcilisiYap(db, kullanici, parametre.siparisId, govde),
  }),
  // Rotasız emir (B13): "Rotasız üretim emri" ayarı açıkken malzemeli emir rotasız, adımsız açılır; yinelenirse iki emir açılır.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/rotasiz',
    yetki: 'uretim-emirleri.rotasiz-ac',
    tekrarKorumali: true,
    govde: rotasizEmirGovdesi,
    cevap: rotasizEmirCevabi,
    isle: ({ db, kullanici, govde }) => isEmri.rotasizEmirAc(db, kullanici, govde),
  }),
  // Rotasız emrin adımları (UE-RA-1..3). Ekleme yinelenirse iki adım girer: istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adim-ekle',
    yetki: 'uretim-emirleri.adim-yaz',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: rotasizAdimEkleGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.rotasizAdimEkle(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adim-duzenle',
    yetki: 'uretim-emirleri.adim-yaz',
    parametre: emirParametresi,
    govde: rotasizAdimDuzenleGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.rotasizAdimDuzenle(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/adim-sil',
    yetki: 'uretim-emirleri.adim-yaz',
    parametre: emirParametresi,
    govde: rotasizAdimSilGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.rotasizAdimSil(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Plan kaldırma kola adım kopyalar; yinelenirse ikinci kez kopyalamasın diye istek kimliği zorunludur (UE-PB8).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/birlesme-plani',
    yetki: 'uretim-emirleri.bol-birlestir',
    tekrarKorumali: true,
    parametre: emirParametresi,
    govde: birlesmePlaniGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.birlesmePlani(db, kullanici, parametre.id, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
  // Okutulan emrin sıradaki fason iş emri (kart #97): Malzeme · Teslim panelindeki "Fasona gönder" bölümü; yalnız gönderebilen okur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/siradaki-fason',
    yetki: 'uretim-emirleri.fason',
    parametre: emirParametresi,
    cevap: siradakiFasonCevabi,
    isle: async ({ db, parametre }) => ({ fason: await isEmri.siradakiFason(db, parametre.id) }),
  }),
  // 3708: kaynağında muayene adımının belgeleri; zorunlu belge eksikken adım bitirilemez (servis.emirBitir). Adım Durumu'nu okuyan
  // (kalite dahil) belgeleri görür ve açar; bağlama ve kaldırma fason yetkisinde ve (3809) muayeneyi onaylayan kalitededir.
  uc({
    yontem: 'GET', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/muayene-belgeleri', yetki: ADIM_DURUMU_OKUMA,
    parametre: isEmriParametresi, cevap: muayeneBelgeleriCevabi,
    isle: ({ db, parametre }) => isEmri.muayeneBelgeleri(db, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/muayene-belgeleri', yetki: MUAYENE_BELGESI_YAZMA, tekrarKorumali: true,
    parametre: isEmriParametresi, govde: muayeneBelgeBaglaGovdesi, cevap: muayeneBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => isEmri.muayeneBelgeBagla(db, kullanici, parametre.id, parametre.isEmriId, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/muayene-belgeleri/:ozet/kaldir', yetki: MUAYENE_BELGESI_YAZMA, tekrarKorumali: true,
    parametre: muayeneBelgeParametresi, cevap: muayeneBelgeleriCevabi,
    isle: ({ db, parametre, denetimEki }) => isEmri.muayeneBelgeKaldir(db, parametre.id, parametre.isEmriId, parametre.ozet, denetimEki),
  }),
  uc({
    yontem: 'GET', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/muayene-belgeleri/:ozet/dosya', yetki: ADIM_DURUMU_OKUMA,
    parametre: muayeneBelgeParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => isEmri.muayeneBelgeDosyasi(db, parametre.id, parametre.isEmriId, parametre.ozet),
  }),
  // Fason gidiş ve dönüş yinelenirse adet iki kez sayılır: istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/fason-gidis',
    yetki: 'uretim-emirleri.fason',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: isEmriParametresi,
    govde: fasonGidisGovdesi,
    cevap: fasonHareketiCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const firma = govde.firmaId === undefined ? undefined : { firmaId: govde.firmaId, fasonIsaretle: govde.fasonIsaretle === true, ek: denetimEki };
      const { hareketId, tasinamayan, uyari } = await isEmri.fasonGidis(db, kullanici, parametre.id, parametre.isEmriId, govde.adet, govde.engelOnayi, firma);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), hareketId, tasinamayan, ...(uyari === undefined ? {} : { uyari }) };
    },
  }),
  // 4669: adımın bir kısmı fasona (kol + fason tek işlemde). Servis bölme ve fason yetkisini birlikte ya da plan canlıya almayı ister;
  // yinelenirse iki kol açılır: istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/kismi-fason',
    yetki: { biri: ['uretim-emirleri.fason', 'plan.canliya-al'] },
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    govde: kismiFasonGovdesi,
    cevap: kismiFasonCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const { altEmirId } = await isEmri.kismiFason(db, kullanici, parametre.id, parametre.isEmriId, govde, denetimEki);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), altEmirId };
    },
  }),
  // 4410: fazla yazılmış gidişin ters kaydı. Uç fason yetkisini, servis ayrıca stok geri alma yetkisini ister (parça stokta geri taşınır).
  // Yinelenen istek ikinci ters yazmaz: istek kimliği zorunludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/fason-gidis/:hareketId/duzelt',
    yetki: 'uretim-emirleri.fason',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: fasonGidisDuzeltParametresi,
    govde: fasonGidisDuzeltGovdesi,
    cevap: fasonGidisDuzeltCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      const c = await fasonGidisDuzelt(db, kullanici, parametre.id, parametre.isEmriId, parametre.hareketId, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id), ...c };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/fason-tamamla',
    yetki: 'uretim-emirleri.fason',
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre }) => {
      await isEmri.fasonTamamla(db, kullanici, parametre.id, parametre.isEmriId);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
];

// Paralel adım (kart 639): adımı yolda taşıyan komutlar, eski emir uçlarıyla aynı işlem ve kurallarla. Yolda adım verildiği için
// emrin birden çok açık adımı olsa da komut belirsiz kalmaz. Başlatma, sayım, devam, durdurma ve bitirme terminal (Arkon) yolundadır.
const adimKomutUclari = [
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/ayar',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    cevap: emirCevabi,
    isle: ({ db, kullanici, parametre }) => emirAyar(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    kilitlenmedeYinele: true,
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/makine-devral',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    govde: makineDevralGovdesi,
    cevap: emirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => makineDevral(db, kullanici.id, parametre.id, govde.kullanimId, parametre.isEmriId, await devralKarti(db, kullanici, govde), govde.kuralGecisi),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/duraklat',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    cevap: emirCevabi,
    isle: ({ db, kullanici, parametre }) => emirDuraklat(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  // 4695: eksik adetle bitirilmiş adım yeniden açılır (duraklamış döner); devam terminalin kendi yoludur.
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/bitisi-geri-al',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: isEmriParametresi,
    cevap: bitisiGeriAlCevabi,
    isle: ({ db, kullanici, parametre }) => bitisiGeriAl(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  // 4695 D5: adıma giren ve sayılan; terminal aşan sayımı bununla sorar.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/giren-siniri',
    yetki: KATILIM_OKUMA,
    parametre: isEmriParametresi,
    cevap: girenSiniriCevabi,
    isle: ({ db, parametre }) => isEmri.adimGirenSiniri(db, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/katil',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katil(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/katilim/duraklat',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katilimDuraklat(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/katilim/ayril',
    yetki: 'terminal.uret',
    parametre: isEmriParametresi,
    cevap: katilimCevabi,
    isle: ({ db, kullanici, parametre }) => katilimAyril(db, kullanici.id, parametre.id, parametre.isEmriId),
  }),
  // 1979 (2003 c): adımın plandaki payları ve ilerlemesi; katılımı gören okur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/paylar',
    yetki: KATILIM_OKUMA,
    parametre: isEmriParametresi,
    cevap: adimPaylariCevabi,
    isle: ({ db, parametre }) => adimPaylari(db, parametre.id, parametre.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/makine-ekle',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    govde: makineEkleGovdesi,
    cevap: emirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => makineEkle(db, kullanici.id, parametre.id, parametre.isEmriId, govde.makineId),
  }),
  // 647 a: sayım aşımı izi; katılımı gören okur.
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/asimlar',
    yetki: KATILIM_OKUMA,
    parametre: isEmriParametresi,
    cevap: asimlarCevabi,
    isle: ({ db, parametre }) => asimlar(db, parametre.id, parametre.isEmriId),
  }),
];

// Hatalı parça (1033 a, 1034): operatör nedeni ve adedi verir, kol (ya da emre adım) aynı işlemde açılır; yinelenirse iki kol açılırdı.
// Kayıtları emri okuyan ve Kalite Merkezi okur; rework adımını kalite kararından sonra planlama doldurur.
const hataliUclari = [
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/hatali',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    kilitlenmedeYinele: true,
    parametre: emirParametresi,
    govde: hataliGovdesi,
    cevap: hataliCevabi,
    isle: ({ db, kullanici, parametre, govde }) => hataliKaydet(db, kullanici.id, parametre.id, govde, islemVarMi(kullanici, SAYIM_DUZELTME_ISLEMI)),
  }),
  // 4637 D6 (Hatalı −1): operatörün kendi son kaydı; tuş adaydan açılır, komut aynı koşulları kilit altında yeniden okur.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/terminal-vardiyasi',
    yetki: KATILIM_OKUMA,
    sorgu: terminalVardiyaSorgusu,
    cevap: terminalVardiyaCevabi,
    isle: ({ db, kullanici, sorgu }) => terminalVardiyasi(db, kullanici.id, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/sik-nedenler',
    yetki: KATILIM_OKUMA,
    sorgu: sikNedenlerSorgusu,
    cevap: sikNedenlerCevabi,
    isle: ({ db, kullanici, sorgu }) => sikNedenler(db, kullanici.id, sorgu.istasyon),
  }),
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/:id/hatali-kayitlari/iptal-adayi',
    yetki: 'terminal.uret',
    parametre: emirParametresi,
    sorgu: hataliIptalAdayiSorgusu,
    cevap: hataliIptalAdayiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => hataliIptalAdayi(db, kullanici.id, parametre.id, sorgu.isEmriId),
  }),
  uc({
    yontem: 'POST',
    yol: '/uretim-emirleri/:id/hatali-kayitlari/:kayitId/iptal',
    yetki: 'terminal.uret',
    tekrarKorumali: true,
    parametre: hataliIptalParametresi,
    cevap: hataliIptalCevabi,
    isle: ({ db, kullanici, parametre, denetimEki }) => hataliKaydiIptal(db, kullanici.id, parametre.id, parametre.kayitId, denetimEki),
  }),
  uc({
    yontem: 'GET',
    yol: '/hatali-parcalar',
    yetki: { biri: EMRIN_HATALILARI_OKUMA },
    sorgu: hataliListeSorgusu,
    cevap: hataliListeCevabi,
    isle: async ({ db, kullanici, sorgu }) => {
      if (sorgu.emirId === undefined && !HATALI_OKUMA_ISLEMLERI.some((i) => islemVarMi(kullanici, i))) throw yetkiYok();
      return { kayitlar: await hataliKayitlari(db, { acik: sorgu.acik === '1', emirId: sorgu.emirId ?? null }) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/rework-adimi',
    yetki: 'uretim-emirleri.adim-yaz',
    tekrarKorumali: true,
    parametre: isEmriParametresi,
    govde: reworkAdimiGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await isEmri.reworkAdimiYaz(db, kullanici, parametre.id, parametre.isEmriId, govde);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
];

// Onaylı kapanış (1072 a, 1078 a): kalite onayı ve reddi kapanis-kalite, müdürün işleri kapanis-onay.
// Aynı kişi iki işleme sahipse iki onayı da verir (1077 b).
const KAPANIS_OKUMA = { biri: KAPANIS_OKUMA_ISLEMLERI } as const;
const kapanisUclari = [
  uc({
    yontem: 'GET',
    yol: '/kapanislar',
    yetki: KAPANIS_OKUMA,
    sorgu: kapanislarSorgusu,
    cevap: kapanisListeCevabi,
    isle: ({ db, sorgu }) => kapanislar(db, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/adimli-emirler/:id/kapanis',
    yetki: KAPANIS_OKUMA,
    parametre: emirParametresi,
    cevap: kapanisCevabi,
    isle: ({ db, parametre }) => kapanis(db, parametre.id),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/kalite-onay',
    yetki: 'uretim-emirleri.kapanis-kalite',
    parametre: emirParametresi,
    govde: kapanisOnayGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisOnayla(db, kullanici, parametre.id, 'kalite', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/kalite-ret',
    yetki: 'uretim-emirleri.kapanis-kalite',
    parametre: emirParametresi,
    govde: kapanisRetGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisReddet(db, kullanici, parametre.id, 'kalite', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/mudur-onay',
    yetki: 'uretim-emirleri.kapanis-onay',
    parametre: emirParametresi,
    govde: kapanisOnayGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisOnayla(db, kullanici, parametre.id, 'mudur', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/mudur-ret',
    yetki: 'uretim-emirleri.kapanis-onay',
    parametre: emirParametresi,
    govde: kapanisRetGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisReddet(db, kullanici, parametre.id, 'mudur', govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/muaf',
    yetki: 'uretim-emirleri.kapanis-onay',
    parametre: emirParametresi,
    govde: kapanisMuafGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisMuafTut(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapanis/geri-ac',
    yetki: 'uretim-emirleri.kapanis-onay',
    parametre: emirParametresi,
    govde: kapanisGeriAcGovdesi,
    cevap: kapanisCevabi,
    isle: ({ db, kullanici, parametre, govde }) => kapanisGeriAc(db, kullanici, parametre.id, govde),
  }),
  // 1064: hatalı parça kararıyla duran emri planlama kapatır; emir sağlamsız biter ve kapanış onayına düşer (1079 a).
  uc({
    yontem: 'POST',
    yol: '/adimli-emirler/:id/kapat',
    yetki: 'uretim-emirleri.iptal',
    parametre: emirParametresi,
    govde: emirKapatGovdesi,
    cevap: adimliEmirCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await emirKapat(db, kullanici, parametre.id, govde.surum);
      return { emir: await isEmri.adimliGorunum(db, parametre.id) };
    },
  }),
];

// Dış işlem emri (2428): ayrıntıyı emri okuyan görür (fason yetkilisi dahil); elle açma ve iptal fason yetkisiyle (2428 varsayım 1).
// Stoktaki partinin belgesi stok ucundan açılır (parti stokta denetlenir); burada yalnız emrin fason adımı.
const disIslemEmriUclari = [
  uc({
    yontem: 'GET',
    yol: '/dis-islem-emirleri/:id',
    yetki: ADIMLI_OKUMA,
    parametre: disIslemEmriParametresi,
    cevap: disIslemEmriCevabi,
    isle: async ({ db, parametre }) => ({ disIslemEmri: await dieOku(db, parametre.id) }),
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-islem-emirleri',
    yetki: 'uretim-emirleri.fason',
    tekrarKorumali: true,
    govde: disIslemEmriAcGovdesi,
    cevap: disIslemEmriCevabi,
    isle: async ({ db, kullanici, govde }) => {
      const { id } = await dieAc(db, kullanici.id, { kaynak: 'emir', isEmriId: govde.isEmriId, aciklama: govde.aciklama || null }, { acilis: 'elle' });
      return { disIslemEmri: await dieOku(db, id) };
    },
  }),
  uc({
    yontem: 'POST',
    yol: '/dis-islem-emirleri/:id/iptal',
    yetki: 'uretim-emirleri.fason',
    tekrarKorumali: true,
    parametre: disIslemEmriParametresi,
    govde: disIslemEmriIptalGovdesi,
    cevap: disIslemEmriCevabi,
    isle: async ({ db, kullanici, parametre, govde }) => {
      await dieIptal(db, kullanici.id, parametre.id, govde.surum);
      return { disIslemEmri: await dieOku(db, parametre.id) };
    },
  }),
];

// 4213: Üretim Terminali başlatma ve bitirme kuralları. Terminal kipi bilmek için okur (ADR 0007 md 4: oturum ucu değil; terminal,
// kipi yazan ve emir hazırlığını okuyan); yazma yönetici ve üretim müdüründe (karar 3).
const terminalKuraliUclari = [
  uc({
    yontem: 'GET', yol: '/uretim-emirleri/terminal-kurallari', yetki: { biri: ['terminal.uret', TERMINAL_KURALI_ISLEMI, ...ADIMLI_OKUMA_ISLEMLERI] },
    cevap: terminalKurallariCevabi, isle: ({ db, kullanici }) => terminalKurallari(db, kullanici),
  }),
  uc({
    yontem: 'POST', yol: '/uretim-emirleri/terminal-kurallari/:anahtar/degistir', yetki: TERMINAL_KURALI_ISLEMI, tekrarKorumali: true, parametre: terminalKuraliParametresi,
    govde: terminalKuraliGovdesi, cevap: terminalKuraliSatiri,
    isle: ({ db, kullanici, parametre, govde }) => terminalKuraliniDegistir(db, kullanici, parametre.anahtar, govde.deger, govde.beklenen),
  }),
  // 4273: hazırlık maddesinin etkisi ve ön ayar (yalnız yönetici; servis denetler).
  uc({
    yontem: 'POST', yol: '/uretim-emirleri/terminal-kurallari/madde/:kod/etki', yetki: TERMINAL_KURALI_ISLEMI, tekrarKorumali: true,
    parametre: terminalMaddeParametresi, govde: terminalMaddeEtkiGovdesi, cevap: terminalMaddeSatiri,
    isle: ({ db, kullanici, parametre, govde }) => maddeEtkisiniDegistir(db, kullanici, parametre.kod, govde.etki, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/uretim-emirleri/terminal-kurallari/on-ayar', yetki: TERMINAL_KURALI_ISLEMI, tekrarKorumali: true,
    govde: terminalOnAyarGovdesi, cevap: terminalOnAyarCevabi, isle: ({ db, kullanici, govde }) => onAyarUygula(db, kullanici, govde.on),
  }),
  // 4273 madde 6: terminalin sorduğu engelin gerekçesi.
  uc({
    yontem: 'POST', yol: '/uretim-emirleri/:id/terminal-gecis', yetki: 'terminal.uret', tekrarKorumali: true, parametre: emirParametresi,
    govde: terminalGecisGovdesi, cevap: alismaKisiKartiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => terminalGecisYaz(db, kullanici.id, parametre.id, govde),
  }),
  // 4271: geçilen kurallar (Arkon Ayarlar › Üretim Terminali) ve ortak cihazda kişi kartsız işlemin izi.
  uc({
    yontem: 'GET', yol: '/uretim-emirleri/alisma-gecisleri', yetki: { biri: [TERMINAL_KURALI_ISLEMI, ...ADIMLI_OKUMA_ISLEMLERI] }, sorgu: alismaGecisleriSorgusu,
    cevap: alismaGecisleriCevabi, isle: ({ db, sorgu }) => alismaGecisleri(db, sorgu.onceki ?? null),
  }),
  uc({
    yontem: 'POST', yol: '/uretim-emirleri/:id/alisma-kisi-karti', yetki: 'terminal.uret', tekrarKorumali: true, parametre: emirParametresi,
    govde: alismaKisiKartiGovdesi, cevap: alismaKisiKartiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => alismaKisiKartiYaz(db, kullanici.id, parametre.id, govde),
  }),
];

export const uclar = [
  ...aramaUclari, ...isAcmaUclari, ...alternatifSecimiUclari, ...haftalikRaporUclari, ...emirUclari, ...adimliUclar, ...katilimUclari, ...adimKomutUclari, ...hataliUclari, ...reworkOnerisiUclari, ...bekleyenIslerUclari, ...kaynaktaMuayeneUclari, ...kapanisUclari, ...disIslemEmriUclari,
  ...terminalKuraliUclari, ...ogrenilenUclari,
];
