import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import {
  teklifIstekFormuCevabi, teklifIstekFormuKaydetGovdesi,
  kabulZarfiCevabi, kalemZarflariCevabi, kabulZarfiParametresi, kabulZarfiSorgusu,
  acilisCevabi, disOperasyonlarCevabi, disOperasyonAyrintisiCevabi, disOperasyonParametresi, fasonSureleriCevabi, fasonSureleriSorgusu, ayarlarKaydetGovdesi, onayKisileriCevabi, hizliAcGovdesi, talebimiDuzenleGovdesi, onayiKaldirGovdesi, fiyatGecerliGovdesi, talebimGuncellemeGovdesi, alternatifIzniGovdesi, talebimSemasi, taleplerimCevabi, taleplerimSorgusu, ayarlarSemasi, firmaParametresi, firmaSecenekleriCevabi, firmaSecenekleriSorgusu, katalogKaydetGovdesi, malzemeSecenekleriCevabi, malzemeSecenekleriSorgusu, katalogSemasi, katalogSilGovdesi, talepGovdesi, acikEmirlerCevabi, projeSecenekleriCevabi, talepKategorileriCevabi, onTalepleriCevabi, inceleCevabi, onTalepYoksayGovdesi, onTalepGeriAlGovdesi,
  iptaliGeriAlCevabi, iptaliGeriAlGovdesi, siparisDuzenlemesiCevabi, duzenlemeyeAcGovdesi, duzenlemeyeAcCevabi, talepAyirGovdesi, kismiOnayGovdesi, parcaliOnayaGonderGovdesi, parcaliOnayaGonderCevabi, talepBirlestirGovdesi, satinAlmaOzetiCevabi, degerlendirmeCevabi, onayButcesiCevabi, kartAyrintilariCevabi, stokYokIstekleriCevabi, odemePlaniGovdesi, siparisTakibiCevabi, siparisBelgeleriCevabi, siparisBelgesiGovdesi, siparisBelgesiParametresi, siparisSatiriParametresi, siparisFaturalariCevabi, siparisFaturalariSorgusu, siparisFaturasiGovdesi, siparisKalemiDegistirGovdesi, siparisKapatGovdesi, siparisLogoBekletGovdesi, teslimYontemiGovdesi, talepKaydetGovdesi, talepParametresi, talepSemasi, talepSureciSemasi, talepSilGovdesi, tamamCevabi, tedarikciKaydetGovdesi, tedarikciSemasi,
  siparisGrubuAyirGovdesi, siparisGrubuBirlestirGovdesi, siparisGrubuParametresi, siparisGrubuSemasi,
  tedarikTerminiKaydetGovdesi, tedarikTerminiKaydetCevabi, ertelemeNotuGovdesi, ertelemeNotuCevabi, tedarikTerminleriCevabi, siparisVerGovdesi, siparisOnerisiKararGovdesi, kararOnayiGovdesi, talepOnayiKararGovdesi, teklifFirmasiBaglaGovdesi, kalemFormBilgileriGovdesi, onayaGonderGovdesi, siparisDegistirGovdesi, siparisOnerisiGeriAlGovdesi,
  butceKullanimiCevabi, butceKullanimiSorgusu, kgFiyatiEkleGovdesi, kgFiyatiIptalGovdesi, kgFiyatiParametresi, kgFiyatiGecmisiCevabi, kgFiyatiGecmisiSorgusu, kgFiyatlariCevabi, malzemeKgFiyatlariCevabi, malzemeKgFiyatlariSorgusu,
  emirOnerileriCevabi, emirOnerileriSorgusu,
  faturaEslemesiCevabi, faturaEslemesiKaydetGovdesi, faturaEslemesiParametresi, onayliListeCevabi,
  talepCizimiDosyaParametresi, talepCizimiGovdesi, talepCizimiSecGovdesi, talepCizimleriCevabi, cizimSeciciCevabi, cizimSeciciSorgusu, seciciDosyalariCevabi, seciciDosyalariSorgusu, seciciKlasorParametresi, seciciKlasorlerCevabi, tedarikciEkiDosyaParametresi, tedarikciEkiParametresi, teklifEkiDosyaParametresi, teklifEkiGovdesi, teklifEkiParametresi, teklifEkleriCevabi, sartnameEkiCevabi, sartnameEkiParametresi,
  kdvSecenekleriCevabi, kdvSecenekleriSorgusu,
} from '#paylasilan/sozlesme/satin-alma.ts';
import { satinAlmaAnaliziCevabi } from '#paylasilan/sozlesme/satin-alma-analiz.ts';
import { kisiSecimCevabi, kisiSecimSorgusu } from '#paylasilan/sozlesme/kisiler.ts';
import { z } from 'zod';
import { kisiSecimAra } from '../kisiler/disari.ts';
import { satinAlmaAnalizi } from './analiz.ts';
import { CIZIM_OKUYAN_ISLEMLER, CIZIM_YAZAN_ISLEMLER, FIYAT_GOREN_ISLEMLER, KG_FIYATI_OKUR } from './kurallar.ts';
import { emirOnerileri } from './emir-onerileri.ts';
import { kategoriUclari } from './kategori/uclar.ts';
import * as servis from './servis.ts';
import * as istekFormu from './teklif-istek-formu.ts';
import { satinAlmaBelgesiDosyasi, satinAlmaBelgesiKagidi, siparisSartnamesi, teklifFormuKaydet } from './belge-pdf.ts';
import { sartnameDosyasi, sartnameEkiBagla, sartnameEkiKaldir } from './sartname-eki.ts';
import { belgeyiOrtakDosyayaYaz, belgeyiOrtakDosyayaYazmayiDene } from './ortak-dosya-kaydi.ts';
import { belgeOrtakDosyaCevabi, belgeOrtakDosyaGovdesi } from '#paylasilan/sozlesme/satin-alma-ortak-dosya.ts';
import {
  belgeEpostasiGecmisiCevabi, belgeEpostasiGonderGovdesi, belgeEpostasiHazirligiCevabi, belgeEpostasiSorgusu, belgeEpostasiTaslagiCevabi, satinAlmaBelgesiParametresi,
  satinAlmaBelgesiKagidiCevabi,
  satinAlmaBelgesiSorgusu,
  teklifFormuKaydetGovdesi,
  teklifFormuKaydiCevabi,
} from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { belgeEpostasiGecmisi, belgeEpostasiGonder, belgeEpostasiHazirlik, belgeEpostasiTaslagi } from './belge-epostasi.ts';
import { kokNedenYazIsle, teslimPerformansi } from './teslim-performansi.ts';
import { siparisDegerlendirCevabi, siparisDegerlendirGovdesi, siparisDegerlendirmeParametresi, siparisDegerlendirmesiSemasi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { kokNedenYazCevabi, kokNedenYazGovdesi, teslimPerformansiCevabi, teslimPerformansiSorgusu } from '#paylasilan/sozlesme/teslim-performansi.ts';

const katalogParametresi = z.object({ id: z.guid() });

// 215 a: maliyet okuyan (müdür, muhasebe/finans) kg fiyatını görür, değiştiremez. 3401-1 a: yalnız satin-alma.oku açmaz (KG_FIYATI_OKUR, kurallar.ts).
// Fiyat tutan uçlar (analiz, bütçe, karşılaştırma) fiyat görene açıktır; planlama bunları 403 alır, ekranı kilit notunu çizer.
const FIYAT_ANALIZI = ['satin-alma.fiyat-oku', 'satin-alma.yaz'] as const;
// 534 1 a: tedarik terminini satın almayı yazan ve planı yazan girer (Planlama ekranındaki giriş de bu uca gelir); yeni işlem yok.
const TERMIN_YAZAR = ['satin-alma.yaz', 'plan.yaz'] as const;
// K8 a (2077-3 a): muhasebe fatura-sipariş bağını yalnız bu dar işlemle kurar, satın alma kaydı yazmaz.
const FATURA_BAGLAR = ['satin-alma.yaz', 'satin-alma.fatura-bagla'] as const;

// Tekrar korumalı (#188): talep açma, katalog kaydı ve teslim alma. Cevabı yitirilen komut aynı kimlikle yeniden gönderilince
// ilk cevap döner; kimliksiz gönderim 400 alır.
export const uclar = [
  ...kategoriUclari,
  // İkinci menü sayaçları (şartname): oturum yeter, sayıyı kullanıcının yetkisine göre sunucu süzer.
  // Ana sayfa pano kartları (kart #489): oturum yeter, sayıyı kullanıcının işlemlerine göre sunucu süzer.
  // 4324 D2: tedarikçi teslim performansı (OTD, In-Full, OTIF); fiyat taşımaz, satın almayı okuyan görür.
  uc({ yontem: 'GET', yol: '/satin-alma/teslim-performansi', yetki: 'satin-alma.oku', sorgu: teslimPerformansiSorgusu, cevap: teslimPerformansiCevabi,
    isle: ({ db, sorgu }) => teslimPerformansi(db, sorgu) }),
  uc({ yontem: 'POST', yol: '/satin-alma/teslim-performansi/kok-neden', yetki: 'satin-alma.yaz', govde: kokNedenYazGovdesi, cevap: kokNedenYazCevabi,
    isle: ({ db, kullanici, govde }) => kokNedenYazIsle(db, kullanici, govde) }),
  uc({ yontem: 'GET', yol: '/satin-alma/ozet', yetki: 'oturum', sahiplik: 'yok', cevap: satinAlmaOzetiCevabi, isle: ({ db, kullanici }) => servis.panoOzeti(db, kullanici) }),
  // Dış operasyonlar sayfası (kart #542, D1 a): satın almayı okuyan ya da yazan görür.
  uc({
    yontem: 'GET', yol: '/satin-alma-dis-operasyonlar', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] }, cevap: disOperasyonlarCevabi,
    isle: ({ db }) => servis.disOperasyonlar(db),
  }),
  // 2428: dış işlem emri ayrıntısı ve satın alma bağı; liste ile aynı yetki.
  uc({
    yontem: 'GET', yol: '/satin-alma-dis-operasyonlar/:dieId', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] },
    parametre: disOperasyonParametresi, cevap: disOperasyonAyrintisiCevabi,
    isle: ({ db, parametre }) => servis.disOperasyonAyrintisi(db, parametre.dieId),
  }),
  // 2151 (2151-1 b): Analiz sayfası; yalnız okur, dış operasyonlarla aynı yetki.
  uc({
    yontem: 'GET', yol: '/satin-alma-analiz', yetki: { biri: FIYAT_ANALIZI }, cevap: satinAlmaAnaliziCevabi,
    isle: ({ db }) => satinAlmaAnalizi(db),
  }),
  // 3279 a: Tedarikçiler > Onaylı liste ve teklif rehberi; yalnız okur, Satın Alma ekranını gören görür (yeni işlem yok, Risk 3279 V1).
  uc({
    yontem: 'GET', yol: '/satin-alma-onayli-liste', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla', 'satin-alma.ayar'] },
    cevap: onayliListeCevabi, isle: ({ db }) => servis.onayliListe(db),
  }),
  // Fason süre ve termin grafikleri: dış operasyonlar sayfasıyla aynı yetki.
  uc({
    yontem: 'GET', yol: '/satin-alma-fason-sureleri', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] }, sorgu: fasonSureleriSorgusu, cevap: fasonSureleriCevabi,
    isle: ({ db, sorgu }) => servis.fasonSureleri(db, sorgu.sonGun),
  }),
  // İş kutusu kartı (kart #435): stokta karşılanamayan istekler, salt okunur; yalnız satın alma yazıcısı görür.
  uc({ yontem: 'GET', yol: '/satin-alma-stok-yok-istekleri', yetki: 'satin-alma.yaz', cevap: stokYokIstekleriCevabi, isle: ({ db }) => servis.stokYokIstekleri(db) }),
  uc({ yontem: 'GET', yol: '/satin-alma-menu-sayaclari', yetki: 'oturum', sahiplik: 'yok', cevap: ikinciMenuSayacSemasi, isle: ({ db, kullanici }) => servis.menuSayaclari(db, kullanici) }),
  // Açılış: satın almanın ekranı, role göre süzülmüş bütün (SAT-53, SAT-65). Yalnız talep açabilen buraya giremez (#375):
  // bütçe, onay limiti, kur ve teklifler talep edene gitmez; o kendi taleplerini ana sayfadaki uçtan görür.
  uc({
    yontem: 'GET', yol: '/satin-alma-acilis', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla', 'satin-alma.ayar'] }, cevap: acilisCevabi,
    isle: ({ db, kullanici }) => servis.acilis(db, kullanici),
  }),
  // Ana sayfa (#375): kişinin kendi talepleri, fiyatsız ve tedarikçisiz.
  uc({
    yontem: 'GET', yol: '/satin-alma-taleplerim', yetki: 'satin-alma.talep-ac', sorgu: taleplerimSorgusu, cevap: taleplerimCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.taleplerim(db, kullanici, sorgu.sinir, sorgu.kapsam, sorgu.sonra),
  }),
  // 4414: talep sayfası (Talepler, talep açan herkes). Firma ve not yalnız satin-alma.oku, fiyat yalnız fiyat görende (servis süzer).
  uc({
    yontem: 'GET', yol: '/satin-alma-taleplerim/:id/surec', yetki: 'satin-alma.talep-ac', parametre: talepParametresi, cevap: talepSureciSemasi,
    isle: ({ db, kullanici, parametre }) => servis.talepSureci(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/hizli-ac', yetki: 'satin-alma.talep-ac', govde: hizliAcGovdesi, cevap: talebimSemasi,
    tekrarKorumali: true,
    isle: async ({ db, kullanici, govde, denetimEki }) => servis.acilistaIncele(db, kullanici, await servis.hizliAc(db, kullanici, govde, denetimEki)),
  }),
  // 898 a, 903 a: ön talepler talep açabilen herkese açıktır (yeni işlem yok); yoksayma ve geri alma ayrı komuttur.
  // 3437 a (dilim 2): talep formunda kalemin kabul sınırı kartın alternatif zarfından gelir; satın alma da aynı zarfı okur.
  uc({
    yontem: 'GET', yol: '/satin-alma-kabul-zarfi/:no', yetki: { biri: ['satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.yaz'] },
    parametre: kabulZarfiParametresi, sorgu: kabulZarfiSorgusu, cevap: kabulZarfiCevabi,
    isle: ({ db, parametre, sorgu }) => servis.kabulZarfi(db, parametre.no, sorgu.uretimEmriId ?? null),
  }),
  // 3437 a (dilim 3a): teklif formu kalemlerin daraltılmış zarfını okur (alternatif satırı); teklifi gören satın alma okur.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/kalem-zarflari', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] },
    parametre: talepParametresi, cevap: kalemZarflariCevabi, isle: ({ db, parametre }) => servis.kalemZarflari(db, parametre.id),
  }),
  uc({ yontem: 'GET', yol: '/satin-alma-on-talepleri', yetki: 'satin-alma.on-talep', cevap: onTalepleriCevabi, isle: ({ db, kullanici }) => servis.onTalepleri(db, kullanici) }),
  uc({
    yontem: 'POST', yol: '/satin-alma-on-talepleri/yoksay', yetki: 'satin-alma.on-talep', govde: onTalepYoksayGovdesi, cevap: tamamCevabi,
    isle: ({ db, kullanici, govde }) => servis.onTalepYoksay(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-on-talepleri/geri-al', yetki: 'satin-alma.on-talep', govde: onTalepGeriAlGovdesi, cevap: tamamCevabi,
    isle: ({ db, kullanici, govde }) => servis.onTalepGeriAl(db, kullanici, govde.id),
  }),
  // 4507 (madde 6): satın alma talebi açınca işleme alınır; kimin sayılacağını servis belirler (rolündeki satin-alma.yaz ya da vekalet).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/incele', yetki: 'satin-alma.yaz', parametre: talepParametresi, cevap: inceleCevabi,
    isle: ({ db, kullanici, parametre }) => servis.talepIncele(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/ac', yetki: 'satin-alma.talep-ac', govde: talepGovdesi, cevap: talepSemasi,
    tekrarKorumali: true,
    denetim: 'govdesiz',
    isle: async ({ db, kullanici, govde, denetimEki }) => servis.acilistaIncele(db, kullanici, await servis.talepFormdanAc(db, kullanici, govde, denetimEki)),
  }),
  // Kaydet en zayıf işlemi ister; gereken işlemi değişikliğin türü belirler (V-33).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/kaydet', yetki: 'satin-alma.talep-ac', parametre: talepParametresi, govde: talepKaydetGovdesi,
    cevap: talepSemasi, denetim: 'govdesiz',
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.talepKaydet(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 2871-1 a: talep eden kendi taslağını Taleplerim'den düzenler; sahiplik ve durum servisde (SAT-79). Kaydet ucunun izin verdiğinin alt kümesidir.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/talebimi-duzenle', yetki: 'satin-alma.talep-ac', parametre: talepParametresi,
    govde: talebimiDuzenleGovdesi, cevap: talebimSemasi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.talebimiDuzenle(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 2876 (2871-1 b): teklif toplanırken sahibi güncelleme talebi açar; var olan talep-ac işlemi, yeni işlem yok.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/guncelleme-ac', yetki: 'satin-alma.talep-ac', parametre: talepParametresi,
    govde: talebimGuncellemeGovdesi, cevap: talebimSemasi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.guncellemeAc(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 3437 a (dilim 3b-1): talep eden şartlı alternatifi onaylar ya da reddeder; sahiplik, aşama ve alternatifin güncelliği serviste.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/alternatif-izni', yetki: 'satin-alma.talep-ac', parametre: talepParametresi,
    govde: alternatifIzniGovdesi, cevap: talebimSemasi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => servis.alternatifIzni(db, kullanici, parametre.id, govde),
  }),
  // 2413 a: elle durum değiştirme yalnız "İptali geri al"dır; iptal etmekle aynı işlem.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/iptali-geri-al', yetki: 'satin-alma.yaz', parametre: talepParametresi, govde: iptaliGeriAlGovdesi,
    cevap: iptaliGeriAlCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.iptaliGeriAl(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 4658 D2: siparişi verilmiş teklifi "Düzenlemeye aç"; pencere önce engeli ve uyarıları okur. İşlem iptal ve iptali geri almayla aynı.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/siparis-duzenlemesi', yetki: 'satin-alma.yaz', parametre: talepParametresi, cevap: siparisDuzenlemesiCevabi,
    isle: ({ db, parametre }) => servis.siparisDuzenlemesi(db, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/duzenlemeye-ac', yetki: 'satin-alma.yaz', parametre: talepParametresi, govde: duzenlemeyeAcGovdesi,
    cevap: duzenlemeyeAcCevabi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.siparisiDuzenlemeyeAc(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 2414 a: talepleri birleştirme ve ayırma; teklif ve karar yokken (V2 a), satın almanın işi.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/birlestir', yetki: 'satin-alma.yaz', govde: talepBirlestirGovdesi, cevap: talepSemasi,
    isle: async ({ db, kullanici, govde }) => servis.acilistaIncele(db, kullanici, await servis.talepleriBirlestir(db, kullanici, govde)),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/ayir', yetki: 'satin-alma.yaz', parametre: talepParametresi, govde: talepAyirGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.talepAyir(db, kullanici, parametre.id, govde),
  }),
  // 4217-2 D2: siparişleri tek üst belgede (grup) toplamak ve ayırmak sipariş vermekle aynı işlemdir. Kimlik istemcide üretilir (çift basış aynı grubu iki kez açmaz).
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-gruplari', yetki: 'satin-alma.yaz', govde: siparisGrubuBirlestirGovdesi, cevap: siparisGrubuSemasi,
    isle: ({ db, kullanici, govde }) => servis.siparisGrubuBirlestir(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-gruplari/:id/ayir', yetki: 'satin-alma.yaz', parametre: siparisGrubuParametresi, govde: siparisGrubuAyirGovdesi,
    cevap: siparisGrubuSemasi, isle: ({ db, kullanici, parametre, govde }) => servis.siparisGrubuAyir(db, kullanici, parametre.id, govde),
  }),
  // 4217 D2b-2: Logo fiş iptalini kesin reddettiyse ayırma isteği geri alınır; grup Logo'da açık kalır.
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-gruplari/:id/ayirma-geri-al', yetki: 'satin-alma.yaz', parametre: siparisGrubuParametresi, govde: z.object({}).strict(),
    cevap: siparisGrubuSemasi, isle: ({ db, kullanici, parametre }) => servis.siparisGrubuAyirmaGeriAl(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-gruplari/:id', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] }, parametre: siparisGrubuParametresi,
    cevap: siparisGrubuSemasi, isle: ({ db, parametre }) => servis.siparisGrubuOku(db, parametre.id),
  }),
  // 3590 (P1, S1): seçilen kalemler onaya, kalanlar yeni talebe; tek komut, tek işlem. Ayırma yeni talep açtığı için tekrar korumalı.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/parcali-onaya-gonder', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: parcaliOnayaGonderGovdesi, cevap: parcaliOnayaGonderCevabi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.parcaliOnayaGonder(db, kullanici, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/sil', yetki: 'satin-alma.talep-ac', parametre: talepParametresi, govde: talepSilGovdesi,
    cevap: tamamCevabi, isle: ({ db, kullanici, parametre, govde }) => servis.talepSil(db, kullanici, parametre.id, govde.surum),
  }),
  // 4425 E5: Teklif Talep Formu ve Sipariş Emri sunucuda üretilen PDF'i (e-postaya eklenenle aynı); Sipariş Emri yalnız fiyat görene.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/belgeler/:tur/pdf', yetki: 'satin-alma.yaz', parametre: satinAlmaBelgesiParametresi,
    sorgu: satinAlmaBelgesiSorgusu, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre, sorgu }) => satinAlmaBelgesiDosyasi(db, kullanici, { tur: parametre.tur, talepId: parametre.id, firmaId: sorgu.firmaId ?? null, surum: sorgu.surum ?? null, sartname: sorgu.sartname !== 'hayir', ...(sorgu.taslak ? { taslak: sorgu.taslak } : {}) }),
  }),
  // 4517 a: indirilen PDF talebin Ortak Dosyalar klasörüne de yazılır (GET yazamaz; istemci indirme bitince çağırır). Yetki PDF ucuyla aynı.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/belgeler/:tur/ortak-dosyaya-kaydet', yetki: 'satin-alma.yaz', tekrarKorumali: true,
    parametre: satinAlmaBelgesiParametresi, govde: belgeOrtakDosyaGovdesi, cevap: belgeOrtakDosyaCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => belgeyiOrtakDosyayaYaz(db, kullanici, {
      tur: parametre.tur, talepId: parametre.id, firmaId: govde.firmaId, surum: null, sartname: govde.sartname !== false,
      ...(govde.taslak ? { taslak: govde.taslak } : {}),
    }, denetimEki),
  }),
  // 4441 D8: pencerenin kâğıdı PDF'in modeliyle (ekran PDF'le aynı çizilir); yetki ve fiyat kuralı PDF ucuyla aynı.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/belgeler/:tur/kagit', yetki: 'satin-alma.yaz', parametre: satinAlmaBelgesiParametresi,
    sorgu: satinAlmaBelgesiSorgusu, cevap: satinAlmaBelgesiKagidiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => satinAlmaBelgesiKagidi(db, kullanici, { tur: parametre.tur, talepId: parametre.id, firmaId: sorgu.firmaId ?? null, surum: null, ...(sorgu.taslak ? { taslak: sorgu.taslak } : {}) }),
  }),
  // 4551 a: Teklif Talep Formu'nun yan panel kaydı (bu talep için metinler; firmalı formda son tarih teklif isteğine).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teklif-formu', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: teklifFormuKaydetGovdesi, cevap: teklifFormuKaydiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => teklifFormuKaydet(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 4425 E6: belgeyi sistemden e-postayla gönderme penceresi: hazırlık (kime firma kartından, şablon dolu), gönder (kuyruğa) ve geçmiş.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/belge-epostasi/:tur', yetki: 'satin-alma.yaz', parametre: satinAlmaBelgesiParametresi,
    sorgu: belgeEpostasiSorgusu, cevap: belgeEpostasiHazirligiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => belgeEpostasiHazirlik(db, kullanici, parametre.tur, parametre.id, sorgu.firmaId),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/belge-epostasi/:tur/gecmis', yetki: 'satin-alma.yaz', parametre: satinAlmaBelgesiParametresi,
    sorgu: belgeEpostasiSorgusu, cevap: belgeEpostasiGecmisiCevabi,
    isle: ({ db, parametre, sorgu }) => belgeEpostasiGecmisi(db, parametre.tur, parametre.id, sorgu.firmaId),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/belge-epostasi/:tur/gonder', yetki: 'satin-alma.yaz', tekrarKorumali: true,
    parametre: satinAlmaBelgesiParametresi, govde: belgeEpostasiGonderGovdesi, cevap: belgeEpostasiGecmisiCevabi,
    // 4517 a: gönderilen belge Ortak Dosyalar'a da yazılır; yazılamazsa gönderim sürer (açılamayan listesi).
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const c = await belgeEpostasiGonder(db, kullanici, parametre.tur, parametre.id, govde);
      await belgeyiOrtakDosyayaYazmayiDene(db, kullanici, { tur: parametre.tur, talepId: parametre.id, firmaId: govde.firmaId, surum: govde.surum, sartname: govde.sartname !== false }, denetimEki);
      return c;
    },
  }),
  // Gönderilemezken kişinin kendi programında açacağı ekli taslak (.eml); talep kaydını değiştirmez (yüklenen dosyanın geçici bağı dışında).
  // 4517 a: taslaktaki belge Ortak Dosyalar'a da yazılır; aynı içerik ikinci kez yazılmaz, yazılamazsa taslak yine iner.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/belge-epostasi/:tur/taslak', yetki: 'satin-alma.yaz',
    parametre: satinAlmaBelgesiParametresi, govde: belgeEpostasiGonderGovdesi, cevap: belgeEpostasiTaslagiCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const c = await belgeEpostasiTaslagi(db, kullanici, parametre.tur, parametre.id, govde);
      await belgeyiOrtakDosyayaYazmayiDene(db, kullanici, { tur: parametre.tur, talepId: parametre.id, firmaId: govde.firmaId, surum: govde.surum, sartname: govde.sartname !== false }, denetimEki);
      return c;
    },
  }),
  // 3574-1, S2 a: siparişi satın almayı yazan verir; onaya düşen sipariş öneri olarak bekler. Para kararıdır: gövde fiyatla denetime girer (kart #212).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-ver', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: siparisVerGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.siparisVer(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 4661 a: kayıtlı olmayan tedarikçinin teklifi kayıtlı firmaya bağlanır; sipariş ancak kayıtlı firmaya verilir.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/firma-bagla', yetki: 'satin-alma.yaz',
    parametre: teklifEkiParametresi, govde: teklifFirmasiBaglaGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.teklifFirmasiBagla(db, kullanici, parametre.id, parametre.teklifId, govde),
  }),
  // S2 a, R5: onaya düşen siparişi onay yetkilisi onaylar ya da reddeder; dört göz ve onay kademesi servisde.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-onerisi-karari', yetki: 'satin-alma.onayla', parametre: talepParametresi,
    govde: siparisOnerisiKararGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.siparisOnerisiKarari(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 4441 a madde 7: Teklif Talep Formu'nun kalem bilgisi (istenen teslim, forma özel açıklama); formu basan satın almayı yazan.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/form-kalemleri', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: kalemFormBilgileriGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.kalemFormBilgileriniYaz(db, kullanici, parametre.id, govde),
  }),
  // 4416 a: talep onayı (tek adım). Dört göz, vekalet ve sıra servisde; ayar kapalıyken de bekleyen talep karar alır.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/talep-onayi', yetki: { biri: ['satin-alma.onayla', 'satin-alma.planlama-onayi'] }, parametre: talepParametresi,
    govde: talepOnayiKararGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.talepOnayiKarari(db, kullanici, parametre.id, govde),
  }),
  // 4557: fiyat kararının onayı ya da reti (Talepler tablosundaki pencere); kurallar kaydet yolundakiyle aynıdır (servis).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/karar-onayi', yetki: 'satin-alma.onayla', parametre: talepParametresi,
    govde: kararOnayiGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.kararOnayiVer(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // Kalemlerin bir kısmı onaylanır, kalanlar satın almaya döner. Yeni talep açtığı için tekrar korumalı.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/kismi-onay', yetki: 'satin-alma.onayla', parametre: talepParametresi,
    govde: kismiOnayGovdesi, cevap: parcaliOnayaGonderCevabi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.kismiOnayVer(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // 5124: onaylı talebin onayı gerekçeyle kaldırılır; yetki kişinin kendi rolünden aranır (servis), sahip olmak yetmez.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/onayi-kaldir', yetki: { biri: ['satin-alma.yaz', 'satin-alma.onayla'] }, parametre: talepParametresi,
    govde: onayiKaldirGovdesi, cevap: talepSemasi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => servis.onayiKaldir(db, kullanici, parametre.id, govde),
  }),
  // 5124: talep değişti, firmanın fiyatı aynı kaldı; "Talep değişti" işareti kalkar.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/fiyat-gecerli', yetki: 'satin-alma.yaz', parametre: teklifEkiParametresi,
    govde: fiyatGecerliGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.fiyatGecerli(db, kullanici, parametre.id, parametre.teklifId, govde),
  }),
  // 4416 a: reddedilen talep yeniden onaya gönderilir; 5124: açan, talep eden ya da satın alma (serviste).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/onaya-gonder', yetki: 'satin-alma.talep-ac', parametre: talepParametresi,
    govde: onayaGonderGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.talebiOnayaGonder(db, kullanici, parametre.id, govde.surum),
  }),
  // 3574-2a: siparişi değiştir. Onaysız sınıfı satın almayı yazan uygular; onaya düşen öneri olur (onay `siparis-onerisi-karari`).
  // Para kararıdır: gövde fiyatla denetime girer (kart #212).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-degistir', yetki: { biri: ['satin-alma.yaz', 'satin-alma.onayla'] }, parametre: talepParametresi,
    govde: siparisDegistirGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.siparisDegistir(db, kullanici, parametre.id, govde, denetimEki),
  }),
  // S8: bekleyen sipariş değişikliğini öneren geri çeker (öneren olmayan servisde reddedilir).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-onerisi-geri-al', yetki: { biri: ['satin-alma.yaz', 'satin-alma.onayla'] }, parametre: talepParametresi,
    govde: siparisOnerisiGeriAlGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisOnerisiGeriAl(db, kullanici, parametre.id, govde),
  }),
  // Borç 36: siparişteki kalem gerekçeyle değişir; sürüm tekrarı önler (aynı sürümle ikinci gönderim 409 alır).
  // 3574-2a (S3): "Siparişi değiştir" servisinin dar hâli; artış ve birim değişikliği öneri olur.
  // S2 a (3574-1): miktarı düşüren değişikliği satın almayı yazan yapar; artış ve birim değişikliği onay yetkisi ister (servis).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-kalemi-degistir', yetki: { biri: ['satin-alma.yaz', 'satin-alma.onayla'] }, parametre: talepParametresi,
    govde: siparisKalemiDegistirGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisKalemiDegistir(db, kullanici, parametre.id, govde),
  }),
  // Kart #1310: malzemeyi tedarikçi mi getirir, biz mi alırız; "biz alacağız" siparişi sevkiyatta alım olarak bekler.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teslim-yontemi', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: teslimYontemiGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.teslimYontemiDegistir(db, kullanici, parametre.id, govde),
  }),
  // "Kalanı kapat" (#205 S2 b): Logo'daki siparişin kalanı satın almayı yazanca, gerekçeyle kapatılır.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-kapat', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: siparisKapatGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisKapat(db, kullanici, parametre.id, govde),
  }),
  // 2966-1 b: "Logo'da beklet / serbest bırak" kalanı kapatmayla aynı yetkidedir (Güvenlik 2971 madde 4: genişleme yok).
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-logo-beklet', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: siparisLogoBekletGovdesi, cevap: talepSemasi,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisLogoBeklet(db, kullanici, parametre.id, govde),
  }),
  // 1094 b: teklif karşılaştırması ve kararın tutarı sunucuda hesaplanır; teklifleri gören görür.
  // 2454: bütçe kullanımı yalnız tam görenlere (V4; talep eden görmez).
  uc({
    yontem: 'GET', yol: '/satin-alma-butce-kullanimi', yetki: { biri: FIYAT_GOREN_ISLEMLER }, sorgu: butceKullanimiSorgusu,
    cevap: butceKullanimiCevabi, isle: ({ db, sorgu }) => servis.butceKullanimiOku(db, sorgu.yil),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-onay-butcesi', yetki: { biri: FIYAT_GOREN_ISLEMLER }, cevap: onayButcesiCevabi,
    isle: ({ db, kullanici }) => servis.onayButcesi(db, kullanici),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/degerlendirme', yetki: { biri: FIYAT_GOREN_ISLEMLER },
    parametre: talepParametresi, cevap: degerlendirmeCevabi,
    isle: ({ db, parametre }) => servis.degerlendirme(db, parametre.id),
  }),
  // 1104 a, 1105 a: kalemlerin kart ayrıntısı ve tedarikçiye giden alanlar; teklifleri gören görür (tercih edilen tedarikçi içerir).
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/kart-ayrintilari', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] },
    parametre: talepParametresi, cevap: kartAyrintilariCevabi,
    isle: ({ db, parametre }) => servis.kartAyrintilari(db, parametre.id),
  }),
  // Kart #1124: siparişin ödeme planı, bağlı faturası ve irsaliye için satır kimlikleri; okuyan görür, planı satın almayı yazan değiştirir.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/siparis-takibi', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] },
    parametre: talepParametresi, cevap: siparisTakibiCevabi,
    isle: ({ db, kullanici, parametre }) => servis.siparisTakibi(db, parametre.id, kullanici.islemler),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/odeme-plani', yetki: 'satin-alma.yaz', parametre: talepParametresi,
    govde: odemePlaniGovdesi, cevap: siparisTakibiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.odemePlaniYaz(db, kullanici, parametre.id, govde),
  }),
  // Sipariş satırının sertifika ve raporu: okuyan görür ve dosyayı açar; yükleme ve kaldırma satın almayı yazanındır.
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-satirlari/:id/belgeler', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] },
    parametre: siparisSatiriParametresi, cevap: siparisBelgeleriCevabi,
    isle: ({ db, parametre }) => servis.siparisBelgeleri(db, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-satirlari/:id/belgeler/:belgeId/dosya', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] },
    parametre: siparisBelgesiParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.siparisBelgesiDosyasi(db, parametre.id, parametre.belgeId),
  }),
  // Yinelenen yükleme ikinci belge açmasın diye istek kimliği zorunludur.
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-satirlari/:id/belge-ekle', yetki: 'satin-alma.yaz', tekrarKorumali: true,
    parametre: siparisSatiriParametresi, govde: siparisBelgesiGovdesi, cevap: siparisBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.siparisBelgesiEkle(db, kullanici, parametre.id, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-satirlari/:id/belgeler/:belgeId/kaldir', yetki: 'satin-alma.yaz',
    parametre: siparisBelgesiParametresi, cevap: siparisBelgeleriCevabi,
    isle: ({ db, parametre }) => servis.siparisBelgesiKaldir(db, parametre.id, parametre.belgeId),
  }),
  // 3404: tedarikçinin PDF teklifi. Ek fiyat taşır: okuma kapısı teklif fiyatını gösteren değerlendirme ucuyla aynıdır; bağlama ve
  // kaldırma satın almayı yazanındır. Yinelenen bağlama ikinci bağ açmaz (aynı özet aynı kayda bir kez bağlanır).
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/ekler', yetki: { biri: FIYAT_GOREN_ISLEMLER },
    parametre: teklifEkiParametresi, cevap: teklifEkleriCevabi,
    isle: ({ db, parametre }) => servis.teklifEkleri(db, parametre.id, parametre.teklifId),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/ekler/:ozet/dosya', yetki: { biri: FIYAT_GOREN_ISLEMLER },
    parametre: teklifEkiDosyaParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.teklifEkiDosyasi(db, parametre.id, parametre.teklifId, parametre.ozet),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/ek-bagla', yetki: 'satin-alma.yaz', tekrarKorumali: true,
    parametre: teklifEkiParametresi, govde: teklifEkiGovdesi, cevap: teklifEkleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.teklifEkiBagla(db, kullanici, parametre.id, parametre.teklifId, govde, denetimEki),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/teklifler/:teklifId/ekler/:ozet/kaldir', yetki: 'satin-alma.yaz',
    parametre: teklifEkiDosyaParametresi, cevap: teklifEkleriCevabi,
    isle: ({ db, parametre }) => servis.teklifEkiKaldir(db, parametre.id, parametre.teklifId, parametre.ozet),
  }),
  // 5675: teklifi girilmemiş tedarikçinin proforması; kapılar teklif ekininkiyle aynıdır.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler', yetki: { biri: FIYAT_GOREN_ISLEMLER },
    parametre: tedarikciEkiParametresi, cevap: teklifEkleriCevabi,
    isle: ({ db, parametre }) => servis.tedarikciEkleri(db, parametre.id, parametre.firmaId),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/tedarikciler/:firmaId/ekler/:ozet/dosya', yetki: { biri: FIYAT_GOREN_ISLEMLER },
    parametre: tedarikciEkiDosyaParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => servis.tedarikciEkiDosyasi(db, parametre.id, parametre.firmaId, parametre.ozet),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/tedarikciler/:firmaId/ek-bagla', yetki: 'satin-alma.yaz', tekrarKorumali: true,
    parametre: tedarikciEkiParametresi, govde: teklifEkiGovdesi, cevap: teklifEkleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => servis.tedarikciEkiBagla(db, kullanici, parametre.id, parametre.firmaId, govde, denetimEki),
  }),
  // 4441 (referans 2b): Sipariş Emri'nin arkasına eklenen şartname PDF'i. Formun ayarıdır: değiştirme ve dosyayı açma satın alma ayarınındır;
  // yüklü olup olmadığını (ad, sayfa) belgeyi basan yazar da okur: Yazdır / PDF penceresinde sipariş başına "Şartnameyi ekle" seçilir.
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-emri-sartnamesi', yetki: { biri: ['satin-alma.yaz', 'satin-alma.ayar'] }, cevap: sartnameEkiCevabi,
    isle: ({ db }) => siparisSartnamesi(db),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-emri-sartnamesi/:ozet/dosya', yetki: 'satin-alma.ayar', parametre: sartnameEkiParametresi, cevap: ikiliCevap,
    isle: ({ db, parametre }) => sartnameDosyasi(db, parametre.ozet),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-emri-sartnamesi/bagla', yetki: 'satin-alma.ayar', tekrarKorumali: true,
    govde: teklifEkiGovdesi, cevap: sartnameEkiCevabi,
    isle: async ({ db, kullanici, govde }) => siparisSartnamesi(db, await sartnameEkiBagla(db, kullanici, govde)),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-siparis-emri-sartnamesi/:ozet/kaldir', yetki: 'satin-alma.ayar', parametre: sartnameEkiParametresi, cevap: sartnameEkiCevabi,
    isle: async ({ db, parametre }) => siparisSartnamesi(db, await sartnameEkiKaldir(db, parametre.ozet)),
  }),
  // 3442-2: talebin çizimi. Kapı geniştir; kimin gördüğü ve eklediği servisteki kuraldadır (talep eden yalnız kendi talebinde).
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/cizimler', yetki: { biri: CIZIM_OKUYAN_ISLEMLER },
    parametre: talepParametresi, cevap: talepCizimleriCevabi,
    isle: ({ db, kullanici, parametre }) => servis.talepCizimleri(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/:id/cizimler/:ozet/dosya', yetki: { biri: CIZIM_OKUYAN_ISLEMLER },
    parametre: talepCizimiDosyaParametresi, cevap: ikiliCevap,
    isle: ({ db, kullanici, parametre }) => servis.talepCizimiDosyasi(db, kullanici, parametre.id, parametre.ozet),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/cizim-bagla', yetki: { biri: CIZIM_YAZAN_ISLEMLER }, tekrarKorumali: true,
    parametre: talepParametresi, govde: talepCizimiGovdesi, cevap: talepCizimleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.talepCizimiBagla(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/cizimler/:ozet/kaldir', yetki: { biri: CIZIM_YAZAN_ISLEMLER },
    parametre: talepCizimiDosyaParametresi, cevap: talepCizimleriCevabi,
    isle: ({ db, kullanici, parametre }) => servis.talepCizimiKaldir(db, kullanici, parametre.id, parametre.ozet),
  }),
  // 3571: Çizim Merkezi ya da Ortak Dosyalar'dan seçim; özet istemciden gelmez, kaynak kişinin okuma yetkisini denetler.
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/cizim-sec', yetki: { biri: CIZIM_YAZAN_ISLEMLER }, tekrarKorumali: true,
    parametre: talepParametresi, govde: talepCizimiSecGovdesi, cevap: talepCizimleriCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.talepCizimiSec(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/cizimler/:ozet/guncelle', yetki: { biri: CIZIM_YAZAN_ISLEMLER }, tekrarKorumali: true,
    parametre: talepCizimiDosyaParametresi, cevap: talepCizimleriCevabi,
    isle: ({ db, kullanici, parametre }) => servis.talepCizimiGuncelle(db, kullanici, parametre.id, parametre.ozet),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-cizim-secici/cizimler', yetki: { biri: CIZIM_YAZAN_ISLEMLER },
    sorgu: cizimSeciciSorgusu, cevap: cizimSeciciCevabi,
    isle: ({ db, kullanici, sorgu }) => servis.cizimSecicisi(db, kullanici, sorgu),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-cizim-secici/klasorler', yetki: { biri: CIZIM_YAZAN_ISLEMLER }, cevap: seciciKlasorlerCevabi,
    isle: ({ db, kullanici }) => servis.seciciKlasorleri(db, kullanici),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-cizim-secici/klasorler/:klasorId/dosyalar', yetki: { biri: CIZIM_YAZAN_ISLEMLER },
    parametre: seciciKlasorParametresi, sorgu: seciciDosyalariSorgusu, cevap: seciciDosyalariCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => servis.seciciDosyalari(db, kullanici, parametre.klasorId, sorgu.ara),
  }),
  // D6 b: sipariş ve finanstaki alış faturası bağı. Seçici tutarsız liste okur; bağı satın almayı yazan ya da yalnız fatura bağlayan işlem kurar.
  // Ağ kopunca aynı kimlikle yinelenen bağ ilk cevabı alır; geçmişe ikinci satır yazılmaz.
  uc({
    yontem: 'GET', yol: '/satin-alma-siparis-faturalari', yetki: { biri: FATURA_BAGLAR }, sorgu: siparisFaturalariSorgusu, cevap: siparisFaturalariCevabi,
    isle: ({ db, sorgu }) => servis.siparisFaturalari(db, sorgu.talepId, sorgu.teklifId),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-talepleri/:id/siparis-faturasi', yetki: { biri: FATURA_BAGLAR }, parametre: talepParametresi,
    govde: siparisFaturasiGovdesi, cevap: siparisFaturalariCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisFaturasiYaz(db, kullanici, parametre.id, govde),
  }),
  // Tedarikçi eklerken finanstaki firma seçilir (S1); tedarikçiyi yazan işlem arar.
  uc({
    yontem: 'GET', yol: '/satin-alma-firma-secenekleri', yetki: 'satin-alma.yaz', sorgu: firmaSecenekleriSorgusu, cevap: firmaSecenekleriCevabi,
    isle: async ({ db, sorgu }) => ({ firmalar: await servis.firmaSecenekleri(db, sorgu.ara) }),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-tedarikcileri/kaydet', yetki: 'satin-alma.yaz', govde: tedarikciKaydetGovdesi, cevap: tedarikciSemasi,
    isle: ({ db, kullanici, govde }) => servis.tedarikciKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-tedarikcileri/:id/sil', yetki: 'satin-alma.yaz', parametre: firmaParametresi, cevap: tamamCevabi,
    isle: ({ db, parametre }) => servis.tedarikciSil(db, parametre.id),
  }),
  // SA2 b: kataloğa bağlanacak malzeme kartı aranır; talep eden de bağlar.
  uc({
    yontem: 'GET', yol: '/satin-alma-malzeme-secenekleri', yetki: 'satin-alma.talep-ac', sorgu: malzemeSecenekleriSorgusu, cevap: malzemeSecenekleriCevabi,
    isle: async ({ db, sorgu }) => ({ malzemeler: await servis.malzemeSecenekleri(db, sorgu.ara, sorgu.tur) }),
  }),
  // Talep formunun isteğe bağlı üretim emri seçimi: açık emirler; talep eden de görür.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/emir-onerileri', yetki: 'satin-alma.talep-ac', sorgu: emirOnerileriSorgusu, cevap: emirOnerileriCevabi,
    isle: ({ db, kullanici, sorgu }) => emirOnerileri(db, kullanici, Number(sorgu.emir)),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-acik-emirler', yetki: 'satin-alma.talep-ac', cevap: acikEmirlerCevabi,
    isle: ({ db }) => servis.acikEmirSecenekleri(db),
  }),
  // 2611 a: talep formunun isteğe bağlı proje seçimi (yalnız aktif projeler); talep açan projeler.oku taşımayabilir.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/proje-secenekleri', yetki: { biri: ['satin-alma.talep-ac', 'satin-alma.yaz'] }, cevap: projeSecenekleriCevabi,
    isle: ({ db, kullanici }) => servis.talepProjeSecenekleri(db, kullanici),
  }),
  // Talep formunun kategorileri: yalnız kişinin açabildikleri, sıradaki numara ve sorumlusuyla.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/kategori-secenekleri', yetki: { biri: ['satin-alma.talep-ac', 'satin-alma.yaz'] }, cevap: talepKategorileriCevabi,
    isle: ({ db, kullanici }) => servis.talepKategoriSecenekleri(db, kullanici),
  }),
  // 5124: talebin talep edeni yalnız satın almada değişir; satın almacı kisiler.oku taşımayabilir. Sicil dönmez.
  uc({
    yontem: 'GET', yol: '/satin-alma-talepleri/talep-eden-ara', yetki: 'satin-alma.yaz', sorgu: kisiSecimSorgusu, cevap: kisiSecimCevabi,
    isle: async ({ db, sorgu }) => {
      const c = await kisiSecimAra(db, { ...sorgu, pasifler: false });
      return { ...c, sonuclar: c.sonuclar.map((x) => ({ ...x, kod: '' })) };
    },
  }),
  // Katalog: talep eden de malzeme kartını kataloğa bağlar (SAT-58, SA2 b); düzenlemeyi servis yaz işlemine bağlar.
  uc({
    yontem: 'POST', yol: '/satin-alma-katalogu/kaydet', yetki: 'satin-alma.talep-ac', govde: katalogKaydetGovdesi, cevap: katalogSemasi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => servis.katalogKaydet(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-katalogu/:id/sil', yetki: 'satin-alma.yaz', parametre: katalogParametresi, govde: katalogSilGovdesi,
    cevap: tamamCevabi, isle: ({ db, parametre, govde }) => servis.katalogSil(db, parametre.id, govde.surum),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-ayarlari/kaydet', yetki: 'satin-alma.ayar', govde: ayarlarKaydetGovdesi, cevap: ayarlarSemasi,
    isle: ({ db, kullanici, govde, denetimEki }) => servis.ayarlarKaydet(db, kullanici, govde, denetimEki),
  }),
  // 3442-7b: onay basamağına yazılabilecek kişiler (satın alma onaylama yetkisi taşıyanlar); basamakları yönetici yazar.
  uc({
    yontem: 'GET', yol: '/satin-alma-onay-kisileri', yetki: 'satin-alma.ayar', cevap: onayKisileriCevabi,
    isle: ({ db }) => servis.onayKisiSecenekleri(db),
  }),
  // teklif isteme formu Sistem Ayarları > Formlar'da; satın alma ayarını yazan düzenler (öteki satın alma ayarları gibi).
  // 4467 D3: sipariş penceresinin KDV seçimi (sipariş günündeki geçerli oranlar); siparişi veren okur.
  uc({
    yontem: 'GET', yol: '/satin-alma-kdv-secenekleri', yetki: 'satin-alma.yaz', sorgu: kdvSecenekleriSorgusu, cevap: kdvSecenekleriCevabi,
    isle: ({ db, sorgu }) => servis.siparisKdvSecenekleri(db, sorgu.tarih),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-teklif-istek-formu', yetki: 'satin-alma.ayar', cevap: teklifIstekFormuCevabi,
    isle: ({ db }) => istekFormu.teklifIstekFormu(db),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-teklif-istek-formu/kaydet', yetki: 'satin-alma.ayar', govde: teklifIstekFormuKaydetGovdesi, cevap: teklifIstekFormuCevabi,
    isle: ({ db, kullanici, govde }) => istekFormu.teklifIstekFormuKaydet(db, kullanici, govde),
  }),
  // SAT-77: malzeme kg fiyatları; satın almayı okuyan ve maliyet okuyan (215 a) görür, satın almayı yazan girer (geçmiş silinmez).
  uc({
    yontem: 'GET', yol: '/satin-alma-kg-fiyatlari', yetki: { biri: KG_FIYATI_OKUR }, cevap: kgFiyatlariCevabi,
    isle: ({ db, kullanici }) => servis.kgFiyatlari(db, kullanici.islemler),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-kg-fiyatlari/gecmis', yetki: { biri: KG_FIYATI_OKUR }, sorgu: kgFiyatiGecmisiSorgusu,
    cevap: kgFiyatiGecmisiCevabi, isle: ({ db, kullanici, sorgu }) => servis.kgFiyatiGecmisi(db, sorgu.kalite, sorgu.form ?? null, kullanici.islemler),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-kg-fiyatlari/ekle', yetki: 'satin-alma.yaz', govde: kgFiyatiEkleGovdesi, cevap: kgFiyatlariCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => servis.kgFiyatlariEkle(db, kullanici, govde.satirlar),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-kg-fiyatlari/:id/iptal', yetki: 'satin-alma.yaz', parametre: kgFiyatiParametresi, govde: kgFiyatiIptalGovdesi,
    cevap: kgFiyatlariCevabi, tekrarKorumali: true,
    isle: ({ db, kullanici, parametre, govde }) => servis.kgFiyatiIptalEt(db, kullanici, parametre.id, govde),
  }),
  uc({
    yontem: 'GET', yol: '/satin-alma-kg-fiyatlari/malzemeler', yetki: { biri: KG_FIYATI_OKUR }, sorgu: malzemeKgFiyatlariSorgusu,
    cevap: malzemeKgFiyatlariCevabi,
    isle: async ({ db, kullanici, sorgu }) => ({ malzemeler: servis.talasSuz([...(await servis.malzemeKgFiyatlari(db, sorgu.nolar))].map(([malzemeNo, f]) => ({ malzemeNo, ...f })), kullanici.islemler) }),
  }),
  // 533 a: malzeme başına tedarik termini; liste planın gereken tarihini ve girilen termini gösterir.
  uc({
    yontem: 'GET', yol: '/satin-alma-tedarik-terminleri', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] }, cevap: tedarikTerminleriCevabi,
    isle: ({ db }) => servis.tedarikTerminleriListesi(db),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-tedarik-terminleri/kaydet', yetki: { biri: TERMIN_YAZAR }, govde: tedarikTerminiKaydetGovdesi, cevap: tedarikTerminiKaydetCevabi,
    isle: ({ db, kullanici, govde }) => servis.tedarikTerminiKaydet(db, kullanici, govde),
  }),
  // 4321 D2b: talep geçmişine yazar; plan yazarı satın alma kaydı yazmaz.
  uc({
    yontem: 'POST', yol: '/satin-alma-tedarik-terminleri/erteleme-notu', yetki: 'satin-alma.yaz', govde: ertelemeNotuGovdesi, cevap: ertelemeNotuCevabi,
    tekrarKorumali: true,
    isle: ({ db, kullanici, govde }) => servis.ertelemeNotuYaz(db, kullanici, govde),
  }),
  // 2642 b (Güvenlik K1-K3): cevapta fiyat var; talep eden ve yalnız oturumu olan okuyamaz. Belge yalnız yoldan, kişi oturumdan.
  uc({
    yontem: 'GET', yol: '/satin-alma-fatura-eslemeleri/:belgeId', yetki: { biri: ['finans.oku', 'finans.maliyet-oku'] }, parametre: faturaEslemesiParametresi,
    cevap: faturaEslemesiCevabi, isle: ({ db, parametre }) => servis.faturaEslemesiGetir(db, parametre.belgeId),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-fatura-eslemeleri/:belgeId/kaydet', yetki: 'finans.yaz', parametre: faturaEslemesiParametresi,
    govde: faturaEslemesiKaydetGovdesi, cevap: faturaEslemesiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.faturaEslemesiYaz(db, kullanici.id, parametre.belgeId, govde),
  }),
  // 4509: teslim sonrası sipariş değerlendirmesi. Okuyan görür (ölçütler fiyat içermez); yalnız satın alma yazar, puan sunucuda hesaplanır.
  uc({
    yontem: 'GET', yol: '/satin-alma-siparisleri/:id/degerlendirme', yetki: { biri: ['satin-alma.oku', 'satin-alma.yaz'] }, parametre: siparisDegerlendirmeParametresi,
    cevap: siparisDegerlendirmesiSemasi, isle: ({ db, kullanici, parametre }) => servis.siparisDegerlendirmesiOku(db, kullanici, parametre.id),
  }),
  uc({
    yontem: 'POST', yol: '/satin-alma-siparisleri/:id/degerlendir', yetki: 'satin-alma.yaz', parametre: siparisDegerlendirmeParametresi,
    govde: siparisDegerlendirGovdesi, cevap: siparisDegerlendirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => servis.siparisDegerlendir(db, kullanici, parametre.id, govde),
  }),
];
