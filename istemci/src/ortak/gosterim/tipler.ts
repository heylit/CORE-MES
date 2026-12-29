// Anlatımlı gösterim: gerçek ekran örnek veriyle açılır, oynatıcı düğmelere dokunur ve yanında ne yaptığını yazar. Adımlar düz veridir:
// oynatıcı bunları canlandırır, tarayıcı testi aynı adımları gerçek tıklamayla koşar. Modül kendi sayfasının gösterimini bildirir
// (istemci/src/moduller/<ad>/izle.ts), örnek cevaplarını da kendisi verir (<ad>/izle-ornek.ts, yalnız gösterim açılınca iner).

// Düğme ekrandaki adıyla aranır: yazı değişince gösterim de testi de durur. `pencere` yalnız en üstteki açık pencerede arar.
export type Hedef =
  | { dugme: string; tam?: true; pencere?: true }
  | { secici: string; pencere?: true }
  // Yazı alanı ya da açılır liste, ekrandaki etiketinin başıyla; `tam`: adı aynı sözle başlayan başka alan varken etiketin bütünü.
  | { alan: string; tam?: true; pencere?: true };

export type Beklenti =
  // Açık pencere sayısı.
  | { pencere: number }
  // Görünür öğenin bütün yazısı.
  | { secici: string; metin: string }
  // Yazı alanının içindeki değer; açılır listede seçili seçeneğin yazısının başı.
  | { alan: string; tam?: true; deger: string }
  // Görünür öğenin yazısında geçen söz.
  | { secici: string; icerir: string };

interface OrtakAdim {
  metin: string;
  hedef: Hedef;
  // Metnin söz ettiği öteki yerler: balon bunları da örtmez.
  bak?: readonly Hedef[];
}
// Ekrana dokunan adımın sonucu zorunludur: dokunuş tutmazsa gösterim yanlış anlatmayı sürdürmez, durur.
export interface YazmaAdimi extends OrtakAdim {
  eylem: 'yaz';
  hedef: Extract<Hedef, { alan: string }>;
  // Alandaki eski yazının yerine geçer.
  deger: string;
  // Yazdıktan sonra Enter'a basılır.
  enter?: true;
  sonuc: readonly [Beklenti, ...Beklenti[]];
}
export interface DokunmaAdimi extends OrtakAdim {
  eylem: 'dokun' | 'tut';
  kez?: number;
  // Aynı pencerede sırayla dokunulan sonraki düğmeler (rakam tuşları).
  sonraki?: readonly string[];
  // Dar ekranda menünün içine giren düğme: hedef görünmüyorsa önce bu düğmeye dokunulur.
  yoksa?: Extract<Hedef, { dugme: string }>;
  // Geniş ekranda araya giren düğme: dokunuştan sonra görünürse ona da dokunulur; dar ekran sonuca doğrudan gelir.
  ardindan?: Extract<Hedef, { dugme: string }>;
  sonuc: readonly [Beklenti, ...Beklenti[]];
}
// Açılır listeden seçme: `deger` seçeneğin ekrandaki yazısının başıdır.
export interface SecmeAdimi extends OrtakAdim {
  eylem: 'sec';
  hedef: Extract<Hedef, { alan: string }>;
  deger: string;
  sonuc: readonly [Beklenti, ...Beklenti[]];
}
// Dosya ekleme: hedef, kişinin dosya seçmek için dokunduğu yerdir (dosya girişi onun içindedir). Dosyanın içi örnektir (ornek-dosya.ts).
export interface DosyaAdimi extends OrtakAdim {
  eylem: 'dosya';
  deger: `${string}.${'pdf' | 'step'}`;
  sonuc: readonly [Beklenti, ...Beklenti[]];
}
// Tabloya yapıştırma: `satirlar` Excel'den kopyalanan hücrelerdir.
export interface YapistirmaAdimi extends OrtakAdim {
  eylem: 'yapistir';
  satirlar: readonly (readonly string[])[];
  sonuc: readonly [Beklenti, ...Beklenti[]];
}
export interface OkumaAdimi extends OrtakAdim { eylem?: undefined }
export type Adim = OkumaAdimi | DokunmaAdimi | YazmaAdimi | SecmeAdimi | DosyaAdimi | YapistirmaAdimi;

export interface Bolum {
  baslik: string;
  adimlar: readonly [Adim, ...Adim[]];
  // Bölüm bitince ekranın durduğu hâl. Sonraki bölümün hazır örneği de bu hâlle açılır.
  son: readonly [Beklenti, ...Beklenti[]];
}

// yazi: uyarının nedenini yazan iç öğe; verilmezse öğenin kendi adı ya da yazısı.
export interface UyariYeri { secici: string; yazi?: string }

export interface GosterimTanimi {
  ad: string;
  // Anlatılan sayfa; kişi bu sayfayı görmüyorsa gösterim de listede çıkmaz.
  yol: string;
  // Sayfayı görüp bu işlemleri yapamayan kişiye, basamayacağı düğmenin gösterimi önerilmez.
  islemler: readonly string[];
  baslik: string;
  // Son kart: kişinin öğrendiği.
  bitis: string;
  // Kişinin gerçek işinden gelen, gösterimi duraklatan uyarının yeri (rol="alert" her sayfada sayılır).
  gercekUyari: readonly UyariYeri[];
  // Örnek ekran bu öğeler görününce hazırdır.
  hazir: readonly [Beklenti, ...Beklenti[]];
  bolumler: readonly [Bolum, ...Bolum[]];
}
