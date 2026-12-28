import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TeslimAlGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { AcilirBolum, Dugme, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { KartEmirOzeti, useEmirParcaAdi } from '../uretim-emirleri/disari.ts';
import { depoParcalari, parcaIsi, secilenParca, type DepoKartiCevabi, type DepoParcasi, type ParcaIsi } from './depo-karti-kurallar.ts';
import { fasonDugmesi, fasonDugmeYazisi, type FasonEylemi } from './fason-isi-kurallar.ts';
import { useFasonIsiPenceresi } from './FasonIsleri.tsx';
import { birimliMiktar, miktarMetni } from './gorunum.ts';
import { useKontrol } from './kontrol.tsx';
import type { OkutHedefi, OkutKaynagi } from './okut-akisi.ts';
import { KaliteRozeti, korumaliPost, useIslem, useStokKomutu, useStokOkur } from './ortak.tsx';
import { usePaneldenGit } from './panelden-git.ts';
import { adetMetni } from './parca-adedi.ts';
import { GelenTeslim, teslimAlIsi } from './sepet-satirlari.tsx';
import { useAraStok } from './statu.ts';
import { TeslimZinciri } from './TeslimZinciri.tsx';
import './kart-ekrani.css';
import './depo-karti.css';

// Kartın Okut akışından istedikleri: hedef onayı, taşıma sepeti ve okuyucu oradadır.
export interface DepoAkisi {
  secili: string | null; sec: (anahtar: string | null) => void;
  // Seçili parça değişince okutulan yerin hangi parçaya gideceği; istenirse seçili parçanın yer seçimi açılır.
  kaynagiYaz: (k: OkutKaynagi | null) => void;
  baska: ReactNode; baskaAc: (k: OkutKaynagi) => void; baskaKapat: () => void;
  // bekliyor: malzeme sepete ekleniyor ya da sepetten çıkıyor; bitene kadar gönderilmez.
  gonder: (k: OkutKaynagi, hedef: OkutHedefi) => void; bekliyor: boolean;
  sepetteki: (k: OkutKaynagi) => string | null; bildirim: ReactNode; kamera: boolean;
  // donuldu: kart yeni okutulmadı, onaydan ya da sonuçtan dönüldü.
  donuldu: boolean;
}

const EYLEM_SIMGESI = { al: 'download', 'teslim-et': 'upload', 'depo-isleri': 'building' } as const satisfies Record<Exclude<NonNullable<ParcaIsi['eylem']>['tur'], 'fason'>, SimgeAdi>;
const yerSimgesi = (p: DepoParcasi): SimgeAdi => (p.gelen ? 'truck' : p.istasyonId !== null ? 'cpu' : p.yerTuru === 'fason' ? 'building' : 'box');
const miktari = (p: DepoParcasi): string => (p.gelen ? adetMetni(p.gelen.miktar, { ...p.gelen, birim: p.birim ?? undefined }) : birimliMiktar(Number(p.miktar) > 0 ? p.miktar : Number(p.hatali) > 0 ? p.hatali : p.yolda, p.birim));

// 5417 (karar a, 28.12): depocunun okuttuğu kart tek ekrana sığar. Üstte tek blok (kaç, nerede, hangi adım bitti, sırada ne var), altta
// tek ana düğme; ilerleme, teslim geçmişi ve öteki işlemler kapalı başlar.
export function DepoKarti({ c, depo, islemler, uyari = null }: { c: DepoKartiCevabi; depo: DepoAkisi; islemler: ReactNode; uyari?: ReactNode }) {
  const r = c.refakat;
  const git = usePaneldenGit();
  const fasoncu = useIslem('uretim-emirleri.fason');
  const zinciriOkur = [useStokOkur(), useIslem('stok.istek')].some(Boolean);
  const okunanAd = useEmirParcaAdi(r.uretimEmriId, c.kartEmri === undefined);
  const araStok = useAraStok();
  const biten = (p: DepoParcasi): string => (p.statuId === null ? 'İşlenmedi' : araStok(p.statuId)?.rozet ?? `Statü #${String(p.statuId)}`);
  const parcalar = depoParcalari(c);
  const liste = parcalar.map((p) => ({ p, is: parcaIsi(p, { parcalar, emirDurumu: c.depoKarti.emirDurumu, engel: c.depoKarti.engel, fasoncu, fasonIsleri: c.fasonIsleri ?? [] }) }));
  const secilen = secilenParca(liste, depo.secili);
  const p = secilen?.p ?? null;
  const digerleri = liste.filter((x) => x.p !== p);
  const isliSayisi = liste.filter((x) => x.is.eylem !== null && !x.p.fazla).length;

  // Okutulan yer seçili parçaya gider: seçim ya da miktar değişince akış yeni kaynağı bilir.
  const yaz = useRef(depo.kaynagiYaz);
  useEffect(() => { yaz.current = depo.kaynagiYaz; });
  const kaynak = p?.kaynak ?? null;
  const kaynakRef = useRef(kaynak);
  useEffect(() => { kaynakRef.current = kaynak; });
  const kaynakImzasi = p === null || kaynak === null ? '' : `${p.anahtar}:${kaynak.miktar}`;
  useEffect(() => { yaz.current(kaynakRef.current); }, [kaynakImzasi]);

  const al = useStokKomutu(({ id, ...g }: { id: number } & TeslimAlGovdesi) => korumaliPost<TeslimCevabi>(`/stok/teslimler/${String(id)}/teslim-al`, g), 'Teslim alındı.');
  const gelen = p?.gelen ?? null;
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musun?', dugme: 'Teslim al', isler: gelen ? [teslimAlIsi(gelen, gelen.miktar, (g) => al.komut.mutateAsync({ id: gelen.id, ...g }))] : [] });
  const [duzelt, setDuzelt] = useState<string | null>(null);
  const duzeltAcik = p !== null && duzelt === p.anahtar;

  const kok = useRef<HTMLElement>(null);
  const blok = useRef<HTMLElement>(null);
  const soru = useRef<HTMLDivElement>(null);
  const { donuldu } = depo;
  useEffect(() => {
    if (!donuldu) return;
    kok.current?.scrollIntoView?.({ block: 'start' });
    (blok.current ?? soru.current)?.focus({ preventScroll: true });
  }, [donuldu]);
  const [secti, setSecti] = useState(0);
  // Listeden seçilen parça ekranın dışında kalabilir: blok görünür alana gelir, odak ona geçer.
  useEffect(() => { if (secti > 0) { blok.current?.focus({ preventScroll: true }); blok.current?.scrollIntoView?.({ block: 'nearest' }); } }, [secti]);
  const sec = (anahtar: string) => { depo.baskaKapat(); depo.sec(anahtar); setDuzelt(null); setSecti((n) => n + 1); };

  const sepetteki = kaynak === null ? null : depo.sepetteki(kaynak);
  const eylem = secilen?.is.eylem ?? null;
  const fason = useFasonIsiPenceresi();
  const fasonAc = (e: FasonEylemi) => fason.ac(e, { konumId: p!.konumId, malzemeId: p!.malzemeId, statuId: p!.statuId });
  const yap = () => {
    if (eylem === null) return;
    if (eylem.tur === 'al') kontrol.sor();
    else if (eylem.tur === 'fason') fasonAc(eylem);
    else if (eylem.tur === 'depo-isleri') git(`/stok?emir=${String(r.uretimEmriId)}`);
    else depo.gonder(kaynak!, eylem.hedef);
  };
  const dugmeMetni = (): { ad: string; alt: string } => {
    if (eylem!.tur === 'fason') return fasonDugmesi(eylem!, p!.konumId);
    const kac = p!.gelen ? miktari(p!) : birimliMiktar(sepetteki ?? p!.miktar, p!.birim);
    if (eylem!.tur === 'al') return { ad: 'Teslim al', alt: kac };
    if (eylem!.tur === 'depo-isleri') return { ad: "Depo işleri'nde aç", alt: `${kac} firmaya oradan gönderilir` };
    return { ad: `Teslim et: ${eylem!.hedef.ad ?? eylem!.hedef.kod}`, alt: kac };
  };

  const emir = c.kartEmri;
  const adimlar = emir?.adimlar ?? [];
  return (
    <article ref={kok} className="tc-ke tc-dk" aria-label={`Malzeme kartı ${r.etiket}`} {...(depo.kamera ? { 'data-kamera': '' } : {})}>
      <header className="tc-ke-kimlik">
        <h2>{emir?.parcaAd ?? okunanAd ?? r.etiket}</h2>
        {emir && <p><span className="tc-stok-mono">{emir.parcaNo}</span>{emir.revizyon && <span>Rev {emir.revizyon}</span>}</p>}
        <p><Simge ad="tag" boyut="k" /><span className="tc-stok-mono">{r.etiket}</span>{r.adet !== null && <strong>kart {miktarMetni(String(r.adet))} adet</strong>}</p>
        {uyari}
      </header>
      {p !== null && secilen !== null ? (
        <section ref={blok} tabIndex={-1} className="tc-ke-op tc-dk-simdi" data-hal={eylem ? 'yolda' : 'baska'} aria-label="Seçili parça">
          <div className="tc-dk-ne">
            <b>{miktari(p)}</b>
            <span><strong>{p.yer}</strong><small>{biten(p)}</small></span>
          </div>
          <div className="tc-dk-haplar">
            {p.gelen && <Rozet ton="uyari">Sana yolda</Rozet>}
            {p.yerTuru === 'kabul' && <Rozet ton="uyari">Kabulde, rafa kaldırılmadı</Rozet>}
            <KaliteRozeti durum={p.kaliteDurumu} />
            {Number(p.miktar) > 0 && Number(p.hatali) > 0 && <Rozet ton="uyari">Ayrıca {birimliMiktar(p.hatali, p.birim)} hatalı</Rozet>}
            {!p.gelen && (Number(p.miktar) > 0 || Number(p.hatali) > 0) && Number(p.yolda) > 0 && <Rozet ton="bilgi">Ayrıca {birimliMiktar(p.yolda, p.birim)} yolda</Rozet>}
          </div>
          {(secilen.is.sirada !== null || secilen.is.siradaYeri !== null) && (
            <p className="tc-dk-sirada"><Simge ad="next" /><span><small>{p.gelen ? 'Nereye' : 'Sırada'}</small>
              <strong>{secilen.is.sirada ?? secilen.is.siradaYeri}</strong>{secilen.is.sirada !== null && secilen.is.siradaYeri !== null && <span>{secilen.is.siradaYeri}</span>}</span></p>
          )}
          {secilen.is.bilgi && <p className="tc-stok-not">{secilen.is.bilgi}</p>}
          {secilen.is.neden && <p className="tc-ke-neden" role="status">{secilen.is.neden}</p>}
          {depo.bildirim}
          {depo.baska}
          {p.gelen && (duzeltAcik
            ? <ul className="tc-stok-isler tc-stok-teslim-liste" aria-label="Sayı farklı ya da reddet"><GelenTeslim t={p.gelen} bitti={() => setDuzelt(null)} /></ul>
            : <Dugme simge="edit" onClick={() => setDuzelt(p.anahtar)}>Sayı farklı ya da reddet</Dugme>)}
          {depo.baska === null && secilen.is.yanlar.map((e) => { const d = fasonDugmesi(e); return <Dugme key={`${e.ne}-${String(e.kalemId)}`} simge={d.simge} onClick={() => fasonAc(e)}>{fasonDugmeYazisi(e)}</Dugme>; })}
          {secilen.is.baskaYer && kaynak !== null && (
            <Dugme disabled={depo.bekliyor} aria-expanded={depo.baska !== null} {...(depo.baska === null ? {} : { simge: 'back' as const })} onClick={() => (depo.baska === null ? depo.baskaAc(kaynak) : depo.baskaKapat())}>{depo.baska === null ? 'Başka yere koy' : 'Vazgeç'}</Dugme>
          )}
        </section>
      ) : (
        <div ref={soru} tabIndex={-1} className="tc-dk-soru"><h3>{liste.length === 0 ? 'Kartın malzemesi stokta görünmüyor.' : isliSayisi > 0 ? 'Elindeki hangisi?' : 'Parçalar nerede'}</h3>{depo.bildirim}</div>
      )}
      <div className="tc-ke-sag">
        {digerleri.length > 0 && (
          <section className="tc-ke-bolum" aria-label="Lotun parçaları">
            {p !== null && <h3>Lotun kalanı</h3>}
            <ul className="tc-dk-diger" {...(p === null && isliSayisi > 0 ? { 'data-soru': '' } : {})}>
              {digerleri.map(({ p: x, is }) => (
                <li key={x.anahtar}>
                  <button type="button" {...(is.eylem ? { 'data-isli': '' } : {})} onClick={() => sec(x.anahtar)}>
                    <Simge ad={yerSimgesi(x)} />
                    <span><strong>{x.yer}</strong><small>{biten(x)}{x.gelen ? ' · sana yolda' : Number(x.miktar) > 0 ? '' : Number(x.hatali) > 0 ? ' · hatalı' : Number(x.yolda) > 0 ? ' · yolda' : ''} <KaliteRozeti durum={x.kaliteDurumu} /></small></span>
                    <b>{miktari(x)}</b><Simge ad="chev-right" boyut="k" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="tc-ke-katlar">
          <AcilirBolum baslik={adimlar.length > 0 ? `İlerleme · ${String(adimlar.filter((a) => a.durum === 'tamam').length)}/${String(adimlar.length)} adım` : 'İlerleme'} simge="list">
            <KartEmirOzeti uretimEmriId={r.uretimEmriId} etiket={r.etiket} adetli />
          </AcilirBolum>
          {zinciriOkur && <AcilirBolum baslik="Teslim geçmişi" simge="truck"><TeslimZinciri id={r.id} lotlu={r.partiId !== null} /></AcilirBolum>}
          <AcilirBolum baslik="Kart, lot ve diğer işlemler" simge="tag"><div className="tc-stok-form">{islemler}</div></AcilirBolum>
        </div>
      </div>
      {eylem !== null && depo.baska === null && !duzeltAcik && (
        <div className="tc-ke-eylem">
          <Dugme tur="birincil" className="tc-ke-dugme" simge={eylem.tur === 'fason' ? fasonDugmesi(eylem).simge : EYLEM_SIMGESI[eylem.tur]} yukleniyor={al.komut.isPending || depo.bekliyor} onClick={yap}>
            <span className="tc-ke-dugme-yazi"><strong>{dugmeMetni().ad}</strong><small>{dugmeMetni().alt}</small></span>
          </Dugme>
        </div>
      )}
      {fason.pencere}
      {kontrol.pencere}
      {al.onayPenceresi}
    </article>
  );
}
