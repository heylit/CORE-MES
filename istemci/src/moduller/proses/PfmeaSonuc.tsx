import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { PfmeaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Dugme, OnayPenceresi, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AP, kontrolPlaniAdaylari, yayinKapisi } from './pfmea.ts';
import { KONTROL_PLANI_YOLU, PFMEA_YAZDIR_YOLU } from './yollar.ts';

type Pfmea = NonNullable<PfmeaCevabi['pfmea']>;

const zaman = (t: string): string => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
export const yazdirmaAdresi = (no: number, revizyon: number): string => `${PFMEA_YAZDIR_YOLU}?malzemeNo=${String(no)}&revizyon=${String(revizyon)}`;

// Adım 7 sonuç (3923-4): yayın kapısı, yayın (okunan sürüm donar), revizyon listesi ve kontrol planı adayları.
export function PfmeaSonuc({ no, veri, pfmea, yazabilir }: { no: number; veri: PfmeaCevabi; pfmea: Pfmea; yazabilir: boolean }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [onay, onayYaz] = useState(false);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  const kapi = yayinKapisi(pfmea);
  const kapiTamam = kapi.every((k) => k.tamam);
  const son = pfmea.yayinlar.at(-1);
  const guncel = son?.pfmeaSurum === pfmea.surum;
  const adaylar = kontrolPlaniAdaylari(pfmea, veri.balonlar);

  const yayinla = async () => {
    gonderiliyorYaz(true);
    try {
      const c = await tekrarKorumaliGonder((deneme) => api.post<{ revizyon: number }>(`/proses/pfmea/${String(no)}/yayinla`, { surum: pfmea.surum }, {
        istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}),
      }), { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.pfmea(no) });
      istekKimligiYaz(yeniIstekKimligi());
      onayYaz(false);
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
        <p className="tc-proses-not">
          {son === undefined ? 'Henüz yayın yok.' : guncel ? `Şimdiki sürüm Rev ${String(son.revizyon)} olarak yayında.`
            : `Rev ${String(son.revizyon)} yayınından sonra PFMEA değişti; yeni revizyon yayınlanmalı.`}
        </p>
        {yazabilir && (
          <div className="tc-proses-pf-arac">
            <Dugme tur="birincil" simge="lock" disabled={!kapiTamam || guncel} onClick={() => { onayYaz(true); }}
              title={!kapiTamam ? 'Önce yayın kapısındaki eksikleri tamamlayın.' : guncel ? 'Bu sürüm zaten yayında.' : undefined}>
              {`Rev ${String((son?.revizyon ?? 0) + 1)} olarak yayınla`}
            </Dugme>
          </div>
        )}
      </section>

      <section aria-labelledby="pf-rev">
        <h4 id="pf-rev">Revizyonlar</h4>
        {pfmea.yayinlar.length === 0 ? <p className="tc-proses-not">Yayınlanmış revizyon yok.</p> : (
          <ol className="tc-proses-pf-revler" reversed>
            {[...pfmea.yayinlar].reverse().map((y) => (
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
                <span>{s.opNo === null ? 'Operasyonsuz' : `OP ${String(s.opNo)}`} · {s.hataTuru}</span>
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

      <OnayPenceresi acik={onay} baslik={`PFMEA Rev ${String((son?.revizyon ?? 0) + 1)} yayınla`} onayMetni="Yayınla" yukleniyor={gonderiliyor}
        onayla={() => { void yayinla(); }} vazgec={() => { onayYaz(false); }}>
        <p>PFMEA'nın şimdiki sürümü ({pfmea.surum}) donmuş revizyon olarak saklanır; yayınlanan revizyon değişmez ve silinmez. Sonraki değişiklikler yeni revizyon ister.</p>
      </OnayPenceresi>
    </div>
  );
}
