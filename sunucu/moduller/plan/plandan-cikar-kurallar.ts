import { cikarmaEkle, cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { isle, type GeriYama, type KomutKisisi, type KomutSonucu } from './atolye-komutlari-kurallar.ts';
import { adlar, isaretYamasi, isaretYaz } from './cikarma-kurallar.ts';
import { calismaKilitleri } from './planlama-kurallar.ts';

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const YETKISIZ = 'Kilitli emri plandan çıkarmak plan kilitleme yetkisi ister';

// Emrin kullanıcının tanıdığı numarası; çalışmada yoksa kimliği.
const emirAdlari = (deger: unknown): ((id: string) => string) => {
  const D = nesne(deger) && nesne(deger.D) ? deger.D : {};
  const l = new Map((Array.isArray(D.siparisler) ? D.siparisler : []).filter(nesne).map((s) => [String(s.id), typeof s.ad === 'string' && s.ad !== '' ? s.ad : String(s.id)]));
  return (id) => l.get(id) ?? id;
};
export const plandanCikarAdi = (emirler: readonly string[], deger: unknown = null): string => (emirler.length === 1 ? `${emirAdlari(deger)(emirler[0]!)} plandan çıkarıldı` : `${String(emirler.length)} emir plandan çıkarıldı`);

// Seçilen emir alt emirleriyle çıkar; başlamamış işlerinin kilidi kalkar (Geri al getirir). Kilit kaldırma yetkisi olmayan kişide kilitli işi
// olan aile bütün kalır, ötekiler çıkar. oynatma: taslak yeniden oynatılırken bu arada kilitlenen ya da çalışmadan kalkan emir atlanır;
// uyarı kalanı adıyla söyler, taslağın öteki satırları bozulmaz.
export function plandanCikarUygula(deger: unknown, secilen: readonly string[], k: KomutKisisi, oynatma = false): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  if (!nesne(deger.plan)) return { hata: { tur: 'cakisma', ileti: 'Henüz plan yok; önce planı kurun.' } };
  const ad = emirAdlari(deger), o = cikarmaOku(deger), calismada = new Set(o.emirler);
  const emirler = [...new Set(secilen)].filter((id) => calismada.has(id));
  if (!oynatma && emirler.length < new Set(secilen).size) return { hata: { tur: 'dogrulama', ileti: 'Emir çalışmada yok.', alan: 'emirler' } };
  const kilitliEmirler = new Set([...calismaKilitleri(deger)].filter((id) => !o.yerinde(id)).map(emirOf));
  const kalan = k.kilitYetkisi === true ? [] : emirler.filter((id) => !o.disarida(id) && [...o.aile([id])].some((x) => kilitliEmirler.has(x)));
  // Üstü kilitli kaldıysa seçimdeki alt emri de kalır: aile bütün çıkar ya da bütün kalır.
  const duran = o.aile(kalan), cikacak = emirler.filter((id) => !duran.has(id) && !o.disarida(id));
  const uyari = kalan.length === 0 ? undefined : `${YETKISIZ}; planda kaldı: ${adlar(kalan.map(ad), 'emir')}.`;
  if (cikacak.length === 0) return uyari !== undefined && !oynatma ? { hata: { tur: 'yetki', ileti: uyari } } : { deger, degisti: false, ...(uyari === undefined ? {} : { uyari }) };
  const isaretler = cikarmaEkle(deger, cikacak), aile = o.aile(cikacak);
  const yeni = structuredClone(deger);
  yeni.w = isaretYaz(deger.w, isaretler);
  const geri: GeriYama[] = [isaretYamasi(deger.w)];
  const sonra = cikarmaOku(yeni), locks = nesne(deger.locks) ? deger.locks : {};
  const kalkan = Object.keys(locks).filter((id) => aile.has(emirOf(id)) && sonra.cikan(id));
  if (kalkan.length > 0) {
    const dusen = new Set(kalkan);
    yeni.locks = Object.fromEntries(Object.entries(locks).filter(([id]) => !dusen.has(id)));
    for (const id of kalkan) geri.push({ yol: ['locks'], id, once: locks[id] });
  }
  const cikan = [...aile].filter(sonra.disarida);
  const isler = [...new Set([...cikan, ...[...o.bekleyenler(cikan)].filter((id) => calismada.has(id))])];
  const ayrinti = `${adlar(cikacak.map(ad), 'emir')}${kalan.length === 0 ? '' : `; kilitli kaldı: ${adlar(kalan.map(ad), 'emir')}`}`;
  return { deger: isle(deger, yeni, { ne: 'Emir plandan çıkarıldı', ayrinti, isler, geri, kilitsiz: true }, k), degisti: true, ...(uyari === undefined ? {} : { uyari }) };
}
