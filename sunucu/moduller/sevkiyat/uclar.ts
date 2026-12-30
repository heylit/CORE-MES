import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  aracCevabi, aracGovdesi, aracGuncelleGovdesi, araclarCevabi, aramaCevabi, aramaSorgusu, bekleyenBolCevabi, bekleyenBolGovdesi, bekleyenKaldirCevabi, bekleyenlerCevabi, belgeNolariCevabi, belgeNolariGovdesi, dagitGovdesi, durakPaletiGovdesi, gunPlaniCevabi, haritaCevabi, idParametresi, isCevabi,
  isBelgeNoGovdesi, isDurumuGovdesi, isGovdesi, isGuncelleGovdesi, iseCevirGovdesi, kaydetGovdesi, firmaAramaCevabi, firmaAramaSorgusu, konumOnerisiCevabi, konumOnerisiSorgusu, noktaCevabi, noktaGovdesi, noktaGuncelleGovdesi, noktalarCevabi, onayGovdesi, ozetCevabi, tarihParametresi, tekRotaCevabi, tekRotaSorgusu,
  trafikCevabi, trafikSorgusu, urunSevkleriCevabi, urunSevkleriSorgusu, elleKalemGovdesi, kalemCevabi, serbestBirakCevabi, serbestBirakGovdesi, tasimaGovdesi, yerGovdesi,
  tumIslerCevabi, sevkFormuSorgusu, sevkiyatIsleriCevabi, aracaVerGovdesi, aracParametresi, aracSecimiCevabi, seferGovdesi, soforlerCevabi, soforlerSorgusu, tumIslerSorgusu, haftaCevabi, haftaSorgusu, planaAlCevabi, planaAlGovdesi, soforKimligiDurumuCevabi, soforKimligiGovdesi, soforKimligiOkuCevabi,
} from '#paylasilan/sozlesme/sevkiyat.ts';
import { fazlaAyrintisiCevabi, satisFazlaDogruGovdesi, satisFazlaSorgusu } from '#paylasilan/sozlesme/fazla.ts';
import type { Arac, GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracMaliyetsiz, DEPO_SERBEST_ISLEMI, gunPlaniMaliyetsiz, korunanOranlar, MALIYET_OKUMA, SERBEST_BIRAKMA_ISLEMLERI, tekRotaMaliyetsiz } from './kurallar.ts';
import { kisiselVeriAnahtari } from './kimlik-sifre.ts';
import { eksikListelerCevabi, kontrolKaydedildiCevabi, kontrolKaydiGovdesi, kontrolListesiCevabi, kontrolListesiSorgusu, kontrolMaddeleriCevabi, kontrolMaddeleriGovdesi, kontrolMaddeleriSorgusu } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import * as kontrol from './kontrol-listesi.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { sevkFormuDosyasi } from './sevk-formu.ts';
import * as servis from './servis.ts';
import type { HaritaKaynagi } from './servis.ts';
import * as tumIsler from './tum-isler.ts';
import { satisFazlaAyrintisi, satisFazlaDogru } from './fazla.ts';
import { hafta } from './hafta.ts';
import { haritaKaynagi } from './harita-kaynagi.ts';
import { aracaVer } from './araca-ver.ts';
import { aracSecimi } from './arac-secimi.ts';
import { idariAraclar } from './arac-bagi.ts';
import * as sefer from './sefer.ts';
import { elleKalemAc, yerIsaretle } from './elle-is.ts';
import { planaAl } from './plana-al.ts';
import { fazlaSevkDenetle, kalemlerinSatirlariniKilitle } from './fazla-sevk.ts';

// Maliyet işlemi uçta değil alan düzeyinde denetlenir: ekran herkese açılır, rakam yalnız yetkiliye gider (180, 200 a).
const maliyetGorur = (k: Kullanici): boolean => islemVarMi(k, MALIYET_OKUMA);
const arac = (k: Kullanici, a: Arac): Arac => (maliyetGorur(k) ? a : aracMaliyetsiz(a));
const yazan = (k: Kullanici): tumIsler.Yazan => ({ kisiId: k.id, yetkili: (islem) => islemVarMi(k, islem) });
const plan = async (k: Kullanici, p: Promise<GunPlaniCevabi>): Promise<GunPlaniCevabi> => (maliyetGorur(k) ? p : gunPlaniMaliyetsiz(await p));

// Harita kaynağı parametredir ki test küçük bir yol ağıyla, dosyasız koşsun; üretimde paket dizininden okunur.
export function sevkiyatUclari(kaynak: HaritaKaynagi) {
  return [
    // ---------- noktalar ----------
    uc({ yontem: 'GET', yol: '/sevkiyat/noktalar', yetki: 'sevkiyat.oku', cevap: noktalarCevabi, isle: ({ db }) => servis.noktalariListele(db) }),
    // Noktayı bağlamak ve yeni iş açmak için firma seçimi: kimlik ve adres (finans rakamı yok).
    uc({
      yontem: 'GET', yol: '/sevkiyat/firmalar', yetki: { biri: ['sevkiyat.tanim-yaz', 'sevkiyat.is-yaz'] }, sorgu: firmaAramaSorgusu, cevap: firmaAramaCevabi,
      isle: async ({ db, sorgu }) => ({ firmalar: await servis.firmaSecenekleri(db, sorgu.metin) }),
    }),
    // 2133-3 a: konumsuz firmanın adresinden konum önerisi; nokta tanımlayan görür, yazmaz.
    uc({
      yontem: 'GET', yol: '/sevkiyat/noktalar/konum-onerisi', yetki: 'sevkiyat.tanim-yaz', sorgu: konumOnerisiSorgusu, cevap: konumOnerisiCevabi,
      isle: ({ db, sorgu }) => servis.konumOnerisi(db, sorgu.firmaId, kaynak),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/noktalar/ekle', yetki: 'sevkiyat.tanim-yaz', tekrarKorumali: true, govde: noktaGovdesi, cevap: noktaCevabi,
      isle: async ({ db, govde }) => ({ nokta: await servis.noktaEkle(db, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/noktalar/:id/guncelle', yetki: 'sevkiyat.tanim-yaz', parametre: idParametresi, govde: noktaGuncelleGovdesi, cevap: noktaCevabi,
      isle: async ({ db, parametre, govde }) => ({ nokta: await servis.noktaGuncelle(db, parametre.id, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/noktalar/:id/pasiflestir', yetki: 'sevkiyat.tanim-yaz', parametre: idParametresi, cevap: noktaCevabi,
      isle: async ({ db, parametre }) => ({ nokta: await servis.noktaPasiflestir(db, parametre.id) }),
    }),

    // ---------- araçlar ----------
    uc({ yontem: 'GET', yol: '/sevkiyat/araclar', yetki: 'sevkiyat.oku', cevap: araclarCevabi, isle: async ({ db, kullanici }) => ({
        araclar: (await servis.araclariListele(db)).map((a) => arac(kullanici, a)), ornekMaliyetler: maliyetGorur(kullanici) ? servis.ORNEK_MALIYETLER : null,
        idariAraclar: islemVarMi(kullanici, 'sevkiyat.tanim-yaz') ? await idariAraclar(db) : null,
      }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/araclar/ekle', yetki: 'sevkiyat.tanim-yaz', tekrarKorumali: true, govde: aracGovdesi, cevap: aracCevabi,
      isle: async ({ db, govde, kullanici }) => ({ arac: arac(kullanici, await servis.aracEkle(db, maliyetGorur(kullanici) ? govde : korunanOranlar(govde, null))) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/araclar/:id/guncelle', yetki: 'sevkiyat.tanim-yaz', parametre: idParametresi, govde: aracGuncelleGovdesi, cevap: aracCevabi,
      isle: async ({ db, parametre, govde, kullanici }) => ({ arac: arac(kullanici, await servis.aracGuncelle(db, parametre.id, govde, !maliyetGorur(kullanici))) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/araclar/:id/pasiflestir', yetki: 'sevkiyat.tanim-yaz', parametre: idParametresi, cevap: aracCevabi,
      isle: async ({ db, parametre, kullanici }) => ({ arac: arac(kullanici, await servis.aracPasiflestir(db, parametre.id)) }),
    }),

    // ---------- bekleme listesi (kart #1310) ----------
    // Okutulan ürünün sevkleri (kart #96): Malzeme · Teslim panelindeki Sevk bölümü okur; durumu iş durum ucu değiştirir.
    uc({ yontem: 'GET', yol: '/sevkiyat/urun-sevkleri', yetki: 'sevkiyat.oku', sorgu: urunSevkleriSorgusu, cevap: urunSevkleriCevabi, isle: async ({ db, sorgu }) => ({ sevkler: await servis.urunSevkleri(db, sorgu) }) }),
    uc({ yontem: 'GET', yol: '/sevkiyat/bekleyenler', yetki: 'sevkiyat.oku', cevap: bekleyenlerCevabi, isle: async ({ db }) => ({ bekleyenler: await servis.bekleyenleriListele(db) }) }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/bekleyenler/:id/ise-cevir', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: idParametresi, govde: iseCevirGovdesi, cevap: isCevabi,
      isle: async ({ db, parametre, govde: { fazlaOnayi, ...govde }, kullanici }) => {
        await kalemlerinSatirlariniKilitle(db, [parametre.id]);
        const is = await servis.bekleyeniIseCevir(db, parametre.id, govde);
        await fazlaSevkDenetle(db, kullanici.id, [parametre.id], fazlaOnayi);
        return { is };
      },
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/bekleyenler/:id/bol', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, govde: bekleyenBolGovdesi, cevap: bekleyenBolCevabi,
      isle: ({ db, parametre, govde }) => servis.bekleyeniBol(db, parametre.id, govde),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/bekleyenler/:id/kaldir', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, cevap: bekleyenKaldirCevabi,
      isle: ({ db, parametre, kullanici }) => servis.bekleyeniKaldir(db, parametre.id, kullanici.id),
    }),

    // ---------- Tüm işler (960) ----------
    // Kalemi sahibi modülün yazma işlemi ya da sevkiyat serbest bırakır (941 c); uç listeyle açılır, kalem başına denetim serviste.
    uc({
      yontem: 'GET', yol: '/sevkiyat/tum-isler', yetki: { biri: ['sevkiyat.oku', ...SERBEST_BIRAKMA_ISLEMLERI] }, sorgu: tumIslerSorgusu, cevap: tumIslerCevabi,
      isle: async ({ db, sorgu }) => ({ satirlar: await tumIsler.tumIsler(db, sorgu) }),
    }),
    uc({
      yontem: 'GET', yol: '/sevkiyat/isler-tablosu', yetki: { biri: ['sevkiyat.oku', ...SERBEST_BIRAKMA_ISLEMLERI] }, sorgu: tumIslerSorgusu, cevap: sevkiyatIsleriCevabi,
      isle: async ({ db, sorgu }) => ({ satirlar: await sevkiyatIsleri(db, sorgu) }),
    }),
    // 5681: malın yanında giden form; tabloyu gören basar, hiçbir şey yazılmaz.
    uc({
      yontem: 'GET', yol: '/sevkiyat/sevk-formu', yetki: { biri: ['sevkiyat.oku', ...SERBEST_BIRAKMA_ISLEMLERI] }, sorgu: sevkFormuSorgusu, cevap: ikiliCevap,
      isle: ({ db, sorgu }) => sevkFormuDosyasi(db, sorgu.kalemler),
    }),
    // 4827: satış kaleminden fazla sevke alınanın sevkleri ve "Fazla doğru". Rozet satış siparişinde de durur, siparişi okuyan açar; kabul
    // etmek kaydederken verilen onayla aynı karardır, yetkisi de odur.
    uc({
      yontem: 'GET', yol: '/sevkiyat/fazla', yetki: { biri: ['sevkiyat.oku', 'siparisler.oku'] }, sorgu: satisFazlaSorgusu, cevap: fazlaAyrintisiCevabi,
      isle: ({ db, sorgu }) => satisFazlaAyrintisi(db, sorgu.satisSatirId),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/fazla/dogru', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, govde: satisFazlaDogruGovdesi, cevap: fazlaAyrintisiCevabi,
      isle: ({ db, govde, kullanici }) => satisFazlaDogru(db, kullanici.id, govde),
    }),
    // 4316: haftanın yedi günü; istenen günün haftası (pazartesi başlar).
    uc({ yontem: 'GET', yol: '/sevkiyat/hafta', yetki: 'sevkiyat.oku', sorgu: haftaSorgusu, cevap: haftaCevabi, isle: ({ db, sorgu }) => hafta(db, sorgu.baslangic) }),
    uc({
      // 4655: depo (stok.transfer) da açar; kalem başına denetim serviste yalnız emre bağlı ürün ve fason gidişini geçirir.
      yontem: 'POST', yol: '/sevkiyat/tum-isler/serbest-birak', yetki: { biri: [...SERBEST_BIRAKMA_ISLEMLERI, DEPO_SERBEST_ISLEMI] }, tekrarKorumali: true, kilitlenmedeYinele: true, govde: serbestBirakGovdesi, cevap: serbestBirakCevabi,
      isle: async ({ db, govde, kullanici }) => {
        const { kalemIdleri, uyarilar } = await tumIsler.serbestBirak(db, yazan(kullanici), govde);
        return uyarilar.length > 0 ? { kalemIdleri, uyarilar } : { kalemIdleri };
      },
    }),
    // 4316: Plana alınacak kalemi tek komutla güne iş yapar (serbest bırak + işe çevir); hazır olmayanda erken çıkış kuralı aynen.
    uc({
      yontem: 'POST', yol: '/sevkiyat/tum-isler/plana-al', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, govde: planaAlGovdesi, cevap: planaAlCevabi,
      isle: ({ db, govde, kullanici }) => planaAl(db, yazan(kullanici), govde),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/tum-isler/elle', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, govde: elleKalemGovdesi, cevap: serbestBirakCevabi,
      isle: async ({ db, govde, kullanici }) => ({ kalemIdleri: await elleKalemAc(db, yazan(kullanici), govde) }),
    }),
    // 5104 D4: adresi elle yazılmış işin haritadaki yeri; nokta açtığı için nokta tanımlayanın işidir.
    uc({
      yontem: 'POST', yol: '/sevkiyat/kalemler/:id/yer', yetki: 'sevkiyat.tanim-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: idParametresi, govde: yerGovdesi, cevap: kalemCevabi,
      isle: async ({ db, parametre, govde }) => ({ satir: await yerIsaretle(db, parametre.id, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/kalemler/:id/tasima', yetki: 'sevkiyat.is-yaz', parametre: idParametresi, govde: tasimaGovdesi, cevap: kalemCevabi,
      isle: async ({ db, parametre, govde, kullanici }) => ({ satir: await tumIsler.tasimaDegistir(db, kullanici.id, parametre.id, govde.tasima) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/tetikle', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, cevap: tumIslerCevabi,
      isle: async ({ db, parametre, kullanici }) => ({ satirlar: await tumIsler.isTetikle(db, kullanici.id, parametre.id) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/tetigi-geri-al', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, cevap: tumIslerCevabi,
      isle: async ({ db, parametre }) => ({ satirlar: await tumIsler.isTetiginiGeriAl(db, parametre.id) }),
    }),

    // ---------- işler ----------
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/ekle', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, govde: isGovdesi, cevap: isCevabi,
      isle: async ({ db, govde }) => ({ is: await servis.isEkle(db, govde) }),
    }),
    // ---------- şoför kimlik no'su (3694-4): maske sevkiyat.oku ile, yazma is-yaz ile, tam değer yalnız sevkiyat.sofor-kimlik-oku ile ----------
    uc({
      yontem: 'GET', yol: '/sevkiyat/isler/:id/sofor-kimligi', yetki: 'sevkiyat.oku', parametre: idParametresi, cevap: soforKimligiDurumuCevabi,
      isle: ({ db, parametre }) => servis.soforKimligiDurumu(db, parametre.id, kisiselVeriAnahtari()),
    }),
    // Kaydet tekrar korumasına girmez: koruma istek gövdesinin özetini saklar, 11 haneli kimlik özetten çevrimdışı denenebilir; komut zaten aynı değeri yeniden yazar.
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/sofor-kimligi', yetki: 'sevkiyat.is-yaz', parametre: idParametresi, govde: soforKimligiGovdesi, cevap: soforKimligiDurumuCevabi,
      isle: ({ db, kullanici, parametre, govde }) => servis.soforKimligiKaydet(db, parametre.id, govde.kimlik, kisiselVeriAnahtari(), kullanici.id),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/sofor-kimligi/sil', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, cevap: soforKimligiDurumuCevabi,
      isle: ({ db, parametre }) => servis.soforKimligiSil(db, parametre.id),
    }),
    // Tam okuma yazma sayılır (denetim kaydı bırakır) ve tekrar korumasına girmez: cevap (kimlik) hiçbir yerde saklanmasın.
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/sofor-kimligi/oku', yetki: 'sevkiyat.sofor-kimlik-oku', parametre: idParametresi, cevap: soforKimligiOkuCevabi,
      isle: async ({ db, parametre }) => ({ kimlik: await servis.soforKimligiTamOku(db, parametre.id, kisiselVeriAnahtari()) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/guncelle', yetki: 'sevkiyat.is-yaz', parametre: idParametresi, govde: isGuncelleGovdesi, cevap: isCevabi,
      isle: async ({ db, parametre, govde }) => ({ is: await servis.isGuncelle(db, parametre.id, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/belge-no', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, parametre: idParametresi, govde: isBelgeNoGovdesi, cevap: isCevabi,
      isle: async ({ db, parametre, govde }) => ({ is: await servis.isBelgeNoYaz(db, parametre.id, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/belge-no', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, govde: belgeNolariGovdesi, cevap: belgeNolariCevabi,
      isle: async ({ db, govde }) => ({ isler: await servis.belgeNolariYaz(db, govde.isler) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/durak-paleti', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, govde: durakPaletiGovdesi, cevap: belgeNolariCevabi,
      isle: async ({ db, govde }) => ({ isler: await servis.durakPaletiYaz(db, govde) }),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/iptal-et', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: idParametresi, cevap: isCevabi,
      isle: async ({ db, parametre }) => {
        const is = await servis.isIptalEt(db, parametre.id), uyarilar = await servis.ortakIrsaliyeUyarisi(db, parametre.id);
        return { is, ...(uyarilar.length > 0 ? { uyarilar } : {}) };
      },
    }),

    uc({
      yontem: 'POST', yol: '/sevkiyat/isler/:id/durum', yetki: 'sevkiyat.is-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: idParametresi, govde: isDurumuGovdesi, cevap: isCevabi,
      isle: ({ db, parametre, govde, kullanici, gunluk }) => servis.isDurumuDegistir(db, parametre.id, govde, kullanici.id, gunluk),
    }),

    // ---------- kontrol listesi (4935, SVK-6 a) ----------
    uc({
      yontem: 'GET', yol: '/sevkiyat/kontrol-listesi', yetki: 'sevkiyat.oku', sorgu: kontrolListesiSorgusu, cevap: kontrolListesiCevabi,
      isle: ({ db, sorgu }) => kontrol.kontrolListesi(db, sorgu),
    }),
    uc({ yontem: 'GET', yol: '/sevkiyat/kontrol-listesi/eksikler', yetki: 'sevkiyat.oku', cevap: eksikListelerCevabi, isle: ({ db }) => kontrol.eksikListeler(db) }),
    // Listeyi durakta teslimi yazan (sevkiyat.is-yaz) ya da kapıdan malı veren depocu (stok.cikis) doldurur.
    uc({
      yontem: 'POST', yol: '/sevkiyat/kontrol-listesi', yetki: { biri: ['sevkiyat.is-yaz', 'stok.cikis'] }, tekrarKorumali: true, kilitlenmedeYinele: true, govde: kontrolKaydiGovdesi, cevap: kontrolKaydedildiCevabi,
      isle: async ({ db, kullanici, govde, gunluk }) => { await kontrol.kontrolKaydet(db, kullanici.id, govde, gunluk); return { kaydedildi: true as const }; },
    }),
    uc({ yontem: 'GET', yol: '/sevkiyat/kontrol-maddeleri', yetki: { biri: ['sevkiyat.oku', 'stok.cikis'] }, sorgu: kontrolMaddeleriSorgusu, cevap: kontrolMaddeleriCevabi, isle: ({ db, sorgu }) => kontrol.kontrolMaddeleri(db, sorgu.kalemId) }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/kontrol-maddeleri', yetki: 'sevkiyat.tanim-yaz', tekrarKorumali: true, govde: kontrolMaddeleriGovdesi, cevap: kontrolMaddeleriCevabi,
      isle: ({ db, kullanici, govde }) => kontrol.kontrolMaddeleriniKaydet(db, kullanici.id, govde),
    }),

    uc({ yontem: 'GET', yol: '/sevkiyat/ozet', yetki: 'sevkiyat.oku', cevap: ozetCevabi, isle: ({ db }) => servis.ozet(db) }),

    // ---------- gün planı ----------
    uc({
      yontem: 'GET', yol: '/sevkiyat/planlar/:tarih', yetki: 'sevkiyat.oku', parametre: tarihParametresi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, kullanici }) => plan(kullanici, servis.gunPlani(db, parametre.tarih, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/dagit', yetki: 'sevkiyat.plan-yaz', parametre: tarihParametresi, govde: dagitGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.dagit(db, parametre.tarih, govde, 'dagit', kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/yerlestir', yetki: 'sevkiyat.plan-yaz', parametre: tarihParametresi, govde: dagitGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.dagit(db, parametre.tarih, govde, 'yerlestir', kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araca-ver', yetki: 'sevkiyat.plan-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: tarihParametresi, govde: aracaVerGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, aracaVer(db, yazan(kullanici), parametre.tarih, govde, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/kaydet', yetki: 'sevkiyat.plan-yaz', parametre: tarihParametresi, govde: kaydetGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.kaydet(db, parametre.tarih, govde, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/onayla', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: tarihParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.onayla(db, parametre.tarih, govde.surum, kaynak, kullanici.id)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/onayi-kaldir', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: tarihParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.onayiKaldir(db, parametre.tarih, govde.surum, kaynak, kullanici.id)),
    }),
    uc({
      yontem: 'GET', yol: '/sevkiyat/soforler', yetki: { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] }, sorgu: soforlerSorgusu, cevap: soforlerCevabi,
      isle: ({ db, sorgu }) => sefer.soforler(db, sorgu.tarih),
    }),
    // 5416: depodan araçla gönderim penceresinin okuması; rota hesaplanmaz.
    uc({
      yontem: 'GET', yol: '/sevkiyat/planlar/:tarih/arac-secimi', yetki: { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] }, parametre: tarihParametresi, cevap: aracSecimiCevabi,
      isle: ({ db, parametre }) => aracSecimi(db, parametre.tarih, kaynak),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/sofor', yetki: { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] }, tekrarKorumali: true, parametre: aracParametresi, govde: seferGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, sefer.seferYaz(db, yazan(kullanici), parametre.tarih, parametre.aracId, govde, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/onayla', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.onayla(db, parametre.tarih, govde.surum, kaynak, kullanici.id, parametre.aracId)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/onayi-kaldir', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, servis.onayiKaldir(db, parametre.tarih, govde.surum, kaynak, kullanici.id, parametre.aracId)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/yola-cikti', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, sefer.yolaCikti(db, kullanici.id, parametre.tarih, parametre.aracId, govde.surum, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/yola-cikisi-geri-al', yetki: 'sevkiyat.onayla', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, sefer.yolaCikisiGeriAl(db, parametre.tarih, parametre.aracId, govde.surum, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/yeni-sefer', yetki: 'sevkiyat.plan-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, sefer.yeniSefer(db, parametre.tarih, parametre.aracId, govde.surum, kaynak)),
    }),
    uc({
      yontem: 'POST', yol: '/sevkiyat/planlar/:tarih/araclar/:aracId/yeni-seferi-kaldir', yetki: 'sevkiyat.plan-yaz', tekrarKorumali: true, kilitlenmedeYinele: true, parametre: aracParametresi, govde: onayGovdesi, cevap: gunPlaniCevabi,
      isle: ({ db, parametre, govde, kullanici }) => plan(kullanici, sefer.yeniSeferiKaldir(db, parametre.tarih, parametre.aracId, govde.surum, kaynak)),
    }),

    // ---------- tek rota, harita, trafik, adres arama ----------
    uc({
      yontem: 'GET', yol: '/sevkiyat/tek-rota', yetki: 'sevkiyat.oku', sorgu: tekRotaSorgusu, cevap: tekRotaCevabi,
      isle: async ({ db, sorgu, kullanici }) => (maliyetGorur(kullanici) ? servis.tekRota(db, sorgu, kaynak) : tekRotaMaliyetsiz(await servis.tekRota(db, sorgu, kaynak))),
    }),
    // Harita büyük (borç 7) ve yetkiye göre değişmez: tarayıcı etiketle sorar, değişmediyse gövde yeniden gitmez.
    uc({ yontem: 'GET', yol: '/sevkiyat/harita', yetki: 'sevkiyat.oku', onbellek: 'etag', cevap: haritaCevabi, isle: async () => ({ harita: await servis.harita(kaynak) }) }),
    uc({
      yontem: 'GET', yol: '/sevkiyat/trafik', yetki: 'sevkiyat.oku', sorgu: trafikSorgusu, cevap: trafikCevabi,
      isle: ({ sorgu }) => servis.trafik(kaynak, sorgu.tarih, sorgu.dakika),
    }),
    uc({
      yontem: 'GET', yol: '/sevkiyat/arama', yetki: 'sevkiyat.oku', sorgu: aramaSorgusu, cevap: aramaCevabi,
      isle: ({ db, sorgu }) => servis.adresAra(db, sorgu.metin, kaynak),
    }),
  ];
}

export const uclar = sevkiyatUclari(haritaKaynagi);
