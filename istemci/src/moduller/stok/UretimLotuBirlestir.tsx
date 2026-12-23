import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { UretimLotuBirlesmeCevabi, UretimLotuBirlestirCevabi, UretimLotuBirlestirGovdesi, UretimLotuSoyuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Dugme, Pencere, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';
import { malzemeKartiAdresi, useKartDurumu } from './teslim-etiketi.tsx';

// 4620 D6: elle birleştirme penceresi (Stok Merkezi > Üretim lotları). Aynı emrin, aynı malzeme lotundan (döküm), aynı yerde, aynı
// son operasyon ve kalitedeki lotları yeni harfli tek lota toplar; eski kartlar "birleşti" olur. Koşul tutmazsa neden yazılır, Birleştir
// kapalıdır. Kayıttan sonra yeni lotun malzeme kartı bu cihazın yazıcısına gider; yazıcı yoksa Basılacaklar'da bekler.
type SeciliLot = UretimLotuBirlesmeCevabi['lotlar'][number];
const YOK = '—';
const LOT_SUTUNLARI: readonly Sutun<SeciliLot>[] = [
  { anahtar: 'lot', baslik: 'Üretim lotu', mono: true, kirilmaz: true, hucre: (l) => l.lotNo },
  { anahtar: 'yer', baslik: 'Yer', mono: true, kartta: true, hucre: (l) => l.konumKod ?? YOK },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kartta: true, hucre: (l) => miktarMetni(l.miktar) },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', mono: true, kartta: true, hucre: (l) => (l.adet === null ? YOK : l.adet) },
];
// Arayüz D6 notu 3: miktar birimiyle; adet bilinmiyorsa söylenir (satırlarda "—" iken toplamda sayı uydurulmaz).
export const birlesmeOzeti = (v: Pick<UretimLotuBirlesmeCevabi, 'miktar' | 'birim' | 'adet'>): string =>
  `${miktarMetni(v.miktar)}${v.birim === null ? '' : ` ${v.birim}`} · ${v.adet === null ? 'adet bilinmiyor' : `${String(v.adet)} adet`}`;
export function UretimLotuBirlestirPenceresi({ lotIdler, kapat, birlesti }: { lotIdler: readonly number[]; kapat: () => void; birlesti?: () => void }) {
  const idler = lotIdler.join(',');
  const q = useQuery({ queryKey: [...anahtarlar.hepsi, 'uretim-lotu-birlesme', idler], queryFn: () => api.get<UretimLotuBirlesmeCevabi>(`/stok/uretim-lotlari/birlestirme?idler=${idler}`) });
  const [sonuc, setSonuc] = useState<(UretimLotuBirlestirCevabi & { toplam: string }) | null>(null);
  const git = useNavigate();
  const merkez = useIslem('sayfa.etiket-merkezi');
  const kart = useKartDurumu();
  const birlestir = useStokKomutu((g: UretimLotuBirlestirGovdesi) => korumaliPost<UretimLotuBirlestirCevabi>('/stok/uretim-lotlari/birlestir', g).then((c) => {
    // Adet kg gibi birimde bilinmeyebilir; o zaman birleşen miktar yazılır. Kayıttan sonra ön izleme yeniden okunur, toplam şimdi saklanır.
    setSonuc({ ...c, toplam: c.yeni.adet === null ? `${miktarMetni(v!.miktar)}${v!.birim === null ? '' : ` ${v!.birim}`}` : `${String(c.yeni.adet)} adet` });
    birlesti?.();
    kart.bas([c.yeni.id]);
    return c;
  }), 'Lotlar birleşti.');
  const v = q.data;
  return (
    <Pencere acik kapat={kapat} baslik="Lotları birleştir" tur="yan"
      alt={sonuc ? <Dugme onClick={kapat}>Kapat</Dugme> : (
        <>
          <Dugme tur="birincil" simge="check" disabled={v === undefined || v.engel !== null || birlestir.komut.isPending}
            onClick={() => birlestir.komut.mutate({ lotIdler: [...lotIdler] })}>Birleştir</Dugme>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
        </>
      )}>
      {v === undefined ? <DurumKutusu durum={q.isError ? 'hata' : 'yukleniyor'} hata={q.error} yenile={() => void q.refetch()} /> : sonuc ? (
        <div className="tc-ulot-bol">
          <p role="status">{`${sonuc.yeni.lotNo} doğdu (${sonuc.toplam}); ${sonuc.birlesenler.join(', ')} birleşti. Eski kartların yerine yeni kartı takın.`}</p>
          <p role="status">{kart.metin('Kart')}</p>
          {merkez && (
            <div className="tc-ulot-bol-kartlar">
              <Dugme simge="printer" onClick={() => { void git(malzemeKartiAdresi([sonuc.yeni.id])); }}>{`${sonuc.yeni.lotNo} kartı`}</Dugme>
            </div>
          )}
        </div>
      ) : (
        <div className="tc-ulot-bol">
          {/* Sonuç ya da engel tablonun üstünde: dar ekranda lot kartları uzar, altta kalan satır düğme çubuğunun arkasına düşüyordu. */}
          {v.engel !== null ? <p className="tc-stok-uyari" role="alert">{v.engel}</p> : (
            <p role="status">{`${v.sonrakiNo ?? 'Yeni lot'} olur: ${birlesmeOzeti(v)}, yeni kart. Seçilen kartlar "birleşti" olur.`}</p>
          )}
          <Tablo etiket="Birleşecek lotlar" sutunlar={LOT_SUTUNLARI} satirlar={v.lotlar} satirAnahtari={(l) => l.id} bosMesaj="Lot seçilmedi" />
        </div>
      )}
      {birlestir.onayPenceresi}
    </Pencere>
  );
}

// 4620 D6: lotun soyu (Üretim lotları satırı açılınca): geldiği ve doğurduğu lotlar.
const SOY_TURU: Record<UretimLotuSoyuCevabi['satirlar'][number]['tur'], string> = {
  bolme: 'Bölme', birlesme: 'Birleşme', karantina: 'Kaliteye ayrıldı', hurda: 'Hurda', rework: 'Rework', tuketim: 'Tüketim', devir: 'Devir',
};
type SoySatiri = UretimLotuSoyuCevabi['satirlar'][number];
const SOY_SUTUNLARI: readonly Sutun<SoySatiri>[] = [
  { anahtar: 'yon', baslik: 'Bağ', kartta: true, hucre: (s) => (s.yon === 'ust' ? 'Geldiği lot' : 'Doğan lot') },
  { anahtar: 'lot', baslik: 'Üretim lotu', mono: true, kirilmaz: true, hucre: (s) => s.lotNo ?? YOK },
  { anahtar: 'tur', baslik: 'İşlem', kartta: true, hucre: (s) => SOY_TURU[s.tur] },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kartta: true, hucre: (s) => miktarMetni(s.miktar) },
  { anahtar: 'kisi', baslik: 'Kişi', kartta: true, hucre: (s) => s.kisiAd ?? YOK },
  { anahtar: 'zaman', baslik: 'Zaman', mono: true, hucre: (s) => zamanMetni(s.zaman) },
];
export function UretimLotuSoyu({ lotId }: { lotId: number }) {
  const q = useQuery({ queryKey: [...anahtarlar.hepsi, 'uretim-lotu-soyu', lotId], queryFn: () => api.get<UretimLotuSoyuCevabi>(`/stok/uretim-lotlari/${String(lotId)}/soy`) });
  const v = q.data;
  if (v === undefined) return <DurumKutusu durum={q.isError ? 'hata' : 'yukleniyor'} hata={q.error} yenile={() => void q.refetch()} />;
  // 4771: başka emre devirde de eski lot "birleşti" kaydını taşır; soyda devraldığı lota 'devir' satırı varsa öyle yazılır.
  const devredildi = v.birlestigi !== null && v.satirlar.some((x) => x.yon === 'alt' && x.tur === 'devir' && x.lotId === v.birlestigi?.id);
  return (
    <div className="tc-ulot-soy">
      {v.birlestigi !== null && <p className="tc-stok-not">{`${v.lotNo}, ${v.birlestigi.lotNo ?? 'başka lot'} lotuna ${devredildi ? 'devredildi' : 'birleşti'}; kartı okutulunca o lot açılır.`}</p>}
      <Tablo etiket={`${v.lotNo} soyu`} sutunlar={SOY_SUTUNLARI} satirlar={v.satirlar} satirAnahtari={(s) => `${s.yon}-${String(s.lotId)}-${s.tur}`} bosMesaj="Bu lot bölünmedi, birleşmedi" />
    </div>
  );
}
