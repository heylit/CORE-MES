// Hazır satırların sırayla taslak kart olması. Bir satırın reddi ötekileri durdurmaz; oturum, yetki ve bağlantı sorunu sırayı durdurur.
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { yenidenDenenebilirMi } from '../../../../ortak/veri/istek-kimligi.ts';
import type { KartKaydi } from '../tipler.ts';
import { icerikAyniMi } from './kurallar.ts';

export interface KayitGirdisi { id: string; kart: string; kayit: KartKaydi }
export type SatirSonucu =
  | { tur: 'acildi'; kod: string }
  | { tur: 'ret'; ileti: string }
  | { tur: 'farkli'; ileti: string };
export interface KayitOrtami {
  gonder: (kayit: KartKaydi) => Promise<{ kod: string }>;
  // Kartın sunucudaki son hâli; yoksa null.
  oku: (kimlik: string) => Promise<KartKaydi | null>;
  basladi: (sira: number) => void;
  bitti: (id: string, sonuc: SatirSonucu) => void;
  durdurulduMu: () => boolean;
}
export interface SiraSonucu { acilan: number; reddedilen: number; durma: string | null }

const CEVAP_YOK = 'Cevap gelmedi; yeniden denenince çift kart açılmaz.';
const AYNISI_ACILDI = 'Aynı malzeme az önce açıldı; katalogdan bak.';
const FARKLI = 'Bu satırın kartı açılmış, ama içeriği tablodakinden farklı. Kartı katalogdan aç; satırı tablodan çıkarabilirsin.';

// 409 üç türlüdür: bu kart zaten yazılmış (önceki isteğin cevabı kaybolmuş), aynı malzemenin başka kartı var ya da aynı anda biri açtı. Ayrıntının biçimine
// güvenilmez: kart kendi kimliğiyle okunur, varsa içeriği karşılaştırılır.
async function cakisma(e: ApiHatasi, g: KayitGirdisi, o: KayitOrtami): Promise<SatirSonucu> {
  const ayrinti = (typeof e.govde.ayrinti === 'object' && e.govde.ayrinti !== null ? e.govde.ayrinti : {}) as Record<string, unknown>;
  if (Array.isArray(ayrinti['kartlar'])) return { tur: 'ret', ileti: hataIletisi(e, AYNISI_ACILDI) };
  const kart = await o.oku(g.kart);
  if (kart === null) return { tur: 'ret', ileti: AYNISI_ACILDI };
  return icerikAyniMi(g.kayit, kart) ? { tur: 'acildi', kod: kart.com.kod } : { tur: 'farkli', ileti: FARKLI };
}

export async function sirayiKaydet(girdiler: readonly KayitGirdisi[], o: KayitOrtami): Promise<SiraSonucu> {
  const s: SiraSonucu = { acilan: 0, reddedilen: 0, durma: null };
  let sunucuHatasi = 0;
  const yaz = (id: string, x: SatirSonucu) => { if (x.tur === 'acildi') s.acilan += 1; else s.reddedilen += 1; o.bitti(id, x); };
  for (const [i, g] of girdiler.entries()) {
    if (o.durdurulduMu()) { s.durma = 'Durduruldu.'; break; }
    o.basladi(i);
    try {
      yaz(g.id, { tur: 'acildi', kod: (await o.gonder(g.kayit)).kod });
    } catch (e) {
      let hata: unknown = e;
      if (e instanceof ApiHatasi && e.durum === 409) {
        try { yaz(g.id, await cakisma(e, g, o)); continue; } catch (okuma) { hata = okuma; }
      }
      if (hata instanceof ApiHatasi && hata.durum >= 400 && hata.durum < 500 && ![401, 403, 408, 429].includes(hata.durum)) { yaz(g.id, { tur: 'ret', ileti: hataIletisi(hata, 'Sunucu kabul etmedi.') }); continue; }
      yaz(g.id, { tur: 'ret', ileti: yenidenDenenebilirMi(hata) ? CEVAP_YOK : hataIletisi(hata, 'Kaydedilemedi.') });
      if (hata instanceof ApiHatasi && hata.durum >= 500) { sunucuHatasi += 1; if (sunucuHatasi < 2) continue; }
      s.durma = hataIletisi(hata, 'Kayıt durdu.');
      break;
    }
  }
  return s;
}
