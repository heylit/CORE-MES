// Seçilen dosyaların sırayla karta gitmesi. Bir dosyanın reddi ötekileri durdurmaz; oturum, yetki ve bağlantı sorunu sırayı durdurur.
import { ApiHatasi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { DosyaHatasi, malzemeBelgeleriOku, malzemeBelgesiYukle, sha256 } from '../../../cizimler/disari.ts';
import { gonderimSirasi } from '../sihirbaz/cizim-rafi.ts';
import { gonderilir, type EklenenDosya, type Hedef } from './dosya-esleme.ts';

export interface GonderimOrtami {
  liste: () => readonly EklenenDosya[];
  hedef: (x: EklenenDosya) => { no: number; hedef: Hedef; yeniKart: boolean } | null;
  yaz: (anahtar: string, p: Partial<EklenenDosya>) => void;
  durdurulduMu: () => boolean;
}

async function gonder(x: EklenenDosya, { no, hedef, yeniKart }: { no: number; hedef: Hedef; yeniKart: boolean }, oran: (o: number) => void): Promise<Partial<EklenenDosya>> {
  const { belgeler } = await malzemeBelgeleriOku(no);
  // Cevabı kaybolmuş yükleme yinelenince ikinci belge açılmaz: aynı içerik kartta duruyorsa gitmiş sayılır.
  const ozet = await sha256(new Uint8Array(await x.dosya.arrayBuffer()));
  const eski = belgeler.filter((b) => b.tur === x.tur).flatMap((b) => b.revizyonlar).find((r) => r.ozet === ozet);
  if (eski) return { durum: eski.durum, ileti: 'Bu dosya kartta zaten vardı.' };
  // Açılış işareti yalnız onaylanmamış kartın ilk dosyasına konur: sonradan eklenen model kendiliğinden yayına girmez (3028 b).
  const s = await malzemeBelgesiYukle(no, x.dosya, { tur: x.tur, resimNo: hedef.resimNo, antetRev: hedef.rev, acilis: yeniKart && belgeler.every((b) => b.tur !== x.tur) }, oran);
  const r = s.cevap.belgeler.flatMap((b) => b.revizyonlar).find((y) => y.id === s.revizyonId);
  return { durum: r?.durum === 'yayinda' ? 'yayinda' : 'taslak', ileti: s.kareHatasi };
}

export async function dosyalariGonder(o: GonderimOrtami): Promise<string | null> {
  const sira = gonderimSirasi(o.liste().filter(gonderilir)).map((x) => x.anahtar);
  let ustUste = 0;
  for (const anahtar of sira) {
    if (o.durdurulduMu()) return 'Durduruldu.';
    const x = o.liste().find((y) => y.anahtar === anahtar);
    if (!x || !gonderilir(x)) continue;
    const h = o.hedef(x);
    if (h === null) { o.yaz(anahtar, { durum: 'hata', ileti: 'Kart artık bu listede yok; başka kart seç.' }); continue; }
    o.yaz(anahtar, { durum: 'gidiyor', oran: 0, ileti: null });
    try {
      o.yaz(anahtar, { oran: 1, ...await gonder(x, h, (oran) => { o.yaz(anahtar, { oran }); }) });
      ustUste = 0;
    } catch (e) {
      const sorulur = e instanceof ApiHatasi && e.govde.kod === 'ONAY_GEREKLI';
      const ileti = e instanceof DosyaHatasi ? e.message : `${hataIletisi(e, 'Dosya gönderilemedi.')}${sorulur ? ' Bu dosyayı kartın kendi sayfasından ekle.' : ''}`;
      o.yaz(anahtar, { durum: 'hata', ileti });
      if (e instanceof DosyaHatasi) continue;
      if (e instanceof ApiHatasi && (e.durum === 401 || e.durum === 403)) return ileti;
      ustUste = e instanceof ApiHatasi && e.durum < 500 && e.durum !== 429 ? 0 : ustUste + 1;
      if (ustUste >= 2) return ileti;
    }
  }
  return null;
}
