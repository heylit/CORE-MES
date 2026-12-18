import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FABRIKA_GENELI_ALAN_TURLERI, HARITA_ALAN_TURLERI } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import type { BolumDeposuGovdesi, HaritaEslemeCevabi, HaritaOzetiCevabi, KoduDegisenKonum, TopluBolumDeposuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Tablo, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KONUM_ETIKETI } from './gorunum.ts';
import { hataMetni, korumaliPost, useEsleyebilir, useIslem, useStokKomutu } from './ortak.tsx';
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

// 2902: deposu olmayan bütün bölümleri tek komutta depo yapar ve eşler; sonuç sayılarla söylenir. Deposuz bölüm yoksa görünmez.
export function TopluDepoDugmesi({ deposuz }: { deposuz: number }) {
  const tanimlar = useIslem('stok.harita-yaz');
  const { bildir } = useBildirim();
  const [degisenler, setDegisenler] = useState<KoduDegisenKonum[]>([]);
  const { komut } = useStokKomutu(async () => {
    const c = await korumaliPost<TopluBolumDeposuCevabi>('/stok/harita-bolumleri/toplu-depo', {});
    const pasif = c.atlananPasifDepolar.length > 0
      ? ` Depodan çıkarılmış ${c.atlananPasifDepolar.length} bölüm açılmadı (${c.atlananPasifDepolar.slice(0, 5).join(', ')}); gerekirse tek tek "Depo yap".` : '';
    bildir('bilgi', `${c.acilanDepo} bölüm depo oldu, ${c.eklenen} konum eklendi${c.atlanan.length > 0 ? `, ${c.atlanan.length} yer atlandı: ${c.atlanan.slice(0, 5).join(', ')}` : ''}.${pasif}`);
    setDegisenler(c.koduDegisenler);
    return c;
  }, 'Bütün bölümler stok deposu.');
  if (!tanimlar || deposuz === 0) return null;
  return (
    <>
      <Dugme simge="layers" yukleniyor={komut.isPending} onClick={() => komut.mutate({})}>Bütün bölümleri depo yap</Dugme>
      {degisenler.length > 0 && <KodDegisimPenceresi degisenler={degisenler} kapat={() => setDegisenler([])} />}
    </>
  );
}

// 2884: hangi harita alanının konum olduğu eşlemenin kullandığı listelerden yazılır; elle sayılan liste kuraldan geri kalıyordu.
const etiketler = (turler: readonly (typeof HARITA_ALAN_TURLERI)[number][]): string => turler.map((t) => KONUM_ETIKETI[t].toLocaleLowerCase('tr-TR')).join(', ');
export const HARITA_BAGI_NOTU = `Yalnız stok deposu olan bölümün raf gözleri stok konumu olur. Haritadaki şu alanlar da konum olur: ${etiketler(HARITA_ALAN_TURLERI)}. `
  + `Bölümü stok deposu değilse ${etiketler(FABRIKA_GENELI_ALAN_TURLERI)} ANA depoya bağlanır; öbürleri konum olmaz.`;

// Ayarlar'da eşleme özeti: hangi bölüm stok deposu (yalnız onun gözleri konum olur), bağlı göz ve alan sayısı, eşlenmemiş harita
// yeri, haritada karşılığı olmayan açık konumlar.
export function HaritaOzeti() {
  const tanimlar = useIslem('stok.harita-yaz');
  const o = useQuery({ queryKey: [...anahtarlar.hepsi, 'harita-ozeti'], queryFn: () => api.get<HaritaOzetiCevabi>('/stok/harita-ozeti') });
  const [secili, setSecili] = useState<number | null>(null);
  const { komut } = useStokKomutu(({ salonId, ...g }: BolumDeposuGovdesi & { salonId: number }) => api.post<HaritaOzetiCevabi>(`/stok/harita-bolumleri/${salonId}/depo`, g), 'Bölüm güncellendi.', () => setSecili(null));
  return (
    // Düğmeler kart başında değil gövdededir: iki uzun düğme dar ekranda başlığın yanına sığmaz, sayfa yana taşardı.
    <Kart baslik="Fabrika Haritası eşlemesi">
      <div className="tc-stok-eylem tc-stok-eylem-sar"><TopluDepoDugmesi deposuz={o.data?.deposuzYer ?? 0} /><HaritaEsleDugmesi /></div>
      {o.isError && <DurumKutusu durum="hata" mesaj={hataMetni(o.error)} yenile={() => void o.refetch()} />}
      {o.isPending && <DurumKutusu durum="yukleniyor" />}
      {o.data && (
        <>
          <Tablo etiket="Harita bölümleri" satirlar={o.data.bolumler} satirAnahtari={(b) => b.salonId}
            sutunlar={[
              { anahtar: 'kod', baslik: 'Bölüm', mono: true, hucre: (b) => b.kod },
              { anahtar: 'goz', baslik: 'Raf gözü', hizala: 'sag', hucre: (b) => b.gozSayisi },
              { anahtar: 'depo', baslik: 'Stok deposu', hucre: (b) => b.depoKod ?? 'Değil' },
              ...(tanimlar ? [{ anahtar: 'eylem', baslik: '', hucre: (b: HaritaOzetiCevabi['bolumler'][number]) => (
                <Dugme simge={b.depoKod ? 'minus' : 'plus'} yukleniyor={komut.isPending && secili === b.salonId} aria-label={`${b.depoKod ? 'Depodan çıkar' : 'Depo yap'}: ${b.kod}`}
                  onClick={() => { setSecili(b.salonId); komut.mutate({ salonId: b.salonId, depo: b.depoKod === null }); }}>{b.depoKod ? 'Depodan çıkar' : 'Depo yap'}</Dugme>
              ) }] : []),
            ]} />
          <p className="tc-stok-not">{HARITA_BAGI_NOTU} {o.data.bolum} bölüm, {o.data.goz} raf gözü ve {o.data.alan} alan bağlı.{o.data.eslenmemis > 0 ? ` Haritada stok konumu olmayan ${o.data.eslenmemis} yer var (kodu başka konumda ya da harita kaydından önce açılmış); "Eksik konumları tamamla" ile eklenir.` : ''}{(o.data.deposuzYer ?? 0) > 0 ? ` Depo olmayan bölümlerde ${o.data.deposuzYer} yer stok konumu değil; "Bütün bölümleri depo yap" ile eklenir.` : ''}</p>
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
