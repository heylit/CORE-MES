// 5563 (5473 dilim 3): tutulan parçanın dilimleri. Dilim, bir yerde duran ve aynı kayıtların tuttuğu miktardır; hareket defteri sırayla işlenince
// dilimler parçayla birlikte yer değiştirir. Hiçbir ekran ve sınır bu sonucu okumaz (gölge): hesap yapılamayan yerde dilim "bilinmiyor" olur.

export interface DilimYeri { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }
export type TutanTuru = 'hatali' | 'ilk_parca' | 'uygunsuzluk' | 'mal_kabul' | 'sartli_fason' | 'muhendislik' | 'olcum' | 'lot_reddi' | 'numune';
// birakan: Tamir, Olduğu gibi kullan, kabul. birakmayan: Hurda, İade, ret. yeniden_isle: lotun sonraki kaydı bırakana dek tutar.
export type Hukum = 'birakan' | 'birakmayan' | 'yeniden_isle';
// cekildi: karar yazılırken kayıttan geçici çıkarılmış; kayıt açıktır, geri verilince kalkar. statu: tutma, parça bu statüye çevrilirken eklenmiştir;
// sayım azaltılıp parça geri çevrilince onunla gider.
// ret: ilk parça kararı ret olmuş, parça o kararı artık beklemez. oncesi: uygunsuzluk aldığında parça zaten tutuluyordu ama kimin tuttuğu yazılı değildi.
export interface Tutan { tur: TutanTuru; kayit: string; hukum: Hukum | null; kaldirildi: boolean; cekildi?: true; statu?: string; ret?: true; oncesi?: true }
// no: yaş sırası, dilimin doğduğu hareketten gelir (dilimNo).
export interface Dilim { no: number; yer: DilimYeri; miktar: bigint; isEmriId: number | null; uretimEmriId?: number | null; bilinmiyor: boolean; tutanlar: readonly Tutan[] }
// cek: karar için geçici çıkarma, kaydı kapatmaz ve hüküm kaldırmaz. vazgec: sayım azaltıldı, bu adımda eklenen tutma hiç olmamış sayılır.
export type HareketOlayi = 'tut' | 'birak' | 'cek' | 'vazgec';
// bekler: ilk parça tutması kırmızı girdiyle yapılan sayımındır; parça kırmızıdır ama kararı verilmemiştir.
export interface TutmaOlayi { olay: HareketOlayi; tur: TutanTuru; kayit: string; bekler?: true }
// Dönüşümde çıkan parçayla birlikte giden tutanlar; giriş hareketi bunları kendi miktarına çevirir.
export interface TasinanTutma { miktar: bigint; tutanlar: readonly Tutan[]; bilinmiyor: boolean }
// Girişe taşınan tutma: urun, tutulan girdinin girişteki karşılığıdır (girişin biriminde).
// aynen: girdisi değil parçanın kendisidir (lotuna kavuştu); hangi çevirmede tutulduğu değişmez.
export interface GelenTutma { urun: bigint; tutanlar: readonly Tutan[]; bilinmiyor: boolean; aynen?: true }
// Hareketin götürdüğü dilimin hareketten önceki hâli; hareket geri alınınca parça onunla döner.
export type SaklananDilim = Omit<Dilim, 'yer'>;
export interface GeriAlinan {
  kaynak: DilimYeri | null; hedef: DilimYeri | null; olaylar: readonly TutmaOlayi[]; saklanan: readonly SaklananDilim[];
  // Hareket, malzemenin kaydı başlamadan önceydi: önceki hâl bilinmez.
  kayittanOnce: boolean;
  // Hareketten sonra, geri almadan önce yazılmış kapanışlar; stoktan çıkmış parçaya o gün işlenememişti.
  kapanislar: readonly { tur: TutanTuru; kayit: string; hukum: Hukum }[];
  // Geri alınan girişin (ve onun artanından doğduğu eski girişin) dilimleri: doğdukları hareketler ve taşıyabilecekleri kayıtlar.
  dogumlar: readonly number[]; acilan: readonly { tur: TutanTuru; kayit: string }[];
}
export interface TutanHareketi {
  kaynak: DilimYeri | null; hedef: DilimYeri | null; miktar: bigint; isEmriId: number | null; uretimEmriId?: number | null; olaylar: readonly TutmaOlayi[];
  // Çıkış başka harekete dönüşüyor (sayım, tüketim, lotuna kavuşma): dilim silinmez, taşınan olarak döner. Hedefi varsa yalnız ara duraktır.
  donusuyor?: true;
  // Hedef, dönüşen çıkışlardan geliyor. Her grup bir kaynak malzemenin taşıdıklarıdır: aynı malzemenin payları yan yana durur, ayrı malzemelerin
  // tutanları aynı ürünün üstüne biner (montajda iki tutulan malzeme aynı parçayı iki kayıtla tutar). Hareket parçanın kendisini de getiriyorsa
  // (çevirme) onun tutanları da aynı parçanın üstündedir.
  gelen?: { gruplar: readonly (readonly GelenTutma[])[] };
  geriAlinan?: GeriAlinan;
  // Girişin bütün geri alınıp artanının yeniden yazıldığı azaltma: artan kadarı hiç çıkmamıştır, tutanıyla yerinde kalır.
  artan?: { miktar: bigint; yer: DilimYeri };
}
export interface IslemeSonucu {
  dilimler: Dilim[];
  // Dönüşen çıkışın götürdüğü; yalnız `donusuyor` harekette dolar.
  tasinan: TasinanTutma[];
  // Geri alınabilsin diye saklanacak önceki hâl: çıkan ya da tutanları değişen dilimler.
  saklanan: SaklananDilim[];
  // Birden çok dilim arasından iş emri eşleşmeden, yaşa göre seçilen miktar (Risk: ayrı sayılır, 3b-2'de hükme girmez).
  belirsiz: bigint;
  // Bırakma hareketi, bıraktığı kaydın tutmadığı parçayı götürdü (kaydı yazılmadan önce tutulmuş parça da böyledir).
  tutmayaniBirakti: bigint;
  // Bunun, önce kimin tuttuğu bilinmeyen parçadan olanı.
  bilinmeyeniBirakti: bigint;
  // Kayıttan önceki bir hareketin geri alınmasıyla tutulan kaliteye dönen, kimin olduğu bilinmeyen miktar.
  oncedenBilinmeyen: bigint;
  // Kalkan reddin değil, akraba işin reddinin parçasıyla bırakılan (reddiTakasla): stok adedi doğrudur, ayrıca sayılır.
  takaslanan: bigint;
}

const ayniYer = (a: DilimYeri, b: DilimYeri): boolean =>
  a.malzemeId === b.malzemeId && a.konumId === b.konumId && a.partiId === b.partiId && a.statuId === b.statuId && a.kaliteDurumu === b.kaliteDurumu;
const kimlik = (t: { tur: TutanTuru; kayit: string }): string => `${t.tur}/${t.kayit}`;
const tutanNo = (t: Tutan): string => `${kimlik(t)}/${t.hukum ?? ''}/${t.kaldirildi ? '1' : '0'}/${t.cekildi === true ? 'c' : ''}/${t.statu ?? ''}/${t.ret === true ? 'r' : ''}/${t.oncesi === true ? 'o' : ''}`;
const ayniTutanlar = (a: readonly Tutan[], b: readonly Tutan[]): boolean =>
  a.length === b.length && [...a].map(tutanNo).sort().join('|') === [...b].map(tutanNo).sort().join('|');
const ayniKayitlar = (a: readonly Tutan[], b: readonly Tutan[]): boolean => a.length === b.length && a.every((x) => b.some((y) => kimlik(x) === kimlik(y)));
const tutar = (d: { tutanlar: readonly Tutan[] }, o: { tur: TutanTuru; kayit: string }): boolean => d.tutanlar.some((t) => t.tur === o.tur && t.kayit === o.kayit);
// Kalitenin kendisi söyler: bekleyen parça ancak beklediği ilk parça kararı verilince serbest ya da şartlı olur.
const KARARLA_ACILAN: TutanTuru = 'ilk_parca';

// Bir hareketten doğan dilimlerin yaşı; hareketin içindeki sıra binden küçüktür.
export const dilimNo = (hareketId: number, sira: number): number => hareketId * 1000 + sira;
const dogumu = (no: number): number => Math.floor(no / 1000);

// Kapanmış tutan dilimde kalır: hükmü okunur.
export const tutuyorMu = (t: Tutan): boolean => t.hukum === null || t.hukum === 'birakmayan' || (t.hukum === 'yeniden_isle' && !t.kaldirildi);
// Dilim ancak açık tutanı yoksa ve hiçbir tutanı bırakmayan (ya da kaldırılmamış yeniden işle) hükmüyle kapanmamışsa açılır (5385).
export const acilabilir = (d: Dilim): boolean => !d.bilinmiyor && d.tutanlar.every((t) => !tutuyorMu(t));

// Aynı yerde aynı tutanlarla duran dilimler tek dilimdir (Risk Ş4: hükümleri de aynıysa).
function birlestir(dilimler: readonly Dilim[]): Dilim[] {
  const sonuc: Dilim[] = [];
  for (const d of dilimler) {
    if (d.miktar <= 0n) continue;
    const i = sonuc.findIndex((x) => ayniYer(x.yer, d.yer) && x.isEmriId === d.isEmriId && (x.uretimEmriId ?? null) === (d.uretimEmriId ?? null) && x.bilinmiyor === d.bilinmiyor && ayniTutanlar(x.tutanlar, d.tutanlar));
    if (i < 0) sonuc.push(d);
    else sonuc[i] = { ...sonuc[i]!, miktar: sonuc[i]!.miktar + d.miktar, no: Math.min(sonuc[i]!.no, d.no) };
  }
  return sonuc;
}

// Aynı kaydın sonraki bırakması ya da kapanışı önceki hükmünü değiştirir (kayıt yeniden açılıp başka kararla kapanabilir); çekilmiş
// parçası da artık geri beklenmez.
const kapat = (tutanlar: readonly Tutan[], o: { tur: TutanTuru; kayit: string }, hukum: Hukum): Tutan[] =>
  tutanlar.map((t) => {
    if (t.tur !== o.tur || t.kayit !== o.kayit) return t;
    const { cekildi: _, ...kalan } = t;
    return { ...kalan, hukum, kaldirildi: false };
  });
// İlk parça kararı adımın bekleyen parçasının hepsine verilir. Başka kaydın tuttuğu parça yerinden oynamaz, verilen kararı yalnız bu kapanış söyler;
// önceden verilmiş karara dokunmaz. Başka tutanı yokken tutulu kalan parçaya karar işlenmemiştir: kaydı açık kalır.
const kapanis = (tutanlar: readonly Tutan[], o: { tur: TutanTuru; kayit: string }, hukum: Hukum): Tutan[] =>
  (o.tur !== KARARLA_ACILAN || (tutanlar.some((t) => kimlik(t) === kimlik(o) && t.hukum === null && t.ret !== true) && tutanlar.some((t) => kimlik(t) !== kimlik(o) && tutuyorMu(t)))
    ? kapat(tutanlar, o, hukum) : [...tutanlar]);
// Tutulan kalitede duran parçanın dilimi, tutanı kapansa da durur: "kimse tutmuyor" ile "kayıt yok" ayrılır. Serbest kalitede yalnız tutanı süren kalır,
// bir de karar için çekilen: geri verilince kaydın hükmü ondan okunur.
const durur = (d: Pick<Dilim, 'yer' | 'bilinmiyor' | 'tutanlar'>): boolean => d.bilinmiyor || d.yer.kaliteDurumu !== 'serbest' || d.tutanlar.some((t) => tutuyorMu(t) || t.cekildi === true);

const tutulanKalite = (y: DilimYeri | null): boolean => y?.kaliteDurumu === 'red' || y?.kaliteDurumu === 'karar_bekliyor';
type Gecis = Pick<TutanHareketi, 'kaynak' | 'hedef' | 'olaylar'>;
const statuAdi = (y: DilimYeri | null): string => String(y?.statuId ?? null);
// Vazgeçilen sayımdan önceki tutanlar: sayımın kendi tutması ve o çevirmede eklenenler düşer.
const oncekiTutanlar = (tutanlar: readonly Tutan[], vazgecilen: readonly TutmaOlayi[], kaynak: DilimYeri | null): Tutan[] =>
  tutanlar.filter((x) => !vazgecilen.some((o) => kimlik(o) === kimlik(x)) && x.statu !== statuAdi(kaynak));
// Hareketin götürdüğü parçanın hareketten sonraki tutanları.
function sonrakiTutanlar(onceki: readonly Tutan[], h: Gecis): Tutan[] {
  const { kaynak, hedef } = h, olay = (x: HareketOlayi): TutmaOlayi[] => h.olaylar.filter((o) => o.olay === x);
  const vazgecilen = olay('vazgec');
  let t = vazgecilen.length === 0 ? [...onceki] : oncekiTutanlar(onceki, vazgecilen, kaynak);
  // Sayılmadan önce serbest olan parçayı hiçbir ilk parça kararı ve ölçüm ayırması tutmuyordu: ikisi de sayılmış parçayadır.
  if (vazgecilen.length > 0 && hedef?.kaliteDurumu === 'serbest') t = t.filter((x) => x.tur !== KARARLA_ACILAN && x.tur !== 'olcum');
  for (const o of olay('cek')) t = t.map((x) => (kimlik(x) === kimlik(o) ? { ...x, cekildi: true } : x));
  // Aynı harekette aynı türün hem bırakması hem tutması kaydın değişmesidir (hatalı kaydının bölünmesi): eski kayıt silinir, hüküm kalkmaz.
  const tutma = olay('tut'), devredilen = olay('birak').filter((o) => tutma.some((x) => x.tur === o.tur)), birakma = olay('birak').filter((o) => !devredilen.includes(o));
  t = t.filter((x) => !devredilen.some((o) => kimlik(o) === kimlik(x)));
  // Bırakma hareketi parçayı açan harekettir: bıraktığı kaydın tutması kapanır. Lotun önceki "yeniden işle" hükmünü sonraki uygunsuzluğun ya da
  // lot reddinin bırakması kaldırır: yeniden işlenen parça sağlam bulunmuştur.
  for (const o of birakma) t = kapat(t, o, 'birakan');
  if (birakma.some((o) => o.tur === 'uygunsuzluk' || o.tur === 'lot_reddi')) t = t.map((x) => (x.hukum === 'yeniden_isle' ? { ...x, kaldirildi: true } : x));
  if (kaynak?.kaliteDurumu === 'karar_bekliyor' && (hedef?.kaliteDurumu === 'serbest' || hedef?.kaliteDurumu === 'sartli')) {
    t = t.map((x) => (x.tur === KARARLA_ACILAN && x.hukum === null ? { ...x, hukum: 'birakan' } : x));
  }
  // Kapanmış kayıt yeniden tutarsa tutması yeniden açılır.
  const statu = kaynak !== null && hedef !== null && kaynak.statuId !== hedef.statuId ? { statu: statuAdi(hedef) } : {};
  // İlk parça tutması kırmızıya yazılmışsa ret, beklemeye ya da kararını bekleyen sayıma yazılmışsa beklemedir.
  const yeni = (o: TutmaOlayi): Tutan => ({ tur: o.tur, kayit: o.kayit, hukum: null, kaldirildi: false, ...(o.tur === KARARLA_ACILAN && hedef?.kaliteDurumu === 'red' && o.bekler !== true ? { ret: true } : {}) });
  return [
    ...t.map((x): Tutan => {
      const o = tutma.find((y) => kimlik(y) === kimlik(x));
      if (o === undefined) return x;
      // Karar için çekilip geri verilen parçada kaydın hükmü değişmemiştir: kapanmış kayıt yeniden açılmaz.
      return { ...yeni(o), ...(x.cekildi === true ? { hukum: x.hukum, kaldirildi: x.kaldirildi } : {}), ...(x.statu === undefined ? {} : { statu: x.statu }), ...(x.oncesi === true && tutulanKalite(kaynak) ? { oncesi: true } : {}) };
    }),
    ...tutma.filter((o) => !t.some((x) => kimlik(x) === kimlik(o))).map((o): Tutan => ({ ...yeni(o), ...statu })),
  ];
}

// Hareketin yazdığı kalite hangi parçanın gittiğini söyler: serbeste ve şartlıya geçen parçayı başka kayıt tutmuyordur, beklemeye dönen uygunsuzluktan
// başka bir kararı bekliyordur.
function kaliteyeUyar(d: Dilim, h: Gecis, vazgecme: boolean): boolean {
  if (h.kaynak === null || h.hedef === null || (h.kaynak.kaliteDurumu === h.hedef.kaliteDurumu && !vazgecme)) return true;
  const sonraki = sonrakiTutanlar(d.tutanlar, h), suren = sonraki.filter(tutuyorMu);
  if (h.hedef.kaliteDurumu === 'karar_bekliyor') return suren.some((t) => t.tur !== 'uygunsuzluk' && t.ret !== true) || sonraki.some((t) => t.oncesi === true);
  return h.hedef.kaliteDurumu === 'red' ? !vazgecme || suren.length > 0 : suren.length === 0;
}

// Giriş kontrolü lottan adetle bırakır, lotun hangi satırının ya da dönüşünün parçası olduğunu ayırmaz.
const KONTROL_TURLERI: readonly TutanTuru[] = ['mal_kabul', 'sartli_fason'];
const ayniKontrol = (a: { tur: TutanTuru; kayit: string }, b: { tur: TutanTuru; kayit: string }): boolean =>
  kimlik(a) === kimlik(b) || (a.tur === b.tur && KONTROL_TURLERI.includes(a.tur));

// Kaynaktaki dilimlerden miktar kadarını ayırır. Sıra: hareketin adını söylediği kaydın (geri almada geri alınan hareketin) dilimi, yazılan kaliteye
// uyan, iş emrinin dilimi, üretim emrinin dilimi, en eski. Çekilmiş parça öndedir: çekme, karar ve geri verme aynı parçadadır. Vazgeçilen sayımda en son giden önce döner.
function kaynaktanAl(
  dilimler: readonly Dilim[], h: TutanHareketi, kaynak: DilimYeri,
): { kalan: Dilim[]; alinan: Dilim[]; belirsiz: bigint; tutmayaniBirakti: bigint; bilinmeyeniBirakti: bigint } {
  const { geriAlinan: g } = h, aranan = h.olaylar.filter((o) => o.olay !== 'tut' && o.olay !== 'vazgec'), geriVerilen = h.olaylar.filter((o) => o.olay === 'tut');
  const sonrakiler = g === undefined ? [] : g.saklanan.map((s) => sonrakiTutanlar(s.tutanlar, g));
  const bilinen = (d: Dilim): boolean => (g === undefined
    ? [...aranan, ...geriVerilen].some((o) => tutar(d, o))
    : g.dogumlar.includes(dogumu(d.no)) || (d.tutanlar.length > 0 && d.tutanlar.every((t) => g.acilan.some((o) => kimlik(o) === kimlik(t)))) || sonrakiler.some((s) => ayniKayitlar(s, d.tutanlar)));
  const oncelik = (d: Dilim): number => (bilinen(d) ? 0 : h.isEmriId !== null && d.isEmriId === h.isEmriId ? 1 : (h.uretimEmriId ?? null) !== null && d.uretimEmriId === h.uretimEmriId ? 2 : 3);
  const cekilmis = (d: Dilim): number => (d.tutanlar.some((t) => t.cekildi === true) ? 0 : 1), yon = h.olaylar.some((o) => o.olay === 'vazgec') ? -1 : 1;
  // Hareketin andığı kayıtlardan dilimde sürmeyenler: hepsini taşıyan önce gelir. Kaydın bıraktığı dilim başka kayıt tuttuğu için kırmızı kalabilir;
  // aynı kaydın sonraki bırakması henüz bırakmadığı dilimedir.
  const eksikKayit = (d: Dilim): number => aranan.filter((o) => !d.tutanlar.some((x) => kimlik(x) === kimlik(o) && tutuyorMu(x))).length;
  // Bölünen işin kabulü üst işlerin reddini de anar; işin kendi reddinin parçası önce gider, sonra en yakın üst işinki. İşin numarası üstününkinden büyüktür.
  // Aynı işin iki reddinden sonrakinin parçası önce gider: ondan önce bölünmüş kol yalnız eskisini kaldırabilir.
  const retIsi = (o: { kayit: string }): number => Number(o.kayit.split('/')[0]);
  const reddiYakin = (d: Dilim): number => aranan.reduce((n, o) => (o.tur === 'lot_reddi' && tutar(d, o) ? Math.max(n, retIsi(o) === h.uretimEmriId ? Number.MAX_SAFE_INTEGER : retIsi(o)) : n), 0);
  const vazgecme = h.olaylar.some((o) => o.olay === 'vazgec'), aykiri = (d: Dilim): number => Number(g === undefined && h.donusuyor !== true && !kaliteyeUyar(d, h, vazgecme));
  // Kaydın kendi parçası kalitesi değişmeden taşınırken (çoğu kez bırakılmak üzere) ya da stoktan çıkarken yazılan kalite seçmez. Önce yalnız o kaydın tuttuğu gider,
  // sonra başka kaydın hükmünü de taşıyan (o kayıt parçasını sonra bırakabilir), en son başka kaydın da tuttuğu.
  const yerindeTasinan = geriVerilen.length > 0 && kaynak.kaliteDurumu === h.hedef?.kaliteDurumu, kontroldenCikan = h.hedef === null && aranan.some((o) => KONTROL_TURLERI.includes(o.tur));
  // Hatalı kaydı kısmi kararla bölünürken ilk ayrılan kararı verilendir; stok payın kırmızısını önce onunla döndürür: başka kaydın da tuttuğu önce gider.
  const bolunen = yerindeTasinan && aranan.some((o) => o.olay === 'birak' && o.tur === 'hatali') && geriVerilen.some((o) => o.tur === 'hatali');
  const baskasinin = (d: Dilim): number => {
    if (g !== undefined || !(yerindeTasinan || kontroldenCikan)) return 0;
    const kendisinin = (x: Tutan): boolean => [...aranan, ...geriVerilen].some((o) => ayniKontrol(o, x)), suren = d.tutanlar.filter(tutuyorMu);
    if (bolunen) return Number(suren.every(kendisinin));
    if (suren.length === 0 || !suren.every(kendisinin)) return 2;
    return d.tutanlar.every(kendisinin) ? 0 : 1;
  };
  const adaylar = dilimler.filter((d) => ayniYer(d.yer, kaynak)).sort((a, b) =>
    baskasinin(a) - baskasinin(b) || Number(bilinen(b)) - Number(bilinen(a)) || eksikKayit(a) - eksikKayit(b) || reddiYakin(b) - reddiYakin(a) || aykiri(a) - aykiri(b) || oncelik(a) - oncelik(b) || cekilmis(a) - cekilmis(b) || (reddiYakin(a) > 0 ? b.no - a.no : yon * (a.no - b.no)));
  const otekiler = dilimler.filter((d) => !ayniYer(d.yer, kaynak));
  const kalan: Dilim[] = [], alinan: Dilim[] = [];
  let istenen = h.miktar, belirsiz = 0n, tutmayaniBirakti = 0n, bilinmeyeniBirakti = 0n;
  // Yaşa göre seçim ancak aynı öncelikte birden çok dilim varken ve hepsi gitmiyorken belirsizdir.
  const yasaKalan = adaylar.filter((d) => oncelik(d) === 3);
  const yasaToplam = yasaKalan.reduce((t, d) => t + d.miktar, 0n), birakiyor = h.olaylar.some((o) => o.olay === 'birak');
  for (const d of adaylar) {
    const al = d.miktar < istenen ? d.miktar : istenen;
    if (al > 0n) {
      alinan.push({ ...d, miktar: al });
      if (oncelik(d) === 3 && yasaKalan.length > 1 && yasaToplam > h.miktar) belirsiz += al;
      if (birakiyor && oncelik(d) !== 0) {
        tutmayaniBirakti += al;
        if (d.bilinmiyor || d.tutanlar.some((t) => t.oncesi === true)) bilinmeyeniBirakti += al;
      }
    }
    if (d.miktar > al) kalan.push({ ...d, miktar: d.miktar - al });
    istenen -= al;
  }
  return { kalan: [...otekiler, ...kalan], alinan, belirsiz, tutmayaniBirakti: birakiyor ? tutmayaniBirakti + istenen : 0n, bilinmeyeniBirakti };
}

// Tutanları değişen hareketin geri alınması ters olay değildir, parça önceki hâline döner: hareketin değiştirdiği tutanlar saklanan hâline geçer, arada
// başka kaydın eklediği yerinde kalır. Kapanan dilimin önceki hâli bütünüyle saklanandan okunur.
function oncekiHaline(h: TutanHareketi, g: GeriAlinan, hedef: DilimYeri, alinan: readonly Dilim[]): { dilimler: Dilim[]; belirsiz: bigint } {
  const kapanisla = (l: readonly Tutan[]): Tutan[] => g.kapanislar.reduce<Tutan[]>((x, k) => kapanis(x, k, k.hukum), [...l]);
  const eldeki = alinan.map((d) => ({ ...d })), dilimler: Dilim[] = [];
  let istenen = h.miktar, belirsiz = 0n;
  for (const s of g.saklanan) {
    const sonraki = sonrakiTutanlar(s.tutanlar, g), degisen = (t: Tutan): boolean => !sonraki.some((x) => tutanNo(x) === tutanNo(t)) || !s.tutanlar.some((x) => tutanNo(x) === tutanNo(t));
    const degisenler = new Set([...s.tutanlar, ...sonraki].filter(degisen).map(kimlik));
    let kalan = s.miktar < istenen ? s.miktar : istenen;
    istenen -= kalan;
    for (const d of eldeki.filter((x) => sonraki.length > 0 && sonraki.every((t) => tutar(x, t)))) {
      const al = d.miktar < kalan ? d.miktar : kalan;
      if (al <= 0n) continue;
      d.miktar -= al; kalan -= al;
      dilimler.push({
        ...d, no: s.no, isEmriId: s.isEmriId, uretimEmriId: s.uretimEmriId ?? null, yer: hedef, miktar: al, bilinmiyor: d.bilinmiyor || s.bilinmiyor,
        tutanlar: [...d.tutanlar.filter((t) => !degisenler.has(kimlik(t))), ...kapanisla(s.tutanlar).filter((t) => degisenler.has(kimlik(t)))],
      });
    }
    if (kalan <= 0n) continue;
    if (g.hedef !== null && durur({ yer: g.hedef, bilinmiyor: s.bilinmiyor, tutanlar: sonraki }) && sonraki.length > 0) belirsiz += kalan;
    dilimler.push({ ...s, yer: hedef, miktar: kalan, tutanlar: kapanisla(s.tutanlar) });
  }
  return { dilimler, belirsiz };
}

// Üst işin reddini kaldıran kol, kırmızı parçayı aradaki işin lotundan alabilir; o parçayı aradaki işin kendi reddi tutuyordur, kalkan reddin parçası başka lotta
// kırmızı kalır. İkisi aynı kırmızı parçadır: tutanlar yer değiştirir.
function reddiTakasla(alinan: readonly Dilim[], otekiler: readonly Dilim[], h: TutanHareketi): { alinan: Dilim[]; otekiler: Dilim[]; takaslanan: bigint } {
  const kalkan = h.olaylar.filter((o) => o.olay === 'birak' && o.tur === 'lot_reddi');
  if (h.geriAlinan !== undefined || kalkan.length === 0 || h.kaynak?.kaliteDurumu !== 'red') return { alinan: [...alinan], otekiler: [...otekiler], takaslanan: 0n };
  const yalnizRet = (d: Dilim): boolean => { const suren = d.tutanlar.filter(tutuyorMu); return !d.bilinmiyor && suren.length > 0 && suren.every((t) => t.tur === 'lot_reddi'); };
  const kalkani = (d: Dilim): boolean => kalkan.some((o) => d.tutanlar.some((t) => kimlik(t) === kimlik(o) && tutuyorMu(t)));
  // Aradaki iş: numarası reddi kalkan üst işinkinden büyük, bırakan kolunkinden küçük ya da ona eşittir; dışındaki işin parçası ilgisizdir, fark kalır.
  const isi = (x: { kayit: string }): number => Number(x.kayit.split('/')[0]);
  const aradaki = (d: Dilim): boolean => d.tutanlar.filter(tutuyorMu).every((t) => isi(t) <= (h.uretimEmriId ?? 0) && kalkan.some((o) => isi(o) < isi(t)));
  const acilir = (d: Dilim): boolean => sonrakiTutanlar(d.tutanlar, h).every((t) => !tutuyorMu(t));
  const cikan: Dilim[] = [];
  let duran = [...otekiler], takaslanan = 0n;
  for (const d of alinan) {
    let kalan = d.miktar;
    while (kalan > 0n && yalnizRet(d) && !kalkani(d) && aradaki(d)) {
      const e = duran.find((x) => x.yer.malzemeId === d.yer.malzemeId && x.yer.statuId === d.yer.statuId && x.yer.kaliteDurumu === 'red' && yalnizRet(x) && kalkani(x) && acilir(x));
      if (e === undefined) break;
      const m = e.miktar < kalan ? e.miktar : kalan;
      cikan.push({ ...d, miktar: m, tutanlar: e.tutanlar });
      duran = [...duran.filter((x) => x !== e), { ...e, miktar: e.miktar - m }, { ...e, miktar: m, tutanlar: d.tutanlar }].filter((x) => x.miktar > 0n);
      kalan -= m; takaslanan += m;
    }
    if (kalan > 0n) cikan.push({ ...d, miktar: kalan });
  }
  return { alinan: cikan, otekiler: duran, takaslanan };
}

// Bir hareketin dilimlere etkisi. yeniNo: yeni doğan ilk dilime verilecek sıra (yaş).
export function hareketiIsle(dilimler: readonly Dilim[], h: TutanHareketi, yeniNo: number): IslemeSonucu {
  const { hedef, geriAlinan: g } = h;
  let simdiki: Dilim[] = [...dilimler], alinan: Dilim[] = [], belirsiz = 0n, tutmayaniBirakti = 0n, bilinmeyeniBirakti = 0n, oncedenBilinmeyen = 0n, takaslanan = 0n;
  if (h.kaynak !== null) {
    const a = kaynaktanAl(simdiki, h, h.kaynak);
    const t = reddiTakasla(a.alinan, a.kalan, h);
    simdiki = t.otekiler; alinan = t.alinan; belirsiz = a.belirsiz; tutmayaniBirakti = a.tutmayaniBirakti - t.takaslanan; takaslanan = t.takaslanan; bilinmeyeniBirakti = a.bilinmeyeniBirakti;
  }
  const sakla = (l: readonly Dilim[]): SaklananDilim[] => l.map(({ yer: _yer, ...s }) => s);
  if (hedef === null || h.donusuyor === true) {
    // Çıkış: dönüşmüyorsa parça stoktan gitmiştir, dilimi de gider.
    const tasinan = h.donusuyor === true ? alinan.map((d) => ({ miktar: d.miktar, tutanlar: d.tutanlar, bilinmiyor: d.bilinmiyor })) : [];
    // Eksik kalan çıkış, artan girişin kendisinden düşmüştür.
    let artan = (h.artan?.miktar ?? 0n) - (h.miktar - alinan.reduce((t, d) => t + d.miktar, 0n));
    const kalanlar = [...alinan].sort((a, b) => a.no - b.no).flatMap((d): Dilim[] => {
      const m = d.miktar < artan ? d.miktar : artan;
      artan -= m;
      return h.artan !== undefined && m > 0n ? [{ ...d, yer: h.artan.yer, miktar: m }] : [];
    });
    return { dilimler: birlestir([...simdiki, ...kalanlar.filter(durur)]), tasinan, saklanan: g === undefined ? sakla(alinan) : [], belirsiz, tutmayaniBirakti, bilinmeyeniBirakti, oncedenBilinmeyen, takaslanan };
  }
  if (g !== undefined && g.saklanan.length > 0) {
    const o = oncekiHaline(h, g, hedef, alinan);
    return { dilimler: birlestir([...simdiki, ...o.dilimler.filter(durur)]), tasinan: [], saklanan: [], belirsiz: belirsiz + o.belirsiz, tutmayaniBirakti, bilinmeyeniBirakti, oncedenBilinmeyen, takaslanan };
  }
  const tasinanMiktar = alinan.reduce((t, d) => t + d.miktar, 0n), tutuyor = h.olaylar.some((o) => o.olay === 'tut');
  // Geri alınan hareket kayıttan önceyse tutulan kaliteye dönen parçanın kimin olduğu bilinmez.
  if (g?.kayittanOnce === true && hedef.kaliteDurumu !== 'serbest' && h.miktar > tasinanMiktar && (g.kaynak?.kaliteDurumu ?? null) !== (g.hedef?.kaliteDurumu ?? null)) {
    oncedenBilinmeyen = h.miktar - tasinanMiktar;
    simdiki.push({ no: yeniNo, yer: hedef, miktar: oncedenBilinmeyen, isEmriId: h.isEmriId, uretimEmriId: h.uretimEmriId ?? null, bilinmiyor: true, tutanlar: [] });
  }
  // Parçanın kendi dilimleri ve dönüşen her malzemenin payları aynı miktarın üstünde yan yana dizilir; kesişen aralıkta tutanlar birleşir.
  type Aralik = { bas: bigint; son: bigint; tutanlar: readonly Tutan[]; bilinmiyor: boolean; dilim?: Dilim };
  const araliklar: Aralik[] = [];
  let konan = 0n;
  for (const d of alinan) { araliklar.push({ bas: konan, son: konan + d.miktar, tutanlar: d.tutanlar, bilinmiyor: d.bilinmiyor, dilim: d }); konan += d.miktar; }
  // Tutma hareketinin götürdüğü ama daha önce kimsenin tutmadığı parça yeni dilimdir.
  if (tutuyor && h.miktar > konan) araliklar.push({ bas: konan, son: h.miktar, tutanlar: [], bilinmiyor: false });
  // Tutulan kaliteden alınan ama dilimi olmayan parçayı uygunsuzluktan önce başka bir karar tutuyordu; kayıt onu bilmez, kapanışta "açılır" diyemez.
  const sahipsiz = g === undefined && tutulanKalite(h.kaynak);
  const statu = h.kaynak !== null && h.kaynak.statuId !== hedef.statuId ? { statu: statuAdi(hedef) } : {};
  for (const grup of h.gelen?.gruplar ?? []) {
    // Tutulan kalitedeki girişin her parçasını bir kayıt tutar: ayrı malzemelerin tutanları ancak yan yana sığmayınca üst üste biner.
    const toplam = grup.reduce((t, x) => t + x.urun, 0n), sonda = h.miktar > toplam ? h.miktar - toplam : 0n;
    let bas = hedef.kaliteDurumu === 'serbest' ? 0n : konan < sonda ? konan : sonda;
    for (const t of grup) {
      const son = bas + t.urun < h.miktar ? bas + t.urun : h.miktar;
      if (son > bas) araliklar.push({ bas, son, bilinmiyor: t.bilinmiyor, tutanlar: t.aynen === true ? t.tutanlar : t.tutanlar.map(({ statu: _eski, ...x }) => ({ ...x, ...statu })) });
      bas = son;
    }
    if (bas > konan) konan = bas;
  }
  const sinirlar = [...new Set(araliklar.flatMap((p) => [p.bas, p.son]))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const gelenler: Dilim[] = [];
  for (let i = 0; i + 1 < sinirlar.length; i += 1) {
    const orten = araliklar.filter((p) => p.bas <= sinirlar[i]! && p.son >= sinirlar[i + 1]!), kendi = orten.find((p) => p.dilim !== undefined)?.dilim;
    if (orten.length === 0) continue;
    const tutanlar = orten.flatMap((p) => p.tutanlar).filter((x, n, l) => l.findIndex((y) => kimlik(y) === kimlik(x)) === n);
    gelenler.push({
      no: kendi?.no ?? yeniNo + i, yer: hedef, miktar: sinirlar[i + 1]! - sinirlar[i]!, isEmriId: kendi === undefined ? h.isEmriId : kendi.isEmriId, uretimEmriId: kendi?.uretimEmriId ?? h.uretimEmriId ?? null, bilinmiyor: orten.some((p) => p.bilinmiyor),
      tutanlar: sonrakiTutanlar(tutanlar, h).map((t) => (sahipsiz && kendi === undefined && t.tur === 'uygunsuzluk' && h.olaylar.some((o) => o.olay === 'tut' && kimlik(o) === kimlik(t)) ? { ...t, oncesi: true as const } : t)),
    });
  }
  // Tutanı değişen ya da kapanan parçanın önceki hâli saklanır; tutma, kimsenin tutmadığı parçayı da almış olabilir.
  const degisti = h.kaynak !== null && g === undefined && (tutuyor || alinan.some((d) => {
    const sonraki = sonrakiTutanlar(d.tutanlar, h);
    return !ayniTutanlar(sonraki, d.tutanlar) || !durur({ yer: hedef, bilinmiyor: d.bilinmiyor, tutanlar: sonraki });
  }));
  const tutulmayan = degisti && h.miktar > tasinanMiktar ? [{ no: yeniNo, miktar: h.miktar - tasinanMiktar, isEmriId: h.isEmriId, uretimEmriId: h.uretimEmriId ?? null, bilinmiyor: false, tutanlar: [] }] : [];
  return { dilimler: birlestir([...simdiki, ...gelenler.filter(durur)]), tasinan: [], saklanan: degisti ? [...sakla(alinan), ...tutulmayan] : [], belirsiz, tutmayaniBirakti, bilinmeyeniBirakti, oncedenBilinmeyen, takaslanan };
}

// Hareketsiz kapanış (hurda kararı, başka kaydın da tuttuğu parçanın ilk parça kararı: parça yerinde kalır): kaydın tuttuğu bütün dilimlerde tutan hükmüyle kapanır.
export function kapanisiIsle(dilimler: readonly Dilim[], o: { tur: TutanTuru; kayit: string }, hukum: Hukum): Dilim[] {
  const kapanan = dilimler.map((d) => (tutar(d, o) ? { ...d, tutanlar: kapanis(d.tutanlar, o, hukum) } : d));
  return birlestir(kapanan.filter(durur));
}

// Uygunsuzluk şimdi bırakan kararla kapansa açılacak kırmızı parça, satır satır. Lotta kapanmış başka uygunsuzluğun bırakılmamış parçası da bu kapanışla sorulur,
// lotun "yeniden işle" hükmü de kalkar. bekleyen: başka kararı süren parça. bilinmiyor: uygunsuzluktan önce kimin tuttuğu yazılmamış olan da.
export interface AcilacakSatir { konumId: number; partiId: number | null; statuId: number | null; acilan: bigint; bekleyen: bigint; bilinmiyor: bigint }
const BEKLETENLER: readonly TutanTuru[] = ['ilk_parca', 'olcum', 'mal_kabul', 'sartli_fason'];
export function kapanistaAcilacak(dilimler: readonly Dilim[], kayit: string, lotlar: ReadonlySet<number>): AcilacakSatir[] {
  const sonuc = new Map<string, AcilacakSatir>(), kapanan = { tur: 'uygunsuzluk' as const, kayit };
  for (const d of dilimler) {
    const { konumId, partiId, statuId, kaliteDurumu } = d.yer, lotta = partiId !== null && lotlar.has(partiId);
    if (kaliteDurumu !== 'red' || !(tutar(d, kapanan) || (lotta && (d.bilinmiyor || d.tutanlar.some((t) => t.tur === 'uygunsuzluk'))))) continue;
    const suren = kapat(d.tutanlar, kapanan, 'birakan').filter((t) => tutuyorMu(t) && t.hukum !== 'yeniden_isle'), bekler = suren.every((t) => t.hukum === null && t.ret !== true && BEKLETENLER.includes(t.tur));
    const ad = d.bilinmiyor ? 'bilinmiyor' : !bekler ? null : d.tutanlar.some((t) => t.oncesi === true) ? 'bilinmiyor' : suren.length === 0 ? 'acilan' : 'bekleyen';
    if (ad === null) continue;
    const k = `${String(konumId)}/${String(partiId)}/${String(statuId)}`, x = sonuc.get(k) ?? { konumId, partiId, statuId, acilan: 0n, bekleyen: 0n, bilinmiyor: 0n };
    sonuc.set(k, { ...x, [ad]: x[ad] + d.miktar });
  }
  return [...sonuc.values()];
}

// Değişmez (Test T2): bir yerdeki dilimlerin toplamı o yerin bakiyesini aşamaz; aşıyorsa dilim deftere uymuyordur.
export function yerToplamlari(dilimler: readonly Dilim[]): { yer: DilimYeri; miktar: bigint }[] {
  const sonuc: { yer: DilimYeri; miktar: bigint }[] = [];
  for (const d of dilimler) {
    const i = sonuc.findIndex((x) => ayniYer(x.yer, d.yer));
    if (i < 0) sonuc.push({ yer: d.yer, miktar: d.miktar }); else sonuc[i] = { yer: d.yer, miktar: sonuc[i]!.miktar + d.miktar };
  }
  return sonuc;
}

// Bir sayımda tutulan kalitede düşülen girdinin hangi ürün girişine dönüştüğü. urun: girdinin karşılığı olan ürün miktarı; null ise girdi sayımın
// tabanını düşürmüştür, bütün girişler onundur. Karşılık önce girdinin kalitesindeki girişe, sonra öteki tutulan girişlere, sonra serbest girişe
// sırayla yazılır. miktar çıkışın, urunMiktari girişin birimindedir.
// hesaptan: girişin kalitesi düşülen satırdan değil sayım geçmişinden bilinir; tutulan satır serbest girişin parçası değildir.
export interface DonusenCikis { hareketId: number; miktar: bigint; kalite: string; urun: bigint | null; hesaptan?: true }
export interface DonusumGirisi { hareketId: number; miktar: bigint; kalite: string }
export interface DonusumSatiri { cikisHareketId: number; girisHareketId: number; miktar: bigint; urunMiktari: bigint }
export function donusumEslestir(cikislar: readonly DonusenCikis[], girisler: readonly DonusumGirisi[]): DonusumSatiri[] {
  const sonuc: DonusumSatiri[] = [];
  for (const c of cikislar) {
    const dolu = girisler.filter((g) => g.miktar > 0n && !(c.hesaptan === true && g.kalite === 'serbest'));
    if (c.miktar <= 0n || dolu.length === 0) continue;
    const sira = c.urun === null ? dolu
      : [...dolu.filter((g) => g.kalite === c.kalite), ...dolu.filter((g) => g.kalite !== c.kalite && g.kalite !== 'serbest'), ...dolu.filter((g) => g.kalite !== c.kalite && g.kalite === 'serbest')];
    let kalanUrun = c.urun;
    const paylar: { g: DonusumGirisi; urun: bigint }[] = [];
    for (const g of sira) {
      const urun = kalanUrun === null || kalanUrun > g.miktar ? g.miktar : kalanUrun;
      if (urun > 0n) paylar.push({ g, urun });
      if (kalanUrun !== null) kalanUrun -= urun;
    }
    const toplam = paylar.reduce((t, x) => t + x.urun, 0n);
    let kalan = c.miktar;
    for (const [i, x] of paylar.entries()) {
      const pay = i === paylar.length - 1 ? kalan : c.miktar * x.urun / toplam;
      if (pay > 0n) sonuc.push({ cikisHareketId: c.hareketId, girisHareketId: x.g.hareketId, miktar: pay, urunMiktari: x.urun });
      kalan -= pay;
    }
  }
  return sonuc;
}
