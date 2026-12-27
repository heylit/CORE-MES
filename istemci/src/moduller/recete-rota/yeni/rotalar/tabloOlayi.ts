import type { YazmaOlayi } from '../../../../ortak/arayuz/index.ts';
import { satirGrubu, satirHedefi, type SatirYazisi, type TabloSatiri } from './rotaTablosu.ts';

// Ortak tablonun tek hareketi (yazma, yapıştırma, doldurma, silme) parça başına satır yazılarına çevrilir. Kapalı hücreye düşen metin tabloda kalmıştır, burada yoktur.
export function olayiCevir(o: YazmaOlayi, satirlar: readonly TabloSatiri[], yeniKimlik: () => string): Map<string, SatirYazisi[]> {
  const bul = new Map(satirlar.map((t) => [t.anahtar, t]));
  const parcalar = new Map<string, SatirYazisi[]>();
  const ekle = (urunId: string, y: SatirYazisi) => { const l = parcalar.get(urunId); if (l) l.push(y); else parcalar.set(urunId, [y]); };
  const yazilan = new Map<string, Record<string, string>>();
  for (const h of o.hucreler) yazilan.set(h.satir, { ...yazilan.get(h.satir), [h.sutun]: h.metin });
  const ayni = new Map<string, Record<string, string>>();
  for (const h of o.ayni) ayni.set(h.satir, { ...ayni.get(h.satir), [h.sutun]: h.metin });
  for (const [anahtar, hucreler] of yazilan) {
    const t = bul.get(anahtar);
    const hedef = t === undefined ? null : satirHedefi(t);
    if (t !== undefined && hedef !== null) ekle(t.urunId, { hedef, hucreler, ayni: ayni.get(anahtar) ?? {} });
  }
  const yer = o.yeniSatirlar.length === 0 ? undefined : satirlar.find((t) => satirGrubu(t) === o.grup);
  if (yer === undefined) return parcalar;
  const adimId = yer.tur === 'giren' || yer.tur === 'bekleyenGiren' || yer.tur === 'yeniGiren' ? yer.adim.id : null;
  for (const y of o.yeniSatirlar) {
    const kimlik = yeniKimlik();
    ekle(yer.urunId, { hedef: adimId === null ? { tur: 'yeni', kimlik } : { tur: 'yeniGiren', kimlik, adimId }, hucreler: Object.fromEntries(Object.entries(y.hucreler).map(([s, h]) => [s, h.metin])) });
  }
  return parcalar;
}

// Yapıştırılan tablonun kilitli parçaya ya da hiç yazılmayan hücreye denk gelen metni; parça başına sayılır ki atlanan yer adıyla söylensin.
export function atlananParcalar(o: YazmaOlayi, satirlar: readonly TabloSatiri[], kilitli: (urunId: string) => boolean): { kilitli: Map<string, number>; kapali: number } {
  const bul = new Map(satirlar.map((t) => [t.anahtar, t]));
  const sonuc = { kilitli: new Map<string, number>(), kapali: 0 };
  const sayilan = new Set<string>();
  for (const h of o.yazilmayan) {
    const t = bul.get(h.satir);
    if (t === undefined || !kilitli(t.urunId)) { sonuc.kapali++; continue; }
    if (sayilan.has(h.satir)) continue;
    sayilan.add(h.satir);
    sonuc.kilitli.set(t.urunId, (sonuc.kilitli.get(t.urunId) ?? 0) + 1);
  }
  return sonuc;
}
