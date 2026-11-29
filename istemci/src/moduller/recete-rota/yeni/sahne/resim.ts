// Talimat resmi düzenleyicisi (3846 dilim 2): kırp, döndür, ok, daire, kutu, numara balonu, yazı ve mozaikle gizleme.
// Asıl dosya değişmez: düzenleme yalnız bir durum listesidir, çıktı yeni bir resimdir ve adıma kopya olarak eklenir (2123-2 b deseni).
// Bu dosya saf hesaptır: koordinatlar döndürülmüş ve kırpılmamış resmin pikselidir; çizim ResimDuzenleyici'dedir.

export type Nokta = { x: number; y: number };
export type Dikdortgen = { x: number; y: number; en: number; boy: number };
export type Aci = 0 | 90 | 180 | 270;
export type IsaretTuru = 'ok' | 'daire' | 'kutu' | 'numara' | 'yazi' | 'mozaik';
export type Isaret =
  | { tur: 'ok' | 'daire' | 'kutu' | 'mozaik'; bas: Nokta; son: Nokta }
  | { tur: 'numara'; yer: Nokta; no: number }
  | { tur: 'yazi'; yer: Nokta; metin: string };
export type Oran = 'serbest' | '1:1' | '4:3' | '16:9';
export interface DuzenDurumu { aci: Aci; kirp: Dikdortgen | null; isaretler: Isaret[] }

export const BOS_DURUM: DuzenDurumu = { aci: 0, kirp: null, isaretler: [] };
export const ORANLAR: readonly Oran[] = ['serbest', '1:1', '4:3', '16:9'];
// Çıktının uzun kenarı: atölye ekranında okunur, 10 MB resim sınırının altında kalır.
export const AZAMI_KENAR = 2560;
export const MOZAIK_HUCRE_ORANI = 0.03;
export const AZAMI_ISARET = 60;

export const sinirla = (x: number, alt: number, ust: number): number => Math.min(ust, Math.max(alt, x));

// 90 ve 270 derecede en ile boy yer değiştirir.
export const donukBoyut = (en: number, boy: number, aci: Aci): { en: number; boy: number } =>
  (aci === 90 || aci === 270 ? { en: boy, boy: en } : { en, boy });

export const sonrakiAci = (aci: Aci): Aci => ((aci + 90) % 360) as Aci;

// Döndürme kırpmayı ve işaretleri geçersiz kılar (koordinatlar başka resme ait olur); düzenleyici döndürmeden önce sorar.
export const dondur = (d: DuzenDurumu): DuzenDurumu => ({ aci: sonrakiAci(d.aci), kirp: null, isaretler: [] });

// İki köşeden dikdörtgen; seçili orana göre boy enden türetilir, resmin dışına taşmaz.
export function dikdortgen(bas: Nokta, son: Nokta, oran: Oran, sinir: { en: number; boy: number }): Dikdortgen {
  const sx = son.x >= bas.x ? 1 : -1;
  const sy = son.y >= bas.y ? 1 : -1;
  let en = Math.abs(son.x - bas.x);
  let boy = Math.abs(son.y - bas.y);
  if (oran !== 'serbest') {
    const [a, b] = oran.split(':').map(Number) as [number, number];
    boy = (en * b) / a;
    const azamiBoy = sy > 0 ? sinir.boy - bas.y : bas.y;
    if (boy > azamiBoy) { boy = azamiBoy; en = (boy * a) / b; }
  }
  const x = sinirla(sx > 0 ? bas.x : bas.x - en, 0, sinir.en);
  const y = sinirla(sy > 0 ? bas.y : bas.y - boy, 0, sinir.boy);
  return { x, y, en: Math.min(en, sinir.en - x), boy: Math.min(boy, sinir.boy - y) };
}

// Ekrandaki tuval noktası (CSS pikseli) -> görünen resmin pikseli. Görünen resim kırpılmışsa kırpma köşesi eklenir.
export function resimNoktasi(ekran: Nokta, tuvalEn: number, tuvalBoy: number, gorunen: Dikdortgen): Nokta {
  return {
    x: sinirla(gorunen.x + (ekran.x / Math.max(tuvalEn, 1)) * gorunen.en, gorunen.x, gorunen.x + gorunen.en),
    y: sinirla(gorunen.y + (ekran.y / Math.max(tuvalBoy, 1)) * gorunen.boy, gorunen.y, gorunen.y + gorunen.boy),
  };
}

// Numara balonu kendiliğinden artar: silinen numaradan sonra da en büyüğün bir fazlası.
export const sonrakiNumara = (isaretler: readonly Isaret[]): number =>
  isaretler.reduce((n, i) => (i.tur === 'numara' ? Math.max(n, i.no) : n), 0) + 1;

// Çok küçük sürükleme (yanlış dokunma) işaret sayılmaz; ok, daire, kutu ve mozaik en az bu kadar uzun olmalı (resim pikseli).
export const enAzBoy = (en: number, boy: number): number => Math.max(4, Math.round(Math.max(en, boy) * 0.01));

export function isaretEkle(d: DuzenDurumu, i: Isaret, kenar: { en: number; boy: number }): DuzenDurumu | { hata: string } {
  if (d.isaretler.length >= AZAMI_ISARET) return { hata: `Bir resimde en çok ${String(AZAMI_ISARET)} işaret olur.` };
  if (i.tur === 'yazi' && i.metin.trim() === '') return { hata: 'Yazı boş olamaz; önce kutuya yazın.' };
  if ((i.tur === 'ok' || i.tur === 'daire' || i.tur === 'kutu' || i.tur === 'mozaik') && Math.hypot(i.son.x - i.bas.x, i.son.y - i.bas.y) < enAzBoy(kenar.en, kenar.boy)) {
    return { hata: 'Sürükleyerek çizin; tek dokunuş yalnız numara ve yazı koyar.' };
  }
  return { ...d, isaretler: [...d.isaretler, i.tur === 'yazi' ? { ...i, metin: i.metin.trim().slice(0, 80) } : i] };
}

export const sonIsaretiKaldir = (d: DuzenDurumu): DuzenDurumu => ({ ...d, isaretler: d.isaretler.slice(0, -1) });

// Çıktı boyutu: kırpılmış alan, uzun kenarı AZAMI_KENAR'ı geçmeyecek biçimde küçültülür (büyütülmez).
export function ciktiBoyutu(alan: Dikdortgen): { en: number; boy: number; olcek: number } {
  const olcek = Math.min(1, AZAMI_KENAR / Math.max(alan.en, alan.boy, 1));
  return { en: Math.max(1, Math.round(alan.en * olcek)), boy: Math.max(1, Math.round(alan.boy * olcek)), olcek };
}

// Mozaik hücresi resmin uzun kenarına göre, en az 12 px: küçük resimde de yazı ve etiket kestirilemez (Risk N2).
export const mozaikHucresi = (en: number, boy: number): number => Math.max(12, Math.round(Math.max(en, boy) * MOZAIK_HUCRE_ORANI));

export const gorunenAlan = (d: DuzenDurumu, kaynak: { en: number; boy: number }): Dikdortgen => {
  const b = donukBoyut(kaynak.en, kaynak.boy, d.aci);
  return d.kirp ?? { x: 0, y: 0, en: b.en, boy: b.boy };
};

export const degisti = (d: DuzenDurumu): boolean => d.aci !== 0 || d.kirp !== null || d.isaretler.length > 0;

// Kaynak resmi döndürülmüş tuvale çizen dönüşüm (ctx.setTransform sırası a, b, c, d, e, f); saat yönünde döner.
export function donusMatrisi(aci: Aci, en: number, boy: number): [number, number, number, number, number, number] {
  if (aci === 90) return [0, 1, -1, 0, boy, 0];
  if (aci === 180) return [-1, 0, 0, -1, en, boy];
  if (aci === 270) return [0, -1, 1, 0, 0, en];
  return [1, 0, 0, 1, 0, 0];
}

export const ikiNoktaKutusu = (bas: Nokta, son: Nokta): Dikdortgen => ({
  x: Math.min(bas.x, son.x), y: Math.min(bas.y, son.y), en: Math.abs(son.x - bas.x), boy: Math.abs(son.y - bas.y),
});

// Çizgi kalınlığı ve yazı boyu resmin uzun kenarına göre: telefondaki küçük fotoğrafta da büyük teknik resimde de aynı oranda görünür.
export const cizgiKalinligi = (en: number, boy: number): number => Math.max(2, Math.round(Math.max(en, boy) * 0.005));
export const yaziBoyu = (en: number, boy: number): number => Math.max(14, Math.round(Math.max(en, boy) * 0.03));

// Ok başının iki kanadı: uç noktadan geriye, gövdeyle ±30 derece.
export function okKanatlari(bas: Nokta, son: Nokta, uzunluk: number): [Nokta, Nokta] {
  const a = Math.atan2(son.y - bas.y, son.x - bas.x);
  const kanat = (d: number): Nokta => ({ x: son.x - uzunluk * Math.cos(a + d), y: son.y - uzunluk * Math.sin(a + d) });
  return [kanat(Math.PI / 6), kanat(-Math.PI / 6)];
}

// Tuval CSS'te "object-fit: contain" ile sığar: resmin kutu içinde çizildiği yer (kenar boşlukları dışarıda kalır).
export function icerikKutusu(kutuEn: number, kutuBoy: number, icEn: number, icBoy: number): Dikdortgen {
  const o = Math.min(kutuEn / Math.max(icEn, 1), kutuBoy / Math.max(icBoy, 1));
  const en = icEn * o;
  const boy = icBoy * o;
  return { x: (kutuEn - en) / 2, y: (kutuBoy - boy) / 2, en, boy };
}
