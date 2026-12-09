// Sevkiyat · Hafta (4316): haftanın yedi günü tek bakışta; her günde Gidecek ve Gelecek ayrı kartlarla, gün başlığında sayılar ve
// plan durumu. Başlığa basınca o günün planı açılır. Geçmiş günden kalmış açık iş ayrı "Gecikmiş" bölümündedir, gün sütununda değil.
// 899 px ve altında günler alt alta açılır kapanır; bugün açık gelir.
import { useMemo, useState } from 'react';
import type { HaftaDurumu, HaftaGunu, HaftaOgesi, KalemYonu } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Rozet, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { bugun as bugunGetir, gunKaydir } from './bicim.ts';
import { haftaGorunumu } from './hafta-gorunumu.ts';
import { haftaGunu, kisaTarih } from './tum-isler.ts';
import { useHafta } from './veri.ts';
import './hafta.css';

const GUN_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const PLAN: Record<HaftaGunu['plan'], { ad: string; ton: RozetTonu }> = {
  yok: { ad: 'Plan yok', ton: 'pasif' }, taslak: { ad: 'Taslak', ton: 'uyari' }, onayli: { ad: 'Onaylı', ton: 'tamam' },
};
const DURUM: Record<HaftaDurumu, { ad: string; ton: RozetTonu; cizgi?: true }> = {
  'plana-alinacak': { ad: 'Plana alınacak', ton: 'uyari' },
  'hazir-olunca': { ad: 'Hazır olunca', ton: 'pasif', cizgi: true },
  planda: { ad: 'Planda', ton: 'bilgi' },
  aracta: { ad: 'Araçta', ton: 'bilgi' },
  yolda: { ad: 'Yolda', ton: 'tamam' },
  depoda: { ad: 'Depoda bekliyor', ton: 'uyari' },
  tamamlandi: { ad: 'Tamamlandı', ton: 'tamam' },
};
const YON: Record<KalemYonu, { ad: string; simge: 'upload' | 'download' }> = { gidis: { ad: 'Gidecek', simge: 'upload' }, gelis: { ad: 'Gelecek', simge: 'download' } };
const YONLER: readonly KalemYonu[] = ['gidis', 'gelis'];
const tasimaAdi = (o: HaftaOgesi): string | null => (o.tasima !== 'firma' ? null : o.yon === 'gidis' ? 'Firma alır' : 'Firma getirir');
const miktar = (o: HaftaOgesi): string | null => (o.adet === null ? null : `${Number(o.adet).toLocaleString('tr-TR')} ${o.birim ?? ''}`.trim());

function Kart({ o }: { o: HaftaOgesi }) {
  const d = DURUM[o.durum];
  const t = tasimaAdi(o);
  const m = miktar(o);
  return (
    <li className="tc-hf-kart" data-yon={o.yon} data-gecikti={o.gecikti || undefined}>
      <span className="tc-hf-kart-yon" title={YON[o.yon].ad}><Simge ad={YON[o.yon].simge} boyut="k" /></span>
      <span className="tc-hf-kart-govde">
        <b className="tc-hf-firma" title={o.firmaAd ?? undefined}>{o.firmaAd ?? 'Firma yok'}</b>
        <span className="tc-hf-parca" title={o.parca ?? undefined}>{o.parca ?? 'Parça yok'}</span>
        {(m || o.belge || t) && (
          <span className="tc-hf-alt">
            {m && <span className="mono tc-hf-miktar">{m}</span>}
            {o.belge && <span className="mono" title={o.belge}>{o.belge}</span>}
            {t && <span className="tc-hf-tasima">{t}</span>}
          </span>
        )}
        <span className="tc-hf-rozet">
          <Rozet ton={d.ton} {...(d.cizgi ? { gorunum: 'cizgi' as const } : {})}>{d.ad}</Rozet>
          {o.gecikti && o.gun && <span className="tc-hf-gecikti">{kisaTarih(o.gun)} günüydü</span>}
        </span>
      </span>
    </li>
  );
}
const Liste = ({ ogeler, bos }: { ogeler: HaftaOgesi[]; bos: string }) =>
  ogeler.length === 0 ? <p className="tc-hf-bos">{bos}</p> : <ul className="tc-hf-liste">{ogeler.map((o) => <Kart key={o.anahtar} o={o} />)}</ul>;

export const haftaBasi = (iso: string): string => gunKaydir(iso, -haftaGunu(iso));

export function haftaAdi(bas: string): string {
  const son = gunKaydir(bas, 6);
  const [, a1, g1] = bas.split('-').map(Number);
  const [y2, a2, g2] = son.split('-').map(Number);
  return a1 === a2 ? `${g1}–${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}` : `${g1} ${AYLAR[(a1 ?? 1) - 1]} – ${g2} ${AYLAR[(a2 ?? 1) - 1]} ${y2}`;
}

export function HaftaPanosu({ gunuAc }: { gunuAc: (tarih: string) => void }) {
  const [bas, setBas] = useState(() => haftaBasi(bugunGetir()));
  const [yonler, setYonler] = useState<ReadonlySet<KalemYonu>>(() => new Set(YONLER));
  const sorgu = useHafta(bas);
  const veri = sorgu.data?.baslangic === bas ? sorgu.data : undefined;
  const bugun = veri?.bugun ?? bugunGetir();
  const gunler = useMemo<HaftaGunu[]>(
    () => veri?.gunler ?? Array.from({ length: 7 }, (_, i) => ({ tarih: gunKaydir(bas, i), plan: 'yok' as const, aracSayisi: 0 })),
    [veri, bas],
  );
  const gorunum = useMemo(() => haftaGorunumu(veri?.ogeler ?? [], gunler, yonler), [veri, gunler, yonler]);
  const yonAc = (y: KalemYonu) => {
    const k = new Set(yonler);
    if (k.has(y)) k.delete(y); else k.add(y);
    if (k.size > 0) setYonler(k);
  };
  const acikSayisi = (y: KalemYonu) => (veri?.ogeler ?? []).filter((o) => o.yon === y && o.durum !== 'tamamlandi').length;

  const baslik = (gun: HaftaGunu, i: number, gidis: number, gelis: number, dugme: boolean) => {
    const ic = (
      <>
        <span className="tc-hf-gun-ad">
          <b>{GUN_KISA[i]}</b> <span className="mono">{kisaTarih(gun.tarih)}</span>
          {gun.tarih === bugun && <span className="tc-hf-bugun">Bugün</span>}
        </span>
        <span className="tc-hf-gun-sayi">
          {yonler.has('gidis') && <span title="Gidecek" data-yon="gidis"><Simge ad="upload" boyut="k" />{veri ? gidis : '–'}</span>}
          {yonler.has('gelis') && <span title="Gelecek" data-yon="gelis"><Simge ad="download" boyut="k" />{veri ? gelis : '–'}</span>}
        </span>
        <Rozet ton={PLAN[gun.plan].ton} gorunum="cizgi">{PLAN[gun.plan].ad}{gun.aracSayisi > 0 ? ` · ${gun.aracSayisi} araç` : ''}</Rozet>
      </>
    );
    return dugme
      ? <button type="button" className="tc-hf-gun-baslik" onClick={() => gunuAc(gun.tarih)} aria-label={`${GUN_KISA[i]} ${kisaTarih(gun.tarih)} günün planını aç`}>{ic}</button>
      : <span className="tc-hf-gun-baslik">{ic}</span>;
  };
  const bolumler = (gidis: HaftaOgesi[], gelis: HaftaOgesi[], bos: string) => YONLER.filter((y) => yonler.has(y)).map((y) => (
    <div key={y} className="tc-hf-bolum" data-yon={y}>
      <span className="tc-hf-bolum-ad"><Simge ad={YON[y].simge} boyut="k" />{YON[y].ad}</span>
      <Liste ogeler={y === 'gidis' ? gidis : gelis} bos={bos} />
    </div>
  ));

  return (
    <section className="tc-hf" aria-label="Haftalık sevk planı">
      <div className="tc-hf-arac">
        <div className="tc-hf-hafta">
          <Dugme simge="chev-left" aria-label="Önceki hafta" onClick={() => setBas(gunKaydir(bas, -7))} />
          <b className="tc-hf-hafta-ad">{haftaAdi(bas)}</b>
          <Dugme simge="chev-right" aria-label="Sonraki hafta" onClick={() => setBas(gunKaydir(bas, 7))} />
          <Dugme disabled={bas === haftaBasi(bugunGetir())} onClick={() => setBas(haftaBasi(bugunGetir()))}>Bu hafta</Dugme>
        </div>
        <div className="tc-hf-yonler" role="group" aria-label="Yön">
          {YONLER.map((y) => (
            <Dugme key={y} className="tc-hf-cip" data-yon={y} aria-pressed={yonler.has(y)} simge={YON[y].simge} onClick={() => yonAc(y)}>
              {YON[y].ad} <span className="mono">{veri ? acikSayisi(y) : '–'}</span>
            </Dugme>
          ))}
        </div>
      </div>

      {veri && gorunum.serit.length > 0 && (
        <p className="tc-hf-not"><Simge ad="layers" boyut="k" />Plana alınacak <b className="mono">{gorunum.serit.length}</b></p>
      )}

      {gorunum.gecikmis.length > 0 && (
        <div className="tc-hf-gecikmis" role="group" aria-label="Gecikmiş">
          <span className="tc-hf-serit-baslik"><Simge ad="alert" boyut="k" /><b>Gecikmiş</b> <span className="mono">{gorunum.gecikmis.length}</span></span>
          <ul className="tc-hf-liste tc-hf-liste-yatay">{gorunum.gecikmis.map((o) => <Kart key={o.anahtar} o={o} />)}</ul>
        </div>
      )}

      {sorgu.isError && !veri ? (
        <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Hafta yüklenemedi" yenile={() => void sorgu.refetch()} />
      ) : (
        <>
          <ol className="tc-hf-pano" aria-busy={!veri || undefined}>
            {gorunum.gunler.map(({ gun, gidis, gelis }, i) => (
              <li key={gun.tarih} className="tc-hf-sutun" data-bugun={gun.tarih === bugun || undefined} data-gecmis={gun.tarih < bugun || undefined}>
                {baslik(gun, i, gidis.length, gelis.length, true)}
                {veri && bolumler(gidis, gelis, '—')}
              </li>
            ))}
          </ol>
          <div className="tc-hf-gunler" aria-busy={!veri || undefined}>
            {gorunum.gunler.map(({ gun, gidis, gelis }, i) => (
              <details key={gun.tarih} className="tc-hf-gun" open={gun.tarih === bugun || undefined} data-gecmis={gun.tarih < bugun || undefined}>
                <summary>{baslik(gun, i, gidis.length, gelis.length, false)}</summary>
                <div className="tc-hf-gun-icerik">
                  {veri && bolumler(gidis, gelis, 'İş yok')}
                  <Dugme simge="route" onClick={() => gunuAc(gun.tarih)}>Günün planı</Dugme>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
