import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { PfmeaCevabi, PfmeaYayinlaGovdesi, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import { CokSatir, Dugme, OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYururlukOnayi } from '../../ortak/yururluk/YururlukUyarisi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { AP, belirsizSayisi, bosOperasyonlar, kontrolPlaniAdaylari, rotaAdimlari, satirOpEtiketi, sonYayin, yayinKapisi } from './pfmea.ts';
import { KONTROL_PLANI_YOLU, PFMEA_YAZDIR_YOLU } from './yollar.ts';

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;

const zaman = (t: string): string => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
export const yazdirmaAdresi = (no: number, revizyon: number): string => `${PFMEA_YAZDIR_YOLU}?malzemeNo=${String(no)}&revizyon=${String(revizyon)}`;

// Adım 7 sonuç (3923-4): yayın kapısı, yayın (okunan sürüm donar), revizyon listesi ve kontrol planı adayları.
export function PfmeaSonuc({ no, veri, pfmea, operasyonlar, yazabilir, gerekceler, gerekcelerYaz }: {
  no: number; veri: PfmeaCevabi; pfmea: Pfmea; operasyonlar: readonly ProsesOperasyonu[]; yazabilir: boolean;
  // Yazılan gerekçe sayfada durur: pencere kapanınca içeriği çizilmez, yazılan kaybolurdu.
  gerekceler: ReadonlyMap<number, string>; gerekcelerYaz: (g: ReadonlyMap<number, string>) => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [onay, onayYaz] = useState(false);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  const yururlukOnayi = useYururlukOnayi((h) => (h instanceof ApiHatasi ? h.govde : null));
  const bos = bosOperasyonlar(operasyonlar, pfmea);
  // Son yayının gerekçesi önerilir: bilerek boş bırakılan operasyona her revizyonda yeniden yazılmaz.
  const gerekce = (operasyonId: number): string => gerekceler.get(operasyonId) ?? pfmea.bosOperasyonlar.find((b) => b.operasyonId === operasyonId)?.gerekce ?? '';
  const belirsiz = belirsizSayisi(pfmea);
  const adimlar = rotaAdimlari(operasyonlar, pfmea);
  const gerekceEksik = bos.some((o) => gerekce(o.operasyonId).trim() === '');
  const kapi = [...yayinKapisi(pfmea), { metin: 'Her operasyonda hata zinciri ya da gerekçe', tamam: !gerekceEksik }];
  const kapiTamam = kapi.every((k) => k.tamam);
  const son = sonYayin(pfmea);
  const guncel = son?.pfmeaSurum === pfmea.surum;
  const adaylar = kontrolPlaniAdaylari(pfmea, veri.balonlar);

  const yayinla = async () => {
    gonderiliyorYaz(true);
    const govde: PfmeaYayinlaGovdesi = { surum: pfmea.surum, bosOperasyonlar: bos.map((o) => ({ operasyonId: o.operasyonId, gerekce: gerekce(o.operasyonId).trim() })) };
    try {
      const c = await yururlukOnayi.sor((emirsizOnay) => tekrarKorumaliGonder((deneme) => api.post<{ revizyon: number }>(`/proses/pfmea/${String(no)}/yayinla`, { ...govde, ...(emirsizOnay && { emirsizOnay }) }, {
        istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
      }), { istekKimligi: emirsizOnay ? yeniIstekKimligi() : istekKimligi }));
      onayYaz(false);
      if (c === null) return;
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      istekKimligiYaz(yeniIstekKimligi());
      gerekcelerYaz(new Map());
      bildirim.bildir('tamam', `PFMEA Rev ${String(c.revizyon)} yayınlandı.`);
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'PFMEA yayınlanamadı.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };

  return (
    <div className="tc-proses-pf tc-proses-pf-sonuc">
      <section aria-labelledby="pf-kapi">
        <h4 id="pf-kapi">Yayın kapısı</h4>
        <ul className="tc-proses-pf-kapi">
          {kapi.map((k) => (
            <li key={k.metin} data-tamam={k.tamam}>
              <Simge ad={k.tamam ? 'check' : 'alert'} /><span>{k.metin}</span>
            </li>
          ))}
        </ul>
        {yazabilir && !guncel && (bos.length > 0 || belirsiz > 0) && (
          <div className="tc-proses-pf-gerekceler">
            {belirsiz > 0 && (
              <p className="tc-proses-uyari" data-ton="uyari">
                <Simge ad="alert" />{`${String(belirsiz)} zincirin operasyonu belirsiz; hiçbir operasyonu doldurmaz ve belgede ayrı basılır. Yayından önce zinciri operasyonuna bağlayın.`}
              </p>
            )}
            {bos.map((o) => (
              <CokSatir key={o.operasyonId} etiket={`OP ${String(o.opNo)} · ${o.ad}: neden hata zinciri yok?`} rows={2} maxLength={300} required value={gerekce(o.operasyonId)}
                onChange={(e) => { gerekcelerYaz(new Map(gerekceler).set(o.operasyonId, e.target.value)); }} />
            ))}
          </div>
        )}
        <p className="tc-proses-not">
          {son === undefined ? 'Henüz yayın yok.' : guncel ? `Şimdiki sürüm Rev ${String(son.revizyon)} olarak yayında.`
            : `Rev ${String(son.revizyon)} yayınından sonra PFMEA değişti; yeni revizyon yayınlanmalı.`}
        </p>
        {yazabilir && (
          <div className="tc-proses-pf-arac">
            <Dugme tur="birincil" simge="lock" disabled={!kapiTamam || guncel} onClick={() => { onayYaz(true); }}
              title={guncel ? 'Bu sürüm zaten yayında.' : undefined}>
              {`Rev ${String((son?.revizyon ?? 0) + 1)} olarak yayınla`}
            </Dugme>
            {!kapiTamam && !guncel && <span className="tc-proses-not">Önce yayın kapısındaki eksikleri tamamlayın.</span>}
          </div>
        )}
      </section>

      <section aria-labelledby="pf-rev">
        <h4 id="pf-rev">Revizyonlar</h4>
        {pfmea.yayinlar.length === 0 ? <p className="tc-proses-not">Yayınlanmış revizyon yok.</p> : (
          <ol className="tc-proses-pf-revler" reversed>
            {pfmea.yayinlar.map((y) => (
              <li key={y.revizyon}>
                <b>Rev {y.revizyon}</b>
                <span>{zaman(y.yayin)} · {y.yayinlayan ?? '—'} · sürüm {y.pfmeaSurum}</span>
                <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={yazdirmaAdresi(no, y.revizyon)}>
                  <Simge ad="printer" />Yazdırılabilir görünüm
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="pf-kp">
        <h4 id="pf-kp">Kontrol planı adayları</h4>
        <p className="tc-proses-not">Özel karakteristiğe bağlı ya da Yüksek öncelikli zincirler kontrol planında karşılık ister. Kontrol planı Proses › Kontrol planı sayfasında yazılır.</p>
        {adaylar.length === 0 ? <p className="tc-proses-not">Aday zincir yok.</p> : (
          <ul className="tc-proses-pf-adaylar">
            {adaylar.map(({ satir: s, neden }) => (
              <li key={s.sira}>
                <span>{satirOpEtiketi(s, adimlar)} · {s.hataTuru}</span>
                <small>{neden}</small>
                {s.oncelik !== null && <Rozet ton={AP[s.oncelik].ton}>{AP[s.oncelik].metin}</Rozet>}
              </li>
            ))}
          </ul>
        )}
        {adaylar.length > 0 && (
          <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`${KONTROL_PLANI_YOLU}?malzemeNo=${String(no)}`}>
            <Simge ad="chev-right" />Kontrol planını aç
          </Link>
        )}
      </section>

      {yururlukOnayi.pencere}
      <OnayPenceresi acik={onay && yururlukOnayi.pencere === null} baslik={`PFMEA Rev ${String((son?.revizyon ?? 0) + 1)} yayınla`} onayMetni="Yayınla" yukleniyor={gonderiliyor}
        onayla={() => { void yayinla(); }} vazgec={() => { onayYaz(false); }}>
        <p>PFMEA'nın şimdiki sürümü ({pfmea.surum}) donmuş revizyon olarak saklanır; yayınlanan revizyon değişmez ve silinmez. Sonraki değişiklikler yeni revizyon ister.</p>
      </OnayPenceresi>
    </div>
  );
}
