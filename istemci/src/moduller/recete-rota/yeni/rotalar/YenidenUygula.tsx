import { useState } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import type { TabloKatalogu } from './tabloCozum.ts';
import { TABLO_SUTUNLARI } from './tabloSutunlari.ts';
import type { RotaDuzeni } from './useRotaDuzeni.ts';
import { yenidenUygula } from './yenidenUygula.ts';

const sutunAdi = (a: string): string => TABLO_SUTUNLARI.find((x) => x.anahtar === a)?.baslik ?? a;
const metni = (h: Readonly<Record<string, string>>): string => Object.entries(h).map(([s, m]) => `${sutunAdi(s)} ${m === '' ? 'boş' : m}`).join(', ');

// Rota başka yerde değiştiği için kaydolmayan tablo yazıları: ne yazılacağı ve neyin yazılamayacağı önce görünür, kişi isterse güncel rotaya uygular.
export function YenidenUygula({ duzen, katalog, urunId }: { duzen: RotaDuzeni; katalog: TabloKatalogu; urunId: string }) {
  const [acik, setAcik] = useState(false);
  const yazilar = duzen.dusenYazilar(urunId);
  const s = yenidenUygula(katalog, urunId, { adimlar: duzen.tabloAdimlari(urunId), bekleyen: duzen.bekleyen(urunId) }, yazilar);
  const yazilacak = s.satirlar.filter((x) => x.neden === null);
  const kalan = s.satirlar.filter((x) => x.neden !== null);
  // Yalnız elle yazılacaklar kaldıysa liste kendiliğinden açıktır.
  const listeAcik = acik || yazilacak.length === 0;
  const kapali = !duzen.duzenlenebilir(urunId);
  const uygula = () => {
    if (!duzen.topluYaz([{ id: urunId, adimlar: s.adimlar, bekleyen: s.bekleyen, yazilar: s.yazilar }], 'Tabloya yeniden uygulandı').yazildi) return;
    // Yazılamayanlar listede durur: kişi onları elle yazana ya da bırakana dek kaybolmaz.
    duzen.dusenleriBirak(urunId, kalan.length === 0 ? [] : yazilar.filter((_, i) => s.satirlar[i]?.neden !== null));
  };
  const kod = duzen.h.malzeme.get(urunId)?.code ?? '';
  return (
    <section className="tc-rr1-warnbox tc-rr1-warnbox-hata tc-rr1-rt-dusen" role="alert" aria-label={`${kod}: kaydolmayan yazılar`}>
      <Simge ad="alert" boyut="k" />
      <div className="tc-rr1-uy-metin">
        <b>{kod} başka yerde değişti; tabloya yazdığın {s.satirlar.length} satır kaydolmadı.</b>{' '}
        {yazilacak.length > 0 ? `${String(yazilacak.length)} satır güncel rotaya yeniden yazılabilir.` : 'Hiçbiri güncel rotaya kendiliğinden yazılamıyor.'}{kalan.length > 0 && yazilacak.length > 0 ? ` ${String(kalan.length)} satırın yeri belli değil.` : ''}
        {listeAcik && (
          <ul className="tc-rr1-liste">
            {yazilacak.map((x, i) => <li key={`y${String(i)}`}><b>{x.baslik}</b>: {metni(x.hucreler)}</li>)}
            {kalan.map((x, i) => <li key={`k${String(i)}`} className="tc-rr1-hata"><b>{x.baslik}</b>: {metni(x.hucreler)} (yazılmaz: {x.neden})</li>)}
          </ul>
        )}
        <span className="tc-rr1-uy-eylem">
          {yazilacak.length > 0 && <Dugme tur="ikincil" simge={acik ? 'chev-down' : 'chev-right'} aria-expanded={acik} onClick={() => { setAcik(!acik); }}>{acik ? 'Gizle' : 'Ne yazılacak?'}</Dugme>}
          {yazilacak.length > 0 && <Dugme tur="birincil" simge="rotate" disabled={kapali || duzen.mesgul} title={kapali ? duzen.kilitNedeni(urunId) ?? undefined : undefined} onClick={uygula}>Yeniden uygula</Dugme>}
          <Dugme tur="ikincil" simge="x" onClick={() => { duzen.dusenleriBirak(urunId); }}>Bırak</Dugme>
        </span>
      </div>
    </section>
  );
}
