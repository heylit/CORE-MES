import { useEffect, useRef, useState } from 'react';
import type { KmIsOlcusu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { Dugme, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { OlcuGirisi, type OlcuKarari } from '../../../../ortak/cizim/OlcuGirisi.tsx';
import { ondalikYazi } from '../../../../ortak/cizim/kurallar.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { OnizlemeDugmeleri, OnizlemeGovdesi, onizlemeMetni, useAyirmaOnizlemesi, useOlcumCevabi } from './OlcumCevabi.tsx';
import { girisOlcusu, KAYNAK_ADI, kayitEngeli, olcumSatiri, olculenMetni, olculenTonu, olcuSiniri, sonrakiEksik, type OlcumSatiri, type YazimDurumu } from './olcum-kurallari.ts';

interface Yazim { karar: OlcuKarari; durum: YazimDurumu; ileti: string | null }

// Girilen ölçü, kaydı ekrana dönene dek satırında durur; kaydedilemeyen değer silinmez, "Kaydedilmedi" diye kalır ve yeniden gönderilir.
export function useOlcuYazimi(olculer: readonly KmIsOlcusu[] | undefined, gonder: ((s: OlcumSatiri) => Promise<unknown>) | null, yenile: () => Promise<unknown>) {
  const { bildir } = useBildirim();
  const [yazimlar, yazimlarYaz] = useState<Readonly<Record<number, Yazim>>>({});
  const [acik, acikYaz] = useState<number | null>(null);
  const [yarim, yarimYaz] = useState(false);
  const kapandi = useRef(false);
  useEffect(() => { kapandi.current = false; return () => { kapandi.current = true; }; }, []);
  const koy = (balonId: number, y: Yazim) => { yazimlarYaz((o) => ({ ...o, [balonId]: y })); };
  const yaz = (o: KmIsOlcusu, karar: OlcuKarari) => {
    if (gonder === null) return;
    koy(o.balonId, { karar, durum: 'gidiyor', ileti: null });
    gonder(olcumSatiri(o, karar)).then(
      // Yenileme bitince bırakılır; liste değişmese de (değer daha önceki yenilemeyle gelmişse) karar düğmeleri açılır.
      async () => {
        const y: Yazim = { karar, durum: 'yazildi', ileti: null };
        koy(o.balonId, y);
        await yenile();
        yazimlarYaz((e) => (e[o.balonId] === y ? Object.fromEntries(Object.entries(e).filter(([k]) => Number(k) !== o.balonId)) : e));
      },
      (h: unknown) => {
        const ileti = hataIletisi(h, 'Bağlantı kurulamadı.');
        koy(o.balonId, { karar, durum: 'hata', ileti });
        // Panel kapandıysa satır yoktur: kaybolan ölçü bildirimle söylenir.
        if (kapandi.current) bildir('hata', `Balon ${String(o.no)}: ${girilenMetni(o, karar)} kaydedilmedi. ${ileti}`);
      },
    );
  };
  // Uygun ölçüden sonra sıradaki eksik ölçü açılır; sınır dışında durulur ki kişi sonucu görsün.
  const kaydet = (o: KmIsOlcusu, karar: OlcuKarari) => {
    yaz(o, karar);
    acikYaz(karar.ok ? sonrakiEksik(olculer ?? [], o.balonId, new Set(Object.keys(yazimlar).map(Number))) : null);
  };
  return {
    yazimlar, acik, acikYaz, yaz, kaydet, birak: (balonId: number) => { yazimlarYaz((o) => Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== balonId))); }, yazilabilir: gonder !== null,
    yarimYaz, yenile,
    // Kaydı bitmemiş, kaydedilememiş ya da yazılıp bırakılmış ölçü varken karar verilmez ve panel sormadan kapanmaz.
    engel: kayitEngeli(yarim, Object.values(yazimlar).map((y) => y.durum)),
    baslat: () => { acikYaz(sonrakiEksik(olculer ?? [], null, new Set()) ?? olculer?.[0]?.balonId ?? null); },
  };
}

export function OlcuSatirlari({ olculer, bosMesaj, y }: { olculer: readonly KmIsOlcusu[]; bosMesaj: string; y: ReturnType<typeof useOlcuYazimi> }) {
  const acikGovde = useRef<HTMLDivElement>(null);
  // Mastar girişinde odaklanan alan yoktur; düğmeleri ekranın altında kalmasın.
  useEffect(() => { acikGovde.current?.scrollIntoView?.({ block: 'nearest' }); }, [y.acik]);
  if (olculer.length === 0) return <p className="tc-km1-panel-not">{bosMesaj}</p>;
  return (
    <ul className="tc-km1-olculer" aria-label="Ölçüler">
      {olculer.map((o) => {
        const yazim = y.yazimlar[o.balonId];
        const acik = y.yazilabilir && y.acik === o.balonId;
        const icerik = (
          <>
            <span className="tc-km1-balon"><span className="tc-gizli-etiket">Balon </span>{o.no}</span>
            <span className="tc-km1-gorev-metin">
              <span className="tc-km1-olcu-ad"><b>{o.nominal}</b>{o.kritik && <Rozet ton="uyari">Kritik</Rozet>}</span>
              <small>{olcuSiniri(o)}{o.son !== null && ` · ${o.son.kisi ?? '—'} (${KAYNAK_ADI[o.son.kaynak]}), ${tarihSaatMetni(o.son.zaman)}${o.son.cevap === 'dogru' ? ', değer doğru denildi' : ''}`}</small>
              {o.yanlislar.map((x) => <small key={x.zaman}>Yanlış yazım: {olculenMetni(x)} · {x.kisi ?? '—'}, {tarihSaatMetni(x.zaman)}</small>)}
            </span>
            {yazim ? <Rozet ton={yazim.durum === 'hata' ? 'uyari' : yazim.karar.ok ? 'tamam' : 'hata'}>{girilenMetni(o, yazim.karar)}</Rozet> : <Rozet ton={olculenTonu(o.son)}>{olculenMetni(o.son)}</Rozet>}
          </>
        );
        return (
          <li key={o.balonId} data-disi={(yazim ? !yazim.karar.ok : o.son?.uygun === false) ? '' : undefined}>
            {y.yazilabilir
              ? <button type="button" className="tc-km1-olcu-satir" aria-expanded={acik} onClick={() => { y.acikYaz(acik ? null : o.balonId); }}>{icerik}</button>
              : <div className="tc-km1-olcu-satir">{icerik}</div>}
            {yazim?.durum === 'hata' && (
              <div className="tc-km1-olcu-govde tc-km1-olcu-hata" role="alert">
                <span>Kaydedilmedi. {yazim.ileti}</span>
                <span className="tc-km1-gorev-eylem">
                  <Dugme onClick={() => { y.birak(o.balonId); }}>Vazgeç</Dugme>
                  <Dugme tur="birincil" onClick={() => { y.yaz(o, yazim.karar); }}>Yeniden kaydet</Dugme>
                </span>
              </div>
            )}
            {yazim === undefined && o.son?.cevap === 'bekliyor' && <CevapSorusu o={o} son={o.son} y={y} />}
            {acik && (
              <div className="tc-km1-olcu-govde" ref={acikGovde}>
                <OlcuGirisi olcu={girisOlcusu(o)} engel={() => (yazim?.durum === 'gidiyor' ? 'Önceki değer kaydediliyor.' : null)} kaydet={(k) => { y.kaydet(o, k); }} yarim={y.yarimYaz} odaklan />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Sınır dışı değer yazılır yazılmaz sorulur; cevap verilmeden de devam edilir, ölçü o zaman Kalite işleri'nde bekler.
function CevapSorusu({ o, son, y }: { o: KmIsOlcusu; son: NonNullable<KmIsOlcusu['son']>; y: ReturnType<typeof useOlcuYazimi> }) {
  const { bildir } = useBildirim();
  const onizleme = useAyirmaOnizlemesi(son.olcumId);
  const { gonder, giden } = useOlcumCevabi(async (cevap, { ileti, ton }) => {
    if (ton === 'uyari') bildir(ton, `Balon ${String(o.no)}: ${ileti}`);
    await y.yenile();
    if (cevap === 'yanlis-yazim' && y.yazilabilir) y.acikYaz(o.balonId);
  });
  if (!son.cevaplayabilir) return <p className="tc-km1-olcu-govde tc-km1-panel-etki">Sınır dışı; doğru mu, ölçenin ya da kalitenin cevabı bekleniyor.</p>;
  if (onizleme.acik) {
    return (
      <div className="tc-km1-olcu-govde tc-km1-panel" role="group" aria-label={`Balon ${String(o.no)}: ayrılacak parça`}>
        <p className="tc-km1-panel-not" role="status">{onizlemeMetni(onizleme.sorgu)}</p>
        <OnizlemeGovdesi sorgu={onizleme.sorgu} />
        <span className="tc-km1-gorev-eylem">
          <OnizlemeDugmeleri sorgu={onizleme.sorgu} gidiyor={giden !== null} vazgec={onizleme.vazgec} onayla={(g) => { gonder(son.olcumId, 'dogru', g); }} />
        </span>
      </div>
    );
  }
  return (
    <div className="tc-km1-olcu-govde tc-km1-olcu-hata" role="group" aria-label={`Balon ${String(o.no)} sınır dışı, değer doğru mu?`}>
      <span>Sınır dışı. Değer doğru mu?</span>
      <span className="tc-km1-gorev-eylem">
        <Dugme disabled={giden !== null} yukleniyor={giden === 'yanlis-yazim'} onClick={() => { gonder(son.olcumId, 'yanlis-yazim'); }}>Yanlış yazıldı</Dugme>
        <Dugme disabled={giden !== null} onClick={onizleme.sor}>Değer doğru</Dugme>
      </span>
    </div>
  );
}

const girilenMetni = (o: KmIsOlcusu, k: OlcuKarari): string => (girisOlcusu(o).gauge ? (k.ok ? 'Geçer' : 'Geçmez') : ondalikYazi(k.v));
