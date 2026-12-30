import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { etiketMerkeziAdresi, type KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { Dugme, OnayPenceresi, Rozet, useBildirim } from '../../../ortak/arayuz/index.ts';
import { Simge } from '../../../ortak/arayuz/Simge.tsx';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { basilmadiMetni, useDogrudanBasim, type BasimSonucu } from '../../etiket-merkezi/disari.ts';

// Kalite tablolarının etiket düğmesi: bu cihazın yazıcısına doğrudan basar; yazıcı seçili değilse Etiket Merkezi kayıt seçili açılır.
// `basildi`: etiketi az önce kendiliğinden basıldı; ikinci kâğıt çıkmasın diye düğme geri planda durur.
// Etiket Merkezi sayfasını açamayan kişi düğmeyi görmez. Bağlantı düğme gibi çizilir (düğme sınıfları); içinde düğme öğesi yoktur.
export function EtiketSimgesi({ tur, id, ad: kayit, ikon = false, basildi = false }: { tur: KararEtiketi['tur'] | 'lot'; id: number | readonly number[]; ad: string; ikon?: boolean; basildi?: boolean }) {
  const izinli = (useOturum().data?.islemler ?? []).includes('sayfa.etiket-merkezi');
  const idler = typeof id === 'number' ? [id] : [...id];
  const { yazici, bas, basiyor } = useDogrudanBasim(tur);
  // Aynı anda gelen iki dokunuş, düğme kapanmadan ikisi de basılmış sayılır.
  const suruyor = useRef(false);
  if (!izinli) return null;
  const ad = `${kayit} etiketini ${basildi ? 'yeniden ' : ''}bas`, geride = ikon || basildi, yazi = ikon ? null : basildi ? 'Yeniden bas' : 'Etiketi bas';
  if (yazici !== null) {
    return (
      <Dugme tur={geride ? 'ikincil' : 'birincil'} simge="printer" yukleniyor={basiyor} aria-label={ad} title={`${ad} · ${yazici.yaziciAd}`}
        className={ikon ? 'tc-km-gkk-ikon-dugme' : undefined}
        onClick={(e) => { e.stopPropagation(); if (suruyor.current) return; suruyor.current = true; bas(idler, () => { suruyor.current = false; }); }}>{yazi}</Dugme>
    );
  }
  return (
    <Link
      to={etiketMerkeziAdresi(tur, idler)} aria-label={ad} title={ad} onClick={(e) => { e.stopPropagation(); }}
      className={`tc-dugme tc-dugme-${geride ? 'ikincil' : 'birincil'} tc-dugme-normal tc-km-gkk-etiket-dugme${ikon ? ' tc-km-gkk-ikon-dugme' : ''}`}
    >
      <Simge ad="printer" />{yazi}
    </Link>
  );
}

// Sonuç satırındaki düğme başka sayfaya götürürken açık işte yazılanı sorar; satır bu bağlamla verir.
export const SatirdanGit = createContext<((yol: string) => void) | null>(null);

type Basim = ReturnType<typeof useDogrudanBasim>;
// Aynı türün etiketleri tek baskıda gider. `sonuc` yazıcının son cevabıdır; null: bu cihazdan basılamıyor.
interface Baski { tur: KararEtiketi['tur']; idler: number[]; ad: string; basim: Basim; sonuc: Promise<BasimSonucu> | null }

const adlar = (e: readonly KararEtiketi[]): string => [...new Set(e.map((x) => x.ad))].join(', ');
const basilamaz = (b: Baski): string => `Etiket Basılacaklar'da (${b.basim.eksik === 'yetki' ? 'basma izni yok' : 'yazıcı seçili değil'}): ${b.ad}`;
// Teslim etiketi parçayla gider, eskisinin yerini almaz: kabul edilen parçadan hatalı etiketi sökülür.
const basildi = (b: Baski): string => (b.tur === 'teslim' ? `Teslim etiketi basıldı: ${b.ad}` : `Etiket basıldı, eskisinin üstüne yapıştırın: ${b.ad}`);
const basilmadi = (b: Baski, s: BasimSonucu): string => basilmadiMetni(`${b.tur === 'teslim' ? 'Teslim etiketi' : 'Etiket'} (${b.ad})`, s, false);

// Bir satırın bütün etiketleri: tür başına tek düğme.
export function EtiketSimgeleri({ etiketler }: { etiketler: readonly KararEtiketi[] }) {
  return [...new Set(etiketler.map((e) => e.tur))].map((tur) => { const kendi = etiketler.filter((e) => e.tur === tur); return <EtiketSimgesi key={tur} tur={tur} id={kendi.map((e) => e.id)} ad={adlar(kendi)} ikon />; });
}

// 5678: karar yazılınca parçanın yeni etiketi kendiliğinden basılır. Baskı kararın cevabında bir kez başlar ve bileşenden bağımsız yürür:
// panel sıradaki işe geçse, kapansa ya da yeniden çizilse de ikinci kez basılmaz. Yazıcının cevabı kararı geri almaz.
// Basma izni olmayana kararın etiketi yalnız `izinsizeDe` istenince söylenir: parça bölününce etiketin bekletilmemesi gerekir.
export function useKararEtiketi(): { panele: (e: readonly KararEtiketi[] | undefined, izinsizeDe?: boolean) => { dugme?: ReactNode }; bildirimle: (e: readonly KararEtiketi[] | undefined, basilinca?: () => void) => void } {
  const basimlar: Record<KararEtiketi['tur'], Basim> = {
    'hatali-parca': useDogrudanBasim('hatali-parca', { sessiz: true }), 'kalite-durum': useDogrudanBasim('kalite-durum', { sessiz: true }), teslim: useDogrudanBasim('teslim', { sessiz: true }),
  };
  const { bildir } = useBildirim();
  const basla = (etiketler: readonly KararEtiketi[]): Baski[] => [...new Set(etiketler.map((e) => e.tur))].map((tur) => {
    const kendi = etiketler.filter((e) => e.tur === tur), idler = kendi.map((e) => e.id), basim = basimlar[tur];
    return { tur, idler, ad: adlar(kendi), basim, sonuc: basim.yazici === null ? null : basim.gonder(idler) };
  });
  const izle = async (b: Baski, basilinca?: () => void): Promise<void> => {
    if (b.sonuc === null) { bildir('uyari', basilamaz(b)); return; }
    const s = await b.sonuc;
    let yinelendi = false;
    if (s.durum === 'gitti') { bildir('tamam', basildi(b)); basilinca?.(); }
    // Sonucu bilinmeyen baskı bildirimden yinelenmez: parçanın iki etiketi olabilir. Kaydın kendi düğmesi durur.
    else bildir('hata', basilmadi(b, s), s.durum === 'belirsiz' ? undefined : { eylem: { etiket: 'Yeniden bas', yap: () => { if (!yinelendi) { yinelendi = true; void izle({ ...b, sonuc: b.basim.gonder(b.idler) }, basilinca); } } } });
  };
  return {
    panele: (e = [], izinsizeDe = false) => {
      const baskilar = basla(e).filter((b) => izinsizeDe || b.basim.eksik !== 'yetki');
      return baskilar.length === 0 ? {} : { dugme: <>{baskilar.map((b) => <BaskiSonucu key={b.tur} b={b} />)}</> };
    },
    bildirimle: (e = [], basilinca) => { for (const b of basla(e)) if (b.basim.eksik !== 'yetki') void izle(b, basilinca); },
  };
}

function BaskiSonucu({ b }: { b: Baski }) {
  const git = useContext(SatirdanGit);
  const [sonuc, sonucYaz] = useState<BasimSonucu | null>(null);
  const [soru, soruYaz] = useState(false);
  // Sonucu beklenen baskı: aynı anda gelen iki dokunuşun ikincisi yeni baskı başlatmaz.
  const basilan = useRef<Baski['sonuc']>(null);
  const izle = () => {
    const beklenen = b.sonuc;
    void beklenen?.then((s) => { if (b.sonuc !== beklenen) return; basilan.current = null; sonucYaz(s); });
  };
  useEffect(izle, [b]);
  if (b.sonuc === null) {
    return (
      <div className="tc-km1-son-etiket">
        <Rozet ton="uyari">Basılmadı</Rozet>
        <span>{basilamaz(b)}</span>
        {b.basim.eksik === 'yazici' && git !== null && <Dugme simge="printer" onClick={() => { git(etiketMerkeziAdresi(b.tur, b.idler)); }}>Etiket Merkezi'nde aç</Dugme>}
      </div>
    );
  }
  const yeniden = () => {
    soruYaz(false);
    if (basilan.current === b.sonuc) return;
    sonucYaz(null);
    b.sonuc = b.basim.gonder(b.idler);
    basilan.current = b.sonuc;
    izle();
  };
  return (
    <div className="tc-km1-son-etiket">
      {sonuc !== null && sonuc.durum !== 'gitti' && <Rozet ton="uyari">{sonuc.durum === 'belirsiz' ? 'Yazıcıya bakın' : 'Basılmadı'}</Rozet>}
      <span>{sonuc === null ? `Etiket basılıyor: ${b.ad}` : sonuc.durum === 'gitti' ? basildi(b) : basilmadi(b, sonuc)}</span>
      {sonuc !== null && sonuc.durum !== 'gitti' && <Dugme simge="printer" onClick={() => { if (sonuc.durum === 'belirsiz') soruYaz(true); else yeniden(); }}>Yeniden bas</Dugme>}
      <OnayPenceresi acik={soru} baslik="Etiket yazıcıdan çıktı mı?" onayMetni="Çıkmadı, yeniden bas" vazgecMetni="Çıktı" onayla={yeniden} vazgec={() => { soruYaz(false); }}>
        <p>Yazıcının cevabı gelmedi; etiket çıkmış olabilir. Önce yazıcıya bakın.</p>
      </OnayPenceresi>
    </div>
  );
}
