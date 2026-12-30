import { uc } from '#cekirdek/uc.ts';
import {
  bulCevabi, bulSorgusu, atlaCevabi, atlaGovdesi, baskiParametresi, basCevabi, basGovdesi, baskilarCevabi, bekleyenlerCevabi, cikmadiCevabi, cikmadiGovdesi, ciktiCevabi, ciktiSorgusu, etiketlerCevabi, indirCevabi, indirGovdesi, kayitCiktiCevabi, kayitCiktiSorgusu, raflarCevabi, sablonListesiOgesi, sablonOlcusuGovdesi, sablonParametresi, sablonlarCevabi, secimListesiCevabi, secimSorgusu,
  yaziciAcGovdesi, yaziciGuncelleGovdesi, yaziciParametresi, yaziciSemasi, yazicilarCevabi, yazdirCevabi, yazdirGovdesi,
} from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { bul } from './bul.ts';
import { secimListesi } from './liste.ts';
import { atla, bas, cikmadi, varsayilanYap, baskilar, bekleyenler, etiketler, indir, kayitCiktisi, ornekCikti, rafSecenekleri, sablonlar, sablonOlcusuYaz, yaziciAc, yaziciDuzenle, yazicilar, yazdir } from './servis.ts';

// Örnek değerli önizleme sayfayı görene açıktır; gerçek kayıt, yazıcı ve baskı kaydı ayrı işlemler ister (99 evet).
const OKUMA = { biri: ['sayfa.etiket-merkezi'] } as const;
const YAZICI_OKUMA = { biri: ['etiket-merkezi.oku', 'etiket-merkezi.yazici-yaz'] } as const;

export const uclar = [
  uc({ yontem: 'GET', yol: '/etiket-merkezi/sablonlar', yetki: OKUMA, cevap: sablonlarCevabi, isle: ({ db }) => sablonlar(db) }),
  // 3306 a: varsayılan ölçü bütün cihazlarda geçerlidir; şablon düzenleme işlemi (sablon-yaz) olan değiştirir. Yineleme ikinci satır açmaz.
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/sablonlar/:anahtar/olcu',
    yetki: 'etiket-merkezi.sablon-yaz',
    tekrarKorumali: true,
    parametre: sablonParametresi,
    govde: sablonOlcusuGovdesi,
    cevap: sablonListesiOgesi,
    isle: ({ db, kullanici, parametre, govde }) => sablonOlcusuYaz(db, kullanici, parametre.anahtar, govde.olcu),
  }),
  // 3544: türün varsayılan yerleşimi bütün cihazlar için; ölçü komutuyla aynı işlem. Yineleme yeni satır açmaz (aynı istek kimliği ilk cevabı döner).
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/sablonlar/:anahtar/varsayilan',
    yetki: 'etiket-merkezi.sablon-yaz',
    tekrarKorumali: true,
    parametre: sablonParametresi,
    cevap: sablonListesiOgesi,
    isle: ({ db, kullanici, parametre }) => varsayilanYap(db, kullanici, parametre.anahtar),
  }),
  // Etiket listesi katalogdur, kayıt taşımaz: şablon listesi gibi sayfayı görene açık.
  uc({ yontem: 'GET', yol: '/etiket-merkezi/etiketler', yetki: OKUMA, cevap: etiketlerCevabi, isle: ({ db }) => etiketler(db) }),
  uc({
    yontem: 'GET',
    yol: '/etiket-merkezi/sablonlar/:anahtar/cikti',
    yetki: OKUMA,
    parametre: sablonParametresi,
    sorgu: ciktiSorgusu,
    cevap: ciktiCevabi,
    isle: ({ db, parametre, sorgu }) => ornekCikti(db, parametre.anahtar, sorgu),
  }),
  uc({
    yontem: 'GET',
    yol: '/etiket-merkezi/sablonlar/:anahtar/kayit-cikti',
    yetki: 'etiket-merkezi.oku',
    parametre: sablonParametresi,
    sorgu: kayitCiktiSorgusu,
    cevap: kayitCiktiCevabi,
    isle: ({ db, kullanici, parametre, sorgu: { tur, id, koliSayisi, koliIci, ...secenek } }) => kayitCiktisi(
      db, parametre.anahtar, { tur, idler: id, ...(koliSayisi === undefined && koliIci === undefined ? {} : { koli: { sayi: koliSayisi ?? 1, ici: koliIci ?? null } }) }, secenek, kullanici,
    ),
  }),
  // Arama ve okutma kayıt numarası gösterir: kayıt çıktısıyla aynı işlem.
  uc({ yontem: 'GET', yol: '/etiket-merkezi/bul', yetki: 'etiket-merkezi.oku', sorgu: bulSorgusu, cevap: bulCevabi, isle: ({ db, kullanici, sorgu }) => bul(db, kullanici, sorgu.q) }),
  // Seçerek basmanın listesi (5353): numara ve ad gösterir, miktar ve fiyat taşımaz.
  uc({ yontem: 'GET', yol: '/etiket-merkezi/kayitlar', yetki: 'etiket-merkezi.oku', sorgu: secimSorgusu, cevap: secimListesiCevabi, isle: ({ db, kullanici, sorgu }) => secimListesi(db, kullanici, sorgu) }),
  // Raf seçimi gerçek kayıt okumasıdır: kayıt çıktısıyla aynı işlem.
  uc({ yontem: 'GET', yol: '/etiket-merkezi/raflar', yetki: 'etiket-merkezi.oku', cevap: raflarCevabi, isle: ({ db }) => rafSecenekleri(db) }),
  uc({ yontem: 'GET', yol: '/etiket-merkezi/yazicilar', yetki: YAZICI_OKUMA, cevap: yazicilarCevabi, isle: ({ db }) => yazicilar(db) }),
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/yazicilar/ac',
    yetki: 'etiket-merkezi.yazici-yaz',
    govde: yaziciAcGovdesi,
    cevap: yaziciSemasi,
    isle: ({ db, kullanici, govde }) => yaziciAc(db, kullanici, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/yazicilar/:id/guncelle',
    yetki: 'etiket-merkezi.yazici-yaz',
    parametre: yaziciParametresi,
    govde: yaziciGuncelleGovdesi,
    cevap: yaziciSemasi,
    isle: ({ db, kullanici, parametre, govde }) => yaziciDuzenle(db, kullanici, parametre.id, govde),
  }),
  // Ağ yinelemesi ikinci baskı açmaz: aynı istek kimliği ilk cevabı döner.
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/sablonlar/:anahtar/bas',
    yetki: 'etiket-merkezi.bas',
    tekrarKorumali: true,
    parametre: sablonParametresi,
    govde: basGovdesi,
    cevap: basCevabi,
    isle: ({ db, kullanici, parametre, govde }) => bas(db, kullanici, parametre.anahtar, govde),
  }),
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/sablonlar/:anahtar/indir',
    yetki: 'etiket-merkezi.bas',
    tekrarKorumali: true,
    parametre: sablonParametresi,
    govde: indirGovdesi,
    cevap: indirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => indir(db, kullanici, parametre.anahtar, govde),
  }),
  // Tarayıcıdan vektörel yazdırma (kart 2904) "Yazıcı için indir" ile aynı işlemle açılır; yineleme ikinci defter satırı açmaz.
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/sablonlar/:anahtar/yazdir',
    yetki: 'etiket-merkezi.bas',
    tekrarKorumali: true,
    parametre: sablonParametresi,
    govde: yazdirGovdesi,
    cevap: yazdirCevabi,
    isle: ({ db, kullanici, parametre, govde }) => yazdir(db, kullanici, parametre.anahtar, govde),
  }),
  // Bekleyen etiketler gerçek kayıt okumasıdır (lot, durum, malzeme): kayıt çıktısıyla aynı işlem.
  uc({ yontem: 'GET', yol: '/etiket-merkezi/bekleyenler', yetki: 'etiket-merkezi.oku', cevap: bekleyenlerCevabi, isle: ({ db }) => bekleyenler(db) }),
  // Basılmayacak işareti basma kararıdır: basan işaretler (yeni işlem açılmadı, 2223-4 a). Yineleme ikinci satır açmaz.
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/bekleyenler/atla',
    yetki: 'etiket-merkezi.bas',
    tekrarKorumali: true,
    govde: atlaGovdesi,
    cevap: atlaCevabi,
    isle: ({ db, kullanici, govde }) => atla(db, kullanici, govde),
  }),
  // "Çıkmadı" işareti de basma kararıdır (3598): yeni işlem açılmadı. Yineleme ikinci satır açmaz.
  uc({
    yontem: 'POST',
    yol: '/etiket-merkezi/baskilar/:id/cikmadi',
    yetki: 'etiket-merkezi.bas',
    tekrarKorumali: true,
    parametre: baskiParametresi,
    govde: cikmadiGovdesi,
    cevap: cikmadiCevabi,
    isle: ({ db, kullanici, parametre, govde }) => cikmadi(db, kullanici, parametre.id, govde),
  }),
  uc({ yontem: 'GET', yol: '/etiket-merkezi/baskilar', yetki: 'etiket-merkezi.oku', cevap: baskilarCevabi, isle: ({ db }) => baskilar(db) }),
];
