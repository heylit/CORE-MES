import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FABRIKA_GENELI_ALAN_TURLERI, HARITA_ALAN_TURLERI } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import type { HaritaEslemeCevabi, HaritaOzetiCevabi, KoduDegisenKonum } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Tablo, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KONUM_ETIKETI } from './gorunum.ts';
import { hataMetni, useEsleyebilir, useStokKomutu } from './ortak.tsx';
import { KodDegisimPenceresi } from './Etiketler.tsx';

// Raf, göz ve zemin alanı Fabrika Haritası'nda tanımlanır (kart #686); stok ekranları oraya gönderir.
export function HaritaLinki({ metin = "Fabrika Haritası'nda düzenle" }: { metin?: string }) {
  return <Link to="/atolye"><Dugme tur="birincil" simge="layers">{metin}</Dugme></Link>;
}

// 4604: harita kaydı konumları kendiliğinden açar; bu düğme yalnız kayıttan önce kalmış ya da çakışması giderilmiş yerleri tamamlar.
export function HaritaEsleDugmesi() {
  const tanimlar = useEsleyebilir();
  const { bildir } = useBildirim();
  const [degisenler, setDegisenler] = useState<KoduDegisenKonum[]>([]);
  const { komut } = useStokKomutu(async () => {
    const c = await api.post<HaritaEslemeCevabi>('/stok/konumlar/haritadan-esle', {});
    if (c.atlanan.length > 0) bildir('bilgi', `Eşlenemeyen yer: ${c.atlanan.slice(0, 5).join(', ')}${c.atlanan.length > 5 ? ` ve ${c.atlanan.length - 5} tane daha` : ''}.`);
    if (c.koduDegisenler.length === 0) bildir('bilgi', 'Kodu değişen konum yok.');
    setDegisenler(c.koduDegisenler);
    return c;
  }, 'Eksik konumlar tamamlandı.');
  if (!tanimlar) return null;
  return (
    <>
      <Dugme simge="rotate" yukleniyor={komut.isPending} onClick={() => komut.mutate({})}>Eksik konumları tamamla</Dugme>
      {degisenler.length > 0 && <KodDegisimPenceresi degisenler={degisenler} kapat={() => setDegisenler([])} />}
    </>
  );
}

// 2884: hangi harita alanının konum olduğu eşlemenin kullandığı listelerden yazılır; elle sayılan liste kuraldan geri kalıyordu.
const etiketler = (turler: readonly (typeof HARITA_ALAN_TURLERI)[number][]): string => turler.map((t) => KONUM_ETIKETI[t].toLocaleLowerCase('tr-TR')).join(', ');
export const HARITA_BAGI_NOTU = `Her bölümün raf gözleri stok konumu olur; bölümün deposu arkada kendiliğinden açılır. Haritadaki şu alanlar da konum olur: ${etiketler(HARITA_ALAN_TURLERI)}. `
  + `Bölümün deposu açılmadan önce ${etiketler(FABRIKA_GENELI_ALAN_TURLERI)} ANA depoya bağlanır.`;

// Ayarlar'da eşleme özeti: bölümler, bağlı göz ve alan sayısı, eşlenmemiş harita yeri, haritada karşılığı olmayan açık konumlar.
// 4604: "Depo yap / Depodan çıkar" kalktı; bölümün deposu eşlemede kendiliğinden açılır, sütun yalnız depo kodunu gösterir.
export function HaritaOzeti() {
  const o = useQuery({ queryKey: [...anahtarlar.hepsi, 'harita-ozeti'], queryFn: () => api.get<HaritaOzetiCevabi>('/stok/harita-ozeti') });
  return (
    <Kart baslik="Fabrika Haritası eşlemesi">
      <div className="tc-stok-eylem tc-stok-eylem-sar"><HaritaEsleDugmesi /></div>
      {o.isError && <DurumKutusu durum="hata" mesaj={hataMetni(o.error)} yenile={() => void o.refetch()} />}
      {o.isPending && <DurumKutusu durum="yukleniyor" />}
      {o.data && (
        <>
          <Tablo etiket="Harita bölümleri" satirlar={o.data.bolumler} satirAnahtari={(b) => b.salonId}
            sutunlar={[
              { anahtar: 'kod', baslik: 'Bölüm', mono: true, hucre: (b) => b.kod },
              { anahtar: 'goz', baslik: 'Raf gözü', hizala: 'sag', hucre: (b) => b.gozSayisi },
              { anahtar: 'depo', baslik: 'Depo kodu', mono: true, hucre: (b) => b.depoKod ?? 'Açılıyor' },
            ]} />
          <p className="tc-stok-not">{HARITA_BAGI_NOTU} {o.data.bolum} bölüm, {o.data.goz} raf gözü ve {o.data.alan} alan bağlı.{o.data.eslenmemis + (o.data.deposuzYer ?? 0) > 0 ? ` Haritada stok konumu olmayan ${o.data.eslenmemis + (o.data.deposuzYer ?? 0)} yer var (kodu başka konumda ya da harita kaydından önce açılmış); "Eksik konumları tamamla" ile eklenir.` : ''}</p>
          {o.data.bagsizKonumlar.length > 0 && (
            <>
              <p className="tc-stok-not">Haritada karşılığı olmayan açık konumlar ({o.data.bagsizKonumlar.length}): bunları haritada çizin ya da stoğu taşıyıp kapatın.</p>
              <ul className="tc-stok-liste" aria-label="Haritada olmayan konumlar">
                {o.data.bagsizKonumlar.map((k) => <li key={k.id}><Link to={`/stok/konumlar/${k.id}`}>{k.kod}</Link> · {KONUM_ETIKETI[k.tur]}{k.satirSayisi ? ` · ${k.satirSayisi} kalem` : ''}</li>)}
              </ul>
            </>
          )}
        </>
      )}
    </Kart>
  );
}
