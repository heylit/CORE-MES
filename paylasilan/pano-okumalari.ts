import { ADIMLI_OKUMA_ISLEMLERI, ISTASYON_YAZMA_ISLEMLERI, type Islem } from './islemler.ts';

// Widget paneli her sayfada açık durur (kart 5371): okuduğu uçta reddedilen kaynak ret üstüne ret üretir, sunucu bunu "yetki reddi serisi"
// sayar. Tablo kaynağın görünme işlemi ile okuduğu ucu yan yana yazar; iki test birlikte ölçer: istemci testi tabloyu kaynağın kendisiyle,
// sunucu testi (pano-okuma.test.ts) ucun yetkisiyle karşılaştırır. Biri değişip öteki kalırsa test düşer.
export interface PanoOkumasi {
  // Birini taşıyan kişi kaynağı ya da tuşu görür; gerek verilmişse onların hepsi de aranır.
  goren: readonly Islem[];
  gerek?: readonly Islem[];
  // Sunucudaki uç, yöntemiyle.
  uclar: readonly string[];
}

const STOK_OKUYAN = [
  'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.konum-yaz', 'stok.raf-yaz', 'stok.harita-yaz', 'stok.malzeme-ayari', 'stok.geri-al', 'stok.toplama',
] as const satisfies readonly Islem[];

export const PANO_OKUMALARI: Readonly<Record<string, PanoOkumasi>> = {
  'arkon-hazirlik-is': { goren: ['arkon.hazirlik'], gerek: ['sayfa.arkon'], uclar: ['GET /arkon/ozet'] },
  'arkon-kalite-is': { goren: ['arkon.kalite'], gerek: ['sayfa.arkon'], uclar: ['GET /arkon/ozet'] },
  'arkon-bakim-is': { goren: ['arkon.bakim'], gerek: ['sayfa.arkon'], uclar: ['GET /arkon/ozet'] },
  'finans-is': { goren: ['finans.oku'], uclar: ['GET /finans/ozet'] },
  'idari-isler-is': { goren: ['idari-isler.oku'], uclar: ['GET /idari-isler/bugun'] },
  'istasyonlar-duran-is': { goren: ['sayfa.istasyonlar', 'sayfa.terminal', 'arkon.bakim'], uclar: ['GET /istasyonlar/pano-ozeti', 'GET /oturum'] },
  'istasyonlar-makine-grafik': { goren: ['sayfa.istasyonlar', ...ISTASYON_YAZMA_ISLEMLERI], uclar: ['GET /makineler', 'GET /makine-canli-durumlari'] },
  'kalibrasyon-is': { goren: ['sayfa.kalibrasyon', 'kalibrasyon.oku'], uclar: ['GET /olcu-aletleri/ozet'] },
  'kalite-merkezi-ilk-parca-is': { goren: ['kalite-merkezi.onayla'], uclar: ['GET /kalite-merkezi/ilk-parca/bekleyenler'] },
  'kalite-merkezi-hatali-is': { goren: ['kalite-merkezi.onayla'], uclar: ['GET /kalite-merkezi/hatali/bekleyenler'] },
  'kalite-merkezi-giris-is': { goren: ['kalite-merkezi.onayla'], uclar: ['GET /kalite-merkezi/giris/bekleyenler'] },
  'kalite-merkezi-uygunsuzluk-is': { goren: ['kalite-merkezi.yaz'], gerek: ['kalite-merkezi.oku'], uclar: ['GET /kalite-merkezi/ozet'] },
  'kalite-merkezi-karar-olcu': { goren: ['kalite-merkezi.onayla'], uclar: ['GET /kalite-merkezi/ilk-parca/bekleyenler', 'GET /kalite-merkezi/hatali/bekleyenler', 'GET /kalite-merkezi/giris/bekleyenler'] },
  'kalite-merkezi-uygunsuzluk-olcu': { goren: ['kalite-merkezi.oku'], uclar: ['GET /kalite-merkezi/ozet'] },
  'kisiler-eksik-is': { goren: ['kisiler.yaz'], gerek: ['kisiler.oku'], uclar: ['GET /kisiler/eksik-bilgi-ozeti'] },
  'malzemeler-onay-is': { goren: ['malzemeler.onayla'], uclar: ['GET /malzemeler/ozet'] },
  'nizamiye-is': { goren: ['nizamiye.oku'], uclar: ['GET /nizamiye/kapi'] },
  'oee-olcu': { goren: ['oee.oku'], uclar: ['GET /oee'] },
  'plan-is': { goren: ['plan.oku', 'plan.yaz'], uclar: ['GET /plan'] },
  'rota-onay-is': { goren: ['rota.onayla'], uclar: ['GET /rota/revizyon-ozeti'] },
  'rota-revizyon-is': { goren: ['rota.revizyon-yaz', 'rota.onaya-gonder'], uclar: ['GET /rota/revizyon-ozeti'] },
  'plan-doluluk-olcu': { goren: ['plan.oku', 'plan.yaz'], uclar: ['GET /plan'] },
  'satin-alma-is': { goren: ['satin-alma.yaz'], uclar: ['GET /satin-alma/ozet'] },
  'satin-alma-onay-is': { goren: ['satin-alma.onayla'], uclar: ['GET /satin-alma/ozet'] },
  'satin-alma-planlama-onayi-is': { goren: ['satin-alma.planlama-onayi'], uclar: ['GET /satin-alma/ozet'] },
  'satin-alma-mal-kabul-is': { goren: ['stok.giris'], uclar: ['GET /satin-alma/ozet'] },
  'satin-alma-mal-kabul-olcu': { goren: ['stok.giris'], uclar: ['GET /satin-alma/ozet'] },
  'satin-alma-akis-grafik': { goren: ['satin-alma.oku', 'satin-alma.yaz'], uclar: ['GET /satin-alma/ozet'] },
  'sevkiyat-is': { goren: ['sevkiyat.onayla'], gerek: ['sevkiyat.oku'], uclar: ['GET /sevkiyat/ozet'] },
  'siparisler-onay-is': { goren: ['siparisler.onayla'], gerek: ['siparisler.oku'], uclar: ['GET /siparisler'] },
  'siparisler-teklif-is': { goren: ['siparisler.yaz'], gerek: ['siparisler.oku'], uclar: ['GET /siparisler/ozet'] },
  'siparisler-termin-is': { goren: ['siparisler.oku'], uclar: ['GET /siparisler/ozet'] },
  'siparisler-aylik-olcu': { goren: ['siparisler.oku'], uclar: ['GET /siparisler/ozet'] },
  'siparisler-termin-grafik': { goren: ['siparisler.oku'], uclar: ['GET /siparisler/termin-dagilimi'] },
  'stok-istek-is': { goren: ['stok.transfer'], uclar: ['GET /stok/ozet'] },
  'stok-dusuk-is': { goren: ['sayfa.stok', ...STOK_OKUYAN], uclar: ['GET /stok/ozet'] },
  'stok-sayim-is': { goren: ['stok.sayim'], uclar: ['GET /stok/ozet'] },
  'stok-istek-olcu': { goren: ['stok.transfer'], uclar: ['GET /stok/ozet'] },
  'stok-kritik-olcu': { goren: ['sayfa.stok', ...STOK_OKUYAN], uclar: ['GET /stok/panel'] },
  'stok-hareket-olcu': { goren: ['sayfa.stok', ...STOK_OKUYAN], uclar: ['GET /stok/panel'] },
  'stok-eksik-emir-is': { goren: ['sayfa.stok', ...STOK_OKUYAN], uclar: ['GET /stok/ozet'] },
  'uretim-emirleri-planlanacak-is': { goren: ['uretim-emirleri.plana-al'], uclar: ['GET /uretim-emirleri/ozet'] },
  'uretim-emirleri-kuyrugum-is': { goren: ['terminal.uret'], uclar: ['GET /uretim-emirleri/ozet'] },
  'uretim-emirleri-uretim-olcu': { goren: ADIMLI_OKUMA_ISLEMLERI, uclar: ['GET /uretim-emirleri/gunluk-uretim'] },
  'uretim-emirleri-hurda-grafik': { goren: ADIMLI_OKUMA_ISLEMLERI, uclar: ['GET /uretim-emirleri/gunluk-uretim'] },
  'uretim-emirleri-durus-olcu': { goren: ADIMLI_OKUMA_ISLEMLERI, uclar: ['GET /uretim-emirleri/durus-dagilimi'] },
  'vardiya-vardiyasiz-is': { goren: ['vardiya.yaz'], uclar: ['GET /vardiya-personeli'] },
  'mini-satin-alma': { goren: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'], uclar: ['GET /satin-alma/ozet'] },
  'mini-planlama': { goren: ['plan.oku', 'plan.yaz'], uclar: ['GET /plan'] },
  // Pano plana alınacak emri yalnız bunlardan biri olana okur.
  'mini-planlama-emir': { goren: ADIMLI_OKUMA_ISLEMLERI, uclar: ['GET /uretim-emirleri/ozet'] },
  'mini-uretim': { goren: ADIMLI_OKUMA_ISLEMLERI, uclar: ['GET /uretim-emirleri/gunluk-uretim', 'GET /uretim-emirleri/ozet'] },
  'mini-uretim-terminali': { goren: ['sayfa.uretim-terminali'], uclar: ['GET /arkon/islerim'] },
  'mini-stok': { goren: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.sayim', 'stok.toplama'], uclar: ['GET /stok/is-kutusu'] },
  // Pano sevk listesini yalnız bu ikisinden biri olana okur.
  'mini-stok-sevk': { goren: ['stok.cikis', 'stok.giris'], uclar: ['GET /stok/depo-sevk'] },
};

// Pratik tuş, açtığı ekranda kaydeden ucun işlemini ister: yalnız okuyana "Sipariş ver" çizilmez. Yalnız liste açan tuş burada yoktur.
export const KOMUT_YAZMALARI: Readonly<Record<string, PanoOkumasi>> = {
  'satin-alma-talep-ac': { goren: ['satin-alma.talep-ac'], uclar: ['POST /satin-alma-talepleri/ac'] },
  'satin-alma-siparis-ver': { goren: ['satin-alma.yaz'], uclar: ['POST /satin-alma-talepleri/:id/siparis-ver'] },
  'satin-alma-onay-bekleyenler': { goren: ['satin-alma.onayla'], uclar: ['POST /satin-alma-talepleri/:id/talep-onayi', 'POST /satin-alma-talepleri/:id/karar-onayi'] },
  'siparis-yeni': { goren: ['siparisler.yaz'], uclar: ['POST /siparisler/ekle'] },
  'siparis-onay-bekleyen': { goren: ['siparisler.onayla'], uclar: ['POST /siparisler/:id/onayla'] },
  'arkon-makineye-ver': { goren: ['arkon.kuyruk-ata'], uclar: ['POST /arkon/saha-atamasi/ver'] },
  'vardiya-fazla-mesai-yaz': { goren: ['vardiya.yaz'], uclar: ['POST /fazla-mesai'] },
  'vardiya-planli-durus-yaz': { goren: ['vardiya.durus-yaz'], uclar: ['POST /planli-duruslar'] },
};
