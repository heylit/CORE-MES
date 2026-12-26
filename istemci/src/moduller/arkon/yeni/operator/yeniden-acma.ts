import { useEffect, useState, type MutableRefObject } from 'react';
import type { ArkonDeposu } from '../veri/depo.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import type { BitisiGeriAlCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { bip } from '../cekirdek/ses.ts';
import { bittiIsaretiniKaldir, geriAlmaAni, tmiIsEmriId } from './kurallar.ts';
import type { GorevEylemi, Is, Result } from './tipler.ts';
import type { CanliEkran, Pencereler, Say, Yaz } from './operator-ortak.ts';

interface YenidenAcmaGirdisi {
  depo: ArkonDeposu;
  islerYaz: (f: (l: Is[]) => Is[]) => void;
  o: Is;
  ovYaz: Yaz<Pencereler | null>;
  bitenEmirYaz: Yaz<number | null>;
  say: Say;
  live: MutableRefObject<CanliEkran>;
  autoRef: MutableRefObject<{ state: boolean; cnt: boolean }>;
  actRef: MutableRefObject<(a: GorevEylemi) => void>;
}

// Eksik adetle bitirilmiş işin bitişini geri alıp sürdürme.
export function useYenidenAcma({
  depo, islerYaz, o, ovYaz, bitenEmirYaz, say, live, autoRef, actRef,
}: YenidenAcmaGirdisi) {
  // 4695: eksik adetle bitirilmiş iş. Bitişi CORE geri alır (iş duraklamış döner), sonra terminalin kendi "Devam" yolu yürür: kişi, makine
  // ve kural denetimleri aynıdır.
  const [yenidenAciliyor, yenidenAciliyorYaz] = useState(false);
  const [devamIstegi, devamIstegiYaz] = useState<string | null>(null);
  const yenidenAc = () => {
    const emirId = tmiEmirId(o.pkg), isEmriId = tmiIsEmriId(o.pkg);
    if (emirId === null || isEmriId === null || yenidenAciliyor) return;
    // Bitiş kaydı kuyruktaysa CORE işi hâlâ çalışıyor bilir; önce o gider.
    if (depo.status().pending > 0) { bip('nok'); say('Bitiş kaydı CORE’a henüz gitmedi · bağlantı gelince yeniden deneyin', 'alert', 'hold'); return; }
    const anahtar = siraAnahtari(o), pkgId = o.pkg!.id;
    yenidenAciliyorYaz(true);
    void tekrarKorumaliGonder((d) => api.post<BitisiGeriAlCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/bitisi-geri-al`, undefined, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    }))
      // Sonuç belgesini CORE değiştirdi: yeni hâli tazelenmezse terminalin sıradaki yazımı "başka cihazda değişti" çakışması verir.
      .then(async (c) => ({ c, belge: await depo.DB.get('results', pkgId).catch(() => undefined) as Result | undefined }))
      .then(({ c, belge }) => {
        ovYaz((v) => (v === 'done' ? null : v));
        bitenEmirYaz(null);
        if (live.current.o && siraAnahtari(live.current.o) === anahtar && live.current.o.state === 'done') autoRef.current.state = true;
        islerYaz((l) => l.map((x) => (siraAnahtari(x) === anahtar && x.state === 'done' ? { ...x, state: 'paused', pkg: bittiIsaretiniKaldir(x.pkg), ...(belge ? { geriAlma: geriAlmaAni(belge) } : null) } : x)));
        devamIstegiYaz(anahtar);
        if (c.uyari) say(c.uyari, 'alert', 'hold');
      }, (h: unknown) => { bip('nok'); say(`CORE kabul etmedi · ${hataIletisi(h, 'İş yeniden açılamadı.')}`, 'alert', 'stop'); })
      .finally(() => { yenidenAciliyorYaz(false); });
  };
  useEffect(() => {
    if (devamIstegi === null) return;
    devamIstegiYaz(null);
    if (siraAnahtari(o) === devamIstegi && o.state === 'paused') actRef.current('resume');
  }, [devamIstegi]);
  return {
    yenidenAciliyor, yenidenAc,
  };
}
