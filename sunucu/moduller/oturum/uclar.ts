import { ENGEL_ILETISI, cihazEngeliBul, engelIletisi, kisiEngeliBul } from '#cekirdek/cihaz-engeli.ts';
import { mesaiDisiGirisiniDenetle } from '#cekirdek/mesai-disi.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { uc } from '#cekirdek/uc.ts';
import {
  cikisCevabi, girisCevabi, girisGovdesi,
  kartGirisGovdesi, kendiParolaGovdesi, kendiPinGovdesi, oturumCevabi, parolaCevabi, pinBelirleGovdesi, saatCihaziKapatCevabi, saatCihaziParametresi,
  saatCihazlariCevabi, saatIstegiCevabi, saatIstegiSorCevabi, saatIstegiSorGovdesi, saatOnaylaGovdesi,
  cihazDurumuCevabi, ortakCihazKapatCevabi, ortakCihazKaydetCevabi, ortakCihazKaydetGovdesi, ortakCihazParametresi, ortakCihazlarCevabi,
  cihazProfiliParametresi, cihazProfilleriCevabi, kayitsizProfilCevabi, kayitsizProfilGovdesi, profilAtaCevabi, profilAtaGovdesi,
  profilSayfalariCevabi, profilSayfalariGovdesi, nabizCevabi, nabizGovdesi, gizlilikTaahhuduGovdesi, cihazBagiCevabi,
  acikOturumlarCevabi, digerOturumlariKapatCevabi,
} from '#paylasilan/sozlesme/oturum.ts';
import type { IstekBilgisi } from '#cekirdek/uc.ts';
import { BAG_CEREZ_SN, BAG_CEREZI } from './cihaz-bagi.ts';
import { CEREZ_ADI, CIHAZ_CEREZ_SN, CIHAZ_CEREZI, oturumCerezSn } from './kurallar.ts';
import {
  cikisYap, girisYap, kartlaGirisYap, ilkPiniBelirle, istektekiOturumOzeti, kendiParolasiniDegistir, kendiPininiDegistir,
  oturumKullanicisi, saatCihaziniKapat, saatCihazlari, saatIstegiAc, saatIstegiSor, saatIsteginiOnayla,
  cihazDurumu, ortakCihazKaydet, ortakCihazlar, ortakCihaziKapat,
  cihazaGoreKullanici, kayitsizProfiliYaz, profilAta, profilListesi, profilSayfalariniYaz, nabizKaydet, terminalHaberiBildir, gizlilikTaahhuduOnayla, sinirliGirisiDenetle,
  cihazBagiDaveti, cihazBaginiKaydet, cihazBaginiYenile, acikOturumlarim, digerOturumlarimiKapat,
} from './servis.ts';
import type { Simdi } from './sorgular.ts';

// Otomatik cihaz engeli (4119 a, Güvenlik Merkezi kararı): engellenen cihazdan giriş ve ilk PIN reddedilir. Kayıtlı ortak cihaz
// muaftır (muafiyet çekirdeğin listesindedir); kartla giriş zaten yalnız kayıtlı cihazdadır. Cevap kapının cevabıyla aynıdır.
function girisEngeliniDenetle(istek: IstekBilgisi): void {
  const engel = cihazEngeliBul(istek.ip, 'giris', (ad) => istek.cerez(ad));
  if (engel !== null) throw yetkiYok(engelIletisi(engel.kod));
}

// Kişi engeli (4119 kural 3): parola doğrulandıktan sonra sorulur; yanlış parolayla engel öğrenilmez. Atılan hata işlemi geri
// alır, oturum açılmaz. Cevap cihaz engeliyle aynıdır.
function kisiEngeliniDenetle(kisiId: number): void {
  const engel = kisiEngeliBul(kisiId);
  if (engel !== null) throw yetkiYok(engelIletisi(engel.kod));
  // Mesai dışı giriş (4119 dilim 4c): pencere dışındaki giriş kaydedilir; Engelle kipinde aynı genel iletiyle reddedilir (neden söylenmez).
  if (mesaiDisiGirisiniDenetle(kisiId)) throw yetkiYok(ENGEL_ILETISI);
}

// Yeni oturum çerezi ve tarayıcıya cihaz bağı daveti (2226-6 a); önceki oturumun bağ çerezi artık geçmez, silinir.
function oturumCereziYaz(istek: IstekBilgisi, anahtar: string, azamiSn: number): void {
  istek.cerezYaz(CEREZ_ADI, anahtar, azamiSn);
  if (istek.cerez(BAG_CEREZI) !== null) istek.cerezSil(BAG_CEREZI);
  const davet = cihazBagiDaveti(anahtar);
  if (davet !== null) istek.baslikYaz('Secure-Session-Registration', davet);
}

// Saat parametredir ki test giriş beklemesini saat beklemeden sınayabilsin; üretimde null: veritabanı saati.
export function oturumUclari(simdi: () => Simdi = () => null) {
  return [
    uc({
      yontem: 'GET',
      yol: '/oturum',
      yetki: 'acik',
      // Çerezsiz istek veritabanına dokunmaz: veritabanı yokken de giriş ekranı açılabilsin.
      txDisi: true,
      cevap: oturumCevabi,
      isle: async ({ db, kullanici, istek }) => ({
        kullanici: await oturumKullanicisi(db, istek.cerez(CEREZ_ADI), kullanici, istek.cerez(CIHAZ_CEREZI), istek.cerez(BAG_CEREZI)),
      }),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/giris',
      yetki: 'acik',
      govde: girisGovdesi,
      cevap: girisCevabi,
      isle: async ({ db, govde, istek, gunluk }) => {
        girisEngeliniDenetle(istek);
        const sonuc = await girisYap(db, { ...govde, ip: istek.ip, tarayici: istek.tarayici, gunluk }, simdi());
        if (sonuc.anahtar === null) return { kullanici: null, pinBelirlenecek: true as const };
        kisiEngeliniDenetle(sonuc.kullanici.id);
        await sinirliGirisiDenetle(db, sonuc.kullanici, istek.cerez(CIHAZ_CEREZI));
        // Bu tarayıcının eski anahtarı kapanır (2226-5 a): kopyalanmış çerez sahibi yeniden girince ölür; öbür cihazlar açık kalır.
        await cikisYap(db, istek.cerez(CEREZ_ADI));
        oturumCereziYaz(istek, sonuc.anahtar, oturumCerezSn(sonuc.kullanici));
        return { kullanici: await cihazaGoreKullanici(db, sonuc.kullanici, istek.cerez(CIHAZ_CEREZI)) };
      },
    }),
    // Kartla giriş (PIN'siz, 1897 b) yalnız yöneticinin ortak olarak kaydettiği cihazda (istasyon) açıktır; kişisel cihazda kart yolu yoktur ve hiçbir şey yazılmaz.
    uc({
      yontem: 'POST',
      yol: '/oturum/kart-giris',
      yetki: 'acik',
      govde: kartGirisGovdesi,
      cevap: oturumCevabi,
      isle: async ({ db, govde, istek, gunluk }) => {
        if (!(await cihazDurumu(db, istek.cerez(CIHAZ_CEREZI))).ortak) throw yetkiYok('Kartla giriş yalnız istasyon olarak kayıtlı cihazda yapılır.');
        const { anahtar, kullanici } = await kartlaGirisYap(db, { ...govde, ip: istek.ip, tarayici: istek.tarayici, gunluk }, simdi());
        // Oturum açıkken okutulan kart kişiyi değiştirir (1898 a): öncekinin oturumu kapanır, istasyonda iki oturum kalmaz.
        kisiEngeliniDenetle(kullanici.id);
        await sinirliGirisiDenetle(db, kullanici, istek.cerez(CIHAZ_CEREZI));
        await cikisYap(db, istek.cerez(CEREZ_ADI));
        oturumCereziYaz(istek, anahtar, oturumCerezSn(kullanici));
        return { kullanici: await cihazaGoreKullanici(db, kullanici, istek.cerez(CIHAZ_CEREZI)) };
      },
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/pin-belirle',
      yetki: 'acik',
      govde: pinBelirleGovdesi,
      cevap: oturumCevabi,
      isle: async ({ db, govde, istek, gunluk }) => {
        girisEngeliniDenetle(istek);
        const { anahtar, kullanici } = await ilkPiniBelirle(db, { ...govde, ip: istek.ip, tarayici: istek.tarayici, gunluk }, simdi());
        kisiEngeliniDenetle(kullanici.id);
        await sinirliGirisiDenetle(db, kullanici, istek.cerez(CIHAZ_CEREZI));
        await cikisYap(db, istek.cerez(CEREZ_ADI));
        oturumCereziYaz(istek, anahtar, oturumCerezSn(kullanici));
        return { kullanici: await cihazaGoreKullanici(db, kullanici, istek.cerez(CIHAZ_CEREZI)) };
      },
    }),
    // Sınırlı hesabın gizlilik taahhüdü (kart 2158, 2158-5 a). İç hesap 400 alır. Onaydan önce sınırlı hesap yalnız bu modüle girer.
    uc({
      yontem: 'POST',
      yol: '/hesabim/gizlilik-taahhudu',
      yetki: 'oturum', sahiplik: 'kendi',
      govde: gizlilikTaahhuduGovdesi,
      cevap: oturumCevabi,
      isle: async ({ db, kullanici, istek }) => ({
        kullanici: await gizlilikTaahhuduOnayla(db, kullanici, istek.cerez(CIHAZ_CEREZI)),
      }),
    }),
    uc({
      yontem: 'POST',
      yol: '/hesabim/parola-degistir',
      yetki: 'oturum', sahiplik: 'kendi',
      govde: kendiParolaGovdesi,
      cevap: parolaCevabi,
      isle: async ({ db, kullanici, govde, istek, gunluk }) => {
        await kendiParolasiniDegistir(
          db,
          kullanici.id,
          { ...govde, ip: istek.ip, oturumOzeti: istektekiOturumOzeti(istek), gunluk },
          simdi(),
        );
        return { tamam: true as const };
      },
    }),
    // Cihaz nabzı (1745 a): girişli her cihaz, ayrı işlem olmadan; telefon da gönderir (oturum telefon listesindedir). Dış izleyicinin
    // cihazı kurumun değildir, saatin tarayıcı oturumu yoktur: ikisi de reddedilir. Nabız kendi tablosunda iz bırakır; her beş
    // dakikada bir denetim satırı defteri şişirirdi (karar: denetimsiz).
    uc({
      yontem: 'POST',
      yol: '/oturum/nabiz',
      yetki: 'oturum', sahiplik: 'kendi',
      denetim: 'yok',
      govde: nabizGovdesi,
      cevap: nabizCevabi,
      isle: async ({ db, kullanici, govde: { terminal, ...govde }, istek, gunluk }) => {
        if (kullanici.disIzleyici === true) throw yetkiYok('Dış izleyici cihazı nabız göndermez.');
        const anahtar = istek.cerez(CEREZ_ADI);
        if (anahtar === null) throw yetkiYok('Nabız yalnız tarayıcı oturumundan gelir.');
        const yazildi = await nabizKaydet(db, anahtar, istek.cerez(CIHAZ_CEREZI), govde);
        // Sık diye yazılmayan nabzın haberi de geçer: aynı oturumun öteki sekmesi terminalin haberini susturmasın.
        if (terminal !== undefined) await terminalHaberiBildir(db, kullanici, terminal, (simdi() ?? new Date()).getTime(), gunluk);
        return { yazildi };
      },
    }),
    uc({
      yontem: 'POST',
      yol: '/hesabim/pin-degistir',
      yetki: 'oturum', sahiplik: 'kendi',
      govde: kendiPinGovdesi,
      cevap: parolaCevabi,
      isle: async ({ db, kullanici, govde, istek, gunluk }) => {
        await kendiPininiDegistir(
          db,
          kullanici.id,
          { ...govde, ip: istek.ip, oturumOzeti: istektekiOturumOzeti(istek), gunluk },
          simdi(),
        );
        return { tamam: true as const };
      },
    }),
    // Akıllı saat (kart #1632). Saatin oturumu yoktur: isteği açma ve sorma oturumsuzdur, onay oturumu açık kişinindir.
    // Kişi kendi saatini, rol yöneten herkesinkini kapatır.
    uc({
      yontem: 'POST',
      yol: '/oturum/saat-istegi',
      yetki: 'acik',
      cevap: saatIstegiCevabi,
      isle: ({ db, istek }) => saatIstegiAc(db, istek.ip),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/saat-istegi/sor',
      yetki: 'acik',
      govde: saatIstegiSorGovdesi,
      cevap: saatIstegiSorCevabi,
      isle: async ({ db, govde, istek, gunluk }) => {
        const s = await saatIstegiSor(db, { istek: govde.istek, ip: istek.ip, gunluk }, simdi());
        return s.durum === 'onaylandi' ? { durum: s.durum, belirtec: s.belirtec, son: s.son, kisi: { ad: s.kullanici.ad } } : s;
      },
    }),
    uc({
      yontem: 'POST',
      yol: '/hesabim/saat-onayla',
      yetki: 'oturum', sahiplik: 'kendi',
      govde: saatOnaylaGovdesi,
      cevap: saatCihaziKapatCevabi,
      isle: async ({ db, kullanici, govde, istek, gunluk }) => {
        await saatIsteginiOnayla(db, kullanici.id, { kod: govde.kod, ip: istek.ip, gunluk }, simdi());
        return { tamam: true as const };
      },
    }),
    // Açık oturumlarım (2226-7 a): kişi yalnız kendi oturumlarını görür ve bu cihaz dışındakileri kapatır.
    uc({
      yontem: 'GET',
      yol: '/hesabim/oturumlar',
      yetki: 'oturum', sahiplik: 'kendi',
      cevap: acikOturumlarCevabi,
      isle: async ({ db, kullanici, istek }) => ({ oturumlar: await acikOturumlarim(db, kullanici.id, istektekiOturumOzeti(istek)) }),
    }),
    uc({
      yontem: 'POST',
      yol: '/hesabim/oturumlar/digerlerini-kapat',
      yetki: 'oturum', sahiplik: 'kendi',
      cevap: digerOturumlariKapatCevabi,
      isle: async ({ db, kullanici, istek }) => ({ kapanan: await digerOturumlarimiKapat(db, kullanici.id, istektekiOturumOzeti(istek)) }),
    }),
    uc({
      yontem: 'GET',
      yol: '/hesabim/saat-cihazlari',
      yetki: 'oturum', sahiplik: 'kendi',
      cevap: saatCihazlariCevabi,
      isle: async ({ db, kullanici }) => ({ cihazlar: await saatCihazlari(db, kullanici.id) }),
    }),
    uc({
      yontem: 'POST',
      yol: '/hesabim/saat-cihazlari/:id/kapat',
      yetki: 'oturum', sahiplik: 'kendi',
      parametre: saatCihaziParametresi,
      cevap: saatCihaziKapatCevabi,
      isle: async ({ db, kullanici, parametre }) => {
        await saatCihaziniKapat(db, parametre.id, kullanici.id, kullanici.id);
        return { tamam: true as const };
      },
    }),
    uc({
      yontem: 'GET',
      yol: '/oturum/saat-cihazlari',
      yetki: 'kisiler.rol-yonet',
      cevap: saatCihazlariCevabi,
      isle: async ({ db }) => ({ cihazlar: await saatCihazlari(db, null) }),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/saat-cihazlari/:id/kapat',
      yetki: 'kisiler.rol-yonet',
      parametre: saatCihaziParametresi,
      cevap: saatCihaziKapatCevabi,
      isle: async ({ db, kullanici, parametre }) => {
        await saatCihaziniKapat(db, parametre.id, kullanici.id, null);
        return { tamam: true as const };
      },
    }),
    // Ortak cihaz (kart #739, karar 738 a). Cihaz çerezi oturum çerezinden ayrıdır ve çıkışta kalır; ortak cihazda Arkon dosyaları
    // çıkışta silinmez, kayıtsız cihaz kalıcı veri tutmaz. Durum her oturumdaki kişiye açıktır: istemci yerel depolama kipini buna göre seçer.
    uc({
      yontem: 'GET',
      yol: '/oturum/cihaz',
      yetki: 'oturum', sahiplik: 'kendi',
      cevap: cihazDurumuCevabi,
      isle: async ({ db, istek }) => {
        const belirtec = istek.cerez(CIHAZ_CEREZI);
        const { bayatCerez, ...durum } = await cihazDurumu(db, belirtec);
        if (bayatCerez) istek.cerezSil(CIHAZ_CEREZI);
        // Kullanılan cihazın çerezi tazelenir: tarayıcının çerez ömrü dolup cihaz kendiliğinden kişisele dönmesin.
        else if (durum.ortak && belirtec !== null) istek.cerezYaz(CIHAZ_CEREZI, belirtec, CIHAZ_CEREZ_SN);
        return durum;
      },
    }),
    uc({
      yontem: 'GET',
      yol: '/oturum/ortak-cihazlar',
      yetki: 'oturum.ortak-cihaz',
      cevap: ortakCihazlarCevabi,
      isle: async ({ db, istek }) => ({ cihazlar: await ortakCihazlar(db, istek.cerez(CIHAZ_CEREZI)) }),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/ortak-cihazlar',
      yetki: 'oturum.ortak-cihaz',
      govde: ortakCihazKaydetGovdesi,
      cevap: ortakCihazKaydetCevabi,
      isle: async ({ db, kullanici, govde, istek }) => {
        const { cihaz, belirtec } = await ortakCihazKaydet(db, kullanici, govde.ad, govde.profil, istek.cerez(CIHAZ_CEREZI));
        istek.cerezYaz(CIHAZ_CEREZI, belirtec, CIHAZ_CEREZ_SN);
        return { cihaz };
      },
    }),
    // İptal durum komutudur: yinelenen istek açık cihaz bulamaz, 404 alır.
    uc({
      yontem: 'POST',
      yol: '/oturum/ortak-cihazlar/:id/kapat',
      yetki: 'oturum.ortak-cihaz',
      parametre: ortakCihazParametresi,
      cevap: ortakCihazKapatCevabi,
      isle: async ({ db, kullanici, parametre, istek }) => {
        if (await ortakCihaziKapat(db, parametre.id, kullanici.id, istek.cerez(CIHAZ_CEREZI))) istek.cerezSil(CIHAZ_CEREZI);
        return { tamam: true as const };
      },
    }),
    // Cihaz profili (kart #1358; 1339 a, 1341 a, 1347 a). Yazmalar ayrıca Tam profilli cihaz ister (servis denetler); okuma yöneticinin
    // her cihazından açıktır. İşlem ortak cihaz kaydıyla aynıdır: rol x işlem değişmez.
    uc({
      yontem: 'POST',
      yol: '/oturum/ortak-cihazlar/:id/profil',
      yetki: 'oturum.ortak-cihaz',
      parametre: ortakCihazParametresi,
      govde: profilAtaGovdesi,
      cevap: profilAtaCevabi,
      isle: async ({ db, kullanici, parametre, govde, istek }) => ({
        cihaz: await profilAta(db, kullanici, parametre.id, govde, istek.cerez(CIHAZ_CEREZI)),
      }),
    }),
    uc({
      yontem: 'GET',
      yol: '/oturum/cihaz-profilleri',
      yetki: 'oturum.ortak-cihaz',
      cevap: cihazProfilleriCevabi,
      isle: ({ db }) => profilListesi(db),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/cihaz-profilleri/:kod/sayfalar',
      yetki: 'oturum.ortak-cihaz',
      parametre: cihazProfiliParametresi,
      govde: profilSayfalariGovdesi,
      cevap: profilSayfalariCevabi,
      isle: async ({ db, kullanici, parametre, govde }) => ({ profil: await profilSayfalariniYaz(db, kullanici, parametre.kod, govde) }),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/cihaz-ayari/kayitsiz-profil',
      yetki: 'oturum.ortak-cihaz',
      govde: kayitsizProfilGovdesi,
      cevap: kayitsizProfilCevabi,
      isle: ({ db, kullanici, govde }) => kayitsizProfiliYaz(db, kullanici, govde),
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/cikis',
      yetki: 'acik',
      cevap: cikisCevabi,
      isle: async ({ db, istek }) => {
        await cikisYap(db, istek.cerez(CEREZ_ADI));
        istek.cerezSil(CEREZ_ADI);
        if (istek.cerez(BAG_CEREZI) !== null) istek.cerezSil(BAG_CEREZI);
        return undefined;
      },
    }),
    // Cihaza bağlı oturum (2226-6 a, W3C DBSC): bu iki ucu tarayıcı kendisi çağırır; ekran kullanmaz. Kimlik oturum çereziyle
    // servis içinde denetlenir: bağ çerezinin süresi dolmuşken kapı kimliği çözemez, yenileme yine de geçebilmelidir.
    uc({
      yontem: 'POST',
      yol: '/oturum/cihaz-bagi/kayit',
      yetki: 'acik',
      cevap: cihazBagiCevabi,
      isle: async ({ db, istek }) => {
        const { belirtec, talimat } = await cihazBaginiKaydet(db, {
          anahtar: istek.cerez(CEREZ_ADI), cihazBelirteci: istek.cerez(CIHAZ_CEREZI), kanit: istek.baslik('Secure-Session-Response'),
        });
        istek.cerezYaz(BAG_CEREZI, belirtec, BAG_CEREZ_SN);
        return talimat;
      },
    }),
    uc({
      yontem: 'POST',
      yol: '/oturum/cihaz-bagi/yenile',
      yetki: 'acik',
      cevap: cihazBagiCevabi,
      isle: async ({ db, istek, gunluk }) => {
        const sonuc = await cihazBaginiYenile(db, {
          anahtar: istek.cerez(CEREZ_ADI),
          cihazBelirteci: istek.cerez(CIHAZ_CEREZI),
          oturumKimligiBasligi: istek.baslik('Sec-Secure-Session-Id'),
          kanit: istek.baslik('Secure-Session-Response'),
          gunluk,
        });
        if (sonuc.tur === 'meydan') {
          // 403 tarayıcıya "bu meydanı imzala ve yeniden dene" der (W3C DBSC 8.8); başlık hata cevabında da kalır.
          istek.baslikYaz('Secure-Session-Challenge', sonuc.baslik);
          throw yetkiYok('Cihaz bağı kanıtı gerekli.');
        }
        istek.cerezYaz(BAG_CEREZI, sonuc.belirtec, BAG_CEREZ_SN);
        return sonuc.talimat;
      },
    }),
  ];
}

export const uclar = oturumUclari();
