import type { OkumaSonucu } from './kopru.ts';
import { LOGO_MESGUL_ILETISI, MALZEME_ARAMA_KUYRUK, aramaAnahtari, atilacakAnahtarlar, kisiGidisleri, kisiSiniriDolu, onbellekTaze } from './kurallar.ts';

export type KorumaliSonuc<T> = { tur: 'tamam'; veri: T[] } | { tur: 'mesgul' | 'hata'; ileti: string };

export interface AramaKorumasi<T> {
  ara: (g: {
    metin: string; kisiId: number; saat: () => number;
    // Köprünün tek oturumluk sırası (isler.ts sirali); yalnız Logo'ya giden istek girer.
    sira: <S>(is: () => Promise<S>) => Promise<S>;
    git: () => Promise<OkumaSonucu<T[]>>;
  }) => Promise<KorumaliSonuc<T>>;
  // Testler sıradaki arama sayısını bekler (çalışan + bekleyen).
  kuyruk: () => number;
  // Testler süreç belleğini sıfırlar (tek sunucu, bellek süreçle yaşar).
  sifirla: () => void;
}

// 4463, 5360: yazdıkça arama her seferinde Logo'ya gidebildiği için yardımcı korunur. Sıra: önbellek, aynı metnin süren araması, kuyruk
// ve kişi sınırı. Önbellek yalnız Logo'nun cevabını tutar; CORE'daki karşılığı çağıran her istekte okur. Ayar kapısı çağırandadır ve
// önce gelir: kapalıyken önbellekten de dönülmez. Her arama türünün koruması ayrıdır: cari yazan malzeme aramasını doldurmaz.
export function aramaKorumasi<T>(sonucSiniri: number): AramaKorumasi<T> {
  const onbellek = new Map<string, { veri: T[]; zaman: number }>();
  const surenler = new Map<string, Promise<OkumaSonucu<T[]>>>();
  const gidisSayaci = new Map<number, number[]>();
  let kuyruktaki = 0;
  const cevir = (r: OkumaSonucu<T[]>): KorumaliSonuc<T> =>
    (r.tur === 'basarili' ? { tur: 'tamam', veri: r.veri.slice(0, sonucSiniri) } : { tur: 'hata', ileti: r.ileti });
  return {
    ara: async ({ metin, kisiId, saat, sira, git }) => {
      const anahtar = aramaAnahtari(metin);
      const ob = onbellek.get(anahtar);
      if (ob && onbellekTaze(ob.zaman, saat())) return { tur: 'tamam', veri: ob.veri };
      const suren = surenler.get(anahtar);
      if (suren) return cevir(await suren);
      const simdi = saat();
      const gidisler = kisiGidisleri(gidisSayaci.get(kisiId) ?? [], simdi);
      if (kuyruktaki >= MALZEME_ARAMA_KUYRUK || kisiSiniriDolu(gidisler, simdi)) return { tur: 'mesgul', ileti: LOGO_MESGUL_ILETISI };
      gidisSayaci.set(kisiId, [...gidisler, simdi]);
      kuyruktaki += 1;
      const is = sira(git);
      surenler.set(anahtar, is);
      let r: OkumaSonucu<T[]>;
      try {
        r = await is;
      } finally {
        kuyruktaki -= 1;
        surenler.delete(anahtar);
      }
      const sonuc = cevir(r);
      if (sonuc.tur === 'tamam') {
        onbellek.delete(anahtar);
        onbellek.set(anahtar, { veri: sonuc.veri, zaman: saat() });
        for (const a of atilacakAnahtarlar([...onbellek.keys()])) onbellek.delete(a);
      }
      return sonuc;
    },
    kuyruk: () => kuyruktaki,
    sifirla: () => { onbellek.clear(); surenler.clear(); gidisSayaci.clear(); kuyruktaki = 0; },
  };
}
