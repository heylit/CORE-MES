// 4280 D4: emirde alternatif seçimi (UE-ALT). Saf kurallar: koşul sonucu, müşteri onayının geçerliliği ve kalanı, set sınırı, ana kart
// kullanımı ve kart uygunluğu. Durdur seçilenler (1, 3, 5, 6, 7) alternatifin tanımının ya da sayımın dışına çıkar (Risk TAMAM 09.12);
// belirsiz koşul (2) ve kapsamı değişmiş onay (4) uyarıyla geçer, iz ikamenin kaynağına yazılır.

export type KosulSonucu = 'gecer' | 'onay-ister' | 'belirsiz' | 'gecmez';
export interface EmirBaglami { mamulNo: number | null; firmaId: number | null; bugun: string }
export interface OnayBilgisi {
  id: number; setId: number; firmaId: number; mamulNo: number | null; baslangic: string; bitis: string | null; miktarSiniri: number | null;
  iptal: boolean; ozetDegisti: boolean;
}

export const ALT = {
  kosulDisi: (neden: string) => `Bu alternatif bu emirde kullanılamaz: ${neden}.`,
  belirsiz: (neden: string) => `Koşul doğrulanamadı (${neden}); yine de seçmek için onaylayın.`,
  onayGerekir: 'Bu alternatif müşteri onayıyla kullanılır; geçerli bir onay seçin.',
  onayBaskaSet: 'Seçilen onay bu alternatife ait değil.',
  onayIptal: 'Seçilen müşteri onayı iptal edilmiş.',
  musteriYok: 'Emrin müşterisi yok; müşteri onayı bu emre bağlanamaz.',
  onayBaskaMusteri: 'Seçilen onay başka bir müşterinin.',
  onayBaskaMamul: 'Seçilen onay başka bir mamul için.',
  onayBaslamadi: (gun: string) => `Seçilen onay ${gun} tarihinde başlar.`,
  onayBitti: (gun: string) => `Seçilen onayın süresi ${gun} tarihinde bitti.`,
  onayKalani: (kalan: string, miktar: string) => `Onayın kalan miktarı ${kalan}; bu emir ${miktar} ister.`,
  kapsamDegisti: 'Onay verildikten sonra alternatifin kapsamı değişti; yine de bu onaya dayanmak için onaylayın.',
  setSiniri: (kalan: string, miktar: string) => `Alternatifin miktar sınırından kalan ${kalan}; bu emir ${miktar} ister.`,
  anaKullanildi: 'Emirde istenen karttan çıkış ya da ayırma var; önce iade edin ya da ayırmayı kaldırın.',
  kartOnaysiz: 'Alternatif kart onaylı değil.',
  birimFarkli: 'Alternatif kartın birimi istenen kartla aynı değil.',
  secenekDegil: 'Bu kart bu malzemenin üretimdeki alternatifleri arasında değil.',
  ihtiyacYok: 'Emirde bu malzemenin ihtiyacı yok.',
  geriAlKaynak: 'Bu alternatif satın alma siparişinden geldi; siparişten geri alınır.',
  geriAlKullanildi: 'Emirde alternatif karttan çıkış ya da ayırma var; önce iade edin ya da ayırmayı kaldırın.',
  ikameYok: 'Emirde bu alternatif yok.',
  ppap: 'Mamulün onaylı PPAP\'ı var; müşteri onayı olmadan malzeme değişikliği PPAP\'ı etkileyebilir. Yine de seçmek için onaylayın.',
} as const;

// Elle seçimin kaynağı; geri alma yalnız bu kaynaktan gelen ikameyi kaldırır (Risk r2).
export const ELLE_KAYNAK = 'Üretim emri';
export const IZ_BELIRSIZ = 'koşul doğrulanamadı';
export const IZ_KAPSAM = 'onay kapsamı değişti';
export const IZ_PPAP = 'PPAP uyarısı';

// UE-ALT-12 (D6-V1): mamulün son PPAP dosyası onaylı ya da şartlıysa müşteri onayına dayanmayan malzeme değişikliği uyarıyla geçer.
// PPAP okunamazsa (null) uyarı çıkmaz (D6-V3).
export function ppapUyarir(pswDurumu: string | null): boolean {
  return pswDurumu === 'onaylandi' || pswDurumu === 'sartli';
}
export function elleKaynak(izler: readonly string[]): string {
  return izler.length === 0 ? ELLE_KAYNAK : `${ELLE_KAYNAK}: ${izler.join('; ')}`;
}

// Birimler büyük-küçük harf ve boşluk farkı gözetmeden karşılaştırılır (satın alma ikamesiyle aynı); boş birim eşleşmez.
export function birimAyni(a: string | null, b: string | null): boolean {
  const n = (x: string | null) => (x ?? '').trim().toLocaleLowerCase('tr');
  return n(a) !== '' && n(a) === n(b);
}

const sayi = (n: number): string => String(Math.round(n * 1000) / 1000).replace('.', ',');

// Risk r3: ikamenin kullandığı miktar, yazıldığı andaki miktar ile emrin bugünkü brüt ihtiyacının büyüğüdür (bileşen yeniden yazılınca
// ihtiyaç büyüyebilir). Miktarı boş eski ikamede bugünkü ihtiyaç.
export function ikameKullanimi(miktar: number | null, guncelBrut: number): number {
  return Math.max(miktar ?? 0, guncelBrut);
}
export function kalan(sinir: number | null, kullanilan: number): number | null {
  return sinir === null ? null : Math.max(0, sinir - kullanilan);
}

// Onayın bu emirde geçersizlik nedeni (miktar hariç); geçerliyse null.
export function onayNedeni(o: OnayBilgisi, setId: number, e: EmirBaglami): string | null {
  if (o.setId !== setId) return ALT.onayBaskaSet;
  if (o.iptal) return ALT.onayIptal;
  if (e.firmaId === null) return ALT.musteriYok;
  if (o.firmaId !== e.firmaId) return ALT.onayBaskaMusteri;
  if (o.mamulNo !== null && o.mamulNo !== e.mamulNo) return ALT.onayBaskaMamul;
  if (e.bugun < o.baslangic) return ALT.onayBaslamadi(o.baslangic);
  if (o.bitis !== null && e.bugun > o.bitis) return ALT.onayBitti(o.bitis);
  return null;
}

export interface SecimGirdisi {
  kosul: { sonuc: KosulSonucu; nedenler: readonly string[] } | null;
  setId: number | null;
  belirsizKabul: boolean;
  kapsamDegistiKabul: boolean;
  onay: (OnayBilgisi & { kullanilan: number }) | null;
  emir: EmirBaglami;
  miktar: number;
  set: { miktarSiniri: number | null; kullanilan: number } | null;
  anaKullanilan: number;
  kart: { onayli: boolean; birim: string | null };
  anaBirim: string | null;
  ppap: boolean;
  ppapKabul: boolean;
}
export type SecimSonucu = { tamam: false; ileti: string } | { tamam: true; izler: string[]; onayId: number | null };

// UE-ALT 1-7: sıra, kullanıcının önce düzeltebileceği nedeni söyler.
export function secimDenetle(g: SecimGirdisi): SecimSonucu {
  const red = (ileti: string): SecimSonucu => ({ tamam: false, ileti });
  if (!g.kart.onayli) return red(ALT.kartOnaysiz);
  if (!birimAyni(g.kart.birim, g.anaBirim)) return red(ALT.birimFarkli);
  if (g.miktar <= 0) return red(ALT.ihtiyacYok);
  const izler: string[] = [];
  const k = g.kosul;
  if (k?.sonuc === 'gecmez') return red(ALT.kosulDisi(k.nedenler.join(', ') || 'koşul dışı'));
  if (k?.sonuc === 'belirsiz') {
    if (!g.belirsizKabul) return red(ALT.belirsiz(k.nedenler.join(', ')));
    izler.push(IZ_BELIRSIZ);
  }
  let onayId: number | null = null;
  if (k?.sonuc === 'onay-ister') {
    if (g.onay === null) return red(ALT.onayGerekir);
    const neden = onayNedeni(g.onay, g.setId!, g.emir);
    if (neden !== null) return red(neden);
    const kalanOnay = kalan(g.onay.miktarSiniri, g.onay.kullanilan);
    if (kalanOnay !== null && kalanOnay < g.miktar) return red(ALT.onayKalani(sayi(kalanOnay), sayi(g.miktar)));
    if (g.onay.ozetDegisti) {
      if (!g.kapsamDegistiKabul) return red(ALT.kapsamDegisti);
      izler.push(IZ_KAPSAM);
    }
    onayId = g.onay.id;
  }
  if (g.set !== null) {
    const kalanSet = kalan(g.set.miktarSiniri, g.set.kullanilan);
    if (kalanSet !== null && kalanSet < g.miktar) return red(ALT.setSiniri(sayi(kalanSet), sayi(g.miktar)));
  }
  if (g.anaKullanilan > 0) return red(ALT.anaKullanildi);
  if (g.ppap && onayId === null) {
    if (!g.ppapKabul) return red(ALT.ppap);
    izler.push(IZ_PPAP);
  }
  return { tamam: true, izler, onayId };
}

// Satın alma yolu (madde 11): onay isteyen sette geçerli ve kalanı yeten onaylardan kapsamı değişmemiş olanlar önce, sonra en erken
// biteni (bitişsiz en sonda, eşitse eski).
export function kendiligindenOnay(onaylar: readonly (OnayBilgisi & { kullanilan: number })[], setId: number, e: EmirBaglami, miktar: number): number | null {
  const uygun = onaylar.filter((o) => onayNedeni(o, setId, e) === null && (kalan(o.miktarSiniri, o.kullanilan) ?? Infinity) >= miktar);
  uygun.sort((a, b) => Number(a.ozetDegisti) - Number(b.ozetDegisti) || (a.bitis ?? '9999-12-31').localeCompare(b.bitis ?? '9999-12-31') || a.id - b.id);
  return uygun[0]?.id ?? null;
}
