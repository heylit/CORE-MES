// Başka modül ekranlarının ithal edebildiği tek dosya.

// Okutulan mamulün sevkleri ve sevk işini ilerleten düğmeler (kart #96); Malzeme · Teslim paneli Teslim et altında gösterir.
export { UrunSevkleri } from './UrunSevki.tsx';

// 3389 a: depo terminalindeki Yükle sekmesi (bugünün onaylı planı, durak durak); sayı yüklemesi bitmemiş araçtır.
// 4819: stoğun depo çıkışı da siparişten fazla sevki aynı pencerede sorar.
export { useFazlaSevkOnayi } from './FazlaSevkOnayi.tsx';
export { useAraclar, useAracSecimi, useDepoCikisi, useSoforler } from './veri.ts';
// 5416: gönderim penceresi taşımayı seçeni ve planın gününü sevkiyat ekranlarıyla aynı yazar.
export { bugun, tarihMetni } from './bicim.ts';
export { YER_ADI } from './isler.ts';
// 4935: fasona gönderme penceresi de firmanın aldığı malda kontrol listesini sorar.
export { useCikisListesi } from './KontrolListesi.tsx';
// 4935: çıkışta yazılan miktarın okunması; Depo sevk penceresi ile Yükleme aynı kuralı söyler.
export { cikisMiktariOku, cikistanKalan, gonderilenMiktar, miktarEtiketi, miktarGirdisi, tamMiktar } from './cikis-miktari.ts';

export { CikisOnayi, DurakBitir, DurakKalemleri, useYukDuraklari, useYukleSayisi, type YukDuragi } from './TerminalYukle.tsx';
export { irsaliyeMetni, kalemAdi as yukKalemAdi } from './duraklar.ts';
