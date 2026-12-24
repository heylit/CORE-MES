import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { PfmeaYayinCevabi } from '#paylasilan/sozlesme/proses.ts';
import { Dugme, DurumKutusu, Kart, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AKSIYON_DURUMU, AKSIYON_TURU, AP, IS_OGESI_TURU, opAnahtari, puanMetni } from './pfmea.ts';
import { PFMEA_YOLU, adrestekiParca } from './yollar.ts';
import './proses.css';

const gun = (t: string | null): string => (t === null ? '—' : new Date(`${t}T00:00:00`).toLocaleDateString('tr-TR'));
const zaman = (t: string): string => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
const ap = (o: keyof typeof AP | null): string => (o === null ? '—' : AP[o].metin);

function Govde({ y }: { y: PfmeaYayinCevabi }) {
  const { pfmea, balonlar, operasyonlar, bosOperasyonlar } = y.icerik;
  // Kimlikten önce yayınlanmış revizyonda operasyonlar kimliksizdir ve kayıt yayın günkü numarasıyla eşlenir.
  const kimliksiz = operasyonlar.every((o) => o.operasyonId === null);
  const opKaydi = (x: { operasyonId: number | null; opNo: number | null }) => operasyonlar.find((o) => (kimliksiz ? o.opNo === x.opNo : x.operasyonId !== null && o.operasyonId === x.operasyonId));
  const opAdi = (x: { operasyonId: number | null; opNo: number | null }): string => {
    if (x.opNo === null) return '—';
    const o = opKaydi(x);
    if (o === undefined) return `Eski OP ${String(x.opNo)} · operasyonu belirsiz`;
    return o.rotada ? `OP ${String(o.opNo)} ${o.ad}` : `${o.ad} (rotadan kalktı)`;
  };
  const balon = (no: number) => {
    const b = balonlar.find((x) => x.no === no);
    return b === undefined ? String(no) : `${String(no)} ${b.nominal}${b.sinif === null ? '' : ` ${b.sinif}`}`;
  };
  const yapi = [...pfmea.isOgeleri, ...pfmea.islevler];
  const yapiOplari = yapi.filter((x, i) => yapi.findIndex((y2) => opAnahtari(y2) === opAnahtari(x)) === i).sort((a, b) => a.opNo - b.opNo)
    .map((x) => ({ anahtar: opAnahtari(x), ad: opAdi(x) }));
  return (
    <>
      <dl className="tc-proses-alanlar">
        <div className="tc-proses-pf-yazdir-tam"><dt>Parça</dt><dd>{y.malzeme.kod}{y.malzeme.ad === null ? '' : ` · ${y.malzeme.ad}`}</dd></div>
        <div><dt>Revizyon</dt><dd>Rev {y.revizyon} (sürüm {y.pfmeaSurum})</dd></div>
        <div><dt>Tarihler</dt><dd>{gun(pfmea.baslangic)} – {gun(pfmea.hedefTarih)}</dd></div>
        <div className="tc-proses-pf-yazdir-tam"><dt>Yayın</dt><dd>{zaman(y.yayin)} · {y.yayinlayan ?? '—'}</dd></div>
        <div className="tc-proses-alan-genis"><dt>Kapsam</dt><dd>{pfmea.kapsam ?? '—'}</dd></div>
        <div className="tc-proses-alan-genis">
          <dt>Ekip</dt><dd>{pfmea.ekip.length === 0 ? '—' : pfmea.ekip.map((e) => (e.gorev === null ? e.ad : `${e.ad} (${e.gorev})`)).join(', ')}</dd>
        </div>
      </dl>

      <h4>Yapı ve işlev (adım 2-3)</h4>
      {yapiOplari.length === 0 ? <p className="tc-proses-not">Yapı yazılmadı.</p> : (
        <ul className="tc-proses-pf-yazdir-yapi">
          {yapiOplari.map((op) => (
            <li key={op.anahtar}>
              <b>{op.ad}</b>
              <span>{pfmea.isOgeleri.filter((o) => opAnahtari(o) === op.anahtar).map((o) => `${IS_OGESI_TURU[o.tur]}: ${o.ad}`).join(' · ') || 'Öğe yok'}</span>
              <span>{pfmea.islevler.filter((i) => opAnahtari(i) === op.anahtar).map((i) => i.metin).join(' · ') || 'İşlev yok'}</span>
            </li>
          ))}
        </ul>
      )}

      <h4>Hata zincirleri, risk ve aksiyonlar (adım 4-6)</h4>
      <div className="tc-proses-pf-yazdir-kaydir">
        <table className="tc-proses-pf-yazdir-tablo">
          <thead>
            <tr>
              <th scope="col">Op</th><th scope="col">İşlev / karakteristik</th><th scope="col">Hata türü</th><th scope="col">Etki</th><th scope="col">S</th>
              <th scope="col">Neden</th><th scope="col">O</th><th scope="col">Önleme</th><th scope="col">Tespit</th><th scope="col">D</th><th scope="col">AP</th>
              <th scope="col">Aksiyonlar</th><th scope="col">Sonra S/O/D</th><th scope="col">Sonra AP</th>
            </tr>
          </thead>
          <tbody>
            {pfmea.satirlar.map((s) => (
              <tr key={s.sira}>
                <td>{opAdi(s)}</td>
                <td>{s.islev ?? '—'}{s.balonNo !== null && <><br /><small>{balon(s.balonNo)}</small></>}</td>
                <td>{s.hataTuru}</td><td>{s.etki ?? '—'}</td><td>{puanMetni(s.siddet)}</td>
                <td>{s.neden ?? '—'}</td><td>{puanMetni(s.olasilik)}</td><td>{s.onleme ?? '—'}</td><td>{s.tespit ?? '—'}</td><td>{puanMetni(s.tespitPuani)}</td>
                <td>{ap(s.oncelik)}</td>
                <td>
                  {s.aksiyonlar.length === 0 ? (s.gerekce === null ? '—' : `Aksiyonsuz: ${s.gerekce}`) : (
                    <ul>
                      {s.aksiyonlar.map((a, i) => (
                        <li key={i}>
                          {AKSIYON_TURU[a.tur]}: {a.metin} ({[a.sorumlu, a.sonGun === null ? null : gun(a.sonGun), AKSIYON_DURUMU[a.durum].metin,
                            a.tamamlanma === null ? null : `tamam ${gun(a.tamamlanma)}`, a.kanit].filter(Boolean).join(', ')})
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td>{s.sonraSiddet === null ? '—' : `${puanMetni(s.sonraSiddet)}/${puanMetni(s.sonraOlasilik)}/${puanMetni(s.sonraTespit)}`}</td>
                <td>{ap(s.sonraOncelik)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bosOperasyonlar.length > 0 && (
        <>
          <h4>Hata zinciri yazılmayan operasyonlar</h4>
          <ul className="tc-proses-pf-yazdir-yapi">
            {bosOperasyonlar.map((b) => <li key={b.opNo}><b>OP {b.opNo} {b.ad}</b><span>{b.gerekce}</span></li>)}
          </ul>
        </>
      )}
      <p className="tc-proses-not">Öncelikler yayın anındaki AP tablosuyla hesaplandı. Yayınlanmış revizyon değişmez.</p>
    </>
  );
}

// Yayınlanmış PFMEA revizyonu (3923-4): donmuş içerikten okunur; yazdırınca yalnız bu görünüm basılır.
export function PfmeaYazdir() {
  const [arama] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const rev = adrestekiParca(arama.get('revizyon'));
  const y = useQuery({
    queryKey: anahtarlar.pfmeaYayin(no ?? 0, rev ?? 0),
    queryFn: () => api.get<PfmeaYayinCevabi>(`/proses/pfmea/yayin?malzemeNo=${String(no ?? 0)}&revizyon=${String(rev ?? 0)}`),
    enabled: no !== null && rev !== null,
    staleTime: Infinity,
  });
  const geri = no === null ? PFMEA_YOLU : `${PFMEA_YOLU}?malzemeNo=${String(no)}`;
  return (
    <Kart baslik={y.data === undefined ? 'PFMEA revizyonu' : `PFMEA · ${y.data.malzeme.kod} · Rev ${String(y.data.revizyon)}`} simge="printer">
      <div className="tc-proses tc-proses-pf-yazdir">
        <div className="tc-proses-pf-arac tc-proses-pf-yazdir-arac">
          <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={geri}><Simge ad="back" />PFMEA sayfası</Link>
          {y.data !== undefined && <Dugme simge="printer" onClick={() => { window.print(); }}>Yazdır</Dugme>}
        </div>
        {no === null || rev === null ? <DurumKutusu durum="bos" mesaj="Parça ve revizyon adreste verilmedi." />
          : y.error !== null ? <DurumKutusu durum="hata" hata={y.error} yenile={() => { void y.refetch(); }} />
          : y.data === undefined ? <DurumKutusu durum="yukleniyor" />
          : <Govde y={y.data} />}
      </div>
    </Kart>
  );
}
