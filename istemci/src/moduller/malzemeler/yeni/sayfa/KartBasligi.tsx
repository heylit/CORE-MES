import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, Kopyala, LogoRozeti, Menu, useLogoRozetleri, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { useTelefon } from '../../../../ortak/arayuz/telefon.ts';
import { KucukResimKutusu, useKucukResimler } from '../../../cizimler/disari.ts';
import { basilanOkuAl, okaBasildi, type KartKomsulari, type OkYonu } from '../katalog/donus.ts';
import { kategoriAdi, musteriKodu, resimNo, resimRevizyonu, turAdi, turOf } from '../katalog/kategori.ts';
import { OnayRozeti } from '../katalog/paneller.tsx';
import * as K from '../kurallar/index.ts';
import { kartKesiti } from '../olcu-modeli/OlcuModeli.tsx';
import type { KartKaydi } from '../tipler.ts';
import type { KartGorunumu } from './kart-gorunumu.ts';

function Oklar({ komsu, git }: { komsu: KartKomsulari; git: (kimlik: string) => void }) {
  const kutu = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const yon = basilanOkuAl();
    if (yon === null) return;
    // Uçtaki kartta basılan ok kapalıdır; odak öteki okta kalır.
    const bul = (y: OkYonu) => kutu.current?.querySelector<HTMLButtonElement>(`[data-yon="${y}"]:not(:disabled)`);
    (bul(yon) ?? bul(yon === 'onceki' ? 'sonraki' : 'onceki'))?.focus({ preventScroll: true });
  }, []);
  const ok = (yon: OkYonu, hedef: string | null, ad: string) => (
    <Dugme
      simge={yon === 'onceki' ? 'chev-left' : 'chev-right'} aria-label={ad} title={ad} data-yon={yon} disabled={hedef === null}
      onClick={() => { if (hedef !== null) { okaBasildi(yon); git(hedef); } }}
    />
  );
  return (
    <span className="tc-ms-oklar" ref={kutu}>
      {ok('onceki', komsu.onceki, 'Önceki kart')}
      <span>{`${komsu.sira.toLocaleString('tr-TR')} / ${komsu.toplam.toLocaleString('tr-TR')}`}</span>
      {ok('sonraki', komsu.sonraki, 'Sonraki kart')}
    </span>
  );
}

// Hammaddede ölçülü kesit, üretilen parçada küçük resim; ikisi de yoksa çizim alanı açılmaz.
function useCizim(x: KartKaydi, b: K.KuralBaglami, g: KartGorunumu): ReactNode {
  const resim = useKucukResimler('malzemeler', g.uretilen ? [g.no] : []).get(g.no);
  if (x.tur === 'hammadde') return kartKesiti(x, b);
  return resim ? <Link to={g.yol('dosyalar')} aria-label="Çizimi aç"><KucukResimKutusu resim={resim} ad={resimNo(x) ?? g.kod} boy="buyuk" /></Link> : null;
}

// Malzemenin tek başlığı: çizimi, adı, kimliği, işlemleri, sayıları ve sekmeleri aynı kartta.
export function KartBasligi({ x, b, g, komsu, kartaGit, duzenle, eylemler, sayilar, sekmeler }: {
  x: KartKaydi; b: K.KuralBaglami; g: KartGorunumu; komsu: KartKomsulari | null; kartaGit: (kimlik: string) => void;
  duzenle: (() => void) | null; eylemler: readonly MenuOgesi[]; sayilar: ReactNode; sekmeler: ReactNode;
}) {
  const telefon = useTelefon();
  const logo = useLogoRozetleri('malzeme', [g.no]);
  const cizim = useCizim(x, b, g);
  const ad = x.com.ad || x.com.kod || 'Malzeme';
  // Telefonda satıra yalnız ad, Düzenle ve menü sığar; oklar menüdedir.
  const okEylemi = (yon: OkYonu, hedef: string | null | undefined): MenuOgesi[] => (telefon && hedef ? [{
    anahtar: yon, baslik: yon === 'onceki' ? 'Önceki kart' : 'Sonraki kart', simge: yon === 'onceki' ? 'chev-left' : 'chev-right', sec: () => { kartaGit(hedef); },
  }] : []);
  // Üretilen parçanın adı resmini söylemez; hammaddede ad zaten kalite ve ölçüdür.
  const resim = g.uretilen ? ([['Resim no', resimNo(x)], ['Revizyon', resimRevizyonu(x)], ['Müşteri no', musteriKodu(x)]] as const).filter(([, v]) => v !== null) : [];
  return (
    <header className="tc-ms-bant">
      <div className="tc-ms-bas" data-cizim={cizim ? '' : undefined}>
        {cizim && <div className="tc-ms-kagit">{cizim}</div>}
        <div className="tc-ms-ad">
          <h2>{ad}</h2>
          <div className="tc-ms-eylem">
            {duzenle && <Dugme tur="birincil" simge="edit" {...(telefon ? { 'aria-label': 'Düzenle', title: 'Düzenle' } : {})} onClick={duzenle}>{telefon ? null : 'Düzenle'}</Dugme>}
            <Menu etiket={`${ad}: diğer işlemler`} ogeler={[...okEylemi('onceki', komsu?.onceki), ...okEylemi('sonraki', komsu?.sonraki), ...eylemler]} ipucu="Diğer işlemler" />
          </div>
        </div>
        <div className="tc-ms-kimlik">
          <div>
            <p className="tc-ms-kod">
              <span className="tc-ms-mono">{x.com.kod}</span>{x.com.kod && <Kopyala metin={x.com.kod} etiket="Stok kodunu kopyala" />}
              <span>{[turAdi(turOf(x), b), kategoriAdi(x, b)].filter(Boolean).join(', ')}</span>
              {K.onayDurum(x, b) === 'aktif' && <OnayRozeti x={x} b={b} />}
              <LogoRozeti bilgi={logo.durum(g.no)} hata={logo.hata} baslik />
            </p>
            {resim.length > 0 && <dl className="tc-ms-resim" aria-label="Teknik resim">{resim.map(([a, v]) => <div key={a}><dt>{a}</dt><dd className="tc-ms-mono">{v}</dd></div>)}</dl>}
          </div>
          {komsu && !telefon && <Oklar komsu={komsu} git={kartaGit} />}
        </div>
        {sayilar}
      </div>
      {sekmeler}
    </header>
  );
}
