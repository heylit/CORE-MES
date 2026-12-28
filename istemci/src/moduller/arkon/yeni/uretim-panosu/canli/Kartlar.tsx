import { Simge } from '../../../../../ortak/arayuz/index.ts';
import type { PanoIsi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { gecenSure, ustBilgisi } from '../kurallar.ts';
import { beklemesi, calisanMetni, GECIKECEK, halAdi, isAdi, kisiYeri, projeAdi, type CanliCevap, type KisiKutusu, type Kutucuk } from './kurallar.ts';
import { Cubuk, Damga, Halka, isSayilari, MakineBandi, Sayilar } from './parcalar.tsx';

function IsOzeti({ c, is, makineSayisi = 1 }: { c: CanliCevap; is: PanoIsi; makineSayisi?: number }) {
  const alt = [projeAdi(c, is.emirId) ?? 'Projesiz', makineSayisi > 1 ? `${String(makineSayisi)} makinede` : null].filter(Boolean).join(' · ');
  return (
    <span className="tc-cn-is">
      <b title={is.parcaAd ?? is.opAd}>{is.parcaAd ?? is.opAd}</b>
      <span><i>OP {is.opNo}</i><span className="tc-cn-emir">{is.emirNo}</span></span>
      <small title={alt}>{alt}</small>
    </span>
  );
}
const seslendir = (l: (string | null | undefined)[]): string => l.filter(Boolean).join('. ');
const isSesi = (i: PanoIsi | null): string | null => (i === null ? null : `${isAdi(i)}, ${String(i.biten)} / ${String(i.adet)}${i.gecikecek === true ? `, ${GECIKECEK}` : ''}`);

interface KartOzellikleri { c: CanliCevap; simdi: number; sik: boolean; tv: boolean; ac: () => void }
export function MakineKarti({ c, k, simdi, sik, tv, ac }: KartOzellikleri & { k: Kutucuk }) {
  const { is, siradaki } = k;
  const cagri = ustBilgisi(c, k.ust)?.cagrilar[0] ?? null;
  const kimler = calisanMetni(k);
  return (
    <button type="button" className="tc-cn-kart" data-grup={k.grup} data-hal={k.hal} onClick={ac} disabled={tv} aria-label={seslendir([k.kod, halAdi(k.hal), k.sure, (tv ? k.ortukNeden : k.neden) ?? k.uyari, isSesi(is), kimler, k.tezgahSuruyor ? 'Tezgâh çalışıyor' : null, cagri === null ? null : 'Açık çağrı var'])}>
      <MakineBandi k={k} sade={tv} />
      <span className="tc-cn-ust">
        <b className="tc-cn-kod">{k.kod}</b>{k.ust.makine === null || k.tezgahSuruyor || (sik && cagri !== null) ? null : <small>{k.istasyon}</small>}
        {cagri === null ? null : <span className="tc-cn-isaret" title="Açık çağrı"><Simge ad="bell" boyut="k" />{gecenSure(cagri.acilis, simdi)}</span>}
        {k.tezgahSuruyor ? <span className="tc-cn-isaret"><Simge ad="alert" boyut="k" />Tezgâh çalışıyor</span> : null}
      </span>
      {sik ? (
        <span className="tc-cn-sikis">
          <span className="tc-cn-tek">{is !== null ? `${isAdi(is)}${k.makineSayisi > 1 ? ` · ${String(k.makineSayisi)} makinede` : ''}` : siradaki === null ? 'Sırada iş yok' : beklemesi(siradaki) ?? `Sırada ${isAdi(siradaki)}`}</span>
          {is === null ? null : <span className="tc-cn-ilerle"><Cubuk is={is} /><b>{is.biten}/{is.adet}</b></span>}
          {kimler === null ? null : <small className="tc-cn-tek">{kimler}</small>}
        </span>
      ) : (
        <>
          {is !== null ? <span className="tc-cn-govde"><Halka is={is} /><IsOzeti c={c} is={is} makineSayisi={k.makineSayisi} /></span>
            : siradaki !== null ? <span className="tc-cn-govde"><span className="tc-cn-sirada">Sırada</span><IsOzeti c={c} is={siradaki} /></span>
              : <span className="tc-cn-bos">Sırada iş yok</span>}
          {is !== null ? <Sayilar l={isSayilari(is, simdi)} /> : siradaki !== null ? <Sayilar l={isSayilari(siradaki, simdi).slice(1)} /> : null}
          <span className="tc-cn-alt">
            {k.calisanlar.length > 0 ? <span className="tc-cn-kim">{k.calisanlar.map((x) => <Damga key={x.id} ad={x.ad} />)}<span className="tc-cn-tek" title={kimler ?? ''}>{kimler}</span></span>
              : <span className="tc-cn-soluk tc-cn-tek">{kimler ?? (is === null && siradaki !== null ? beklemesi(siradaki) : null) ?? 'Çalışan kişi yok'}</span>}
            {is === null || k.siradaSayisi === 0 ? null : <span className="tc-cn-kuyruk" title="Sırada bekleyen iş"><Simge ad="layers" boyut="k" />{k.siradaSayisi}</span>}
          </span>
        </>
      )}
    </button>
  );
}

export function KisiKarti({ c, k, simdi, sik, tv, ac }: KartOzellikleri & { k: KisiKutusu }) {
  const [ilk, ...oteki] = k.isler;
  const is = ilk?.is ?? null;
  const yerler = kisiYeri(k);
  // Karttaki sayılar ilk işinindir; öteki işler ayrıntıda.
  const yeri = ilk === undefined || oteki.length === 0 ? yerler : `${ilk.kutu?.kod ?? ilk.is.istasyon ?? ''} +${String(oteki.length)} ${oteki.some((x) => x.grup === 'duran') ? 'duruyor' : 'iş'}`;
  return (
    <button type="button" className="tc-cn-kart tc-cn-kisi" data-grup={k.grup} data-hal={k.durakli ? 'durakli' : undefined} onClick={ac} disabled={tv || is === null} aria-label={seslendir([k.kisi.ad, k.band, k.bandNotu, yerler, isSesi(is)])}>
      <span className="tc-cn-bant"><Simge ad={k.simge} boyut="k" /><b>{k.band}</b>{k.bandNotu === null ? null : <span className="tc-cn-bant-not" title={k.bandNotu}>{k.bandNotu}</span>}</span>
      <span className="tc-cn-ust tc-cn-kisi-ust"><Damga ad={k.kisi.ad} /><span><b className="tc-cn-tek" title={k.kisi.ad}>{k.kisi.ad}</b><span className="tc-cn-kisi-alt"><small className="tc-cn-tek" title={k.kisi.gorev ?? undefined}>{k.kisi.gorev}</small>{yeri === '' ? null : <b className="tc-cn-tek" title={yerler}>{yeri}</b>}</span></span></span>
      {is === null ? null : sik ? (
        <span className="tc-cn-sikis"><span className="tc-cn-tek">{isAdi(is)}</span><span className="tc-cn-ilerle"><Cubuk is={is} /><b>{is.biten}/{is.adet}</b></span></span>
      ) : (
        <>
          <span className="tc-cn-govde"><Halka is={is} /><IsOzeti c={c} is={is} /></span>
          <Sayilar l={isSayilari(is, simdi)} />
        </>
      )}
    </button>
  );
}
