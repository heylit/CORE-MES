// İşlere göre olması gereken stok (5202): gece her işin sayımlarından hesaplanan stok ile iş adına yazılmış stok. Yalnız gösterir; düzeltme düğmesi
// bilerek yoktur, çünkü doğru stok yanlış bir satıra bakılarak bozulabilir.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { IsStokFarki, IsStokKarsilastirmasi, IsStokNedeni } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Rozet, type Sutun } from '../../ortak/arayuz/index.ts';
import { miktarMetni, zamanMetni } from './gorunum.ts';
import { useStatuAdi } from './statu.ts';
import { StokIzgarasi } from './StokIzgarasi.tsx';
import './stok.css';

const NEDEN_METNI: Readonly<Record<IsStokNedeni, string>> = {
  malzemesiz: 'Emrin ürün kartı yok',
  girdisiz: 'Rotada malzeme tanımlı değil',
  'alt-parca': 'Alt parçalı iş',
  carpanli: 'Bir mamulde birden çok parçası olan kol',
  'sinirli-sayim': 'Sayımın bir bölümü stoğa yazılmamış',
  'fason-red': 'Fasondan reddedilmiş parça dönmüş',
  'adim-yok': 'Sayılan adım rotada bulunamadı',
  'atlanan-adim': 'Aradaki bir adım sayılmamış',
  'malzeme-degisti': 'Rotada olmayan malzeme kullanılmış',
  'taninmayan-hareket': 'Elle yapılmış stok işlemi var',
  hata: 'Hesap tamamlanamadı',
};
const mutlak = (m: string): string => miktarMetni(m.replace('-', ''));
// Artı fark her hâlde stokta olması gerekenden fazla olduğunu söyler: hammaddede eksik düşülmüş, parçada fazla yazılmıştır.
const farkMetni = (f: IsStokFarki): string => `${mutlak(f.fark)} ${Number(f.fark) > 0 ? 'fazla' : 'eksik'}`;
const YER_EKI: Readonly<Record<IsStokFarki['yer'], string>> = { girdi: 'kullanılan', hal: 'bekleyen', urun: 'biten' };
// Hammadde stoktan çıkar: net hareketi eksidir, kullanılan miktar olarak okunur.
const netMetni = (f: IsStokFarki, net: string): string => { const n = f.yer === 'girdi' ? -Number(net) : Number(net); return `${n < 0 ? '-' : ''}${mutlak(net)} ${YER_EKI[f.yer]}`; };
const malzemeAdi = (f: IsStokFarki): string => f.malzemeAd ?? `Kart ${String(f.malzemeId)}`;

export function IsStokFarklari({ isler }: { isler: IsStokKarsilastirmasi }) {
  const statuAdi = useStatuAdi();
  const [hepsi, setHepsi] = useState(false);
  // İş kutusundan gelen doğrudan bu bölüme iner; üstteki kartın "Fark yok" yazısı bu farkların cevabı değildir.
  const kok = useRef<HTMLDivElement>(null), { hash } = useLocation();
  useEffect(() => { if (hash === '#is-stok-farklari') kok.current?.scrollIntoView?.({ block: 'start' }); }, [hash]);
  const bekleyen = isler.farklar.filter((f) => !f.sonradanSayildi);
  const sayilan = isler.farklar.length - bekleyen.length;
  const yer = (f: IsStokFarki): string => (f.yer === 'hal' ? statuAdi(f.statuId) : f.yer === 'urun' ? 'Biten parça' : 'Hammadde');
  const sutunlar: Sutun<IsStokFarki>[] = [
    { anahtar: 'is', baslik: 'İş', sabit: 'sol', mono: true, kartta: true, hucre: (f) => <Link to={`/uretim-emirleri/${String(f.emirId)}`}>{f.emirNo}</Link>, csv: (f) => f.emirNo },
    {
      anahtar: 'malzeme', baslik: 'Malzeme', kes: true, kartta: true, csv: (f) => [f.malzemeKod, malzemeAdi(f)].filter(Boolean).join(' '),
      hucre: (f) => <div><Link to={`/stok/malzemeler/${String(f.malzemeId)}`}>{malzemeAdi(f)}</Link>{f.malzemeKod !== null && <small className="tc-stok-karsi-alt tc-stok-mono">{f.malzemeKod}</small>}</div>,
    },
    { anahtar: 'yer', baslik: 'Hâli', kartta: true, csv: yer, hucre: (f) => <div>{yer(f)}{f.sonradanSayildi && <small className="tc-stok-karsi-alt">Sonradan sayılmış</small>}</div> },
    { anahtar: 'fark', baslik: 'Stokta', hizala: 'sag', kartta: true, siraDegeri: (f) => Math.abs(Number(f.fark)), csv: (f) => f.fark, hucre: (f) => <strong className="tc-stok-karsi-fark">{farkMetni(f)}</strong> },
    { anahtar: 'gereken', baslik: 'Olması gereken', hizala: 'sag', kartta: true, siraDegeri: (f) => Number(f.gereken), csv: (f) => f.gereken, hucre: (f) => netMetni(f, f.gereken) },
    { anahtar: 'yazilan', baslik: 'Stoğa yazılan', hizala: 'sag', kartta: true, siraDegeri: (f) => Number(f.yazilan), csv: (f) => f.yazilan, hucre: (f) => netMetni(f, f.yazilan) },
    { anahtar: 'birim', baslik: 'Birim', kartta: true, hucre: (f) => f.birim ?? '—' },
  ];
  if (isler.zaman === null) return <div ref={kok}><Kart baslik="İşlere göre olması gereken stok"><DurumKutusu durum="bos" mesaj="Henüz hesaplanmadı. Her gece 02:00'den sonra hesaplanır." /></Kart></div>;
  const nedenler = [...new Set(isler.hesaplanamayanlar.map((h) => h.neden))];
  return (
    <div ref={kok}><Kart baslik={`İşlere göre olması gereken stok · ${zamanMetni(isler.zaman)}`}>
      {!isler.guncel && <Rozet ton="uyari">Son gecenin hesabı yapılamadı, liste eski</Rozet>}
      <p className="tc-stok-not tc-stok-karsi-aciklama">
        {isler.bakilan} işe bakıldı{isler.hesaplanamayanSayisi > 0 ? `, ${String(isler.hesaplanamayanSayisi)} iş hesaplanamadı` : ''}.
        Önce sayın, sonra düzeltin: fark, sayımın yanlış işe girilmesinden de gelebilir.
      </p>
      {isler.farkSayisi > isler.farklar.length && <p className="tc-stok-not" role="note">Toplam {isler.farkSayisi} farkın ilk {isler.farklar.length} satırı gösteriliyor.</p>}
      <StokIzgarasi
        anahtar="stok:is-stok-farklari" etiket="İşlere göre stok farkları" sutunlar={sutunlar} satirlar={hepsi ? isler.farklar : bekleyen}
        satirAnahtari={(f) => `${String(f.emirId)}-${String(f.malzemeId)}-${String(f.statuId ?? 0)}`} kip="kayit"
        bosMesaj={isler.bakilan === isler.hesaplanamayanSayisi ? 'Hesaplanabilen iş yok.' : sayilan > 0 ? 'Düzeltilecek fark yok; sonradan sayılanlar gizli.' : 'Hesaplanan işlerde fark yok.'}
        gorunumler={{
          hazir: [{ ad: 'Düzeltilecek', deger: false, etkin: !hepsi, sayi: bekleyen.length }, { ad: 'Sonradan sayılanlarla', deger: true, etkin: hepsi, sayi: isler.farklar.length }],
          simdiki: () => hepsi, uygula: (d) => { setHepsi(d === true); },
        }}
      />
      {isler.hesaplanamayanlar.length > 0 && (
        <details className="tc-stok-kart-ayrinti tc-stok-is-hesapsiz">
          <summary>Hesaplanamayan {isler.hesaplanamayanSayisi} iş</summary>
          <div className="tc-stok-kart-ayrinti-ic">
            <p className="tc-stok-not">Bu işlerde fark olup olmadığı bilinmiyor.</p>
            {nedenler.map((n) => (
              <p key={n} className="tc-stok-is-neden">
                {NEDEN_METNI[n]}: {isler.hesaplanamayanlar.filter((h) => h.neden === n).map((h, i) => <span key={h.emirId}>{i > 0 && ', '}<Link to={`/uretim-emirleri/${String(h.emirId)}`}>{h.emirNo}</Link></span>)}
              </p>
            ))}
          </div>
        </details>
      )}
    </Kart></div>
  );
}
