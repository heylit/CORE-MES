import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AraCevabi, KonumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AramaSecici } from './AramaSecici.tsx';

export interface KonumSecimi { id: number; etiket: string }
interface BulunanKonum { konumId: number; kod: string; ad: string | null; satirSayisi: number }
export const konumEtiketi = (k: { kod: string; ad: string | null }): string => (k.ad ? `${k.kod} · ${k.ad}` : k.kod);

// Sunucunun rafa yerleştirmede ve hedef rafta reddettiği türler (stok kurallar.ts RAFA_HEDEF_TURLERI dışı): kalıcı depo yeri olmayanlar.
export const RAFA_DISI_KONUMLAR = ['kabul', 'uretim_cikisi', 'fason', 'istasyon', 'ara_alan', 'hurda', 'yolda', 'karantina', 'sevkiyat', 'kisi'];

// Yazılan kodun tam karşılığı öne geçer; istenmeyen türler ve varsayılan kabul alanı (KABUL, alan boşken zaten odur) çıkmaz.
const KONUM_LISTE_SINIRI = 8;
export function uygunKonumlar(satirlar: readonly Pick<KonumlarCevabi['satirlar'][number], 'id' | 'kod' | 'ad' | 'tur' | 'satirSayisi'>[], aranan: string, disarida: readonly string[]): BulunanKonum[] {
  const tam = aranan.toLocaleUpperCase('tr');
  return satirlar.filter((k) => k.kod !== 'KABUL' && !disarida.includes(k.tur))
    .sort((a, b) => Number(b.kod.toLocaleUpperCase('tr') === tam) - Number(a.kod.toLocaleUpperCase('tr') === tam))
    .map((k) => ({ konumId: k.id, kod: k.kod, ad: k.ad, satirSayisi: k.satirSayisi }));
}

// Uzun açılır liste yerine konum kodu ya da adıyla arama; okuyucu "LOC:" önekli kodu yazıp Enter'a basınca ilk eşleşme seçilir.
// Yazmaya başlamak seçimi bırakır: alanda görünen metin her zaman seçili konumdur ya da hiçbiridir.
// aramaYolu verilirse arama o uca gider (4614: açılış sayımında yalnız sayım yerinin gözleri).
// elleHedef: malın elle taşınacağı yer; fason konumu önerilmez, oraya yalnız Depo işleri gönderir (4731).
// disarida verilirse o konum türleri hiç önerilmez (4682): sunucunun reddedeceği yer seçilemesin.
export function KonumSecici({ etiket, deger, degistir, zorunlu, ipucu, hata, aramaYolu, elleHedef, disarida, yerTutucu = 'Örn. A12 ya da Kabul' }: {
  etiket: string; deger: KonumSecimi | null; degistir: (k: KonumSecimi | null) => void; zorunlu?: boolean; ipucu?: string; hata?: string; aramaYolu?: string; elleHedef?: boolean; disarida?: readonly string[]; yerTutucu?: string;
}) {
  const [metin, setMetin] = useState('');
  const q = metin.trim();
  const yol = aramaYolu ?? '/stok/ara';
  const kod = q.replace(/^LOC[:\s-]*/i, '').slice(0, 40);
  const aranir = q.length >= 1 && deger === null;
  const a = useQuery({ queryKey: [...anahtarlar.hepsi, 'konum-ara', yol, elleHedef === true, q], queryFn: () => api.get<AraCevabi>(`${yol}?q=${encodeURIComponent(q)}${elleHedef === true ? '&elleHedef=1' : ''}`), enabled: aranir && disarida === undefined });
  const t = useQuery({ queryKey: anahtarlar.liste('konum-turlu-ara', { kod }), queryFn: () => api.get<KonumlarCevabi>(`/stok/konumlar?metin=${encodeURIComponent(kod)}&sayfaBoyu=200`), enabled: aranir && disarida !== undefined && kod !== '' });
  const bulunan: BulunanKonum[] = !aranir ? [] : disarida !== undefined ? uygunKonumlar(t.data?.satirlar ?? [], kod, disarida)
    : (a.data?.sonuclar ?? []).flatMap((x) => (x.tur === 'konum' ? [x] : []));
  const konumlar = disarida === undefined ? bulunan : bulunan.slice(0, KONUM_LISTE_SINIRI);
  const bekliyor = disarida === undefined ? a.isPending : kod !== '' && t.isPending;
  const hatali = disarida === undefined ? a.isError : t.isError;
  const bilgi = deger !== null ? (ipucu ?? 'Değiştirmek için yazın.')
    : q === '' ? (ipucu ?? 'Konum kodunu ya da adını yazın; okutabilirsiniz.')
      : bekliyor ? 'Aranıyor…' : hatali ? 'Arama yapılamadı; yeniden yazın.' : konumlar.length === 0 ? 'Eşleşen konum yok.'
        : bulunan.length > konumlar.length ? 'Listeden seçin ya da kodu biraz daha yazın.' : 'Listeden konumu seçin.';
  const alan = (
    <AramaSecici etiket={etiket} deger={metin} zorunlu={zorunlu} hata={hata} ipucu={bilgi} yerTutucu={yerTutucu}
      degistir={(v) => { setMetin(v); if (deger !== null) degistir(null); }}
      secildi={(x) => { setMetin(''); degistir({ id: Number(x.deger), etiket: x.baslik }); }}
      secili={deger?.etiket ?? null}
      secenekler={konumlar.map((k) => ({ deger: String(k.konumId), baslik: konumEtiketi(k), alt: k.satirSayisi ? `${k.satirSayisi} stok satırı` : 'Boş' }))} />
  );
  if (disarida === undefined) return alan;
  // Seçilmeden bırakılan yazı silinir ve Enter formu göndermez: kayıt, alanda yazan ama seçilmemiş yere gidiyor sanılmasın.
  const secilmedi = deger === null && q !== '';
  return (
    <div className="tc-stok-konum-arama" onBlur={() => { if (secilmedi) setMetin(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && secilmedi) e.preventDefault(); }}>{alan}</div>
  );
}
